"""Endpoints del panel de gestión.

Todo cuelga de /api/admin y exige sesión, salvo el login.

Se generan los CRUD a partir de una descripción de cada tabla en vez de
escribir siete veces las mismas cuatro funciones: menos código que
mantener y ni una diferencia de comportamiento entre módulos por
despiste.

Cada petición llega con el usuario de la sesión. Con él se decide a qué
módulos entra (ver auth.puede) y, en las tablas con responsable, qué filas
ve: el administrador todas, un miembro solo las suyas. Una fila de otra
persona responde 404 y no 403, para no confirmar siquiera que existe.
"""

import json
import re
from datetime import date, datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from . import accesos, db
from . import sociedades, subcontratistas
from .iva import _segun, imp, linea, venta
from .agenda import (avisar_cita, avisar_cita_borrada, cambiar_principal, cita_formateada,
                     con_profesionales, de_profesional, destinatarios_cita, fijar_profesionales,
                     cita_de_obra, lista_profesionales, profesionales_de, validar_cita)
from .horarios import completar_ficha, tipo_probable
from .documentos import recalcular_obra, total_obra_con_iva, totales
from .nombres import destapar
from .listas import (completar_cliente, completar_solicitud, completar_gasto, completar_obra, estado_con_clave,
                     estado_pendiente, lineas_gasto)
from .tiempos import (MANO_DE_OBRA, _duracion, comprobar_obra, completar_parte, gasto_de_parte,
                      gastos_del_profesional)
from .notas import adjuntos_de
from .fichas import agenda_de_cliente
from .tiques import adjuntos_de as tiques_de
from .tareas import (TIPO_CITA, TIPO_CITA_BORRADA, TIPO_EDITAR_GASTO, TIPO_VALIDAR_GASTO, al_guardar_obra,
                     pendientes as tareas_pendientes, poner_en_modificacion,
                     salir_de_modificacion)
from .auth import (HASH_FALSO, comprobar_referencias, configurado, crear_sesion,
                   cerrar_sesion, es_admin, exigir, filtro_gastos, filtro_responsable, fijar_responsable,
                   exigir_admin, proveedores_suyos, sin_clientes, ve_clientes,
                   limpiar_intentos, obras_suyas, clientes_suyos, publico, puede,
                   registrar_intento, profesional_por_defecto, responsable_por_defecto, sesion_actual,
                   usuario_por_email, verificar_password)

router = APIRouter(prefix="/api/admin", tags=["panel"])

# El CRUD genérico va en su propio router porque /{recurso} es un comodín
# que se tragaría rutas concretas como /dashboard. main.py lo incluye
# DESPUÉS de `router`, así que las rutas específicas ganan siempre.
router_crud = APIRouter(prefix="/api/admin", tags=["panel"])


# ═══ Login ═══════════════════════════════════════════════════════════════

class Credenciales(BaseModel):
    email: str
    password: str
    # «Mantener la sesión iniciada»: la sesión dura días en vez de horas.
    recordar: bool = False


def _ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "desconocida"


@router.get("/estado")
def estado():
    """Permite al panel avisar si aún no se ha configurado la contraseña."""
    return {"configurado": configurado()}


@router.post("/login")
def login(cred: Credenciales, request: Request):
    ip = _ip(request)

    if not configurado():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "El panel no tiene credenciales configuradas todavía.",
        )

    if not registrar_intento(ip):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Demasiados intentos fallidos. Prueba de nuevo en un rato.",
        )

    u = usuario_por_email(cred.email)
    # Se calcula el hash aunque el correo no exista, contra uno que nadie
    # conoce, para no revelar por tiempos de respuesta si el usuario existe.
    pass_ok = verificar_password(cred.password, (u or {}).get("password_hash") or HASH_FALSO)
    if not (u and u["activo"] and u.get("password_hash") and pass_ok):
        accesos.registrar("fallo", cred.email, u)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Email o contraseña incorrectos")

    limpiar_intentos(ip)
    token, expira = crear_sesion(u, cred.recordar)
    accesos.registrar("ok", u["email"], u)
    return {"token": token, "expira": expira, "email": u["email"], "usuario": publico(u)}


@router.post("/logout")
def logout(request: Request, _: dict = Depends(sesion_actual)):
    cabecera = request.headers.get("authorization", "")
    if cabecera.lower().startswith("bearer "):
        cerrar_sesion(cabecera[7:].strip())
    return {"ok": True}


# ═══ Generador de CRUD ═══════════════════════════════════════════════════

class Tabla:
    def __init__(self, nombre: str, campos: list[str], orden: str = "id DESC",
                 obligatorios: tuple[str, ...] = (), validar=None,
                 modulo: str = "", lectura: tuple[str, ...] = (),
                 responsable: bool = False, defectos: dict | None = None,
                 presentes: tuple[str, ...] = ()):
        self.nombre = nombre
        self.campos = campos
        self.orden = orden
        self.obligatorios = obligatorios
        # Comprobaciones propias de la tabla, además de los obligatorios.
        # Recibe (datos nuevos, registro guardado o None al crear).
        self.validar = validar
        # Módulo que hace falta para crear, editar o borrar.
        self.modulo = modulo
        # Módulos con los que se puede leer la lista. Es más amplio que el de
        # escritura porque otros módulos la necesitan para sus desplegables:
        # quien hace presupuestos tiene que poder elegir entre sus clientes
        # aunque no tenga la pestaña Clientes.
        self.lectura = lectura or (modulo,)
        # Si cada fila tiene responsable (usuario_id) y un miembro solo ve las suyas.
        self.responsable = responsable
        # Qué poner en columnas NOT NULL que la base no rellena sola. El
        # formulario de la web siempre manda correo y mensaje; una solicitud
        # apuntada a mano en el panel puede no tenerlos, y sin esto el INSERT
        # revienta contra la restricción en vez de guardarse a medias.
        self.defectos = defectos or {}
        # Campos que el alta tiene que traer, aunque sea vacíos a propósito. Un
        # gasto dice a qué obra va o que no va a ninguna (gasto de empresa);
        # lo que no vale es que no diga nada.
        self.presentes = presentes

    def limpiar(self, datos: dict, creando: bool = False) -> dict:
        """Se queda solo con columnas conocidas: nadie inyecta campos raros.

        Al crear se descartan además los valores nulos. Varias columnas son
        NOT NULL con valor por defecto (iva 21, fecha de hoy, importe 0…):
        mandar NULL explícito revienta la restricción en vez de dejar que
        el valor por defecto haga su trabajo. Al editar sí se conservan,
        para poder vaciar un campo a propósito.
        """
        d = {k: v for k, v in datos.items() if k in self.campos}
        if creando:
            d = {k: v for k, v in d.items() if v is not None and v != ""}
        return d


# Quién necesita leer cada lista para sus desplegables.
# Partes de horas y notas también: sus formularios eligen cliente y obra, y
# sin poder leer esas listas la pestaña entera daba «No tienes acceso».
_LEE_CLIENTES = ("clientes", "obras", "agenda", "presupuestos", "proformas", "facturas",
                 "costes", "solicitudes", "visitas", "tiempos", "notas")
_LEE_OBRAS = ("obras", "agenda", "presupuestos", "proformas", "facturas", "costes", "stock",
              "notas", "tiempos")

TABLAS = {
    "clientes": Tabla("clientes",
        ["nombre", "apellidos", "nif", "email", "telefono", "direccion", "numero",
         "piso", "cp", "ciudad", "ayuntamiento", "provincia", "notas",
         "resena_pedida", "origen", "tipo", "horario", "google_place_id", "google_descartado", "sociedad_id",
         "subcontratista", "subcontratista_id"],
        obligatorios=("nombre",),
        validar=lambda d, existente: (completar_cliente(d, existente), completar_ficha(d, existente),
                                      subcontratistas.completar_cliente(d, existente)),
        modulo="clientes", lectura=_LEE_CLIENTES, responsable=True),
    "profesionales": Tabla("profesionales",
        ["nombre", "categoria", "telefono", "email", "nif", "ciudades",
         "provincia", "tarifa_hora", "autonomo", "activo", "notas"],
        obligatorios=("nombre", "categoria"),
        modulo="profesionales", lectura=("profesionales", "agenda", "obras", "costes", "tiempos")),
    "proveedores": Tabla("proveedores",
        ["nombre", "nif", "telefono", "email", "categoria", "notas"],
        obligatorios=("nombre",),
        modulo="proveedores", lectura=("proveedores", "stock", "costes")),
    "obras": Tabla("obras",
        ["titulo", "cliente_id", "cliente_final_id", "presupuesto_id", "direccion", "numero",
         "piso", "cp", "ciudad", "ayuntamiento", "provincia", "estado",
         "fecha_inicio", "fecha_fin_prevista",
         "fecha_fin_real", "importe_venta", "notas", "sociedad_id"],
        obligatorios=("titulo",),
        validar=lambda d, existente: (completar_obra(d, existente), subcontratistas.completar_final(d, existente)),
        modulo="obras", lectura=_LEE_OBRAS, responsable=True),
    "costes": Tabla("costes",
        ["obra_id", "profesional_id", "proveedor_id", "categoria", "concepto",
         "importe", "iva", "lineas", "fecha", "factura_ref", "estado", "notas",
         "motivo", "visita_id", "cliente_id", "cliente_final_id", "sociedad_id"],
        orden="fecha DESC, id DESC", obligatorios=("concepto",),
        validar=completar_gasto,
        modulo="costes", responsable=True),
    "tiempos": Tabla("tiempos",
        ["obra_id", "profesional_id", "fecha", "concepto", "segundos", "notas",
         "motivo", "visita_id"],
        orden="fecha DESC, id DESC", validar=completar_parte,
        modulo="tiempos", responsable=True),
    "ingresos": Tabla("ingresos",
        ["obra_id", "cliente_id", "concepto", "importe", "iva", "fecha",
         "factura_ref", "cobrado", "notas", "sociedad_id"],
        orden="fecha DESC, id DESC", obligatorios=("concepto",),
        modulo="facturas", lectura=("facturas", "contabilidad"), responsable=True),
    "stock": Tabla("stock",
        ["referencia", "nombre", "categoria", "unidad", "cantidad", "minimo",
         "precio_unitario", "proveedor_id", "ubicacion"],
        orden="nombre COLLATE NOCASE", obligatorios=("nombre",),
        modulo="stock"),
    "solicitudes": Tabla("solicitudes",
        ["nombre", "email", "telefono", "servicio", "mensaje", "estado",
         "notas", "cliente_id", "cliente_final_id", "origen", "procedencia"],
        obligatorios=("nombre",), defectos={"email": "", "mensaje": ""},
        validar=completar_solicitud,
        # Quien hace visitas o presupuestos elige de qué solicitud salen (solo
        # ve las suyas: van por responsable).
        modulo="solicitudes", lectura=("solicitudes", "visitas", "presupuestos"), responsable=True),
    "citas": Tabla("citas",
        ["titulo", "tipo", "inicio", "fin", "profesional_id", "cliente_id",
         "obra_id", "direccion", "estado", "notas",
         "cancelada_por", "motivo_cancelacion", "avisos", "visita_id", "cliente_final_id"],
        orden="inicio DESC", obligatorios=("titulo", "inicio"),
        validar=validar_cita,
        modulo="agenda", responsable=True),
    # La lista, el borrado y las fotos van en visitas.py; aquí solo el alta y
    # la edición. Sin cliente no hay visita: es a casa de alguien.
    "visitas": Tabla("visitas",
        ["titulo", "cliente_id", "cliente_final_id", "fecha", "hora", "direccion", "notas", "solicitud_id",
         "descartada"],
        orden="fecha DESC, id DESC", obligatorios=("cliente_id",),
        validar=lambda d, existente: _con_cliente(d, existente),
        modulo="visitas", lectura=("visitas", "presupuestos", "certificados", "agenda", "costes", "tiempos"),
        responsable=True),
    # Lo último que se ha tocado, arriba: una nota vieja que se retoca vuelve
    # a estar al día.
    "notas": Tabla("notas",
        ["titulo", "contenido", "obra_id", "cliente_id", "cliente_final_id"],
        orden="COALESCE(actualizado, creado) DESC, id DESC", obligatorios=("contenido",),
        validar=lambda d, _: _sellar_nota(d),
        modulo="notas", responsable=True),
}


def _sellar_nota(d: dict):
    """Una nota vacía no es una nota; y cada cambio deja la hora."""
    if "contenido" in d and not str(d["contenido"] or "").strip():
        raise HTTPException(422, "La nota está vacía.")
    d["actualizado"] = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _con_cliente(d: dict, existente: dict | None = None):
    """Al editar una visita tampoco se le puede quitar el cliente. Y una visita
    nueva sale de una solicitud: el flujo empieza siempre ahí."""
    if "cliente_id" in d and not d["cliente_id"]:
        raise HTTPException(422, "Una visita tiene que ser de un cliente.")
    if d.get("hora") and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(d["hora"])):
        raise HTTPException(422, "La hora de la visita no es válida.")
    if existente is None and not d.get("solicitud_id"):
        raise HTTPException(422, "Una visita sale siempre de una solicitud: elige de cuál.")


def _presupuesto_a_la_obra(obra_id: int, d: dict, antes: int | None = None):
    """El presupuesto elegido en una obra queda también apuntando a ella.

    La relación se guarda en los dos lados (obras.presupuesto_id y
    presupuestos.obra_id). Si solo se escribe uno, la lista de presupuestos
    enseña un guion en la obra de un presupuesto que sí tiene obra.

    `antes` es el presupuesto que tenía la obra: si cambia, el viejo se suelta
    (pedido el 2026-12-24). Si no, la obra saldría en los dos.
    """
    if d.get("presupuesto_id"):
        with db.tx() as con:
            if antes and str(antes) != str(d["presupuesto_id"]):
                con.execute("UPDATE presupuestos SET obra_id = NULL, en_obra = 0 WHERE id = ? AND obra_id = ?",
                            (antes, obra_id))
            con.execute("UPDATE presupuestos SET obra_id = ? WHERE id = ?",
                        (obra_id, d["presupuesto_id"]))
            # Y la obra sin cliente se queda con el de su presupuesto.
            con.execute("""UPDATE obras SET cliente_id = (SELECT cliente_id FROM presupuestos WHERE id = ?)
                           WHERE id = ? AND cliente_id IS NULL""", (d["presupuesto_id"], obra_id))
        # Con el principal nuevo puede haber otros que también suman.
        recalcular_obra(obra_id)


class PresupuestosDeObra(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=100)
    titulo: str | None = Field(default=None, max_length=300)


@router.put("/obras/{id_}/presupuestos")
def elegir_presupuestos(id_: int, p: PresupuestosDeObra, u: dict = Depends(sesion_actual)):
    """Los presupuestos que lleva una obra, elegidos desde su ficha: su importe
    es la suma. Los que se quitan quedan sin obra. El principal (del que salen
    las notas) no cambia mientras siga entre los elegidos."""
    exigir(u, "obras")
    exigir(u, "presupuestos")
    obra = _fila_visible(TABLAS["obras"], u, id_)
    ids = list(dict.fromkeys(p.ids))
    cond, params = filtro_responsable(u)
    suyos = {id_, None}
    for pid in ids:
        pre = db.fila(f"SELECT id, numero, estado, obra_id, en_obra FROM presupuestos WHERE id = ? AND {cond}", (pid, *params))
        if not pre:
            raise HTTPException(404, "Uno de los presupuestos no existe o no lo llevas tú.")
        nombre = pre["numero"] or f"#{pid}"
        # Un enlace antiguo que en la otra obra no suma no la deja sin nada.
        if (pre["en_obra"] and pre["obra_id"] not in suyos) or db.escalar(
                "SELECT COUNT(*) FROM obras WHERE presupuesto_id = ? AND id != ?", (pid, id_)):
            raise HTTPException(409, f"El presupuesto {nombre} ya es de otra obra.")
        if pre["estado"] == "cancelado" and pid != obra.get("presupuesto_id"):
            raise HTTPException(409, f"El presupuesto {nombre} está cancelado.")
    principal = obra["presupuesto_id"] if obra.get("presupuesto_id") in ids else ids[0]
    marcas = ", ".join("?" * len(ids))
    with db.tx() as con:
        con.execute(f"UPDATE presupuestos SET obra_id = NULL, en_obra = 0 WHERE obra_id = ? AND id NOT IN ({marcas})",
                    (id_, *ids))
        con.execute(f"UPDATE presupuestos SET obra_id = ?, en_obra = 1 WHERE id IN ({marcas})", (id_, *ids))
        con.execute("UPDATE obras SET presupuesto_id = ?, titulo = COALESCE(?, titulo) WHERE id = ?",
                    (principal, (p.titulo or "").strip() or None, id_))
        # Con otro principal, una obra sin cliente final toma el suyo.
        if principal != obra.get("presupuesto_id"):
            con.execute("""UPDATE obras SET cliente_final_id = (SELECT cliente_final_id FROM presupuestos WHERE id = ?)
                           WHERE id = ? AND cliente_final_id IS NULL
                             AND cliente_id = (SELECT cliente_id FROM presupuestos WHERE id = ?)""",
                        (principal, id_, principal))
    recalcular_obra(id_)
    al_guardar_obra(id_)
    cita_de_obra(id_)
    return sin_clientes(u, db.fila("SELECT * FROM obras WHERE id = ?", (id_,)))


def _importe_de_obra(d: dict):
    """El importe de una obra lo pone el presupuesto, no quien teclea.

    En el panel no hay casilla que escribir: se elige el presupuesto y el
    importe sale de sus líneas. Aquí se vuelve a calcular en vez de fiarse
    del número que llegue, porque si el presupuesto se retoca luego, lo que
    vale es lo que pone el presupuesto y no lo que se guardó aquel día.

    Quitar el presupuesto no pone la obra a cero: se queda con el importe que
    tuviera. Las obras de antes de esto llevan el suyo escrito a mano y
    borrarlo por un descuido sería perder el dato.

    Es la base imponible, sin IVA: los gastos se suman sin IVA y el margen
    solo cuadra si los dos lados van igual. El IVA no es de la empresa.
    """
    if "presupuesto_id" not in d:
        return
    if not d["presupuesto_id"]:
        d.pop("importe_venta", None)
        return
    lineas = db.filas("SELECT * FROM presupuesto_lineas WHERE presupuesto_id = ?",
                      (d["presupuesto_id"],))
    d["importe_venta"] = totales(lineas)["base"]


def _tabla(recurso: str) -> Tabla:
    t = TABLAS.get(recurso)
    if not t:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurso desconocido")
    return t


def _visibles(t: Tabla, u: dict) -> tuple[str, tuple]:
    """Condición WHERE con las filas de esa tabla que puede ver el usuario.

    Las citas son la excepción: un miembro vinculado a una ficha de
    profesional ve también las citas donde figura como profesional, aunque
    las haya creado otra persona. Es su agenda.
    """
    if t.nombre == "proveedores":
        return proveedores_suyos(u)
    if not t.responsable:
        return "1=1", ()
    if t.nombre == "citas" and not es_admin(u) and u.get("profesional_id"):
        return f"(usuario_id = ? OR {de_profesional('')})", (u["id"], u["profesional_id"])
    # Los partes a su nombre son suyos aunque los apuntara el administrador.
    if t.nombre == "tiempos" and not es_admin(u) and u.get("profesional_id"):
        return "(usuario_id = ? OR profesional_id = ?)", (u["id"], u["profesional_id"])
    # Y los gastos a su nombre: la mano de obra de sus partes y lo que el
    # administrador le apunte (no los puede cambiar: ver _gasto_intocable).
    if t.nombre == "costes":
        cond, params = filtro_gastos(u)
        if not es_admin(u) and u.get("profesional_id"):
            return f"({cond} OR profesional_id = ?)", (*params, u["profesional_id"])
        return cond, params
    return filtro_responsable(u)


def _fila_visible(t: Tabla, u: dict, id_: int) -> dict:
    cond, params = _visibles(t, u)
    fila = db.fila(f"SELECT * FROM {t.nombre} WHERE id = ? AND {cond}", (id_, *params))
    if not fila:
        raise HTTPException(404, "No encontrado")
    return fila


@router_crud.get("/{recurso}")
def listar(recurso: str, u: dict = Depends(sesion_actual)):
    t = _tabla(recurso)
    exigir(u, *t.lectura)
    cond, params = _visibles(t, u)
    # En las listas (los desplegables) un miembro ve también las obras en las
    # que está asignado y sus clientes, para poder echarles partes y notas.
    # Editarlas o borrarlas sigue siendo solo de quien las lleva.
    if t.nombre == "obras":
        cond, params = obras_suyas(u)
    elif t.nombre == "clientes":
        cond, params = clientes_suyos(u)
    extra = ""
    # Cada parte con lo que genera: su gasto de mano de obra y si está pagado.
    if t.nombre == "tiempos":
        extra = (", (SELECT importe FROM costes WHERE tiempo_id = tiempos.id) AS importe"
                 ", (SELECT pagado FROM costes WHERE tiempo_id = tiempos.id) AS pagado"
                 ", (SELECT estado FROM costes WHERE tiempo_id = tiempos.id) AS estado_gasto"
                 ", (SELECT iva FROM costes WHERE tiempo_id = tiempos.id) AS iva_gasto")
    # Si hay una petición de edición esperando al administrador.
    if t.nombre == "costes":
        extra = (", EXISTS (SELECT 1 FROM tareas tr WHERE tr.coste_id = costes.id"
                 f" AND tr.tipo = '{TIPO_EDITAR_GASTO}' AND tr.estado = 'pendiente') AS edicion_pendiente")
    filas = db.filas(f"SELECT *{extra} FROM {t.nombre} WHERE {cond} ORDER BY {t.orden}", params)
    # Cada gasto con su tique (ids de fotos y archivos), para el formulario.
    if t.nombre == "costes":
        tiques_de(filas)
    if t.nombre == "citas":
        con_profesionales(filas)
    return sin_clientes(u, filas)


@router_crud.post("/{recurso}", status_code=201)
def crear(recurso: str, datos: dict[str, Any], u: dict = Depends(sesion_actual)):
    t = _tabla(recurso)
    exigir(u, t.modulo)
    d = t.limpiar(datos, creando=True)
    if t.nombre == "obras" and not es_admin(u):
        d.pop("importe_venta", None)
    for campo in t.presentes:
        if campo not in datos:
            raise HTTPException(422, f"Falta el campo obligatorio: {campo}")
    for campo in t.obligatorios:
        if not str(d.get(campo, "")).strip():
            raise HTTPException(422, f"Falta el campo obligatorio: {campo}")
    # El flujo es visita → presupuesto → obra → factura: una obra nueva sale
    # siempre de un presupuesto. Las de antes de esta regla se quedan como
    # están; solo se exige al crear.
    if t.nombre == "obras" and not d.get("presupuesto_id"):
        raise HTTPException(422, "Una obra sale siempre de un presupuesto: elige de cuál.")
    if not d:
        raise HTTPException(422, "No hay datos que guardar")
    for col, porDefecto in t.defectos.items():
        d.setdefault(col, porDefecto)
    if t.responsable:
        fijar_responsable(u, datos, d, creando=True)
    # Una cita nueva de un miembro es suya como profesional: no puede poner
    # a otro (pedido el 2026-11-30). Sin ficha de profesional, sin profesional.
    if t.nombre == "citas" and not es_admin(u):
        d["profesional_id"] = u.get("profesional_id")
    # El administrador puede poner varios profesionales: el primero queda
    # como principal (citas.profesional_id) y todos en cita_profesionales.
    pros_cita = None
    if t.nombre == "citas":
        if es_admin(u) and "profesionales" in datos:
            pros_cita = lista_profesionales(datos["profesionales"])
            if pros_cita:
                d["profesional_id"] = pros_cita[0]
            else:
                d.pop("profesional_id", None)
        else:
            pros_cita = [d["profesional_id"]] if d.get("profesional_id") else []
    if t.nombre == "tiempos" and not es_admin(u):
        d["profesional_id"] = u.get("profesional_id")
        d["aviso_admin"] = 1
        comprobar_obra(u, d.get("obra_id"))
    validar_gasto = None
    avisar_a = None
    if t.nombre == "costes":
        # Los gastos los lleva el responsable por defecto, los apunte quien los
        # apunte (pedido el 2026-12-26). Quien lo apuntó lo sigue viendo.
        d["apuntado_por"] = u["id"]
        if not es_admin(u):
            d["usuario_id"] = responsable_por_defecto() or u["id"]
        elif "profesional_id" not in datos:
            d["profesional_id"] = profesional_por_defecto()
        # Lo que apunta un miembro entra a validar: el estado no lo elige él.
        # Y el gasto es suyo: el profesional es su ficha, no otro.
        if not es_admin(u):
            _sin_mano_de_obra(d)
            d["profesional_id"] = u.get("profesional_id")
            if d["profesional_id"] is None:
                d.pop("profesional_id")
            validar_gasto = estado_con_clave("validacion")
            if validar_gasto:
                d["estado"] = validar_gasto["nombre"]
    comprobar_referencias(u, d)
    if t.nombre == "obras":
        _importe_de_obra(d)
        # Si no se dice nada del cliente final, el de su presupuesto.
        if d.get("presupuesto_id") and "cliente_final_id" not in datos:
            p = db.fila("SELECT cliente_id, cliente_final_id FROM presupuestos WHERE id = ?", (d["presupuesto_id"],))
            if p and p["cliente_final_id"] and d.get("cliente_id") in (None, p["cliente_id"]):
                d["cliente_final_id"] = p["cliente_final_id"]
    if t.validar:
        t.validar(d, None)
    sociedades.completar(t.nombre, d)
    cols = ", ".join(d)
    marcas = ", ".join("?" for _ in d)
    with db.tx() as con:
        cur = con.execute(f"INSERT INTO {t.nombre} ({cols}) VALUES ({marcas})",
                          tuple(d.values()))
        nuevo = cur.lastrowid
        if t.nombre == "tiempos":
            gasto_de_parte(con, nuevo)
        # Una cita nueva avisa a quien lleva su obra y al profesional que va:
        # una tarea y un correo (después de guardar) a cada uno, también si la
        # pone él mismo.
        if t.nombre == "citas":
            fijar_profesionales(con, nuevo, pros_cita)
            avisar_a = destinatarios_cita(con, d.get("obra_id"), pros_cita)
            for uid, _ in avisar_a:
                con.execute("""INSERT INTO tareas (tipo, titulo, obra_id, cita_id, solicita_id, usuario_id)
                               VALUES (?, ?, ?, ?, ?, ?)""",
                            (TIPO_CITA, f"Cita nueva: {d.get('titulo') or ''}".strip(),
                             d.get("obra_id"), nuevo, u["id"], uid))
        # Un proveedor que da de alta un miembro queda entre los suyos: si no,
        # no lo vería después de crearlo.
        if t.nombre == "proveedores" and not es_admin(u):
            con.execute("INSERT OR IGNORE INTO usuario_proveedores (usuario_id, proveedor_id) VALUES (?, ?)",
                        (u["id"], nuevo))
        if validar_gasto:
            con.execute("""INSERT INTO tareas (tipo, titulo, obra_id, coste_id, solicita_id)
                           VALUES (?, ?, ?, ?, ?)""",
                        (TIPO_VALIDAR_GASTO, f"Aprobar gasto: {d.get('concepto') or ''}".strip(),
                         d.get("obra_id"), nuevo, u["id"]))
    if t.nombre == "obras":
        _presupuesto_a_la_obra(nuevo, d)
        al_guardar_obra(nuevo)
        cita_de_obra(nuevo)
    if t.nombre == "visitas":
        db.solicitud_atendida(d.get("solicitud_id"))
    if avisar_a:
        avisar_cita(nuevo, avisar_a, u["id"])
    return _con_extra(t, u, db.fila(f"SELECT * FROM {t.nombre} WHERE id = ?", (nuevo,)))


def _con_extra(t: Tabla, u: dict, fila: dict | None) -> dict | None:
    """La fila guardada tal como la devuelve la lista (la cita, con sus
    profesionales)."""
    if fila and t.nombre == "citas":
        con_profesionales([fila])
    return sin_clientes(u, fila)


@router_crud.put("/{recurso}/{id_}")
def actualizar(recurso: str, id_: int, datos: dict[str, Any],
               u: dict = Depends(sesion_actual)):
    t = _tabla(recurso)
    exigir(u, t.modulo)
    existente = _fila_visible(t, u, id_)
    _gasto_intocable(t, u)
    d = t.limpiar(datos)
    destapar(u, d, existente)
    # El importe de la obra no lo ve ni lo pone un miembro: sale del presupuesto.
    if t.nombre == "obras" and not es_admin(u):
        d.pop("importe_venta", None)
    # Un campo vaciado en el formulario llega como null. En las columnas NOT
    # NULL con valor por defecto (el email y el mensaje de una solicitud
    # apuntada en el panel) eso reventaba el UPDATE: se guarda el defecto.
    for col, porDefecto in t.defectos.items():
        if col in d and d[col] is None:
            d[col] = porDefecto
    # Quien no ve clientes no puede cambiar el de una fila: tampoco quitarlo
    # sin querer al guardar un formulario donde ese campo no le sale.
    if not ve_clientes(u):
        d.pop("cliente_id", None)
        d.pop("cliente_final_id", None)
    # La solicitud lleva el nombre de su cliente, que se elige de la lista.
    if t.nombre == "solicitudes" and "cliente_id" in d:
        if d["cliente_id"] in (None, ""):
            raise HTTPException(422, "Elige el cliente de la lista. Si es nuevo, dalo de alta antes en Clientes.")
        cli = db.fila("SELECT * FROM clientes WHERE id = ?", (d["cliente_id"],))
        if not cli:
            raise HTTPException(422, "Ese cliente no existe.")
        d["nombre"] = _nombre_cliente(cli)
    if t.nombre == "solicitudes" and "cliente_final_id" in d:
        d["cliente_final_id"] = _final_de_solicitud(
            d["cliente_final_id"], d.get("cliente_id", existente.get("cliente_id")))
    if t.responsable:
        fijar_responsable(u, datos, d, creando=False)
    pros_cita = None
    if t.nombre == "citas" and es_admin(u) and "profesionales" in datos:
        pros_cita = lista_profesionales(datos["profesionales"])
        d["profesional_id"] = pros_cita[0] if pros_cita else None
    if not d:
        raise HTTPException(422, "No hay datos que actualizar")
    # En una cita, un miembro solo puede ponerse a sí mismo de profesional
    # (o dejar el que ya tenía, si se lo puso el administrador).
    if t.nombre == "citas" and not es_admin(u) and "profesional_id" in d \
            and d["profesional_id"] not in (existente.get("profesional_id"), u.get("profesional_id")):
        raise HTTPException(403, "En tus citas el profesional solo puedes ser tú.")
    if t.nombre == "tiempos" and not es_admin(u):
        d.pop("profesional_id", None)
        if d.get("obra_id") and d["obra_id"] != existente.get("obra_id"):
            comprobar_obra(u, d["obra_id"])
    comprobar_referencias(u, d, existente)
    if t.nombre == "obras":
        _importe_de_obra(d)
    if t.validar:
        t.validar(d, existente)
    sociedades.completar(t.nombre, d, existente)
    sets = ", ".join(f"{k} = ?" for k in d)
    avisar_a = None
    with db.tx() as con:
        cur = con.execute(f"UPDATE {t.nombre} SET {sets} WHERE id = ?",
                          (*d.values(), id_))
        if cur.rowcount == 0:
            raise HTTPException(404, "No encontrado")
        # Los profesionales de la cita. A los que entran nuevos se les avisa
        # como al poner una cita: tarea y correo.
        if t.nombre == "citas":
            antes = profesionales_de(con, id_)
            if pros_cita is not None:
                fijar_profesionales(con, id_, pros_cita)
            elif "profesional_id" in d:
                cambiar_principal(con, id_, existente.get("profesional_id"), d["profesional_id"])
            nuevos = [p for p in profesionales_de(con, id_) if p not in antes]
            if nuevos:
                ya = {uid for uid, _ in destinatarios_cita(con, None, antes)}
                avisar_a = [(uid, "profesional") for uid, _ in destinatarios_cita(con, None, nuevos)
                            if uid not in ya]
                titulo = d.get("titulo", existente.get("titulo")) or ""
                for uid, _ in avisar_a:
                    con.execute("""INSERT INTO tareas (tipo, titulo, obra_id, cita_id, solicita_id, usuario_id)
                                   VALUES (?, ?, ?, ?, ?, ?)""",
                                (TIPO_CITA, f"Cita nueva: {titulo}".strip(),
                                 d.get("obra_id", existente.get("obra_id")), id_, u["id"], uid))
        # Un parte rehace su gasto; un profesional con otra tarifa, los de
        # todos sus partes.
        if t.nombre == "tiempos":
            gasto_de_parte(con, id_)
        if t.nombre == "profesionales" and ("tarifa_hora" in d or "autonomo" in d):
            gastos_del_profesional(con, id_)
        if t.nombre == "costes":
            _cerrar_validacion(con, id_)
    if t.nombre == "obras":
        _presupuesto_a_la_obra(id_, d, existente.get("presupuesto_id"))
        al_guardar_obra(id_)
        cita_de_obra(id_)
    if avisar_a:
        avisar_cita(id_, avisar_a, u["id"])
    return _con_extra(t, u, db.fila(f"SELECT * FROM {t.nombre} WHERE id = ?", (id_,)))


@router_crud.delete("/{recurso}/{id_}")
def borrar(recurso: str, id_: int, u: dict = Depends(sesion_actual)):
    t = _tabla(recurso)
    exigir(u, t.modulo)
    fila = _fila_visible(t, u, id_)
    _gasto_intocable(t, u)
    # Una cita que se borra avisa a los mismos que al ponerla (tarea y
    # correo), también si la borra uno de ellos. Lo que se cuenta se guarda antes.
    aviso_borrada = None
    if t.nombre == "citas":
        with db.tx() as con:
            dest = destinatarios_cita(con, fila.get("obra_id"), profesionales_de(con, id_))
        if dest:
            aviso_borrada = (cita_formateada(id_), dest)
    with db.tx() as con:
        # La cita que se creó sola con la obra se va con ella (agenda.cita_de_obra).
        if t.nombre == "obras" and fila.get("cita_id"):
            con.execute("DELETE FROM tareas WHERE cita_id = ?", (fila["cita_id"],))
            con.execute("DELETE FROM citas WHERE id = ?", (fila["cita_id"],))
        if t.nombre == "citas":
            con.execute("DELETE FROM tareas WHERE cita_id = ?", (id_,))
            if aviso_borrada and aviso_borrada[0]:
                c = aviso_borrada[0][False]
                for uid, _ in aviso_borrada[1]:
                    con.execute("""INSERT INTO tareas (tipo, titulo, obra_id, solicita_id, usuario_id, cambios)
                                   VALUES (?, ?, ?, ?, ?, ?)""",
                                (TIPO_CITA_BORRADA, f"Cita borrada: {c['titulo'] or ''}".strip(),
                                 fila.get("obra_id"), u["id"], uid,
                                 json.dumps({"titulo": c["titulo"], "inicio": c["inicio"],
                                             "direccion": c["direccion_efectiva"]}, ensure_ascii=False)))
        if t.nombre == "costes":
            con.execute("DELETE FROM tareas WHERE coste_id = ?", (id_,))
            # El tique va con el gasto (por si la base no aplica las claves foráneas).
            con.execute("DELETE FROM gasto_archivo_trozos WHERE archivo_id IN "
                        "(SELECT id FROM gasto_archivos WHERE coste_id = ?)", (id_,))
            con.execute("DELETE FROM gasto_archivos WHERE coste_id = ?", (id_,))
            con.execute("DELETE FROM gasto_fotos WHERE coste_id = ?", (id_,))
        cur = con.execute(f"DELETE FROM {t.nombre} WHERE id = ?", (id_,))
        if cur.rowcount == 0:
            raise HTTPException(404, "No encontrado")
    if aviso_borrada:
        avisar_cita_borrada(aviso_borrada[0], aviso_borrada[1], u["id"])
    return {"ok": True}


# ═══ Flujo de los gastos ═════════════════════════════════════════════════
#
# Un miembro solo da de alta gastos; no los edita ni los borra.
#   1. Lo que apunta entra en «Pendiente de aprobación» y le sale al
#      administrador una tarea para validarlo.
#   2. Al validarlo pasa a «Pendiente de cobro» (y de ahí, a pagado, cuando lo
#      decida el administrador).
#   3. Si el miembro necesita cambiar algo, pide la modificación: manda los
#      cambios y el motivo, el gasto pasa a «Modificación solicitada» y al
#      administrador le sale una tarea. Al aprobarla, el gasto vuelve al estado
#      que tenía y se le aplican los cambios; si la rechaza, solo vuelve.
# Los estados de validación y cobro se reconocen por su clave en gasto_estados,
# no por el nombre: el administrador los puede renombrar.

# Lo que un miembro no puede proponer cambiar: el estado y el responsable los
# lleva el administrador, y el profesional es siempre él.
_NO_PROPONIBLE = ("estado", "usuario_id", "profesional_id")


def _es_mano_de_obra(categoria) -> bool:
    return str(categoria or "").strip().lower() == "mano de obra"


def _sin_mano_de_obra(d: dict):
    """Un miembro no imputa mano de obra a mano: sale del parte de horas
    (tiempos.gasto_de_parte). Si no dice categoría, la primera que no lo sea."""
    if not d.get("categoria"):
        fila = db.fila("SELECT nombre FROM gasto_categorias WHERE lower(trim(nombre)) != 'mano de obra' "
                       "ORDER BY orden, id LIMIT 1")
        if fila:
            d["categoria"] = fila["nombre"]
        return
    if _es_mano_de_obra(d["categoria"]):
        raise HTTPException(422, "La mano de obra no se apunta como gasto: se imputa con el parte de horas.")


def _gasto_intocable(t: Tabla, u: dict):
    if t.nombre == "costes" and not es_admin(u):
        raise HTTPException(403, "Los gastos no se pueden cambiar directamente: "
                                 "pide la edición y la aprobará el administrador.")


def _cerrar_validacion(con, coste_id: int):
    """Si el gasto ya no está en validación (lo validó o le cambió el estado
    el administrador), su tarea de validar deja de estar pendiente. En
    «Modificación solicitada» sigue abierta: puede volver a validación."""
    con.execute(
        """UPDATE tareas SET estado = 'hecha', hecha_el = datetime('now')
           WHERE coste_id = ? AND tipo = ? AND estado = 'pendiente'
             AND NOT EXISTS (SELECT 1 FROM costes g JOIN gasto_estados e ON e.nombre = g.estado
                             WHERE g.id = ? AND e.clave IN ('validacion', 'modificacion'))""",
        (coste_id, TIPO_VALIDAR_GASTO, coste_id))


def _validar_gasto(coste_id: int) -> dict:
    g = db.fila("SELECT * FROM costes WHERE id = ?", (coste_id,))
    if not g:
        raise HTTPException(404, "Ese gasto ya no existe.")
    cobro = estado_con_clave("cobro")
    if not cobro:
        raise HTTPException(409, "Falta el estado «Pendiente de cobro» en Gastos → Estados.")
    with db.tx() as con:
        con.execute("UPDATE costes SET estado = ?, pagado = ? WHERE id = ?",
                    (cobro["nombre"], cobro["pagado"], coste_id))
        _cerrar_validacion(con, coste_id)
    return db.fila("SELECT * FROM costes WHERE id = ?", (coste_id,))


@router.post("/costes/{id_}/validar")
def validar_gasto(id_: int, u: dict = Depends(sesion_actual)):
    """El administrador da por bueno el gasto: pasa a pendiente de cobro."""
    exigir_admin(u)
    return _validar_gasto(id_)


class PagoGastos(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=5000)
    estado: str = Field(min_length=1, max_length=120)


@router.post("/costes/pagar")
def pagar_gastos(p: PagoGastos, u: dict = Depends(sesion_actual)):
    """El administrador marca varios gastos como pagados de una vez.

    O todos o ninguno: si alguno ya no existe o tiene una modificación
    esperando, no se toca nada. Los que estaban pendientes de aprobación
    quedan aprobados, como al cambiarles el estado a mano."""
    exigir_admin(u)
    e = db.fila("SELECT nombre, pagado FROM gasto_estados WHERE nombre = ? COLLATE NOCASE", (p.estado,))
    if not e or not e["pagado"]:
        raise HTTPException(422, "Ese estado no cuenta como pagado.")
    mod = estado_con_clave("modificacion")
    ids = sorted(set(p.ids))
    n = 0
    with db.tx() as con:
        for id_ in ids:
            g = con.execute("SELECT concepto, estado, pagado FROM costes WHERE id = ?", (id_,)).fetchone()
            if not g:
                raise HTTPException(404, "Uno de los gastos ya no existe. Recarga la lista.")
            if mod and g["estado"] == mod["nombre"]:
                raise HTTPException(409, f"«{g['concepto']}» tiene una modificación pedida: "
                                         "apruébala o recházala antes de pagarlo.")
            if g["pagado"]:
                continue
            con.execute("UPDATE costes SET estado = ?, pagado = 1 WHERE id = ?", (e["nombre"], id_))
            _cerrar_validacion(con, id_)
            n += 1
    return {"ok": True, "pagados": n}


class PeticionEdicion(BaseModel):
    cambios: dict[str, Any] = Field(default_factory=dict)
    motivo: str = Field(default="", max_length=1000)


@router.post("/costes/{id_}/solicitar-edicion", status_code=201)
def solicitar_edicion(id_: int, p: PeticionEdicion, u: dict = Depends(sesion_actual)):
    """Un miembro propone cambios a un gasto suyo. Se guardan en una tarea del
    administrador y no se aplican hasta que la aprueba. Una nueva petición del
    mismo gasto sustituye a la que estuviera esperando."""
    t = TABLAS["costes"]
    exigir(u, t.modulo)
    existente = _fila_visible(t, u, id_)
    d = t.limpiar(p.cambios)
    destapar(u, d, existente)
    for c in _NO_PROPONIBLE:
        d.pop(c, None)
    lineas_gasto(d, existente)
    # Solo lo que cambia de verdad (los importes, con redondeo: el panel
    # recalcula la base desde el total con IVA).
    def igual(a, b):
        if a in (None, "") and b in (None, ""):
            return True
        try:
            return abs(float(a) - float(b)) < 0.005
        except (TypeError, ValueError):
            return str(a) == str(b)
    d = {k: v for k, v in d.items() if not igual(v, existente.get(k))}
    if not d:
        raise HTTPException(422, "No has cambiado nada del gasto.")
    if "concepto" in d and not str(d["concepto"] or "").strip():
        raise HTTPException(422, "Falta el campo obligatorio: concepto")
    if "categoria" in d and not es_admin(u):
        _sin_mano_de_obra(d)
    comprobar_referencias(u, d, existente)
    completar_gasto(dict(d), existente)   # solo para comprobar la categoría
    motivo = p.motivo.strip()
    with db.tx() as con:
        # Si ya había una esperando, la nueva la sustituye y hereda el estado
        # al que hay que volver (el gasto ya está en modificación).
        anterior = con.execute("SELECT estado_previo FROM tareas WHERE coste_id = ? AND tipo = ? "
                               "AND estado = 'pendiente' ORDER BY id DESC LIMIT 1",
                               (id_, TIPO_EDITAR_GASTO)).fetchone()
        con.execute("UPDATE tareas SET estado = 'descartada', hecha_el = datetime('now') "
                    "WHERE coste_id = ? AND tipo = ? AND estado = 'pendiente'",
                    (id_, TIPO_EDITAR_GASTO))
        previo = poner_en_modificacion(con, id_) or (anterior["estado_previo"] if anterior else None)
        con.execute("""INSERT INTO tareas (tipo, titulo, obra_id, coste_id, solicita_id,
                                           cambios, motivo, estado_previo)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (TIPO_EDITAR_GASTO,
                     f"Aprobar modificación de gasto: {existente.get('concepto') or ''}".strip(),
                     existente.get("obra_id"), id_, u["id"],
                     json.dumps(d, ensure_ascii=False), motivo or None, previo))
    return {"ok": True}


@router.post("/tareas/{id_}/aprobar")
def aprobar_tarea_gasto(id_: int, u: dict = Depends(sesion_actual)):
    """Validar el gasto o aplicar la edición pedida, según la tarea."""
    exigir_admin(u)
    tarea = db.fila("SELECT * FROM tareas WHERE id = ?", (id_,))
    if not tarea or tarea["tipo"] not in (TIPO_VALIDAR_GASTO, TIPO_EDITAR_GASTO):
        raise HTTPException(404, "No encontrado")
    if tarea["estado"] != "pendiente":
        raise HTTPException(409, "Esa tarea ya no está pendiente.")
    if not tarea["coste_id"]:
        raise HTTPException(404, "Ese gasto ya no existe.")
    if tarea["tipo"] == TIPO_VALIDAR_GASTO:
        gasto = _validar_gasto(tarea["coste_id"])
    else:
        cambios = json.loads(tarea["cambios"] or "{}")
        # Primero vuelve al estado que tenía y luego se aplican los cambios
        # como si los hiciera el administrador: pasan por las mismas
        # comprobaciones que cualquier edición.
        with db.tx() as con:
            salir_de_modificacion(con, tarea["coste_id"], tarea["estado_previo"])
        gasto = actualizar("costes", tarea["coste_id"], cambios, u)
    with db.tx() as con:
        con.execute("UPDATE tareas SET estado = 'hecha', hecha_el = datetime('now') WHERE id = ?",
                    (id_,))
    return gasto


# ═══ Notificaciones (la campanita del panel) ════════════════════════════

# ═══ Ajustes sueltos del panel ══════════════════════════════════════════

# Lo que se puede guardar por aquí, con quién puede leerlo y quién tocarlo.
# Es una lista blanca a propósito: `ajustes` es una tabla de clave-valor y sin
# esto cualquiera podría escribir en cualquier clave, incluido el token de la
# agenda.
AJUSTES = {
    # Enlace corto de Google para dejar reseña, el que da el propio perfil.
    "resenas_url": {"lectura": ("clientes",), "escritura": "admin"},
}


@router.get("/ajustes/{clave}")
def ver_ajuste(clave: str, u: dict = Depends(sesion_actual)):
    a = AJUSTES.get(clave)
    if not a:
        raise HTTPException(404, "Ajuste desconocido")
    exigir(u, *a["lectura"])
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = ?", (clave,))
    return {"clave": clave, "valor": (fila or {}).get("valor") or ""}


class Ajuste(BaseModel):
    valor: str = Field(default="", max_length=500)


@router.put("/ajustes/{clave}")
def guardar_ajuste(clave: str, datos: Ajuste, u: dict = Depends(sesion_actual)):
    a = AJUSTES.get(clave)
    if not a:
        raise HTTPException(404, "Ajuste desconocido")
    if a["escritura"] == "admin" and not es_admin(u):
        raise HTTPException(403, "Solo el administrador puede cambiar esto.")
    valor = datos.valor.strip()
    if clave == "resenas_url" and valor and not valor.startswith(("http://", "https://")):
        raise HTTPException(422, "El enlace tiene que empezar por https://")
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?,?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", (clave, valor))
    return {"clave": clave, "valor": valor}


# ═══ Configuración del panel ═══════════════════════════════════════════
# Los impuestos y los datos de cada sociedad. Lo lee todo el mundo (el panel
# pinta las etiquetas con ello); se cambia en /sociedades.

@router.get("/configuracion")
def ver_configuracion(u: dict = Depends(sesion_actual)):
    return {"sociedades": sociedades.todas()}


# ═══ Ficha de cliente ═══════════════════════════════════════════════════

@router.get("/clientes/{id_}/ficha")
def ficha_cliente(id_: int, u: dict = Depends(sesion_actual)):
    """Todo lo de un cliente en una respuesta: obras, presupuestos, facturas,
    lo cobrado y lo pendiente, visitas y notas.

    Cada apartado sale solo si quien mira tiene ese módulo (si no, None), y
    dentro de él solo lo que ve: al administrador todo, a un miembro lo suyo.
    Lo cobrado y lo pendiente salen de las facturas, con IVA, que es lo que el
    cliente paga de verdad; las anuladas no cuentan.
    """
    exigir(u, "clientes")
    c = _fila_visible(TABLAS["clientes"], u, id_)
    f, p = filtro_responsable(u, "x")
    res: dict[str, Any] = {"cliente": c}

    res["obras"] = db.filas(f"""
        SELECT x.id, x.titulo, x.codigo, x.estado, x.sociedad_id, x.cliente_id, x.cliente_final_id, {venta('x')} AS importe_venta, x.fecha_inicio,
               x.fecha_fin_real, COALESCE((SELECT SUM({imp()}) FROM costes WHERE obra_id = x.id), 0) AS costes
        FROM obras x WHERE (x.cliente_id = ? OR x.cliente_final_id = ?) AND {f} ORDER BY x.id DESC""", (id_, id_, *p)) \
        if puede(u, "obras") else None

    def documentos(tabla, lineas, fk):
        # Las facturas, con su vencimiento: la ficha avisa de las vencidas.
        venc = "x.vencimiento, " if tabla == "facturas" else ""
        docs = db.filas(f"""SELECT x.id, x.numero, x.fecha, x.estado, x.obra_id, x.sociedad_id, {venc}o.titulo AS obra
                            FROM {tabla} x LEFT JOIN obras o ON o.id = x.obra_id
                            WHERE x.cliente_id = ? AND {f} ORDER BY x.fecha DESC, x.id DESC""",
                        (id_, *p))
        for d in docs:
            d.update(totales(db.filas(f"SELECT * FROM {lineas} WHERE {fk} = ?", (d["id"],))))
        return docs

    res["presupuestos"] = documentos("presupuestos", "presupuesto_lineas", "presupuesto_id") \
        if puede(u, "presupuestos") else None
    res["facturas"] = documentos("facturas", "factura_lineas", "factura_id") \
        if puede(u, "facturas") else None
    if res["facturas"] is not None:
        vivas = [x for x in res["facturas"] if x["estado"] != "anulada"]
        res["cuentas"] = {
            "facturado": round(sum(x["total"] for x in vivas), 2),
            "cobrado": round(sum(x["total"] for x in vivas if x["estado"] == "cobrada"), 2),
            "pendiente": round(sum(x["total"] for x in vivas if x["estado"] != "cobrada"), 2),
        }

    res["visitas"] = db.filas(f"""
        SELECT x.id, x.titulo, x.fecha, x.direccion, x.cliente_id, x.cliente_final_id,
               (SELECT COUNT(*) FROM visita_fotos WHERE visita_id = x.id) AS n_fotos,
               (SELECT id FROM visita_fotos WHERE visita_id = x.id ORDER BY id LIMIT 1) AS portada
        FROM visitas x WHERE (x.cliente_id = ? OR x.cliente_final_id = ?) AND {f}
        ORDER BY x.fecha DESC, x.id DESC""",
        (id_, id_, *p)) if puede(u, "visitas") else None

    # Las notas del cliente y las de sus obras.
    res["notas"] = adjuntos_de(db.filas(f"""
        SELECT x.*, o.titulo AS obra FROM notas x LEFT JOIN obras o ON o.id = x.obra_id
        WHERE ? IN (x.cliente_id, x.cliente_final_id, o.cliente_id, o.cliente_final_id) AND {f}
        ORDER BY COALESCE(x.actualizado, x.creado) DESC, x.id DESC""", (id_, *p))) \
        if puede(u, "notas") else None
    res["citas"] = agenda_de_cliente(u, id_)
    return res


@router.get("/notificaciones")
def notificaciones(u: dict = Depends(sesion_actual)):
    """Lo que está pendiente de atender.

    Las solicitudes sin atender, los presupuestos que se enviaron hace días y
    siguen sin respuesta (trabajo ya hecho esperando una llamada) y, solo al
    administrador, los partes de horas nuevos de los miembros y las tareas
    pendientes (pedir la valoración de una obra terminada). Cada uno ve lo
    suyo; el administrador, todo.

    La respuesta es genérica (tipo, título, detalle, fecha y vista a la que
    lleva) para poder añadir más avisos sin tocar el panel. Tiene que ir en el
    router de rutas concretas: en el genérico, /{recurso} se la tragaría como
    si "notificaciones" fuese una tabla.
    """
    cond, params = filtro_responsable(u)
    items = []

    if puede(u, "solicitudes"):
        for s in db.filas(
                f"""SELECT id, nombre, servicio, creado FROM solicitudes
                    WHERE estado = 'pendiente' AND {cond} ORDER BY creado DESC, id DESC""",
                params):
            items.append({
                "tipo": "solicitud",
                "id": s["id"],
                "titulo": s["nombre"],
                "detalle": s["servicio"] or "Sin especificar",
                "fecha": s["creado"],
                "vista": "solicitudes",
            })

    if puede(u, "presupuestos"):
        dias = DIAS_PRESUPUESTO_SIN_RESPUESTA
        for p_ in db.filas(
                f"""SELECT p.id, p.numero, p.fecha, TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente
                    FROM presupuestos p LEFT JOIN clientes c ON c.id = p.cliente_id
                    WHERE p.estado = 'enviado' AND p.firmado_el IS NULL
                      AND date(p.fecha) <= date('now', ?) AND {cond.replace('usuario_id', 'p.usuario_id')}
                    ORDER BY p.fecha, p.id""", (f"-{dias} days", *params)):
            espera = (date.today() - date.fromisoformat(p_["fecha"][:10])).days
            items.append({
                "tipo": "presupuesto",
                "id": p_["id"],
                "titulo": (p_["numero"] or f"#{p_['id']}") + " · " + (p_["cliente"] or "sin cliente"),
                "detalle": f"Enviado hace {espera} días y sin respuesta",
                "fecha": p_["fecha"],
                "vista": "presupuestos",
            })

    # Al administrador, los partes que apuntan los miembros, hasta que los abre.
    if es_admin(u):
        for t in db.filas(
                """SELECT t.id, t.segundos, t.concepto, t.creado,
                          COALESCE(o.titulo, 'Visita: ' || COALESCE(NULLIF(v.titulo, ''), v.fecha)) AS obra,
                          COALESCE(pr.nombre, us.nombre, us.email) AS quien
                   FROM tiempos t LEFT JOIN obras o ON o.id = t.obra_id
                   LEFT JOIN visitas v ON v.id = t.visita_id
                   LEFT JOIN profesionales pr ON pr.id = t.profesional_id
                   LEFT JOIN usuarios us ON us.id = t.usuario_id
                   WHERE t.aviso_admin = 1 ORDER BY t.creado DESC, t.id DESC"""):
            items.append({
                "tipo": "parte",
                "id": t["id"],
                "titulo": f"Parte nuevo de {t['quien'] or 'un miembro'} · {_duracion(t['segundos'] or 0)}",
                "detalle": " · ".join(x for x in (t["obra"] or "Sin obra", t["concepto"]) if x),
                "fecha": t["creado"],
                "vista": "tiempos",
            })

    # Las tareas pendientes, hasta que se hacen o se descartan.
    if puede(u, "tareas"):
        for t in tareas_pendientes(u):
            items.append({
                "tipo": "tarea",
                "id": t["id"],
                "titulo": f"{t['titulo']}" + (f" · {t['cliente']}" if t["cliente"] else ""),
                "detalle": _detalle_tarea(t),
                "fecha": t["creado"],
                "vista": "tareas",
            })

    return {"total": len(items), "items": items[:20]}


def _detalle_tarea(t: dict) -> str:
    if t["tipo"] == TIPO_CITA_BORRADA:
        try:
            datos = json.loads(t.get("cambios") or "{}")
        except ValueError:
            datos = {}
        cuando = (datos.get("inicio") or "").replace("T", " a las ")
        return " · ".join(x for x in (cuando, t.get("obra"), f"Borrada por {t['solicita']}" if t.get("solicita") else "") if x)
    if t["tipo"] == TIPO_CITA:
        cuando = (t.get("cita_inicio") or "").replace("T", " a las ")
        return " · ".join(x for x in (cuando, t.get("obra"), f"De {t['solicita']}" if t.get("solicita") else "") if x)
    if t["tipo"] in (TIPO_VALIDAR_GASTO, TIPO_EDITAR_GASTO):
        partes = []
        if t.get("solicita"):
            partes.append(f"De {t['solicita']}")
        partes.append(t.get("obra") or "Gastos de empresa")
        if t.get("gasto_importe") is not None:
            total = (t["gasto_importe"] or 0) * (1 + (t.get("gasto_iva") or 0) / 100)
            partes.append(f"{total:.2f} €".replace(".", ","))
        return " · ".join(partes)
    return f"Obra terminada: {t['obra'] or 'sin obra'}"


# Días que se espera la respuesta de un presupuesto enviado antes de avisar.
# Pasado ese tiempo, una llamada recupera unos cuantos.
DIAS_PRESUPUESTO_SIN_RESPUESTA = 10

SALTO = chr(10)   # separador dentro de las notas del cliente


# ═══ Solicitud → cliente ════════════════════════════════════════════════

def _cliente_que_encaja(u: dict, email: str, nombre: str,
                        por_nombre: bool) -> tuple[dict | None, str]:
    """Busca si esa persona ya está fichada, entre los clientes que ve u.

    Por correo siempre: es el dato que no se repite. Por nombre exacto solo
    en las altas hechas a mano, donde el nombre se escribe contra el
    desplegable de clientes y teclear el de uno que ya está es querer ese.
    Desde la web no se mira el nombre: dos tocayos no son la misma persona y
    fusionarlos mezclaría los datos de dos desconocidos.

    Un miembro solo busca entre sus propios clientes: si mirase los de todos,
    acabaría enlazado con la ficha de un compañero.
    """
    cond, params = filtro_responsable(u)
    email = (email or "").strip()
    if email:
        ya = db.fila(
            f"SELECT * FROM clientes WHERE lower(trim(email)) = lower(?) AND {cond}",
            (email, *params))
        if ya:
            return ya, "email"
    nombre = (nombre or "").strip()
    if por_nombre and nombre:
        # Se compara contra el nombre completo: en la ficha van el nombre y
        # los apellidos aparte, pero quien escribe en la web pone los dos.
        ya = db.fila(
            f"SELECT * FROM clientes WHERE lower(trim({db.sql_nombre_cliente('clientes')}))"
            f" = lower(?) AND {cond}",
            (nombre, *params))
        if ya:
            return ya, "nombre"
    return None, ""


def _enlazar_con_cliente(s: dict, u: dict, origen: str = "una solicitud de la web",
                         por_nombre: bool = False, atender: bool = True) -> dict:
    """Deja la solicitud colgando de un cliente: el que ya hay, o uno nuevo.

    No crea un cliente a ciegas. Si esa solicitud ya se convirtió, devuelve el
    cliente que salió de ella; y si ya existe uno que encaje —lo normal cuando
    alguien rellena el formulario dos veces, o cuando un cliente de siempre
    pide otra cosa— se enlaza con el que hay en vez de duplicarlo. Un fichero
    de clientes con la misma persona tres veces es justo lo que hace inútil el
    listado.
    """
    cond, params = filtro_responsable(u)
    if s.get("cliente_id"):
        ya = db.fila(f"SELECT * FROM clientes WHERE id = ? AND {cond}",
                     (s["cliente_id"], *params))
        if ya:
            return {"cliente": ya, "creado": False, "motivo": "ya_convertida"}

    email = (s.get("email") or "").strip()
    existente, como = _cliente_que_encaja(u, email, s.get("nombre") or "", por_nombre)

    # El cliente nuevo es de quien lleva la solicitud.
    responsable = (s.get("usuario_id") or responsable_por_defecto()) if es_admin(u) else u["id"]

    with db.tx() as con:
        if existente:
            cliente_id, creado = existente["id"], False
        else:
            # El mensaje se guarda en las notas: es el contexto de por qué esta
            # persona está en la ficha, y si no se copia aquí se queda solo en
            # la solicitud.
            notas = "Alta desde " + origen
            if s.get("servicio"):
                notas += f" ({s['servicio']})"
            if s.get("mensaje"):
                notas += "." + SALTO + SALTO + s["mensaje"]
            cur = con.execute(
                """INSERT INTO clientes (nombre, email, telefono, notas, usuario_id, origen, tipo)
                   VALUES (?,?,?,?,?,?,?)""",
                (s["nombre"], email or None, s.get("telefono"), notas, responsable,
                 s.get("origen") or None, tipo_probable(s["nombre"], None)))
            cliente_id, creado = cur.lastrowid, True

        con.execute("UPDATE solicitudes SET cliente_id = ? WHERE id = ?",
                    (cliente_id, s["id"]))
        if s.get("origen"):
            con.execute("""UPDATE clientes SET origen = ?
                           WHERE id = ? AND (origen IS NULL OR origen = '')""",
                        (s["origen"], cliente_id))
        # Si seguía pendiente, pasa a atendida: convertirla en cliente ya es
        # haberla atendido, y dejarla pendiente falsea la campanita del panel.
        # Las que se apuntan a mano no: se apuntan justo porque están por hacer.
        if atender and s.get("estado") == "pendiente":
            con.execute("UPDATE solicitudes SET estado = 'atendida' WHERE id = ?",
                        (s["id"],))

    return {"cliente": db.fila("SELECT * FROM clientes WHERE id = ?", (cliente_id,)),
            "creado": creado,
            "motivo": "nuevo" if creado else (como + "_existente")}


@router.post("/solicitudes/{id_}/convertir", status_code=201)
def convertir_en_cliente(id_: int, u: dict = Depends(sesion_actual)):
    """Da de alta como cliente a quien ha mandado una solicitud."""
    exigir(u, "solicitudes")
    return _enlazar_con_cliente(_fila_visible(TABLAS["solicitudes"], u, id_), u)


@router.post("/solicitudes", status_code=201)
def alta_solicitud(datos: dict[str, Any], u: dict = Depends(sesion_actual)):
    """Apunta una solicitud desde el panel, ya con su cliente detrás.

    Las de la web traen un nombre suelto y ya se verá luego quién es. Las que
    se apuntan aquí son llamadas de teléfono o encargos de boca, y ahí el
    nombre se escribe contra el desplegable de clientes: si se elige uno, llega
    su `cliente_id`; si se escribe un nombre que no está, se le abre ficha con
    lo que se haya puesto. Así la visita que se agende después ya tiene a quién
    colgarse, sin pasar por «Pasar a cliente».

    Se guarda primero la solicitud y luego el cliente, y no al revés: si algo
    falla por el camino queda una solicitud sin cliente, que se arregla con un
    botón, y no un cliente suelto que nadie sabe de dónde salió.

    Tiene que ir en el router de rutas concretas para ganarle al CRUD
    genérico, al que se le pasa el trabajo de guardar.
    """
    exigir(u, "solicitudes")
    # Desde el 2026-12-15 el cliente se elige de la lista y tiene que existir:
    # con texto libre se abría ficha a lo que se escribiera (salió un cliente
    # «foco tornillo audika pontevedra»). Si es nuevo, se da de alta antes.
    elegido = datos.get("cliente_id")
    if elegido in (None, ""):
        raise HTTPException(422, "Elige el cliente de la lista. Si es nuevo, dalo de alta antes en Clientes.")
    # El desplegable solo ofrece clientes que esta persona ve, pero lo que
    # llega es un número cualquiera: si apunta a una ficha que no existe,
    # la solicitud se quedaría colgada de la nada y la lista enseñaría un
    # "#412" que no se puede abrir.
    try:
        elegido = int(elegido)
    except (TypeError, ValueError):
        raise HTTPException(422, "Cliente no válido.")
    cliente = _fila_visible(TABLAS["clientes"], u, elegido)
    datos["cliente_id"] = elegido
    datos["nombre"] = _nombre_cliente(cliente)
    datos["cliente_final_id"] = _final_de_solicitud(datos.get("cliente_final_id"), elegido)
    return crear("solicitudes", datos, u)


def _final_de_solicitud(valor, cliente_id):
    """El cliente final de una solicitud: vacío, o un cliente que exista. Si
    es el mismo que el cliente, se deja vacío («el mismo cliente»)."""
    if valor in (None, ""):
        return None
    try:
        valor = int(valor)
    except (TypeError, ValueError):
        raise HTTPException(422, "Cliente final no válido.")
    if not db.fila("SELECT id FROM clientes WHERE id = ?", (valor,)):
        raise HTTPException(422, "Ese cliente final no existe: elígelo de la lista.")
    return None if str(valor) == str(cliente_id) else valor


def _nombre_cliente(c: dict) -> str:
    """Nombre y apellidos de una ficha, como los enseña el panel."""
    return " ".join(str(c.get(k) or "").strip() for k in ("nombre", "apellidos")).strip()


# ═══ Asignación de profesionales a obras ════════════════════════════════

class Asignacion(BaseModel):
    profesional_id: int
    rol: str | None = None
    desde: str | None = None
    hasta: str | None = None


def _obra_visible(u: dict, obra_id: int) -> dict:
    return _fila_visible(TABLAS["obras"], u, obra_id)


@router.get("/obras/{obra_id}/profesionales")
def profesionales_de_obra(obra_id: int, u: dict = Depends(sesion_actual)):
    exigir(u, "obras")
    _obra_visible(u, obra_id)
    return db.filas("""
        SELECT op.id, op.profesional_id, op.rol, op.desde, op.hasta,
               p.nombre, p.categoria, p.telefono, p.tarifa_hora
        FROM obra_profesionales op
        JOIN profesionales p ON p.id = op.profesional_id
        WHERE op.obra_id = ?
        ORDER BY p.nombre COLLATE NOCASE
    """, (obra_id,))


@router.post("/obras/{obra_id}/profesionales", status_code=201)
def asignar_profesional(obra_id: int, a: Asignacion, u: dict = Depends(sesion_actual)):
    exigir(u, "obras")
    _obra_visible(u, obra_id)
    if not db.fila("SELECT id FROM profesionales WHERE id = ?", (a.profesional_id,)):
        raise HTTPException(404, "El profesional no existe")
    try:
        with db.tx() as con:
            con.execute("""INSERT INTO obra_profesionales
                           (obra_id, profesional_id, rol, desde, hasta)
                           VALUES (?,?,?,?,?)""",
                        (obra_id, a.profesional_id, a.rol, a.desde, a.hasta))
    except Exception:
        raise HTTPException(409, "Ese profesional ya está asignado a la obra")
    return {"ok": True}


@router.delete("/obras/{obra_id}/profesionales/{profesional_id}")
def desasignar_profesional(obra_id: int, profesional_id: int,
                           u: dict = Depends(sesion_actual)):
    exigir(u, "obras")
    _obra_visible(u, obra_id)
    with db.tx() as con:
        con.execute("DELETE FROM obra_profesionales WHERE obra_id=? AND profesional_id=?",
                    (obra_id, profesional_id))
    return {"ok": True}


# ═══ Movimientos de almacén ═════════════════════════════════════════════

class Movimiento(BaseModel):
    tipo: str = Field(pattern="^(entrada|salida)$")
    cantidad: float = Field(gt=0)
    obra_id: int | None = None
    nota: str | None = None
    fecha: str | None = None


@router.get("/stock/{stock_id}/movimientos")
def movimientos(stock_id: int, u: dict = Depends(sesion_actual)):
    exigir(u, "stock")
    # El almacén es de todos, pero el nombre de la obra a la que fue el
    # material solo se enseña si la obra es de quien mira.
    visible = "1" if es_admin(u) else "o.usuario_id = ?"
    params = () if es_admin(u) else (u["id"],)
    return db.filas(f"""
        SELECT m.*, CASE WHEN {visible} THEN o.titulo END AS obra
        FROM movimientos_stock m
        LEFT JOIN obras o ON o.id = m.obra_id
        WHERE m.stock_id = ? ORDER BY m.fecha DESC, m.id DESC
    """, (*params, stock_id))


@router.post("/stock/{stock_id}/movimientos", status_code=201)
def mover_stock(stock_id: int, m: Movimiento, u: dict = Depends(sesion_actual)):
    exigir(u, "stock")
    art = db.fila("SELECT * FROM stock WHERE id = ?", (stock_id,))
    if not art:
        raise HTTPException(404, "El artículo no existe")
    obra = _obra_visible(u, m.obra_id) if m.obra_id else None

    delta = m.cantidad if m.tipo == "entrada" else -m.cantidad
    nueva = (art["cantidad"] or 0) + delta
    if nueva < 0:
        raise HTTPException(
            409,
            f"No hay bastante stock: quedan {art['cantidad']:g} {art['unidad']} "
            f"y se intentan sacar {m.cantidad:g}.",
        )

    with db.tx() as con:
        con.execute("""INSERT INTO movimientos_stock
                       (stock_id, tipo, cantidad, obra_id, fecha, nota)
                       VALUES (?,?,?,?,?,?)""",
                    (stock_id, m.tipo, m.cantidad, m.obra_id,
                     m.fecha or date.today().isoformat(), m.nota))
        con.execute("UPDATE stock SET cantidad = ? WHERE id = ?", (nueva, stock_id))

        # Una salida a una obra es un coste de material de esa obra. Lo lleva el
        # responsable por defecto y lo ve también quien lleva la obra.
        # El precio del almacén se escribe con IVA incluido; el gasto guarda la
        # base, como todos los gastos.
        if m.tipo == "salida" and obra:
            importe = round((art["precio_unitario"] or 0) * m.cantidad / 1.21, 4)
            if importe:
                con.execute("""INSERT INTO costes
                               (obra_id, categoria, concepto, importe, iva, fecha, notas, usuario_id,
                                apuntado_por, estado, pagado)
                               VALUES (?,?,?,?,?,?,?,?,?,?,0)""",
                            (m.obra_id, "material",
                             f"Salida de almacén: {art['nombre']} "
                             f"({m.cantidad:g} {art['unidad']})",
                             importe, 21, m.fecha or date.today().isoformat(),
                             "Generado automáticamente desde almacén",
                             responsable_por_defecto() or obra.get("usuario_id"), obra.get("usuario_id"),
                             estado_pendiente(con)))
    return {"ok": True, "cantidad": nueva}


# ═══ Rentabilidad por obra ══════════════════════════════════════════════

@router.get("/informes/obras")
def informe_obras(u: dict = Depends(sesion_actual)):
    exigir(u, "obras")
    cond, params = filtro_responsable(u, "o")
    obras = db.filas(f"""
        SELECT o.id, o.codigo, o.titulo, o.estado, o.ciudad, o.sociedad_id, {venta()} AS importe_venta, o.usuario_id, o.cliente_id,
               o.fecha_inicio, o.creado,
               TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
               o.cliente_final_id, {db.sql_nombre_cliente('cf')} AS cliente_final,
               COALESCE((SELECT SUM({imp()}) FROM costes   WHERE obra_id = o.id), 0) AS costes,
               COALESCE((SELECT SUM({imp()}) FROM ingresos WHERE obra_id = o.id), 0) AS facturado,
               COALESCE((SELECT SUM(segundos) FROM tiempos WHERE obra_id = o.id), 0) AS segundos,
               (SELECT COUNT(*) FROM obra_profesionales WHERE obra_id = o.id) AS n_profesionales
        FROM obras o
        LEFT JOIN clientes c ON c.id = o.cliente_id
        LEFT JOIN clientes cf ON cf.id = o.cliente_final_id
        WHERE {cond}
        ORDER BY o.id DESC
    """, params) if ve_clientes(u) else sin_clientes(u, db.filas(f"""
        SELECT o.id, o.codigo, o.titulo, o.estado, o.ciudad, o.sociedad_id, {venta()} AS importe_venta, o.usuario_id,
               o.fecha_inicio, o.creado,
               COALESCE((SELECT SUM({imp()}) FROM costes   WHERE obra_id = o.id), 0) AS costes,
               COALESCE((SELECT SUM({imp()}) FROM ingresos WHERE obra_id = o.id), 0) AS facturado,
               COALESCE((SELECT SUM(segundos) FROM tiempos WHERE obra_id = o.id), 0) AS segundos,
               (SELECT COUNT(*) FROM obra_profesionales WHERE obra_id = o.id) AS n_profesionales
        FROM obras o
        WHERE {cond}
        ORDER BY o.id DESC
    """, params))
    # Lo facturado viene a ser lo presupuestado: solo con el módulo de facturas.
    if not puede(u, "facturas"):
        for o in obras:
            o.pop("facturado", None)
    return obras


# ═══ De dónde vienen los clientes ═══════════════════════════════════════

@router.get("/informes/origenes")
def informe_origenes(periodo: str | None = None, u: dict = Depends(sesion_actual)):
    """Qué canal trae trabajo: clientes, solicitudes, obras y facturado por origen.

    `periodo` es un año (2026) o un mes (2026-09), como el panel. Se cuenta por
    la fecha de alta de cada cosa, no por la del canal: lo que interesa es qué
    trajo cada mes. Los canales de la lista salen aunque estén a cero, que un
    canal que no trae nada también es una respuesta.
    """
    exigir(u, "clientes")
    periodo = periodo or str(date.today().year)
    fmt = "%Y" if len(periodo) == 4 else "%Y-%m"
    SIN = "Sin indicar"

    filas: dict[str, dict] = {}

    def apuntar(origen, clave=None, valor=0):
        f = filas.setdefault(origen or SIN, {"origen": origen or SIN, "clientes": 0,
                                             "solicitudes": 0, "obras": 0, "facturado": 0})
        if clave:
            f[clave] = round(f[clave] + (valor or 0), 2)

    for o in db.filas("SELECT nombre FROM cliente_origenes ORDER BY orden, id"):
        apuntar(o["nombre"])

    cond, p = filtro_responsable(u, "c")
    for f in db.filas(f"""SELECT c.origen AS o, COUNT(*) AS n FROM clientes c
                          WHERE strftime(?, c.creado) = ? AND {cond}
                          GROUP BY c.origen""", (fmt, periodo, *p)):
        apuntar(f["o"], "clientes", f["n"])

    if puede(u, "solicitudes"):
        cond, p = filtro_responsable(u, "s")
        for f in db.filas(f"""SELECT s.origen AS o, COUNT(*) AS n FROM solicitudes s
                              WHERE strftime(?, s.creado) = ? AND {cond}
                              GROUP BY s.origen""", (fmt, periodo, *p)):
            apuntar(f["o"], "solicitudes", f["n"])

    if puede(u, "obras"):
        cond, p = filtro_responsable(u, "o")
        for f in db.filas(f"""SELECT c.origen AS o, COUNT(*) AS n
                              FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
                              WHERE strftime(?, o.creado) = ? AND {cond}
                              GROUP BY c.origen""", (fmt, periodo, *p)):
            apuntar(f["o"], "obras", f["n"])

    if puede(u, "facturas"):
        cond, p = filtro_responsable(u, "f")
        # Como todos los márgenes del panel: sin IVA si la empresa opera con
        # IVA, con él si no (ver iva.py).
        for f in db.filas(f"""SELECT c.origen AS o,
                                     COALESCE(SUM({linea()}), 0) AS t
                              FROM facturas f
                              JOIN factura_lineas l ON l.factura_id = f.id
                              LEFT JOIN clientes c ON c.id = f.cliente_id
                              WHERE f.estado != 'anulada' AND strftime(?, f.fecha) = ?
                                AND {cond}
                              GROUP BY c.origen""", (fmt, periodo, *p)):
            apuntar(f["o"], "facturado", f["t"])

    orden = [o["nombre"] for o in db.filas("SELECT nombre FROM cliente_origenes ORDER BY orden, id")]
    def clave(f):
        return (-f["facturado"], -f["clientes"], -f["obras"],
                orden.index(f["origen"]) if f["origen"] in orden else 99)

    items = sorted(filas.values(), key=clave)
    return {"periodo": periodo, "items": items,
            "totales": {k: round(sum(f[k] for f in items), 2)
                        for k in ("clientes", "solicitudes", "obras", "facturado")}}


# ═══ Contabilidad ═══════════════════════════════════════════════════════

@router.get("/informes/contabilidad")
def contabilidad(anio: int | None = None, sociedad: int | None = None, u: dict = Depends(sesion_actual)):
    """Resultado, IVA y pendientes. Un miembro ve la de lo que lleva él.

    Con `sociedad`, solo la de esa. Las que operan sin IVA no tienen IVA que
    liquidar: no suman en esos apartados y, si no hay ninguna otra, van a None
    y el panel no los pinta. `por_sociedad` es para el IRPF, que es de cada una.
    """
    exigir(u, "contabilidad")
    anio = anio or date.today().year
    a = str(anio)
    f, p = filtro_responsable(u)
    f = f"({f}) AND {sociedades.filtro(sociedad)}"
    fg, pg = filtro_gastos(u)
    fg = f"({fg}) AND {sociedades.filtro(sociedad)}"
    i, cuota = imp(), _segun("sociedad_id", "importe * iva / 100", "0")
    hay_iva = any(s["opera_con_iva"] for s in sociedades.todas() if (s["en_uso"] and not sociedad) or s["id"] == sociedad)

    meses = db.filas(f"""
        SELECT mes,
               SUM(ingresos) AS ingresos, SUM(gastos) AS gastos,
               SUM(iva_repercutido) AS iva_repercutido,
               SUM(iva_soportado) AS iva_soportado
        FROM (
          SELECT strftime('%m', fecha) AS mes, {i} AS ingresos, 0 AS gastos,
                 {cuota} AS iva_repercutido, 0 AS iva_soportado
          FROM ingresos WHERE strftime('%Y', fecha) = ? AND {f}
          UNION ALL
          SELECT strftime('%m', fecha) AS mes, 0, {i},
                 0, {cuota}
          FROM costes WHERE strftime('%Y', fecha) = ? AND {fg}
        )
        GROUP BY mes ORDER BY mes
    """, (a, *p, a, *pg))

    por_categoria = db.filas(f"""
        SELECT categoria, SUM({i}) AS total, COUNT(*) AS n
        FROM costes WHERE strftime('%Y', fecha) = ? AND {fg}
        GROUP BY categoria ORDER BY total DESC
    """, (a, *pg))

    if not hay_iva:
        for m in meses:
            m["iva_repercutido"] = m["iva_soportado"] = None

    return {
        "anio": anio,
        "con_iva": hay_iva,
        "meses": meses,
        "gastos_por_categoria": por_categoria,
        "por_sociedad": _por_sociedad("%Y", a, f, p, fg, pg),
        "totales": {
            "ingresos": db.escalar(f"SELECT SUM({i}) FROM ingresos WHERE strftime('%Y',fecha)=? AND {f}", (a, *p)),
            "gastos": db.escalar(f"SELECT SUM({i}) FROM costes WHERE strftime('%Y',fecha)=? AND {fg}", (a, *pg)),
            "iva_repercutido": db.escalar(f"SELECT SUM({cuota}) FROM ingresos WHERE strftime('%Y',fecha)=? AND {f}", (a, *p))
                               if hay_iva else None,
            "iva_soportado": db.escalar(f"SELECT SUM({cuota}) FROM costes WHERE strftime('%Y',fecha)=? AND {fg}", (a, *pg))
                             if hay_iva else None,
            "pendiente_cobro": db.escalar(f"SELECT SUM({i}) FROM ingresos WHERE cobrado=0 AND {f}", p),
            "pendiente_pago": db.escalar(f"SELECT SUM({i}) FROM costes WHERE pagado=0 AND {fg}", pg),
        },
    }


def _por_sociedad(fmt: str, periodo: str, f: str, p: tuple, fg: str, pg: tuple) -> list[dict]:
    """Ingresos (filtro `f`) y gastos (filtro `fg`) del periodo de cada sociedad."""
    i = imp()
    return db.filas(f"""
        SELECT sociedad_id, SUM(ingresos) AS ingresos, SUM(gastos) AS gastos FROM (
          SELECT sociedad_id, {i} AS ingresos, 0 AS gastos FROM ingresos WHERE strftime('{fmt}', fecha) = ? AND {f}
          UNION ALL
          SELECT sociedad_id, 0, {i} FROM costes WHERE strftime('{fmt}', fecha) = ? AND {fg}
        ) GROUP BY sociedad_id ORDER BY sociedad_id""", (periodo, *p, periodo, *pg))


# ═══ Dashboard ══════════════════════════════════════════════════════════

def _meses_del_periodo(periodo: str, hoy: date) -> tuple[str, list[str]]:
    """Formato de strftime del periodo y los meses que pinta el gráfico.

    Un año (2026): sus doce meses, o hasta el mes en curso si es el actual.
    Un mes (2026-09): los seis meses que acaban en él, para verlo con contexto.
    """
    if len(periodo) == 4:
        anio = int(periodo)
        ultimo = hoy.month if anio == hoy.year else 12
        return "%Y", [f"{anio}-{m:02d}" for m in range(1, ultimo + 1)]
    anio, mes = int(periodo[:4]), int(periodo[5:])
    meses = []
    for _ in range(6):
        meses.insert(0, f"{anio}-{mes:02d}")
        mes -= 1
        if mes == 0:
            anio, mes = anio - 1, 12
    return "%Y-%m", meses


def _pendientes(u: dict, sociedad: int | None = None) -> dict:
    """Lo pendiente de cobro y de pago, con IVA (es lo que paga el cliente y
    lo que se paga al proveedor), con su desglose.

    Por cobrar: las facturas emitidas sin cobrar (con el total de sus líneas,
    no el apunte redondeado a base), los ingresos apuntados a mano sin cobrar
    y, de cada obra terminada, lo que queda sin facturar de su presupuesto:
    una obra terminada sin factura está entera por cobrar.
    """
    cobro: list[dict] = []
    f, p = filtro_responsable(u, "fa")
    for x in db.filas(f"""
            SELECT fa.id, fa.numero, fa.fecha, fa.vencimiento, fa.obra_id, ob.titulo AS obra,
                   TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente
            FROM facturas fa LEFT JOIN obras ob ON ob.id = fa.obra_id
            LEFT JOIN clientes c ON c.id = fa.cliente_id
            WHERE fa.estado = 'emitida' AND {f} AND {sociedades.filtro(sociedad, 'fa')} ORDER BY fa.fecha""", p):
        t = totales(db.filas("SELECT * FROM factura_lineas WHERE factura_id = ?", (x["id"],)))["total"]
        cobro.append({"tipo": "factura", "id": x["id"], "obra_id": x["obra_id"], "obra": x["obra"],
                      "cliente": x["cliente"], "fecha": x["fecha"], "vencimiento": x["vencimiento"],
                      "texto": "Factura " + (x["numero"] or "sin número"), "importe": round(t, 2)})
    f, p = filtro_responsable(u, "i")
    for x in db.filas(f"""
            SELECT i.id, i.concepto, i.fecha, i.obra_id, ob.titulo AS obra,
                   i.importe * (1 + i.iva / 100.0) AS importe
            FROM ingresos i LEFT JOIN obras ob ON ob.id = i.obra_id
            WHERE i.cobrado = 0 AND i.factura_id IS NULL AND {f} AND {sociedades.filtro(sociedad, 'i')} ORDER BY i.fecha""", p):
        cobro.append({"tipo": "ingreso", "id": x["id"], "obra_id": x["obra_id"], "obra": x["obra"],
                      "fecha": x["fecha"], "texto": x["concepto"] or "Ingreso", "importe": round(x["importe"], 2)})
    f, p = filtro_responsable(u, "o")
    for o in db.filas(f"""
            SELECT o.id, o.titulo, o.presupuesto_id, o.importe_venta, o.fecha_fin_real,
                   TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente
            FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
            WHERE o.estado = 'terminada' COLLATE NOCASE AND {f}
              AND {sociedades.filtro(sociedad, 'o')}""", p):
        facturado = sum(totales(db.filas("SELECT * FROM factura_lineas WHERE factura_id = ?", (fa["id"],)))["total"]
                        for fa in db.filas("SELECT id FROM facturas WHERE obra_id = ? AND estado != 'anulada'",
                                           (o["id"],)))
        facturado += db.escalar("""SELECT SUM(importe * (1 + iva / 100.0)) FROM ingresos
                                   WHERE obra_id = ? AND factura_id IS NULL""", (o["id"],))
        # Con alguna factura ya hecha mandan las facturas (salen arriba si
        # están pendientes); el presupuesto solo cuenta si no hay ninguna.
        resto = round(total_obra_con_iva(o), 2) if not facturado else 0
        if resto > 0:
            cobro.append({"tipo": "obra", "id": o["id"], "obra_id": o["id"], "obra": o["titulo"],
                          "cliente": o["cliente"], "fecha": (o["fecha_fin_real"] or "")[:10],
                          "texto": "Sin facturar" if not facturado else "Resto sin facturar",
                          "importe": resto})
    f, p = filtro_responsable(u, "g")
    pago = [dict(x, importe=round(x["importe"], 2)) for x in db.filas(f"""
        SELECT g.id, g.concepto AS texto, g.fecha, g.obra_id, ob.titulo AS obra, g.categoria,
               COALESCE(pr.nombre, pf.nombre) AS a_quien,
               g.importe * (1 + g.iva / 100.0) AS importe
        FROM costes g LEFT JOIN obras ob ON ob.id = g.obra_id
        LEFT JOIN proveedores pr ON pr.id = g.proveedor_id
        LEFT JOIN profesionales pf ON pf.id = g.profesional_id
        WHERE g.pagado = 0 AND {f} AND {sociedades.filtro(sociedad, 'g')} ORDER BY g.fecha""", p)]
    return {"cobro": round(sum(x["importe"] for x in cobro), 2), "cobro_detalle": cobro,
            "pago": round(sum(x["importe"] for x in pago), 2), "pago_detalle": pago}


@router.get("/dashboard")
def dashboard(periodo: str | None = None, sociedad: int | None = None, u: dict = Depends(sesion_actual)):
    """El resumen. Lo tiene todo el mundo, cada uno con sus números.

    `periodo` es un año (2026) o un mes (2026-09); por defecto, el año en
    curso. Solo afecta a ingresos, gastos, margen y gráfico: lo pendiente, las
    obras activas y lo reciente son siempre de hoy.
    """
    hoy = date.today()
    periodo = periodo or str(hoy.year)
    if not re.fullmatch(r"\d{4}(-(0[1-9]|1[0-2]))?", periodo):
        raise HTTPException(422, "Periodo no válido: usa AAAA o AAAA-MM.")
    fmt, meses = _meses_del_periodo(periodo, hoy)
    f, p = filtro_responsable(u)
    # Las solicitudes no tienen sociedad: la de su cliente (o ninguna aún).
    f_sol = f + (f" AND (cliente_id IS NULL OR cliente_id IN (SELECT id FROM clientes WHERE {sociedades.filtro(sociedad)}))"
                 if sociedad else "")
    if es_admin(u):
        f = f"({f}) AND {sociedades.filtro(sociedad)}"
    i = imp()
    # Todos los meses del periodo, también los que no tienen movimientos: un
    # hueco en el gráfico dice más que un mes que desaparece.
    por_mes = {r["mes"]: r for r in db.filas(f"""
        SELECT mes, SUM(ingresos) AS ingresos, SUM(gastos) AS gastos FROM (
          SELECT strftime('%Y-%m', fecha) AS mes, {i} AS ingresos, 0 AS gastos FROM ingresos WHERE {f}
          UNION ALL
          SELECT strftime('%Y-%m', fecha) AS mes, 0, {i} FROM costes WHERE {f}
        ) WHERE mes BETWEEN ? AND ? GROUP BY mes
    """, (*p, *p, meses[0], meses[-1]))}
    fo, po = filtro_responsable(u, "o")
    ve_solicitudes = puede(u, "solicitudes")
    ve_stock = puede(u, "stock")

    if not es_admin(u):
        panel = _panel_miembro(u, periodo, fmt, meses, ve_solicitudes)
        for v in panel.values():
            if isinstance(v, list):
                sin_clientes(u, v)
        return panel

    return {
        "contadores": {
            "obras_activas": db.escalar(f"SELECT COUNT(*) FROM obras WHERE estado IN (SELECT nombre FROM obra_estados WHERE activa = 1) AND {f}", p),
            "obras_total": db.escalar(f"SELECT COUNT(*) FROM obras WHERE {f}", p),
            "clientes": db.escalar(f"SELECT COUNT(*) FROM clientes WHERE {f}", p),
            "profesionales": db.escalar("SELECT COUNT(*) FROM profesionales WHERE activo=1"),
            "solicitudes_nuevas": db.escalar(f"SELECT COUNT(*) FROM solicitudes WHERE estado='pendiente' AND {f_sol}", p)
                                  if ve_solicitudes else None,
            "stock_bajo": db.escalar("SELECT COUNT(*) FROM stock WHERE minimo > 0 AND cantidad <= minimo")
                          if ve_stock else None,
        },
        "periodo": {
            "clave": periodo,
            "ingresos": db.escalar(f"SELECT SUM({i}) FROM ingresos WHERE strftime('{fmt}',fecha)=? AND {f}", (periodo, *p)),
            "gastos": db.escalar(f"SELECT SUM({i}) FROM costes WHERE strftime('{fmt}',fecha)=? AND {f}", (periodo, *p)),
            "por_sociedad": _por_sociedad(fmt, periodo, f, p, f, p),
        },
        # Lo pendiente es dinero que va a entrar o salir, así que va con IVA:
        # es lo que paga el cliente y lo que se paga al proveedor. Lo cobrado de
        # facturas sale de sus líneas (no del apunte redondeado a base), y se
        # suman los ingresos apuntados a mano sin factura.
        "pendientes": _pendientes(u, sociedad),
        "evolucion": [{"mes": m, "ingresos": (por_mes.get(m) or {}).get("ingresos", 0),
                       "gastos": (por_mes.get(m) or {}).get("gastos", 0)} for m in meses],
        "obras_recientes": db.filas(f"""
            SELECT o.id, o.titulo, o.estado, o.ciudad, o.sociedad_id, {venta()} AS importe_venta,
                   TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
                   COALESCE((SELECT SUM({i}) FROM costes WHERE obra_id=o.id),0) AS costes
            FROM obras o LEFT JOIN clientes c ON c.id=o.cliente_id
            WHERE {fo} AND {sociedades.filtro(sociedad, 'o')}
            ORDER BY o.id DESC LIMIT 5
        """, po),
        "solicitudes_recientes": db.filas(f"""
            SELECT id, nombre, servicio, estado, creado FROM solicitudes
            WHERE {f_sol} ORDER BY id DESC LIMIT 5
        """, p) if ve_solicitudes else [],
        "avisos_stock": db.filas("""
            SELECT id, nombre, cantidad, minimo, unidad FROM stock
            WHERE minimo > 0 AND cantidad <= minimo ORDER BY cantidad ASC LIMIT 8
        """) if ve_stock else [],
    }


def _panel_miembro(u: dict, periodo: str, fmt: str, meses: list[str], ve_solicitudes: bool) -> dict:
    """El panel de un miembro del equipo: lo suyo, no lo de la empresa.

    Sus obras activas (las que lleva y en las que está asignado), lo que ha
    ganado en el periodo y lo que la empresa le debe. Lo ganado es solo la mano
    de obra a su nombre (sus partes y la que se le apunte aparte); los demás
    gastos que pagó él cuentan en lo que se le debe, no en lo ganado. Sin
    márgenes ni facturación de clientes.
    """
    prof = u.get("profesional_id")
    fo, po = obras_suyas(u, "o")
    i = imp()
    ganado = {r["mes"]: r["importe"] for r in db.filas(f"""
        SELECT strftime('%Y-%m', fecha) AS mes, SUM({i}) AS importe FROM costes
        WHERE profesional_id = ? AND {MANO_DE_OBRA} AND strftime('%Y-%m', fecha) BETWEEN ? AND ?
        GROUP BY mes""", (prof, meses[0], meses[-1]))} if prof else {}
    return {
        "miembro": True,
        "profesional": bool(prof),
        "periodo": {
            "clave": periodo,
            "ganado": db.escalar(f"""SELECT SUM({i}) FROM costes
                                     WHERE profesional_id = ? AND {MANO_DE_OBRA} AND strftime('{fmt}', fecha) = ?""",
                                 (prof, periodo)) if prof else 0,
            "segundos": db.escalar(f"""SELECT SUM(segundos) FROM tiempos
                                       WHERE profesional_id = ? AND strftime('{fmt}', fecha) = ?""",
                                   (prof, periodo)) if prof else 0,
        },
        # Lo que la empresa le debe, con IVA: es lo que va a cobrar.
        "pendiente_empresa": round(db.escalar("""
            SELECT SUM(ROUND(importe * (1 + iva / 100.0) + 1e-9, 2)) FROM costes
            WHERE profesional_id = ? AND pagado = 0""", (prof,)) or 0, 2) if prof else 0,
        "evolucion": [{"mes": m, "ganado": ganado.get(m, 0)} for m in meses],
        "obras_activas": db.filas(f"""
            SELECT o.id, o.titulo, o.estado, o.ciudad,
                   TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
                   COALESCE((SELECT SUM(segundos) FROM tiempos t
                             WHERE t.obra_id = o.id AND t.profesional_id IS ?), 0) AS segundos
            FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
            WHERE o.estado IN (SELECT nombre FROM obra_estados WHERE activa = 1) AND {fo}
            ORDER BY o.id DESC""", (prof, *po)),
        # Las terminadas en las que trabajó: sus horas, lo ganado (como el resto
        # del panel) y lo que ya ha cobrado y le queda por cobrar (con IVA).
        "obras_terminadas": db.filas(f"""
            SELECT o.id, o.titulo, o.ciudad, o.fecha_fin_real,
                   TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
                   COALESCE((SELECT SUM(segundos) FROM tiempos t
                             WHERE t.obra_id = o.id AND t.profesional_id = ?), 0) AS segundos,
                   COALESCE((SELECT SUM({i}) FROM costes
                             WHERE obra_id = o.id AND profesional_id = ? AND {MANO_DE_OBRA}), 0) AS ganado,
                   COALESCE((SELECT SUM(ROUND(importe * (1 + iva / 100.0) + 1e-9, 2)) FROM costes
                             WHERE obra_id = o.id AND profesional_id = ? AND pagado = 1), 0) AS cobrado,
                   COALESCE((SELECT SUM(ROUND(importe * (1 + iva / 100.0) + 1e-9, 2)) FROM costes
                             WHERE obra_id = o.id AND profesional_id = ? AND pagado = 0), 0) AS pendiente
            FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
            WHERE o.estado = 'terminada' COLLATE NOCASE
              AND ({fo} OR o.id IN (SELECT obra_id FROM tiempos WHERE profesional_id = ?))
            ORDER BY COALESCE(o.fecha_fin_real, '') DESC, o.id DESC""",
            (prof, prof, prof, prof, *po, prof)) if prof else [],
        "solicitudes_recientes": db.filas("""
            SELECT id, nombre, servicio, estado, creado FROM solicitudes
            WHERE usuario_id = ? ORDER BY id DESC LIMIT 5""", (u["id"],)) if ve_solicitudes else [],
    }

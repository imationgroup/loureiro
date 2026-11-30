"""Tareas: lo que queda por hacer cuando el trabajo ya está hecho.

De momento hay una sola clase: pedir la valoración al cliente cuando se
termina su obra. Se crea sola al pasar la obra a «terminada» (ver
al_guardar_obra, que llama el CRUD de obras) y sale en la campanita hasta que
se le manda la petición o se descarta.

La petición va por correo, que lo manda el servidor, o por WhatsApp, que se
abre desde el panel con el mensaje escrito porque sale del teléfono de quien
lo manda. En los dos casos el enlace es el de reseñas de Google del ajuste
`resenas_url`, el mismo que el botón «Pedir reseña» de la ficha del cliente.

La tarea es del responsable de la obra: un miembro ve las de sus obras; el
administrador, todas.

Las otras dos clases salen del flujo de los gastos (ver admin.py): validar el
gasto que apunta un miembro y aprobar la edición que pide de uno suyo. Son
solo del administrador: van sin responsable (usuario_id vacío).
"""

from datetime import date
from html import escape

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .auth import exigir, filtro_responsable, sesion_actual, sin_clientes, ve_clientes

# Va antes del CRUD genérico: /api/admin/{recurso} se tragaría /tareas.
router = APIRouter(prefix="/api/admin/tareas", tags=["tareas"])

TIPO_VALORACION = "valoracion"
TIPO_VALIDAR_GASTO = "validar_gasto"
TIPO_EDITAR_GASTO = "editar_gasto"
# Aviso al responsable de una obra de que alguien le ha puesto una cita en
# ella (ver admin.crear).
TIPO_CITA = "cita"
# Y de que se la han borrado. La cita ya no existe: lo que hay que enseñar
# va guardado en `cambios` (JSON con qué, cuándo y dónde).
TIPO_CITA_BORRADA = "cita_borrada"

# El texto de la petición, el mismo que en el panel (admin.js, textoResena).
MENSAJE_RESENA = ("Gracias por confiar en mí, ¿me dejarías una valoración en Google? "
                  "Solo lleva un minuto y me ayuda muchísimo a seguir creciendo y a que "
                  "otros vecinos me encuentren.")


def _estado_por_clave(con, clave: str):
    return con.execute("SELECT nombre, pagado FROM gasto_estados WHERE clave = ? ORDER BY orden, id LIMIT 1",
                       (clave,)).fetchone()


def poner_en_modificacion(con, coste_id: int) -> str | None:
    """Pasa el gasto a «Modificación solicitada» y devuelve el estado que tenía
    (para volver a él). Si ya estaba en modificación, devuelve None."""
    g = con.execute("SELECT estado FROM costes WHERE id = ?", (coste_id,)).fetchone()
    mod = _estado_por_clave(con, "modificacion")
    if not g or not mod or g["estado"] == mod["nombre"]:
        return None
    con.execute("UPDATE costes SET estado = ?, pagado = ? WHERE id = ?",
                (mod["nombre"], mod["pagado"], coste_id))
    return g["estado"]


def salir_de_modificacion(con, coste_id: int, previo: str | None):
    """Devuelve el gasto al estado que tenía antes de pedir la modificación.

    Solo si sigue en «Modificación solicitada»: si el administrador ya le
    cambió el estado a mano, manda lo que hizo él. Si el estado de antes ya no
    existe, queda pendiente de cobro."""
    g = con.execute("SELECT estado FROM costes WHERE id = ?", (coste_id,)).fetchone()
    mod = _estado_por_clave(con, "modificacion")
    if not g or not mod or g["estado"] != mod["nombre"]:
        return
    destino = con.execute("SELECT nombre, pagado FROM gasto_estados WHERE nombre = ? "
                          "AND COALESCE(clave, '') != 'modificacion'", (previo or "",)).fetchone() \
        or _estado_por_clave(con, "cobro")
    if destino:
        con.execute("UPDATE costes SET estado = ?, pagado = ? WHERE id = ?",
                    (destino["nombre"], destino["pagado"], coste_id))


def al_guardar_obra(obra_id: int):
    """Lo que toca a las tareas cada vez que se guarda una obra.

    Si está terminada, deja pendiente pedirle la valoración al cliente. Una
    por obra: volver a terminarla (se reabrió y se cerró otra vez) no repite
    la tarea, ni aunque ya se hubiera hecho o descartado.

    Las pendientes siguen a la obra: si cambia de cliente o de responsable,
    la tarea también, para pedírsela a quien toca y que la vea quien la lleva.
    """
    o = db.fila("SELECT id, titulo, cliente_id, estado, usuario_id FROM obras WHERE id = ?",
                (obra_id,))
    if not o:
        return
    with db.tx() as con:
        con.execute("UPDATE tareas SET cliente_id = ?, usuario_id = ? "
                    "WHERE obra_id = ? AND estado = 'pendiente' AND tipo = ?",
                    (o["cliente_id"], o["usuario_id"], o["id"], TIPO_VALORACION))
        if (o["estado"] or "").strip().lower() != "terminada":
            return
        con.execute(
            """INSERT INTO tareas (tipo, titulo, obra_id, cliente_id, usuario_id)
               SELECT ?, ?, ?, ?, ?
               WHERE NOT EXISTS (SELECT 1 FROM tareas WHERE tipo = ? AND obra_id = ?)""",
            (TIPO_VALORACION, "Pedir valoración al cliente", o["id"], o["cliente_id"],
             o["usuario_id"], TIPO_VALORACION, o["id"]))


def rellenar_terminadas():
    """Toda obra terminada tiene su tarea, también las de antes de existir Tareas.

    Se ejecuta al arrancar. Como hay una por obra, solo crea las que falten.
    Las de clientes a los que ya se les pidió reseña (el botón de su ficha)
    entran como hechas, con esa fecha; el resto, pendientes.
    """
    with db.tx() as con:
        con.execute(
            """INSERT INTO tareas (tipo, titulo, obra_id, cliente_id, usuario_id, estado,
                                   hecha_el, creado)
               SELECT ?, 'Pedir valoración al cliente', o.id, o.cliente_id, o.usuario_id,
                      CASE WHEN c.resena_pedida IS NOT NULL AND c.resena_pedida != ''
                           THEN 'hecha' ELSE 'pendiente' END,
                      NULLIF(c.resena_pedida, ''),
                      COALESCE(o.fecha_fin_real, o.creado)
               FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
               WHERE lower(trim(o.estado)) = 'terminada'
                 AND NOT EXISTS (SELECT 1 FROM tareas t WHERE t.tipo = ? AND t.obra_id = o.id)""",
            (TIPO_VALORACION, TIPO_VALORACION))


_SELECT = """
    SELECT t.*, o.titulo AS obra, o.fecha_fin_real,
           TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
           c.nombre AS cliente_nombre, c.telefono, c.email, c.resena_pedida,
           g.concepto AS gasto_concepto, g.importe AS gasto_importe, g.iva AS gasto_iva,
           g.estado AS gasto_estado, g.fecha AS gasto_fecha, g.obra_id AS gasto_obra_id,
           COALESCE(us.nombre, us.email) AS solicita,
           ci.titulo AS cita_titulo, ci.inicio AS cita_inicio, ci.fin AS cita_fin,
           COALESCE(NULLIF(TRIM(ci.direccion), ''), TRIM(COALESCE(o.direccion, '') || ' ' ||
                    COALESCE(o.numero, '') || ', ' || COALESCE(o.ciudad, ''))) AS cita_direccion
    FROM tareas t
    LEFT JOIN obras o ON o.id = t.obra_id
    LEFT JOIN clientes c ON c.id = t.cliente_id
    LEFT JOIN costes g ON g.id = t.coste_id
    LEFT JOIN usuarios us ON us.id = t.solicita_id
    LEFT JOIN citas ci ON ci.id = t.cita_id"""


def _sin_valoracion(u: dict) -> str:
    """Pedir la valoración es escribir al cliente: sin el permiso de clientes,
    esas tareas no salen."""
    return "1=1" if ve_clientes(u) else f"t.tipo != '{TIPO_VALORACION}'"


def _limpias(u: dict, filas: list[dict]) -> list[dict]:
    """Sin nada del cliente para quien no lo ve: además de lo común, el
    teléfono y el correo, que aquí van con su nombre de columna."""
    if not ve_clientes(u):
        for f in filas:
            f["telefono"] = f["email"] = f["resena_pedida"] = None
    return sin_clientes(u, filas)


def pendientes(u: dict) -> list[dict]:
    """Las tareas pendientes que ve este usuario, para la campanita."""
    cond, params = filtro_responsable(u, "t")
    return _limpias(u, db.filas(f"{_SELECT} WHERE t.estado = 'pendiente' AND {cond} AND {_sin_valoracion(u)} "
                                    "ORDER BY t.creado DESC, t.id DESC", params))


def _tarea(id_: int, u: dict) -> dict:
    cond, params = filtro_responsable(u, "t")
    t = db.fila(f"{_SELECT} WHERE t.id = ? AND {cond} AND {_sin_valoracion(u)}", (id_, *params))
    if not t:
        raise HTTPException(404, "No encontrado")
    return t


@router.get("")
def listar(u: dict = Depends(sesion_actual)):
    exigir(u, "tareas")
    cond, params = filtro_responsable(u, "t")
    # Primero lo pendiente; dentro, lo último arriba.
    return _limpias(u, db.filas(f"{_SELECT} WHERE {cond} AND {_sin_valoracion(u)} "
                                    "ORDER BY t.estado != 'pendiente', t.creado DESC, t.id DESC", params))


def _enlace_resenas() -> str:
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = 'resenas_url'")
    return ((fila or {}).get("valor") or "").strip()


def _correo_valoracion(t: dict, enlace: str) -> bool:
    from .main import send_email   # import tardío: main importa este módulo

    nombre = (t.get("cliente_nombre") or "").strip().split(" ")[0]
    texto = (f"Hola{(' ' + nombre) if nombre else ''},\n\n"
             f"{MENSAJE_RESENA}\n\n"
             f"Aquí tienes el enlace:\n{enlace}\n\n"
             "¡Muchas gracias!\n")
    html = f"""<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>¿Me dejarías una valoración?</title></head><body style="margin:0;padding:0;background:#F4F5F7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5F7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#242A36">
  <tr><td style="background:#1E2533;padding:20px 28px"><span style="font-size:19px;font-weight:bold;color:#FFFFFF">Loureiro</span><span style="font-size:19px;color:#9AA2B1">soluciones</span></td></tr>
  <tr><td style="padding:28px">
    <p style="margin:0 0 14px;font-size:20px;font-weight:bold;color:#1E2533">Hola{(' ' + escape(nombre)) if nombre else ''},</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6">{escape(MENSAJE_RESENA)}</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6">Aquí tienes el enlace:</p>
    <p style="margin:24px 0"><a href="{escape(enlace)}" style="display:inline-block;background:#F2A81C;color:#2C3444;font-weight:bold;font-size:15px;text-decoration:none;padding:13px 24px;border-radius:999px">Dejar mi valoración</a></p>
    <p style="margin:0;font-size:15px;line-height:1.6">¡Muchas gracias!</p>
  </td></tr>
</table></td></tr></table></body></html>"""
    return send_email(to=t["email"].strip(), subject="¿Me dejarías una valoración? · Loureiro Soluciones",
                      body=texto, html=html)


def _enviada(t: dict, canal: str):
    """Apunta por dónde y cuándo se mandó, y la reseña pedida en el cliente.

    La tarea sigue pendiente: se da por hecha a mano («Ya la pedí»), cuando
    quien la lleva lo decide, no por haber pulsado el botón.
    """
    hoy = date.today().isoformat()
    with db.tx() as con:
        con.execute("UPDATE tareas SET canal = ?, enviada_el = datetime('now') WHERE id = ?",
                    (canal, t["id"]))
        if t.get("cliente_id"):
            con.execute("UPDATE clientes SET resena_pedida = ? WHERE id = ?",
                        (hoy, t["cliente_id"]))


class Envio(BaseModel):
    # correo: lo manda el servidor. whatsapp: el panel abre WhatsApp con el
    # mensaje escrito y aquí solo se apunta.
    canal: str = Field(default="correo", pattern="^(correo|whatsapp)$")


@router.post("/{id_}/enviar")
def enviar(id_: int, datos: Envio, u: dict = Depends(sesion_actual)):
    """Manda al cliente la petición de valoración. La tarea sigue pendiente."""
    exigir(u, "tareas")
    exigir(u, "clientes")
    t = _tarea(id_, u)
    enlace = _enlace_resenas()
    if not enlace:
        raise HTTPException(409, "Falta el enlace de reseñas de Google.")
    if not t.get("cliente_id"):
        raise HTTPException(422, "La obra no tiene cliente: no hay a quién pedírsela.")
    if datos.canal == "whatsapp":
        _enviada(t, "whatsapp")
        return {"enviado": True, "enlace": enlace, "telefono": t.get("telefono"),
                "nombre": t.get("cliente_nombre"), "obra": t.get("obra")}
    if not (t.get("email") or "").strip():
        raise HTTPException(422, "El cliente no tiene correo en su ficha.")
    if not _correo_valoracion(t, enlace):
        raise HTTPException(502, "No se ha podido enviar el correo.")
    _enviada(t, "correo")
    return {"enviado": True, "email": t["email"].strip()}


class Estado(BaseModel):
    estado: str = Field(pattern="^(pendiente|hecha|descartada)$")


@router.put("/{id_}/estado")
def cambiar_estado(id_: int, datos: Estado, u: dict = Depends(sesion_actual)):
    """Darla por hecha («Ya la pedí»), descartarla o volver a dejarla pendiente.

    Lo que se mandó (canal y fecha) se queda apuntado en cualquier caso.
    """
    exigir(u, "tareas")
    t = _tarea(id_, u)
    with db.tx() as con:
        con.execute("UPDATE tareas SET estado = ?, hecha_el = CASE WHEN ? = 'pendiente' "
                    "THEN NULL ELSE datetime('now') END WHERE id = ?",
                    (datos.estado, datos.estado, id_))
        if t["tipo"] == TIPO_EDITAR_GASTO and t.get("coste_id"):
            if datos.estado == "pendiente":
                poner_en_modificacion(con, t["coste_id"])
            else:
                salir_de_modificacion(con, t["coste_id"], t.get("estado_previo"))
    return _tarea(id_, u)
    with db.tx() as con:
        if datos.estado == "pendiente":
            con.execute("UPDATE tareas SET estado = 'pendiente', canal = NULL, hecha_el = NULL "
                        "WHERE id = ?", (id_,))
        else:
            con.execute("UPDATE tareas SET estado = 'descartada', canal = NULL, "
                        "hecha_el = datetime('now') WHERE id = ?", (id_,))
    return _tarea(id_, u)

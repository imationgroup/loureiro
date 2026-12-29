"""Listas que se editan desde el panel: categorías y estados de los gastos,
estados de las obras, orígenes de los clientes (cómo nos conocieron) y
procedencias de las solicitudes (por dónde llegaron: web, teléfono…).

Cada gasto u obra guarda el NOMBRE de su categoría o estado, no un id: así
eran los datos de siempre (categoria = 'material', estado = 'en curso') y así
se leen sin cruzar tablas. Por eso renombrar renombra también los registros
que lo llevan, y borrar uno que está en uso obliga a decir a cuál se pasan:
nada se puede quedar con un estado que ya no existe.

Una lista puede usarse en más de una tabla (el origen está en el cliente y en
la solicitud que lo trajo): entonces renombrar y mover afectan a todas.

Algunas listas llevan una marca por elemento:
- estados de gasto: si el gasto cuenta como pagado. De ahí sale la columna
  `pagado` de siempre, que es la que usa contabilidad, y se rellena sola.
- estados de obra: si la obra cuenta como activa (el contador del panel).
"""

import json
import math

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .auth import exigir, exigir_admin, sesion_actual

router = APIRouter(prefix="/api/admin/listas", tags=["listas"])

LISTAS = {
    "gasto-categorias": {"tabla": "gasto_categorias", "uso": "costes", "columna": "categoria",
                         "una": "la categoría", "modulo": "costes", "solo_admin": True},
    "gasto-estados": {"tabla": "gasto_estados", "uso": "costes", "columna": "estado",
                      "una": "el estado", "modulo": "costes", "solo_admin": True,
                      # la marca se copia a esta columna de cada gasto
                      "marca": "pagado", "espejo": "pagado"},
    "obra-estados": {"tabla": "obra_estados", "uso": "obras", "columna": "estado",
                     "una": "el estado", "modulo": "obras", "marca": "activa",
                     "solo_admin": True},
    "cita-estados": {"tabla": "cita_estados", "uso": "citas", "columna": "estado",
                     "una": "el estado", "modulo": "agenda", "solo_admin": True,
                     "papel": "uno de los estados con los que funciona la agenda"},
    "cliente-origenes": {"tabla": "cliente_origenes", "uso": "clientes", "columna": "origen",
                         "una": "el origen", "modulo": "clientes",
                         # el mismo canal se apunta también en la solicitud
                         "tambien": [("solicitudes", "origen")]},
    "solicitud-procedencias": {"tabla": "solicitud_procedencias", "uso": "solicitudes",
                               "columna": "procedencia", "una": "la procedencia",
                               "modulo": "solicitudes"},
}


def _usos(l: dict) -> list[tuple[str, str]]:
    """Todas las tablas donde se guarda el nombre de un elemento de la lista."""
    return [(l["uso"], l["columna"]), *l.get("tambien", [])]


def completar_cliente(d: dict, existente: dict | None):
    """El origen de un cliente, si se indica, tiene que ser uno de la lista."""
    if d.get("origen"):
        d["origen"] = _existente("cliente_origenes", d["origen"], "origen")["nombre"]


def completar_solicitud(d: dict, existente: dict | None):
    """El origen (cómo nos conoció) y la procedencia (por dónde llegó la
    solicitud), si se indican, tienen que ser de sus listas."""
    completar_cliente(d, existente)
    if d.get("procedencia"):
        fila = db.fila("SELECT nombre FROM solicitud_procedencias WHERE nombre = ? COLLATE NOCASE",
                       (d["procedencia"],))
        if not fila:
            raise HTTPException(422, "Esa procedencia no existe.")
        d["procedencia"] = fila["nombre"]


def estado_con_clave(clave: str, con=None) -> dict | None:
    """El estado de gasto con ese papel en el flujo: «validacion» o «cobro»."""
    con = con or db.conexion()
    fila = con.execute("SELECT * FROM gasto_estados WHERE clave = ? ORDER BY orden, id LIMIT 1",
                       (clave,)).fetchone()
    return dict(fila) if fila else None


def estado_pendiente(con=None) -> str | None:
    """El estado que se pone a un gasto nuevo del administrador (o de un parte):
    pendiente de cobro. Los de un miembro empiezan en validación (admin.py)."""
    con = con or db.conexion()
    e = estado_con_clave("cobro", con)
    if e:
        return e["nombre"]
    fila = con.execute("SELECT nombre FROM gasto_estados ORDER BY pagado, "
                       "COALESCE(clave, '') = 'validacion', orden, id LIMIT 1").fetchone()
    return fila[0] if fila else None


def _primero(tabla: str) -> str | None:
    fila = db.fila(f"SELECT nombre FROM {tabla} ORDER BY orden, id LIMIT 1")
    return fila["nombre"] if fila else None


def _existente(tabla: str, nombre, que: str) -> dict:
    fila = db.fila(f"SELECT * FROM {tabla} WHERE nombre = ? COLLATE NOCASE", (nombre or "",))
    if not fila:
        raise HTTPException(422, f"Ese {que} no existe.")
    return fila


# Categorías en las que un gasto lleva proveedor; en el resto (mano de obra)
# se vacía. La misma lista que CATEGORIAS_CON_PROVEEDOR en admin.js.
CATEGORIAS_CON_PROVEEDOR = ("material", "subcontrata", "desplazamiento", "empresa", "otros")


MOTIVOS_GASTO = ("obra", "visita", "otro")


def _motivo_gasto(d: dict, existente: dict | None):
    """Un gasto es por una obra, por una visita u otro. Con obra hay que
    elegir la obra; con visita, la visita; lo que no toca se vacía. Sin
    cliente puesto, se toma el de la obra o el de la visita."""
    ex = existente or {}
    if existente is None and not d.get("motivo"):
        d["motivo"] = "obra" if d.get("obra_id") else ("visita" if d.get("visita_id") else "otro")
    if "motivo" not in d:
        return
    m = str(d.get("motivo") or "otro").strip().lower()
    if m not in MOTIVOS_GASTO:
        raise HTTPException(400, "El gasto es por una obra, por una visita u otro.")
    d["motivo"] = m
    obra = d.get("obra_id", ex.get("obra_id"))
    visita = d.get("visita_id", ex.get("visita_id"))
    if m == "obra" and not obra:
        raise HTTPException(400, "Elige la obra del gasto.")
    if m == "visita" and not visita:
        raise HTTPException(400, "Elige la visita del gasto.")
    if m != "obra":
        d["obra_id"] = None
    if m != "visita":
        d["visita_id"] = None
    if not d.get("cliente_id", ex.get("cliente_id")):
        if m == "obra":
            v = db.fila("SELECT cliente_id, cliente_final_id FROM obras WHERE id = ?", (obra,)) or {}
            d["cliente_id"] = v.get("cliente_id")
            if not d.get("cliente_final_id", ex.get("cliente_final_id")):
                d["cliente_final_id"] = v.get("cliente_final_id")
        elif m == "visita":
            v = db.fila("SELECT cliente_id, cliente_final_id FROM visitas WHERE id = ?", (visita,)) or {}
            d["cliente_id"] = v.get("cliente_id")
            if not d.get("cliente_final_id", ex.get("cliente_final_id")):
                d["cliente_final_id"] = v.get("cliente_final_id")
    if d.get("cliente_final_id") and d.get("cliente_final_id") == d.get("cliente_id", ex.get("cliente_id")):
        d["cliente_final_id"] = None


def lineas_gasto(d: dict, existente: dict | None = None):
    """Las líneas de un gasto (pedido el 2026-12-28), si vienen en `d`.

    Se guardan en JSON y el importe y el IVA del gasto pasan a ser los de la
    suma: así obras, contabilidad y pagos no tienen que saber de líneas. Con
    varios tipos de IVA, el del gasto es el que da el total exacto (un 17,35 %).
    Quien cambia el importe sin mandar líneas las deja sin efecto."""
    if (existente or {}).get("tiempo_id"):
        d.pop("lineas", None)       # lo rehace su parte de horas
        return
    if "lineas" not in d:
        if (existente or {}).get("lineas") and ("importe" in d or "iva" in d):
            d["lineas"] = None
        return
    crudas = d["lineas"]
    try:
        if isinstance(crudas, str):
            crudas = json.loads(crudas or "[]")
        lineas = []
        for l in crudas or []:
            importe, iva = round(float(l["importe"]), 4), float(l.get("iva", 21))
            if not math.isfinite(importe) or not 0 <= iva <= 100:
                raise ValueError
            lineas.append({"concepto": str(l.get("concepto") or "").strip()[:200],
                           "importe": importe, "iva": int(iva) if iva == int(iva) else iva})
    except (TypeError, ValueError, KeyError, AttributeError):
        raise HTTPException(422, "Alguna línea del gasto no tiene bien el importe o el IVA.")
    if len(lineas) > 100:
        raise HTTPException(422, "Demasiadas líneas en un gasto (máximo 100).")
    if not lineas:
        d["lineas"] = None
        return
    base = round(sum(l["importe"] for l in lineas), 4)
    total = round(sum(round(l["importe"] * (1 + l["iva"] / 100) + 1e-9, 2) for l in lineas), 2)
    tipos = {l["iva"] for l in lineas}
    if len(tipos) == 1:
        iva = tipos.pop()
    elif abs(base) < 0.005:
        raise HTTPException(422, "Las líneas suman cero con distinto IVA: apúntalas en gastos separados.")
    else:
        iva = (total / base - 1) * 100
    d["lineas"] = json.dumps(lineas, ensure_ascii=False)
    d["importe"], d["iva"] = base, iva


def completar_gasto(d: dict, existente: dict | None):
    """Comprueba categoría y estado de un gasto y deja `pagado` a juego."""
    _motivo_gasto(d, existente)
    lineas_gasto(d, existente)
    if existente is None:
        d["estado"] = d.get("estado") or estado_pendiente()
        d["categoria"] = d.get("categoria") or _primero("gasto_categorias")
    if "estado" in d:
        e = _existente("gasto_estados", d["estado"], "estado de gasto")
        d["estado"], d["pagado"] = e["nombre"], e["pagado"]
    if d.get("categoria"):
        d["categoria"] = _existente("gasto_categorias", d["categoria"], "categoría de gasto")["nombre"]
    categoria = d["categoria"] if "categoria" in d else (existente or {}).get("categoria")
    if str(categoria or "").strip().lower() not in CATEGORIAS_CON_PROVEEDOR \
            and (d.get("proveedor_id") or (existente or {}).get("proveedor_id")):
        d["proveedor_id"] = None


def clave_estado_cita(nombre) -> str | None:
    """El papel del estado de una cita («pendiente», «hecha», «cancelada») o
    None si es uno que ha creado el administrador."""
    return db.escalar("SELECT clave FROM cita_estados WHERE nombre = ? COLLATE NOCASE",
                      (nombre or "",), None)


def completar_estado_cita(d: dict, existente: dict | None):
    """El estado de una cita tiene que ser uno de la lista. Una nueva sin
    estado empieza en el de papel «pendiente» (o el primero)."""
    if existente is None and not d.get("estado"):
        d["estado"] = (db.escalar("SELECT nombre FROM cita_estados WHERE clave = 'pendiente' "
                                  "ORDER BY orden, id LIMIT 1", (), None)
                       or _primero("cita_estados"))
    if "estado" in d:
        d["estado"] = _existente("cita_estados", d["estado"], "estado de cita")["nombre"]


def completar_obra(d: dict, existente: dict | None):
    """El estado de una obra tiene que ser uno de la lista."""
    if existente is None:
        d["estado"] = d.get("estado") or _primero("obra_estados")
    if "estado" in d:
        d["estado"] = _existente("obra_estados", d["estado"], "estado de obra")["nombre"]


def _lista(que: str) -> dict:
    l = LISTAS.get(que)
    if not l:
        raise HTTPException(404, "No encontrado")
    return l


def _puede_cambiar(u: dict, l: dict):
    """Categorías y estados son de toda la empresa: solo el administrador los
    crea, renombra o borra. Leerlos (para los desplegables) sigue yendo con el
    módulo."""
    if l.get("solo_admin"):
        exigir_admin(u)
    else:
        exigir(u, l["modulo"])


class Elemento(BaseModel):
    nombre: str = Field(min_length=1, max_length=60)
    marca: bool | None = None       # pagado / activa, en las listas que la llevan


def _nombre(e: Elemento) -> str:
    nombre = " ".join(e.nombre.split())
    if not nombre:
        raise HTTPException(422, "Pon un nombre.")
    return nombre


def _repetido(tabla: str, nombre: str, salvo: int = 0):
    if db.escalar(f"SELECT COUNT(*) FROM {tabla} WHERE nombre = ? COLLATE NOCASE AND id != ?",
                  (nombre, salvo)):
        raise HTTPException(409, f"Ya hay uno con el nombre «{nombre}».")


@router.get("/{que}")
def listar(que: str, u: dict = Depends(sesion_actual)):
    """La lista con cuántos registros usan cada elemento (de toda la empresa)."""
    l = _lista(que)
    exigir(u, l["modulo"])
    cuenta = " + ".join(f"(SELECT COUNT(*) FROM {t} r WHERE r.{c} = x.nombre)"
                        for t, c in _usos(l))
    return db.filas(f"SELECT x.*, {cuenta} AS n FROM {l['tabla']} x ORDER BY x.orden, x.id")


@router.post("/{que}", status_code=201)
def crear(que: str, e: Elemento, u: dict = Depends(sesion_actual)):
    l = _lista(que)
    _puede_cambiar(u, l)
    nombre = _nombre(e)
    _repetido(l["tabla"], nombre)
    with db.tx() as con:
        orden = con.execute(f"SELECT COALESCE(MAX(orden), 0) + 1 FROM {l['tabla']}").fetchone()[0]
        if l.get("marca"):
            nuevo = con.execute(
                f"INSERT INTO {l['tabla']} (nombre, {l['marca']}, orden) VALUES (?,?,?)",
                (nombre, 1 if e.marca else 0, orden)).lastrowid
        else:
            nuevo = con.execute(f"INSERT INTO {l['tabla']} (nombre, orden) VALUES (?,?)",
                                (nombre, orden)).lastrowid
    return db.fila(f"SELECT * FROM {l['tabla']} WHERE id = ?", (nuevo,))


@router.put("/{que}/{id_}")
def editar(que: str, id_: int, e: Elemento, u: dict = Depends(sesion_actual)):
    """Renombra (y los registros que lo llevan con él) o cambia su marca."""
    l = _lista(que)
    _puede_cambiar(u, l)
    viejo = db.fila(f"SELECT * FROM {l['tabla']} WHERE id = ?", (id_,))
    if not viejo:
        raise HTTPException(404, "No encontrado")
    nombre = _nombre(e)
    _repetido(l["tabla"], nombre, id_)
    if viejo.get("clave") and e.marca and l.get("marca") == "pagado":
        raise HTTPException(409, f"«{viejo['nombre']}» es un paso del flujo de los gastos: "
                                 "no puede contar como pagado.")
    with db.tx() as con:
        con.execute(f"UPDATE {l['tabla']} SET nombre = ? WHERE id = ?", (nombre, id_))
        for t, c in _usos(l):
            con.execute(f"UPDATE {t} SET {c} = ? WHERE {c} = ?", (nombre, viejo["nombre"]))
        if l.get("marca") and e.marca is not None:
            marca = 1 if e.marca else 0
            con.execute(f"UPDATE {l['tabla']} SET {l['marca']} = ? WHERE id = ?", (marca, id_))
            if l.get("espejo"):
                con.execute(f"UPDATE {l['uso']} SET {l['espejo']} = ? WHERE {l['columna']} = ?",
                            (marca, nombre))
    return db.fila(f"SELECT * FROM {l['tabla']} WHERE id = ?", (id_,))


@router.delete("/{que}/{id_}")
def borrar(que: str, id_: int, mover_a: str | None = None, u: dict = Depends(sesion_actual)):
    """Borra un elemento. Si hay registros con él, se pasan a `mover_a`."""
    l = _lista(que)
    _puede_cambiar(u, l)
    viejo = db.fila(f"SELECT * FROM {l['tabla']} WHERE id = ?", (id_,))
    if not viejo:
        raise HTTPException(404, "No encontrado")
    if viejo.get("clave"):
        papel = l.get("papel", "un paso del flujo de los gastos")
        raise HTTPException(409, f"«{viejo['nombre']}» es {papel}: "
                                 "se puede renombrar, pero no borrar.")
    if db.escalar(f"SELECT COUNT(*) FROM {l['tabla']}") <= 1:
        raise HTTPException(409, f"No se puede borrar: tiene que quedar al menos {l['una']}.")
    en_uso = sum(db.escalar(f"SELECT COUNT(*) FROM {t} WHERE {c} = ?", (viejo["nombre"],))
                 for t, c in _usos(l))
    destino = None
    if en_uso:
        if not mover_a:
            raise HTTPException(409, f"Hay {en_uso} registros con {l['una']} «{viejo['nombre']}». "
                                     "Di a cuál se pasan.")
        destino = db.fila(f"SELECT * FROM {l['tabla']} WHERE nombre = ? COLLATE NOCASE AND id != ?",
                          (mover_a, id_))
        if not destino:
            raise HTTPException(422, f"No existe {l['una']} al que pasarlos.")
    with db.tx() as con:
        if destino:
            for t, c in _usos(l):
                con.execute(f"UPDATE {t} SET {c} = ? WHERE {c} = ?",
                            (destino["nombre"], viejo["nombre"]))
            if l.get("espejo"):
                con.execute(f"UPDATE {l['uso']} SET {l['espejo']} = ? WHERE {l['columna']} = ?",
                            (destino[l["marca"]], destino["nombre"]))
        con.execute(f"DELETE FROM {l['tabla']} WHERE id = ?", (id_,))
    return {"ok": True, "movidos": en_uso}

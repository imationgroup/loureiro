"""Partes de tiempo: las horas que se le echan a una obra o a una visita.

Un parte se escribe a mano: tantas horas y minutos de tal día. El alta, la
edición, el borrado y la lista salen del CRUD genérico
(admin.TABLAS["tiempos"]); aquí va solo lo que ese CRUD no sabe hacer: decir
a qué obras (y de qué clientes) puede echar partes cada persona.

Un miembro solo echa partes en las obras en curso a las que está asignado
como profesional (Obras → Asignar); el administrador, en cualquiera.

Hubo un cronómetro (la columna `arrancado` es de entonces). Se quitó: los
partes que se quedaron contando se cierran al arrancar (ver cerrar_cronometros).

Cada parte genera su gasto de mano de obra en la obra: las horas por la
tarifa del profesional (ver gasto_de_parte). Se rehace cada vez que el parte
cambia, así que ese gasto no se toca a mano: se corrige el parte.
"""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from . import db
from .auth import es_admin, exigir, responsable_por_defecto, sesion_actual, sin_clientes, ve_clientes
from .listas import estado_pendiente

# Va montado antes del CRUD genérico: su /{recurso}/{id} se tragaría
# /tiempos/obras como si «obras» fuese el id de un parte.
router = APIRouter(prefix="/api/admin/tiempos", tags=["tiempos"])


def obras_del_parte(u: dict) -> tuple[str, tuple]:
    """Condición SQL (sobre `obras`) con las obras a las que puede echar partes."""
    if es_admin(u):
        return "1=1", ()
    return ("estado = 'en curso' COLLATE NOCASE"
            " AND id IN (SELECT obra_id FROM obra_profesionales WHERE profesional_id = ?)",
            (u.get("profesional_id") or 0,))


def comprobar_obra(u: dict, obra_id) -> None:
    """Un miembro solo echa partes a obras en curso a las que está asignado."""
    if not obra_id or es_admin(u):
        return
    cond, params = obras_del_parte(u)
    if not db.fila(f"SELECT id FROM obras WHERE id = ? AND {cond}", (obra_id, *params)):
        raise HTTPException(403, "Solo puedes echar partes a obras en curso a las que estás asignado")


MOTIVOS_PARTE = ("obra", "visita")


def completar_parte(d: dict, existente: dict | None):
    """Un parte va a una obra (y hay que elegirla) o a una visita (ídem).
    Lo que no toca se vacía."""
    ex = existente or {}
    if existente is None and not d.get("motivo"):
        d["motivo"] = "visita" if d.get("visita_id") and not d.get("obra_id") else "obra"
    if "motivo" not in d:
        return
    m = str(d.get("motivo") or "obra").strip().lower()
    if m not in MOTIVOS_PARTE:
        raise HTTPException(400, "El parte va a una obra o a una visita.")
    d["motivo"] = m
    if m == "obra" and not d.get("obra_id", ex.get("obra_id")):
        raise HTTPException(400, "Elige la obra del parte.")
    if m == "visita" and not d.get("visita_id", ex.get("visita_id")):
        raise HTTPException(400, "Elige la visita del parte.")
    if m == "obra":
        d["visita_id"] = None
    else:
        d["obra_id"] = None


# El presupuesto de una obra: el que ella apunta o el que la apunta a ella
# (la relación va en los dos lados y en obras antiguas puede faltar uno).
_PRESU = ("COALESCE((SELECT {col} FROM presupuestos WHERE presupuestos.id = obras.presupuesto_id),"
          " (SELECT {col} FROM presupuestos WHERE presupuestos.obra_id = obras.id"
          " ORDER BY presupuestos.id DESC LIMIT 1))")
# El cliente de la obra; si la obra no lo guarda, el de su presupuesto (es el
# que enseña Trabajos). Y su cliente final (la casa), que solo está ahí.
_CLIENTE = f"COALESCE(obras.cliente_id, {_PRESU.format(col='cliente_id')})"
_FINAL = _PRESU.format(col="cliente_final_id")


@router.get("/obras")
def obras(u: dict = Depends(sesion_actual)):
    """Las obras del desplegable del parte, con su cliente y su cliente final."""
    exigir(u, "tiempos")
    cond, params = obras_del_parte(u)
    filas = db.filas(f"""SELECT obras.*, {_CLIENTE} AS _cliente, {_FINAL} AS cliente_final_id
                         FROM obras WHERE {cond} ORDER BY id DESC""", params)
    for f in filas:
        f["cliente_id"] = f.pop("_cliente")
        # El importe del presupuesto no hace falta para echar un parte.
        if not es_admin(u):
            f.pop("importe_venta", None)
    return sin_clientes(u, filas)


@router.get("/clientes")
def clientes(u: dict = Depends(sesion_actual)):
    """Los clientes de esas obras (y sus clientes finales): los únicos que se
    pueden elegir en el parte. Sin el permiso de clientes, lista vacía (elige
    la obra directamente)."""
    if not ve_clientes(u):
        return []
    exigir(u, "tiempos")
    if es_admin(u):
        return db.filas("SELECT * FROM clientes ORDER BY nombre COLLATE NOCASE")
    cond, params = obras_del_parte(u)
    return db.filas(f"""SELECT * FROM clientes
                        WHERE id IN (SELECT {_CLIENTE} FROM obras WHERE {cond})
                           OR id IN (SELECT {_FINAL} FROM obras WHERE {cond})
                        ORDER BY nombre COLLATE NOCASE""", params + params)


@router.post("/{id_}/visto")
def visto(id_: int, u: dict = Depends(sesion_actual)):
    """El administrador ya ha visto el parte: deja de salir en la campanita."""
    if not es_admin(u):
        raise HTTPException(403, "Solo el administrador")
    with db.tx() as con:
        con.execute("UPDATE tiempos SET aviso_admin = 0 WHERE id = ?", (id_,))
    return {"ok": True}


def cerrar_cronometros():
    """Guarda lo contado en los partes que se quedaron con el cronómetro en marcha."""
    ahora = datetime.now(timezone.utc)
    with db.tx() as con:
        for p in con.execute("SELECT id, segundos, arrancado FROM tiempos "
                             "WHERE arrancado IS NOT NULL").fetchall():
            desde = datetime.fromisoformat(p["arrancado"])
            if not desde.tzinfo:
                desde = desde.replace(tzinfo=timezone.utc)
            total = (p["segundos"] or 0) + max(0, int((ahora - desde).total_seconds()))
            con.execute("UPDATE tiempos SET segundos = ?, arrancado = NULL WHERE id = ?",
                        (total, p["id"]))
            gasto_de_parte(con, p["id"])


# ═══ El gasto que genera el parte ═════════════════════════════════════════

# SQL: el gasto es mano de obra (sale de un parte o lleva esa categoría). Lo
# «ganado» de un profesional es solo esto; el resto de gastos a su nombre
# (material que pagó él, desplazamientos…) se le devuelve, pero no lo gana.
MANO_DE_OBRA = "(tiempo_id IS NOT NULL OR lower(trim(categoria)) = 'mano de obra')"

def _categoria_mano_de_obra(con) -> str:
    """«mano de obra» si sigue en la lista; si la renombraron, la primera."""
    fila = con.execute("SELECT nombre FROM gasto_categorias WHERE nombre = 'mano de obra'").fetchone() \
        or con.execute("SELECT nombre FROM gasto_categorias ORDER BY orden, id LIMIT 1").fetchone()
    return fila["nombre"] if fila else "mano de obra"


def _duracion(segundos: int) -> str:
    h, m = divmod(round(segundos / 60), 60)
    return f"{h} h {m:02d} min" if h else f"{m} min"


def gasto_de_parte(con, tiempo_id: int):
    """Crea, rehace o quita el gasto de mano de obra de un parte.

    Importe = horas × tarifa del profesional, sin IVA (como todos los gastos).
    Lleva IVA si el profesional es autónomo (factura); si es de la plantilla,
    no. Sin obra ni visita, sin profesional, sin tarifa o sin tiempo no hay
    gasto. El gasto va a lo mismo que el parte, con sus clientes.
    El estado de pago se respeta: si ya se marcó pagado, sigue pagado.
    """
    p = con.execute("""SELECT t.*, pr.nombre AS profesional, pr.tarifa_hora, pr.autonomo
                       FROM tiempos t LEFT JOIN profesionales pr ON pr.id = t.profesional_id
                       WHERE t.id = ?""", (tiempo_id,)).fetchone()
    previo = con.execute("SELECT id FROM costes WHERE tiempo_id = ?", (tiempo_id,)).fetchone()
    importe = round((p["segundos"] or 0) / 3600 * (p["tarifa_hora"] or 0), 2) if p else 0
    if not p or not (p["obra_id"] or p["visita_id"]) or importe <= 0:
        if previo:
            con.execute("DELETE FROM costes WHERE id = ?", (previo["id"],))
        return

    concepto = " · ".join(x for x in (
        "Mano de obra", p["profesional"], (p["concepto"] or "").strip(),
        f"{_duracion(p['segundos'])} a {p['tarifa_hora']:g} €/h") if x)
    if p["obra_id"]:
        cli = con.execute("SELECT cliente_id, NULL AS cliente_final_id FROM obras WHERE id = ?",
                          (p["obra_id"],)).fetchone()
    else:
        cli = con.execute("SELECT cliente_id, cliente_final_id FROM visitas WHERE id = ?",
                          (p["visita_id"],)).fetchone()
    datos = {
        "motivo": "obra" if p["obra_id"] else "visita",
        "obra_id": p["obra_id"], "visita_id": p["visita_id"],
        "cliente_id": cli["cliente_id"] if cli else None,
        "cliente_final_id": cli["cliente_final_id"] if cli else None,
        "profesional_id": p["profesional_id"],
        "categoria": _categoria_mano_de_obra(con), "concepto": concepto[:200],
        "importe": importe, "iva": 21 if p["autonomo"] else 0,
        "fecha": p["fecha"], "apuntado_por": p["usuario_id"],
    }
    if previo:
        con.execute("UPDATE costes SET %s WHERE id = ?" % ", ".join(f"{k} = ?" for k in datos),
                    (*datos.values(), previo["id"]))
    else:
        # Solo al crearlo: si el administrador le cambia el responsable, se respeta.
        datos.update(tiempo_id=tiempo_id, usuario_id=responsable_por_defecto() or p["usuario_id"],
                     estado=estado_pendiente(), pagado=0)
        con.execute("INSERT INTO costes (%s) VALUES (%s)"
                    % (", ".join(datos), ", ".join("?" * len(datos))), tuple(datos.values()))


def gastos_del_profesional(con, profesional_id: int):
    """Al cambiar la tarifa de un profesional, se rehacen los gastos de sus partes."""
    for (id_,) in con.execute("SELECT id FROM tiempos WHERE profesional_id = ?",
                              (profesional_id,)).fetchall():
        gasto_de_parte(con, id_)

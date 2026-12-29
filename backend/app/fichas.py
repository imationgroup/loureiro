"""Fichas de resumen de una obra y de un profesional.

Al pinchar una obra o un profesional en el panel se abre una pantalla como el
Panel, pero de esa obra o esa persona: cómo va el dinero, las horas, los
plazos, quién trabaja, lo próximo en la agenda y lo último que ha pasado.
(La del cliente está en admin.py, `ficha_cliente`.)

Todo sale en una petición y con las mismas reglas que el resto del panel:
cada apartado solo si quien mira tiene ese módulo, y un miembro solo ve lo
suyo. Los importes van como en Obras: sin IVA o con IVA según la
configuración (`imp`, `venta`); lo que se debe cobrar o pagar, con IVA, que
es el dinero que de verdad entra o sale.
"""

from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException

from . import db
from .auth import es_admin, exigir, filtro_responsable, obras_suyas, puede, sesion_actual, ve_clientes
from .documentos import total_obra_con_iva, totales
from .iva import facturado_obra, imp, va_en_obra, venta
from .tiempos import MANO_DE_OBRA
from .agenda import de_profesional, nombres_profesionales

router = APIRouter(prefix="/api/admin", tags=["panel"])

MADRID = ZoneInfo("Europe/Madrid")
# Lo que se debe, con IVA y redondeado a céntimos por apunte, como en el Panel.
CON_IVA = "ROUND(importe * (1 + iva / 100.0) + 1e-9, 2)"


def _clave(alias: str = "x") -> str:
    """Los estados de las citas se pueden renombrar: se mira su papel."""
    return (f"COALESCE((SELECT clave FROM cita_estados WHERE nombre = {alias}.estado COLLATE NOCASE), "
            f"lower({alias}.estado))")


VIVA = f"{_clave()} NOT IN ('cancelada', 'hecha')"
NO_CANCELADA = f"{_clave()} IS NOT 'cancelada'"


def _ahora() -> str:
    """Las citas se guardan en hora de Ourense y sin zona: se compara igual."""
    return datetime.now(MADRID).strftime("%Y-%m-%dT%H:%M")


# ═══ Obra ═══════════════════════════════════════════════════════════════

@router.get("/obras/{id_}/resumen")
def resumen_obra(id_: int, u: dict = Depends(sesion_actual)):
    exigir(u, "obras")
    f, p = filtro_responsable(u, "o")
    o = db.fila(f"""
        SELECT o.*, {venta('o')} AS venta,
               TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
               c.telefono AS cliente_telefono, c.email AS cliente_email,
               {db.sql_nombre_cliente('cf')} AS cliente_final, cf.telefono AS cliente_final_telefono
        FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
        LEFT JOIN clientes cf ON cf.id = o.cliente_final_id
        WHERE o.id = ? AND {f}""", (id_, *p))
    if not o:
        raise HTTPException(404, "Esa obra no existe o no la llevas tú.")
    if not ve_clientes(u):
        for k in ("cliente_id", "cliente", "cliente_telefono", "cliente_email",
                  "cliente_final_id", "cliente_final", "cliente_final_telefono"):
            o[k] = None
    o["activa"] = bool(db.escalar("SELECT activa FROM obra_estados WHERE nombre = ? COLLATE NOCASE",
                                  (o["estado"],)))
    i = imp()
    res: dict[str, Any] = {"obra": o}

    # ── Dinero ──
    gastos = db.escalar(f"SELECT SUM({i}) FROM costes WHERE obra_id = ?", (id_,)) or 0
    # Lo presupuestado con IVA, lo que paga el cliente: el total del
    # presupuesto, o el importe escrito a mano (la base) con el 21 %.
    total_obra = total_obra_con_iva(o)
    # Con facturas, «venta» (y con ella margen e IRPF) es lo facturado.
    fact_total = db.escalar(f"SELECT {facturado_obra('o', True)} FROM obras o WHERE o.id = ?", (id_,), None)
    res["dinero"] = {
        "venta": round(o["venta"] or 0, 2),
        "venta_de": "facturas" if fact_total is not None else "presupuesto",
        "venta_con_iva": round(fact_total if fact_total is not None else total_obra, 2),
        "gastos": round(gastos, 2),
        # Lo que sale de caja, con el IVA de los tiques, aunque luego se recupere.
        "gastos_con_iva": round(db.escalar(f"SELECT SUM({CON_IVA}) FROM costes WHERE obra_id = ?",
                                           (id_,)) or 0, 2),
        "facturado": round(db.escalar(f"SELECT SUM({i}) FROM ingresos WHERE obra_id = ?", (id_,)) or 0, 2),
        "por_pagar": round(db.escalar(f"SELECT SUM({CON_IVA}) FROM costes WHERE obra_id = ? AND pagado = 0",
                                      (id_,)) or 0, 2),
    }
    res["gastos_categoria"] = db.filas(f"""
        SELECT COALESCE(NULLIF(TRIM(categoria), ''), 'otros') AS categoria, SUM({i}) AS importe,
               COUNT(*) AS n
        FROM costes WHERE obra_id = ? GROUP BY 1 ORDER BY importe DESC""", (id_,))
    # Cada apunte que suma en «Gastos», para poder ver de dónde sale la cifra.
    res["gastos_lista"] = db.filas(f"""
        SELECT x.id, x.fecha, x.concepto, COALESCE(NULLIF(TRIM(x.categoria), ''), 'otros') AS categoria,
               x.tiempo_id, x.pagado, x.factura_ref, ROUND({imp('x')}, 2) AS importe,
               {CON_IVA.replace('importe', 'x.importe').replace('iva', 'x.iva')} AS con_iva,
               COALESCE(pv.nombre, pr.nombre) AS quien
        FROM costes x
        LEFT JOIN proveedores pv ON pv.id = x.proveedor_id
        LEFT JOIN profesionales pr ON pr.id = x.profesional_id
        WHERE x.obra_id = ? ORDER BY x.fecha DESC, x.id DESC""", (id_,))

    # Facturas y presupuesto: solo con esos módulos. Lo cobrado y lo pendiente,
    # con IVA, de las facturas que no están anuladas.
    res["facturas"] = None
    if puede(u, "facturas"):
        fac = db.filas("""SELECT id, numero, fecha, vencimiento, estado FROM facturas
                          WHERE obra_id = ? ORDER BY fecha DESC, id DESC""", (id_,))
        for x in fac:
            x.update(totales(db.filas("SELECT * FROM factura_lineas WHERE factura_id = ?", (x["id"],))))
        vivas = [x for x in fac if x["estado"] != "anulada"]
        hoy = date.today().isoformat()
        res["facturas"] = fac
        # Lo que se le cobra al cliente, con IVA. Sin ninguna factura todavía,
        # el presupuesto de la obra (o su importe escrito a mano, con el 21 %).
        # En cuanto hay facturas mandan ellas: si una se rebaja (de 1.500 a
        # 100 €), lo por cobrar baja con ella (pedido el 2026-12-05).
        cobrado = sum(x["total"] for x in vivas if x["estado"] == "cobrada")
        # A un miembro, sin facturas, no se le dice: es lo presupuestado.
        a_cobrar = sum(x["total"] for x in vivas) if vivas else total_obra if es_admin(u) else 0
        res["dinero"].update({
            "cobrado": round(cobrado, 2),
            "a_cobrar": round(a_cobrar, 2),
            "por_cobrar": round(max(a_cobrar - cobrado, 0), 2),
            "vencido": round(sum(x["total"] for x in vivas if x["estado"] != "cobrada"
                                 and x["vencimiento"] and x["vencimiento"] < hoy), 2),
        })
    else:
        res["dinero"].pop("facturado")
    res["presupuestos"] = None
    if puede(u, "presupuestos"):
        # «va»: si es de los que suman en la obra (se eligen desde su ficha).
        pre = db.filas(f"""SELECT px.id, px.numero, px.fecha, px.estado, px.firmado_el,
                                  {va_en_obra('o')} AS va
                           FROM obras o JOIN presupuestos px ON px.obra_id = o.id OR px.id = o.presupuesto_id
                           WHERE o.id = ? ORDER BY px.fecha DESC, px.id DESC""", (id_,))
        for x in pre:
            x.update(totales(db.filas("SELECT * FROM presupuesto_lineas WHERE presupuesto_id = ?",
                                      (x["id"],))))
        res["presupuestos"] = pre

    # Las notas de la solicitud de la que sale la obra (por su presupuesto,
    # directo o a través de la visita). Solo se enseñan: no se copian, así
    # que lo que se corrija en la solicitud se ve corregido aquí también.
    res["solicitud"] = db.fila("""
        SELECT s.id, s.creado, s.servicio, s.mensaje, s.notas
        FROM presupuestos p
        LEFT JOIN visitas v ON v.id = p.visita_id
        JOIN solicitudes s ON s.id = COALESCE(p.solicitud_id, v.solicitud_id)
        WHERE p.id = COALESCE(?, (SELECT id FROM presupuestos WHERE obra_id = ? ORDER BY id LIMIT 1))""",
        (o.get("presupuesto_id"), id_))
    # Las notas internas del presupuesto (traen las de la solicitud y se
    # completan allí): si las hay, son las que se enseñan en la obra.
    res["notas_internas"] = db.escalar("""
        SELECT notas_internas FROM presupuestos
        WHERE id = COALESCE(?, (SELECT id FROM presupuestos WHERE obra_id = ? ORDER BY id LIMIT 1))""",
        (o.get("presupuesto_id"), id_), None)

    # ── Horas y equipo ──
    # Los asignados y cualquiera que haya echado horas o tenga gastos aquí,
    # aunque ya no esté asignado.
    por_pro = {r["profesional_id"]: r for r in db.filas(f"""
        SELECT pr.id AS profesional_id, pr.nombre, pr.categoria, pr.telefono, pr.tarifa_hora,
               op.rol, op.id IS NOT NULL AS asignado,
               COALESCE((SELECT SUM(segundos) FROM tiempos WHERE obra_id = ? AND profesional_id = pr.id), 0) AS segundos,
               COALESCE((SELECT SUM({i}) FROM costes WHERE obra_id = ? AND profesional_id = pr.id), 0) AS importe,
               -- Aparte, lo que sale de sus partes (horas × tarifa) y el resto
               -- de gastos a su nombre (material, desplazamientos…).
               COALESCE((SELECT SUM({i}) FROM costes WHERE obra_id = ? AND profesional_id = pr.id
                         AND tiempo_id IS NOT NULL), 0) AS mano_obra,
               (SELECT MAX(fecha) FROM tiempos WHERE obra_id = ? AND profesional_id = pr.id) AS ultimo
        FROM profesionales pr
        LEFT JOIN obra_profesionales op ON op.profesional_id = pr.id AND op.obra_id = ?
        WHERE op.id IS NOT NULL
           OR pr.id IN (SELECT profesional_id FROM tiempos WHERE obra_id = ?)
           OR pr.id IN (SELECT profesional_id FROM costes WHERE obra_id = ?)
        ORDER BY segundos DESC, pr.nombre COLLATE NOCASE""", (id_,) * 7)}
    for e in por_pro.values():
        e["otros_gastos"] = round(e["importe"] - e["mano_obra"], 2)
    res["equipo"] = list(por_pro.values())
    res["horas"] = {
        "segundos": db.escalar("SELECT SUM(segundos) FROM tiempos WHERE obra_id = ?", (id_,)) or 0,
        "partes": db.escalar("SELECT COUNT(*) FROM tiempos WHERE obra_id = ?", (id_,)) or 0,
        "dias": db.escalar("SELECT COUNT(DISTINCT fecha) FROM tiempos WHERE obra_id = ?", (id_,)) or 0,
    }

    # ── Agenda ──
    ahora = _ahora()
    res["citas"] = None
    if puede(u, "agenda"):
        campos = f"""x.id, x.titulo, x.tipo, x.inicio, x.fin, x.estado,
                     {nombres_profesionales('x')} AS profesional"""
        res["citas"] = {
            "proximas": db.filas(f"""
                SELECT {campos} FROM citas x
                WHERE x.obra_id = ? AND x.inicio >= ? AND {VIVA}
                ORDER BY x.inicio LIMIT 5""", (id_, ahora[:10])),
            "ultima": db.fila(f"""
                SELECT {campos} FROM citas x
                WHERE x.obra_id = ? AND x.inicio < ? AND {NO_CANCELADA}
                ORDER BY x.inicio DESC LIMIT 1""", (id_, ahora[:10])),
        }

    # ── Tareas y notas ──
    res["tareas"] = db.filas("""SELECT id, tipo, titulo, creado FROM tareas
                                WHERE obra_id = ? AND estado = 'pendiente' ORDER BY id DESC""", (id_,))
    res["notas"] = None
    if puede(u, "notas"):
        fn, pn = filtro_responsable(u, "x")
        res["notas"] = db.filas(f"""
            SELECT x.id, x.titulo, x.contenido, COALESCE(x.actualizado, x.creado) AS cuando,
                   (SELECT COUNT(*) FROM nota_fotos WHERE nota_id = x.id) AS n_fotos
            FROM notas x WHERE x.obra_id = ? AND {fn}
            ORDER BY COALESCE(x.actualizado, x.creado) DESC, x.id DESC""", (id_, *pn))

    # ── Lo último que ha pasado ──
    act = []
    for r in db.filas(f"""SELECT c.fecha, c.concepto, c.categoria, {i} AS importe, pr.nombre AS profesional,
                                 c.tiempo_id
                          FROM costes c LEFT JOIN profesionales pr ON pr.id = c.profesional_id
                          WHERE c.obra_id = ? ORDER BY c.fecha DESC, c.id DESC LIMIT 8""", (id_,)):
        if r["tiempo_id"]:
            continue  # el parte ya sale abajo, con sus horas
        act.append({"tipo": "gasto", "fecha": r["fecha"], "texto": r["concepto"],
                    "detalle": r["categoria"], "importe": r["importe"]})
    for r in db.filas("""SELECT t.fecha, t.concepto, t.segundos, pr.nombre AS profesional
                         FROM tiempos t LEFT JOIN profesionales pr ON pr.id = t.profesional_id
                         WHERE t.obra_id = ? ORDER BY t.fecha DESC, t.id DESC LIMIT 8""", (id_,)):
        act.append({"tipo": "parte", "fecha": r["fecha"], "texto": r["concepto"] or "Parte de horas",
                    "detalle": r["profesional"], "segundos": r["segundos"]})
    for x in res["facturas"] or []:
        act.append({"tipo": "factura", "fecha": x["fecha"], "texto": "Factura " + (x["numero"] or ""),
                    "detalle": x["estado"], "importe": x["total"]})
    for x in res["notas"] or []:
        act.append({"tipo": "nota", "fecha": str(x["cuando"])[:10], "texto": x["titulo"] or "Nota",
                    "detalle": None})
    act.sort(key=lambda a: str(a["fecha"] or ""), reverse=True)
    res["actividad"] = act[:10]
    if res["notas"] is not None:
        res["notas"] = res["notas"][:4]
    return res


# ═══ Profesional ════════════════════════════════════════════════════════

def _meses(n: int, hoy: date) -> list[str]:
    anio, mes, meses = hoy.year, hoy.month, []
    for _ in range(n):
        meses.insert(0, f"{anio}-{mes:02d}")
        mes -= 1
        if mes == 0:
            anio, mes = anio - 1, 12
    return meses


@router.get("/profesionales/{id_}/resumen")
def resumen_profesional(id_: int, u: dict = Depends(sesion_actual)):
    """Lo que hace un profesional: sus obras, sus horas, lo que ha ganado y lo
    que se le debe, y lo próximo que tiene en la agenda.

    El dinero (lo ganado, lo pagado y lo pendiente) solo lo ven el
    administrador y el propio profesional. Un miembro que mira la ficha de
    otro ve las horas y las obras de las obras con las que trabaja él.
    """
    exigir(u, "profesionales")
    pr = db.fila("SELECT * FROM profesionales WHERE id = ?", (id_,))
    if not pr:
        raise HTTPException(404, "Ese profesional no existe.")
    propio = es_admin(u) or u.get("profesional_id") == id_
    # Sus propias horas son suyas en cualquier obra (como en su Panel); las de
    # otro, solo en las obras con las que trabaja quien mira.
    fo, po = ("1=1", ()) if propio else obras_suyas(u, "o")
    i = imp()
    hoy = date.today()
    meses = _meses(12, hoy)
    res: dict[str, Any] = {"profesional": pr, "dinero_visible": propio}

    # Horas de las obras que puede ver quien mira.
    t_obra = f"(t.obra_id IS NULL OR t.obra_id IN (SELECT o.id FROM obras o WHERE {fo}))"
    horas_mes = {r["mes"]: r["segundos"] for r in db.filas(f"""
        SELECT strftime('%Y-%m', t.fecha) AS mes, SUM(t.segundos) AS segundos FROM tiempos t
        WHERE t.profesional_id = ? AND {t_obra} AND strftime('%Y-%m', t.fecha) BETWEEN ? AND ?
        GROUP BY mes""", (id_, *po, meses[0], meses[-1]))}
    ganado_mes = {r["mes"]: r["importe"] for r in db.filas(f"""
        SELECT strftime('%Y-%m', fecha) AS mes, SUM({i}) AS importe FROM costes
        WHERE profesional_id = ? AND {MANO_DE_OBRA} AND strftime('%Y-%m', fecha) BETWEEN ? AND ?
        GROUP BY mes""", (id_, meses[0], meses[-1]))} if propio else {}
    res["evolucion"] = [{"mes": m, "segundos": horas_mes.get(m, 0),
                         "ganado": ganado_mes.get(m, 0) if propio else None} for m in meses]

    def horas(desde: str) -> int:
        return db.escalar(f"""SELECT SUM(t.segundos) FROM tiempos t
                              WHERE t.profesional_id = ? AND {t_obra} AND t.fecha >= ?""",
                          (id_, *po, desde)) or 0

    res["horas"] = {
        "mes": horas(hoy.strftime("%Y-%m-01")),
        "anio": horas(f"{hoy.year}-01-01"),
        "total": horas("0000"),
        "ultimo": db.escalar(f"SELECT MAX(t.fecha) FROM tiempos t WHERE t.profesional_id = ? AND {t_obra}",
                             (id_, *po), None),
    }
    res["dinero"] = None
    if propio:
        res["dinero"] = {
            "ganado_anio": round(db.escalar(f"""SELECT SUM({i}) FROM costes
                                                WHERE profesional_id = ? AND {MANO_DE_OBRA} AND fecha >= ?""",
                                            (id_, f"{hoy.year}-01-01")) or 0, 2),
            "ganado_total": round(db.escalar(f"SELECT SUM({i}) FROM costes WHERE profesional_id = ? AND {MANO_DE_OBRA}",
                                             (id_,)) or 0, 2),
            "pagado": round(db.escalar(f"SELECT SUM({CON_IVA}) FROM costes WHERE profesional_id = ? AND pagado = 1",
                                       (id_,)) or 0, 2),
            "pendiente": round(db.escalar(f"SELECT SUM({CON_IVA}) FROM costes WHERE profesional_id = ? AND pagado = 0",
                                          (id_,)) or 0, 2),
        }
        # El detalle de cada caja, para abrirlo al pincharla: los mismos
        # apuntes con los que se suman las cifras de arriba.
        obra_de = "(SELECT titulo FROM obras WHERE id = costes.obra_id) AS obra"
        res["dinero"]["ganado_detalle"] = db.filas(f"""
            SELECT id, fecha, concepto, categoria, obra_id, {obra_de}, ROUND({i}, 2) AS importe, pagado
            FROM costes WHERE profesional_id = ? AND {MANO_DE_OBRA} AND fecha >= ?
            ORDER BY fecha DESC, id DESC""", (id_, f"{hoy.year}-01-01"))
        res["dinero"]["pendiente_detalle"] = db.filas(f"""
            SELECT id, fecha, concepto, categoria, obra_id, {obra_de}, {CON_IVA} AS importe
            FROM costes WHERE profesional_id = ? AND pagado = 0
            ORDER BY fecha, id""", (id_,))

    # Sus obras: asignado, con horas o con gastos a su nombre. Las activas primero.
    obras = db.filas(f"""
        SELECT o.id, o.titulo, o.codigo, o.estado, o.ciudad, o.fecha_inicio, o.fecha_fin_prevista,
               o.fecha_fin_real, TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS cliente,
               COALESCE((SELECT activa FROM obra_estados WHERE nombre = o.estado COLLATE NOCASE), 0) AS activa,
               (SELECT rol FROM obra_profesionales WHERE obra_id = o.id AND profesional_id = ?) AS rol,
               COALESCE((SELECT SUM(segundos) FROM tiempos WHERE obra_id = o.id AND profesional_id = ?), 0) AS segundos,
               COALESCE((SELECT SUM({i}) FROM costes
                         WHERE obra_id = o.id AND profesional_id = ? AND {MANO_DE_OBRA}), 0) AS importe,
               COALESCE((SELECT SUM({CON_IVA}) FROM costes
                         WHERE obra_id = o.id AND profesional_id = ? AND pagado = 0), 0) AS pendiente,
               (SELECT MAX(fecha) FROM tiempos WHERE obra_id = o.id AND profesional_id = ?) AS ultimo
        FROM obras o LEFT JOIN clientes c ON c.id = o.cliente_id
        WHERE (o.id IN (SELECT obra_id FROM obra_profesionales WHERE profesional_id = ?)
            OR o.id IN (SELECT obra_id FROM tiempos WHERE profesional_id = ?)
            OR o.id IN (SELECT obra_id FROM costes WHERE profesional_id = ?))
          AND {fo}
        ORDER BY activa DESC, COALESCE(ultimo, o.fecha_inicio, o.creado) DESC""",
                     (id_,) * 8 + po)
    for o in obras:
        o["activa"] = bool(o["activa"])
        if not propio:
            o["importe"] = o["pendiente"] = None
        if not ve_clientes(u):
            o["cliente"] = None
    res["obras"] = obras

    # Agenda: lo próximo y lo hecho este mes. Un miembro, las citas que ve.
    res["citas"] = None
    if puede(u, "agenda"):
        fc, pc = ("1=1", ()) if propio else ("x.usuario_id = ?", (u["id"],))
        res["citas"] = {
            "proximas": db.filas(f"""
                SELECT x.id, x.titulo, x.tipo, x.inicio, x.fin, x.estado, o.titulo AS obra
                FROM citas x LEFT JOIN obras o ON o.id = x.obra_id
                WHERE {de_profesional('x')} AND x.inicio >= ? AND {VIVA} AND {fc}
                ORDER BY x.inicio LIMIT 6""", (id_, _ahora()[:10], *pc)),
            "mes": db.escalar(f"""SELECT COUNT(*) FROM citas x
                                  WHERE {de_profesional('x')} AND {NO_CANCELADA}
                                    AND substr(x.inicio, 1, 7) = ? AND {fc}""",
                              (id_, hoy.strftime("%Y-%m"), *pc)) or 0,
            "mes_lista": db.filas(f"""
                SELECT x.id, x.titulo, x.tipo, x.inicio, x.fin, x.estado, o.titulo AS obra
                FROM citas x LEFT JOIN obras o ON o.id = x.obra_id
                WHERE {de_profesional('x')} AND {NO_CANCELADA}
                  AND substr(x.inicio, 1, 7) = ? AND {fc}
                ORDER BY x.inicio""", (id_, hoy.strftime("%Y-%m"), *pc)),
        }

    res["partes"] = db.filas(f"""
        SELECT t.id, t.fecha, t.concepto, t.segundos, o.titulo AS obra
        FROM tiempos t LEFT JOIN obras o ON o.id = t.obra_id
        WHERE t.profesional_id = ? AND {t_obra}
        ORDER BY t.fecha DESC, t.id DESC LIMIT 8""", (id_, *po))
    # Los partes del año, para el detalle de «Horas este mes» y «este año».
    res["partes_anio"] = db.filas(f"""
        SELECT t.id, t.fecha, t.concepto, t.segundos, t.obra_id, o.titulo AS obra
        FROM tiempos t LEFT JOIN obras o ON o.id = t.obra_id
        WHERE t.profesional_id = ? AND {t_obra} AND t.fecha >= ?
        ORDER BY t.fecha DESC, t.id DESC""", (id_, *po, f"{hoy.year}-01-01"))
    return res


# ═══ Cliente: lo que se añade a su ficha ════════════════════════════════

def agenda_de_cliente(u: dict, cliente_id: int) -> dict | None:
    """Próximas citas del cliente y la última que hubo, para su ficha."""
    if not puede(u, "agenda"):
        return None
    f, p = filtro_responsable(u, "x")
    if not es_admin(u) and u.get("profesional_id"):
        f, p = f"(x.usuario_id = ? OR {de_profesional('x')})", (u["id"], u["profesional_id"])
    hoy = _ahora()[:10]
    campos = f"x.id, x.titulo, x.tipo, x.inicio, x.estado, o.titulo AS obra, {nombres_profesionales('x')} AS profesional"
    desde = """FROM citas x LEFT JOIN obras o ON o.id = x.obra_id"""
    return {
        "proximas": db.filas(f"""SELECT {campos} {desde}
            WHERE (x.cliente_id = ? OR x.cliente_final_id = ?) AND x.inicio >= ? AND {VIVA} AND {f}
            ORDER BY x.inicio LIMIT 5""", (cliente_id, cliente_id, hoy, *p)),
        "ultima": db.fila(f"""SELECT {campos} {desde}
            WHERE (x.cliente_id = ? OR x.cliente_final_id = ?) AND x.inicio < ? AND {NO_CANCELADA} AND {f}
            ORDER BY x.inicio DESC LIMIT 1""", (cliente_id, cliente_id, hoy, *p)),
    }

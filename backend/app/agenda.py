"""Agenda del panel: citas de los profesionales con los clientes.

Dos partes:

- La API del panel (con sesión): las citas de un rango de fechas con los
  nombres ya resueltos, la dirección que toca y un aviso cuando un profesional
  tiene dos citas a la vez.
- La suscripción para Google Calendar (sin sesión, con un enlace secreto): un
  fichero iCalendar (.ics) que Google vuelve a leer cada pocas horas. Es la
  forma de verla en Google sin conectar la cuenta de Google con permisos, y por
  eso solo va del panel a Google, no al revés.

Las horas se guardan como hora local de Ourense y sin zona ("2026-09-15T10:00"),
que es como las da el campo datetime-local del navegador. En el .ics van con
TZID=Europe/Madrid y su VTIMEZONE, así que Google las coloca bien también en
los cambios de hora de marzo y octubre sin que el servidor tenga que convertir
nada ni depender de la base de zonas horarias del sistema.
"""

import logging
import os
import secrets
import threading
from urllib.parse import quote
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response

from . import db
from .auth import es_admin, exigir, exigir_admin, puede, sesion_actual, sin_clientes, ve_clientes
from .listas import clave_estado_cita, completar_estado_cita
from .nombres import tapar

router = APIRouter(prefix="/api/admin", tags=["agenda"])
publico = APIRouter(prefix="/api", tags=["agenda"])

API_PUBLICA = (os.getenv("API_PUBLICA") or "https://api.loureirosoluciones.es").rstrip("/")
PANEL_URL = "https://loureirosoluciones.es/admin/#agenda"

TIPOS = ("visita", "presupuesto", "obra", "revisión", "otro")
# Una cita se puede caer en cualquier momento, y casi siempre importa saber de
# quién salió: el cliente que no puede, el profesional que se retrasa en otra
# obra o la empresa que reorganiza el día.
CANCELA = ("cliente", "profesional", "empresa")
FORMATO = "%Y-%m-%dT%H:%M"
DURACION = timedelta(hours=1)


# ── Validación (la usa el CRUD genérico al guardar) ─────────────────────────

def _hora(valor, campo: str) -> datetime:
    try:
        return datetime.strptime(str(valor).strip()[:16], FORMATO)
    except (TypeError, ValueError):
        raise HTTPException(422, f"«{campo}» no es una fecha y hora válida.")


def validar_cita(nuevo: dict, existente: dict | None = None) -> None:
    """Comprueba una cita antes de guardarla.

    Al editar se mezcla con lo que ya está guardado, para que cambiar solo la
    hora de fin siga comprobando que va después del inicio.
    """
    c = {**(existente or {}), **nuevo}
    inicio = _hora(c.get("inicio"), "Empieza")
    if c.get("fin") and _hora(c["fin"], "Termina") <= inicio:
        raise HTTPException(422, "La cita tiene que terminar después de empezar.")
    if c.get("tipo") and c["tipo"] not in TIPOS:
        raise HTTPException(422, "Tipo de cita desconocido.")
    # Solo una cita de tipo visita va enlazada con una visita: si cambia de
    # tipo, el enlace se suelta.
    if c.get("tipo") != "visita" and (nuevo.get("visita_id") or (existente or {}).get("visita_id")):
        nuevo["visita_id"] = None
    if "avisos" in nuevo:
        from .recordatorios import normalizar_avisos
        nuevo["avisos"] = normalizar_avisos(nuevo["avisos"])
    # El estado, de la lista editable (Agenda > Estados).
    completar_estado_cita(nuevo, existente)
    c = {**(existente or {}), **nuevo}

    if clave_estado_cita(c.get("estado")) == "cancelada":
        if (c.get("cancelada_por") or "") not in CANCELA:
            raise HTTPException(422, "Di quién cancela la cita: el cliente, el profesional o la empresa.")
    elif existente and (existente.get("cancelada_por") or existente.get("motivo_cancelacion")):
        # Si se reactiva, se borra el rastro de la cancelación anterior para
        # que no quede un motivo que ya no viene a cuento.
        nuevo["cancelada_por"] = None
        nuevo["motivo_cancelacion"] = None


# ── La cita de una obra ─────────────────────────────────────────────────────

def _hora_obra(valor) -> str | None:
    """La fecha de una obra en el formato de las citas. Una obra con solo el
    día (las de antes) empieza a las 8:00."""
    s = str(valor or "").strip().replace(" ", "T")
    if len(s) == 10:
        s += "T08:00"
    s = s[:16]
    try:
        datetime.strptime(s, FORMATO)
    except ValueError:
        return None
    return s


def cita_de_obra(obra_id: int) -> None:
    """Toda obra con fecha de inicio tiene su entrada en la agenda (pedido el
    2026-12-16). Se crea al guardar la obra y, después, sigue a la obra: si
    cambian sus fechas, su título o su cliente, la cita también. La obra
    guarda cuál es (obras.cita_id) para no duplicarla. Si la cita se borra a
    mano, el siguiente guardado de la obra la vuelve a poner.

    La cita es de un día: si la obra dura más, la cita marca el comienzo (una
    hora) y el fin previsto va en sus notas.
    """
    o = db.fila("""SELECT id, titulo, cliente_id, cliente_final_id, fecha_inicio, fecha_fin_prevista,
                          usuario_id, cita_id FROM obras WHERE id = ?""", (obra_id,))
    if not o:
        return
    inicio = _hora_obra(o["fecha_inicio"])
    if not inicio:
        return
    fin, notas = None, None
    fin_prev = _hora_obra(o["fecha_fin_prevista"])
    if fin_prev and fin_prev > inicio:
        if fin_prev[:10] == inicio[:10]:
            fin = fin_prev
        else:
            notas = "Fin previsto de la obra: " + datetime.strptime(fin_prev, FORMATO).strftime("%d/%m/%Y")
    titulo = f"Obra: {o['titulo'] or ''}".strip()
    ya = o["cita_id"] and db.fila("SELECT id FROM citas WHERE id = ?", (o["cita_id"],))
    if ya:
        with db.tx() as con:
            con.execute("""UPDATE citas SET titulo = ?, inicio = ?, fin = ?, cliente_id = ?, cliente_final_id = ?, notas = ?
                           WHERE id = ?""", (titulo, inicio, fin, o["cliente_id"], o["cliente_final_id"], notas, ya["id"]))
        return
    nueva = {}
    completar_estado_cita(nueva, None)
    with db.tx() as con:
        cur = con.execute(
            """INSERT INTO citas (titulo, tipo, inicio, fin, cliente_id, cliente_final_id, obra_id, estado, notas, usuario_id)
               VALUES (?, 'obra', ?, ?, ?, ?, ?, ?, ?, ?)""",
            (titulo, inicio, fin, o["cliente_id"], o["cliente_final_id"], o["id"], nueva["estado"], notas, o["usuario_id"]))
        con.execute("UPDATE obras SET cita_id = ? WHERE id = ?", (cur.lastrowid, o["id"]))


# ── Consulta de citas ───────────────────────────────────────────────────────

def _lugar(*partes) -> str:
    """Une las partes de una dirección sin repetir ("Ourense, Ourense")."""
    vistas, limpio = set(), []
    for p in partes:
        p = (p or "").strip()
        if p and p.lower() not in vistas:
            vistas.add(p.lower())
            limpio.append(p)
    return ", ".join(limpio)


def _direccion(c: dict, con_cliente: bool = True) -> str:
    """La de la cita; si no tiene, la de la obra; si tampoco, la del cliente
    final y luego la del cliente (estas, solo para quien puede ver clientes)."""
    if (c.get("direccion") or "").strip():
        return c["direccion"].strip()
    for pre in (("ob", "cf", "cl") if con_cliente else ("ob",)):
        if (c.get(f"{pre}_dir") or "").strip():
            return _lugar(c[f"{pre}_dir"], c.get(f"{pre}_cp"),
                          c.get(f"{pre}_ciudad"), c.get(f"{pre}_prov"))
    return ""


# ═══ Varios profesionales por cita ═══════════════════════════════════════

def de_profesional(alias: str = "c") -> str:
    """SQL: la cita es de ese profesional (uno de los que van). Lleva un ?."""
    pre = f"{alias}." if alias else ""
    return f"{pre}id IN (SELECT cita_id FROM cita_profesionales WHERE profesional_id = ?)"


def nombres_profesionales(alias: str = "c") -> str:
    """SQL: los nombres de los profesionales de la cita, separados por comas."""
    return (f"""(SELECT GROUP_CONCAT(pr.nombre, ', ')
                 FROM cita_profesionales cp JOIN profesionales pr ON pr.id = cp.profesional_id
                 WHERE cp.cita_id = {alias}.id)""")


def profesionales_de(con, cita_id: int) -> list[int]:
    """Los profesionales de una cita, el principal primero."""
    return [r[0] for r in con.execute(
        """SELECT cp.profesional_id FROM cita_profesionales cp JOIN citas c ON c.id = cp.cita_id
           WHERE cp.cita_id = ? ORDER BY cp.profesional_id = c.profesional_id DESC, cp.profesional_id""",
        (cita_id,)).fetchall()]


def lista_profesionales(valor) -> list[int]:
    """La lista de profesionales que manda el panel: ids que existan, sin
    repetir y en el orden en que vienen (el primero es el principal)."""
    if valor is None:
        return []
    if not isinstance(valor, list):
        raise HTTPException(422, "«profesionales» tiene que ser una lista.")
    ids = []
    for v in valor:
        try:
            n = int(v)
        except (TypeError, ValueError):
            raise HTTPException(422, "Hay un profesional que no es válido.")
        if n not in ids:
            ids.append(n)
    if ids:
        marcas = ", ".join("?" * len(ids))
        hay = {r["id"] for r in db.filas(f"SELECT id FROM profesionales WHERE id IN ({marcas})", tuple(ids))}
        if len(hay) != len(ids):
            raise HTTPException(422, "Alguno de los profesionales ya no existe.")
    return ids


def fijar_profesionales(con, cita_id: int, ids: list[int]):
    """Deja en la cita justo esos profesionales."""
    con.execute("DELETE FROM cita_profesionales WHERE cita_id = ?", (cita_id,))
    for pid in ids:
        con.execute("INSERT OR IGNORE INTO cita_profesionales (cita_id, profesional_id) VALUES (?, ?)",
                    (cita_id, pid))


def cambiar_principal(con, cita_id: int, antes, ahora):
    """Cuando cambia solo el profesional principal (lo que puede tocar un
    miembro): sale el de antes y entra el nuevo; los demás se quedan."""
    if antes == ahora:
        return
    if antes:
        con.execute("DELETE FROM cita_profesionales WHERE cita_id = ? AND profesional_id = ?",
                    (cita_id, antes))
    if ahora:
        con.execute("INSERT OR IGNORE INTO cita_profesionales (cita_id, profesional_id) VALUES (?, ?)",
                    (cita_id, ahora))


def _profesionales_por_cita(ids: list[int]) -> dict[int, list[dict]]:
    if not ids:
        return {}
    marcas = ", ".join("?" * len(ids))
    salida: dict[int, list[dict]] = {}
    for r in db.filas(f"""
            SELECT cp.cita_id, pr.id, pr.nombre, pr.telefono, pr.id = c.profesional_id AS principal
            FROM cita_profesionales cp JOIN profesionales pr ON pr.id = cp.profesional_id
            JOIN citas c ON c.id = cp.cita_id
            WHERE cp.cita_id IN ({marcas})
            ORDER BY principal DESC, pr.nombre""", tuple(ids)):
        salida.setdefault(r["cita_id"], []).append(r)
    return salida


def con_profesionales(filas: list[dict]) -> list[dict]:
    """Pone a cada cita la lista de sus profesionales (ids), para el panel."""
    por = _profesionales_por_cita([f["id"] for f in filas])
    for f in filas:
        f["profesionales"] = [p["id"] for p in por.get(f["id"], [])]
    return filas


_SQL = """
    SELECT c.*,
           p.nombre AS profesional, p.telefono AS profesional_tel,
           TRIM(COALESCE(cl.nombre, '') || ' ' || COALESCE(cl.apellidos, '')) AS cliente, cl.telefono AS cliente_tel,
           TRIM(COALESCE(cl.direccion, '') || ' ' || COALESCE(cl.numero, '')) AS cl_dir,
           cl.cp AS cl_cp, cl.ciudad AS cl_ciudad, cl.provincia AS cl_prov,
           NULLIF(TRIM(COALESCE(cf.nombre, '') || ' ' || COALESCE(cf.apellidos, '')), '') AS cliente_final,
           TRIM(COALESCE(cf.direccion, '') || ' ' || COALESCE(cf.numero, '')) AS cf_dir,
           cf.cp AS cf_cp, cf.ciudad AS cf_ciudad, cf.provincia AS cf_prov,
           o.titulo AS obra, ce.clave AS estado_clave,
           COALESCE(NULLIF(v.titulo, ''), 'Visita') || ' · ' || v.fecha AS visita,
           TRIM(COALESCE(o.direccion, '') || ' ' || COALESCE(o.numero, '')) AS ob_dir,
           o.cp AS ob_cp, o.ciudad AS ob_ciudad, o.provincia AS ob_prov
    FROM citas c
    LEFT JOIN profesionales p ON p.id = c.profesional_id
    LEFT JOIN clientes cl ON cl.id = c.cliente_id
    LEFT JOIN clientes cf ON cf.id = c.cliente_final_id
    LEFT JOIN obras o ON o.id = c.obra_id
    LEFT JOIN visitas v ON v.id = c.visita_id
    LEFT JOIN cita_estados ce ON ce.nombre = c.estado COLLATE NOCASE
    WHERE substr(c.inicio, 1, 10) <= ?
      AND substr(COALESCE(NULLIF(c.fin, ''), c.inicio), 1, 10) >= date(?, '-1 day')
      AND {filtro}
    ORDER BY c.inicio, c.id
"""


def _filtro(u: dict | None) -> tuple[str, tuple]:
    """Las citas de un usuario: las que creó y las suyas como profesional.

    Sin usuario o con el administrador, todas.
    """
    if u is None or es_admin(u):
        return "1=1", ()
    if u.get("profesional_id"):
        return f"(c.usuario_id = ? OR {de_profesional('c')})", (u["id"], u["profesional_id"])
    return "c.usuario_id = ?", (u["id"],)


def _citas(desde: str, hasta: str, u: dict | None = None,
           con_cliente: bool | None = None) -> list[dict]:
    """Citas que ocupan algún momento entre dos días, ambos incluidos.

    No basta con mirar el día de inicio: una obra de varios días que empezó
    antes del rango también tiene que salir en los días que ocupa dentro de él.
    La consulta trae de más (un día de margen, porque una cita sin fin dura una
    hora y puede pasar de medianoche) y aquí se afina con las horas reales.
    """
    tope_ini = datetime.strptime(desde, "%Y-%m-%d")
    tope_fin = datetime.strptime(hasta, "%Y-%m-%d") + timedelta(days=1)
    salida = []
    filtro, params = _filtro(u)
    filas = db.filas(_SQL.format(filtro=filtro), (hasta, desde, *params))
    por = _profesionales_por_cita([c["id"] for c in filas])
    for c in filas:
        pros = por.get(c["id"], [])
        ini = _hora(c["inicio"], "Empieza")
        fin = _hora(c["fin"], "Termina") if c.get("fin") else ini + DURACION
        if not (ini < tope_fin and fin > tope_ini):
            continue
        salida.append({
            "id": c["id"], "titulo": c["titulo"], "tipo": c["tipo"], "estado": c["estado"],
            "estado_clave": c["estado_clave"],
            "inicio": c["inicio"][:16], "fin": (c["fin"] or "")[:16] or None,
            "fin_efectivo": fin.strftime(FORMATO),
            "profesional_id": c["profesional_id"],
            "profesionales": [p["id"] for p in pros],
            # Los nombres de todos los que van; el teléfono, del principal.
            "profesional": ", ".join(p["nombre"] for p in pros) or c["profesional"],
            "profesional_tel": c["profesional_tel"],
            "cliente_id": c["cliente_id"], "cliente": c["cliente"],
            "cliente_tel": c["cliente_tel"],
            "cliente_final_id": c.get("cliente_final_id"), "cliente_final": c["cliente_final"],
            "obra_id": c["obra_id"], "obra": c["obra"],
            "visita_id": c.get("visita_id"), "visita": c["visita"] if c.get("visita_id") else None,
            "direccion": c["direccion"], "direccion_efectiva": _direccion(c, con_cliente if con_cliente is not None
                                                else (u is None or ve_clientes(u))),
            "notas": c["notas"], "solapa": False, "avisos": c.get("avisos"),
            "cancelada_por": c.get("cancelada_por"),
            "motivo_cancelacion": c.get("motivo_cancelacion"),
            "_ini": ini, "_fin": fin,
        })
    # Dos citas a la vez con algún profesional en las dos: se marcan las dos.
    # Las canceladas no cuentan, porque ya no ocupan ese hueco.
    activas = [c for c in salida if c["estado_clave"] != "cancelada" and c["profesionales"]]
    for i, a in enumerate(activas):
        for b in activas[i + 1:]:
            if (set(a["profesionales"]) & set(b["profesionales"])
                    and a["_ini"] < b["_fin"] and b["_ini"] < a["_fin"]):
                a["solapa"] = b["solapa"] = True
    for c in salida:
        del c["_ini"], c["_fin"]
    return salida


def _dia(valor: str, campo: str) -> str:
    try:
        return date.fromisoformat(valor).isoformat()
    except ValueError:
        raise HTTPException(422, f"«{campo}» tiene que ser una fecha AAAA-MM-DD.")


@router.get("/agenda")
def agenda(desde: str = Query(...), hasta: str = Query(...),
           u: dict = Depends(sesion_actual)):
    """Citas entre dos días, ambos incluidos, de las que puede ver el usuario."""
    exigir(u, "agenda")
    return sin_clientes(u, _citas(_dia(desde, "desde"), _dia(hasta, "hasta"), u))


# ── Festivos ────────────────────────────────────────────────────────────────
# Días que no se trabaja, para toda la empresa. En la agenda se marcan varios
# a la vez (Ctrl + clic y botón derecho). Los ve cualquiera con agenda; solo
# el administrador los cambia, porque afectan a todo el equipo.

@router.get("/agenda/festivos")
def festivos(desde: str = Query(...), hasta: str = Query(...),
             u: dict = Depends(sesion_actual)):
    exigir(u, "agenda")
    return db.filas("SELECT fecha, nombre FROM festivos WHERE fecha BETWEEN ? AND ? ORDER BY fecha",
                    (_dia(desde, "desde"), _dia(hasta, "hasta")))


@router.post("/agenda/festivos")
def marcar_festivos(datos: dict = Body(...), u: dict = Depends(sesion_actual)):
    """Marca (festivo: true) o desmarca (false) una lista de días."""
    exigir_admin(u)
    fechas = datos.get("fechas")
    if not isinstance(fechas, list) or not fechas or len(fechas) > 400:
        raise HTTPException(422, "Elige al menos un día.")
    dias = sorted({_dia(str(f), "fecha") for f in fechas})
    nombre = str(datos.get("nombre") or "").strip()[:80] or None
    with db.tx() as con:
        if datos.get("festivo", True):
            con.executemany("""INSERT INTO festivos (fecha, nombre) VALUES (?, ?)
                               ON CONFLICT(fecha) DO UPDATE SET nombre = COALESCE(excluded.nombre, nombre)""",
                            [(d, nombre) for d in dias])
        else:
            con.executemany("DELETE FROM festivos WHERE fecha = ?", [(d,) for d in dias])
    return {"fechas": dias}


# ── Enlace de suscripción ───────────────────────────────────────────────────
# El enlace lleva un token secreto largo. Se guarda en la base de datos y no
# en el .env para que funcione sin tocar el servidor, y se puede cambiar desde
# el panel si se filtra: el anterior deja de funcionar al momento.
#
# Hay dos clases de enlace. El del administrador es el de siempre (tabla
# ajustes) y trae todas las citas: así no se rompe la suscripción que ya
# estaba puesta en Google antes de que existiera el equipo. Cada miembro
# tiene el suyo en la tabla usuarios, y trae solo su agenda.

def _token_miembro(u: dict, renovar: bool = False) -> str:
    if not renovar:
        fila = db.fila("SELECT agenda_token FROM usuarios WHERE id = ?", (u["id"],))
        if fila and fila["agenda_token"]:
            return fila["agenda_token"]
    nuevo = secrets.token_urlsafe(32)
    with db.tx() as con:
        con.execute("UPDATE usuarios SET agenda_token = ? WHERE id = ?", (nuevo, u["id"]))
    return nuevo


def _token(renovar: bool = False) -> str:
    if not renovar:
        fila = db.fila("SELECT valor FROM ajustes WHERE clave = 'agenda_token'")
        if fila and fila["valor"]:
            return fila["valor"]
    nuevo = secrets.token_urlsafe(32)
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES ('agenda_token', ?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", (nuevo,))
    return nuevo


def _url(token: str) -> str:
    return f"{API_PUBLICA}/api/agenda/{token}.ics"


@router.get("/agenda/suscripcion")
def suscripcion(u: dict = Depends(sesion_actual)):
    exigir(u, "agenda")
    return {"url": _url(_token() if es_admin(u) else _token_miembro(u)),
            "completa": es_admin(u)}


@router.post("/agenda/suscripcion/renovar")
def renovar_suscripcion(u: dict = Depends(sesion_actual)):
    exigir(u, "agenda")
    return {"url": _url(_token(renovar=True) if es_admin(u) else _token_miembro(u, renovar=True)),
            "completa": es_admin(u)}


# ── Fichero iCalendar ───────────────────────────────────────────────────────

VTIMEZONE = [
    "BEGIN:VTIMEZONE", "TZID:Europe/Madrid",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST",
    "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET",
    "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
]


def _esc(texto) -> str:
    """Escapado de valores de texto de iCalendar (RFC 5545, 3.3.11)."""
    return (str(texto).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
            .replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\\n"))


def _plegar(linea: str) -> str:
    """Parte las líneas en trozos de 75 octetos como mucho (RFC 5545, 3.1).

    Las de continuación empiezan por un espacio. Se cuenta en octetos UTF-8 y
    se corta entre caracteres, nunca en medio de una tilde.
    """
    if len(linea.encode("utf-8")) <= 75:
        return linea
    trozos, actual = [], ""
    for ch in linea:
        limite = 75 if not trozos else 74
        if len((actual + ch).encode("utf-8")) > limite:
            trozos.append(actual)
            actual = ""
        actual += ch
    trozos.append(actual)
    return "\r\n ".join(trozos)


def _ics(citas: list[dict], nombre: str = "Loureiro · Agenda") -> str:
    sello = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lineas = ["BEGIN:VCALENDAR", "VERSION:2.0",
              "PRODID:-//Loureiro Soluciones//Agenda//ES",
              "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
              "X-WR-CALNAME:" + _esc(nombre), "X-WR-TIMEZONE:Europe/Madrid",
              "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
              *VTIMEZONE]
    for c in citas:
        # Las canceladas no van: al volver a leer el enlace, Google borra de
        # su lado las citas que ya no aparecen.
        if c["estado_clave"] == "cancelada":
            continue
        ini = datetime.strptime(c["inicio"], FORMATO)
        fin = datetime.strptime(c["fin_efectivo"], FORMATO)
        resumen = c["titulo"]
        if c["cliente"]:
            resumen += f" · {c['cliente']}"
        if c["profesional"]:
            resumen += f" ({c['profesional']})"
        if c["estado_clave"] == "hecha":
            resumen = "✓ " + resumen
        desc = [f"Tipo: {c['tipo']}"]
        if c["cliente"]:
            desc.append(f"Cliente: {c['cliente']}"
                        + (f" · {c['cliente_tel']}" if c["cliente_tel"] else ""))
        if c["profesional"]:
            desc.append(f"Profesional: {c['profesional']}"
                        + (f" · {c['profesional_tel']}" if c["profesional_tel"] else ""))
        if c["obra"]:
            desc.append(f"Obra: {c['obra']}")
        if c["notas"]:
            desc += ["", c["notas"]]
        desc += ["", f"Panel: {PANEL_URL}"]
        lineas += [
            "BEGIN:VEVENT",
            f"UID:cita-{c['id']}@loureirosoluciones.es",
            f"DTSTAMP:{sello}",
            f"DTSTART;TZID=Europe/Madrid:{ini:%Y%m%dT%H%M%S}",
            f"DTEND;TZID=Europe/Madrid:{fin:%Y%m%dT%H%M%S}",
            "SUMMARY:" + _esc(resumen),
            "DESCRIPTION:" + _esc("\n".join(desc)),
            "STATUS:CONFIRMED",
        ]
        if c["direccion_efectiva"]:
            # En Google Calendar la ubicación se abre en Maps con un toque.
            lineas.append("LOCATION:" + _esc(c["direccion_efectiva"]))
        lineas.append("END:VEVENT")
    lineas.append("END:VCALENDAR")
    return "\r\n".join(_plegar(l) for l in lineas) + "\r\n"


log = logging.getLogger("loureiro-admin")
DIAS_SEMANA = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
MESES = ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
         "septiembre", "octubre", "noviembre", "diciembre")


def _cuando(c: dict) -> str:
    ini = datetime.strptime(c["inicio"], FORMATO)
    fin = datetime.strptime(c["fin_efectivo"], FORMATO)
    texto = f"{DIAS_SEMANA[ini.weekday()]} {ini.day} de {MESES[ini.month - 1]}, de {ini:%H:%M} a "
    texto += f"{fin:%H:%M}" if fin.date() == ini.date() else f"{fin.day} de {MESES[fin.month - 1]} a las {fin:%H:%M}"
    return texto


def cita_formateada(cita_id: int) -> dict | None:
    """La cita como la pinta la agenda, en sus dos versiones: con la dirección
    del cliente como último recurso (True) y sin ella (False). Se guarda antes
    de borrarla para poder avisar después."""
    dia = db.escalar("SELECT substr(inicio, 1, 10) FROM citas WHERE id = ?", (cita_id,))
    if not dia:
        return None
    out = {}
    for con in (True, False):
        lista = [c for c in _citas(dia, dia, None, con_cliente=con) if c["id"] == cita_id]
        if not lista:
            return None
        out[con] = lista[0]
    return out


def destinatarios_cita(con, obra_id, profesionales) -> list[tuple[int, str]]:
    """A quién avisa una cita: al responsable de su obra y a quien tenga la
    ficha de alguno de los profesionales de la cita (un id o una lista), si
    son administradores. Cada usuario una vez, con su motivo («responsable»,
    «profesional» o «ambos»)."""
    motivos: dict[int, str] = {}
    if obra_id:
        r = con.execute("SELECT usuario_id FROM obras WHERE id = ?", (obra_id,)).fetchone()
        if r and r["usuario_id"]:
            motivos[r["usuario_id"]] = "responsable"
    if profesionales and not isinstance(profesionales, (list, tuple, set)):
        profesionales = [profesionales]
    for pid in profesionales or []:
        for r in con.execute("SELECT id FROM usuarios WHERE profesional_id = ? AND activo = 1",
                             (pid,)).fetchall():
            motivos[r["id"]] = "ambos" if motivos.get(r["id"]) == "responsable" else "profesional"
    # La agenda solo avisa a los administradores: los miembros del equipo no
    # reciben correos, tareas ni notificaciones por citas puestas, cambiadas o
    # borradas (lo suyo lo ven en la agenda y en su calendario).
    admins = admins_activos(con)
    return [(uid, m) for uid, m in motivos.items() if uid in admins]


def admins_activos(con) -> set[int]:
    return {r["id"] for r in con.execute(
        "SELECT id FROM usuarios WHERE rol = 'admin' AND activo = 1").fetchall()}


def limpiar_avisos_agenda_miembros():
    """Las tareas de citas (puesta, borrada) que quedaron en la campanita de
    los miembros de cuando la agenda también les avisaba: se dan por vistas."""
    with db.tx() as con:
        con.execute("""UPDATE tareas SET estado = 'hecha', hecha_el = datetime('now')
                       WHERE tipo IN ('cita', 'cita_borrada') AND estado = 'pendiente'
                         AND usuario_id IN (SELECT id FROM usuarios WHERE rol != 'admin')""")


PIE_CITA = {
    "responsable": "Te llega porque eres el responsable de la obra.",
    "profesional": "Te llega porque eres el profesional de la cita.",
    "ambos": "Te llega porque eres el responsable de la obra y el profesional de la cita.",
}


def _correo_cita(versiones: dict, responsable_id: int, quien_id: int, borrada: bool = False,
                 motivo: str = "responsable"):
    from .auth import usuario_por_id
    from .equipo import CORREOS_EQUIPO, _correo

    if not CORREOS_EQUIPO:
        return
    resp, quien = usuario_por_id(responsable_id), usuario_por_id(quien_id)
    if not resp or not resp["activo"] or not (resp.get("email") or "").strip():
        return
    # Nada del cliente para quien no tiene el permiso de verlo.
    c = tapar(resp, sin_clientes(resp, [dict(versiones[ve_clientes(resp)])])[0])
    yo_misma = quien_id == responsable_id
    quien_txt = "Has" if yo_misma else f"{(quien or {}).get('nombre') or 'Alguien del equipo'} ha"
    accion = "borrado" if borrada else "puesto"
    if motivo == "profesional":
        # «contigo» solo si la ha puesto otro: a uno mismo no se le dice.
        donde = ("" if yo_misma else " contigo") + (f" en la obra «{c['obra']}»" if c.get("obra") else "")
    else:
        donde = f" en tu obra «{c['obra']}»" if c.get("obra") else ""
    parrafos = [
        f"{quien_txt} {accion} una cita{donde}.",
        f"Qué: {c['titulo']}",
        f"Cuándo: {_cuando(c)}",
    ]
    maps = None
    if c.get("direccion_efectiva"):
        parrafos.append(f"Dónde: {c['direccion_efectiva']}")
        # Búsqueda de Google Maps con la dirección: en el móvil abre la app.
        if not borrada:
            maps = ("Cómo llegar (Google Maps)",
                    "https://www.google.com/maps/search/?api=1&query=" + quote(c["direccion_efectiva"]))
    if c.get("profesional"):
        parrafos.append(f"Profesional: {c['profesional']}")
    if c.get("cliente"):
        parrafos.append(f"Cliente: {c['cliente']}" + (f" · {c['cliente_tel']}" if c.get("cliente_tel") else ""))
    if (c.get("notas") or "").strip():
        # En su propio bloque: suelen ser varias líneas (un itinerario, una lista).
        parrafos.append("Notas:\n" + c["notas"].strip())
    if borrada:
        parrafos.append("Ya no está en la agenda. Si la tenías en tu calendario, bórrala de ahí también.")
    else:
        parrafos.append("Va adjunta para añadirla a tu calendario.")
    asunto = f"{'Cita borrada' if borrada else 'Cita nueva'}: {c['titulo']} · {c['obra'] or ''}".rstrip(" ·")
    _correo(resp["email"], asunto,
            f"Hola {(resp.get('nombre') or '').split(' ')[0]},".replace("Hola ,", "Hola,"),
            parrafos, "Ver en la agenda", PANEL_URL,
            PIE_CITA.get(motivo, PIE_CITA["responsable"]),
            adjuntos=None if borrada else [("cita.ics", _ics([c], "Loureiro · Cita").encode("utf-8"))],
            otro_boton=maps)


def _en_segundo_plano(versiones: dict | None, destinatarios: list[tuple[int, str]],
                      quien_id: int, borrada: bool):
    # El SMTP tarda unos segundos: guardar o borrar la cita no lo espera.
    if not versiones or not destinatarios:
        return

    def enviar():
        for uid, motivo in destinatarios:
            try:
                _correo_cita(versiones, uid, quien_id, borrada, motivo)
            except Exception:  # noqa: BLE001
                log.exception("no se pudo mandar el correo de la cita %s a %s",
                              versiones[True].get("id"), uid)
    threading.Thread(target=enviar, daemon=True).start()


def avisar_cita(cita_id: int, destinatarios: list[tuple[int, str]], quien_id: int):
    """Correo por una cita nueva al responsable de la obra y al profesional,
    con la cita en .ics para su calendario y el enlace a Google Maps."""
    _en_segundo_plano(cita_formateada(cita_id), destinatarios, quien_id, borrada=False)


def avisar_cita_borrada(versiones: dict | None, destinatarios: list[tuple[int, str]], quien_id: int):
    """Correo por una cita que se ha borrado, a los mismos que avisó al
    ponerla. `versiones` sale de cita_formateada ANTES de borrarla."""
    _en_segundo_plano(versiones, destinatarios, quien_id, borrada=True)


@publico.get("/agenda/{token}.ics")
def agenda_ics(token: str):
    """La agenda para Google Calendar. Sin sesión: la protege el token."""
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = 'agenda_token'")
    usuario, nombre = None, "Loureiro · Agenda"
    if not (fila and fila["valor"] and secrets.compare_digest(
            token.encode(), fila["valor"].encode())):
        # No es el enlace general: ¿es el de alguien del equipo? Un miembro de
        # baja o sin el módulo de agenda deja de ver sus citas al momento.
        m = db.fila("SELECT * FROM usuarios WHERE agenda_token = ? AND activo = 1", (token,))             if token else None
        if not m:
            raise HTTPException(404, "No encontrado")
        from .auth import usuario_por_id
        usuario = usuario_por_id(m["id"])
        if not puede(usuario, "agenda"):
            raise HTTPException(404, "No encontrado")
        nombre = f"Loureiro · {usuario.get('nombre') or usuario['email']}"
    hoy = date.today()
    citas = _citas((hoy - timedelta(days=90)).isoformat(),
                   (hoy + timedelta(days=400)).isoformat(), usuario)
    # El calendario de un miembro tampoco lleva datos del cliente.
    if usuario is not None:
        citas = tapar(usuario, sin_clientes(usuario, citas))
    return Response(
        content=_ics(citas, nombre),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'inline; filename="loureiro-agenda.ics"',
                 "Cache-Control": "no-cache"})

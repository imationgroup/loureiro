"""El repaso de cada mañana: ¿sigue abierto el cliente cuando vamos a ir?
(Pedido el 2026-12-29.)

Al agendar ya se mira el horario, pero Google solo da los festivos y los
horarios especiales de los siete días siguientes, y un negocio puede cambiarlo
después. Por eso cada mañana se vuelven a mirar las visitas, obras y citas de
esos siete días. Si alguna cae con la empresa cerrada, los administradores
reciben un correo y un aviso en el móvil, todo junto. Este correo sale aunque
los demás del equipo estén apagados (equipo.CORREOS_EQUIPO): se pidió con él.

De cada cosa se avisa una vez (`horario_avisos`). Si se cambia de día o el
motivo es otro, vuelve a avisar.

En una obra de varios días se miran el primero y el último como en el
formulario. De los de en medio solo cuentan los que el cliente abre
normalmente y esa semana no: que cierre los domingos ya se sabe.
"""

import logging
import os
import threading
import time
from datetime import date, datetime, timedelta

from . import db
from .auth import puede, usuario_por_id, ve_clientes
from .horarios import _horario, cierre
from .recordatorios import ahora_local, enviar_push

log = logging.getLogger("loureiro-admin")

PANEL = "https://loureirosoluciones.es/admin/#agenda"
DESDE = 8              # la hora de la mañana a partir de la que se repasa
DIAS = 7
CADA = 15 * 60
INTENTOS = 3           # al día, si Google no contesta
DIA_HECHO = "repaso_horarios_dia"
SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]


def _dia(texto) -> date | None:
    try:
        return date.fromisoformat(str(texto or "")[:10])
    except ValueError:
        return None


def _hora(texto) -> str:
    """La hora de «AAAA-MM-DDTHH:MM». Las 00:00 son las que solo tienen día."""
    h = str(texto or "")[11:16]
    return "" if h == "00:00" else h


def _agendado(hoy: date) -> list[dict]:
    """Lo que hay a la vista: {que, id, titulo, cliente, inicio, fin}."""
    ini, fin = hoy.isoformat(), (hoy + timedelta(days=DIAS)).isoformat()
    obras = db.filas("""
        SELECT 'obra' AS que, id, titulo, COALESCE(cliente_final_id, cliente_id) AS cliente,
               fecha_inicio AS inicio, fecha_fin_prevista AS fin
        FROM obras
        WHERE fecha_inicio < ? AND MAX(COALESCE(fecha_fin_prevista, ''), fecha_inicio) >= ?
          AND COALESCE(fecha_fin_real, '') = ''
          AND LOWER(estado) NOT IN ('terminada', 'cancelada')""", (fin, ini))
    # La cita que crea la obra sola no se repite: ya va con la obra.
    citas = db.filas("""
        SELECT 'cita' AS que, c.id, c.titulo, c.inicio, c.fin, c.visita_id,
               COALESCE(c.cliente_final_id, c.cliente_id, o.cliente_final_id, o.cliente_id) AS cliente
        FROM citas c
        LEFT JOIN obras o ON o.id = c.obra_id
        LEFT JOIN cita_estados ce ON ce.nombre = c.estado COLLATE NOCASE
        WHERE c.inicio >= ? AND c.inicio < ?
          AND COALESCE(ce.clave, '') NOT IN ('cancelada', 'hecha')
          AND NOT EXISTS (SELECT 1 FROM obras x WHERE x.cita_id = c.id)""", (ini, fin))
    con_cita = {(c["visita_id"], c["inicio"][:10]) for c in citas if c["visita_id"]}
    visitas = db.filas("""
        SELECT 'visita' AS que, id, COALESCE(titulo, '') AS titulo, COALESCE(cliente_final_id, cliente_id) AS cliente,
               fecha || CASE WHEN COALESCE(hora, '') != '' THEN 'T' || hora ELSE '' END AS inicio, NULL AS fin
        FROM visitas WHERE fecha >= ? AND fecha < ?""", (ini, fin))
    return obras + citas + [v for v in visitas if (v["id"], v["inicio"][:10]) not in con_cita]


def _problemas(x: dict, h: dict, hoy: date) -> list[tuple[str, str]]:
    """[(cuándo, qué pasa)] de una cosa agendada con el horario de su cliente."""
    ini, fin = _dia(x["inicio"]), _dia(x["fin"])
    if not ini:
        return []
    if not fin or fin < ini:
        fin = ini
    if h.get("cerrado"):
        return [(x["inicio"][:16], h["cerrado"])]
    if not h.get("semanal"):
        return []
    salida = []
    for i in range(DIAS):
        d = hoy + timedelta(days=i)
        if not ini <= d <= fin:
            continue
        iso = d.isoformat()
        if d == ini or d == fin:
            pasa = cierre(h, iso, _hora(x["inicio"]) if d == ini else "", _hora(x["fin"]) if d == fin else "")
        else:
            pasa = "Ese día el cliente no abre." if h["dias"].get(iso) == [] and h["semanal"][d.weekday()] else None
        if pasa:
            hora = _hora(x["inicio"]) if d == ini else ""
            salida.append((iso + ("T" + hora if hora else ""), pasa))
    return salida


def buscar(hoy: date) -> tuple[list[dict], bool]:
    """Lo que cae con el cliente cerrado, y si se pudo mirar todo."""
    horarios, lista, completo = {}, [], True
    for x in _agendado(hoy):
        id_ = x["cliente"]
        if id_ not in horarios:
            c = db.fila("SELECT * FROM clientes WHERE id = ? AND tipo = 'juridica'", (id_,))
            horarios[id_] = c and {**_horario(c), "nombre": db.nombre_cliente(c)}
            # Enlazado y sin horario ni aviso de Google: no ha contestado.
            if c and c["google_place_id"] and horarios[id_].get("fuente") != "google" \
                    and not horarios[id_].get("negocio") and not horarios[id_].get("cerrado"):
                completo = False
        h = horarios[id_]
        for cuando, pasa in (_problemas(x, h, hoy) if h else []):
            lista.append({**x, "hoy": hoy, "cuando": cuando, "pasa": pasa, "nombre": h["nombre"]})
    lista.sort(key=lambda p: p["cuando"])
    return lista, completo


def _linea(p: dict, con_cliente: bool) -> str:
    d, hora = _dia(p["cuando"]), p["cuando"][11:16]
    que = p["que"].capitalize() + (f" «{p['titulo']}»" if p["titulo"] else "")
    # Una obra ya empezada con el cliente cerrado del todo.
    cuando = "En marcha" if d < p["hoy"] else \
        f"{SEMANA[d.weekday()].capitalize()} {d.day}/{d.month}" + (f", {hora}" if hora else "")
    return (cuando +
            f" · {que}" + (f" · {p['nombre']}" if con_cliente else "") + f"\n{p['pasa']}")


def _avisar(nuevos: list[dict]) -> bool:
    """A los administradores, por correo y al móvil. ¿Le ha llegado a alguien?"""
    from .agenda import admins_activos
    from .equipo import _correo

    with db.tx() as con:
        admins = list(admins_activos(con))
    n, llega = len(nuevos), False
    asunto = "Un cliente cierra cuando tienes que ir" if n == 1 else f"{n} trabajos con el cliente cerrado"
    for uid in admins:
        u = usuario_por_id(uid)
        if not u or not u["activo"] or not puede(u, "agenda"):
            continue
        lineas = [_linea(p, ve_clientes(u)) for p in nuevos]
        try:
            if enviar_push(uid, {"titulo": f"⚠️ {asunto}", "cuerpo": "\n".join(lineas[:3]) + ("\n…" if n > 3 else ""),
                                 "url": "/admin/#agenda", "tag": "repaso-horarios"}, ttl=12 * 3600):
                llega = True
            if (u.get("email") or "").strip():
                nombre = (u.get("nombre") or "").split(" ")[0]
                if _correo(u["email"], f"{asunto} · Loureiro", f"Hola {nombre},".replace("Hola ,", "Hola,"),
                           ["He repasado el horario de tus clientes para los próximos siete días y esto cae "
                            "cuando están cerrados:"] + lineas,
                           "Ver la agenda", PANEL,
                           "Te llega una sola vez por cada trabajo. Si ya lo sabías, no tienes que hacer nada."):
                    llega = True
        except Exception:  # noqa: BLE001
            log.exception("no se pudo mandar el repaso de horarios al usuario %s", uid)
    return llega


def repasar(hoy: date) -> tuple[int, bool]:
    """Un repaso. Devuelve de cuántas cosas ha avisado y si pudo mirar todo."""
    lista, completo = buscar(hoy)
    ya = {(r["que"], r["ref"], r["cuando"], r["pasa"]) for r in db.filas("SELECT * FROM horario_avisos")}
    nuevos = [p for p in lista if (p["que"], p["id"], p["cuando"], p["pasa"]) not in ya]
    if nuevos:
        if not _avisar(nuevos):
            return 0, False
        with db.tx() as con:
            con.executemany("INSERT OR IGNORE INTO horario_avisos (que, ref, cuando, pasa) VALUES (?, ?, ?, ?)",
                            [(p["que"], p["id"], p["cuando"], p["pasa"]) for p in nuevos])
    with db.tx() as con:
        con.execute("DELETE FROM horario_avisos WHERE creado < datetime('now', '-400 days')")
    return len(nuevos), completo


_intentos: dict[str, int] = {}


def toca(ahora: datetime) -> bool:
    """Una vez al día, desde las ocho. Devuelve si ha repasado."""
    dia = ahora.date().isoformat()
    hecho = (db.fila("SELECT valor FROM ajustes WHERE clave = ?", (DIA_HECHO,)) or {}).get("valor")
    if ahora.hour < DESDE or hecho == dia:
        return False
    _intentos[dia] = _intentos.get(dia, 0) + 1
    n, completo = repasar(ahora.date())
    if completo or _intentos[dia] >= INTENTOS:
        _intentos.clear()
        with db.tx() as con:
            con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                        "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", (DIA_HECHO, dia))
        log.info("repaso de horarios: %s avisos%s", n, "" if completo else " (incompleto)")
    return True


_hilo: threading.Thread | None = None


def arrancar():
    global _hilo
    if _hilo or os.getenv("RECORDATORIOS", "1") == "0":
        return

    def bucle():
        time.sleep(40)
        while True:
            try:
                toca(ahora_local())
            except Exception:  # noqa: BLE001
                log.exception("fallo en el repaso de horarios")
            time.sleep(CADA)

    _hilo = threading.Thread(target=bucle, name="repaso-horarios", daemon=True)
    _hilo.start()

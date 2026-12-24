"""Correo a cada profesional cuando cambia lo que tiene pendiente de cobrar.

Lo pendiente es lo mismo que enseña su panel: la suma, con IVA, de los gastos a
su nombre que aún no están pagados (sus partes de horas, que generan la mano de
obra, y los gastos que adelantó él). Cambia por muchos caminos (un parte nuevo,
un gasto validado, el administrador que marca algo como pagado, un borrado…),
así que no se engancha a cada uno: un hilo lo repasa cada pocos minutos y lo
compara con lo último que se le contó.

Para no mandar un correo por cada parte de un día de mucho movimiento, el
correo sale cuando la cifra lleva un rato quieta (ESPERA). Si vuelve a quedar
como estaba lo último avisado, no sale nada.

La primera vez que se ve a un profesional solo se apunta su cifra: desplegar
esto no manda un correo a todo el equipo.

El correo lleva el resumen del panel: horas y lo ganado de los últimos meses,
lo cobrado y el detalle de lo pendiente.
"""

import logging
import os
import threading
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from . import db
from .auth import usuario_por_id
from .iva import imp
from .nombres import tapar
from .sociedades import todas
from .tiempos import MANO_DE_OBRA

log = logging.getLogger("loureiro-admin")

PANEL = "https://loureirosoluciones.es/admin/"
CADA = 5 * 60                 # segundos entre repasos
ESPERA = timedelta(minutes=30)  # lo que tiene que estar quieta la cifra
MESES_RESUMEN = 6
MAX_LINEAS = 40
MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
         "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
CON_IVA = "ROUND(importe * (1 + iva / 100.0) + 1e-9, 2)"
FMT = "%Y-%m-%d %H:%M:%S"
ZONA = ZoneInfo("Europe/Madrid")


def _ahora() -> datetime:
    return datetime.now(ZONA).replace(tzinfo=None, microsecond=0)


def _eur(x) -> str:
    x = round(float(x or 0), 2)
    entero, dec = f"{abs(x):.2f}".split(".")
    entero = f"{int(entero):,}".replace(",", ".")
    return f"{'-' if x < 0 else ''}{entero},{dec} €"


def _horas(segundos) -> str:
    m = int(round((segundos or 0) / 60))
    return f"{m // 60} h {m % 60:02d} min"


def _fecha(texto: str) -> str:
    a, m, d = (texto or "")[:10].split("-")
    return f"{d}/{m}/{a}"


def _mes(clave: str) -> str:
    a, m = clave.split("-")
    return f"{MESES[int(m) - 1].capitalize()} {a}"


def pendiente(profesional_id: int) -> float:
    return round(db.escalar(f"SELECT SUM({CON_IVA}) FROM costes WHERE profesional_id = ? AND pagado = 0",
                            (profesional_id,)) or 0, 2)


def _meses(hoy: datetime) -> list[str]:
    a, m = hoy.year, hoy.month
    out = []
    for _ in range(MESES_RESUMEN):
        out.append(f"{a:04d}-{m:02d}")
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    return out[::-1]


def resumen(profesional_id: int, hoy: datetime | None = None) -> dict:
    """Lo que va en el correo, sacado como el panel del miembro."""
    hoy = hoy or _ahora()
    meses = _meses(hoy)
    i = imp()
    horas = {r["mes"]: r["s"] for r in db.filas("""
        SELECT strftime('%Y-%m', fecha) AS mes, SUM(segundos) AS s FROM tiempos
        WHERE profesional_id = ? AND strftime('%Y-%m', fecha) BETWEEN ? AND ? GROUP BY mes""",
        (profesional_id, meses[0], meses[-1]))}
    ganado = {r["mes"]: r["g"] for r in db.filas(f"""
        SELECT strftime('%Y-%m', fecha) AS mes, SUM({i}) AS g FROM costes
        WHERE profesional_id = ? AND {MANO_DE_OBRA} AND strftime('%Y-%m', fecha) BETWEEN ? AND ?
        GROUP BY mes""", (profesional_id, meses[0], meses[-1]))}
    lineas = db.filas(f"""
        SELECT g.fecha, g.concepto, g.estado, ROUND(g.importe * (1 + g.iva / 100.0) + 1e-9, 2) AS total,
               o.titulo AS obra
        FROM costes g LEFT JOIN obras o ON o.id = g.obra_id
        WHERE g.profesional_id = ? AND g.pagado = 0 ORDER BY g.fecha, g.id""", (profesional_id,))
    return {
        "meses": [{"mes": m, "segundos": horas.get(m) or 0, "ganado": ganado.get(m) or 0} for m in meses],
        "pendiente": pendiente(profesional_id),
        "cobrado": round(db.escalar(f"SELECT SUM({CON_IVA}) FROM costes WHERE profesional_id = ? AND pagado = 1",
                                    (profesional_id,)) or 0, 2),
        "cobrado_anio": round(db.escalar(f"""SELECT SUM({CON_IVA}) FROM costes
                                             WHERE profesional_id = ? AND pagado = 1 AND strftime('%Y', fecha) = ?""",
                                         (profesional_id, str(hoy.year))) or 0, 2),
        "lineas": lineas,
    }


def _correo_cobro(usuario: dict, antes: float, r: dict) -> bool:
    from .equipo import _correo

    ahora = r["pendiente"]
    dif = round(ahora - antes, 2)
    if ahora == 0:
        cambio = f"Ya no tienes nada pendiente de cobrar (antes, {_eur(antes)})."
    elif dif > 0:
        cambio = f"Tu pendiente de cobrar ha subido {_eur(dif)}: ahora son {_eur(ahora)} (antes, {_eur(antes)})."
    else:
        cambio = f"Tu pendiente de cobrar ha bajado {_eur(-dif)}: ahora son {_eur(ahora)} (antes, {_eur(antes)})."
    iva = "sin IVA" if all(s["opera_con_iva"] for s in todas()) else "con IVA donde no se recupera"
    mes = r["meses"][-1]
    parrafos = [
        cambio,
        f"Este mes ({_mes(mes['mes'])}):\n"
        f"· Horas trabajadas: {_horas(mes['segundos'])}\n"
        f"· Ganado: {_eur(mes['ganado'])} ({iva})",
        f"Cobros (con IVA):\n"
        f"· Pendiente de cobrar: {_eur(ahora)}\n"
        f"· Cobrado este año: {_eur(r['cobrado_anio'])}\n"
        f"· Cobrado en total: {_eur(r['cobrado'])}",
        "Horas y lo ganado por mes:\n" + "\n".join(
            f"· {_mes(m['mes'])}: {_horas(m['segundos'])} · {_eur(m['ganado'])}" for m in r["meses"]),
    ]
    if r["lineas"]:
        filas = [f"· {_fecha(l['fecha'])} · {l['concepto']}" + (f" ({l['obra']})" if l.get("obra") else "")
                 + (f" · {l['estado']}" if l.get("estado") else "") + f" · {_eur(l['total'])}"
                 for l in r["lineas"][:MAX_LINEAS]]
        if len(r["lineas"]) > MAX_LINEAS:
            filas.append(f"· … y {len(r['lineas']) - MAX_LINEAS} más (los tienes todos en el panel)")
        parrafos.append("Lo que tienes pendiente de cobrar:\n" + "\n".join(filas))
    nombre = (usuario.get("nombre") or "").split(" ")[0]
    return _correo(usuario["email"], f"Tu pendiente de cobrar: {_eur(ahora)} · Loureiro",
                   f"Hola {nombre},".replace("Hola ,", "Hola,"), parrafos, "Ver mi panel", PANEL,
                   "Te llega porque ha cambiado lo que tienes pendiente de cobrar.")


def _destinatarios() -> list[dict]:
    """Los profesionales con un usuario activo con correo (uno por ficha)."""
    return db.filas("""
        SELECT u.id, u.nombre, u.email, u.profesional_id FROM usuarios u
        WHERE u.activo = 1 AND u.profesional_id IS NOT NULL AND TRIM(COALESCE(u.email, '')) != ''
          AND u.id = (SELECT MIN(id) FROM usuarios x WHERE x.profesional_id = u.profesional_id
                      AND x.activo = 1 AND TRIM(COALESCE(x.email, '')) != '')""")


def revisar(ahora: datetime | None = None, enviar=None) -> int:
    """Un repaso: manda los correos que tocan. Devuelve cuántos."""
    from .equipo import CORREOS_EQUIPO

    if not CORREOS_EQUIPO:
        return 0
    ahora = ahora or _ahora()
    enviar = enviar or _correo_cobro
    enviados = 0
    for u in _destinatarios():
        pid = u["profesional_id"]
        cifra = pendiente(pid)
        fila = db.fila("SELECT * FROM cobro_avisos WHERE profesional_id = ?", (pid,))
        if not fila:
            with db.tx() as con:
                con.execute("INSERT OR IGNORE INTO cobro_avisos VALUES (?, ?, ?, ?)",
                            (pid, cifra, cifra, ahora.strftime(FMT)))
            continue
        if abs(cifra - fila["notificado"]) < 0.005:
            if abs(cifra - fila["visto"]) >= 0.005:
                with db.tx() as con:
                    con.execute("UPDATE cobro_avisos SET visto = ?, visto_desde = ? WHERE profesional_id = ?",
                                (cifra, ahora.strftime(FMT), pid))
            continue
        if abs(cifra - fila["visto"]) >= 0.005:
            with db.tx() as con:
                con.execute("UPDATE cobro_avisos SET visto = ?, visto_desde = ? WHERE profesional_id = ?",
                            (cifra, ahora.strftime(FMT), pid))
            continue
        if ahora - datetime.strptime(fila["visto_desde"], FMT) < ESPERA:
            continue
        try:
            ok = enviar(u, fila["notificado"], tapar(usuario_por_id(u["id"]), resumen(pid, ahora)))
        except Exception:  # noqa: BLE001
            log.exception("no se pudo mandar el correo de cobros al profesional %s", pid)
            continue
        if ok:
            enviados += 1
            with db.tx() as con:
                con.execute("UPDATE cobro_avisos SET notificado = ? WHERE profesional_id = ?", (cifra, pid))
    return enviados


_hilo: threading.Thread | None = None


def arrancar():
    global _hilo
    if _hilo or os.getenv("AVISOS_COBRO", "1") == "0":
        return

    def bucle():
        time.sleep(20)
        while True:
            try:
                revisar()
            except Exception:  # noqa: BLE001
                log.exception("fallo repasando los pendientes de cobro")
            time.sleep(CADA)

    _hilo = threading.Thread(target=bucle, name="cobros", daemon=True)
    _hilo.start()

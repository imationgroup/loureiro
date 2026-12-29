"""Recordatorios de las citas: un correo y una notificación en el móvil unos
minutos, horas o días antes de que empiece la cita.

Cada cita guarda en `avisos` los minutos de antelación, separados por comas
("1440,30" = un día antes y media hora antes). No hay una tabla de avisos
pendientes que mantener al día: cada minuto un hilo mira qué avisos tocan
según la hora de inicio que tenga la cita EN ESE MOMENTO. Así, mover la cita
o cambiar sus avisos no deja nada viejo por ahí.

Lo enviado se apunta en `cita_avisos_enviados` con la hora de inicio de la
cita. Si la cita se mueve a otra hora, su aviso vuelve a sonar para la hora
nueva; si no se toca, no suena dos veces aunque se reinicie el servidor.

Si un aviso ya ha pasado cuando se pone (una cita para dentro de una hora con
aviso de un día antes), sale en el siguiente minuto: más vale tarde que nunca.
Si en la misma vuelta tocan varios a la vez, sale uno solo.

Las notificaciones al móvil son Web Push: el panel se instala como app (en
iPhone, «Añadir a pantalla de inicio») y cada dispositivo deja aquí su
suscripción. Las claves VAPID se generan solas la primera vez y se guardan en
la base de datos, como el token de la agenda: nada que configurar en el
servidor.
"""

import base64
import json
import logging
import os
import threading
import time
from datetime import datetime, timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .auth import exigir, puede, sesion_actual, sin_clientes, usuario_por_id, ve_clientes
from .nombres import tapar

log = logging.getLogger("loureiro-admin")
router = APIRouter(prefix="/api/admin/push", tags=["recordatorios"])

ZONA = ZoneInfo("Europe/Madrid")
FORMATO = "%Y-%m-%dT%H:%M"
PANEL_AGENDA = "https://loureirosoluciones.es/admin/#agenda"
# Hasta dos meses antes y como mucho cinco avisos por cita.
MAX_MINUTOS = 60 * 24 * 60
MAX_AVISOS = 5
CADA = 60  # segundos entre vueltas


# ── Avisos de una cita ──────────────────────────────────────────────────────

def normalizar_avisos(valor) -> str | None:
    """Lo que llega del formulario («1440, 30», [30, 1440]…) como se guarda:
    minutos enteros, sin repetir, del más lejano al más cercano. Vacío: None."""
    if valor is None:
        return None
    trozos = valor if isinstance(valor, (list, tuple)) else str(valor).split(",")
    minutos = set()
    for t in trozos:
        t = str(t).strip()
        if not t:
            continue
        try:
            m = int(float(t))
        except ValueError:
            raise HTTPException(422, "Los avisos tienen que ser minutos de antelación.")
        if m < 1 or m > MAX_MINUTOS:
            raise HTTPException(422, "Un aviso tiene que ser entre 1 minuto y 60 días antes.")
        minutos.add(m)
    if len(minutos) > MAX_AVISOS:
        raise HTTPException(422, f"Como mucho {MAX_AVISOS} avisos por cita.")
    return ",".join(str(m) for m in sorted(minutos, reverse=True)) or None


def _lista(avisos) -> list[int]:
    try:
        return [int(x) for x in str(avisos or "").split(",") if x.strip()]
    except ValueError:
        return []


def antelacion(minutos: int) -> str:
    """«30 minutos», «2 horas», «1 día», «1 h 30 min»."""
    if minutos % 1440 == 0:
        d = minutos // 1440
        return f"{d} día" + ("s" if d != 1 else "")
    if minutos % 60 == 0:
        h = minutos // 60
        return f"{h} hora" + ("s" if h != 1 else "")
    if minutos > 60:
        return f"{minutos // 60} h {minutos % 60} min"
    return f"{minutos} minuto" + ("s" if minutos != 1 else "")


def _cuanto_falta(inicio: datetime, ahora: datetime) -> str:
    """Lo que se lee en la notificación: «en 30 minutos», «mañana a las 10:00»."""
    falta = int((inicio - ahora).total_seconds() // 60)
    if falta < 1:
        return "ahora"
    if falta < 60:
        return f"en {falta} minuto" + ("s" if falta != 1 else "")
    dias = (inicio.date() - ahora.date()).days
    if dias == 0:
        if falta < 180:
            h, m = divmod(falta, 60)
            if not m:
                return f"en {h} hora" + ("s" if h != 1 else "")
            return f"en {h} h {m} min"
        return f"hoy a las {inicio:%H:%M}"
    if dias == 1:
        return f"mañana a las {inicio:%H:%M}"
    return f"en {dias} días ({inicio.day}/{inicio.month} a las {inicio:%H:%M})"


# ── Claves VAPID ────────────────────────────────────────────────────────────

_claves_lock = threading.Lock()


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def claves_vapid() -> tuple[str, str]:
    """(privada, pública) en base64url. La privada en crudo (32 octetos), que
    es lo que entiende pywebpush; la pública como punto sin comprimir, que es
    lo que pide el navegador en applicationServerKey."""
    with _claves_lock:
        filas = {r["clave"]: r["valor"] for r in db.filas(
            "SELECT clave, valor FROM ajustes WHERE clave IN ('vapid_privada', 'vapid_publica')")}
        if filas.get("vapid_privada") and filas.get("vapid_publica"):
            return filas["vapid_privada"], filas["vapid_publica"]
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec

        k = ec.generate_private_key(ec.SECP256R1())
        privada = _b64(k.private_numbers().private_value.to_bytes(32, "big"))
        publica = _b64(k.public_key().public_bytes(serialization.Encoding.X962,
                                                   serialization.PublicFormat.UncompressedPoint))
        with db.tx() as con:
            for clave, valor in (("vapid_privada", privada), ("vapid_publica", publica)):
                con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                            "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", (clave, valor))
        log.info("claves VAPID nuevas generadas")
        return privada, publica


# ── Suscripciones de los dispositivos ───────────────────────────────────────

class Claves(BaseModel):
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=10, max_length=100)


class Suscripcion(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: Claves
    agente: str | None = Field(default=None, max_length=300)


class Baja(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)


@router.get("/clave")
def clave_publica(u: dict = Depends(sesion_actual)):
    exigir(u, "agenda")
    n = db.escalar("SELECT COUNT(*) FROM push_suscripciones WHERE usuario_id = ?", (u["id"],))
    return {"clave": claves_vapid()[1], "dispositivos": n}


@router.post("/suscripcion", status_code=201)
def suscribir(s: Suscripcion, u: dict = Depends(sesion_actual)):
    """Un dispositivo que quiere avisos. Si el mismo navegador ya estaba (de
    otra persona que entró antes en ese móvil), pasa a ser de quien está ahora."""
    exigir(u, "agenda")
    if not s.endpoint.startswith("https://"):
        raise HTTPException(422, "Suscripción no válida.")
    with db.tx() as con:
        con.execute("""INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth, agente)
                       VALUES (?, ?, ?, ?, ?)
                       ON CONFLICT(endpoint) DO UPDATE SET usuario_id = excluded.usuario_id,
                         p256dh = excluded.p256dh, auth = excluded.auth, agente = excluded.agente""",
                    (u["id"], s.endpoint, s.keys.p256dh, s.keys.auth, s.agente))
    return {"ok": True}


@router.post("/baja")
def baja(b: Baja, u: dict = Depends(sesion_actual)):
    with db.tx() as con:
        con.execute("DELETE FROM push_suscripciones WHERE endpoint = ? AND usuario_id = ?",
                    (b.endpoint, u["id"]))
    return {"ok": True}


@router.post("/prueba")
def prueba(u: dict = Depends(sesion_actual)):
    """Una notificación de prueba a todos los dispositivos de quien la pide."""
    exigir(u, "agenda")
    enviadas = enviar_push(u["id"], {
        "titulo": "Avisos activados",
        "cuerpo": "Así te llegarán los recordatorios de las citas.",
        "url": "/admin/#agenda", "tag": "prueba"}, ttl=300)
    if not enviadas:
        raise HTTPException(409, "No se pudo enviar a ningún dispositivo. Vuelve a activar los avisos.")
    return {"enviadas": enviadas}


def enviar_push(usuario_id: int, datos: dict, ttl: int = 3600) -> int:
    """Manda la notificación a todos los dispositivos de un usuario. Los que
    el servicio de push da por muertos (404/410) se borran. Devuelve a cuántos
    ha llegado."""
    from pywebpush import WebPushException, webpush
    from .main import SMTP_FROM

    privada, _ = claves_vapid()
    subs = db.filas("SELECT * FROM push_suscripciones WHERE usuario_id = ?", (usuario_id,))
    ok = 0
    for s in subs:
        try:
            webpush(
                subscription_info={"endpoint": s["endpoint"],
                                   "keys": {"p256dh": s["p256dh"], "auth": s["auth"]}},
                data=json.dumps(datos, ensure_ascii=False),
                vapid_private_key=privada,
                # pywebpush toca el diccionario (aud, exp): uno nuevo cada vez.
                vapid_claims={"sub": "mailto:" + (SMTP_FROM or "contacto@loureirosoluciones.es")},
                ttl=max(60, int(ttl)), headers={"Urgency": "high"}, timeout=15)
            ok += 1
        except WebPushException as e:
            estado = getattr(e.response, "status_code", None)
            if estado in (404, 410):
                with db.tx() as con:
                    con.execute("DELETE FROM push_suscripciones WHERE id = ?", (s["id"],))
                log.info("suscripción push caducada borrada (usuario %s)", usuario_id)
            else:
                log.warning("push fallido al usuario %s: %s", usuario_id, e)
        except Exception:  # noqa: BLE001
            log.exception("push fallido al usuario %s", usuario_id)
    return ok


# ── El repaso de cada minuto ────────────────────────────────────────────────

def ahora_local() -> datetime:
    return datetime.now(ZONA).replace(tzinfo=None, second=0, microsecond=0)


def _destinatarios(con, cita: dict) -> list[int]:
    """Quien puso la cita (o los administradores, si es de las de antes del
    equipo), el responsable de su obra y el profesional que va. Solo los que
    son administradores: a los miembros del equipo la agenda no les avisa."""
    from .agenda import admins_activos, destinatarios_cita, profesionales_de

    ids = []
    if cita.get("usuario_id"):
        ids.append(cita["usuario_id"])
    else:
        ids += [r["id"] for r in con.execute(
            "SELECT id FROM usuarios WHERE rol = 'admin' AND activo = 1").fetchall()]
    ids += [uid for uid, _ in destinatarios_cita(con, cita.get("obra_id"), profesionales_de(con, cita["id"]))]
    admins = admins_activos(con)
    vistos, salida = set(), []
    for i in ids:
        if i in admins and i not in vistos:
            vistos.add(i)
            salida.append(i)
    return salida


def revisar(ahora: datetime | None = None) -> int:
    """Manda los avisos que tocan. Devuelve cuántas citas han avisado."""
    ahora = ahora or ahora_local()
    tope = ahora + timedelta(minutes=MAX_MINUTOS + 1)
    citas = db.filas("""
        SELECT c.* FROM citas c
        LEFT JOIN cita_estados ce ON ce.nombre = c.estado COLLATE NOCASE
        WHERE c.avisos IS NOT NULL AND c.avisos != ''
          AND substr(c.inicio, 1, 16) > ? AND substr(c.inicio, 1, 16) <= ?
          AND COALESCE(ce.clave, '') NOT IN ('cancelada', 'hecha')""",
        (ahora.strftime(FORMATO), tope.strftime(FORMATO)))
    avisadas = 0
    for c in citas:
        try:
            inicio = datetime.strptime(c["inicio"][:16], FORMATO)
        except ValueError:
            continue
        tocan = [m for m in _lista(c["avisos"]) if inicio - timedelta(minutes=m) <= ahora]
        if not tocan:
            continue
        nuevos = []
        with db.tx() as con:
            for m in tocan:
                cur = con.execute("INSERT OR IGNORE INTO cita_avisos_enviados (cita_id, minutos, inicio) "
                                  "VALUES (?, ?, ?)", (c["id"], m, c["inicio"][:16]))
                if cur.rowcount:
                    nuevos.append(m)
            destinatarios = _destinatarios(con, c) if nuevos else []
        if not nuevos:
            continue
        avisadas += 1
        threading.Thread(target=_avisar, args=(c["id"], destinatarios, ahora), daemon=True).start()
    return avisadas


def _avisar(cita_id: int, destinatarios: list[int], ahora: datetime):
    from .agenda import _cuando, cita_formateada
    from .equipo import CORREOS_EQUIPO, _correo

    versiones = cita_formateada(cita_id)
    if not versiones:
        return
    try:
        from .horarios import aviso_de_cita
        cerrado = aviso_de_cita(db.fila("SELECT * FROM citas WHERE id = ?", (cita_id,)))
    except Exception:  # noqa: BLE001  (el recordatorio sale igual)
        log.exception("no se pudo mirar el horario de la cita %s", cita_id)
        cerrado = None
    for uid in destinatarios:
        try:
            u = usuario_por_id(uid)
            if not u or not u["activo"] or not puede(u, "agenda"):
                continue
            c = tapar(u, sin_clientes(u, [dict(versiones[ve_clientes(u)])])[0])
            inicio = datetime.strptime(c["inicio"], FORMATO)
            falta = _cuanto_falta(inicio, ahora)
            donde = c.get("direccion_efectiva") or ""
            ojo = "Ojo: " + cerrado if cerrado and ve_clientes(u) else ""
            cuerpo = " · ".join(x for x in (falta[0].upper() + falta[1:], ojo,
                                            c.get("cliente") or "", donde) if x)
            enviar_push(uid, {"titulo": f"⏰ {c['titulo']}", "cuerpo": cuerpo,
                              "url": "/admin/#agenda", "tag": f"cita-{cita_id}"},
                        ttl=max(60, (inicio - ahora).total_seconds()))
            if CORREOS_EQUIPO and (u.get("email") or "").strip():
                parrafos = [f"Te recordamos que tienes una cita {falta}.",
                            f"Qué: {c['titulo']}", f"Cuándo: {_cuando(c)}"]
                if ojo:
                    parrafos.append(ojo)
                maps = None
                if donde:
                    parrafos.append(f"Dónde: {donde}")
                    maps = ("Cómo llegar (Google Maps)",
                            "https://www.google.com/maps/search/?api=1&query=" + quote(donde))
                if c.get("profesional"):
                    parrafos.append(f"Profesional: {c['profesional']}")
                if c.get("cliente"):
                    parrafos.append(f"Cliente: {c['cliente']}" +
                                    (f" · {c['cliente_tel']}" if c.get("cliente_tel") else ""))
                if (c.get("notas") or "").strip():
                    parrafos.append("Notas:\n" + c["notas"].strip())
                _correo(u["email"], f"Recordatorio: {c['titulo']} · {falta}",
                        f"Hola {(u.get('nombre') or '').split(' ')[0]},".replace("Hola ,", "Hola,"),
                        parrafos, "Ver en la agenda", PANEL_AGENDA,
                        "Te llega por el aviso puesto en esta cita. Para cambiarlo, edita la cita en la agenda.",
                        otro_boton=maps)
        except Exception:  # noqa: BLE001
            log.exception("no se pudo avisar de la cita %s al usuario %s", cita_id, uid)


_hilo: threading.Thread | None = None


def arrancar():
    """El hilo que repasa los avisos cada minuto. Uno por proceso (el
    contenedor corre con un solo worker; aun así, `cita_avisos_enviados`
    impide que un aviso salga dos veces)."""
    global _hilo
    if _hilo or os.getenv("RECORDATORIOS", "1") == "0":
        return

    def bucle():
        time.sleep(5)
        while True:
            try:
                revisar()
            except Exception:  # noqa: BLE001
                log.exception("fallo repasando los recordatorios")
            # Al principio de cada minuto (más un par de segundos).
            time.sleep(CADA - (time.time() % CADA) + 2)

    _hilo = threading.Thread(target=bucle, name="recordatorios", daemon=True)
    _hilo.start()

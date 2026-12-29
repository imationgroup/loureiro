"""Visitas e impacto de los posts del blog.

Lo cuenta la propia web, aparte de Google Analytics: Analytics solo ve a quien
acepta las cookies y el panel no puede leerlo. Aquí no hay cookies, ni
identificadores, ni se guarda la IP: solo un total por día, post, tipo y
procedencia. Con lo guardado no se puede saber quién leyó qué.

La IP se usa un momento, en memoria, para que recargar o un programa no inflen
las cifras. Si cambia lo que se cuenta, hay que revisar el apartado 8 de
/privacidad.html.
"""

import json
import re
import time
from collections import deque
from datetime import datetime
from threading import Lock
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool

from . import db
from .auth import exigir, sesion_actual

publico = APIRouter(prefix="/api/blog", tags=["blog"])
router = APIRouter(prefix="/api/admin", tags=["blog"])

ZONA = ZoneInfo("Europe/Madrid")
# visita: se abre el post · leido: llega al final · el resto, clics de contacto.
EVENTOS = ("visita", "leido", "telefono", "whatsapp", "presupuesto")
ORIGENES = ("google", "buscadores", "ia", "redes", "directo", "web", "otras")
RUTA = re.compile(r"/blog/(?:[a-z0-9-]{1,80}/){1,2}[a-z0-9-]{1,120}\.html")
ROBOTS = re.compile(r"bot|crawl|spider|slurp|headless|lighthouse|preview|python|curl|wget", re.I)

MAX_RUTAS = 1000       # un tope: la ruta la manda el navegador
HORA = 3600
MAX_POR_IP = 120       # apuntes por hora desde la misma conexión
MAX_IGUALES = 3        # el mismo apunte del mismo post, por hora y conexión
_LOCK = Lock()
_VISTOS: dict[tuple, deque] = {}


def _cabe(clave: tuple, tope: int, ahora: float) -> bool:
    cola = _VISTOS.setdefault(clave, deque())
    while cola and cola[0] < ahora - HORA:
        cola.popleft()
    if len(cola) >= tope:
        return False
    cola.append(ahora)
    return True


def _permitir(ip: str, ruta: str, evento: str) -> bool:
    ahora = time.time()
    with _LOCK:
        if len(_VISTOS) > 20000:   # se vacía lo caducado, para no crecer sin fin
            for k in [k for k, c in _VISTOS.items() if not c or c[-1] < ahora - HORA]:
                del _VISTOS[k]
        return _cabe((ip,), MAX_POR_IP, ahora) and _cabe((ip, ruta, evento), MAX_IGUALES, ahora)


def _apuntar(ruta: str, evento: str, origen: str):
    dia = datetime.now(ZONA).strftime("%Y-%m-%d")
    with db.tx() as con:
        if not con.execute("SELECT 1 FROM blog_visitas WHERE ruta = ? LIMIT 1", (ruta,)).fetchone() and \
           con.execute("SELECT COUNT(DISTINCT ruta) FROM blog_visitas").fetchone()[0] >= MAX_RUTAS:
            return
        con.execute("INSERT INTO blog_visitas (dia, ruta, evento, origen, total) VALUES (?, ?, ?, ?, 1) "
                    "ON CONFLICT (dia, ruta, evento, origen) DO UPDATE SET total = total + 1",
                    (dia, ruta, evento, origen))


@publico.post("/visita", status_code=204)
async def apuntar(request: Request):
    """Siempre responde 204: a quien lee no le importa si se contó o no."""
    nada = Response(status_code=204)
    if int(request.headers.get("content-length") or 0) > 500 or \
       ROBOTS.search(request.headers.get("user-agent") or "bot"):
        return nada
    try:
        d = json.loads((await request.body())[:500])
        ruta, evento, origen = str(d["ruta"]), str(d["evento"]), str(d.get("origen"))
    except (ValueError, KeyError, TypeError):
        return nada
    if not RUTA.fullmatch(ruta) or evento not in EVENTOS:
        return nada
    ip = (request.headers.get("x-real-ip") or (request.client.host if request.client else "")).strip()
    if _permitir(ip, ruta, evento):
        await run_in_threadpool(_apuntar, ruta, evento, origen if origen in ORIGENES else "otras")
    return nada


@router.get("/blog")
def visitas(periodo: str, u: dict = Depends(sesion_actual)):
    """Los totales de un año (por meses) o de un mes (por días). Los títulos los
    pone el panel, que lee la lista de posts del feed de la web."""
    exigir(u, "blog")
    if not re.fullmatch(r"\d{4}(-\d{2})?", periodo):
        raise HTTPException(422, "Periodo no válido.")
    largo = 7 if len(periodo) == 4 else 10
    return {
        "desde": db.escalar("SELECT MIN(dia) FROM blog_visitas"),
        "items": db.filas(
            "SELECT ruta, substr(dia, 1, ?) AS cuando, evento, origen, SUM(total) AS total "
            "FROM blog_visitas WHERE dia LIKE ? GROUP BY 1, 2, 3, 4", (largo, periodo + "-%")),
    }

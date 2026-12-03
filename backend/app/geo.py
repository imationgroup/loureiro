"""Mapa de clientes: dónde está cada uno.

La dirección de cada cliente se pasa a coordenadas con Nominatim (el buscador
de OpenStreetMap) y se guarda en la propia ficha (`lat`, `lng`), junto con la
dirección con la que se buscó (`geo_clave`). Si la dirección cambia, la clave
ya no coincide y se vuelve a buscar; si no se encontró, se guarda la clave sin
coordenadas para no preguntar lo mismo una y otra vez.

Nominatim pide como mucho una petición por segundo, así que no se busca todo
de golpe: la lista sale al momento con lo que ya se sabe y el panel va
pidiendo los que faltan de pocos en pocos (`/clientes/mapa/buscar`).
"""

import json
import threading
import time
import urllib.parse
import urllib.request

from fastapi import APIRouter, Depends

from . import db
from .auth import clientes_suyos, exigir, sesion_actual

router = APIRouter(prefix="/api/admin", tags=["clientes"])

NOMINATIM = "https://nominatim.openstreetmap.org/search"
AGENTE = "LoureiroPanel/1.0 (+https://loureirosoluciones.es)"
POR_TANDA = 3

_cerrojo = threading.Lock()
_ultima = 0.0

_NOMBRE = "TRIM(COALESCE(nombre, '') || ' ' || COALESCE(apellidos, ''))"


def _clave(c: dict) -> str:
    """La dirección tal y como se busca: si cambia, hay que buscarla otra vez."""
    partes = [c.get(k) for k in ("direccion", "numero", "cp", "ciudad", "ayuntamiento", "provincia")]
    return "|".join(str(p or "").strip().lower() for p in partes)


def _tiene_direccion(c: dict) -> bool:
    return any(str(c.get(k) or "").strip() for k in ("direccion", "cp", "ciudad", "ayuntamiento"))


def _pedir(params: dict) -> tuple[float, float] | None:
    """Una consulta a Nominatim, respetando su segundo entre peticiones."""
    global _ultima
    with _cerrojo:
        espera = 1.1 - (time.monotonic() - _ultima)
        if espera > 0:
            time.sleep(espera)
        url = NOMINATIM + "?" + urllib.parse.urlencode(
            {**params, "format": "jsonv2", "limit": 1, "countrycodes": "es"})
        # Si Nominatim no contesta, salta la excepción: no es que la dirección
        # no exista, y no se apunta como buscada.
        try:
            peticion = urllib.request.Request(url, headers={"User-Agent": AGENTE,
                                                            "Accept-Language": "es"})
            with urllib.request.urlopen(peticion, timeout=10) as r:
                datos = json.loads(r.read().decode("utf-8"))
        finally:
            _ultima = time.monotonic()
    if not datos:
        return None
    try:
        return float(datos[0]["lat"]), float(datos[0]["lon"])
    except (KeyError, ValueError, IndexError, TypeError):
        return None


def geocodificar(c: dict) -> tuple[float, float, bool] | None:
    """Coordenadas del cliente: la calle si se encuentra; si no, el pueblo
    (y entonces van marcadas como aproximadas)."""
    calle = " ".join(str(c.get(k) or "").strip() for k in ("numero", "direccion")).strip()
    pueblo = str(c.get("ciudad") or "").strip() or str(c.get("ayuntamiento") or "").strip()
    provincia = str(c.get("provincia") or "").strip()
    cp = str(c.get("cp") or "").strip()
    if calle and (pueblo or cp):
        p = {"street": calle}
        if pueblo:
            p["city"] = pueblo
        if cp:
            p["postalcode"] = cp
        if provincia:
            p["state"] = provincia
        r = _pedir(p)
        if r:
            return r[0], r[1], False
    if pueblo:
        r = _pedir({"q": ", ".join(x for x in (pueblo, provincia, "España") if x)})
        if r:
            return r[0], r[1], True
    if cp:
        r = _pedir({"postalcode": cp, "country": "España"})
        if r:
            return r[0], r[1], True
    return None


def _visibles(u: dict) -> list[dict]:
    f, p = clientes_suyos(u)
    return db.filas(f"""SELECT id, {_NOMBRE} AS nombre, direccion, numero, cp, ciudad,
                               ayuntamiento, provincia, lat, lng, geo_clave, geo_aprox
                        FROM clientes WHERE {f} ORDER BY id""", p)


def _pendiente(c: dict) -> bool:
    return _tiene_direccion(c) and c.get("geo_clave") != _clave(c)


def _punto(c: dict) -> dict:
    return {"id": c["id"], "nombre": c["nombre"], "lat": c["lat"], "lng": c["lng"],
            "aprox": bool(c.get("geo_aprox")),
            "donde": ", ".join(x for x in (
                " ".join(str(c.get(k) or "").strip() for k in ("direccion", "numero")).strip(),
                str(c.get("ciudad") or c.get("ayuntamiento") or "").strip()) if x)}


@router.get("/clientes/mapa")
def mapa(u: dict = Depends(sesion_actual)):
    """Los clientes ya situados y cuántos quedan por buscar."""
    exigir(u, "clientes")
    clientes = _visibles(u)
    vigentes = [c for c in clientes if not _pendiente(c)]
    return {
        "puntos": [_punto(c) for c in vigentes if c["lat"] is not None and c["lng"] is not None],
        "pendientes": sum(1 for c in clientes if _pendiente(c)),
        "sin_direccion": sum(1 for c in clientes if not _tiene_direccion(c)),
        "no_encontrados": sum(1 for c in vigentes if _tiene_direccion(c) and c["lat"] is None),
    }


@router.post("/clientes/mapa/buscar")
def buscar(u: dict = Depends(sesion_actual)):
    """Sitúa unos pocos clientes más (los que faltan o cambiaron de dirección)."""
    exigir(u, "clientes")
    tanda = [c for c in _visibles(u) if _pendiente(c)][:POR_TANDA]
    nuevos = []
    for c in tanda:
        try:
            r = geocodificar(c)
        except Exception:
            return {"puntos": nuevos, "pendientes": sum(1 for x in _visibles(u) if _pendiente(x)),
                    "buscados": 0, "error": "El buscador de mapas no contesta. Prueba más tarde."}
        lat, lng, aprox = r if r else (None, None, False)
        with db.tx() as con:
            con.execute("UPDATE clientes SET lat = ?, lng = ?, geo_aprox = ?, geo_clave = ? WHERE id = ?",
                        (lat, lng, 1 if aprox else 0, _clave(c), c["id"]))
        c.update(lat=lat, lng=lng, geo_aprox=aprox)
        if lat is not None:
            nuevos.append(_punto(c))
    quedan = sum(1 for c in _visibles(u) if _pendiente(c))
    return {"puntos": nuevos, "pendientes": quedan, "buscados": len(tanda)}

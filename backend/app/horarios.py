"""El horario de atención de los clientes que son empresa (persona jurídica).

Sale de dos sitios:

- De Google, si la ficha está enlazada con su perfil de negocio
  (`clientes.google_place_id`). Se pregunta cada vez que hace falta, con la API
  oficial de Places, y no se guarda: sus condiciones solo dejan guardar el
  identificador, y así el horario es siempre el que tiene puesto hoy, con sus
  festivos de los próximos siete días. Solo se recuerda un rato en memoria,
  para no repetir la misma consulta (cada una cuenta en la cuota de Google).
  Si no está enlazada, se busca sola por su nombre y su población (pedido el
  2026-12-29): si solo encaja un negocio se enlaza, y si hay dudas se ofrecen
  para elegir. A quien se marca como que no está en Google no se le busca más.
- Del escrito a mano en su ficha (`clientes.horario`), si no está enlazado, si
  no hay clave de Google o si Google no contesta.

La clave la pone el administrador en Configuración y no se devuelve nunca.

El horario son siete días, de lunes a domingo, cada uno con sus tramos:
[[["09:00", "14:00"], ["16:00", "19:00"]], …]. Un día sin tramos está cerrado.
"""

import json
import re
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .auth import clientes_suyos, es_admin, exigir, sesion_actual, ve_clientes

router = APIRouter(prefix="/api/admin", tags=["clientes"])

CLAVE = "google_places_clave"
MADRID = ZoneInfo("Europe/Madrid")
PLACES = "https://places.googleapis.com/v1/places"
DURA = 3600          # lo que vale una respuesta de Google
DURA_FALLO = 120     # y un fallo, para no insistir en cada tecla
DURA_BUSCA = 86400   # una búsqueda sin resultado claro
TIPOS = ("fisica", "juridica")
LEEN = ("clientes", "agenda", "visitas", "obras")

_HORA = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
_LUGAR = re.compile(r"^[A-Za-z0-9_-]{10,300}$")
_cache: dict[str, tuple[float, dict]] = {}
_buscados: dict[str, tuple[float, list]] = {}


# ── Persona física o jurídica ───────────────────────────────────────────

# La letra de un NIF de entidad (A y B, sociedades; G, asociaciones; H,
# comunidades de propietarios; P, ayuntamientos…). DNI y NIE no encajan.
_NIF_ENTIDAD = re.compile(r"^(?:ES)?[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$")
_FORMA = re.compile(r"[\s,.](?:s\.?\s?l\.?(?:\s?[up]\.?)?|s\.?\s?a\.?(?:\s?u\.?)?|s\.?\s?c\.?|c\.?\s?b\.?|"
                    r"s\.?\s?coop\.?(?:\s?galega)?)$", re.I)


def tipo_probable(nombre: str | None, nif: str | None) -> str:
    """Por el NIF o, si no hay, por cómo acaba el nombre («…, S.L.»)."""
    limpio = re.sub(r"[\s.\-]", "", nif or "").upper()
    if limpio:
        return "juridica" if _NIF_ENTIDAD.match(limpio) else "fisica"
    return "juridica" if _FORMA.search((nombre or "").strip()) else "fisica"


def clasificar_clientes():
    """Una vez: los clientes que ya había pasan a física o jurídica. Si a una
    empresa le habían partido el nombre en nombre y apellidos, se junta."""
    marca = "migracion_tipo_cliente_2026_12_24"
    with db.tx() as con:
        if con.execute("SELECT 1 FROM ajustes WHERE clave = ?", (marca,)).fetchone():
            return
        antes = []
        for c in con.execute("SELECT id, nombre, apellidos, nif FROM clientes").fetchall():
            entero = " ".join(x.strip() for x in (c["nombre"], c["apellidos"]) if x and x.strip())
            if tipo_probable(entero, c["nif"]) == "juridica":
                antes.append([c["id"], c["nombre"], c["apellidos"]])
                con.execute("UPDATE clientes SET tipo = 'juridica', nombre = ?, apellidos = NULL WHERE id = ?",
                            (entero, c["id"]))
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?)", (marca, json.dumps(antes)))


def completar_ficha(d: dict, existente: dict | None):
    """Una empresa no tiene apellidos; una persona no tiene horario."""
    e = existente or {}
    if "tipo" in d and d["tipo"] not in TIPOS:
        if d["tipo"]:
            raise HTTPException(422, "El cliente es persona física o jurídica.")
        d.pop("tipo")
    if "tipo" not in d and not existente:
        d["tipo"] = "fisica"      # las jurídicas se marcan a mano (2026-12-29)
    if "horario" in d:
        d["horario"] = _limpiar(d["horario"])
    if d.get("google_place_id") and not _LUGAR.match(str(d["google_place_id"])):
        raise HTTPException(422, "Ese negocio de Google no es válido.")
    # El enlace con Google solo se quita a propósito (google_descartado = 1).
    # En blanco y sin decirlo es un formulario abierto antes de que se enlazara.
    descarta = str(d.pop("google_descartado", None) or "") in ("1", "True")
    if d.get("google_place_id"):
        d["google_descartado"] = 0
    elif descarta:
        d["google_place_id"], d["google_descartado"] = None, 1
    else:
        d.pop("google_place_id", None)
    if (d.get("tipo") or e.get("tipo")) == "juridica":
        if d.get("apellidos") or e.get("apellidos"):
            d["apellidos"] = None
    else:
        d["horario"] = d["google_place_id"] = None
        d["google_descartado"] = 0


# ── El horario ──────────────────────────────────────────────────────────

def _limpiar(valor) -> str | None:
    """El horario escrito a mano, comprobado y listo para guardar."""
    if not valor:
        return None
    try:
        dias = json.loads(valor) if isinstance(valor, str) else valor
        if len(dias) != 7:
            raise ValueError
        limpio = []
        for dia in dias:
            tramos = []
            for desde, hasta in dia:
                if not (_HORA.match(desde) and (_HORA.match(hasta) or hasta == "24:00")) or desde == hasta:
                    raise ValueError
                tramos.append([desde, hasta])
            limpio.append(sorted(tramos))
    except (ValueError, TypeError):
        raise HTTPException(422, "Revisa el horario: cada tramo lleva hora de apertura y de cierre.")
    return json.dumps(limpio) if any(limpio) else None


def _repartir(dias: list[list], primero: int, desde: str, hasta: str):
    """Mete un tramo; si pasa de medianoche, lo que sobra va al día siguiente."""
    if hasta > desde:
        dias[primero].append([desde, hasta])
        return
    dias[primero].append([desde, "24:00"])
    if hasta > "00:00":
        dias[(primero + 1) % len(dias)].append(["00:00", hasta])


def _a_mano(guardado: str | None) -> list | None:
    if not guardado:
        return None
    dias = [[] for _ in range(7)]
    for i, tramos in enumerate(json.loads(guardado)):
        for desde, hasta in tramos:
            _repartir(dias, i, desde, hasta)
    return [sorted(x) for x in dias]


def _hora(p: dict) -> str:
    return f"{p.get('hour', 0):02d}:{p.get('minute', 0):02d}"


def _semana(periodos: list[dict]) -> list:
    """Los «periods» de Google (domingo = 0) a siete días desde el lunes."""
    dias = [[] for _ in range(7)]
    for p in periodos:
        abre, cierra = p["open"], p.get("close")
        if not cierra:                       # abierto las 24 horas, siempre
            return [[["00:00", "24:00"]] for _ in range(7)]
        i, fin = (abre["day"] - 1) % 7, (cierra["day"] - 1) % 7
        desde, vueltas = _hora(abre), 0
        while i != fin and vueltas < 7:      # un tramo que cruza días
            dias[i].append([desde, "24:00"])
            i, desde, vueltas = (i + 1) % 7, "00:00", vueltas + 1
        if _hora(cierra) > desde:
            dias[i].append([desde, _hora(cierra)])
    return [sorted(x) for x in dias]


def _fecha(p: dict) -> date | None:
    f = p.get("date")
    return date(f["year"], f["month"], f["day"]) if f else None


def _proximos(actual: dict | None, hoy: date) -> dict:
    """Los próximos siete días con su horario de verdad, festivos incluidos."""
    periodos = (actual or {}).get("periods")
    if not periodos or not all(_fecha(p["open"]) for p in periodos):
        return {}
    dias = {(hoy + timedelta(days=i)).isoformat(): [] for i in range(7)}
    for p in periodos:
        dia, desde = _fecha(p["open"]), _hora(p["open"])
        cierra = p.get("close")
        fin = _fecha(cierra) if cierra else hoy + timedelta(days=6)
        hasta = _hora(cierra) if cierra else "24:00"
        if not fin:
            return {}
        while dia < fin:
            if dia.isoformat() in dias:
                dias[dia.isoformat()].append([desde, "24:00"])
            dia, desde = dia + timedelta(days=1), "00:00"
        # Google corta en «23:59» lo que sigue abierto al acabar los siete días.
        if cierra and cierra.get("truncated"):
            hasta = "24:00"
        if hasta > desde and dia.isoformat() in dias:
            dias[dia.isoformat()].append([desde, hasta])
    return {k: sorted(v) for k, v in dias.items()}


# ── Google ──────────────────────────────────────────────────────────────

class ErrorGoogle(Exception):
    pass


def _clave() -> str:
    return ((db.fila("SELECT valor FROM ajustes WHERE clave = ?", (CLAVE,)) or {}).get("valor") or "").strip()


def _google(url: str, campos: str, cuerpo: dict | None = None) -> dict:
    clave = _clave()
    if not clave:
        raise ErrorGoogle("Falta la clave de Google en Configuración.")
    peticion = urllib.request.Request(
        url, data=json.dumps(cuerpo).encode() if cuerpo is not None else None,
        headers={"X-Goog-Api-Key": clave, "X-Goog-FieldMask": campos, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(peticion, timeout=6) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code in (400, 401, 403):
            raise ErrorGoogle("Google no acepta la clave o no tiene activada «Places API (New)».")
        if e.code == 404:
            raise ErrorGoogle("Google ya no encuentra ese negocio: vuelve a enlazarlo.")
        if e.code == 429:
            raise ErrorGoogle("Se ha pasado el cupo de consultas de Google.")
        raise ErrorGoogle("Google no contesta ahora mismo.")
    except (OSError, ValueError):
        raise ErrorGoogle("Google no contesta ahora mismo.")


def _de_google(lugar: str) -> dict:
    ahora = time.monotonic()
    visto = _cache.get(lugar)
    if visto and visto[0] > ahora:
        return visto[1]
    try:
        r = _google(f"{PLACES}/{quote(lugar)}?languageCode=es",
                    "displayName,googleMapsUri,businessStatus,regularOpeningHours,currentOpeningHours")
        habitual = (r.get("regularOpeningHours") or {}).get("periods")
        res = {"semanal": _semana(habitual) if habitual else None,
               "dias": _proximos(r.get("currentOpeningHours"), datetime.now(MADRID).date()),
               "negocio": (r.get("displayName") or {}).get("text"), "url": r.get("googleMapsUri"),
               "cerrado": {"CLOSED_PERMANENTLY": "Google dice que ha cerrado definitivamente.",
                           "CLOSED_TEMPORARILY": "Google dice que está cerrado temporalmente."
                           }.get(r.get("businessStatus")),
               "error": None if habitual else "Su perfil de Google no tiene horario."}
        dura = DURA
    except ErrorGoogle as e:
        res, dura = {"semanal": None, "dias": {}, "error": str(e)}, DURA_FALLO
    _cache[lugar] = (ahora + dura, res)
    return res


# ── Encontrar su negocio ────────────────────────────────────────────────

def _palabras(texto: str | None) -> set[str]:
    """Las palabras de un nombre, sin tildes, forma jurídica ni artículos."""
    limpio = _FORMA.sub("", (texto or "").strip())
    limpio = unicodedata.normalize("NFD", limpio.lower())
    limpio = "".join(x for x in limpio if unicodedata.category(x) != "Mn")
    return set(re.findall(r"[a-z0-9]+", limpio)) - {"de", "del", "la", "el", "los", "las", "y", "e", "o", "a", "os", "as", "do", "da"}


# «Calle Barcelona» en la ficha es «Rúa Barcelona» en Google.
_VIAS = {"calle", "c", "cl", "rua", "r", "avenida", "avda", "avd", "av", "plaza", "praza", "pza", "pl", "paseo", "pso",
         "carretera", "estrada", "ctra", "camino", "travesia", "ronda", "numero", "num", "n", "no"}


def _calle(direccion: str | None, numero: str | None = "") -> set[str]:
    todas = _palabras(f"{direccion or ''} {numero or ''}")
    # Si solo queda el número («Rúa do Paseo 8»), el tipo de vía es el nombre.
    return todas - _VIAS if any(not x[0].isdigit() for x in todas - _VIAS) else todas - {"calle", "c", "cl", "rua", "r", "n", "no"}


def _buscar(texto: str) -> list[dict]:
    r = _google(f"{PLACES}:searchText", "places.id,places.displayName,places.formattedAddress",
                {"textQuery": texto, "languageCode": "es", "regionCode": "ES", "pageSize": 6})
    return [{"id": p["id"], "nombre": (p.get("displayName") or {}).get("text") or "",
             "direccion": p.get("formattedAddress") or ""} for p in r.get("places") or []]


def _seguro(c: dict, lista: list[dict]) -> dict | None:
    """El único negocio que es el del cliente sin lugar a dudas: en su población,
    con su nombre y en su calle y número o, si no se sabe la calle, el único
    que se llama igual. La población puede ir o no en el nombre («Audika Lugo»)."""
    suyo, pueblo = _palabras(c["nombre"]), _palabras(c["ciudad"] or c["ayuntamiento"])
    marca = suyo - pueblo or suyo
    if not pueblo or len("".join(marca)) < 4:
        return None
    cerca = [(x, _palabras(x["nombre"])) for x in lista if pueblo <= _palabras(x["direccion"])]
    if c["direccion"] and c["numero"]:
        calle = _calle(c["direccion"], c["numero"])
        con_nombre = any(not x[0].isdigit() for x in calle)     # el número solo no dice nada
        ahi = [x for x, otro in cerca if con_nombre and marca <= otro and calle <= _palabras(x["direccion"])]
        if ahi:
            return ahi[0] if len(ahi) == 1 else None
    iguales = [x for x, otro in cerca if suyo <= otro or otro - pueblo == marca or
               (len(otro - pueblo) >= 2 and otro - pueblo <= suyo)]
    return iguales[0] if len(iguales) == 1 else None


def _enlazar(c: dict, lugar: str | None):
    """Guarda cuál es su negocio, o que no está en Google (None)."""
    with db.tx() as con:
        con.execute("UPDATE clientes SET google_place_id = ?, google_descartado = ? WHERE id = ?",
                    (lugar, 0 if lugar else 1, c["id"]))
    c["google_place_id"], c["google_descartado"] = lugar, 0 if lugar else 1


def _encontrar(c: dict) -> dict:
    """Busca el negocio de una empresa sin enlazar. Lo enlaza si está claro."""
    texto = " ".join(x for x in (c["nombre"], c["ciudad"] or c["ayuntamiento"]) if x)
    ahora, visto = time.monotonic(), _buscados.get(texto)
    if visto and visto[0] > ahora:
        lista = visto[1]
    else:
        try:
            lista = _buscar(texto)
        except ErrorGoogle as e:
            return {"error": str(e)}
        _buscados[texto] = (ahora + DURA_BUSCA, lista)
    bueno = _seguro(c, lista)
    if bueno:
        _enlazar(c, bueno["id"])
        return {}
    return {"candidatos": lista, "error": None if lista else "Google no encuentra ningún negocio con ese nombre."}


def _cliente(u: dict, id_: int) -> dict:
    exigir(u, *LEEN)
    cond, params = clientes_suyos(u)
    c = db.fila(f"SELECT * FROM clientes WHERE id = ? AND {cond}", (id_, *params)) if ve_clientes(u) else None
    if not c:
        raise HTTPException(404, "No encontrado")
    return c


@router.get("/clientes/{id_}/horario")
def ver_horario(id_: int, u: dict = Depends(sesion_actual)):
    """El horario de hoy de un cliente, y de dónde sale."""
    return _horario(_cliente(u, id_))


def _horario(c: dict) -> dict:
    if c["tipo"] != "juridica":
        return {"tipo": c["tipo"], "fuente": None, "semanal": None, "dias": {}}
    g = _encontrar(c) if not c["google_place_id"] and not c["google_descartado"] else {}
    if c["google_place_id"]:
        g = _de_google(c["google_place_id"])
    comun = {"tipo": "juridica", "lugar": c["google_place_id"], "candidatos": g.get("candidatos")}
    if g.get("semanal"):
        return {**g, **comun, "fuente": "google"}
    mano = _a_mano(c["horario"])
    return {**comun, "fuente": "mano" if mano else None, "semanal": mano, "dias": {},
            "negocio": g.get("negocio"), "url": g.get("url"), "cerrado": g.get("cerrado"), "error": g.get("error")}


class Negocio(BaseModel):
    lugar: str | None = Field(default=None, max_length=300)


@router.put("/clientes/{id_}/horario/negocio")
def elegir_negocio(id_: int, n: Negocio, u: dict = Depends(sesion_actual)):
    """Desde el aviso al agendar: cuál de los de Google es, o ninguno."""
    c = _cliente(u, id_)
    if c["tipo"] != "juridica":
        raise HTTPException(422, "Solo las empresas tienen horario.")
    if n.lugar and not _LUGAR.match(n.lugar):
        raise HTTPException(422, "Ese negocio de Google no es válido.")
    _enlazar(c, n.lugar or None)
    return _horario(c)


def cierre(h: dict, dia: str, desde: str = "", hasta: str = "") -> str | None:
    """Qué pasa si se va ese día a esas horas (vacías, solo si abre)."""
    tramos = h["dias"].get(dia, h["semanal"][date.fromisoformat(dia).weekday()])
    if not tramos:
        return "Ese día el cliente no abre."
    abre = " y ".join(f"{a}–{b}" for a, b in tramos)
    if (desde and not any(a <= desde < b for a, b in tramos)) or \
       (hasta and not any(a < hasta <= b for a, b in tramos)):
        return f"A esa hora el cliente está cerrado: abre {abre}."
    if desde and hasta and hasta > desde and not any(a <= desde and hasta <= b for a, b in tramos):
        return f"El cliente cierra en medio: abre {abre}."
    return None


def aviso_de_cita(cita: dict) -> str | None:
    """Para el recordatorio: si a esa hora el cliente no abre. Se vuelve a mirar
    entonces porque Google solo da los festivos con siete días de antelación."""
    o = db.fila("SELECT cliente_id, cliente_final_id FROM obras WHERE id = ?", (cita.get("obra_id"),)) or {}
    id_ = cita.get("cliente_final_id") or cita.get("cliente_id") or o.get("cliente_final_id") or o.get("cliente_id")
    c = db.fila("SELECT * FROM clientes WHERE id = ? AND tipo = 'juridica'", (id_,))
    if not c:
        return None
    h = _horario(c)
    if h.get("cerrado"):
        return h["cerrado"]
    if not h["semanal"]:
        return None
    hora = cita["inicio"][11:16]
    return cierre(h, cita["inicio"][:10], "" if hora == "00:00" else hora)


class Busqueda(BaseModel):
    texto: str = Field(min_length=3, max_length=200)


@router.post("/horarios/buscar")
def buscar(b: Busqueda, u: dict = Depends(sesion_actual)):
    """Los negocios de Google que encajan, para enlazar la ficha con el suyo."""
    exigir(u, *LEEN)
    try:
        return _buscar(b.texto)
    except ErrorGoogle as e:
        raise HTTPException(502, str(e))


@router.get("/horarios/google")
def estado_google(u: dict = Depends(sesion_actual)):
    exigir(u, "clientes")
    return {"activo": bool(_clave())}


class Clave(BaseModel):
    clave: str = Field(default="", max_length=200)


@router.put("/horarios/google")
def guardar_clave(c: Clave, u: dict = Depends(sesion_actual)):
    if not es_admin(u):
        raise HTTPException(403, "Solo el administrador puede cambiar la configuración.")
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", (CLAVE, c.clave.strip()))
    _cache.clear()
    _buscados.clear()
    return {"activo": bool(_clave())}

"""Sociedades: las empresas con las que se trabaja desde el mismo panel.

Cada una es independiente: sus datos de emisor (los que salen en presupuestos
y facturas), sus impuestos (si opera con IVA, el tipo que pone, su IRPF) y su
propia numeración. La 1 es Loureiro Soluciones, la de siempre: todo lo que no
diga otra cosa es suyo.

De quién es cada cosa:
  · El cliente tiene su sociedad, que es la que se propone en lo que se le haga.
  · El presupuesto lleva la suya, y la obra toma la de su presupuesto (se puede
    cambiar en las dos).
  · Factura y obra van siempre a la par. Los gastos, ingresos y proformas de
    una obra son de la sociedad de la obra: lo cuidan los disparadores de
    db.py, venga de donde venga el apunte (parte de horas, almacén, factura…).

`sociedad_id` forma parte de la clave de obras y facturas con índices únicos
(sociedad_id, id) y (sociedad_id, numero), sin quitar el id interno, que es al
que apuntan todas las demás tablas.
"""

import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .auth import es_admin, sesion_actual
from .empresa import EMPRESA, NIF

router = APIRouter(prefix="/api/admin/sociedades", tags=["sociedades"])

PRINCIPAL = 1
CON_SOCIEDAD = ("clientes", "obras", "presupuestos", "facturas", "proformas", "costes", "ingresos")


def sociedad(id_: Any) -> dict:
    s = db.fila("SELECT * FROM sociedades WHERE id = ?", (id_ or PRINCIPAL,)) \
        or db.fila("SELECT * FROM sociedades WHERE id = ?", (PRINCIPAL,))
    # El NIF de la principal sale del .env mientras no se escriba otro.
    if s["id"] == PRINCIPAL and not s["nif"]:
        s["nif"] = NIF or None
    return s


def emisor(id_: Any) -> dict:
    """Los datos que van en el papel, con las claves de empresa.EMPRESA."""
    s = sociedad(id_)
    d = {k: s.get(k) or "" for k in EMPRESA}
    d["marca"] = d["marca"] or d["nombre"]
    return {**d, "id": s["id"], "pie_factura": s.get("pie_factura") or ""}


def _de(tabla: str, id_) -> int | None:
    return db.escalar(f"SELECT sociedad_id FROM {tabla} WHERE id = ?", (id_,), None) if id_ else None


def _comprobar(d: dict, existente: dict | None):
    """La sociedad que llega tiene que existir; una desactivada no se elige
    para nada nuevo. En blanco es no decir nada."""
    if "sociedad_id" not in d:
        return
    if d["sociedad_id"] in (None, ""):
        d.pop("sociedad_id")
        return
    try:
        sid = int(d["sociedad_id"])
    except (TypeError, ValueError):
        raise HTTPException(422, "Esa sociedad no existe.")
    s = db.fila("SELECT activa, nombre FROM sociedades WHERE id = ?", (sid,))
    if not s:
        raise HTTPException(422, "Esa sociedad no existe.")
    if not s["activa"] and sid != (existente or {}).get("sociedad_id"):
        raise HTTPException(422, f"{s['nombre']} está desactivada: elige otra sociedad o actívala en Configuración.")
    d["sociedad_id"] = sid


def completar(tabla: str, d: dict, existente: dict | None = None):
    """Pone o comprueba la sociedad de un registro antes de guardarlo."""
    if tabla not in CON_SOCIEDAD:
        return
    _comprobar(d, existente)
    nuevo = existente is None
    ex = existente or {}
    de_obra = _de("obras", d.get("obra_id", ex.get("obra_id")))
    if tabla == "obras":
        if nuevo and "sociedad_id" not in d:
            d["sociedad_id"] = _de("presupuestos", d.get("presupuesto_id")) or PRINCIPAL
        if not nuevo and d.get("sociedad_id", ex["sociedad_id"]) != ex["sociedad_id"] and db.escalar(
                "SELECT COUNT(*) FROM facturas WHERE obra_id = ?", (ex["id"],)):
            raise HTTPException(409, "Esta obra ya tiene facturas de su sociedad: no se puede pasar a otra.")
    elif tabla == "facturas":
        if not nuevo:
            if d.get("sociedad_id", ex["sociedad_id"]) != ex["sociedad_id"]:
                raise HTTPException(409, "Una factura emitida no cambia de sociedad: su número es de la "
                                         "serie de la que la emitió. Anúlala y haz otra.")
            if de_obra and d.get("obra_id", ex.get("obra_id")) != ex.get("obra_id") and de_obra != ex["sociedad_id"]:
                raise HTTPException(422, "Esa obra es de otra sociedad que la factura.")
        elif de_obra and d.setdefault("sociedad_id", de_obra) != de_obra:
            raise HTTPException(422, "La factura y su obra tienen que ser de la misma sociedad.")
    elif de_obra and tabla != "presupuestos":
        # Gastos, ingresos y proformas de una obra: los de su sociedad.
        d["sociedad_id"] = de_obra
    if nuevo and "sociedad_id" not in d:
        d["sociedad_id"] = (_de("presupuestos", d.get("presupuesto_id")) if tabla == "proformas" else None) \
            or (_de("clientes", d.get("cliente_id")) if tabla != "clientes" else None) or PRINCIPAL


def filtro(sociedad_id: int | None, alias: str = "") -> str:
    """Trozo de WHERE para quedarse con una sociedad (o con todas)."""
    if not sociedad_id:
        return "1=1"
    return f"{alias + '.' if alias else ''}sociedad_id = {int(sociedad_id)}"


# ── Pantalla de sociedades ───────────────────────────────────────────────

class Sociedad(BaseModel):
    nombre: str = Field(default="", max_length=160)
    marca: str | None = Field(default=None, max_length=80)
    nif: str | None = Field(default=None, max_length=20)
    direccion: str | None = Field(default=None, max_length=200)
    telefono: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=160)
    web: str | None = Field(default=None, max_length=160)
    prefijo: str | None = Field(default=None, max_length=6)
    pie_factura: str | None = Field(default=None, max_length=300)
    iva_defecto: float = Field(default=21, ge=0, le=30)
    opera_con_iva: bool = True
    presupuestos_con_iva: bool = True
    irpf_activo: bool = True
    irpf_pct: float = Field(default=0, ge=0, le=60)
    activa: bool = True


def todas() -> list[dict]:
    lista = db.filas("SELECT * FROM sociedades ORDER BY id")
    for s in lista:
        if s["id"] == PRINCIPAL and not s["nif"]:
            s["nif"] = NIF or None
        for k in ("opera_con_iva", "presupuestos_con_iva", "irpf_activo", "activa"):
            s[k] = bool(s[k])
        # Desactivada y sin nada suyo, el panel hace como si no estuviera; con
        # apuntes tiene que seguir diciendo de quién es cada uno.
        s["en_uso"] = s["activa"] or any(
            db.escalar(f"SELECT EXISTS (SELECT 1 FROM {t} WHERE sociedad_id = ?)", (s["id"],)) for t in CON_SOCIEDAD)
    return lista


def _solo_admin(u: dict):
    if not es_admin(u):
        raise HTTPException(403, "Solo el administrador puede cambiar las sociedades.")


def _limpia(datos: Sociedad, cambios: set[str] | None = None, id_: int = 0) -> dict:
    d = datos.model_dump(include=cambios)
    for k, v in d.items():
        if isinstance(v, str):
            d[k] = " ".join(v.split()) or None
        elif isinstance(v, bool):
            d[k] = int(v)
    if "nombre" in d:
        if not d["nombre"]:
            raise HTTPException(422, "Pon la razón social de la sociedad.")
        if db.escalar("SELECT COUNT(*) FROM sociedades WHERE nombre = ? COLLATE NOCASE AND id != ?",
                      (d["nombre"], id_)):
            raise HTTPException(409, "Ya hay una sociedad con ese nombre.")
    if d.get("nif"):
        d["nif"] = d["nif"].upper()
    if d.get("prefijo"):
        d["prefijo"] = d["prefijo"].upper()
        if not re.fullmatch(r"[A-Z0-9]{1,6}", d["prefijo"]):
            raise HTTPException(422, "El prefijo de la numeración solo lleva letras y números.")
    return d


@router.get("")
def listar(u: dict = Depends(sesion_actual)):
    return todas()


@router.post("", status_code=201)
def crear(datos: Sociedad, u: dict = Depends(sesion_actual)):
    _solo_admin(u)
    d = _limpia(datos)
    with db.tx() as con:
        id_ = con.execute(f"INSERT INTO sociedades ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})",
                          tuple(d.values())).lastrowid
    return next(s for s in todas() if s["id"] == id_)


@router.put("/{id_}")
def editar(id_: int, datos: Sociedad, u: dict = Depends(sesion_actual)):
    _solo_admin(u)
    if not db.fila("SELECT 1 FROM sociedades WHERE id = ?", (id_,)):
        raise HTTPException(404, "Esa sociedad no existe.")
    d = _limpia(datos, datos.model_fields_set, id_)
    if id_ == PRINCIPAL and d.get("activa") == 0:
        raise HTTPException(409, "La sociedad principal no se puede desactivar.")
    if d:
        with db.tx() as con:
            con.execute(f"UPDATE sociedades SET {', '.join(k + ' = ?' for k in d)} WHERE id = ?",
                        (*d.values(), id_))
            # Sus clientes: a la principal al desactivarla y de vuelta al
            # reactivarla, salvo los que se hayan cambiado a otra a mano.
            movidos = 0
            if d.get("activa") == 0:
                movidos = db.clientes_a_la_principal(con)
            elif d.get("activa") == 1:
                movidos = con.execute("UPDATE clientes SET sociedad_id = sociedad_previa "
                                      "WHERE sociedad_previa = ? AND sociedad_id = ?", (id_, PRINCIPAL)).rowcount
                con.execute("UPDATE clientes SET sociedad_previa = NULL WHERE sociedad_previa = ?", (id_,))
    return {**next(s for s in todas() if s["id"] == id_), "clientes_movidos": movidos if d else 0}


@router.delete("/{id_}")
def borrar(id_: int, u: dict = Depends(sesion_actual)):
    _solo_admin(u)
    if id_ == PRINCIPAL:
        raise HTTPException(409, "La sociedad principal no se puede borrar.")
    if any(db.escalar(f"SELECT COUNT(*) FROM {t} WHERE sociedad_id = ?", (id_,)) for t in CON_SOCIEDAD):
        raise HTTPException(409, "Esa sociedad ya tiene clientes, obras o documentos: desactívala en vez de borrarla.")
    with db.tx() as con:
        con.execute("UPDATE clientes SET sociedad_previa = NULL WHERE sociedad_previa = ?", (id_,))
        if not con.execute("DELETE FROM sociedades WHERE id = ?", (id_,)).rowcount:
            raise HTTPException(404, "Esa sociedad no existe.")
    return {"ok": True}

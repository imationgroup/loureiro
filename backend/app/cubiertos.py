"""Costes que hoy paga un financiador y que la empresa tendría que pagar sin él.

No son gastos: no se apuntan en `costes` ni cambian ningún resultado del panel.
Sirven para ver cómo quedarían las cuentas de un periodo si esa ayuda se
acabara (Gastos › Sin financiador, pedido el 2026-12-31). Solo el administrador.

Tres formas de poner cada uno: tanto al mes, tanto al año o un porcentaje de
la mano de obra del periodo (la Seguridad Social a cargo de la empresa, que
sube y baja con los sueldos).
"""

import re
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db
from .auth import es_admin, sesion_actual
from .iva import imp
from .tiempos import MANO_DE_OBRA

router = APIRouter(prefix="/api/admin/costes-cubiertos", tags=["costes-cubiertos"])

# Los que suele tener una empresa así, para no empezar de cero. Sin importe:
# el de cada uno lo pone el usuario. El porcentaje es orientativo.
HABITUALES = (
    ("Seguridad Social de los trabajadores (empresa)", "sueldos", 33,
     "Porcentaje aproximado sobre el sueldo bruto. Pide el exacto a la gestoría."),
    ("Cuota de autónomo", "mes", 0, None),
    ("Gestoría", "mes", 0, None),
    ("Seguro de responsabilidad civil", "anio", 0, None),
    ("Prevención de riesgos laborales", "anio", 0, None),
    ("Teléfono e internet", "mes", 0, None),
    ("Local o almacén", "mes", 0, None),
)


def _admin(u: dict = Depends(sesion_actual)) -> dict:
    if not es_admin(u):
        raise HTTPException(403, "Solo el administrador puede ver esto.")
    return u


class Coste(BaseModel):
    concepto: str = Field(min_length=1, max_length=160)
    tipo: Literal["mes", "anio", "sueldos"] = "mes"
    importe: float = Field(default=0, ge=0, le=1_000_000)
    activo: bool = True
    notas: str | None = Field(default=None, max_length=500)


def _meses(periodo: str, hoy: date) -> int:
    """Cuántos meses del periodo cuentan: desde el primero con movimientos en
    el panel hasta el actual. Los meses sin trabajo también, que lo fijo se
    paga igual."""
    actual = f"{hoy:%Y-%m}"
    # Se compara el mes escrito como AAAA-MM: una fecha mal puesta no cuenta.
    primero = db.escalar("""SELECT MIN(substr(fecha, 1, 7)) FROM (
                              SELECT fecha FROM ingresos UNION ALL SELECT fecha FROM costes)
                            WHERE fecha GLOB '20[0-9][0-9]-[01][0-9]*'""", (), actual)
    meses = [periodo] if len(periodo) == 7 else [f"{periodo}-{m:02d}" for m in range(1, 13)]
    return sum(primero <= m <= actual for m in meses)


@router.get("")
def ver(periodo: str | None = None, u: dict = Depends(_admin)):
    hoy = date.today()
    periodo = periodo or str(hoy.year)
    if not re.fullmatch(r"\d{4}(-(0[1-9]|1[0-2]))?", periodo):
        raise HTTPException(422, "Periodo no válido: usa AAAA o AAAA-MM.")
    fmt, i = "%Y" if len(periodo) == 4 else "%Y-%m", imp()
    def suma(que: str, tabla: str, mas: str = "") -> float:
        return db.escalar(f"SELECT SUM({que}) FROM {tabla} WHERE strftime('{fmt}', fecha) = ? {mas}", (periodo,))
    meses = _meses(periodo, hoy)
    sueldos = suma("importe", "costes", f"AND {MANO_DE_OBRA}")
    items = db.filas("SELECT * FROM costes_cubiertos ORDER BY id")
    for c in items:
        c["activo"] = bool(c["activo"])
        c["total"] = round({"mes": c["importe"] * meses, "anio": c["importe"] / 12 * meses,
                            "sueldos": sueldos * c["importe"] / 100}[c["tipo"]], 2)
    return {"periodo": periodo, "meses": meses, "sueldos": sueldos, "items": items,
            "ingresos": suma(i, "ingresos"), "gastos": suma(i, "costes"),
            "total": round(sum(c["total"] for c in items if c["activo"]), 2)}


def _valores(c: Coste) -> tuple:
    concepto = " ".join(c.concepto.split())
    if not concepto:
        raise HTTPException(422, "Pon el concepto.")
    if c.tipo == "sueldos" and c.importe > 100:
        raise HTTPException(422, "El porcentaje no puede pasar de 100.")
    return concepto, c.tipo, c.importe, int(c.activo), (c.notas or "").strip() or None


@router.post("", status_code=201)
def crear(c: Coste, u: dict = Depends(_admin)):
    v = _valores(c)
    with db.tx() as con:
        return {"id": con.execute("INSERT INTO costes_cubiertos (concepto, tipo, importe, activo, notas) "
                                  "VALUES (?,?,?,?,?)", v).lastrowid}


@router.post("/habituales", status_code=201)
def habituales(u: dict = Depends(_admin)):
    with db.tx() as con:
        if con.execute("SELECT COUNT(*) FROM costes_cubiertos").fetchone()[0]:
            raise HTTPException(409, "Ya hay costes en la lista: añade los que falten uno a uno.")
        con.executemany("INSERT INTO costes_cubiertos (concepto, tipo, importe, notas) VALUES (?,?,?,?)", HABITUALES)
    return {"ok": True}


@router.put("/{id_}")
def editar(id_: int, c: Coste, u: dict = Depends(_admin)):
    v = _valores(c)
    with db.tx() as con:
        if not con.execute("UPDATE costes_cubiertos SET concepto = ?, tipo = ?, importe = ?, activo = ?, notas = ? "
                           "WHERE id = ?", (*v, id_)).rowcount:
            raise HTTPException(404, "No encontrado")
    return {"ok": True}


@router.delete("/{id_}")
def borrar(id_: int, u: dict = Depends(_admin)):
    with db.tx() as con:
        if not con.execute("DELETE FROM costes_cubiertos WHERE id = ?", (id_,)).rowcount:
            raise HTTPException(404, "No encontrado")
    return {"ok": True}

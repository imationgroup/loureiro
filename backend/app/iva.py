"""Si la empresa opera con IVA o sin él.

Con IVA (lo normal): el IVA que se cobra se le debe a Hacienda y el que se
paga se recupera, así que no es de la empresa. Ingresos, gastos y márgenes se
cuentan sin IVA, sobre la base.

Sin IVA: la empresa ni lo cobra aparte ni se lo devuelven. Lo que pone el
tique es lo que de verdad sale de caja, y lo que paga el cliente es lo que
entra. Todo se cuenta por el total: 260 € de gastos con IVA son 260 € de
gasto, y 1.000 € cobrados son 1.000 € de ingreso.

Los datos no cambian al tocar el ajuste: cada apunte sigue guardando su base
y su porcentaje de IVA, y aquí solo se decide qué se suma. Por eso se puede
cambiar en cualquier momento y volver atrás sin perder nada.
"""

from . import db

# Cada sociedad tiene lo suyo (tabla `sociedades`), así que el SQL mira la de
# cada apunte: en una misma suma puede haber gastos de una que opera con IVA y
# de otra que no.


def _sociedad(campo: str, sociedad_id=1):
    return db.escalar(f"SELECT {campo} FROM sociedades WHERE id = ?", (sociedad_id or 1,), None)


def con_iva(sociedad_id=1) -> bool:
    """Por defecto, con IVA: es como ha funcionado siempre el panel."""
    return _sociedad("opera_con_iva", sociedad_id) != 0


def _segun(col: str, con: str, sin: str) -> str:
    """SQL: `con` en las sociedades que operan con IVA, `sin` en las que no."""
    ids = {bool(r["c"]): r["ids"] for r in db.filas(
        "SELECT opera_con_iva AS c, GROUP_CONCAT(id) AS ids FROM sociedades GROUP BY opera_con_iva")}
    if False not in ids:
        return con
    if True not in ids:
        return sin
    return f"(CASE WHEN {col} IN ({ids[False]}) THEN {sin} ELSE {con} END)"


def imp(alias: str = "") -> str:
    """SQL del importe de un gasto o un ingreso tal como cuenta en el resultado."""
    p = f"{alias}." if alias else ""
    return _segun(f"{p}sociedad_id", f"{p}importe", f"({p}importe * (1 + {p}iva / 100.0))")


def linea(alias: str = "l", doc: str = "f") -> str:
    """SQL del importe de una línea de presupuesto o factura (`doc`, su documento)."""
    base = f"{alias}.cantidad * {alias}.precio"
    return _segun(f"{doc}.sociedad_id", base, f"({base} * (1 + {alias}.iva / 100.0))")


def facturado_obra(alias: str = "o", total: bool = False) -> str:
    """SQL de lo facturado en una obra (facturas no anuladas): la base o,
    con total=True, con IVA. NULL si la obra no tiene ninguna factura."""
    imp_l = "l.cantidad * l.precio" + (" * (1 + l.iva / 100.0)" if total else "")
    return (f"(SELECT SUM({imp_l}) FROM factura_lineas l JOIN facturas fx ON fx.id = l.factura_id "
            f"WHERE fx.obra_id = {alias}.id AND fx.estado != 'anulada')")


def va_en_obra(alias: str = "o") -> str:
    """SQL: ¿el presupuesto `px` es de los que lleva la obra? El principal y
    los que se le han sumado desde su ficha, salvo que se cancelen."""
    return (f"(px.id = {alias}.presupuesto_id OR "
            f"(px.obra_id = {alias}.id AND px.en_obra = 1 AND px.estado != 'cancelado'))")


def venta(alias: str = "o") -> str:
    """SQL de lo que se vende en una obra, de lo que salen margen e IRPF.

    Con facturas mandan ellas: si se factura distinto de lo presupuestado
    (extras, rebajas), el margen sale de lo facturado (pedido el 2026-12-05).
    Sin facturas, lo presupuestado: la obra guarda la base de sus presupuestos;
    sin IVA cuenta el total, que se saca de las líneas del presupuesto; las
    obras sin presupuesto (las de antes) se quedan con su importe.
    """
    return _segun(
        f"{alias}.sociedad_id",
        f"COALESCE({facturado_obra(alias)}, {alias}.importe_venta)",
        (f"COALESCE({facturado_obra(alias, True)}, "
            f"(SELECT SUM(l.cantidad * l.precio * (1 + l.iva / 100.0)) "
            f"FROM presupuesto_lineas l JOIN presupuestos px ON px.id = l.presupuesto_id "
            f"WHERE {va_en_obra(alias)}), "
            f"{alias}.importe_venta)"))


# ── Presupuestos sin IVA ────────────────────────────────────────────────
# Otro ajuste, aparte del de arriba: cómo se le enseña el presupuesto al
# cliente. Sin IVA, el presupuesto (PDF, editor y página de firma) no lleva
# columna de IVA ni desglose: cada línea sale con el precio que se escribió y
# el total es la suma. Los datos no cambian (cada línea sigue guardando su
# base y su IVA), así que facturas, obras y contabilidad no se enteran.


def presupuestos_con_iva(sociedad_id=1) -> bool:
    return _sociedad("presupuestos_con_iva", sociedad_id) != 0


# ── IRPF ────────────────────────────────────────────────────────────────
# El porcentaje de IRPF que paga la empresa sobre lo que gana. Se aplica al
# beneficio (margen = ingresos − gastos, contados como diga el ajuste del
# IVA), no a la base imponible de lo facturado: el IRPF de un autónomo grava
# el rendimiento neto, y la retención que ponen algunas facturas es solo un
# adelanto de ese mismo impuesto. Con margen negativo no hay IRPF. El panel
# hace la cuenta (ver irpfDe en admin.js); cada
# sociedad guarda su porcentaje y si está encendido (apagado, no se descuenta
# nada pero el porcentaje se conserva; pedido el 2026-12-10).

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

CLAVE = "opera_con_iva"


def con_iva() -> bool:
    """Por defecto, con IVA: es como ha funcionado siempre el panel."""
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = ?", (CLAVE,))
    return (fila or {}).get("valor") != "0"


def fijar(valor: bool):
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
                    (CLAVE, "1" if valor else "0"))


def imp(alias: str = "") -> str:
    """SQL del importe de un gasto o un ingreso tal como cuenta en el resultado."""
    p = f"{alias}." if alias else ""
    return f"{p}importe" if con_iva() else f"({p}importe * (1 + {p}iva / 100.0))"


def linea(alias: str = "l") -> str:
    """SQL del importe de una línea de presupuesto o factura."""
    base = f"{alias}.cantidad * {alias}.precio"
    return base if con_iva() else f"({base} * (1 + {alias}.iva / 100.0))"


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
    if con_iva():
        return f"COALESCE({facturado_obra(alias)}, {alias}.importe_venta)"
    return (f"COALESCE({facturado_obra(alias, True)}, "
            f"(SELECT SUM(l.cantidad * l.precio * (1 + l.iva / 100.0)) "
            f"FROM presupuesto_lineas l JOIN presupuestos px ON px.id = l.presupuesto_id "
            f"WHERE {va_en_obra(alias)}), "
            f"{alias}.importe_venta)")


# ── Presupuestos sin IVA ────────────────────────────────────────────────
# Otro ajuste, aparte del de arriba: cómo se le enseña el presupuesto al
# cliente. Sin IVA, el presupuesto (PDF, editor y página de firma) no lleva
# columna de IVA ni desglose: cada línea sale con el precio que se escribió y
# el total es la suma. Los datos no cambian (cada línea sigue guardando su
# base y su IVA), así que facturas, obras y contabilidad no se enteran.

CLAVE_PRESUPUESTOS = "presupuestos_con_iva"


def presupuestos_con_iva() -> bool:
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = ?", (CLAVE_PRESUPUESTOS,))
    return (fila or {}).get("valor") != "0"


def fijar_presupuestos(valor: bool):
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
                    (CLAVE_PRESUPUESTOS, "1" if valor else "0"))


# ── IRPF ────────────────────────────────────────────────────────────────
# El porcentaje de IRPF que paga la empresa sobre lo que gana. Se aplica al
# beneficio (margen = ingresos − gastos, contados como diga el ajuste del
# IVA), no a la base imponible de lo facturado: el IRPF de un autónomo grava
# el rendimiento neto, y la retención que ponen algunas facturas es solo un
# adelanto de ese mismo impuesto. Con margen negativo no hay IRPF. El panel
# hace la cuenta (ver irpfDe en admin.js); aquí solo se guarda el porcentaje.

CLAVE_IRPF = "irpf_pct"


def irpf_pct() -> float:
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = ?", (CLAVE_IRPF,))
    try:
        return float((fila or {}).get("valor") or 0)
    except ValueError:
        return 0.0


def fijar_irpf(valor: float):
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
                    (CLAVE_IRPF, f"{valor:g}"))


# Interruptor del IRPF, aparte del porcentaje: apagado, el panel no descuenta
# nada pero el porcentaje se queda guardado para cuando se vuelva a encender
# (pedido el 2026-12-10). Por defecto encendido, como funcionaba antes.
CLAVE_IRPF_ACTIVO = "irpf_activo"


def irpf_activo() -> bool:
    fila = db.fila("SELECT valor FROM ajustes WHERE clave = ?", (CLAVE_IRPF_ACTIVO,))
    return (fila or {}).get("valor") != "0"


def fijar_irpf_activo(valor: bool):
    with db.tx() as con:
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                    "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
                    (CLAVE_IRPF_ACTIVO, "1" if valor else "0"))

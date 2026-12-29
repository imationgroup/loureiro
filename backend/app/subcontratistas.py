"""Clientes que son subcontratistas (pedido el 2026-12-29).

Un subcontratista nos encarga trabajos para sus propios clientes: el cliente
final le paga a él y él a nosotros. Por eso el presupuesto y la factura van
siempre a su nombre (cliente_id), y el cliente final (cliente_final_id) es la
casa donde se trabaja. La obra lo guarda aparte del presupuesto: de ahí sale
su dirección.

En la ficha: clientes.subcontratista (lo es o no) y clientes.subcontratista_id
(qué subcontratista nos dio ese cliente). El panel solo pide el cliente final
cuando el cliente es subcontratista, y ofrece los suyos.
"""

import json

from fastapi import HTTPException

from . import db


def completar_cliente(d: dict, existente: dict | None):
    e = existente or {}
    if "subcontratista" in d:
        d["subcontratista"] = 1 if d["subcontratista"] in (1, "1", True) else 0
        if e.get("subcontratista") and not d["subcontratista"]:
            n = db.escalar("SELECT COUNT(*) FROM clientes WHERE subcontratista_id = ?", (e["id"],))
            if n:
                raise HTTPException(422, f"Tiene {n} cliente{'' if n == 1 else 's'} suyo{'' if n == 1 else 's'}: "
                                         "quítaselo antes en sus fichas («Viene del subcontratista»).")
    nuevo = d.get("subcontratista_id")
    if not nuevo:
        if "subcontratista_id" in d:
            d["subcontratista_id"] = None
        return
    if str(nuevo) == str(e.get("subcontratista_id")):
        return
    if str(nuevo) == str(e.get("id")):
        raise HTTPException(422, "Un cliente no puede venir de sí mismo.")
    if not db.escalar("SELECT subcontratista FROM clientes WHERE id = ?", (nuevo,), 0):
        raise HTTPException(422, "Ese cliente no está marcado como subcontratista.")


def completar_final(d: dict, existente: dict | None):
    """Si el cliente final es el propio cliente, se deja vacío."""
    e = existente or {}
    if d.get("cliente_final_id") and \
       str(d["cliente_final_id"]) == str(d.get("cliente_id", e.get("cliente_id"))):
        d["cliente_final_id"] = None


def comprobar_factura(cab: dict, existente: dict | None = None):
    """La factura de una obra subcontratada va al subcontratista, no a la casa.
    Las ya emitidas de otra forma se pueden seguir editando."""
    e = existente or {}
    cliente, obra = cab.get("cliente_id", e.get("cliente_id")), cab.get("obra_id", e.get("obra_id"))
    if not cliente or not obra or (e and cliente == e.get("cliente_id") and obra == e.get("obra_id")):
        return
    o = db.fila(f"""SELECT o.cliente_id, o.cliente_final_id, {db.sql_nombre_cliente('c')} AS nombre
                    FROM obras o JOIN clientes c ON c.id = o.cliente_id
                    WHERE o.id = ? AND c.subcontratista = 1""", (obra,))
    if o and str(cliente) == str(o["cliente_final_id"]) and str(cliente) != str(o["cliente_id"]):
        raise HTTPException(422, f"Esta obra es del subcontratista {o['nombre']}: la factura va a su nombre.")


def preparar():
    """Dos cosas que se hacen una sola vez.

    La obra pasa a guardar su cliente final, que hasta ahora se leía de su
    presupuesto. Y los clientes que el panel marcó solo como persona jurídica
    vuelven a física: las jurídicas las marca el administrador a mano. Los que
    tienen horario puesto ya los revisó alguien y no se tocan.
    """
    marca = "migracion_subcontratistas_2026_12_29"
    with db.tx() as con:
        if con.execute("SELECT 1 FROM ajustes WHERE clave = ?", (marca,)).fetchone():
            return
        con.execute("""UPDATE obras SET cliente_final_id = COALESCE(
                         (SELECT cliente_final_id FROM presupuestos WHERE id = obras.presupuesto_id),
                         (SELECT cliente_final_id FROM presupuestos WHERE obra_id = obras.id ORDER BY id DESC LIMIT 1))
                       WHERE cliente_final_id IS NULL""")
        con.execute("UPDATE obras SET cliente_final_id = NULL WHERE cliente_final_id = cliente_id")
        previa = con.execute("SELECT valor FROM ajustes WHERE clave = 'migracion_tipo_cliente_2026_12_24'").fetchone()
        vueltos = []
        for id_, *_ in json.loads(previa["valor"] or "[]") if previa else []:
            if con.execute("""UPDATE clientes SET tipo = 'fisica' WHERE id = ? AND tipo = 'juridica'
                              AND horario IS NULL AND google_place_id IS NULL""", (id_,)).rowcount:
                vueltos.append(id_)
        con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, ?)", (marca, json.dumps(vueltos)))

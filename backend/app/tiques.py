"""El tique de un gasto: fotos (hechas con el móvil o subidas) y archivos
(el PDF de una factura electrónica, por ejemplo).

Funciona igual que las imágenes y archivos de las notas (ver notas.py), con
sus mismos límites y comprobaciones, pero colgando de un gasto.

Quién puede tocarlos sigue el flujo de los gastos (ver admin.py): el
administrador, siempre; un miembro, solo en sus gastos y mientras estén
pendientes de aprobación, que es cuando los está dando de alta. Después solo
los ve: cambiar el tique de un gasto ya aprobado es cosa del administrador.
"""

import base64
import binascii
import os
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response

from . import db
from .auth import es_admin, exigir, filtro_responsable, sesion_actual
from .notas import MAX_TROZO, TIPOS, ArchivoNuevo, Trozo, _extension
from .visitas import FotoNueva, MAX_FOTO, MAX_MINIATURA, _decodificar, _tipo_imagen

router = APIRouter(prefix="/api/admin", tags=["tiques"])

MAX_FOTOS_POR_GASTO = 10
MAX_ARCHIVOS_POR_GASTO = 10


def adjuntos_de(gastos: list[dict]) -> list[dict]:
    """Añade a cada gasto sus fotos (ids) y sus archivos (id, nombre, tamaño)."""
    if not gastos:
        return gastos
    ids = [g["id"] for g in gastos]
    marcas = ",".join("?" * len(ids))
    fotos: dict[int, list[int]] = {}
    for f in db.filas(f"SELECT id, coste_id FROM gasto_fotos WHERE coste_id IN ({marcas}) ORDER BY id", ids):
        fotos.setdefault(f["coste_id"], []).append(f["id"])
    archivos: dict[int, list[dict]] = {}
    for a in db.filas(f"""SELECT id, coste_id, nombre, tamano FROM gasto_archivos
                          WHERE completo = 1 AND coste_id IN ({marcas}) ORDER BY id""", ids):
        archivos.setdefault(a.pop("coste_id"), []).append(a)
    for g in gastos:
        g["fotos"] = fotos.get(g["id"], [])
        g["archivos"] = archivos.get(g["id"], [])
    return gastos


def _gasto(u: dict, id_: int, cambiar: bool = False) -> dict:
    exigir(u, "costes")
    cond, params = filtro_responsable(u)
    g = db.fila(f"SELECT * FROM costes WHERE id = ? AND {cond}", (id_, *params))
    if not g:
        raise HTTPException(404, "No encontrado")
    if cambiar and not es_admin(u) and not db.escalar(
            "SELECT COUNT(*) FROM gasto_estados WHERE nombre = ? AND clave = 'validacion'",
            (g["estado"] or "",)):
        raise HTTPException(403, "El gasto ya está aprobado: el tique solo lo puede cambiar el administrador.")
    return g


# ═══ Fotos ════════════════════════════════════════════════════════════════

@router.post("/costes/{id_}/fotos", status_code=201)
def subir_foto(id_: int, foto: FotoNueva, u: dict = Depends(sesion_actual)):
    _gasto(u, id_, cambiar=True)
    if db.escalar("SELECT COUNT(*) FROM gasto_fotos WHERE coste_id = ?", (id_,)) >= MAX_FOTOS_POR_GASTO:
        raise HTTPException(409, f"Un gasto admite hasta {MAX_FOTOS_POR_GASTO} imágenes.")
    datos, tipo = _decodificar(foto.imagen, MAX_FOTO, "imagen")
    mini = _decodificar(foto.miniatura, MAX_MINIATURA, "miniatura")[0] if foto.miniatura else None
    with db.tx() as con:
        nuevo = con.execute(
            "INSERT INTO gasto_fotos (coste_id, tipo, datos, miniatura) VALUES (?,?,?,?)",
            (id_, tipo, datos, mini)).lastrowid
    return {"id": nuevo}


@router.get("/costes/{id_}/fotos/{foto_id}")
def ver_foto(id_: int, foto_id: int, mini: bool = False, u: dict = Depends(sesion_actual)):
    _gasto(u, id_)
    f = db.fila("SELECT tipo, datos, miniatura FROM gasto_fotos WHERE id = ? AND coste_id = ?",
                (foto_id, id_))
    if not f:
        raise HTTPException(404, "No encontrado")
    if mini and f["miniatura"]:
        datos = bytes(f["miniatura"])
        tipo = _tipo_imagen(datos) or "image/jpeg"
    else:
        datos, tipo = bytes(f["datos"]), f["tipo"]
    return Response(content=datos, media_type=tipo,
                    headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.delete("/costes/{id_}/fotos/{foto_id}")
def borrar_foto(id_: int, foto_id: int, u: dict = Depends(sesion_actual)):
    _gasto(u, id_, cambiar=True)
    with db.tx() as con:
        cur = con.execute("DELETE FROM gasto_fotos WHERE id = ? AND coste_id = ?", (foto_id, id_))
        if cur.rowcount == 0:
            raise HTTPException(404, "No encontrado")
    return {"ok": True}


# ═══ Archivos ═════════════════════════════════════════════════════════════

def _archivo(u: dict, id_: int, archivo_id: int, cambiar: bool = False) -> dict:
    _gasto(u, id_, cambiar)
    a = db.fila("SELECT * FROM gasto_archivos WHERE id = ? AND coste_id = ?", (archivo_id, id_))
    if not a:
        raise HTTPException(404, "No encontrado")
    return a


@router.post("/costes/{id_}/archivos", status_code=201)
def empezar_archivo(id_: int, datos: ArchivoNuevo, u: dict = Depends(sesion_actual)):
    """Abre la subida de un archivo. Luego llegan los trozos y el cierre."""
    _gasto(u, id_, cambiar=True)
    ext = _extension(datos.nombre)
    if ext not in TIPOS:
        raise HTTPException(422, "Solo se admiten PDF, Word, Excel, PowerPoint, OpenDocument, TXT y CSV.")
    with db.tx() as con:
        con.execute("""DELETE FROM gasto_archivos WHERE completo = 0
                       AND creado < datetime('now', '-1 hour')""")
        if con.execute("SELECT COUNT(*) FROM gasto_archivos WHERE coste_id = ? AND completo = 1",
                       (id_,)).fetchone()[0] >= MAX_ARCHIVOS_POR_GASTO:
            raise HTTPException(409, f"Un gasto admite hasta {MAX_ARCHIVOS_POR_GASTO} archivos.")
        nombre = os.path.basename(datos.nombre.replace("\\", "/")).strip() or f"archivo.{ext}"
        nuevo = con.execute("INSERT INTO gasto_archivos (coste_id, nombre, tipo, tamano) VALUES (?,?,?,?)",
                            (id_, nombre, TIPOS[ext][0], datos.tamano)).lastrowid
    return {"id": nuevo, "trozo": MAX_TROZO}


@router.put("/costes/{id_}/archivos/{archivo_id}/trozos/{indice}")
def subir_trozo(id_: int, archivo_id: int, indice: int, trozo: Trozo, u: dict = Depends(sesion_actual)):
    a = _archivo(u, id_, archivo_id, cambiar=True)
    if a["completo"]:
        raise HTTPException(409, "Ese archivo ya está subido.")
    try:
        datos = base64.b64decode(trozo.datos, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "El trozo no se ha podido leer.")
    if not datos or len(datos) > MAX_TROZO or indice < 0:
        raise HTTPException(422, "Trozo no válido.")
    with db.tx() as con:
        con.execute("INSERT OR REPLACE INTO gasto_archivo_trozos (archivo_id, indice, datos) VALUES (?,?,?)",
                    (archivo_id, indice, datos))
    return {"ok": True}


@router.post("/costes/{id_}/archivos/{archivo_id}/fin")
def cerrar_archivo(id_: int, archivo_id: int, u: dict = Depends(sesion_actual)):
    """Comprueba que ha llegado entero y que es lo que dice ser."""
    a = _archivo(u, id_, archivo_id, cambiar=True)
    total = db.escalar("SELECT SUM(length(datos)) FROM gasto_archivo_trozos WHERE archivo_id = ?",
                       (archivo_id,))
    if total != a["tamano"]:
        raise HTTPException(422, "El archivo no ha llegado entero. Vuelve a subirlo.")
    primero = db.fila("SELECT datos FROM gasto_archivo_trozos WHERE archivo_id = ? ORDER BY indice LIMIT 1",
                      (archivo_id,))
    cabeceras = TIPOS[_extension(a["nombre"])][1]
    if cabeceras and not any(bytes(primero["datos"]).startswith(c) for c in cabeceras):
        with db.tx() as con:
            con.execute("DELETE FROM gasto_archivos WHERE id = ?", (archivo_id,))
        raise HTTPException(422, f"«{a['nombre']}» no es un archivo de ese tipo.")
    with db.tx() as con:
        con.execute("UPDATE gasto_archivos SET completo = 1 WHERE id = ?", (archivo_id,))
    return {"id": archivo_id, "nombre": a["nombre"], "tamano": a["tamano"]}


@router.get("/costes/{id_}/archivos/{archivo_id}")
def descargar_archivo(id_: int, archivo_id: int, u: dict = Depends(sesion_actual)):
    a = _archivo(u, id_, archivo_id)
    if not a["completo"]:
        raise HTTPException(404, "No encontrado")
    datos = b"".join(bytes(t["datos"]) for t in db.filas(
        "SELECT datos FROM gasto_archivo_trozos WHERE archivo_id = ? ORDER BY indice", (archivo_id,)))
    return Response(content=datos, media_type=a["tipo"], headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(a['nombre'])}",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store"})


@router.delete("/costes/{id_}/archivos/{archivo_id}")
def borrar_archivo(id_: int, archivo_id: int, u: dict = Depends(sesion_actual)):
    _archivo(u, id_, archivo_id, cambiar=True)
    with db.tx() as con:
        con.execute("DELETE FROM gasto_archivos WHERE id = ?", (archivo_id,))
    return {"ok": True}

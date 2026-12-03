"""Documentación: informes y guías de trabajo que lee el equipo.

A diferencia de los estatutos, que escribe el administrador desde el panel,
esto son documentos técnicos que vienen con la aplicación: se escriben en
código, con sus fuentes citadas, y se leen en pantalla o se descargan en PDF.
La razón de que no sean editables es justamente esa: son informes con citas
del reglamento, y una cita que cualquiera pueda cambiar deja de ser una cita.

Se lee sin permisos especiales (los estatutos, en cambio, piden el suyo): son instrucciones de
trabajo, no datos de nadie.
"""

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from . import db, documentacion_pdf, guia_horno, guia_pruebas_cuadro, guia_toma_tierra
from .auth import es_admin, sesion_actual

# Antes que el CRUD genérico, que se tragaría /documentacion como si fuese
# una tabla de la base de datos.
router = APIRouter(prefix="/api/admin/documentacion", tags=["documentacion"])

DOCUMENTOS = [
    guia_pruebas_cuadro.DOCUMENTO,
    guia_horno.DOCUMENTO,
    guia_toma_tierra.DOCUMENTO,
]

PORTADA = ("titulo", "subtitulo", "resumen", "actualizado", "slug")


def _uno(slug: str) -> dict:
    for d in DOCUMENTOS:
        if d["slug"] == slug:
            return d
    raise HTTPException(404, "No encontrado")


@router.get("")
def listar(_: dict = Depends(sesion_actual)):
    """La portada de cada documento, sin su contenido: es lo que pinta la lista."""
    return [{k: d.get(k) for k in PORTADA} for d in DOCUMENTOS]


@router.get("/{slug}")
def ver(slug: str, _: dict = Depends(sesion_actual)):
    return _uno(slug)


# ── Notas del equipo ──
# El documento no se edita (ver arriba), pero cualquiera del equipo puede
# apuntar lo que aprende en obra. Borra una nota quien la escribió o el
# administrador.

class Nota(BaseModel):
    texto: str = Field(min_length=1, max_length=4000)


def _notas(slug: str) -> list[dict]:
    return db.filas("""SELECT n.id, n.texto, n.creado, n.usuario_id,
                              COALESCE(NULLIF(TRIM(u.nombre), ''), u.email) AS autor
                       FROM documentacion_notas n LEFT JOIN usuarios u ON u.id = n.usuario_id
                       WHERE n.slug = ? ORDER BY n.creado, n.id""", (slug,))


@router.get("/{slug}/notas")
def notas(slug: str, _: dict = Depends(sesion_actual)):
    _uno(slug)
    return _notas(slug)


@router.post("/{slug}/notas", status_code=201)
def nueva_nota(slug: str, nota: Nota, u: dict = Depends(sesion_actual)):
    _uno(slug)
    texto = nota.texto.strip()
    if not texto:
        raise HTTPException(422, "La nota está vacía.")
    with db.tx() as con:
        con.execute("INSERT INTO documentacion_notas (slug, texto, usuario_id) VALUES (?, ?, ?)",
                    (slug, texto, u["id"]))
    return _notas(slug)


@router.delete("/{slug}/notas/{id_}")
def borrar_nota(slug: str, id_: int, u: dict = Depends(sesion_actual)):
    n = db.fila("SELECT * FROM documentacion_notas WHERE id = ? AND slug = ?", (id_, slug))
    if not n:
        raise HTTPException(404, "Esa nota no existe.")
    if not es_admin(u) and n["usuario_id"] != u["id"]:
        raise HTTPException(403, "Solo puede borrarla quien la escribió o el administrador.")
    with db.tx() as con:
        con.execute("DELETE FROM documentacion_notas WHERE id = ?", (id_,))
    return _notas(slug)


@router.get("/{slug}/pdf")
def descargar(slug: str, _: dict = Depends(sesion_actual)):
    doc = dict(_uno(slug), notas=_notas(slug))
    datos = documentacion_pdf.generar(doc)
    return Response(content=datos, media_type="application/pdf",
                    headers={"Content-Disposition":
                             'attachment; filename="%s.pdf"' % doc["slug"]})

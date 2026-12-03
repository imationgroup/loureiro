"""Parte de trabajo de Velvet International, en su propio impreso.

Como el certificado CIE (ver cie_pdf.py): no se dibuja un parte parecido, se
escribe encima del impreso de Velvet (plantillas/parte-velvet.pdf), que es una
página escaneada de 576 × 792 puntos. Solo el administrador lo usa, desde
Partes de horas → Velvet: los partes se guardan (tabla partes_velvet) para
editarlos cuando haga falta, con la firma del cliente y la del operario
(dibujadas en el panel) y fotos. El PDF lleva las firmas en sus recuadros y
las fotos en hojas añadidas detrás del parte.

Las coordenadas salen de medir las líneas del impreso (los píxeles oscuros de
la página renderizada). Aquí se escriben como se miden en pantalla, desde
arriba; `_y` las pasa al origen de abajo que usa el PDF.
"""

import io
import json
import os
import re
import unicodedata
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfgen import canvas

from . import db
from .auth import exigir_admin, sesion_actual
from .visitas import FotoNueva, MAX_FOTO, MAX_MINIATURA, _decodificar, _tipo_imagen

router = APIRouter(prefix="/api/admin/velvet", tags=["velvet"])

PLANTILLA = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                         "plantillas", "parte-velvet.pdf")
ALTO_PAGINA = 792
LETRA = "Helvetica"
DERECHA = 545            # donde acaban todas las líneas del impreso

# Las dos líneas de arriba: (y de la línea, x donde empieza a escribirse).
CLIENTE = (176, 90)
DIRECCION = (208, 106)

# La tabla: el hueco de las filas y las columnas (x0, x1).
TABLA_ARRIBA, TABLA_ABAJO = 266.5, 328.5
COLUMNAS = {"fecha": (29.5, 97), "operarios": (98.5, 287.5),
            "entrada": (288.5, 421.5), "salida": (422.5, 546)}
MAX_FILAS = 3

# Cada bloque de texto: sus renglones, (y de la línea, x donde empieza). El
# primero va detrás del rótulo; los demás, de margen a margen.
RENGLONES = {
    "trabajos": [(375, 155), (396.5, 31), (418, 31), (439, 31)],
    "materiales": [(467, 158), (488.5, 31), (510, 31), (531, 31)],
    "observaciones": [(559, 185), (579.5, 31), (601, 31), (622, 31)],
}

# Los recuadros de las firmas (x0, arriba, x1, abajo).
FIRMAS = {"firma_cliente": (29, 663.5, 287.5, 760.5), "firma_operario": (288.5, 663.5, 546.5, 760.5)}
MAX_FIRMA = 400 * 1024
MAX_FOTOS = 30


class Fila(BaseModel):
    fecha: str = Field(default="", max_length=10)
    # Cuántos operarios fueron: un número, no sus nombres.
    operarios: str = Field(default="", max_length=4)
    entrada: str = Field(default="", max_length=5)
    salida: str = Field(default="", max_length=5)


class Parte(BaseModel):
    cliente: str = Field(default="", max_length=200)
    direccion: str = Field(default="", max_length=300)
    filas: list[Fila] = Field(default_factory=list, max_length=MAX_FILAS)
    trabajos: str = Field(default="", max_length=3000)
    materiales: str = Field(default="", max_length=3000)
    observaciones: str = Field(default="", max_length=3000)


class ParteGuardado(Parte):
    obra_id: int | None = None
    # Data URL PNG del lienzo; None = sin firma (o se ha borrado).
    firma_cliente: str | None = Field(default=None, max_length=MAX_FIRMA * 4 // 3 + 200)
    firma_operario: str | None = Field(default=None, max_length=MAX_FIRMA * 4 // 3 + 200)


def _y(desde_arriba: float) -> float:
    return ALTO_PAGINA - desde_arriba


def _fecha(valor: str) -> str:
    """2026-12-03 → 03/12/2026, como se pone a mano."""
    v = (valor or "").strip()
    return f"{v[8:10]}/{v[5:7]}/{v[:4]}" if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) else v


def _linea(c, texto: str, y_linea: float, x0: float, x1: float = DERECHA, tamano: float = 11):
    """Un dato sobre una línea del impreso, encogiendo la letra si no cabe."""
    texto = (texto or "").strip()
    if not texto:
        return
    while tamano > 7 and c.stringWidth(texto, LETRA, tamano) > x1 - x0:
        tamano -= 0.5
    while texto and c.stringWidth(texto, LETRA, tamano) > x1 - x0:
        texto = texto[:-1]
    c.setFont(LETRA, tamano)
    c.drawString(x0, _y(y_linea - 3), texto)


def _celda(c, texto: str, x0: float, x1: float, arriba: float, abajo: float):
    """Un dato centrado en su casilla de la tabla; si es largo (varios
    operarios), en varias líneas y con la letra más pequeña si hace falta."""
    texto = (texto or "").strip()
    if not texto:
        return
    ancho, alto = x1 - x0 - 6, abajo - arriba - 2
    tamano = 10.5
    while True:
        lineas = simpleSplit(texto, LETRA, tamano, ancho)
        if len(lineas) * tamano * 1.15 <= alto or tamano <= 6:
            break
        tamano -= 0.5
    paso = tamano * 1.15
    lineas = lineas[:max(1, int(alto // paso))]
    c.setFont(LETRA, tamano)
    y = arriba + (abajo - arriba - len(lineas) * paso) / 2 + tamano * 0.85
    for linea in lineas:
        c.drawCentredString((x0 + x1) / 2, _y(y), linea)
        y += paso


def _repartir(c, texto: str, anchos: list[float], tamano: float) -> list[str] | None:
    """Reparte el texto en renglones de esos anchos. None si no cabe."""
    salida: list[str] = []
    for parrafo in texto.splitlines() or [""]:
        palabras = parrafo.split()
        if not palabras:
            salida.append("")
            continue
        actual = ""
        for p in palabras:
            if len(salida) >= len(anchos):
                return None
            prueba = (actual + " " + p).strip()
            if c.stringWidth(prueba, LETRA, tamano) <= anchos[len(salida)]:
                actual = prueba
            elif actual:
                salida.append(actual)
                actual = p
                if len(salida) >= len(anchos):
                    return None
            else:
                return None     # una palabra que no cabe ni sola
        salida.append(actual)
    while salida and not salida[-1]:
        salida.pop()
    return salida if len(salida) <= len(anchos) else None


def _bloque(c, texto: str, renglones: list[tuple[float, float]]):
    """Trabajos, materiales u observaciones sobre sus renglones.

    Primero uno por renglón, bajando la letra hasta 7 puntos. Si aun así no
    cabe, dos por renglón (uno encima de cada línea y otro entre medias), y
    lo que no quepa ni así se corta con «…».
    """
    texto = (texto or "").strip()
    if not texto:
        return
    sitios = [(y - 3, x) for y, x in renglones]
    for tamano in (11, 10.5, 10, 9.5, 9, 8.5, 8, 7.5, 7):
        lineas = _repartir(c, texto, [DERECHA - x for _, x in sitios], tamano)
        if lineas is not None:
            break
    else:
        # Dos por renglón: el intermedio, entre una línea y la anterior. El
        # primero no lleva, que encima tiene el rótulo.
        sitios = [(renglones[0][0] - 3, renglones[0][1])]
        for y, x in renglones[1:]:
            sitios += [(y - 12, x), (y - 2.5, x)]
        tamano = 7
        lineas = _repartir(c, texto, [DERECHA - x for _, x in sitios], tamano)
        if lineas is None:
            lineas = []
            for parrafo in texto.splitlines():
                lineas += simpleSplit(parrafo, LETRA, tamano, DERECHA - 31) or [""]
            lineas = lineas[:len(sitios)]
            ultima = lineas[-1] if lineas else ""
            while ultima and c.stringWidth(ultima + " …", LETRA, tamano) > DERECHA - sitios[len(lineas) - 1][1]:
                ultima = ultima[:-1]
            if lineas:
                lineas[-1] = ultima.rstrip() + " …"
    c.setFont(LETRA, tamano)
    for (y, x), linea in zip(sitios, lineas):
        c.drawString(x, _y(y), linea)


def _imagen(c, datos: bytes, x0: float, arriba: float, x1: float, abajo: float, margen: float = 6):
    """Una imagen (firma o foto) dentro de un recuadro, sin deformarla."""
    img = ImageReader(io.BytesIO(datos))
    iw, ih = img.getSize()
    ancho, alto = x1 - x0 - 2 * margen, abajo - arriba - 2 * margen
    escala = min(ancho / iw, alto / ih)
    w, h = iw * escala, ih * escala
    x = x0 + margen + (ancho - w) / 2
    y = arriba + margen + (alto - h) / 2
    c.drawImage(img, x, _y(y + h), w, h, mask="auto")


def _bytes_firma(valor: str | None) -> bytes | None:
    if not valor:
        return None
    try:
        return _decodificar(valor, MAX_FIRMA, "firma")[0]
    except HTTPException:
        return None


def _hojas_de_fotos(c, fotos: list[bytes], cabecera: str):
    """Las fotos, dos por hoja y del tamaño del parte, detrás de él."""
    for i in range(0, len(fotos), 2):
        c.showPage()
        c.setFont("Helvetica-Bold", 13)
        c.drawString(36, _y(48), "Fotos del parte de trabajo")
        c.setFont(LETRA, 9.5)
        c.drawString(36, _y(63), cabecera)
        c.drawRightString(540, _y(63), f"Hoja {i // 2 + 1} de {(len(fotos) + 1) // 2}")
        for j, datos in enumerate(fotos[i:i + 2]):
            arriba = 80 + j * 352
            try:
                _imagen(c, datos, 36, arriba, 540, arriba + 340, margen=0)
            except Exception:
                c.drawString(36, _y(arriba + 20), "(esta foto no se ha podido poner)")


def generar(p: Parte, firmas: dict | None = None, fotos: list[bytes] | None = None) -> bytes:
    import pypdf

    plantilla = pypdf.PdfReader(PLANTILLA)
    pagina = plantilla.pages[0]
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=(float(pagina.mediabox.width), float(pagina.mediabox.height)))

    _linea(c, p.cliente, *CLIENTE)
    _linea(c, p.direccion, *DIRECCION)

    filas = [f for f in p.filas if any((f.fecha, f.operarios.strip(), f.entrada, f.salida))][:MAX_FILAS]
    if filas:
        alto = (TABLA_ABAJO - TABLA_ARRIBA) / len(filas)
        for i, f in enumerate(filas):
            arriba = TABLA_ARRIBA + i * alto
            for campo, valor in (("fecha", _fecha(f.fecha)), ("operarios", f.operarios),
                                 ("entrada", f.entrada), ("salida", f.salida)):
                _celda(c, valor, *COLUMNAS[campo], arriba, arriba + alto)
            # Varias filas: una raya fina entre ellas, como en un parte a mano.
            if i:
                c.setLineWidth(0.4)
                c.setStrokeGray(0.55)
                c.line(COLUMNAS["fecha"][0], _y(arriba), COLUMNAS["salida"][1], _y(arriba))

    for campo, renglones in RENGLONES.items():
        _bloque(c, getattr(p, campo), renglones)

    for campo, caja in FIRMAS.items():
        datos = (firmas or {}).get(campo)
        if datos:
            _imagen(c, datos, *caja)

    if fotos:
        dia = next((_fecha(f.fecha) for f in p.filas if f.fecha), "")
        _hojas_de_fotos(c, fotos, " · ".join(x for x in (p.cliente.strip(), p.direccion.strip(), dia) if x))

    c.save()
    buffer.seek(0)
    encima = pypdf.PdfReader(buffer)
    pagina.merge_page(encima.pages[0])
    salida = pypdf.PdfWriter()
    salida.add_page(pagina)
    for hoja in encima.pages[1:]:
        salida.add_page(hoja)
    fuera = io.BytesIO()
    salida.write(fuera)
    return fuera.getvalue()


def nombre_fichero(p: Parte) -> str:
    dia = next((f.fecha for f in p.filas if f.fecha), "") or date.today().isoformat()
    # Solo ASCII: la cabecera HTTP no admite cualquier carácter.
    llano = unicodedata.normalize("NFKD", p.cliente or "").encode("ascii", "ignore").decode()
    cliente = re.sub(r"[^A-Za-z0-9]+", "-", llano).strip("-")[:40]
    return "parte-velvet-" + dia + ("-" + cliente if cliente else "") + ".pdf"


# ═══ Partes guardados ════════════════════════════════════════════════════

COLUMNAS_GUARDADAS = ("obra_id", "cliente", "direccion", "filas", "trabajos", "materiales",
                      "observaciones", "firma_cliente", "firma_operario")


def _fila_bd(p: ParteGuardado) -> dict:
    """Lo que se guarda: las firmas comprobadas (PNG/JPEG de verdad) y los
    días que tienen algo, en JSON."""
    for campo in ("firma_cliente", "firma_operario"):
        valor = getattr(p, campo)
        if valor:
            _decodificar(valor, MAX_FIRMA, "firma")
    if p.obra_id is not None and not db.escalar("SELECT COUNT(*) FROM obras WHERE id = ?", (p.obra_id,)):
        raise HTTPException(422, "Esa obra ya no existe.")
    filas = [f.model_dump() for f in p.filas if any((f.fecha, f.operarios.strip(), f.entrada, f.salida))]
    d = {c: getattr(p, c) for c in COLUMNAS_GUARDADAS if c != "filas"}
    d["filas"] = json.dumps(filas, ensure_ascii=False)
    return d


def _parte(id_: int) -> dict:
    r = db.fila("SELECT * FROM partes_velvet WHERE id = ?", (id_,))
    if not r:
        raise HTTPException(404, "Ese parte ya no existe.")
    try:
        r["filas"] = json.loads(r["filas"] or "[]")
    except ValueError:
        r["filas"] = []
    r["fotos"] = [x["id"] for x in db.filas(
        "SELECT id FROM parte_velvet_fotos WHERE parte_id = ? ORDER BY id", (id_,))]
    return r


@router.get("")
def listar(u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    filas = db.filas("""
        SELECT p.id, p.cliente, p.direccion, p.filas, p.obra_id, o.titulo AS obra, p.actualizado,
               p.firma_cliente IS NOT NULL AND p.firma_cliente != '' AS firmado_cliente,
               p.firma_operario IS NOT NULL AND p.firma_operario != '' AS firmado_operario,
               (SELECT COUNT(*) FROM parte_velvet_fotos f WHERE f.parte_id = p.id) AS n_fotos
        FROM partes_velvet p LEFT JOIN obras o ON o.id = p.obra_id
        ORDER BY p.id DESC""")
    for f in filas:
        try:
            dias = json.loads(f.pop("filas") or "[]")
        except ValueError:
            dias = []
        f["fecha"] = next((d.get("fecha") for d in dias if d.get("fecha")), None)
        f["firmado_cliente"], f["firmado_operario"] = bool(f["firmado_cliente"]), bool(f["firmado_operario"])
    return filas


@router.get("/{id_}")
def ver(id_: int, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    return _parte(id_)


@router.post("", status_code=201)
def crear(p: ParteGuardado, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    d = _fila_bd(p)
    d["usuario_id"] = u["id"]
    with db.tx() as con:
        nuevo = con.execute("INSERT INTO partes_velvet (%s) VALUES (%s)"
                            % (", ".join(d), ", ".join("?" * len(d))), tuple(d.values())).lastrowid
    return _parte(nuevo)


@router.put("/{id_}")
def actualizar(id_: int, p: ParteGuardado, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    _parte(id_)
    d = _fila_bd(p)
    with db.tx() as con:
        con.execute("UPDATE partes_velvet SET %s, actualizado = datetime('now') WHERE id = ?"
                    % ", ".join(f"{k} = ?" for k in d), (*d.values(), id_))
    return _parte(id_)


@router.delete("/{id_}")
def borrar(id_: int, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    _parte(id_)
    with db.tx() as con:
        con.execute("DELETE FROM parte_velvet_fotos WHERE parte_id = ?", (id_,))
        con.execute("DELETE FROM partes_velvet WHERE id = ?", (id_,))
    return {"ok": True}


@router.get("/{id_}/pdf")
def descargar(id_: int, u: dict = Depends(sesion_actual)):
    """El parte en el impreso de Velvet, con sus firmas y sus fotos."""
    exigir_admin(u)
    r = _parte(id_)
    p = Parte(cliente=r["cliente"] or "", direccion=r["direccion"] or "",
              filas=[Fila(**{k: str(f.get(k) or "") for k in ("fecha", "operarios", "entrada", "salida")})
                     for f in r["filas"][:MAX_FILAS]],
              trabajos=r["trabajos"] or "", materiales=r["materiales"] or "",
              observaciones=r["observaciones"] or "")
    firmas = {c: _bytes_firma(r[c]) for c in FIRMAS}
    fotos = [bytes(x["datos"]) for x in db.filas(
        "SELECT datos FROM parte_velvet_fotos WHERE parte_id = ? ORDER BY id", (id_,))]
    return Response(content=generar(p, firmas, fotos), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{nombre_fichero(p)}"'})


# ── Fotos ──

@router.post("/{id_}/fotos", status_code=201)
def subir_foto(id_: int, foto: FotoNueva, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    _parte(id_)
    if db.escalar("SELECT COUNT(*) FROM parte_velvet_fotos WHERE parte_id = ?", (id_,)) >= MAX_FOTOS:
        raise HTTPException(409, f"Un parte admite hasta {MAX_FOTOS} fotos.")
    datos, tipo = _decodificar(foto.imagen, MAX_FOTO, "foto")
    mini = _decodificar(foto.miniatura, MAX_MINIATURA, "miniatura")[0] if foto.miniatura else None
    with db.tx() as con:
        nuevo = con.execute("INSERT INTO parte_velvet_fotos (parte_id, tipo, datos, miniatura) "
                            "VALUES (?,?,?,?)", (id_, tipo, datos, mini)).lastrowid
    return {"id": nuevo}


@router.get("/{id_}/fotos/{foto_id}")
def ver_foto(id_: int, foto_id: int, mini: bool = False, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    f = db.fila("SELECT tipo, datos, miniatura FROM parte_velvet_fotos WHERE id = ? AND parte_id = ?",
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


@router.delete("/{id_}/fotos/{foto_id}")
def borrar_foto(id_: int, foto_id: int, u: dict = Depends(sesion_actual)):
    exigir_admin(u)
    with db.tx() as con:
        cur = con.execute("DELETE FROM parte_velvet_fotos WHERE id = ? AND parte_id = ?", (foto_id, id_))
        if cur.rowcount == 0:
            raise HTTPException(404, "No encontrado")
    return {"ok": True}

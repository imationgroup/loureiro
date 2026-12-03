"""Parte de trabajo de Velvet International, en su propio impreso.

Como el certificado CIE (ver cie_pdf.py): no se dibuja un parte parecido, se
escribe encima del impreso de Velvet (plantillas/parte-velvet.pdf), que es una
página escaneada de 576 × 792 puntos. Solo el administrador lo usa: rellena el
formulario de Partes de horas → Velvet y se descarga el PDF. No se guarda nada.

Las coordenadas salen de medir las líneas del impreso (los píxeles oscuros de
la página renderizada). Aquí se escriben como se miden en pantalla, desde
arriba; `_y` las pasa al origen de abajo que usa el PDF.
"""

import io
import os
import re
import unicodedata
from datetime import date

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

from .auth import exigir_admin, sesion_actual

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


class Fila(BaseModel):
    fecha: str = Field(default="", max_length=10)
    operarios: str = Field(default="", max_length=300)
    entrada: str = Field(default="", max_length=5)
    salida: str = Field(default="", max_length=5)


class Parte(BaseModel):
    cliente: str = Field(default="", max_length=200)
    direccion: str = Field(default="", max_length=300)
    filas: list[Fila] = Field(default_factory=list, max_length=MAX_FILAS)
    trabajos: str = Field(default="", max_length=3000)
    materiales: str = Field(default="", max_length=3000)
    observaciones: str = Field(default="", max_length=3000)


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


def generar(p: Parte) -> bytes:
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

    c.save()
    buffer.seek(0)
    pagina.merge_page(pypdf.PdfReader(buffer).pages[0])
    salida = pypdf.PdfWriter()
    salida.add_page(pagina)
    fuera = io.BytesIO()
    salida.write(fuera)
    return fuera.getvalue()


def nombre_fichero(p: Parte) -> str:
    dia = next((f.fecha for f in p.filas if f.fecha), "") or date.today().isoformat()
    # Solo ASCII: la cabecera HTTP no admite cualquier carácter.
    llano = unicodedata.normalize("NFKD", p.cliente or "").encode("ascii", "ignore").decode()
    cliente = re.sub(r"[^A-Za-z0-9]+", "-", llano).strip("-")[:40]
    return "parte-velvet-" + dia + ("-" + cliente if cliente else "") + ".pdf"


@router.post("/pdf")
def descargar(p: Parte, u: dict = Depends(sesion_actual)):
    """El parte de Velvet relleno con lo del formulario. Solo el administrador."""
    exigir_admin(u)
    return Response(content=generar(p), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{nombre_fichero(p)}"'})

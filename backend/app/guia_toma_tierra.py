"""Guía: instalación de una toma de tierra.

De momento es el vídeo de referencia que ha elegido el equipo; lo que se vaya
aprendiendo en obra se apunta en las notas del documento (ver
documentacion.py), que cualquiera del equipo puede añadir.

Mismo formato que guia_pruebas_cuadro.py: los bloques los pinta el panel y
los imprime el PDF.
"""

VIDEO = "https://www.youtube.com/watch?v=DwZTDwHlbKw"

SECCIONES = [
    {
        "titulo": "Vídeo",
        "bloques": [
            {"tipo": "video", "url": VIDEO,
             "texto": "Vídeo de referencia para la instalación de la toma de tierra."},
        ],
    },
]

DOCUMENTO = {
    "slug": "instalacion-toma-tierra",
    "titulo": "Instalación toma de tierra",
    "subtitulo": "Vídeo de referencia y notas del equipo",
    "resumen": "Cómo se instala una toma de tierra: el vídeo de referencia y las notas que "
               "vaya añadiendo el equipo.",
    "actualizado": "2026-12-03",
    "secciones": SECCIONES,
    "fuentes": [],
}

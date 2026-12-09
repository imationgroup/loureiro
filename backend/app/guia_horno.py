"""Guía: un horno que hace saltar el diferencial.

Es procedimiento de taller de Loureiro Soluciones (dictado por el equipo el
2026-12-02), no reglamento: por eso las pruebas no citan norma y el documento
no lleva lista de fuentes. Lo único que se calcula aquí es la tabla de
resistencias, que sale de la ley de Ohm (R = V² / P a 230 V).

Mismo formato que guia_pruebas_cuadro.py: los bloques los pinta el panel y
los imprime el PDF.
"""

TALLER = "Procedimiento de taller de Loureiro Soluciones."

EQUIPO = [
    ("Polímetro (multímetro)", "Continuidad y resistencia en ohmios de las resistencias del horno."),
    ("Destornilladores", "Para quitar la tapa trasera del horno."),
]


def _prueba(numero, titulo, mide, pasos, criterio, aviso=None, limite=None):
    return {"tipo": "prueba", "numero": numero, "titulo": titulo, "mide": mide,
            "pasos": pasos, "criterio": criterio, "fuente": TALLER,
            "aviso": aviso, "limite": limite}


def _ohmios(vatios: int) -> str:
    return ("%.1f Ω" % (230 ** 2 / vatios)).replace(".", ",")


SECCIONES = [
    {
        "titulo": "Qué suele pasar",
        "bloques": [
            {"tipo": "p", "texto":
                "Si al encender el horno **salta el diferencial**, lo más probable es una "
                "**derivación a tierra**: una resistencia del horno que se ha deteriorado y deja "
                "pasar corriente a la carcasa, que está conectada a tierra."},
            {"tipo": "p", "texto":
                "El orden de trabajo es de lo más rápido a lo más laborioso: primero el secado "
                "de humedad con la tierra desconectada (H1), y si no se arregla, abrir el horno y medir las resistencias "
                "(H2 y H3)."},
            {"tipo": "aviso", "texto":
                "Antes de abrir el horno o medir nada: **horno desenchufado o su automático "
                "bajado**, y comprobado con el polímetro que no hay tensión en sus bornes."},
        ],
    },
    {
        "titulo": "Las pruebas",
        "bloques": [
            _prueba(
                "H1", "Secado de humedad (prueba con la tierra)",
                "Si el diferencial salta por **humedad dentro del horno**. Se deja el horno "
                "encendido **30 minutos** sin la tierra para que el calor saque la humedad "
                "interna, y después se comprueba con la tierra bien conectada.",
                ["Trabajar con el **térmico del horno bajado**.",
                 "**Desconectar la tierra** del horno.",
                 "**Enchufar** el horno.",
                 "Dejar el horno **encendido (en ON)**, con el mando puesto.",
                 "**Subir el diferencial** (y el térmico) para darle corriente.",
                 "Dejarlo calentando **30 minutos**: el calor saca la humedad interna.",
                 "Pasado ese tiempo, bajar el térmico, volver a conectar la tierra **bien "
                 "apretada** y repetir el mismo orden: horno en ON y después subir el diferencial.",
                 "Comprobar si salta el diferencial con el horno bien conectado."],
                "**Si no salta, queda arreglado**, pero hay que avisar al cliente de que "
                "**puede volver a pasar**. Si vuelve a pasar, el horno necesita una revisión a "
                "fondo (pruebas H2 y H3).",
                aviso="**Por precaución, nunca se sube el diferencial y después se pone el horno "
                      "en ON**: primero el horno encendido y después se sube el diferencial. "
                      "Mientras la tierra está desconectada, **nadie toca la carcasa ni la puerta "
                      "del horno**: si hay una derivación, la carcasa queda en tensión y el "
                      "diferencial no salta hasta que alguien la toca. No se deja el horno solo "
                      "durante los 30 minutos y la tierra se vuelve a conectar siempre antes de "
                      "irse."),

            _prueba(
                "H2", "Derivación: resistencias contra tierra",
                "Si alguna resistencia del horno tiene la fase en contacto con la tierra "
                "(la carcasa).",
                ["Con el horno desenchufado, desmontar la **tapa de atrás**.",
                 "Poner el polímetro en continuidad.",
                 "Medir entre la **fase de cada resistencia** y la **tierra** (el borne de tierra "
                 "o la chapa del horno).",
                 "Repetir con todas las resistencias: la de arriba (grill), la de abajo y la "
                 "circular del ventilador, si la tiene."],
                "**No tiene que haber continuidad** (el polímetro no pita y marca OL). "
                "**Si hay continuidad, hay que cambiar esa resistencia.**",
                limite="El polímetro solo detecta una derivación franca. Una fuga pequeña que "
                       "solo aparece con el horno caliente o con humedad no se ve con él: si el "
                       "diferencial sigue saltando y H2 y H3 salen bien, hace falta un megóhmetro "
                       "o una revisión a fondo."),

            _prueba(
                "H3", "Estado de cada resistencia",
                "Si la resistencia está bien o está cortada o deteriorada.",
                ["Con el horno desenchufado y la tapa de atrás quitada.",
                 "Poner el polímetro en **ohmios (Ω)**.",
                 "Medir entre los dos bornes de la resistencia (**fase y neutro**).",
                 "Repetir con cada resistencia."],
                "Tiene que marcar **entre 20 y 50 Ω**. **Si no es así, hay que cambiar la "
                "resistencia.** Si marca OL (circuito abierto), está cortada.",
                aviso="Si la resistencia tiene la potencia en la etiqueta, la tabla de abajo "
                      "dice el valor exacto que debería dar. Una de 1.000 W da unos 53 Ω y una de "
                      "3.000 W unos 18 Ω: se salen un poco de 20–50 y son normales."),

            {"tipo": "tabla", "titulo": "Resistencia que debe marcar según su potencia (a 230 V)",
             "cabecera": ["Potencia de la resistencia", "Valor que debe marcar"],
             "filas": [["%s W" % format(w, ",").replace(",", "."), _ohmios(w)]
                       for w in (1000, 1200, 1500, 2000, 2500, 3000)]},
            {"tipo": "fuente", "texto": "Ley de Ohm: R = V² / P, con V = 230 V. Valor en frío; "
                                        "en caliente sube un poco."},
        ],
    },
    {
        "titulo": "Qué decirle al cliente",
        "bloques": [
            {"tipo": "lista", "puntos": [
                "Si se arregló con la prueba H1: que está funcionando, pero que **puede volver a "
                "pasar**, y que si pasa hay que revisar el horno a fondo.",
                "Si se cambió una resistencia: cuál era y por qué (derivación a tierra o "
                "resistencia cortada).",
                "Si todo mide bien y el diferencial sigue saltando: que el fallo puede estar en "
                "otra parte del horno o de la instalación, y que hace falta una revisión a fondo.",
            ]},
        ],
    },
]

DOCUMENTO = {
    "slug": "horno-salta-diferencial",
    "titulo": "Horno que hace saltar el diferencial",
    "subtitulo": "Pruebas para encontrar una derivación y comprobar las resistencias",
    "resumen": "Qué probar cuando un horno hace saltar el diferencial: el secado de humedad con "
               "la tierra desconectada, cómo buscar una derivación en las resistencias y cómo saber si una "
               "resistencia está bien.",
    "actualizado": "2026-12-09",
    "equipo": EQUIPO,
    "secciones": SECCIONES,
    "fuentes": [],
    "aviso": "Documento interno de Loureiro Soluciones. Es procedimiento de taller, no "
             "reglamento: ante cualquier duda, el horno se revisa a fondo.",
}

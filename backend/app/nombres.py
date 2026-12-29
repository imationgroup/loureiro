"""El nombre de las obras para los miembros del equipo.

Una obra se titula sola como su presupuesto: «P-2026-107 · Velvet
International · 1.234,56 €». El administrador lo ve así, pero un miembro no
puede ver ni el presupuesto ni el cliente (pedido el 2026-12-22): para él la
obra se llama «Obra 12 · Aire acondicionado · Rúa do Paseo 3, Ourense». Si al
título se le añadió algo a mano, se queda con eso: «Obra 12 · baño de arriba».

El título se copia a la cita de la obra, a las tareas y a los avisos, así que
no basta con cambiarlo en la lista de obras: main.py pasa por aquí todas las
respuestas JSON del panel, y los correos, avisos al móvil y calendarios llaman
a `tapar`. En la base se guarda siempre el título entero.
"""

import re

from . import db
from .auth import es_admin

# Campos de una respuesta donde puede ir el título de una obra. No se mira en
# todos: el nombre de un cliente en su propia ficha no hay que tocarlo.
CAMPOS = {"titulo", "obra", "cita_titulo", "detalle", "texto", "concepto", "cambios"}

# Lo presupuestado de una obra: un miembro no lo ve en ninguna parte (pedido el
# 2026-12-22). Los presupuestos en sí van con su módulo.
OCULTOS = {"importe_venta", "venta", "venta_con_iva", "venta_de"}

_NUMERO = r"(?:P-\d{4}-\d+|#\d+)"
_DINERO = r"-?\d[\d.]*(?:,\d{1,2})?\s*€"
# El título automático tal cual, para los textos viejos (el aviso de una cita
# de una obra que luego se renombró o se borró).
_AUTOMATICO = re.compile(rf"{_NUMERO}(?: · [^\n\"»]+?)? · {_DINERO}")
_SUELTO = re.compile(rf"\bP-\d{{4}}-\d+\b|{_DINERO}")
_COLA = re.compile(r"(?:\s+(?:de|del|para|en|a|y|con))+$", re.I)


def _limpio(titulo: str, numero: str | None, nombres: list[str]) -> str:
    """Lo que queda del título sin el presupuesto, el precio ni el cliente."""
    quedan = []
    for trozo in titulo.split(" · "):
        nuevo = "" if trozo.strip() == (numero or "").strip() else trozo
        if re.fullmatch(_NUMERO, nuevo.strip()):
            nuevo = ""
        nuevo = _SUELTO.sub("", nuevo)
        for n in nombres:
            nuevo = re.sub(rf"(?<!\w){re.escape(n)}(?!\w)", "", nuevo, flags=re.I)
        if nuevo != trozo:
            nuevo = re.sub(r"\(\s*\)", "", nuevo)
            nuevo = _COLA.sub("", re.sub(r"\s+", " ", nuevo).strip(" ·-–—,:;"))
        if nuevo.strip():
            quedan.append(nuevo.strip())
    return " · ".join(quedan)


def _nombres() -> dict[str, str]:
    """Título guardado → nombre para un miembro, solo de las obras en que cambia."""
    mapa = {}
    for o in db.filas("""
            SELECT o.id, o.titulo, o.direccion, o.numero AS portal, o.ciudad, p.numero, s.servicio,
                   TRIM(COALESCE(c.nombre, '') || ' ' || COALESCE(c.apellidos, '')) AS c1,
                   TRIM(COALESCE(cp.nombre, '') || ' ' || COALESCE(cp.apellidos, '')) AS c2,
                   TRIM(COALESCE(cf.nombre, '') || ' ' || COALESCE(cf.apellidos, '')) AS c3
            FROM obras o
            LEFT JOIN presupuestos p ON p.id = COALESCE(o.presupuesto_id,
                 (SELECT MAX(id) FROM presupuestos WHERE obra_id = o.id))
            LEFT JOIN solicitudes s ON s.id = p.solicitud_id
            LEFT JOIN clientes c ON c.id = o.cliente_id
            LEFT JOIN clientes cp ON cp.id = p.cliente_id
            LEFT JOIN clientes cf ON cf.id = COALESCE(o.cliente_final_id, p.cliente_final_id)
            ORDER BY o.id"""):
        titulo = o["titulo"] or ""
        clientes = sorted({n for n in (o["c1"], o["c2"], o["c3"]) if len(n) > 2}, key=len, reverse=True)
        # El automático se quita entero: el cliente pudo cambiar de nombre después.
        base = _AUTOMATICO.sub("", titulo)
        limpio = _limpio(base, o["numero"], clientes)
        if limpio == titulo.strip():
            continue
        if not limpio:
            calle = " ".join(x.strip() for x in (o["direccion"], o["portal"]) if x and x.strip())
            lugar = ", ".join(x for x in (calle, (o["ciudad"] or "").strip()) if x)
            servicio = _limpio(o["servicio"] or "", o["numero"], clientes)
            limpio = " · ".join(x for x in (f"Obra {o['id']}", servicio, lugar) if x)
        elif base != titulo:
            limpio = f"Obra {o['id']} · {limpio}"
        mapa[titulo] = limpio
    return mapa


def _tapador():
    mapa = _nombres()
    # El título entero, solo o dentro de un aviso («Cita nueva: Obra: …»).
    patron = re.compile(
        r'(?:^|(?<=: )|(?<= · )|(?<=«)|(?<="))(?:'
        + "|".join(re.escape(t) for t in sorted(mapa, key=len, reverse=True))
        + r')(?=$| · |»|")') if mapa else None

    def texto(s: str) -> str:
        if patron:
            s = patron.sub(lambda m: mapa[m.group(0)], s)
        # La cita de la obra es «Obra: <título>»: que no quede «Obra: Obra 12».
        return _AUTOMATICO.sub("Obra", s).replace("Obra: Obra", "Obra")
    return texto


def tapar(u: dict, datos):
    """Los mismos datos con las obras llamadas como las ve `u` y sin lo
    presupuestado. Al administrador no se le cambia nada."""
    if es_admin(u):
        return datos
    texto = _tapador()

    def pasar(x, campo=None):
        if isinstance(x, dict):
            return {k: pasar(v, k) for k, v in x.items() if k not in OCULTOS}
        if isinstance(x, list):
            return [pasar(v, campo) for v in x]
        return texto(x) if isinstance(x, str) and campo in CAMPOS else x
    return pasar(datos)


def destapar(u: dict, datos: dict, existente: dict) -> None:
    """Al guardar un miembro, el formulario devuelve el nombre que él ve. Se
    vuelve a poner el de verdad, para no perderlo; si le añadió algo, se
    conserva detrás."""
    if es_admin(u):
        return
    texto = _tapador()
    for campo in CAMPOS & datos.keys():
        real, nuevo = existente.get(campo), datos[campo]
        if not isinstance(real, str) or not isinstance(nuevo, str):
            continue
        visto = texto(real)
        if visto != real and visto and visto in nuevo:
            datos[campo] = nuevo.replace(visto, real, 1)

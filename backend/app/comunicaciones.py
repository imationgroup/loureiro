"""Los correos que manda el panel, para poder verlos (Equipo → Comunicaciones).

Todo sale por main.send_email, que apunta aquí cada correo con lo que decía y
si salió o no. Solo lo ve el administrador y se borra solo a los 90 días,
como los accesos.

Los enlaces de un solo uso (crear la contraseña, firmar un presupuesto) no se
guardan: quien tuviera la copia podría entrar o firmar por otra persona.
"""

import logging
import re
import sqlite3
from datetime import datetime, timedelta, timezone

from . import db

log = logging.getLogger("loureiro-comunicaciones")

DIAS_HISTORIAL = 90
MAX_LISTA = 1000
FORMATO = "%Y-%m-%d %H:%M:%S"      # el de datetime('now') de SQLite, en UTC
_SECRETO = re.compile(r"(#clave=|/firmar/#)[A-Za-z0-9_\-]+")


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


def _sin_secretos(texto: str | None) -> str | None:
    return _SECRETO.sub(r"\1oculto", texto) if texto else texto


def limpiar():
    limite = (_ahora() - timedelta(days=DIAS_HISTORIAL)).strftime(FORMATO)
    with db.tx() as con:
        con.execute("DELETE FROM comunicaciones WHERE momento < ?", (limite,))


def registrar(para, asunto: str, texto: str, html: str | None, enviado: bool,
              adjuntos: list[str] | None = None, momento: str | None = None,
              nota: str | None = None):
    """Un error aquí no puede dejar un correo sin mandar."""
    try:
        with db.tx() as con:
            con.execute(
                """INSERT INTO comunicaciones (para, asunto, texto, html, adjuntos, enviado, momento, nota)
                   VALUES (?,?,?,?,?,?,?,?)""",
                (para if isinstance(para, str) else ", ".join(para), asunto, _sin_secretos(texto),
                 _sin_secretos(html), ", ".join(adjuntos or []) or None, 1 if enviado else 0,
                 momento or _ahora().strftime(FORMATO), nota))
        limpiar()
    except sqlite3.Error:
        log.exception("no se ha podido apuntar el correo")


_NOMBRE = "(SELECT nombre FROM usuarios WHERE email = c.para COLLATE NOCASE) AS nombre"


def listar() -> dict:
    limpiar()
    filas = db.filas(f"""
        SELECT c.id, c.para, c.asunto, c.adjuntos, c.enviado, c.momento, c.nota, {_NOMBRE}
        FROM comunicaciones c ORDER BY c.momento DESC, c.id DESC LIMIT ?""", (MAX_LISTA,))
    return {"dias": DIAS_HISTORIAL, "tope": MAX_LISTA, "correos": filas}


def ver(id_: int) -> dict | None:
    return db.fila(f"SELECT c.*, {_NOMBRE} FROM comunicaciones c WHERE c.id = ?", (id_,))

"""Historial de accesos al panel: quién entra y cuándo.

Se apunta cada inicio de sesión, cada intento fallido y cada contraseña nueva
(que también abre sesión). «Ver como» no se apunta: no es un acceso de esa
persona. Aparte, `usuarios.ultima_actividad` dice cuándo se usó el panel por
última vez, porque una sesión recordada dura semanas sin volver a entrar.

Ni la IP ni el aparato se guardan (pedido el 2026-12-22). Solo lo ve el
administrador y se borra solo a los 90 días.
"""

import logging
import re
import sqlite3
from datetime import datetime, timedelta, timezone

from . import db

log = logging.getLogger("loureiro-accesos")

DIAS_HISTORIAL = 90
MAX_LISTA = 1000
# La última actividad se escribe como mucho una vez cada tanto: si no, cada
# clic en el panel sería una escritura en la base.
MINUTOS_ACTIVIDAD = 5
# Lo que el panel pide él solo cada minuto, aunque nadie lo esté mirando.
RUTAS_AUTOMATICAS = ("/api/admin/notificaciones",)

FORMATO = "%Y-%m-%d %H:%M:%S"      # el de datetime('now') de SQLite, en UTC


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


def limpiar():
    """Borra lo que pasa de 90 días."""
    limite = (_ahora() - timedelta(days=DIAS_HISTORIAL)).strftime(FORMATO)
    with db.tx() as con:
        con.execute("DELETE FROM accesos WHERE momento < ?", (limite,))


def registrar(resultado: str, email: str, usuario: dict | None = None):
    """resultado: ok | fallo | clave. Un error aquí no deja a nadie sin entrar."""
    email = (email or "").strip().lower()[:200]
    # Hay quien escribe la contraseña en la casilla del correo: eso no se guarda.
    if not usuario and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        email = ""
    try:
        with db.tx() as con:
            con.execute(
                "INSERT INTO accesos (usuario_id, email, resultado, momento) VALUES (?,?,?,?)",
                (usuario["id"] if usuario else None, email, resultado, _ahora().strftime(FORMATO)))
        limpiar()
    except sqlite3.Error:
        log.exception("no se ha podido apuntar el acceso")


def anotar_actividad(u: dict, ruta: str):
    if ruta in RUTAS_AUTOMATICAS:
        return
    ahora = _ahora()
    if (u.get("ultima_actividad") or "") > (ahora - timedelta(minutes=MINUTOS_ACTIVIDAD)).strftime(FORMATO):
        return
    try:
        with db.tx() as con:
            con.execute("UPDATE usuarios SET ultima_actividad = ? WHERE id = ?",
                        (ahora.strftime(FORMATO), u["id"]))
    except sqlite3.Error:
        log.exception("no se ha podido apuntar la actividad")


def listar() -> dict:
    limpiar()
    filas = db.filas("""
        SELECT a.id, a.usuario_id, a.email, a.resultado, a.momento, u.nombre
        FROM accesos a LEFT JOIN usuarios u ON u.id = a.usuario_id
        ORDER BY a.id DESC LIMIT ?""", (MAX_LISTA,))
    return {"dias": DIAS_HISTORIAL, "tope": MAX_LISTA, "accesos": filas}

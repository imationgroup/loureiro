"""Base de datos del panel de gestión.

SQLite con la librería estándar, sin ORM. A la escala de una empresa de
reformas —un puñado de obras abiertas y unos miles de apuntes al año—
sobra de largo, el fichero se copia de una pieza para hacer copia de
seguridad y no añade otro servicio que mantener en el VPS.

El fichero vive en un volumen de Docker (ver docker-compose.yml), no
dentro del repo: el despliegue hace `git reset --hard` y no debe poder
llevarse los datos por delante.
"""

import logging
import os
import sqlite3
import threading
from contextlib import contextmanager

from .empresa import EMPRESA

RUTA_DB = os.getenv("DB_PATH", "/data/loureiro.db")

_local = threading.local()


def conexion() -> sqlite3.Connection:
    """Una conexión por hilo. SQLite no permite compartirlas entre hilos."""
    if getattr(_local, "con", None) is None:
        os.makedirs(os.path.dirname(RUTA_DB), exist_ok=True)
        con = sqlite3.connect(RUTA_DB, check_same_thread=False)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        # WAL: permite leer mientras se escribe, y aguanta mejor un corte.
        con.execute("PRAGMA journal_mode = WAL")
        _local.con = con
    return _local.con


@contextmanager
def tx():
    """Transacción: confirma al salir bien, deshace si algo revienta."""
    con = conexion()
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise


ESQUEMA = """
-- ── Sesiones del panel ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sesiones (
  token       TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  creada      TEXT NOT NULL,
  expira      TEXT NOT NULL
);

-- Historial de accesos al panel (ver accesos.py). Se borra a los 90 días.
CREATE TABLE IF NOT EXISTS accesos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  email       TEXT NOT NULL DEFAULT '',            -- el que se escribió al entrar
  resultado   TEXT NOT NULL,                       -- ok|fallo|clave
  momento     TEXT NOT NULL                        -- UTC
);
CREATE INDEX IF NOT EXISTS idx_accesos_momento ON accesos(momento);

-- Copia de los correos que manda el panel (ver comunicaciones.py). 90 días.
CREATE TABLE IF NOT EXISTS comunicaciones (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  para        TEXT NOT NULL,
  asunto      TEXT NOT NULL,
  texto       TEXT,
  html        TEXT,
  adjuntos    TEXT,                                -- solo los nombres
  enviado     INTEGER NOT NULL DEFAULT 0,          -- 0: falló o no hay SMTP
  momento     TEXT NOT NULL,                       -- UTC
  nota        TEXT
);
CREATE INDEX IF NOT EXISTS idx_comunicaciones_momento ON comunicaciones(momento);

-- ── Clientes ─────────────────────────────────────────────────────────
-- Las empresas con las que se trabaja (ver sociedades.py). La 1 es la de siempre.
CREATE TABLE IF NOT EXISTS sociedades (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre        TEXT NOT NULL,             -- razón social
  marca         TEXT,
  nif           TEXT,                      -- vacío en la 1: el del .env
  direccion     TEXT,
  telefono      TEXT,
  email         TEXT,
  web           TEXT,
  prefijo       TEXT,                      -- delante de sus números: «B» → B-F-2026-001
  pie_factura   TEXT,                      -- mención legal en sus facturas (exención…)
  iva_defecto   REAL NOT NULL DEFAULT 21,  -- el que se propone en sus líneas; 0 = no lleva
  opera_con_iva INTEGER NOT NULL DEFAULT 1,
  presupuestos_con_iva INTEGER NOT NULL DEFAULT 1,
  irpf_activo   INTEGER NOT NULL DEFAULT 1,
  irpf_pct      REAL NOT NULL DEFAULT 0,
  activa        INTEGER NOT NULL DEFAULT 1,
  creado        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clientes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre      TEXT NOT NULL,     -- el de pila, o la razón social
  apellidos   TEXT,
  nif         TEXT,
  email       TEXT,
  telefono    TEXT,
  direccion   TEXT,              -- la calle, sin el número
  numero      TEXT,              -- número de la vía («12», «s/n»)
  piso        TEXT,              -- piso y puerta («3º B»)
  cp          TEXT,
  ciudad      TEXT,              -- la población: puede ser una aldea
  ayuntamiento TEXT,             -- el concello al que pertenece
  provincia   TEXT DEFAULT 'Ourense',
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Profesionales ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS profesionales (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre      TEXT NOT NULL,
  categoria   TEXT NOT NULL,
  telefono    TEXT,
  email       TEXT,
  nif         TEXT,
  ciudades    TEXT,               -- ciudades donde opera, separadas por coma
  provincia   TEXT DEFAULT 'Ourense',
  tarifa_hora REAL,
  autonomo    INTEGER NOT NULL DEFAULT 1,
  activo      INTEGER NOT NULL DEFAULT 1,
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Proveedores ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS proveedores (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre      TEXT NOT NULL,
  nif         TEXT,
  telefono    TEXT,
  email       TEXT,
  categoria   TEXT,
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Obras ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS obras (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo            TEXT UNIQUE,
  titulo            TEXT NOT NULL,
  cliente_id        INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  direccion         TEXT,
  numero            TEXT,
  piso              TEXT,
  cp                TEXT,
  ciudad            TEXT,
  ayuntamiento      TEXT,
  provincia         TEXT DEFAULT 'Ourense',
  estado            TEXT NOT NULL DEFAULT 'presupuesto',
  fecha_inicio      TEXT,
  fecha_fin_prevista TEXT,
  fecha_fin_real    TEXT,
  importe_venta     REAL NOT NULL DEFAULT 0,   -- lo presupuestado al cliente
  notas             TEXT,
  creado            TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Profesionales asignados a cada obra
CREATE TABLE IF NOT EXISTS obra_profesionales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id        INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  profesional_id INTEGER NOT NULL REFERENCES profesionales(id) ON DELETE CASCADE,
  rol            TEXT,
  desde          TEXT,
  hasta          TEXT,
  UNIQUE(obra_id, profesional_id)
);

-- ── Costes ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS costes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id        INTEGER REFERENCES obras(id) ON DELETE CASCADE,
  profesional_id INTEGER REFERENCES profesionales(id) ON DELETE SET NULL,
  proveedor_id   INTEGER REFERENCES proveedores(id) ON DELETE SET NULL,
  categoria      TEXT NOT NULL DEFAULT 'material',
  concepto       TEXT NOT NULL,
  importe        REAL NOT NULL DEFAULT 0,       -- base imponible
  iva            REAL NOT NULL DEFAULT 21,      -- porcentaje
  fecha          TEXT NOT NULL DEFAULT (date('now')),
  factura_ref    TEXT,
  pagado         INTEGER NOT NULL DEFAULT 0,
  notas          TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Ingresos / facturación ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ingresos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id     INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  cliente_id  INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  concepto    TEXT NOT NULL,
  importe     REAL NOT NULL DEFAULT 0,          -- base imponible
  iva         REAL NOT NULL DEFAULT 21,
  fecha       TEXT NOT NULL DEFAULT (date('now')),
  factura_ref TEXT,
  cobrado     INTEGER NOT NULL DEFAULT 0,
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Almacén ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS stock (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  referencia     TEXT,
  nombre         TEXT NOT NULL,
  categoria      TEXT,
  unidad         TEXT NOT NULL DEFAULT 'ud',
  cantidad       REAL NOT NULL DEFAULT 0,
  minimo         REAL NOT NULL DEFAULT 0,
  precio_unitario REAL NOT NULL DEFAULT 0,
  proveedor_id   INTEGER REFERENCES proveedores(id) ON DELETE SET NULL,
  ubicacion      TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS movimientos_stock (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_id  INTEGER NOT NULL REFERENCES stock(id) ON DELETE CASCADE,
  tipo      TEXT NOT NULL,                       -- entrada | salida
  cantidad  REAL NOT NULL,
  obra_id   INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  fecha     TEXT NOT NULL DEFAULT (date('now')),
  nota      TEXT,
  creado    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Firmas de presupuestos que se editaron después ───────────────────
-- Una firma prueba que el cliente aceptó ESE documento. Si luego se cambian
-- las líneas o el precio, deja de probar lo que hay delante, pero no se tira:
-- se guarda aquí entera, con su PDF y sus huellas, por si hay que enseñar qué
-- se firmó aquel día.
CREATE TABLE IF NOT EXISTS firmas (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  presupuesto_id   INTEGER NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE,
  numero           TEXT,
  firmado_el       TEXT,
  firmante_nombre  TEXT,
  firmante_nif     TEXT,
  ip               TEXT,
  agente           TEXT,
  imagen           TEXT,
  huella           TEXT,
  hash_pdf         TEXT,
  inicio_inmediato INTEGER,
  pdf              BLOB,
  anulada_el       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Solicitudes del formulario web ───────────────────────────────────
CREATE TABLE IF NOT EXISTS solicitudes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre    TEXT NOT NULL,
  email     TEXT NOT NULL,
  telefono  TEXT,
  servicio  TEXT,
  mensaje   TEXT NOT NULL,
  ip        TEXT,
  estado    TEXT NOT NULL DEFAULT 'pendiente',   -- pendiente|atendida|descartada
  notas     TEXT,
  creado    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Presupuestos y facturas ──────────────────────────────────────────
-- Documentos con lineas de detalle. El total NO se guarda: se calcula
-- siempre desde las lineas, asi no puede quedar descuadrado.
CREATE TABLE IF NOT EXISTS presupuestos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  numero      TEXT,
  cliente_id  INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id     INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  fecha       TEXT NOT NULL DEFAULT (date('now')),
  validez     INTEGER NOT NULL DEFAULT 30,      -- días
  estado      TEXT NOT NULL DEFAULT 'borrador', -- borrador|enviado|aceptado|rechazado
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS presupuesto_lineas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  presupuesto_id INTEGER NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE,
  concepto       TEXT NOT NULL,
  cantidad       REAL NOT NULL DEFAULT 1,
  unidad         TEXT NOT NULL DEFAULT 'ud',
  precio         REAL NOT NULL DEFAULT 0,
  iva            REAL NOT NULL DEFAULT 21,
  orden          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS facturas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  numero         TEXT,
  cliente_id     INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id        INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  presupuesto_id INTEGER REFERENCES presupuestos(id) ON DELETE SET NULL,
  fecha          TEXT NOT NULL DEFAULT (date('now')),
  vencimiento    TEXT,
  estado         TEXT NOT NULL DEFAULT 'emitida', -- emitida|cobrada|anulada
  notas          TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS factura_lineas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  factura_id INTEGER NOT NULL REFERENCES facturas(id) ON DELETE CASCADE,
  concepto   TEXT NOT NULL,
  cantidad   REAL NOT NULL DEFAULT 1,
  unidad     TEXT NOT NULL DEFAULT 'ud',
  precio     REAL NOT NULL DEFAULT 0,
  iva        REAL NOT NULL DEFAULT 21,
  orden      INTEGER NOT NULL DEFAULT 0
);

-- ── Proformas ────────────────────────────────────────────────────────
-- Mismo formato que una factura pero SIN valor fiscal. Van en tablas propias
-- y no como un estado de la factura a propósito: así no pueden colarse en la
-- contabilidad ni ocupar números de la serie de facturas, que tiene que ser
-- correlativa y sin huecos.
CREATE TABLE IF NOT EXISTS proformas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  numero         TEXT,
  cliente_id     INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id        INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  presupuesto_id INTEGER REFERENCES presupuestos(id) ON DELETE SET NULL,
  fecha          TEXT NOT NULL DEFAULT (date('now')),
  validez        INTEGER NOT NULL DEFAULT 30,
  estado         TEXT NOT NULL DEFAULT 'borrador', -- borrador|enviada|aceptada|facturada|anulada
  notas          TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS proforma_lineas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  proforma_id INTEGER NOT NULL REFERENCES proformas(id) ON DELETE CASCADE,
  concepto    TEXT NOT NULL,
  cantidad    REAL NOT NULL DEFAULT 1,
  unidad      TEXT NOT NULL DEFAULT 'ud',
  precio      REAL NOT NULL DEFAULT 0,
  iva         REAL NOT NULL DEFAULT 21,
  orden       INTEGER NOT NULL DEFAULT 0
);

-- ── Agenda ───────────────────────────────────────────────────────────
-- Las horas van en hora local de Ourense y sin zona: "2026-09-15T10:00".
CREATE TABLE IF NOT EXISTS citas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo         TEXT NOT NULL,
  tipo           TEXT NOT NULL DEFAULT 'visita',    -- visita|presupuesto|obra|revisión|otro
  inicio         TEXT NOT NULL,
  fin            TEXT,                              -- vacío = una hora
  profesional_id INTEGER REFERENCES profesionales(id) ON DELETE SET NULL,
  cliente_id     INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id        INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  direccion      TEXT,                              -- vacío = la de la obra o la del cliente
  estado         TEXT NOT NULL DEFAULT 'pendiente', -- pendiente|hecha|cancelada
  notas          TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Los profesionales que van a una cita. citas.profesional_id es el primero
-- (el principal) y también está aquí; el administrador puede poner varios.
CREATE TABLE IF NOT EXISTS cita_profesionales (
  cita_id        INTEGER NOT NULL REFERENCES citas(id) ON DELETE CASCADE,
  profesional_id INTEGER NOT NULL REFERENCES profesionales(id) ON DELETE CASCADE,
  PRIMARY KEY (cita_id, profesional_id)
);
CREATE INDEX IF NOT EXISTS idx_cita_profesionales_pro ON cita_profesionales(profesional_id);

-- ── Visitas ──────────────────────────────────────────────────────────
-- Lo que se ve y se apunta en casa del cliente antes de presupuestar: notas y
-- fotos. Un presupuesto puede decir de qué visita sale (presupuestos.visita_id).
CREATE TABLE IF NOT EXISTS visitas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo      TEXT,                     -- qué se quiere hacer: "reforma de baño"
  cliente_id  INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  fecha       TEXT NOT NULL DEFAULT (date('now')),
  direccion   TEXT,
  notas       TEXT,
  usuario_id  INTEGER,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Las fotos van en la base y no sueltas en disco, igual que el PDF firmado:
-- así la copia de seguridad sigue siendo un solo fichero. Llegan ya reducidas
-- desde el móvil (unos cientos de KB), con una miniatura aparte para que la
-- galería no tenga que bajarse las grandes.
-- Partes de trabajo de Velvet International (Partes de horas → Velvet). Se
-- guardan para poder seguir editándolos; el PDF se hace al descargarlo. Los
-- días van en JSON ([{fecha, operarios, entrada, salida}], hasta 3) y las
-- firmas, como data URL PNG del lienzo del panel.
CREATE TABLE IF NOT EXISTS partes_velvet (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id         INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  cliente         TEXT,
  direccion       TEXT,
  filas           TEXT NOT NULL DEFAULT '[]',
  trabajos        TEXT,
  materiales      TEXT,
  observaciones   TEXT,
  firma_cliente   TEXT,
  firma_operario  TEXT,
  usuario_id      INTEGER,
  creado          TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS parte_velvet_fotos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  parte_id    INTEGER NOT NULL REFERENCES partes_velvet(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL,
  datos       BLOB NOT NULL,
  miniatura   BLOB,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS visita_fotos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  visita_id   INTEGER NOT NULL REFERENCES visitas(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL,             -- image/jpeg | image/png | image/webp
  datos       BLOB NOT NULL,
  miniatura   BLOB,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Categorías y estados de los gastos ───────────────────────────────
-- Se editan desde el panel (Gastos > Categorías / Estados). Los gastos guardan
-- el nombre, no el id: ver gastos.py.
CREATE TABLE IF NOT EXISTS gasto_categorias (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  orden   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gasto_estados (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pagado  INTEGER NOT NULL DEFAULT 0,   -- si un gasto en este estado está pagado
  orden   INTEGER NOT NULL DEFAULT 0
);

-- Estados de las citas, editables (Agenda > Estados). `clave` marca los que
-- tienen un papel en la agenda: «pendiente», «hecha» (se pinta con ✓) y
-- «cancelada» (se tacha, pide quién cancela y no va a Google Calendar).
-- Esos se pueden renombrar, pero no borrar.
CREATE TABLE IF NOT EXISTS cita_estados (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  orden   INTEGER NOT NULL DEFAULT 0,
  clave   TEXT
);

-- Estados de las obras, también editables (Obras > Estados). `activa` dice si
-- una obra en ese estado cuenta como activa en el panel.
CREATE TABLE IF NOT EXISTS obra_estados (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  activa  INTEGER NOT NULL DEFAULT 0,
  orden   INTEGER NOT NULL DEFAULT 0
);

-- Cómo nos conoció el cliente (Clientes > Orígenes). Sirve para saber qué
-- canal trae trabajo y dónde merece la pena seguir gastando.
-- De dónde llega una solicitud (web, teléfono, WhatsApp…). Lista editable.
CREATE TABLE IF NOT EXISTS solicitud_procedencias (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  orden   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cliente_origenes (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  orden   INTEGER NOT NULL DEFAULT 0
);

-- ── Certificados de instalación eléctrica (CIE) ─────────────────────
-- El boletín eléctrico. Los campos son los del impreso IN614C de la Xunta,
-- uno por uno: lo que se guarda aquí es lo que después se escribe sobre el
-- formulario oficial (ver cie_pdf.py). Por eso los nombres son los suyos y
-- no los que habríamos elegido nosotros.
CREATE TABLE IF NOT EXISTS certificados (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  numero           TEXT,
  cliente_id       INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id          INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  titular          TEXT,
  titular_nif      TEXT,
  emplazamiento    TEXT,
  numero_via       TEXT,
  piso             TEXT,
  provincia        TEXT DEFAULT 'OURENSE',
  ayuntamiento     TEXT,
  distribuidora    TEXT,
  uso              TEXT,
  superficie       TEXT,
  tipo_instalacion TEXT,      -- nueva|reforma|cambio_tension|cambio_titular|ampliacion|otras
  grado            TEXT,      -- BÁSICO|ELEVADO|ESPECIAL
  di_longitud      TEXT,
  di_seccion       TEXT,
  di_tension       TEXT,
  di_potencia      TEXT,
  prot_iga         TEXT,
  prot_dif1_int    TEXT,
  prot_dif1_sens   TEXT,
  prot_iga2        TEXT,
  prot_dif2_int    TEXT,
  prot_dif2_sens   TEXT,
  prot_resistencia TEXT,
  observaciones    TEXT,
  organismo_control TEXT,
  acta_numero      TEXT,
  empresa_nif      TEXT,
  instalador       TEXT,
  instalador_nif   TEXT,
  fecha            TEXT NOT NULL DEFAULT (date('now')),
  usuario_id       INTEGER,
  creado           TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Los circuitos del cuadro: el impreso tiene ocho filas.
CREATE TABLE IF NOT EXISTS certificado_circuitos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  certificado_id INTEGER NOT NULL REFERENCES certificados(id) ON DELETE CASCADE,
  orden          INTEGER NOT NULL DEFAULT 0,
  numero         TEXT,
  designacion    TEXT,
  seccion        TEXT,
  interruptor    TEXT
);

-- Lo que vuelve del técnico cuando el boletín ya está tramitado: el CIE
-- oficial firmado y la memoria técnica. Uno de cada por certificado (`clase`
-- es boletin|memoria); subir otro sustituye al anterior. Llegan por trozos,
-- igual que los archivos de las notas, porque Nginx no deja pasar más de 1 MB.
CREATE TABLE IF NOT EXISTS certificado_archivos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  certificado_id INTEGER NOT NULL REFERENCES certificados(id) ON DELETE CASCADE,
  clase          TEXT NOT NULL,
  nombre         TEXT NOT NULL,
  tipo           TEXT NOT NULL,
  tamano         INTEGER NOT NULL,
  completo       INTEGER NOT NULL DEFAULT 0,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS certificado_archivo_trozos (
  archivo_id INTEGER NOT NULL REFERENCES certificado_archivos(id) ON DELETE CASCADE,
  indice     INTEGER NOT NULL,
  datos      BLOB NOT NULL,
  PRIMARY KEY (archivo_id, indice)
);

-- ── Tests de seguridad del cuadro ───────────────────────────────────
-- La lista de comprobaciones de una vivienda, marcada (ver
-- test_seguridad.py). Lo marcado va entero en `respuestas`, como JSON; la
-- nota y el recuento de defectos se guardan aparte para pintar la lista.
CREATE TABLE IF NOT EXISTS tests_seguridad (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  numero        TEXT,
  cliente_id    INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id       INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  titular       TEXT,
  direccion     TEXT,
  instalador    TEXT,
  observaciones TEXT,
  respuestas    TEXT NOT NULL DEFAULT '{}',
  puntuacion    INTEGER,
  nivel         TEXT,      -- peligro|deficiente|mejorable|correcta|sin_datos
  muy_graves    INTEGER NOT NULL DEFAULT 0,
  graves        INTEGER NOT NULL DEFAULT 0,
  leves         INTEGER NOT NULL DEFAULT 0,
  pendientes    INTEGER NOT NULL DEFAULT 0,
  fecha         TEXT NOT NULL DEFAULT (date('now')),
  usuario_id    INTEGER,
  creado        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Hojas de recomendaciones ────────────────────────────────────────
-- Lo que el electricista vio en una visita u obra y lo que recomienda, con
-- el porqué, para entregar al cliente (ver recomendaciones.py). Cada
-- recomendación va en `puntos`, como JSON; el recuento por prioridad se
-- guarda aparte para pintar la lista.
CREATE TABLE IF NOT EXISTS recomendaciones (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  numero       TEXT,
  cliente_id   INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  obra_id      INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  visita_id    INTEGER REFERENCES visitas(id) ON DELETE SET NULL,
  titular      TEXT,
  direccion    TEXT,
  autor        TEXT,
  visto        TEXT,
  conclusion   TEXT,
  puntos       TEXT NOT NULL DEFAULT '[]',
  urgentes     INTEGER NOT NULL DEFAULT 0,
  recomendadas INTEGER NOT NULL DEFAULT 0,
  mejoras      INTEGER NOT NULL DEFAULT 0,
  fecha        TEXT NOT NULL DEFAULT (date('now')),
  usuario_id   INTEGER,
  creado       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Partes de tiempo ──────────────────────────────────
-- Las horas que se le echan a una obra, escritas a mano: `segundos`.
-- `arrancado` es del cronómetro que hubo; ya no se usa y siempre va vacío.
CREATE TABLE IF NOT EXISTS tiempos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  obra_id        INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  profesional_id INTEGER REFERENCES profesionales(id) ON DELETE SET NULL,
  usuario_id     INTEGER,
  fecha          TEXT NOT NULL DEFAULT (date('now')),
  concepto       TEXT,
  segundos       INTEGER NOT NULL DEFAULT 0,
  arrancado      TEXT,
  notas          TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Notas ────────────────────────────────────────────────────────────
-- Apuntes sueltos. Pueden ir colgados de una obra (lo que se habló con el
-- cliente, lo que falta por pedir) o de ninguna.
CREATE TABLE IF NOT EXISTS notas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo      TEXT,
  contenido   TEXT NOT NULL DEFAULT '',
  obra_id     INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  usuario_id  INTEGER,
  actualizado TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Imágenes de las notas, igual que las fotos de las visitas.
CREATE TABLE IF NOT EXISTS nota_fotos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nota_id     INTEGER NOT NULL REFERENCES notas(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL,
  datos       BLOB NOT NULL,
  miniatura   BLOB,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Archivos adjuntos a las notas (PDF, Word, Excel…). Llegan por trozos: Nginx
-- no deja pasar más de 1 MB por petición y un PDF pesa varios. Cada trozo se
-- guarda tal cual y al descargarlo se juntan en orden. Un archivo no cuenta
-- hasta que está `completo`.
CREATE TABLE IF NOT EXISTS nota_archivos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  nota_id   INTEGER NOT NULL REFERENCES notas(id) ON DELETE CASCADE,
  nombre    TEXT NOT NULL,
  tipo      TEXT NOT NULL,
  tamano    INTEGER NOT NULL,
  completo  INTEGER NOT NULL DEFAULT 0,
  creado    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS nota_archivo_trozos (
  archivo_id INTEGER NOT NULL REFERENCES nota_archivos(id) ON DELETE CASCADE,
  indice     INTEGER NOT NULL,
  datos      BLOB NOT NULL,
  PRIMARY KEY (archivo_id, indice)
);

-- Qué proveedores ve cada miembro (Equipo → Proveedores que ve). El
-- administrador los ve todos; un miembro, solo los de esta tabla.
CREATE TABLE IF NOT EXISTS usuario_proveedores (
  usuario_id   INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  proveedor_id INTEGER NOT NULL REFERENCES proveedores(id) ON DELETE CASCADE,
  PRIMARY KEY (usuario_id, proveedor_id)
);

-- El tique de un gasto (ver tiques.py): fotos y archivos, igual que los de
-- las notas.
CREATE TABLE IF NOT EXISTS gasto_fotos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  coste_id    INTEGER NOT NULL REFERENCES costes(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL,
  datos       BLOB NOT NULL,
  miniatura   BLOB,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gasto_archivos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  coste_id  INTEGER NOT NULL REFERENCES costes(id) ON DELETE CASCADE,
  nombre    TEXT NOT NULL,
  tipo      TEXT NOT NULL,
  tamano    INTEGER NOT NULL,
  completo  INTEGER NOT NULL DEFAULT 0,
  creado    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gasto_archivo_trozos (
  archivo_id INTEGER NOT NULL REFERENCES gasto_archivos(id) ON DELETE CASCADE,
  indice     INTEGER NOT NULL,
  datos      BLOB NOT NULL,
  PRIMARY KEY (archivo_id, indice)
);

-- ── Tareas ───────────────────────────────────────────────────────────
-- Lo que queda por hacer al acabar una obra: hoy, pedir la valoración al
-- cliente (ver tareas.py). Una por obra y tipo.
CREATE TABLE IF NOT EXISTS tareas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo        TEXT NOT NULL DEFAULT 'valoracion',
  titulo      TEXT NOT NULL,
  obra_id     INTEGER REFERENCES obras(id) ON DELETE CASCADE,
  cliente_id  INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  estado      TEXT NOT NULL DEFAULT 'pendiente', -- pendiente|hecha|descartada
  canal       TEXT,                              -- correo|whatsapp, si se mandó
  hecha_el    TEXT,
  usuario_id  INTEGER,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Lo que hoy paga un financiador y habría que pagar sin él (cubiertos.py). No
-- son gastos: no entran en ningún resultado.
CREATE TABLE IF NOT EXISTS costes_cubiertos (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  concepto TEXT NOT NULL,
  tipo     TEXT NOT NULL DEFAULT 'mes',   -- mes|anio (€) | sueldos (% de la mano de obra)
  importe  REAL NOT NULL DEFAULT 0,
  activo   INTEGER NOT NULL DEFAULT 1,
  notas    TEXT,
  creado   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Ajustes sueltos del panel (clave -> valor). Hoy solo el token secreto del
-- enlace de la agenda para Google Calendar.
CREATE TABLE IF NOT EXISTS ajustes (
  clave TEXT PRIMARY KEY,
  valor TEXT
);

-- Días festivos de la empresa, que se marcan en la agenda (AAAA-MM-DD). Son
-- de todos: los ve cualquiera con agenda y los marca el administrador.
CREATE TABLE IF NOT EXISTS festivos (
  fecha   TEXT PRIMARY KEY,
  nombre  TEXT,
  creado  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Equipo: usuarios del panel ───────────────────────────────────────
-- El administrador lo ve todo; un miembro, solo los módulos de `permisos` y
-- dentro de ellos solo lo que tiene a su nombre (columna usuario_id).
CREATE TABLE IF NOT EXISTS usuarios (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre         TEXT,
  rol            TEXT NOT NULL DEFAULT 'miembro',   -- admin|miembro
  password_hash  TEXT,                              -- vacío = invitación sin aceptar
  activo         INTEGER NOT NULL DEFAULT 1,
  permisos       TEXT NOT NULL DEFAULT '',          -- módulos separados por comas
  profesional_id INTEGER REFERENCES profesionales(id) ON DELETE SET NULL,
  agenda_token   TEXT UNIQUE,                       -- su enlace de Google Calendar
  ultimo_acceso  TEXT,
  creado         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Estatutos: cómo funciona la empresa, por escrito ─────────────────
-- Notas del equipo en un documento de Documentación (el documento viene con
-- la aplicación y no se edita; lo aprendido en obra se apunta aquí).
CREATE TABLE IF NOT EXISTS documentacion_notas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL,
  texto       TEXT NOT NULL,
  usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_documentacion_notas ON documentacion_notas(slug);

-- Secciones que escribe el administrador y lee todo el equipo. El texto se
-- guarda en crudo, sin HTML: lo pinta el panel.
CREATE TABLE IF NOT EXISTS estatutos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo          TEXT NOT NULL,
  contenido       TEXT NOT NULL DEFAULT '',
  orden           INTEGER NOT NULL DEFAULT 0,
  actualizado     TEXT,
  actualizado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);

-- Visitas del blog, solo totales por día: sin nada que identifique a nadie
-- (blog.py).
CREATE TABLE IF NOT EXISTS blog_visitas (
  dia     TEXT NOT NULL,
  ruta    TEXT NOT NULL,
  evento  TEXT NOT NULL,
  origen  TEXT NOT NULL,
  total   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, ruta, evento, origen)
);

-- Enlaces de un solo uso para crear la contraseña (invitación) o cambiarla
-- (recuperación). Se guarda la huella SHA-256 del enlace, no el enlace: quien
-- lea la base de datos no puede usarlos.
CREATE TABLE IF NOT EXISTS claves (
  token_hash  TEXT PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL,      -- invitacion|recuperar
  expira      TEXT NOT NULL,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Contadores de numeración ─────────────────────────────────────────
-- La numeración NO se deduce del máximo existente. Si se deduce y alguien
-- borra el último documento, el siguiente reutiliza su número, y dos
-- documentos distintos acaban compartiendo numeración. Un contador que solo
-- sube nunca hace eso.
CREATE TABLE IF NOT EXISTS contadores (
  serie  TEXT    NOT NULL,          -- 'presupuestos'
  anio   INTEGER NOT NULL,
  ultimo INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (serie, anio)
);

CREATE INDEX IF NOT EXISTS idx_plineas ON presupuesto_lineas(presupuesto_id);
CREATE INDEX IF NOT EXISTS idx_flineas ON factura_lineas(factura_id);
CREATE INDEX IF NOT EXISTS idx_prlineas ON proforma_lineas(proforma_id);
CREATE INDEX IF NOT EXISTS idx_citas_inicio ON citas(inicio);

-- ── Recordatorios de las citas (ver recordatorios.py) ────────────────
-- Los dispositivos (móvil, ordenador) que reciben avisos por Web Push.
CREATE TABLE IF NOT EXISTS push_suscripciones (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  agente      TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);
-- ── Correo de lo pendiente de cobrar (ver cobros.py) ─────────────────
CREATE TABLE IF NOT EXISTS cobro_avisos (
  profesional_id INTEGER PRIMARY KEY REFERENCES profesionales(id) ON DELETE CASCADE,
  notificado     REAL NOT NULL,   -- lo último que se le contó
  visto          REAL NOT NULL,   -- la cifra en el último repaso
  visto_desde    TEXT NOT NULL    -- desde cuándo está así
);
-- Los avisos ya enviados, con la hora de inicio que tenía la cita: si se
-- mueve, el aviso vuelve a sonar para la hora nueva.
CREATE TABLE IF NOT EXISTS cita_avisos_enviados (
  cita_id  INTEGER NOT NULL REFERENCES citas(id) ON DELETE CASCADE,
  minutos  INTEGER NOT NULL,
  inicio   TEXT NOT NULL,
  enviado  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (cita_id, minutos, inicio)
);
-- De qué ha avisado ya el repaso de horarios (repaso_horarios.py).
CREATE TABLE IF NOT EXISTS horario_avisos (
  que     TEXT NOT NULL,      -- obra | visita | cita
  ref     INTEGER NOT NULL,
  cuando  TEXT NOT NULL,
  pasa    TEXT NOT NULL,
  creado  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (que, ref, cuando, pasa)
);

CREATE INDEX IF NOT EXISTS idx_costes_obra       ON costes(obra_id);
CREATE INDEX IF NOT EXISTS idx_ingresos_obra     ON ingresos(obra_id);
CREATE INDEX IF NOT EXISTS idx_obraprof_obra     ON obra_profesionales(obra_id);
CREATE INDEX IF NOT EXISTS idx_mov_stock         ON movimientos_stock(stock_id);
CREATE INDEX IF NOT EXISTS idx_solicitudes_estado ON solicitudes(estado);
CREATE INDEX IF NOT EXISTS idx_firmas_presupuesto ON firmas(presupuesto_id);
CREATE INDEX IF NOT EXISTS idx_visita_fotos       ON visita_fotos(visita_id);
CREATE INDEX IF NOT EXISTS idx_notas_obra         ON notas(obra_id);
CREATE INDEX IF NOT EXISTS idx_nota_fotos         ON nota_fotos(nota_id);
CREATE INDEX IF NOT EXISTS idx_gasto_fotos        ON gasto_fotos(coste_id);
CREATE INDEX IF NOT EXISTS idx_gasto_archivos     ON gasto_archivos(coste_id);
CREATE INDEX IF NOT EXISTS idx_nota_archivos      ON nota_archivos(nota_id);
CREATE INDEX IF NOT EXISTS idx_tiempos_obra       ON tiempos(obra_id);
CREATE INDEX IF NOT EXISTS idx_cie_circuitos     ON certificado_circuitos(certificado_id);
CREATE INDEX IF NOT EXISTS idx_cie_archivos      ON certificado_archivos(certificado_id);
CREATE INDEX IF NOT EXISTS idx_tiempos_fecha      ON tiempos(fecha);
CREATE INDEX IF NOT EXISTS idx_tareas_obra        ON tareas(obra_id);
"""


def nombre_cliente(fila) -> str:
    """Nombre y apellidos juntos: como se llama al cliente fuera del panel.

    Dentro del panel se escriben aparte, para poder ordenar y buscar por
    apellido; en una factura, en un certificado o en un correo lo que tiene
    que salir es el nombre completo de una pieza.
    """
    if not fila:
        return ""
    partes = [(fila.get("nombre") or "").strip(), (fila.get("apellidos") or "").strip()]
    return " ".join(p for p in partes if p)


def direccion_cliente(fila) -> str:
    """La calle con su número y piso: «Rúa do Souto 12, 3º B».

    En la ficha se escriben en campos distintos porque el impreso del
    boletín eléctrico los pide por separado; en una factura o en una carta
    la dirección es una sola línea.
    """
    if not fila:
        return ""
    calle = " ".join(p for p in ((fila.get("direccion") or "").strip(),
                                 (fila.get("numero") or "").strip()) if p)
    piso = (fila.get("piso") or "").strip()
    return ", ".join(p for p in (calle, piso) if p)


def sql_nombre_cliente(alias: str = "c") -> str:
    """Lo mismo que nombre_cliente(), pero para hacerlo en el SELECT."""
    return ("TRIM(COALESCE({0}.nombre, '') || ' ' || COALESCE({0}.apellidos, ''))"
            .format(alias))


# Columnas añadidas después de la primera versión. CREATE TABLE IF NOT
# EXISTS no toca una tabla que ya existe, así que hay que añadirlas a mano.
MIGRACIONES = [
    # Persona física o jurídica (pedido el 2026-12-24). La jurídica no tiene
    # apellidos y lleva su horario de atención: ver horarios.py.
    ("clientes", "tipo", "TEXT NOT NULL DEFAULT 'fisica'"),
    ("clientes", "horario", "TEXT"),
    ("clientes", "google_place_id", "TEXT"),
    ("visitas", "hora", "TEXT"),
    # Una obra puede llevar varios presupuestos (pedido el 2026-12-24): el
    # principal (obras.presupuesto_id) y los que tienen obra_id y en_obra = 1.
    # Los enlazados de antes, con en_obra = 0, no suman: como hasta ahora.
    ("presupuestos", "en_obra", "INTEGER NOT NULL DEFAULT 0"),
    # El flujo empieza en la solicitud: de dónde llegó (lista editable) y la
    # visita o el presupuesto que salen de ella.
    ("solicitudes", "procedencia", "TEXT"),
    ("visitas", "solicitud_id", "INTEGER REFERENCES solicitudes(id) ON DELETE SET NULL"),
    ("presupuestos", "solicitud_id", "INTEGER REFERENCES solicitudes(id) ON DELETE SET NULL"),
    ("clientes", "provincia", "TEXT DEFAULT 'Ourense'"),
    ("obras", "provincia", "TEXT DEFAULT 'Ourense'"),
    ("profesionales", "provincia", "TEXT DEFAULT 'Ourense'"),
    ("clientes", "cp", "TEXT"),
    ("obras", "cp", "TEXT"),
    ("ingresos", "factura_id", "INTEGER"),
    ("solicitudes", "cliente_id", "INTEGER"),
    # De qué presupuesto sale una obra. Su importe de venta se copia de
    # ahí, para que lo que se factura y lo que se firmó sean lo mismo.
    ("obras", "presupuesto_id", "INTEGER"),
    ("sesiones", "usuario_id", "INTEGER"),
    # Cuándo usó el panel por última vez, aunque no volviera a iniciar sesión.
    ("usuarios", "ultima_actividad", "TEXT"),
    # «Ver como»: el administrador que abrió esta sesión a nombre de otro.
    ("sesiones", "suplantada_por", "INTEGER"),
    # Cancelaciones: quién las pide y por qué. Sin esto, una cita cancelada o
    # un presupuesto caído no dejan rastro de lo que pasó.
    ("citas", "cancelada_por", "TEXT"),
    ("citas", "motivo_cancelacion", "TEXT"),
    ("presupuestos", "motivo_cancelacion", "TEXT"),
    ("presupuestos", "cancelado_el", "TEXT"),
    # Firma del presupuesto por el cliente. Se guardan las pruebas de quién
    # firmó, cuándo y qué documento exacto: una firma sin eso no vale de nada
    # el día que alguien la discuta.
    ("presupuestos", "firma_token", "TEXT"),
    ("presupuestos", "firmado_el", "TEXT"),
    ("presupuestos", "firmante_nombre", "TEXT"),
    ("presupuestos", "firmante_nif", "TEXT"),
    ("presupuestos", "firma_ip", "TEXT"),
    ("presupuestos", "firma_agente", "TEXT"),
    ("presupuestos", "firma_imagen", "TEXT"),
    ("presupuestos", "firma_huella", "TEXT"),
    ("presupuestos", "firma_hash_pdf", "TEXT"),
    ("presupuestos", "firma_inicio_inmediato", "INTEGER"),
    # El PDF tal como se firmó. Se guarda entero a propósito: si el
    # presupuesto se tocara después, lo firmado sigue siendo esto.
    ("presupuestos", "firma_pdf", "BLOB"),
    # De qué visita sale el presupuesto: las fotos y notas de la toma de datos.
    ("presupuestos", "visita_id", "INTEGER"),
    # Estado del gasto (pendiente, pagado… editable). `pagado` se sigue
    # rellenando a juego, que es lo que suma contabilidad.
    ("costes", "estado", "TEXT"),
    # Una nota puede ser de un cliente además de (o en vez de) una obra.
    ("notas", "cliente_id", "INTEGER"),
    # Cuándo se le pidió una reseña de Google a este cliente. Se apunta al
    # pulsar el botón, para no volver a pedírsela a los dos días.
    ("clientes", "resena_pedida", "TEXT"),
    # Cómo nos conoció. En el cliente y, si lo dijo al escribir, ya en la
    # solicitud: al convertirla en cliente se lleva consigo.
    ("clientes", "origen", "TEXT"),
    ("solicitudes", "origen", "TEXT"),
    # El nombre del cliente, partido: `nombre` es el de pila (o la razón
    # social de una empresa) y los apellidos van aparte. Lo que había escrito
    # hasta ahora se queda entero en `nombre`, que es como se escribía.
    ("clientes", "apellidos", "TEXT"),
    # El concello, que no siempre es la población: en Ourense mucha gente
    # vive en una aldea de un concello con otro nombre, y el boletín
    # eléctrico y los documentos piden el concello.
    ("clientes", "ayuntamiento", "TEXT"),
    ("obras", "ayuntamiento", "TEXT"),
    # La dirección, en trozos: el número de la vía y el piso van aparte de
    # la calle. El impreso del boletín eléctrico los pide en casillas
    # distintas, y así no hay que recortar un texto a ojo.
    ("clientes", "numero", "TEXT"),
    ("clientes", "piso", "TEXT"),
    ("obras", "numero", "TEXT"),
    ("obras", "piso", "TEXT"),
    # La referencia catastral del emplazamiento. El impreso IN614C no tiene
    # casilla para ella, pero el técnico la necesita para tramitar el
    # boletín: sin ella no sale el PDF (ver cie.py).
    ("certificados", "ref_catastral", "TEXT"),
    # El gasto de mano de obra que sale de un parte de horas (ver
    # tiempos.gasto_de_parte). Se borra con el parte.
    ("costes", "tiempo_id", "INTEGER REFERENCES tiempos(id) ON DELETE CASCADE"),
    # Un parte que apunta un miembro avisa al administrador en la campanita
    # hasta que lo abre (ver admin.notificaciones).
    ("tiempos", "aviso_admin", "INTEGER NOT NULL DEFAULT 0"),
    # Cuándo se le mandó al cliente la petición de valoración. Mandarla no
    # cierra la tarea: eso es «Ya la pedí» (ver tareas.py).
    ("tareas", "enviada_el", "TEXT"),
    # Flujo de los gastos (ver admin.py, «Flujo de los gastos»): las tareas de
    # validar un gasto o aprobar su edición apuntan al gasto, a quien la pidió,
    # a los cambios que propone (JSON) y a su motivo.
    ("tareas", "coste_id", "INTEGER REFERENCES costes(id) ON DELETE CASCADE"),
    ("tareas", "solicita_id", "INTEGER"),
    ("tareas", "cambios", "TEXT"),
    ("tareas", "motivo", "TEXT"),
    # Los estados de gasto con un papel en el flujo: «validacion» (lo que
    # apunta un miembro, hasta que el administrador lo valida) y «cobro»
    # (validado, pendiente de cobro). Se pueden renombrar pero no borrar.
    ("gasto_estados", "clave", "TEXT"),
    # El estado que tenía el gasto antes de pedir la modificación: al aprobarla
    # o rechazarla, vuelve a él.
    ("tareas", "estado_previo", "TEXT"),
    # La cita de la que avisa una tarea «cita» (ver admin.crear): se va con ella.
    ("tareas", "cita_id", "INTEGER REFERENCES citas(id) ON DELETE CASCADE"),
    # Recordatorios: minutos de antelación separados por comas ("1440,30").
    ("citas", "avisos", "TEXT"),
    # Cliente final de una visita: la casa a la que se va y de la que sale la
    # dirección. El cliente de siempre (cliente_id) es a quien se le factura y
    # contra quien va todo lo contable y legal. Vacío = el mismo.
    ("visitas", "cliente_final_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
    # Día en que se dijo que lo de esa visita no sigue adelante: el trabajo
    # deja de pedir presupuesto en «Trabajos». Vacío = sigue en marcha.
    ("visitas", "descartada", "TEXT"),
    # Lo mismo en el presupuesto: el cliente es a quien se le factura y el
    # que firma; el cliente final, la casa donde se hace el trabajo.
    ("presupuestos", "cliente_final_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
    # Una cita de tipo visita, enlazada con la visita (notas y fotos) que se
    # hizo o se hará en ella.
    ("citas", "visita_id", "INTEGER REFERENCES visitas(id) ON DELETE SET NULL"),
    # Como en la visita: el cliente es a quien se factura; el cliente final,
    # la casa donde es la cita (de él sale la dirección).
    ("citas", "cliente_final_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
    # Mapa de clientes (geo.py): coordenadas de su dirección y la dirección
    # con la que se buscaron, para volver a buscar si cambia.
    ("clientes", "lat", "REAL"),
    ("clientes", "lng", "REAL"),
    ("clientes", "geo_aprox", "INTEGER NOT NULL DEFAULT 0"),
    ("clientes", "geo_clave", "TEXT"),
    # El gasto es por una obra, por una visita u otro (de la empresa), y
    # lleva cliente (a quien se le repercute) y cliente final (la casa).
    ("costes", "motivo", "TEXT"),
    ("costes", "visita_id", "INTEGER REFERENCES visitas(id) ON DELETE SET NULL"),
    ("costes", "cliente_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
    ("costes", "cliente_final_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
    # Un parte de horas va a una obra o a una visita (tiempos.completar_parte).
    ("tiempos", "motivo", "TEXT"),
    ("tiempos", "visita_id", "INTEGER REFERENCES visitas(id) ON DELETE SET NULL"),
    # La cita de agenda que se crea sola con la obra (agenda.cita_de_obra):
    # con ella se mueve al cambiar las fechas, sin duplicarla.
    ("obras", "cita_id", "INTEGER REFERENCES citas(id) ON DELETE SET NULL"),
    # La solicitud, como la visita: cliente (a quien se factura) y cliente
    # final (la casa donde se trabaja).
    ("solicitudes", "cliente_final_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
    # Notas del presupuesto que son solo para la empresa: no salen en el PDF.
    # Se rellenan con las de la solicitud (ver admin.js, editarDocumento).
    ("presupuestos", "notas_internas", "TEXT"),
    # Subcontratistas y sus clientes: ver subcontratistas.py.
    # 1 = el administrador ha dicho que ese cliente no está en Google.
    ("clientes", "google_descartado", "INTEGER NOT NULL DEFAULT 0"),
    ("clientes", "subcontratista", "INTEGER NOT NULL DEFAULT 0"),
    ("clientes", "subcontratista_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL"),
] + [(t, "cliente_final_id", "INTEGER REFERENCES clientes(id) ON DELETE SET NULL")
     for t in ("obras", "notas", "certificados", "recomendaciones", "tests_seguridad")]

# Punto de partida de las listas editables de gastos. Solo se siembran si la
# tabla está vacía: después son del usuario.
CATEGORIAS_GASTO = ["material", "mano de obra", "subcontrata", "desplazamiento", "otros"]
# Categorías que se quitaron el 2026-11-30 (pedido del usuario). Sus gastos
# pasan a «otros». Se hace una vez (ver _quitar_categorias): si el
# administrador las vuelve a crear después, se respetan.
CATEGORIAS_QUITADAS = ["maquinaria", "residuos"]
ESTADOS_GASTO = [("Pendiente de aprobación", 0, "validacion"), ("Modificación solicitada", 0, "modificacion"),
                 ("Pendiente de cobro", 0, "cobro"), ("pagado", 1, None)]
ESTADOS_CITA = [("pendiente", "pendiente"), ("hecha", "hecha"), ("cancelada", "cancelada")]
ESTADOS_OBRA = [("presupuesto", 0), ("en curso", 1), ("pausada", 1), ("terminada", 0),
                ("cancelada", 0)]
# Los canales de siempre. El primero es el que sale en el formulario de la web
# en el mismo orden; a partir de ahí los cambia el usuario desde el panel.
PROCEDENCIAS_SOLICITUD = ["Web", "Teléfono", "WhatsApp", "Correo electrónico", "En persona", "Otro"]
ORIGENES_CLIENTE = ["Google", "Recomendación", "Ya era cliente", "Redes sociales",
                    "Furgoneta o cartel", "Páginas amarillas", "Otro"]

# Tablas donde cada fila tiene responsable (usuario_id). Lo que ya existía
# antes del equipo queda con el responsable vacío, que es lo del
# administrador: nadie más lo ve hasta que él lo reparta.
TABLAS_CON_RESPONSABLE = ("clientes", "obras", "citas", "presupuestos", "proformas",
                          "facturas", "costes", "ingresos", "solicitudes", "visitas",
                          "notas", "tiempos", "certificados", "tests_seguridad",
                          "recomendaciones", "tareas")
MIGRACIONES += [(t, "usuario_id", "INTEGER") for t in TABLAS_CON_RESPONSABLE]
# Los gastos los lleva todos el responsable por defecto: aquí queda quién apuntó
# cada uno, que lo sigue viendo (ver auth.filtro_gastos).
MIGRACIONES += [("costes", "apuntado_por", "INTEGER")]
# Las líneas de un gasto con varias (JSON: concepto, importe sin IVA e iva).
# importe e iva del gasto son su suma: ver listas.lineas_gasto.
MIGRACIONES += [("costes", "lineas", "TEXT")]

# De qué sociedad es cada cosa (ver sociedades.py). Lo que ya había es de la 1.
TABLAS_CON_SOCIEDAD = ("clientes", "obras", "presupuestos", "facturas", "proformas", "costes", "ingresos")
MIGRACIONES += [(t, "sociedad_id", "INTEGER NOT NULL DEFAULT 1") for t in TABLAS_CON_SOCIEDAD]
# La que tenía el cliente antes de que se desactivara (ver clientes_a_la_principal).
MIGRACIONES += [("clientes", "sociedad_previa", "INTEGER")]


def clientes_a_la_principal(con) -> int:
    """Los clientes de una sociedad desactivada pasan a la principal (pedido el
    2026-12-31). Se apunta la suya para devolvérsela si se reactiva."""
    return con.execute("""UPDATE clientes SET sociedad_previa = sociedad_id, sociedad_id = 1
                          WHERE sociedad_id IN (SELECT id FROM sociedades WHERE activa = 0 AND id != 1)""").rowcount


def _sociedades(con):
    """La sociedad de siempre, con los ajustes que tenía el panel, y las reglas
    que atan los apuntes de una obra a su sociedad."""
    if not con.execute("SELECT COUNT(*) FROM sociedades").fetchone()[0]:
        aj = {r["clave"]: r["valor"] for r in con.execute(
            "SELECT clave, valor FROM ajustes WHERE clave IN "
            "('opera_con_iva', 'presupuestos_con_iva', 'irpf_activo', 'irpf_pct')")}
        try:
            irpf = float(aj.get("irpf_pct") or 0)
        except ValueError:
            irpf = 0.0
        con.execute("""INSERT INTO sociedades (id, nombre, marca, direccion, telefono, email, web,
                         opera_con_iva, presupuestos_con_iva, irpf_activo, irpf_pct)
                       VALUES (1,?,?,?,?,?,?,?,?,?,?)""",
                    (*(EMPRESA[k] for k in ("nombre", "marca", "direccion", "telefono", "email", "web")),
                     *(0 if aj.get(k) == "0" else 1
                       for k in ("opera_con_iva", "presupuestos_con_iva", "irpf_activo")), irpf))
    for t in TABLAS_CON_SOCIEDAD:
        con.execute(f"CREATE INDEX IF NOT EXISTS idx_{t}_sociedad ON {t}(sociedad_id)")
    con.execute("CREATE UNIQUE INDEX IF NOT EXISTS clave_obras ON obras(sociedad_id, id)")
    # Si en una base antigua hay dos facturas con el mismo número (se ponían a
    # mano), el índice no se puede crear: se avisa y el panel sigue funcionando.
    try:
        con.execute("CREATE UNIQUE INDEX IF NOT EXISTS clave_facturas ON facturas(sociedad_id, numero) "
                    "WHERE numero IS NOT NULL AND numero != ''")
    except sqlite3.IntegrityError:
        logging.getLogger("loureiro").warning("[sociedades] hay facturas con el número repetido: sin índice único")
    for t in ("costes", "ingresos", "proformas"):
        for cuando, nombre in (("INSERT", "ai"), ("UPDATE OF obra_id, sociedad_id", "au")):
            con.execute(f"""CREATE TRIGGER IF NOT EXISTS sociedad_{t}_{nombre} AFTER {cuando} ON {t}
                WHEN NEW.obra_id IS NOT NULL
                 AND NEW.sociedad_id != (SELECT sociedad_id FROM obras WHERE id = NEW.obra_id)
                BEGIN
                  UPDATE {t} SET sociedad_id = (SELECT sociedad_id FROM obras WHERE id = NEW.obra_id)
                  WHERE id = NEW.id;
                END""")
        con.execute(f"""CREATE TRIGGER IF NOT EXISTS sociedad_obra_{t} AFTER UPDATE OF sociedad_id ON obras
            WHEN NEW.sociedad_id != OLD.sociedad_id
            BEGIN
              UPDATE {t} SET sociedad_id = NEW.sociedad_id WHERE obra_id = NEW.id;
            END""")


# Estados de las solicitudes, simplificados el 2026-09-10 a tres: pendiente,
# atendida y descartada. Los antiguos se traducen al arrancar; es idempotente,
# así que da igual cuántas veces se ejecute.
ESTADOS_SOLICITUD_ANTIGUOS = {
    "nueva": "pendiente",
    "contactada": "atendida",
    "presupuestada": "atendida",
    "ganada": "atendida",
    "perdida": "descartada",
}


def _estado_modificacion(con):
    """«Modificación solicitada»: el gasto del que un miembro ha pedido un
    cambio, hasta que el administrador lo aprueba o lo rechaza. Va justo
    detrás de «Pendiente de aprobación»."""
    if con.execute("SELECT COUNT(*) FROM gasto_estados WHERE clave = 'modificacion'").fetchone()[0]:
        return
    existe = con.execute("SELECT id FROM gasto_estados WHERE nombre = 'Modificación solicitada' "
                         "COLLATE NOCASE").fetchone()
    if existe:
        con.execute("UPDATE gasto_estados SET clave = 'modificacion', pagado = 0 WHERE id = ?",
                    (existe["id"],))
        return
    tras = con.execute("SELECT orden FROM gasto_estados WHERE clave = 'validacion'").fetchone()
    orden = (tras["orden"] if tras else 0) + 1
    con.execute("UPDATE gasto_estados SET orden = orden + 1 WHERE orden >= ?", (orden,))
    con.execute("INSERT INTO gasto_estados (nombre, pagado, orden, clave) "
                "VALUES ('Modificación solicitada', 0, ?, 'modificacion')", (orden,))


def _tareas_de_citas_recientes(con):
    """Una vez (2026-11-30): las citas con obra puestas en los dos últimos
    días que se quedaron sin tarea para su responsable (antes no se creaba si
    la ponía él mismo) la reciben ahora. El correo no se manda con esto."""
    marca = "migracion_tareas_citas_2026_11_30"
    if con.execute("SELECT 1 FROM ajustes WHERE clave = ?", (marca,)).fetchone():
        return
    con.execute("""INSERT INTO tareas (tipo, titulo, obra_id, cita_id, solicita_id, usuario_id)
                   SELECT 'cita', 'Cita nueva: ' || c.titulo, c.obra_id, c.id, c.usuario_id, o.usuario_id
                   FROM citas c JOIN obras o ON o.id = c.obra_id
                   WHERE o.usuario_id IS NOT NULL AND c.creado >= datetime('now', '-2 days')
                     AND NOT EXISTS (SELECT 1 FROM tareas t WHERE t.cita_id = c.id)""")
    con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, datetime('now'))", (marca,))


def _quitar_categorias(con):
    """Quita maquinaria y residuos, una sola vez; sus gastos pasan a «otros»."""
    marca = "migracion_categorias_2026_11_30"
    if con.execute("SELECT 1 FROM ajustes WHERE clave = ?", (marca,)).fetchone():
        return
    destino = con.execute("SELECT nombre FROM gasto_categorias WHERE nombre = 'otros' COLLATE NOCASE").fetchone()
    if not destino:
        orden = con.execute("SELECT COALESCE(MAX(orden), 0) + 1 FROM gasto_categorias").fetchone()[0]
        con.execute("INSERT INTO gasto_categorias (nombre, orden) VALUES ('otros', ?)", (orden,))
        destino_nombre = "otros"
    else:
        destino_nombre = destino["nombre"]
    for nombre in CATEGORIAS_QUITADAS:
        con.execute("UPDATE costes SET categoria = ? WHERE categoria = ? COLLATE NOCASE",
                    (destino_nombre, nombre))
        con.execute("DELETE FROM gasto_categorias WHERE nombre = ? COLLATE NOCASE", (nombre,))
    con.execute("INSERT INTO ajustes (clave, valor) VALUES (?, datetime('now'))", (marca,))


def _flujo_de_gastos(con):
    """Los dos estados del flujo de gastos, en las bases de antes de él.

    El «pendiente» de siempre (el primer estado no pagado) pasa a ser el de
    cobro y, si se sigue llamando «pendiente», se renombra a «pendiente de
    cobro» con sus gastos. Delante de él entra «Pendiente de aprobación».
    """
    if not con.execute("SELECT COUNT(*) FROM gasto_estados WHERE clave = 'cobro'").fetchone()[0]:
        fila = con.execute("SELECT id, nombre FROM gasto_estados WHERE pagado = 0 "
                           "ORDER BY orden, id LIMIT 1").fetchone()
        if fila:
            con.execute("UPDATE gasto_estados SET clave = 'cobro' WHERE id = ?", (fila["id"],))
            if fila["nombre"].strip().lower() == "pendiente" and not con.execute(
                    "SELECT COUNT(*) FROM gasto_estados WHERE nombre = 'Pendiente de cobro' COLLATE NOCASE"
                    ).fetchone()[0]:
                con.execute("UPDATE gasto_estados SET nombre = 'Pendiente de cobro' WHERE id = ?",
                            (fila["id"],))
                con.execute("UPDATE costes SET estado = 'Pendiente de cobro' WHERE estado = ?",
                            (fila["nombre"],))
        else:
            orden = con.execute("SELECT COALESCE(MAX(orden), 0) + 1 FROM gasto_estados").fetchone()[0]
            con.execute("INSERT INTO gasto_estados (nombre, pagado, orden, clave) "
                        "VALUES ('Pendiente de cobro', 0, ?, 'cobro')", (orden,))
    if not con.execute("SELECT COUNT(*) FROM gasto_estados WHERE clave = 'validacion'").fetchone()[0]:
        orden = con.execute("SELECT COALESCE(MIN(orden), 1) - 1 FROM gasto_estados").fetchone()[0]
        existe = con.execute("SELECT id FROM gasto_estados WHERE nombre = 'Pendiente de aprobación' "
                             "COLLATE NOCASE").fetchone()
        if existe:
            con.execute("UPDATE gasto_estados SET clave = 'validacion', pagado = 0 WHERE id = ?",
                        (existe["id"],))
        else:
            con.execute("INSERT INTO gasto_estados (nombre, pagado, orden, clave) "
                        "VALUES ('Pendiente de aprobación', 0, ?, 'validacion')", (orden,))


def migrar():
    con = conexion()
    for tabla, columna, tipo in MIGRACIONES:
        existentes = {r["name"] for r in con.execute(f"PRAGMA table_info({tabla})")}
        if columna not in existentes:
            con.execute(f"ALTER TABLE {tabla} ADD COLUMN {columna} {tipo}")
    _sociedades(con)
    # El historial de accesos guardó unas horas la IP y el aparato: fuera, con
    # lo que hubiera apuntado.
    for columna in ("ip", "agente"):
        if columna in {r["name"] for r in con.execute("PRAGMA table_info(accesos)")}:
            con.execute(f"ALTER TABLE accesos DROP COLUMN {columna}")
    # Los índices van aquí y no en el esquema: la columna puede no existir
    # todavía cuando se ejecuta el CREATE TABLE de una base antigua.
    for tabla in TABLAS_CON_RESPONSABLE:
        con.execute(f"CREATE INDEX IF NOT EXISTS idx_{tabla}_usuario ON {tabla}(usuario_id)")
    con.execute("CREATE INDEX IF NOT EXISTS idx_presupuestos_firma ON presupuestos(firma_token)")
    for viejo, nuevo in ESTADOS_SOLICITUD_ANTIGUOS.items():
        con.execute("UPDATE solicitudes SET estado = ? WHERE estado = ?", (nuevo, viejo))
    # Gastos de antes de «es por»: los de una obra, por la obra (con su
    # cliente); el resto, «otro». Solo una vez: después todos tienen motivo.
    con.execute("""UPDATE costes SET cliente_id = (SELECT o.cliente_id FROM obras o WHERE o.id = costes.obra_id)
                   WHERE motivo IS NULL AND cliente_id IS NULL AND obra_id IS NOT NULL""")
    con.execute("""UPDATE costes SET motivo = CASE WHEN obra_id IS NOT NULL THEN 'obra' ELSE 'otro' END
                   WHERE motivo IS NULL""")
    con.execute("UPDATE tiempos SET motivo = 'obra' WHERE motivo IS NULL")
    # Los tests de seguridad de 2026 que salieron numerados desde el 001 pasan
    # a la serie que empieza en el 032: el 001 es el 032, el 002 el 033… Solo
    # mientras todos estén por debajo del 032; después no queda nada que mover.
    tests = con.execute(
        "SELECT id, numero FROM tests_seguridad WHERE numero LIKE 'TS-2026-%'").fetchall()
    orden = {r["id"]: int(r["numero"][8:]) for r in tests if r["numero"][8:].isdigit()}
    if orden and max(orden.values()) < 32:
        for id_, n in orden.items():
            con.execute("UPDATE tests_seguridad SET numero = ? WHERE id = ?",
                        ("TS-2026-%03d" % (n + 31), id_))
        con.execute("UPDATE contadores SET ultimo = MAX(ultimo, ?) "
                    "WHERE serie = 'tests_seguridad' AND anio = 2026",
                    (max(orden.values()) + 31,))
    # Enlace obra ↔ presupuesto en los dos lados. Antes se escribía solo el de
    # donde se elegía, y la otra pantalla no lo veía. El presupuesto elegido en
    # una obra apunta a ella; y una obra sin presupuesto toma el único (no
    # cancelado) que apunte a ella.
    con.execute("""UPDATE presupuestos SET obra_id = (
                     SELECT o.id FROM obras o WHERE o.presupuesto_id = presupuestos.id LIMIT 1)
                   WHERE obra_id IS NULL AND EXISTS (
                     SELECT 1 FROM obras o WHERE o.presupuesto_id = presupuestos.id)""")
    con.execute("""UPDATE obras SET presupuesto_id = (
                     SELECT p.id FROM presupuestos p WHERE p.obra_id = obras.id AND p.estado != 'cancelado')
                   WHERE presupuesto_id IS NULL AND (
                     SELECT COUNT(*) FROM presupuestos p
                     WHERE p.obra_id = obras.id AND p.estado != 'cancelado') = 1""")
    # El importe de una obra es la base de su presupuesto, sin IVA, como los
    # gastos con los que se compara (antes se copiaba el total con IVA y el
    # margen salía inflado). Se recalcula siempre: si el presupuesto se retocó,
    # la obra queda al día. Las obras sin presupuesto llevan el suyo a mano.
    con.execute("""UPDATE obras SET importe_venta = (
                     SELECT ROUND(SUM(cantidad * precio), 2) FROM presupuesto_lineas l
                     JOIN presupuestos px ON px.id = l.presupuesto_id
                     WHERE px.id = obras.presupuesto_id
                        OR (px.obra_id = obras.id AND px.en_obra = 1 AND px.estado != 'cancelado'))
                   WHERE presupuesto_id IS NOT NULL AND EXISTS (
                     SELECT 1 FROM presupuesto_lineas l WHERE l.presupuesto_id = obras.presupuesto_id)""")
    # Listas de gastos: se siembran la primera vez, y se añaden las categorías
    # que ya usaba algún gasto para que ninguno se quede con una que no existe.
    if not con.execute("SELECT COUNT(*) FROM gasto_categorias").fetchone()[0]:
        for i, nombre in enumerate(CATEGORIAS_GASTO, 1):
            con.execute("INSERT INTO gasto_categorias (nombre, orden) VALUES (?,?)", (nombre, i))
    con.execute("""INSERT OR IGNORE INTO gasto_categorias (nombre, orden)
                   SELECT DISTINCT categoria, 100 FROM costes
                   WHERE categoria IS NOT NULL AND trim(categoria) != ''""")
    if not con.execute("SELECT COUNT(*) FROM gasto_estados").fetchone()[0]:
        for i, (nombre, pagado, clave) in enumerate(ESTADOS_GASTO, 1):
            con.execute("INSERT INTO gasto_estados (nombre, pagado, orden, clave) VALUES (?,?,?,?)",
                        (nombre, pagado, i, clave))
    _flujo_de_gastos(con)
    _estado_modificacion(con)
    _quitar_categorias(con)
    _tareas_de_citas_recientes(con)
    # El profesional principal de cada cita está siempre entre los suyos (las
    # de antes de poder poner varios, y por si alguno se quedó fuera).
    con.execute("""INSERT OR IGNORE INTO cita_profesionales (cita_id, profesional_id)
                   SELECT id, profesional_id FROM citas
                   WHERE profesional_id IS NOT NULL
                     AND profesional_id IN (SELECT id FROM profesionales)""")
    if not con.execute("SELECT COUNT(*) FROM cita_estados").fetchone()[0]:
        for i, (nombre, clave) in enumerate(ESTADOS_CITA, 1):
            con.execute("INSERT INTO cita_estados (nombre, orden, clave) VALUES (?,?,?)",
                        (nombre, i, clave))
    con.execute("""INSERT OR IGNORE INTO cita_estados (nombre, orden)
                   SELECT DISTINCT estado, 100 FROM citas
                   WHERE estado IS NOT NULL AND trim(estado) != ''""")
    if not con.execute("SELECT COUNT(*) FROM obra_estados").fetchone()[0]:
        for i, (nombre, activa) in enumerate(ESTADOS_OBRA, 1):
            con.execute("INSERT INTO obra_estados (nombre, activa, orden) VALUES (?,?,?)",
                        (nombre, activa, i))
    con.execute("""INSERT OR IGNORE INTO obra_estados (nombre, orden)
                   SELECT DISTINCT estado, 100 FROM obras
                   WHERE estado IS NOT NULL AND trim(estado) != ''""")
    if not con.execute("SELECT COUNT(*) FROM solicitud_procedencias").fetchone()[0]:
        for i, nombre in enumerate(PROCEDENCIAS_SOLICITUD, 1):
            con.execute("INSERT INTO solicitud_procedencias (nombre, orden) VALUES (?,?)", (nombre, i))
        # Las de antes: las que trajo el formulario (tienen IP) vienen de la web.
        con.execute("UPDATE solicitudes SET procedencia = 'Web' "
                    "WHERE (procedencia IS NULL OR procedencia = '') AND ip IS NOT NULL AND ip != ''")
    if not con.execute("SELECT COUNT(*) FROM cliente_origenes").fetchone()[0]:
        for i, nombre in enumerate(ORIGENES_CLIENTE, 1):
            con.execute("INSERT INTO cliente_origenes (nombre, orden) VALUES (?,?)", (nombre, i))
    # Gastos sin estado (los de antes, o uno que se colara sin él): el primer
    # estado que diga lo mismo que su casilla de pagado.
    con.execute("""UPDATE costes SET estado = (
                     SELECT nombre FROM gasto_estados e WHERE e.pagado = costes.pagado
                     ORDER BY COALESCE(e.clave, '') = 'validacion', orden, id LIMIT 1)
                   WHERE estado IS NULL OR estado = ''""")
    # Un presupuesto no se "rechaza", se cancela, y al cancelarlo se pide el
    # motivo. Los que quedaron rechazados pasan al nombre nuevo.
    con.execute("UPDATE presupuestos SET estado = 'cancelado' WHERE estado = 'rechazado'")
    clientes_a_la_principal(con)
    con.commit()


# Punto de partida de cada serie. El valor es el ÚLTIMO número usado, así
# que el siguiente presupuesto de 2026 sale con el 087: el 2026-09-14 el
# usuario pidió empezar ahí (antes empezaba en el 078).
#
# Se aplica como mínimo, no como valor fijo: sube el contador si va por
# detrás, pero nunca lo baja. Si ya se han hecho presupuestos por encima del
# 086, la serie sigue desde el último y no repite números.
#
# Los tests de seguridad de 2026 empiezan en el 032 (pedido el 2026-10-12;
# salían desde el 001).
SEMILLAS_CONTADOR = [("presupuestos", 2026, 86), ("tests_seguridad", 2026, 31)]


def inicializar():
    con = conexion()
    con.executescript(ESQUEMA)
    for serie, anio, ultimo in SEMILLAS_CONTADOR:
        con.execute(
            "INSERT OR IGNORE INTO contadores (serie, anio, ultimo) VALUES (?,?,?)",
            (serie, anio, ultimo))
        con.execute(
            "UPDATE contadores SET ultimo = MAX(ultimo, ?) WHERE serie = ? AND anio = ?",
            (ultimo, serie, anio))
    con.commit()
    migrar()


def filas(sql: str, params=()) -> list[dict]:
    return [dict(r) for r in conexion().execute(sql, params).fetchall()]


def fila(sql: str, params=()) -> dict | None:
    r = conexion().execute(sql, params).fetchone()
    return dict(r) if r else None


def escalar(sql: str, params=(), por_defecto=0):
    r = conexion().execute(sql, params).fetchone()
    if not r or r[0] is None:
        return por_defecto
    return r[0]


def solicitud_atendida(solicitud_id) -> None:
    """Sacar una visita o un presupuesto de una solicitud es atenderla: si
    seguía pendiente, deja de estarlo (y de contar en la campanita)."""
    if not solicitud_id:
        return
    with tx() as con:
        con.execute("UPDATE solicitudes SET estado = 'atendida' WHERE id = ? AND estado = 'pendiente'",
                    (solicitud_id,))

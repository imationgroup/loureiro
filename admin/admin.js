/* ═══════════════════════════════════════════════════════════════════════
   Panel de gestión de Loureiro Soluciones
   JS sin dependencias, igual que el resto del sitio.

   Todo lo que se pinta pasa por esc(): los datos vienen de la base y se
   insertan como HTML, así que escapar no es opcional.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
"use strict";

var API = location.hostname === "127.0.0.1" || location.hostname === "localhost"
  ? "http://127.0.0.1:8005"
  : "https://api.loureirosoluciones.es";

var $  = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

// Texto listo para comparar con lo que alguien escribe. Todos los buscadores
// pasan por aquí, así que da igual mayúsculas o minúsculas, acentos, la ñ o
// la ç, y los signos (puntos, guiones, comas, el €): «jose garcia» encuentra
// a «José García-Pérez». Se compara siempre «contiene» (pedido el 2026-12-05).
function llano(s) {
  return String(s === null || s === undefined ? "" : s)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}

/* ── Sugerencias de los buscadores ─────────────────────────────────────
   Los campos con lista (cliente, obra, presupuesto…) son <input list> con su
   <datalist>. El desplegable del navegador distingue acentos y en algunos
   móviles solo busca por el principio, así que se sustituye por uno propio que
   usa llano(): «contiene», sin mayúsculas, acentos ni signos. Las opciones se
   siguen leyendo del <datalist>, que es lo que pinta y actualiza cada vista. */
var SUGIERE = { input: null, caja: null, ops: [], i: -1 };
function sugerirCerrar() {
  if (SUGIERE.caja) SUGIERE.caja.hidden = true;
  SUGIERE.input = null; SUGIERE.ops = []; SUGIERE.i = -1;
}
function sugerirElegir(valor) {
  var inp = SUGIERE.input;
  sugerirCerrar();
  if (!inp) return;
  inp.value = valor;
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  inp.dispatchEvent(new Event("change", { bubbles: true }));
}
function sugerirPintar(inp) {
  var dl = document.getElementById(inp.dataset.lista);
  if (!dl) return sugerirCerrar();
  var q = llano(inp.value);
  var ops = $$("option", dl).map(function (o) { return o.value; })
    .filter(function (v) { return !q || llano(v).indexOf(q) >= 0; });
  // Ya elegido: no se vuelve a ofrecer lo mismo encima.
  if (ops.length === 1 && ops[0] === inp.value) ops = [];
  ops = ops.slice(0, 60);
  if (!SUGIERE.caja) {
    SUGIERE.caja = document.createElement("div");
    SUGIERE.caja.className = "sugiere";
    SUGIERE.caja.setAttribute("role", "listbox");
    document.body.appendChild(SUGIERE.caja);
    // mousedown, no click: el clic llegaría tarde, con el campo ya sin foco.
    SUGIERE.caja.addEventListener("mousedown", function (e) {
      var b = e.target.closest("[data-v]");
      e.preventDefault();
      if (b) sugerirElegir(SUGIERE.ops[Number(b.dataset.v)]);
    });
  }
  SUGIERE.input = inp; SUGIERE.ops = ops; SUGIERE.i = -1;
  if (!ops.length) { SUGIERE.caja.hidden = true; return; }
  SUGIERE.caja.innerHTML = ops.map(function (v, i) {
    return '<div class="sugiere__op" role="option" data-v="' + i + '">' + esc(v) + "</div>";
  }).join("");
  // Debajo del campo; encima si abajo no cabe y arriba hay más sitio.
  var r = inp.getBoundingClientRect();
  var abajo = window.innerHeight - r.bottom, haciaAbajo = abajo > 220 || abajo >= r.top;
  var c = SUGIERE.caja.style;
  c.left = r.left + "px";
  c.width = Math.max(r.width, 220) + "px";
  c.top = haciaAbajo ? (r.bottom + 2) + "px" : "";
  c.bottom = haciaAbajo ? "" : (window.innerHeight - r.top + 2) + "px";
  c.maxHeight = Math.max(140, Math.min(320, (haciaAbajo ? abajo : r.top) - 12)) + "px";
  SUGIERE.caja.hidden = false;
}
function sugerirMarcar(paso) {
  var n = SUGIERE.ops.length;
  if (!n || !SUGIERE.caja || SUGIERE.caja.hidden) return false;
  SUGIERE.i = (SUGIERE.i + paso + n) % n;
  $$(".sugiere__op", SUGIERE.caja).forEach(function (el, i) {
    el.classList.toggle("is-on", i === SUGIERE.i);
    if (i === SUGIERE.i) el.scrollIntoView({ block: "nearest" });
  });
  return true;
}
// Al enfocar un campo con lista se le quita la del navegador (su id pasa a
// data-lista) y desde ahí manda la nuestra.
document.addEventListener("focusin", function (e) {
  var inp = e.target;
  if (!(inp instanceof HTMLInputElement)) return;
  if (inp.getAttribute("list")) {
    inp.dataset.lista = inp.getAttribute("list");
    inp.removeAttribute("list");
    inp.setAttribute("autocomplete", "off");
  }
  if (inp.dataset.lista) sugerirPintar(inp);
});
// Solo lo que teclea la persona: el «input» que lanza sugerirElegir no
// vuelve a abrir la lista.
document.addEventListener("input", function (e) {
  if (e.isTrusted && e.target.dataset && e.target.dataset.lista) sugerirPintar(e.target);
});
document.addEventListener("keydown", function (e) {
  if (!SUGIERE.input || e.target !== SUGIERE.input) return;
  if (e.key === "ArrowDown" && sugerirMarcar(1)) e.preventDefault();
  else if (e.key === "ArrowUp" && sugerirMarcar(-1)) e.preventDefault();
  else if (e.key === "Enter" && SUGIERE.i >= 0 && !SUGIERE.caja.hidden) {
    e.preventDefault();
    sugerirElegir(SUGIERE.ops[SUGIERE.i]);
  } else if (e.key === "Escape" && !SUGIERE.caja.hidden) {
    e.stopPropagation();
    SUGIERE.caja.hidden = true;
  }
}, true);
document.addEventListener("focusout", function (e) { if (e.target === SUGIERE.input) sugerirCerrar(); });
window.addEventListener("resize", sugerirCerrar);
document.addEventListener("scroll", function (e) {
  if (SUGIERE.caja && !SUGIERE.caja.contains(e.target)) sugerirCerrar();
}, true);

function esc(v) {
  if (v === null || v === undefined) return "";
  return String(v).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function eur(n) {
  return (Number(n) || 0).toLocaleString("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
}
function num(n) { return (Number(n) || 0).toLocaleString("es-ES", { maximumFractionDigits: 2 }); }
function fecha(f) { return f ? String(f).slice(0, 10).split("-").reverse().join("/") : ""; }
// La fecha y, si la tiene (y no es las 00:00), la hora: «03/12/2026 08:30».
function fechaYHora(f) {
  var h = /[T ](\d{2}:\d{2})/.exec(String(f || ""));
  return fecha(f) + (h && h[1] !== "00:00" ? " " + h[1] : "");
}

var ico = {
  panel:'<path d="M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z"/>',
  buzon:'<path d="M4 4h16v12H4z"/><path d="M4 4l8 7 8-7"/>',
  llave:'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9"/><path d="M17 6l3 3"/><path d="M15 8l2 2"/>',
  gente:'<path d="M16 20v-2a4 4 0 0 0-8 0v2"/><circle cx="12" cy="8" r="4"/>',
  casco:'<path d="M3 18h18"/><path d="M5 18v-4a7 7 0 0 1 14 0v4"/><path d="M10 7V4h4v3"/>',
  obra:'<path d="M3 21V9l9-6 9 6v12"/><path d="M9 21v-7h6v7"/>',
  euro:'<path d="M17 6a6 6 0 1 0 0 12"/><path d="M4 10h9M4 14h9"/>',
  caja:'<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
  camion:'<rect x="1" y="6" width="13" height="10"/><path d="M14 9h4l3 3v4h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  libro:'<path d="M4 4h14a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2z"/><path d="M8 8h8M8 12h8"/>',
  mas:'<path d="M12 5v14M5 12h14"/>',
  lapiz:'<path d="M17 3l4 4L8 20H4v-4z"/>',
  papelera:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  ojo:'<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/>',
  flechas:'<path d="M7 10l5-5 5 5M7 14l5 5 5-5"/>',
  doc:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  recibo:'<path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2z"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  descarga:'<path d="M12 3v12"/><path d="M7 12l5 5 5-5"/><path d="M4 20h16"/>',
  mapa:'<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  calendario:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  sincro:'<path d="M4 12a8 8 0 0 1 14-5.3L20 8"/><path d="M20 3v5h-5"/><path d="M20 12a8 8 0 0 1-14 5.3L4 16"/><path d="M4 21v-5h5"/>',
  proforma:'<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 14h6M12 11v6"/>',
  altaCliente:'<path d="M14 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="3.5"/><path d="M18 8v6M15 11h6"/>',
  normas:'<path d="M6 3h11a2 2 0 0 1 2 2v16H8a2 2 0 0 1-2-2z"/><path d="M6 17h13"/><path d="M10 7h6M10 11h6"/>',
  manual:'<path d="M12 7c0-1.5-2-2.5-5-2.5H3v13h4c3 0 5 1 5 2.5"/><path d="M12 7c0-1.5 2-2.5 5-2.5h4v13h-4c-3 0-5 1-5 2.5"/><path d="M12 7v13"/>',
  arriba:'<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  abajo:'<path d="M12 5v14"/><path d="M6 13l6 6 6-6"/>',
  firma:'<path d="M3 17c3 0 4-9 7-9s3 9 6 9c2 0 3-2 5-3"/><path d="M3 21h18"/>',
  whatsapp:'<path d="M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z"/>',
  nota:'<path d="M5 3h14v12l-6 6H5z"/><path d="M13 21v-6h6"/><path d="M8 8h8M8 12h5"/>',
  reloj:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  campana:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  play:'<path d="M8 5l11 7-11 7z"/>',
  pausa:'<path d="M9 5h3v14H9zM15 5h3v14h-3z"/>',
  grafico:'<path d="M4 20V11M10 20V4M16 20v-6M3 20h18"/>',
  etiqueta:'<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  estrella:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  clip:'<path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>',
  camara:'<path d="M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>',
  ok:'<path d="M20 6L9 17l-5-5"/>',
  no:'<path d="M18 6L6 18M6 6l12 12"/>',
  equipo:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  engranaje:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
};
function svg(d, cls) {
  return '<svg viewBox="0 0 24 24" ' + (cls ? 'class="' + cls + '" ' : "") + 'aria-hidden="true">' + d + "</svg>";
}

/* ── Cliente de API ───────────────────────────────────────────────────── */
// La sesión se guarda en el navegador. Con «mantener la sesión iniciada» va a
// localStorage, que sobrevive a cerrar el navegador; sin marcar, a
// sessionStorage, que se borra al cerrar la pestaña. El servidor hace lo mismo
// por su lado: la sesión recordada dura días y la otra, horas.
function guardado(clave) {
  try { return sessionStorage.getItem(clave) || localStorage.getItem(clave) || ""; }
  catch (e) { return ""; }
}
function guardar(clave, valor, recordar) {
  try {
    (recordar ? localStorage : sessionStorage).setItem(clave, valor);
    (recordar ? sessionStorage : localStorage).removeItem(clave);
  } catch (e) {}
}
function olvidar(clave) {
  try { localStorage.removeItem(clave); sessionStorage.removeItem(clave); } catch (e) {}
}

// «Ver como»: Equipo abre una pestaña con …/admin/#vercomo=<sesión> para ver
// el panel como lo ve un miembro. Esa sesión se guarda solo en la
// sessionStorage de esta pestaña, sin tocar la localStorage: la sesión del
// administrador sigue intacta en las demás pestañas.
var VER_COMO = false;
try {
  var mVer = /^#vercomo=([\w-]+)$/.exec(location.hash);
  if (mVer) {
    sessionStorage.setItem("loureiro_token", mVer[1]);
    sessionStorage.setItem("loureiro_vercomo", "1");
    sessionStorage.removeItem("loureiro_email");
    // Fuera de la barra de direcciones y del historial.
    history.replaceState(null, "", location.pathname + location.search);
  }
  VER_COMO = sessionStorage.getItem("loureiro_vercomo") === "1";
} catch (e) {}

var token = guardado("loureiro_token");

// Una pestaña abierta con Ctrl+clic no hereda la sessionStorage de la otra:
// sin «mantener la sesión iniciada» pediría la contraseña otra vez. Al
// arrancar sin sesión se pregunta a las pestañas abiertas del panel, y la que
// la tenga la pasa. Solo entre pestañas de este mismo origen.
var canalSesion = null;
try { canalSesion = new BroadcastChannel("loureiro-sesion"); } catch (e) {}
if (canalSesion) canalSesion.addEventListener("message", function (ev) {
  // Una pestaña de «ver como» no reparte su sesión: es de otra persona.
  if (ev.data === "pide" && token && !VER_COMO) {
    canalSesion.postMessage({ token: token, email: guardado("loureiro_email") });
  }
});
function pedirSesion() {
  return new Promise(function (listo) {
    if (token || !canalSesion) return listo();
    var plazo = setTimeout(listo, 400);
    canalSesion.addEventListener("message", function recibir(ev) {
      if (!ev.data || !ev.data.token || token) return;
      clearTimeout(plazo);
      canalSesion.removeEventListener("message", recibir);
      token = ev.data.token;
      guardar("loureiro_token", token, false);
      if (ev.data.email) guardar("loureiro_email", ev.data.email, false);
      listo();
    });
    canalSesion.postMessage("pide");
  });
}

// Usuario de la sesión, con su rol y sus módulos. Lo da el servidor al entrar
// (/login) o al recargar (/yo). Con esto se pinta el menú, pero quien decide
// de verdad qué se ve es el servidor: esconder una pestaña no protege nada.
var YO = null;
// Categorías de gasto en las que se pide el proveedor. La misma lista que
// CATEGORIAS_CON_PROVEEDOR en listas.py.
var CATEGORIAS_CON_PROVEEDOR = ["material", "subcontrata", "desplazamiento", "empresa", "otros"];
// En quién empieza el responsable de lo nuevo: lo dice el servidor (Andrés
// Alonso Martínez, si está en Equipo). A un miembro, siempre él mismo.
function respDefecto() { return (YO && (YO.responsable_defecto || YO.id)) || ""; }
function esAdmin() { return !!YO && YO.rol === "admin"; }
// Ver clientes es un permiso (Equipo → Clientes). Sin él no sale nada de
// ningún cliente en ninguna parte: ni columnas, ni campos, ni filtros. El
// servidor tampoco los manda; esto solo evita huecos vacíos en pantalla.
function veClientes() { return esAdmin() || !!(YO && YO.ve_clientes); }
// Lo presupuestado de una obra (y el margen, que lo delata) solo lo ve el
// administrador. El servidor tampoco se lo manda a los miembros.
function veImporteObra() { return esAdmin(); }
function esDeCliente(c) {
  return c.c === "cliente_id" || c.c === "_cliente" || c.tipo === "clienteObra" ||
         c.de === "clientes" || c.de === "tiempos/clientes";
}
// Debajo del título de una obra: el cliente (si se puede ver) y la población.
function lugarObra(o) {
  var partes = [];
  if (veClientes()) partes.push(o.cliente || "sin cliente");
  if (o.ciudad) partes.push(o.ciudad);
  return esc(partes.join(" · "));
}

// Las sociedades (Configuración, solo el administrador las cambia): cada una
// con sus impuestos y sus datos de emisor. Se cargan al entrar.
var CONFIG = { sociedades: [] };
var SOC_BASE = { id: 1, nombre: "Loureiro Soluciones", opera_con_iva: true, presupuestos_con_iva: true,
                 irpf_pct: 0, irpf_activo: true, iva_defecto: 21, activa: true };
function cargarConfiguracion() {
  return api("/api/admin/configuracion")
    .then(function (c) { CONFIG = c; pintarSociedades(); })
    .catch(function () {});
}
function sociedadDe(id) {
  return CONFIG.sociedades.filter(function (s) { return String(s.id) === String(id || 1); })[0] ||
         CONFIG.sociedades[0] || SOC_BASE;
}
// Con una sola sociedad el panel no habla de ellas: ni columnas ni casillas.
// Tampoco cuenta una desactivada que no tenga nada suyo.
function enUso() { return CONFIG.sociedades.filter(function (s) { return s.en_uso; }); }
function activas() { return CONFIG.sociedades.filter(function (s) { return s.activa; }); }
function variasSociedades() { return enUso().length > 1; }
function nombreSociedad(id) { var s = sociedadDe(id); return s.marca || s.nombre; }
// La elegida arriba del menú (0 = todas). Solo la usa el administrador.
var SOCIEDAD = 0;
try { SOCIEDAD = Number(localStorage.getItem("loureiro_sociedad")) || 0; } catch (e) {}
function socElegida() {
  return esAdmin() && activas().length > 1 && activas().some(function (s) { return s.id === SOCIEDAD; }) ? SOCIEDAD : 0;
}
function deSociedad(f) { return !socElegida() || Number(f.sociedad_id || 1) === socElegida(); }
function qsSociedad() { return socElegida() ? "&sociedad=" + socElegida() : ""; }
function tagSociedad(id) {
  return variasSociedades() && !socElegida() ? ' <span class="tag tag--soc">' + esc(nombreSociedad(id)) + "</span>" : "";
}
function pintarSociedades() {
  var caja = $("#sel-sociedad");
  caja.hidden = !(esAdmin() && activas().length > 1);
  if (caja.hidden) { caja.innerHTML = ""; return; }
  caja.innerHTML = '<label for="soc-ver">Sociedad</label><select id="soc-ver"><option value="0">Todas</option>' +
    activas().map(function (s) {
      return '<option value="' + s.id + '"' + (s.id === socElegida() ? " selected" : "") + ">" + esc(s.marca || s.nombre) + "</option>";
    }).join("") + "</select>";
  $("#soc-ver").addEventListener("change", function () {
    SOCIEDAD = Number(this.value);
    try { localStorage.setItem("loureiro_sociedad", SOCIEDAD); } catch (e) {}
    ir(vistaActual);
  });
}
// Opciones de un desplegable de sociedad: las activas y la puesta.
function opsSociedad(puesta) {
  return CONFIG.sociedades.filter(function (s) { return s.activa || String(s.id) === String(puesta); })
    .map(function (s) { return { v: String(s.id), t: s.nombre + (s.activa ? "" : " (desactivada)") }; });
}
// Las sociedades que cuentan en lo que se está viendo.
function socsAlaVista(id) {
  return id ? [sociedadDe(id)] : socElegida() ? [sociedadDe(socElegida())]
    : enUso().length ? enUso() : [SOC_BASE];
}

// Cómo van ingresos, gastos y márgenes: sin IVA si la sociedad opera con IVA
// (el IVA es de Hacienda) y con IVA si no (lo que pone el tique es lo que sale
// de caja). Lo calcula el servidor; aquí solo se dice en las etiquetas.
function operaIva(id) { return sociedadDe(id).opera_con_iva; }
function etiquetaIva(id) {
  var v = socsAlaVista(id), con = v.filter(function (s) { return s.opera_con_iva; }).length;
  return con === v.length ? "sin IVA" : con ? "IVA según sociedad" : "con IVA";
}

// IRPF de cada sociedad: un porcentaje del beneficio, no de lo facturado. El
// IRPF de un autónomo grava el rendimiento neto (ingresos − gastos); la
// retención de las facturas es un adelanto de ese impuesto, no otro aparte.
// Si el margen es negativo, no hay IRPF. Con el IRPF apagado, como si fuera 0 %
// (el porcentaje sigue guardado para cuando se encienda).
function pctIrpf(id) { var s = sociedadDe(id); return s.irpf_activo === false ? 0 : Number(s.irpf_pct) || 0; }
function hayIrpf(id) { return socsAlaVista(id).some(function (s) { return pctIrpf(s.id) > 0; }); }
// «20 %», o nada si cada sociedad tiene el suyo.
function txtIrpf() {
  var p = socsAlaVista().map(function (s) { return pctIrpf(s.id); });
  return p.every(function (x) { return x === p[0]; }) ? p[0] + " %" : "";
}
function irpfDe(margen, id) {
  return margen > 0 && pctIrpf(id) > 0 ? Math.round(margen * pctIrpf(id)) / 100 : 0;
}
// El de varias a la vez: cada sociedad paga por lo que gana ella.
function irpfDeVarias(porSociedad) {
  return (porSociedad || []).reduce(function (a, x) {
    return a + irpfDe((x.ingresos || 0) - (x.gastos || 0), x.sociedad_id);
  }, 0);
}
function margenNeto(margen, id) { return margen - irpfDe(margen, id); }
// Texto debajo del margen de una obra: el % y lo que se lleva el IRPF.
function notaMargen(margen, venta, id) {
  var neto = margenNeto(margen, id), irpf = irpfDe(margen, id), partes = [];
  if (venta) partes.push(Math.round(neto / venta * 100) + "%");
  if (irpf) partes.push("IRPF −" + eur(irpf));
  return partes.length ? '<div style="font-size:.76rem;color:var(--muted)">' + partes.join(" · ") + "</div>" : "";
}
function etiquetaMargen() { return hayIrpf() ? "Margen tras IRPF" : "Margen"; }
function puedeVer(k) {
  if (!YO) return false;
  if (MODULOS[k] && MODULOS[k].permiso) k = MODULOS[k].permiso;
  if (k === "dashboard") return true;
  if (k === "equipo" || k === "configuracion") return esAdmin();
  // Categorías y estados (de gastos y de obras) son de toda la empresa: solo
  // los toca el administrador. El servidor también lo exige.
  if (k === "admin") return esAdmin();
  // Los estatutos, solo quien tenga el permiso marcado en Equipo (por defecto
  // no). Pasa por la comprobación normal de permisos de más abajo.
  // La documentación la lee todo el mundo: son instrucciones de trabajo, no
  // datos de nadie.
  if (k === "documentacion" || k === "guia") return true;
  // Las proformas se quitaron del panel (pedido el 2026-12-05): el flujo va
  // de la obra a la factura. Las que hubiera siguen en la base, sin tocarlas.
  if (k === "proformas") return false;
  // Almacén y estatutos, igual (pedido el 2026-12-05): fuera del panel, con
  // sus datos intactos en la base.
  if (k === "stock" || k === "estatutos") return false;
  if (k === "trabajos") return ["visitas", "presupuestos", "obras", "facturas"].some(puedeVer);
  if (esAdmin()) return true;
  // Gastos lo tiene todo el mundo: cualquier miembro imputa gastos a las obras
  // en las que trabaja. El módulo marcado en Equipo da además los de empresa.
  if (k === "costes") return true;
  // Tareas también: ahí le llegan, por ejemplo, las citas nuevas en sus obras.
  if (k === "tareas") return true;
  if (k === "ingresos") return YO.permisos.indexOf("facturas") >= 0 || YO.permisos.indexOf("contabilidad") >= 0;
  return YO.permisos.indexOf(k) >= 0;
}

function api(ruta, opciones) {
  opciones = opciones || {};
  var cab = { "Content-Type": "application/json" };
  if (token) cab.Authorization = "Bearer " + token;
  return fetch(API + ruta, {
    method: opciones.metodo || "GET",
    headers: cab,
    body: opciones.datos ? JSON.stringify(opciones.datos) : undefined
  }).then(function (r) {
    if (r.status === 401) { salir(true); throw new Error("Sesión caducada"); }
    if (r.status === 204) return null;
    return r.json().then(function (j) {
      if (!r.ok) throw new Error((j && j.detail) || ("Error " + r.status));
      return j;
    }).catch(function (e) {
      if (!r.ok) throw new Error(e.message || ("Error " + r.status));
      throw e;
    });
  });
}

/* ── Login ────────────────────────────────────────────────────────────── */
var loginForm = $("#login-form");
try { $("#li-recordar").checked = localStorage.getItem("loureiro_recordar") !== "0"; } catch (e) {}
loginForm.addEventListener("submit", function (e) {
  e.preventDefault();
  var aviso = $("#login-aviso"), btn = $("#li-btn");
  aviso.hidden = true;
  btn.disabled = true; btn.textContent = "Entrando…";

  var recordar = $("#li-recordar").checked;
  api("/api/admin/login", {
    metodo: "POST",
    datos: { email: $("#li-email").value.trim(), password: $("#li-pass").value,
             recordar: recordar }
  }).then(function (r) { entrarCon(r, recordar); }).catch(function (err) {
    aviso.textContent = err.message;
    aviso.hidden = false;
  }).finally(function () {
    btn.disabled = false; btn.textContent = "Entrar";
    $("#li-pass").value = "";
  });
});

function entrarCon(r, recordar) {
  token = r.token;
  YO = r.usuario;
  guardar("loureiro_token", token, recordar);
  guardar("loureiro_email", r.email, recordar);
  // La casilla se queda como la dejaste para la próxima vez.
  try { localStorage.setItem("loureiro_recordar", recordar ? "1" : "0"); } catch (e) {}
  arrancar(true);
}

function salir(silencioso) {
  var t = token;
  token = "";
  YO = null;
  if (VER_COMO) {
    // Solo se cierra esta pestaña: la localStorage es la del administrador.
    try {
      ["loureiro_token", "loureiro_email", "loureiro_vercomo"].forEach(function (k) { sessionStorage.removeItem(k); });
    } catch (e) {}
    // Primero se cierra la sesión en el servidor y luego la pestaña: si se
    // cierra antes, la petición se corta y la sesión seguiría viva.
    var cerrada = t ? fetch(API + "/api/admin/logout", { method: "POST", keepalive: true,
      headers: { Authorization: "Bearer " + t } }).catch(function(){}) : Promise.resolve();
    cerrada.then(function () { window.close(); });
    // Si el navegador no deja cerrarla, se queda avisando.
    document.body.innerHTML = '<div style="max-width:420px;margin:18vh auto;padding:0 20px;font-family:sans-serif;' +
      'text-align:center;color:#9AA2B1;line-height:1.6"><p style="font-size:1.1rem;color:#fff">Has dejado de ver el panel ' +
      "como otra persona.</p><p>Puedes cerrar esta pestaña.</p></div>";
    return;
  }
  olvidar("loureiro_token");
  olvidar("loureiro_email");
  if (!silencioso && t) {
    fetch(API + "/api/admin/logout", { method: "POST", headers: { Authorization: "Bearer " + t } }).catch(function(){});
  }
  $("#app").hidden = true;
  $("#login").hidden = false;
  mostrarAcceso("login");
  cerrarCampana();
  document.title = "Panel de gestión · Loureiro Soluciones";
}
$("#btn-salir").addEventListener("click", function () { salir(false); });

/* ── He olvidado mi contraseña y enlaces de invitación ────────────────── */
function mostrarAcceso(cual) {
  ["login", "recuperar", "clave"].forEach(function (k) { $("#" + k + "-form").hidden = k !== cual; });
  $("#login-aviso").hidden = true;
  $("#login-titulo").textContent = cual === "recuperar" ? "Recuperar la contraseña"
                                 : cual === "clave" ? "Crea tu contraseña" : "Panel de gestión";
  $("#login-sub").textContent = cual === "recuperar" ? "Te mandamos un enlace para cambiarla."
                              : cual === "clave" ? "" : "Acceso restringido.";
}
function avisoAcceso(texto, tipo) {
  var a = $("#login-aviso");
  a.className = "aviso " + (tipo === "ok" ? "aviso--ok" : "aviso--err");
  a.textContent = texto;
  a.hidden = false;
}

$("#li-olvido").addEventListener("click", function () {
  mostrarAcceso("recuperar");
  $("#re-email").value = $("#li-email").value;
  $("#re-email").focus();
});
$("#re-volver").addEventListener("click", function () { mostrarAcceso("login"); });
$("#recuperar-form").addEventListener("submit", function (e) {
  e.preventDefault();
  var btn = $("#re-btn"), email = $("#re-email").value.trim();
  if (!email) { avisoAcceso("Escribe tu correo."); return; }
  btn.disabled = true;
  api("/api/admin/recuperar", { metodo: "POST", datos: { email: email } }).then(function () {
    // El servidor contesta lo mismo exista o no el correo, y aquí también:
    // la pantalla no sirve para averiguar quién tiene cuenta.
    avisoAcceso("Si ese correo tiene acceso al panel, te acaba de llegar un enlace para " +
                "cambiar la contraseña. Caduca en 2 horas.", "ok");
  }).catch(function (err) { avisoAcceso(err.message); })
    .finally(function () { btn.disabled = false; });
});

// Enlace de invitación o de recuperación: …/admin/#clave=XXXX
var claveToken = "";
function abrirEnlaceClave() {
  var m = /^#clave=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!m) return false;
  claveToken = m[1];
  // Fuera de la barra de direcciones y del historial: es de un solo uso y no
  // tiene que quedarse a la vista ni volver con el botón de atrás.
  history.replaceState(null, "", location.pathname);
  $("#app").hidden = true;
  $("#login").hidden = false;
  mostrarAcceso("clave");
  $("#cl-hola").textContent = "Comprobando el enlace…";
  api("/api/admin/clave/comprobar", { metodo: "POST", datos: { token: claveToken } }).then(function (r) {
    $("#login-titulo").textContent = r.tipo === "recuperar" ? "Cambia tu contraseña" : "Crea tu contraseña";
    $("#cl-hola").innerHTML = "Hola" + (r.nombre ? " <b>" + esc(r.nombre) + "</b>" : "") +
      ". Tu usuario para entrar es <b>" + esc(r.email) + "</b>.";
    $("#cl-pass").focus();
  }).catch(function (err) {
    $("#cl-hola").textContent = "";
    $("#cl-btn").disabled = true;
    avisoAcceso(err.message);
  });
  return true;
}
$("#clave-form").addEventListener("submit", function (e) {
  e.preventDefault();
  var p1 = $("#cl-pass").value, p2 = $("#cl-pass2").value, btn = $("#cl-btn");
  if (p1.length < 10) { avisoAcceso("La contraseña tiene que tener al menos 10 caracteres."); return; }
  if (p1 !== p2) { avisoAcceso("Las dos contraseñas no coinciden."); return; }
  btn.disabled = true; btn.textContent = "Guardando…";
  api("/api/admin/clave", { metodo: "POST", datos: { token: claveToken, password: p1 } })
    .then(function (r) {
      claveToken = "";
      $("#cl-pass").value = ""; $("#cl-pass2").value = "";
      entrarCon(r, true);
    })
    .catch(function (err) { avisoAcceso(err.message); })
    .finally(function () { btn.disabled = false; btn.textContent = "Guardar y entrar"; });
});

/* ── Definición de los módulos ────────────────────────────────────────── */
var CATEGORIAS_PRO = ["Electricista", "Albañil", "Fontanero", "Pintor", "Carpintero",
  "Climatización", "Instalador de pellets", "Limpieza", "Yesero", "Soldador",
  "Cristalero", "Cerrajero", "Jardinero", "Otro"];

var ESTADOS_SOL  = ["pendiente", "atendida", "descartada"];
var TIPOS_CITA   = ["visita", "presupuesto", "obra", "revisión", "otro"];
var QUIEN_CANCELA = ["cliente", "profesional", "empresa"];
var IVAS = [{ v: 21, t: "21 %" }, { v: 10, t: "10 %" }, { v: 0, t: "0 %" }];
// Desplegable de IVA para las líneas de los documentos. Un tipo antiguo que no
// esté en la lista (un 4 %) se conserva como opción: si no, al guardar se
// cambiaría sin que nadie lo decidiera.
function opcionesIva(v) {
  var ops = IVAS.slice();
  if (v !== "" && v !== null && v !== undefined &&
      !ops.some(function (o) { return Number(o.v) === Number(v); })) ops.push({ v: Number(v), t: v + " %" });
  return ops.map(function (o) {
    return '<option value="' + o.v + '"' + (Number(o.v) === Number(v) ? " selected" : "") + ">" + esc(o.t) + "</option>";
  }).join("");
}

/* ── Provincias y municipios ──────────────────────────────────────────────
   Ourense va con sus 92 concellos completos porque es la zona de trabajo.
   Del resto se incluyen las localidades principales; el campo admite
   escribir libremente, así que la lista orienta pero no limita.        */
var PROVINCIAS = ["Ourense", "Pontevedra", "A Coruña", "Lugo",
  "Álava", "Albacete", "Alicante", "Almería", "Asturias", "Ávila", "Badajoz",
  "Baleares", "Barcelona", "Burgos", "Cáceres", "Cádiz", "Cantabria",
  "Castellón", "Ceuta", "Ciudad Real", "Córdoba", "Cuenca", "Girona",
  "Granada", "Guadalajara", "Guipúzcoa", "Huelva", "Huesca", "Jaén",
  "La Rioja", "Las Palmas", "León", "Lleida", "Madrid", "Málaga", "Melilla",
  "Murcia", "Navarra", "Palencia", "Salamanca", "Santa Cruz de Tenerife",
  "Segovia", "Sevilla", "Soria", "Tarragona", "Teruel", "Toledo", "Valencia",
  "Valladolid", "Vizcaya", "Zamora", "Zaragoza"];

// Los dos primeros dígitos del código postal son la provincia. Con esto, al
// escribir el CP la provincia se pone sola y no hay que buscarla en la lista.
var PROVINCIA_POR_CP = {
  "01": "Álava", "02": "Albacete", "03": "Alicante", "04": "Almería",
  "05": "Ávila", "06": "Badajoz", "07": "Baleares", "08": "Barcelona",
  "09": "Burgos", "10": "Cáceres", "11": "Cádiz", "12": "Castellón",
  "13": "Ciudad Real", "14": "Córdoba", "15": "A Coruña", "16": "Cuenca",
  "17": "Girona", "18": "Granada", "19": "Guadalajara", "20": "Guipúzcoa",
  "21": "Huelva", "22": "Huesca", "23": "Jaén", "24": "León", "25": "Lleida",
  "26": "La Rioja", "27": "Lugo", "28": "Madrid", "29": "Málaga",
  "30": "Murcia", "31": "Navarra", "32": "Ourense", "33": "Asturias",
  "34": "Palencia", "35": "Las Palmas", "36": "Pontevedra", "37": "Salamanca",
  "38": "Santa Cruz de Tenerife", "39": "Cantabria", "40": "Segovia",
  "41": "Sevilla", "42": "Soria", "43": "Tarragona", "44": "Teruel",
  "45": "Toledo", "46": "Valencia", "47": "Valladolid", "48": "Vizcaya",
  "49": "Zamora", "50": "Zaragoza", "51": "Ceuta", "52": "Melilla"
};

// La provincia de un código postal, o "" si no lo dice (CP a medio escribir
// o inventado). Devolver "" es a propósito: así no se pisa lo que haya.
function provinciaDeCP(cp) {
  var cifras = String(cp || "").replace(/[^0-9]/g, "");
  return cifras.length >= 2 ? (PROVINCIA_POR_CP[cifras.slice(0, 2)] || "") : "";
}

var MUNICIPIOS = {
  "Ourense": ["Allariz","Amoeiro","A Arnoia","Avión","Baltar","Bande",
    "Baños de Molgas","Barbadás","O Barco de Valdeorras","Beade","Beariz",
    "Os Blancos","Boborás","A Bola","O Bolo","Calvos de Randín",
    "Carballeda de Avia","Carballeda de Valdeorras","O Carballiño","Cartelle",
    "Castrelo de Miño","Castrelo do Val","Castro Caldelas","Celanova","Cenlle",
    "Chandrexa de Queixa","Coles","Cortegada","Cualedro","Entrimo","Esgos",
    "Gomesende","A Gudiña","O Irixo","Larouco","Laza","Leiro","Lobeira",
    "Lobios","Maceda","Manzaneda","Maside","Melón","A Merca","A Mezquita",
    "Montederramo","Monterrei","Muíños","Nogueira de Ramuín","Oímbra","Ourense",
    "Paderne de Allariz","Padrenda","Parada de Sil","O Pereiro de Aguiar",
    "A Peroxa","Petín","Piñor","A Pobra de Trives","Pontedeva","Porqueira",
    "Punxín","Quintela de Leirado","Rairiz de Veiga","Ramirás","Ribadavia",
    "Riós","A Rúa","Rubiá","San Amaro","San Cibrao das Viñas",
    "San Cristovo de Cea","San Xoán de Río","Sandiás","Sarreaus","Taboadela","A Teixeira","Toén",
    "Trasmiras","A Veiga","Verea","Verín","Viana do Bolo","Vilamarín",
    "Vilamartín de Valdeorras","Vilar de Barrio","Vilar de Santos","Vilardevós",
    "Vilariño de Conso","Xinzo de Limia","Xunqueira de Ambía",
    "Xunqueira de Espadanedo"],
  "Pontevedra": ["Vigo","Pontevedra","Vilagarcía de Arousa","Redondela",
    "Cangas","Marín","Ponteareas","A Estrada","Lalín","Poio","Nigrán","Moaña",
    "Tui","O Porriño","Baiona","Cambados","Gondomar","Sanxenxo","Silleda",
    "A Guarda","Salvaterra de Miño","Bueu","Mos","Caldas de Reis"],
  "A Coruña": ["A Coruña","Santiago de Compostela","Ferrol","Narón","Oleiros",
    "Arteixo","Culleredo","Ribeira","Carballo","Ames","Cambre","Boiro",
    "Betanzos","Sada","As Pontes de García Rodríguez","Noia","Cee","Melide",
    "Ordes","Padrón","Muros","Fene","Carral"],
  "Lugo": ["Lugo","Monforte de Lemos","Viveiro","Vilalba","Sarria","Foz",
    "Ribadeo","Burela","Chantada","Guitiriz","Mondoñedo","A Fonsagrada",
    "Becerreá","Palas de Rei","Monterroso","Quiroga"]
};

// Localidades sueltas para el resto de provincias: la capital y poco más.
["Álava:Vitoria-Gasteiz","Albacete:Albacete","Alicante:Alicante|Elche|Torrevieja|Benidorm",
 "Almería:Almería|Roquetas de Mar|El Ejido","Asturias:Oviedo|Gijón|Avilés|Langreo",
 "Ávila:Ávila","Badajoz:Badajoz|Mérida|Don Benito","Baleares:Palma|Ibiza|Manacor|Calvià",
 "Barcelona:Barcelona|Badalona|Sabadell|Terrassa|Hospitalet de Llobregat|Mataró",
 "Burgos:Burgos|Miranda de Ebro","Cáceres:Cáceres|Plasencia","Cádiz:Cádiz|Jerez de la Frontera|Algeciras|San Fernando",
 "Cantabria:Santander|Torrelavega|Camargo","Castellón:Castellón de la Plana|Vila-real|Burriana",
 "Ceuta:Ceuta","Ciudad Real:Ciudad Real|Puertollano|Tomelloso","Córdoba:Córdoba|Lucena|Puente Genil",
 "Cuenca:Cuenca","Girona:Girona|Figueres|Blanes|Lloret de Mar","Granada:Granada|Motril|Almuñécar",
 "Guadalajara:Guadalajara|Azuqueca de Henares","Guipúzcoa:San Sebastián|Irún|Errenteria",
 "Huelva:Huelva|Almonte|Lepe","Huesca:Huesca|Monzón|Barbastro","Jaén:Jaén|Linares|Andújar",
 "La Rioja:Logroño|Calahorra","Las Palmas:Las Palmas de Gran Canaria|Telde|Arrecife|Puerto del Rosario",
 "León:León|Ponferrada|San Andrés del Rabanedo","Lleida:Lleida|Balaguer",
 "Madrid:Madrid|Móstoles|Alcalá de Henares|Fuenlabrada|Leganés|Getafe|Alcorcón|Torrejón de Ardoz",
 "Málaga:Málaga|Marbella|Mijas|Vélez-Málaga|Fuengirola|Torremolinos|Estepona",
 "Melilla:Melilla","Murcia:Murcia|Cartagena|Lorca|Molina de Segura",
 "Navarra:Pamplona|Tudela|Barañáin","Palencia:Palencia","Salamanca:Salamanca|Béjar",
 "Santa Cruz de Tenerife:Santa Cruz de Tenerife|San Cristóbal de La Laguna|Arona|Adeje",
 "Segovia:Segovia","Sevilla:Sevilla|Dos Hermanas|Alcalá de Guadaíra|Utrera",
 "Soria:Soria","Tarragona:Tarragona|Reus|Salou|Tortosa","Teruel:Teruel|Alcañiz",
 "Toledo:Toledo|Talavera de la Reina|Illescas","Valencia:Valencia|Torrent|Gandía|Paterna|Sagunto",
 "Valladolid:Valladolid|Medina del Campo","Vizcaya:Bilbao|Barakaldo|Getxo|Portugalete",
 "Zamora:Zamora|Benavente","Zaragoza:Zaragoza|Calatayud|Utebo"
].forEach(function (fila) {
  var t = fila.split(":");
  MUNICIPIOS[t[0]] = t[1].split("|");
});

var MODULOS = {
  dashboard: { titulo: "Panel", sub: "Resumen de la empresa", icono: ico.panel, especial: "dashboard" },

  agenda: {
    titulo: "Agenda", sub: "Citas y visitas con clientes", icono: ico.calendario,
    recurso: "citas", especial: "agenda", uno: "cita", borrarDesdeFicha: true,
    // Avisa si la cita cae fuera del horario del cliente (ver vigilarHorario).
    horario: [["inicio", "Empieza"], ["fin", "Termina"]],
    // Al elegir la obra, la dirección de la cita se rellena con la suya.
    direccionDeObra: true,
    duracion: { inicio: "inicio", fin: "fin", minutos: 60 },
    campos: [
      { c: "titulo", t: "Qué es", req: true, ayuda: "Por ejemplo: visita para presupuesto de baño" },
      { c: "tipo", t: "Tipo", tipo: "select", ops: TIPOS_CITA, mitad: true },
      { c: "estado", t: "Estado", tipo: "lista", de: "listas/cita-estados", mitad: true },
      { c: "inicio", t: "Empieza", tipo: "fechahora", req: true, mitad: true },
      { c: "fin", t: "Termina", tipo: "fechahora", mitad: true },
      // Un miembro solo puede ponerse a sí mismo (el servidor lo exige).
      { c: "profesional_id", t: "Profesional", tipo: "ref", de: "profesionales", mitad: true, pordefecto: "miProfesional",
        soloYo: true, soloMiembro: true },
      // El administrador puede poner varios; el primero marcado es el principal.
      { c: "profesionales", t: "Profesionales", tipo: "varios", de: "profesionales", soloAdmin: true,
        ayuda: "Marca todos los que van a la cita. A cada uno le llega el aviso" },
      // Se escribe el cliente y el desplegable de obras se queda con las suyas.
      { c: "cliente_id", t: "Cliente", tipo: "busca", de: "clientes", mitad: true, filtraObras: "obra_id",
        placeholder: "Escribe para buscar el cliente", etiqueta: function (c) { return nombreCliente(c); } },
      // Como en la visita: el cliente es a quien se factura; el cliente final,
      // la casa donde es la cita. La dirección sale del final (o del cliente).
      { c: "cliente_final_id", t: "Cliente final", tipo: "ref", de: "clientes", mitad: true },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras" },
      // Una cita de tipo visita se enlaza con su visita (notas y fotos).
      { c: "visita_id", t: "Visita", tipo: "ref", de: "visitas", soloSi: { campo: "tipo", valores: ["visita"] },
        etiqueta: function (v) { return etiquetaVisita(v); } },
      { c: "direccion", t: "Dirección", ayuda: "Se pone la del cliente final (o la del cliente) o la de la obra. Puedes cambiarla" },
      { c: "cancelada_por", t: "¿Quién la cancela?", tipo: "select",
        ops: QUIEN_CANCELA, soloSi: { campo: "estado", clave: "cancelada", de: "listas/cita-estados" } },
      { c: "motivo_cancelacion", t: "Motivo de la cancelación", tipo: "area",
        soloSi: { campo: "estado", clave: "cancelada", de: "listas/cita-estados" },
        ayuda: "Para acordarse dentro de tres meses de por qué se cayó" },
      // Recordatorios (el correo está apagado: CORREOS_EQUIPO en equipo.py): en los móviles con los avisos activados,
      // una notificación (ver «Avisos en el móvil» y recordatorios.py).
      { c: "avisos", t: "Avisar antes", tipo: "avisos",
        ayuda: "Llega una notificación a los móviles con «Avisos en el móvil» activado" },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  solicitudes: {
    titulo: "Solicitudes", sub: "Aquí empieza todo trabajo: de la web, por teléfono, WhatsApp…", icono: ico.buzon,
    recurso: "solicitudes",
    // Por estado. Desde el Panel, «Solicitudes sin atender» llega con
    // estado=pendiente, que es lo que cuenta esa caja.
    filtroPor: { c: "estado", ops: ESTADOS_SOL, campo: "nombre", todos: "Todos los estados", param: "estado" },
    columnas: [
      { c: "nombre", t: "Nombre" },
      { c: "servicio", t: "Servicio" },
      { c: "procedencia", t: "Procedencia" },
      { c: "telefono", t: "Teléfono" },
      { c: "email", t: "Email" },
      { c: "estado", t: "Estado", tipo: "estadoRapido", ops: ESTADOS_SOL },
      { c: "cliente_id", t: "Cliente", tipo: "ref", de: "clientes" },
      { c: "creado", t: "Recibida", tipo: "fecha" }
    ],
    // Accion extra en cada fila, ademas de editar y borrar
    // De una solicitud sale una visita o, directamente, un presupuesto.
    acciones: [
      { ico: "altaCliente", titulo: "Pasar a cliente",
        oculta: function (f) { return !!f.cliente_id; },   // ya convertida
        fn: function (f) { pasarACliente(f); } },
      { ico: "camara", titulo: "Agendar visita",
        oculta: function (f) { return !puedeVer("visitas") || f.estado === "descartada"; },
        fn: function (f) { visitaDeSolicitud(f); } },
      { ico: "doc", titulo: "Hacer presupuesto",
        oculta: function (f) { return !puedeVer("presupuestos") || f.estado === "descartada"; },
        fn: function (f) { presupuestoDeSolicitud(f); } }
    ],
    campos: [
      // El cliente se busca escribiendo, pero tiene que ser uno que exista:
      // con texto libre se abría ficha a lo que se tecleara (salió un cliente
      // «foco tornillo audika pontevedra»). Si es alguien nuevo, se da de alta
      // antes en Clientes. El nombre de la solicitud lo pone el servidor.
      // Como en la visita y la cita: el cliente es a quien se factura; el
      // cliente final, la casa donde se trabaja.
      { c: "cliente_id", t: "Cliente", req: true, tipo: "busca", de: "clientes", mitad: true,
        placeholder: "Escribe para buscar el cliente", etiqueta: function (c) { return nombreCliente(c); } },
      { c: "cliente_final_id", t: "Cliente final", tipo: "ref", de: "clientes", mitad: true },
      { c: "email", t: "Email", tipo: "email", mitad: true },
      { c: "telefono", t: "Teléfono", mitad: true },
      { c: "servicio", t: "Servicio", mitad: true },
      { c: "estado", t: "Estado", tipo: "select", ops: ESTADOS_SOL, mitad: true },
      { c: "procedencia", t: "Procedencia", tipo: "lista", de: "listas/solicitud-procedencias",
        vacio: "Sin indicar", mitad: true,
        ayuda: "Por dónde ha llegado: web, teléfono, WhatsApp… La lista se cambia en Trabajos › Procedencias." },
      { c: "origen", t: "Cómo nos conoció", tipo: "lista", de: "listas/cliente-origenes",
        vacio: "Sin indicar",
        ayuda: "Si viene de la web, lo trae puesto. Al pasar la solicitud a cliente, se va con ella." },
      { c: "mensaje", t: "Mensaje", tipo: "area" },
      { c: "notas", t: "Notas internas", tipo: "area" }
    ]
  },

  tareas: { titulo: "Tareas", sub: "Lo que tienes pendiente de hacer",
            icono: ico.ok, especial: "tareas" },

  visitas: { titulo: "Visitas", sub: "Notas y fotos de la toma de datos, antes del presupuesto",
             icono: ico.camara, especial: "visitas" },

  notas: {
    titulo: "Notas", sub: "Apuntes sueltos y de cada obra", icono: ico.nota,
    recurso: "notas", especial: "notas", uno: "nota", borrarDesdeFicha: true, fotos: true,
    campos: [
      { c: "titulo", t: "Título", ayuda: "Opcional. Por ejemplo: pedido de azulejo" },
      { c: "cliente_id", t: "Cliente", tipo: "busca", de: "clientes", mitad: true, filtraObras: "obra_id",
        placeholder: "Opcional", etiqueta: function (c) { return nombreCliente(c); } },
      { c: "cliente_final_id", t: "Cliente final", tipo: "ref", de: "clientes", mitad: true },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras",
        ayuda: "Cliente y obra son opcionales: una nota puede no ser de nadie" },
      { c: "contenido", t: "Nota", tipo: "area", req: true,
        ayuda: "Admite **negrita**, listas empezando la línea con «- » y títulos con «## »" }
    ]
  },

  tiempos: {
    titulo: "Partes de horas", sub: "El tiempo que se le echa a cada obra o visita", icono: ico.reloj,
    recurso: "tiempos", uno: "parte", nuevo: "Nuevo parte",
    // Desplegable de obras encima de la tabla, con el cliente delante.
    filtro: { c: "obra_id", de: "obras", todos: "Todas las obras", vacio: "Sin obra",
              cliente: "clientes" },
    // Y otro por profesional: quién ha echado qué. Solo al administrador; un
    // miembro ya ve solo los suyos.
    filtroPor: { c: "profesional_id", de: "profesionales", todos: "Todos los profesionales",
                 vacio: "Sin asignar", soloAdmin: true },
    // Total de lo que se ve, lo que suma en mano de obra y, al administrador,
    // repartido por profesional: quién ha echado qué. Al miembro, lo suyo:
    // lo ganado, lo que le falta por cobrar y en cuántas obras.
    resumen: function (filas) {
      var total = 0, importe = 0, pendiente = 0, por = {}, obras = {};
      filas.forEach(function (f) {
        var seg = Number(f.segundos) || 0;
        total += seg;
        importe += importeParte(f);
        if (f.importe && !f.pagado) pendiente += importeParte(f);
        if (f.obra_id) obras[f.obra_id] = 1;
        var k = nombreDe("profesionales", f.profesional_id) || "sin asignar";
        por[k] = (por[k] || 0) + seg;
      });
      var h = '<div class="metricas">' +
        metrica(duracion(total), "Total · " + filas.length + " parte" + (filas.length === 1 ? "" : "s"),
                "metrica--azul") +
        metrica(eur(importe), (esAdmin() ? "Mano de obra" : "Ganado") + " · IVA incl.", "metrica--verde");
      if (esAdmin()) {
        Object.keys(por).sort(function (a, b) { return por[b] - por[a]; }).slice(0, 4)
          .forEach(function (k) { h += metrica(duracion(por[k]), k, ""); });
      } else {
        h += metrica(eur(pendiente), "Pendiente de cobro · IVA incl.", "") +
             metrica(Object.keys(obras).length, "Obras", "");
      }
      return h + "</div>";
    },
    columnas: [
      { c: "fecha", t: "Fecha", tipo: "fecha" },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras", vacio: "—" },
      { c: "visita_id", t: "Visita", tipo: "ref", de: "visitas", vacio: "—" },
      { c: "obra_id", t: "Cliente", tipo: "clienteObra" },
      { c: "profesional_id", t: "Profesional", tipo: "ref", de: "profesionales" },
      { c: "concepto", t: "Qué se hizo" },
      { c: "segundos", t: "Tiempo", tipo: "duracion", num: true },
      { c: "importe", t: "Importe (IVA incl.)", tipo: "importeParte", num: true }
    ],
    campos: [
      // Primero el cliente y, con él elegido, sus obras: así no hay que
      // buscar la obra en la lista de todas.
      // Un miembro solo ve las obras en curso a las que está asignado y sus
      // clientes (lo decide el servidor); el administrador, todas.
      // Va a una obra o a una visita; el servidor exige la que toque.
      { c: "motivo", t: "Va a", tipo: "select", pordefecto: "obra",
        ops: [{ v: "obra", t: "Una obra" }, { v: "visita", t: "Una visita" }] },
      { c: "_cliente", t: "Cliente", tipo: "filtraObras", de: "tiempos/clientes", para: "obra_id",
        obras: "tiempos/obras", primero: true, soloSi: { campo: "motivo", valores: ["obra"] },
        ayuda: "Elige el cliente y abajo salen solo sus obras" },
      { c: "obra_id", t: "A qué obra va", tipo: "ref", de: "tiempos/obras",
        soloSi: { campo: "motivo", valores: ["obra"] } },
      { c: "visita_id", t: "A qué visita va", tipo: "ref", de: "visitas",
        soloSi: { campo: "motivo", valores: ["visita"] },
        etiqueta: function (v) { return etiquetaVisita(v); } },
      { c: "fecha", t: "Fecha", tipo: "fecha", mitad: true, pordefecto: "hoy" },
      { c: "segundos", t: "Tiempo trabajado", tipo: "duracion", mitad: true,
        ayuda: "Horas y minutos" },
      // Un miembro echa los partes a su nombre (lo pone el servidor): el
      // campo solo lo ve el administrador.
      { c: "profesional_id", t: "Profesional", tipo: "ref", de: "profesionales",
        pordefecto: "miProfesional", soloAdmin: true,
        ayuda: "El parte genera un gasto de mano de obra en la obra o la visita: horas × su tarifa por hora" },
      { c: "concepto", t: "Qué se hizo", ayuda: "Tirar cable, alicatar el baño…" },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  clientes: {
    titulo: "Clientes", sub: "Quién te contrata", icono: ico.gente, recurso: "clientes",
    filtroPropio: "clientes", ficha: "ficha_cliente",
    // Encima de la lista, el mapa de Galicia con dónde está cada cliente.
    encima: function (el) { mapaClientes(el); },
    // Botón para ir a casa del cliente. Solo sale si hay calle: con solo la
    // ciudad o la provincia, el navegador llevaría al centro del pueblo.
    acciones: [
      { ico: "ojo", titulo: "Ficha del cliente", fn: function (f) { abrirFicha(f.id); } },
      { ico: "estrella", titulo: "Pedir reseña de Google por WhatsApp",
        oculta: function (f) { return !telefonoWhatsApp(f.telefono); },
        fn: function (f) { pedirResena(f, function () { ir("clientes"); }); } },
      { ico: "mapa", titulo: "Cómo llegar (Google Maps)",
        oculta: function (f) { return !String(f.direccion || "").trim(); },
        fn: function (f) { abrirMaps(f); } }
    ],
    columnas: [
      { c: "nombre", t: "Nombre", tipo: "nombreCliente" }, { c: "nif", t: "NIF" },
      { c: "telefono", t: "Teléfono" }, { c: "email", t: "Email" },
      { c: "ciudad", t: "Población" }, { c: "origen", t: "Nos conoció por" }
    ],
    campos: [
      { c: "sociedad_id", t: "Sociedad", tipo: "select", sociedad: "" },
      { c: "tipo", t: "Tipo de cliente", tipo: "select",
        ops: [{ v: "fisica", t: "Persona física" }, { v: "juridica", t: "Persona jurídica (empresa, comunidad, asociación…)" }] },
      // Con persona jurídica es la razón social (ver tipoDeCliente).
      { c: "nombre", t: "Nombre", req: true },
      { c: "apellidos", t: "Apellidos", soloSi: { campo: "tipo", valores: ["fisica"] } },
      { c: "nif", t: "NIF / CIF", mitad: true },
      { c: "telefono", t: "Teléfono", mitad: true },
      { c: "email", t: "Email", tipo: "email", mitad: true },
      // Subcontratistas: ver backend/app/subcontratistas.py.
      { c: "subcontratista", t: "Es subcontratista", tipo: "check",
        ayuda: "Nos encarga trabajos para sus propios clientes. Se le presupuesta y factura a él" },
      { c: "subcontratista_id", t: "Viene del subcontratista", tipo: "ref", de: "clientes",
        ayuda: "Si este cliente nos lo ha dado un subcontratista, elige cuál. Saldrá como cliente final suyo" },
      { c: "direccion", t: "Dirección", ayuda: "La calle, sin el número" },
      { c: "numero", t: "Número", mitad: true, placeholder: "12, s/n" },
      { c: "piso", t: "Piso y puerta", mitad: true, placeholder: "3º B" },
      { c: "cp", t: "Código postal", tipo: "cp", mitad: true },
      { c: "provincia", t: "Provincia", tipo: "provincia", mitad: true },
      { c: "ayuntamiento", t: "Ayuntamiento", tipo: "ciudad", mitad: true },
      { c: "ciudad", t: "Población", tipo: "ciudad", mitad: true },
      { c: "origen", t: "Cómo nos conoció", tipo: "lista", de: "listas/cliente-origenes",
        vacio: "Sin indicar",
        ayuda: "De aquí sale el informe de qué canal trae trabajo (Clientes > De dónde vienen)" },
      { c: "horario", t: "Horario de atención al cliente", tipo: "horario", soloSi: { campo: "tipo", valores: ["juridica"] } },
      { c: "google_place_id", t: "", tipo: "oculto" },
      { c: "google_descartado", t: "", tipo: "oculto" },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  profesionales: {
    titulo: "Profesionales", sub: "Tu cuadrilla, por oficio y zona", icono: ico.casco,
    recurso: "profesionales", ficha: "ficha_profesional",
    acciones: [{ ico: "ojo", titulo: "Resumen del profesional", fn: function (f) { abrirFichaProfesional(f.id); } }],
    columnas: [
      { c: "nombre", t: "Nombre" },
      { c: "categoria", t: "Oficios", tipo: "tags" },
      { c: "ciudades", t: "Opera en" },
      { c: "telefono", t: "Teléfono" },
      { c: "tarifa_hora", t: "€/hora", tipo: "eur", num: true },
      { c: "activo", t: "Estado", tipo: "bool", si: "Activo", no: "Baja" }
    ],
    campos: [
      { c: "nombre", t: "Nombre", req: true },
      { c: "categoria", t: "Oficios", tipo: "multi", ops: CATEGORIAS_PRO, req: true,
        ayuda: "Marca todos los que haga. Un profesional puede tener varios." },
      { c: "telefono", t: "Teléfono", mitad: true },
      { c: "email", t: "Email", tipo: "email", mitad: true },
      { c: "nif", t: "NIF", mitad: true },
      { c: "provincia", t: "Provincia", tipo: "provincia", mitad: true },
      { c: "ciudades", t: "Ciudades donde opera", ayuda: "Separadas por comas: Ourense, Barbadás, Allariz" },
      { c: "tarifa_hora", t: "Tarifa por hora (€)", tipo: "numero", mitad: true },
      { c: "autonomo", t: "Régimen", tipo: "select", ops: [{ v: 1, t: "Autónomo" }, { v: 0, t: "En plantilla" }], mitad: true },
      { c: "activo", t: "Estado", tipo: "select", ops: [{ v: 1, t: "Activo" }, { v: 0, t: "Baja" }], mitad: true },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  obras: {
    titulo: "Obras", sub: "Trabajos en marcha y cerrados", icono: ico.obra,
    recurso: "obras", especial: "obras",
    horario: [["fecha_inicio", "El inicio"], ["fecha_fin_prevista", "El fin previsto"]],
    // Al elegir el cliente se copia su dirección (ver abrirFormulario).
    // Con cliente final, la suya: la obra se hace en su casa, aunque la pague
    // el subcontratista.
    direccionDe: { campo: "cliente_id", de: "clientes", final: function () {
      return ($("#c-cliente_final_id") || {}).value;
    } },
    campos: [
      { c: "titulo", t: "Título de la obra", req: true },
      { c: "sociedad_id", t: "Sociedad", tipo: "select", sociedad: "La de su presupuesto" },
      { c: "estado", t: "Estado", tipo: "lista", de: "listas/obra-estados", mitad: true },
      { c: "cliente_id", t: "Cliente", tipo: "ref", de: "clientes", mitad: true },
      { c: "cliente_final_id", t: "Cliente final (la dirección de la obra)", tipo: "ref", de: "clientes" },
      { c: "presupuesto_id", t: "Presupuesto", tipo: "busca", de: "documentos/presupuestos", conModulo: "presupuestos",
        placeholder: "Escribe el número o el cliente",
        etiqueta: function (p) {
          return p.numero + " · " + (p.cliente || "sin cliente") + " · " + eur(p.total);
        },
        filtra: function (p) { return p.estado !== "cancelado"; },
        trae: [{ campo: "importe_venta", de: "base" },
               { campo: "cliente_id", de: "cliente_id" },
               { campo: "cliente_final_id", de: "cliente_final_id" }],
        // Al editar, casillas para marcar uno o varios (ver marcasDeObra). Un
        // buscador ya relleno solo sugiere lo que tiene escrito: no dejaba elegir.
        marcasAlEditar: true,
        ayuda: "De aquí salen el importe y el cliente de la obra. Los cancelados no se ofrecen." },
      { c: "importe_venta", t: "Importe presupuestado al cliente (sin IVA)", tipo: "eurofijo", soloAdmin: true,
        placeholder: "Sale del presupuesto que elijas" },
      { c: "direccion", t: "Dirección", ayuda: "La calle, sin el número" },
      { c: "numero", t: "Número", mitad: true, placeholder: "12, s/n" },
      { c: "piso", t: "Piso y puerta", mitad: true, placeholder: "3º B" },
      { c: "cp", t: "Código postal", tipo: "cp", mitad: true },
      { c: "provincia", t: "Provincia", tipo: "provincia", mitad: true },
      { c: "ayuntamiento", t: "Ayuntamiento", tipo: "ciudad", mitad: true },
      { c: "ciudad", t: "Población", tipo: "ciudad", mitad: true },
      // Con hora (pedido el 2026-12-03). Las que solo tenían día se abren a las 00:00.
      { c: "fecha_inicio", t: "Inicio", tipo: "fechahora", mitad: true },
      { c: "fecha_fin_prevista", t: "Fin previsto", tipo: "fechahora", mitad: true },
      { c: "fecha_fin_real", t: "Fin real", tipo: "fechahora", mitad: true },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  // Por dentro sigue siendo "costes" (tabla, API y permisos de cada miembro);
  // lo que cambia es el nombre que se ve.
  costes: {
    // Filtro de fechas (desplegable «mes»: 2026-12 o 2026) y dos que llegan
    // desde el Panel por la URL: «mano=1» (la mano de obra, con el mismo
    // criterio que «Ganado») y «pagado=0» (todo lo que falta por pagar).
    filtrosUrl: true,
    titulo: "Gastos", sub: "Todo lo que sale de caja, de una obra o sin obra", icono: ico.euro,
    // «nuevo» porque gasto es masculino: el título por defecto es «Nueva …».
    recurso: "costes", uno: "gasto", nuevo: "Nuevo gasto",
    // Un miembro solo da de alta: lo que ya existe lo abre para pedir la
    // edición, que aprueba el administrador (ver «Flujo de los gastos» en
    // admin.py). Tampoco borra.
    soloAlta: true,
    // El tique: foto con el móvil, imagen o el PDF de la factura.
    fotos: true, tituloFotos: "Tique", tituloArchivos: "Tique en PDF u otro archivo",
    acciones: [
      { ico: "ok", titulo: "Aprobar: pasa a pendiente de cobro",
        oculta: function (f) { return !esAdmin() || !gastoEnAprobacion(f); },
        fn: function (f) {
          api("/api/admin/costes/" + f.id + "/validar", { metodo: "POST" })
            .then(function (g) { invalidar(); actualizarCampana(); avisar("Aprobado: " + g.estado); ir("costes"); })
            .catch(error);
        } }
    ],
    // Casillas para marcar varios como pagados de una vez (solo el
    // administrador). Los que tienen una modificación pedida, no: primero se
    // aprueba o se rechaza.
    seleccion: {
      puede: function (f) { return !Number(f.pagado) && !gastoConClave(f, "modificacion"); },
      resumen: function (filas) {
        return plural(filas.length, "gasto", "gastos") + " · " +
               eur(filas.reduce(function (a, f) { return a + conIva(f); }, 0));
      },
      boton: "Marcar como pagados", fn: function (filas) { pagarGastos(filas); }
    },
    // Desplegable encima de la tabla para ver los gastos de una sola obra.
    filtro: { c: "obra_id", de: "obras", todos: "Todas las obras", vacio: "Sin obra",
              cliente: "clientes" },
    // Y por profesional (solo el administrador: un miembro ya ve solo los
    // suyos), por estado y por categoría: los de sus listas editables.
    filtroPor: [
      { c: "profesional_id", de: "profesionales", todos: "Todos los profesionales", vacio: "Sin profesional",
        param: "profesional", soloAdmin: true },
      { c: "estado", de: "listas/gasto-estados", campo: "nombre", todos: "Todos los estados", param: "estado" },
      { c: "categoria", de: "listas/gasto-categorias", campo: "nombre", todos: "Todas las categorías",
        param: "categoria" }
    ],
    // El importe se escribe con el IVA incluido, que es lo que pone el tique.
    // Se guarda la base (lo que cuenta la contabilidad) y se enseña el total.
    conIva: true,
    // Totales por estado de lo que se ve (con los filtros y la búsqueda).
    resumen: function (filas) {
      var por = {}, total = 0;
      filas.forEach(function (f) {
        var k = f.estado || "sin estado";
        por[k] = por[k] || { n: 0, t: 0 };
        por[k].n++; por[k].t += conIva(f); total += conIva(f);
      });
      var cuantos = function (n) { return n + " gasto" + (n === 1 ? "" : "s"); };
      var h = '<div class="metricas">';
      (cache["listas/gasto-estados"] || []).forEach(function (e) {
        var x = por[e.nombre] || { n: 0, t: 0 };
        h += metrica(eur(x.t), e.nombre + " · " + cuantos(x.n), e.pagado ? "metrica--verde" : "");
        delete por[e.nombre];
      });
      Object.keys(por).forEach(function (k) { h += metrica(eur(por[k].t), k + " · " + cuantos(por[k].n), "metrica--rojo"); });
      return h + metrica(eur(total), "Total · " + cuantos(filas.length), "metrica--azul") + "</div>";
    },
    suma: function (filas) {
      var base = filas.reduce(function (a, f) { return a + (Number(f.importe) || 0); }, 0);
      var total = filas.reduce(function (a, f) { return a + conIva(f); }, 0);
      return "Total de lo que se ve: <b>" + eur(total) + "</b>" +
             ' <span style="color:var(--muted)">· base ' + eur(base) + " · IVA " + eur(total - base) + "</span>";
    },
    columnas: [
      { c: "fecha", t: "Fecha", tipo: "fecha" },
      { c: "concepto", t: "Concepto" },
      { c: "categoria", t: "Categoría", tipo: "tag" },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras" },
      { c: "cliente_id", t: "Cliente", tipo: "ref", de: "clientes" },
      { c: "profesional_id", t: "Profesional", tipo: "ref", de: "profesionales", soloAdmin: true },
      { c: "importe", t: "Total (IVA incl.)", tipo: "conIva", num: true },
      { c: "fotos", t: "Tique", tipo: "tique" },
      { c: "estado", t: "Estado", tipo: "estadoGasto" }
    ],
    campos: [
      // La mano de obra no se apunta aquí: sale del parte de horas.
      { c: "categoria", t: "Categoría", tipo: "lista", de: "listas/gasto-categorias", mitad: true,
        soloAdminSi: function (x) { return esManoDeObra(x.nombre); } },
      { c: "fecha", t: "Fecha", tipo: "fecha", mitad: true, pordefecto: "hoy" },
      // Se monta solo con la categoría; detrás se añade lo que haga falta.
      { c: "concepto", t: "Concepto", req: true, ayuda: "Empieza por la categoría. Añade detrás lo que quieras." },
      // Una o varias líneas, cada una con su importe y su IVA. El importe y el
      // IVA del gasto son la suma (los calcula el servidor).
      { c: "lineas", t: "Importe", tipo: "lineasGasto" },
      // Es por una obra, por una visita u otro (de la empresa: seguros,
      // gestoría, la furgoneta). Con obra se elige la obra; con visita, la
      // visita (el servidor lo exige y vacía lo que no toca).
      { c: "motivo", t: "Es por", tipo: "select", ops: [{ v: "obra", t: "Una obra" }, { v: "visita", t: "Una visita" }, { v: "otro", t: "Otro" }],
        pordefecto: "obra" },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras", soloSi: { campo: "motivo", valores: ["obra"] } },
      { c: "visita_id", t: "Visita", tipo: "ref", de: "visitas", soloSi: { campo: "motivo", valores: ["visita"] },
        etiqueta: function (v) { return etiquetaVisita(v); } },
      // El de una obra es de la sociedad de la obra (lo pone el servidor).
      { c: "sociedad_id", t: "Sociedad", tipo: "select", sociedad: "La de su cliente", soloSi: { campo: "motivo", valores: ["visita", "otro"] } },
      // Como en la visita: el cliente, a quien se le repercute; el cliente
      // final, la casa. Escribir el cliente deja solo sus obras.
      { c: "cliente_id", t: "Cliente", tipo: "busca", de: "clientes", mitad: true, filtraObras: "obra_id",
        placeholder: "Escribe para buscar el cliente", etiqueta: function (c) { return nombreCliente(c); } },
      { c: "cliente_final_id", t: "Cliente final", tipo: "ref", de: "clientes", mitad: true },
      { c: "profesional_id", t: "Profesional", tipo: "ref", de: "profesionales", mitad: true, pordefecto: "profesionalGasto",
        soloAdmin: true },   // un miembro solo apunta gastos a su nombre: el servidor pone su ficha
      // El proveedor solo tiene sentido en lo que se compra fuera (no en la
      // mano de obra). El servidor lo vacía en el resto (listas.py).
      { c: "proveedor_id", t: "Proveedor", tipo: "ref", de: "proveedores", mitad: true,
        soloSi: { campo: "categoria", valores: CATEGORIAS_CON_PROVEEDOR } },
      // El estado lo lleva el administrador. Lo que apunta un miembro empieza
      // en «Pendiente de aprobación» sin que lo elija.
      { c: "estado", t: "Estado", tipo: "lista", de: "listas/gasto-estados", soloAdmin: true },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  ingresos: {
    titulo: "Ingresos", sub: "Facturación a clientes", icono: ico.euro, recurso: "ingresos",
    conIva: true,
    // Filtro de fechas (2026-12 o 2026), como en Gastos: desde el Panel, la
    // caja de ingresos llega con el periodo que tiene elegido.
    filtrosUrl: true,
    // El total de lo filtrado, como en Gastos: cuadra con la caja del Panel.
    suma: function (filas) {
      var base = filas.reduce(function (a, f) { return a + (Number(f.importe) || 0); }, 0);
      var total = filas.reduce(function (a, f) { return a + conIva(f); }, 0);
      return "Total de lo que se ve: <b>" + eur(total) + "</b>" +
             ' <span style="color:var(--muted)">· base ' + eur(base) + " · IVA " + eur(total - base) + "</span>";
    },
    columnas: [
      { c: "fecha", t: "Fecha", tipo: "fecha" },
      { c: "concepto", t: "Concepto" },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras" },
      { c: "cliente_id", t: "Cliente", tipo: "ref", de: "clientes" },
      { c: "factura_ref", t: "Factura" },
      { c: "importe", t: "Total (IVA incl.)", tipo: "conIva", num: true },
      { c: "cobrado", t: "Cobro", tipo: "bool", si: "Cobrado", no: "Pendiente" }
    ],
    campos: [
      { c: "concepto", t: "Concepto", req: true },
      { c: "fecha", t: "Fecha", tipo: "fecha", mitad: true, pordefecto: "hoy" },
      { c: "factura_ref", t: "Nº de factura", mitad: true },
      { c: "importe", t: "Importe con IVA incluido (€)", tipo: "numero", mitad: true, req: true },
      { c: "iva", t: "IVA", tipo: "select", ops: IVAS, mitad: true, pordefecto: 21 },
      { c: "obra_id", t: "Obra", tipo: "ref", de: "obras", mitad: true },
      { c: "cliente_id", t: "Cliente", tipo: "ref", de: "clientes", mitad: true },
      { c: "sociedad_id", t: "Sociedad", tipo: "select", sociedad: "La de la obra o el cliente" },
      { c: "cobrado", t: "Estado", tipo: "select", ops: [{ v: 0, t: "Pendiente de cobro" }, { v: 1, t: "Cobrado" }] },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  stock: {
    titulo: "Almacén", sub: "Material disponible", icono: ico.caja, recurso: "stock",
    especial: "stock",
    columnas: [
      { c: "nombre", t: "Artículo" }, { c: "referencia", t: "Ref." },
      { c: "categoria", t: "Categoría" },
      { c: "cantidad", t: "Cantidad", tipo: "cantidad", num: true },
      { c: "minimo", t: "Mínimo", num: true },
      { c: "precio_unitario", t: "Precio ud. (IVA incl.)", tipo: "eur", num: true },
      { c: "ubicacion", t: "Ubicación" }
    ],
    campos: [
      { c: "nombre", t: "Artículo", req: true },
      { c: "referencia", t: "Referencia", mitad: true },
      { c: "categoria", t: "Categoría", mitad: true },
      { c: "cantidad", t: "Cantidad actual", tipo: "numero", mitad: true },
      { c: "unidad", t: "Unidad", mitad: true, ayuda: "ud, m, m², kg, l…" },
      { c: "minimo", t: "Stock mínimo", tipo: "numero", mitad: true, ayuda: "Avisa cuando baje de aquí" },
      { c: "precio_unitario", t: "Precio unitario con IVA (€)", tipo: "numero", mitad: true,
        ayuda: "Lo que pone el tique. Al sacar material a una obra se apunta el gasto con este precio" },
      { c: "proveedor_id", t: "Proveedor", tipo: "ref", de: "proveedores", mitad: true },
      { c: "ubicacion", t: "Ubicación", mitad: true }
    ]
  },

  proveedores: {
    titulo: "Proveedores", sub: "A quién compras", icono: ico.camion, recurso: "proveedores",
    columnas: [
      { c: "nombre", t: "Nombre" }, { c: "categoria", t: "Categoría" },
      { c: "telefono", t: "Teléfono" }, { c: "email", t: "Email" }, { c: "nif", t: "NIF" }
    ],
    campos: [
      { c: "nombre", t: "Nombre", req: true },
      { c: "categoria", t: "Categoría", mitad: true, ayuda: "Material eléctrico, saneamiento…" },
      { c: "nif", t: "NIF", mitad: true },
      { c: "telefono", t: "Teléfono", mitad: true },
      { c: "email", t: "Email", tipo: "email", mitad: true },
      { c: "notas", t: "Notas", tipo: "area" }
    ]
  },

  presupuestos: { titulo: "Presupuestos", sub: "Ofertas enviadas a clientes",
                  icono: ico.doc, especial: "documento", tipo: "presupuestos" },

  proformas: { titulo: "Proformas", sub: "Facturas proforma, sin valor fiscal",
               icono: ico.proforma, especial: "documento", tipo: "proformas" },

  facturas: { titulo: "Facturas", sub: "Lo que has facturado",
              icono: ico.recibo, especial: "documento", tipo: "facturas" },

  certificados: { titulo: "Certificados", sub: "Boletines eléctricos (CIE) para la Xunta",
                  icono: ico.firma, especial: "cie", permiso: "certificados" },

  contabilidad: { titulo: "Contabilidad", sub: "Resultado, IVA y pendientes", icono: ico.libro, especial: "contabilidad" }
};

MODULOS.blog = { titulo: "Blog", sub: "Cuánto se lee cada artículo y cuántos contactos trae", icono: ico.nota, especial: "blog" };
MODULOS.equipo = { titulo: "Equipo", sub: "Quién entra al panel y a qué", icono: ico.equipo, especial: "equipo" };
MODULOS.equipo_accesos = { titulo: "Accesos al panel", menu: "Accesos",
  sub: "Quién ha iniciado sesión y cuándo", icono: ico.llave, especial: "accesos", permiso: "admin" };
MODULOS.equipo_comunicaciones = { titulo: "Comunicaciones", menu: "Comunicaciones",
  sub: "Los correos que envía el panel y lo que decían", icono: ico.buzon, especial: "comunicaciones", permiso: "admin" };
MODULOS.configuracion = { titulo: "Configuración", sub: "Cómo funciona el panel para toda la empresa",
  icono: ico.engranaje, especial: "configuracion" };
// Submenús de Gastos: sus listas de categorías y estados.
MODULOS.gastos_categorias = { titulo: "Categorías de gasto", menu: "Categorías", sub: "Para clasificar los gastos",
  icono: ico.etiqueta, especial: "listaEditable", lista: "gasto-categorias", permiso: "admin" };
MODULOS.gastos_estados = { titulo: "Estados de gasto", menu: "Estados", sub: "Pendiente, pagado… los que uséis",
  icono: ico.ok, especial: "listaEditable", lista: "gasto-estados", permiso: "admin" };
MODULOS.gastos_cubiertos = { titulo: "Gastos fijos", menu: "Gastos fijos",
  sub: "Lo que hoy te pagan y tendrías que pagar tú. No cuenta en los gastos reales",
  icono: ico.euro, especial: "cubiertos", permiso: "admin" };
MODULOS.agenda_estados = { titulo: "Estados de cita", menu: "Estados", sub: "Pendiente, hecha… los que uséis",
  icono: ico.ok, especial: "listaEditable", lista: "cita-estados", permiso: "admin" };
MODULOS.obras_estados = { titulo: "Estados de obra", menu: "Estados", sub: "Presupuesto, en curso… los que uséis",
  icono: ico.ok, especial: "listaEditable", lista: "obra-estados", permiso: "admin" };
// Submenú de Partes de horas: el parte de trabajo de Velvet International en
// su impreso (PDF). Solo el administrador.
MODULOS.tiempos_velvet = { titulo: "Parte Velvet", menu: "Velvet",
  sub: "Partes de trabajo de Velvet International: con firmas y fotos, y su PDF",
  icono: ico.doc, especial: "velvet", permiso: "admin" };
// Submenús de Clientes: de dónde vienen y la lista de canales.
MODULOS.clientes_origenes = { titulo: "Cómo nos conocen", menu: "Orígenes",
  sub: "Los canales por los que llega la gente",
  icono: ico.etiqueta, especial: "listaEditable", lista: "cliente-origenes", permiso: "clientes" };
MODULOS.solicitudes_procedencias = { titulo: "Procedencias de las solicitudes", menu: "Procedencias",
  sub: "Por dónde llegan las solicitudes: web, teléfono, WhatsApp…",
  icono: ico.etiqueta, especial: "listaEditable", lista: "solicitud-procedencias", permiso: "solicitudes" };
MODULOS.clientes_origen = { titulo: "De dónde vienen", menu: "De dónde vienen",
  sub: "Qué canal trae clientes, obras y dinero",
  icono: ico.grafico, especial: "origenes", permiso: "clientes" };
// Submenús de Certificados: el boletín, el test de seguridad del cuadro y la
// hoja de recomendaciones.
// «certificados» a secas es la entrada del menú y abre el primero.
MODULOS.certificados_cie = { titulo: "Certificados", menu: "CIE", sub: "Boletines eléctricos (CIE) para la Xunta",
  icono: ico.firma, especial: "cie", permiso: "certificados" };
MODULOS.tests_seguridad = { titulo: "Test de seguridad", menu: "Test de seguridad",
  sub: "Revisión del cuadro de una vivienda, con puntuación y defectos",
  icono: ico.ok, especial: "testSeguridad", permiso: "certificados" };
MODULOS.recomendaciones = { titulo: "Hojas de recomendaciones", menu: "Recomendaciones",
  sub: "Lo que has visto en una visita u obra, lo que recomiendas y por qué",
  icono: ico.nota, especial: "recomendaciones", permiso: "certificados" };
// La ficha de un cliente: no sale en el menú, se entra desde Clientes.
MODULOS.ficha_cliente = { titulo: "Ficha de cliente", sub: "", icono: ico.gente, especial: "fichaCliente",
  permiso: "clientes" };
// Igual, las de una obra y un profesional: se entra pinchando en su lista.
MODULOS.ficha_obra = { titulo: "Obra", sub: "", icono: ico.obra, especial: "fichaObra", permiso: "obras" };
MODULOS.ficha_profesional = { titulo: "Profesional", sub: "", icono: ico.casco, especial: "fichaProfesional",
  permiso: "profesionales" };
MODULOS.estatutos = { titulo: "Estatutos", sub: "Cómo funciona la empresa", icono: ico.normas, especial: "estatutos" };
MODULOS.documentacion = { titulo: "Documentación", sub: "Informes y guías de trabajo, con el reglamento citado",
  icono: ico.manual, especial: "documentacion" };
// El informe abierto. Como la ficha de cliente: no sale en el menú, se llega
// desde la lista y el documento que se lee va en GUIA_SLUG.
MODULOS.guia = { titulo: "Documentación", sub: "", icono: ico.manual, especial: "guia" };
// Una sola entrada para todo el flujo de trabajo (ver PASOS): la vista de
// trabajos y, debajo y en orden, las cuatro listas.
MODULOS.trabajos = { titulo: "Trabajos",
                     sub: "Solicitud → visita (si hace falta) → presupuesto → obra → factura, siempre en este orden",
                     icono: ico.obra, especial: "trabajos" };
MODULOS.solicitudes.menu = "Solicitud";
MODULOS.visitas.menu = "Visita";
MODULOS.presupuestos.menu = "Presupuesto";
MODULOS.obras.menu = "Obra";
MODULOS.facturas.menu = "Factura";

// Responsable: quién lleva cada cosa. Solo lo ve y lo cambia el administrador;
// lo que crea un miembro es suyo sin preguntar.
["agenda", "solicitudes", "clientes", "obras", "notas", "costes", "ingresos", "tiempos"].forEach(function (k) {
  MODULOS[k].campos.push({ c: "usuario_id", t: "Responsable", tipo: "ref", de: "equipo",
    soloAdmin: true, pordefecto: "responsable",
    ayuda: k === "costes" ? "Lo ven esa persona, quien lo apuntó y el administrador."
                          : "Solo lo ven esa persona y el administrador." });
  // En Gastos y Solicitudes no sale en la tabla (pedido el 27 y 28-12-2026): es casi siempre el mismo.
  if (MODULOS[k].columnas && k !== "costes" && k !== "solicitudes") {
    MODULOS[k].columnas.push({ c: "usuario_id", t: "Responsable", tipo: "ref", de: "equipo", soloAdmin: true });
  }
});

var ORDEN_MENU = [
  { sep: null, items: ["dashboard", "tareas", { k: "agenda", hijos: ["agenda_estados"] }] },
  { sep: "Flujo de trabajo", items: [{ k: "trabajos", siempre: true,
    hijos: ["solicitudes", "visitas", "presupuestos", "obras", "facturas", "solicitudes_procedencias"] }] },
  { sep: "Gestión", items: [{ k: "tiempos", hijos: ["tiempos_velvet"] }, "notas",
                            { k: "clientes", hijos: ["clientes_origen", "clientes_origenes"] },
                            "profesionales"] },
  { sep: "Economía", items: [{ k: "certificados", hijos: ["certificados_cie", "tests_seguridad", "recomendaciones"] },
                             { k: "costes", hijos: ["gastos_cubiertos", "gastos_categorias", "gastos_estados"] }, "contabilidad"] },
  { sep: "Recursos", items: ["proveedores"] },
  { sep: "Empresa", items: ["blog", "documentacion", { k: "equipo", hijos: ["equipo_accesos", "equipo_comunicaciones"] }, { k: "configuracion", hijos: ["obras_estados"] }] }
];

/* ── Caché de referencias (para los desplegables) ─────────────────────── */
var cache = {};
function cargarRef(nombre) {
  if (cache[nombre]) return Promise.resolve(cache[nombre]);
  return api("/api/admin/" + nombre).then(function (r) { cache[nombre] = r; return r; });
}
// En la ficha el nombre y los apellidos se escriben aparte (para poder
// buscar por apellido); en una lista, en un aviso o en un documento se leen
// juntos. Esta es la única función que los une, y vale para cualquier
// registro: lo que no tiene apellidos devuelve solo su nombre.
function nombreCliente(c) {
  if (!c) return "";
  return [c.nombre, c.apellidos]
    .map(function (x) { return String(x || "").trim(); })
    .filter(Boolean).join(" ");
}

function nombreDe(lista, id) {
  if (!id) return "";
  var f = (cache[lista] || []).filter(function (x) { return x.id === id; })[0];
  return f ? (f.titulo || nombreCliente(f)) : "#" + id;
}
function invalidar() { cache = {}; }

// Lista del servidor que necesita un campo para pintarse: el desplegable de
// un "ref" y también el del nombre con fichero de clientes detrás.
function listaDe(c) {
  return (c.tipo === "ref" || c.tipo === "cliente" || c.tipo === "busca" ||
          c.tipo === "filtraObras" || c.tipo === "lista" || c.tipo === "varios") ? c.de : null;
}

// Un desplegable con buscador no guarda lo que se escribe, sino el registro al
// que corresponde: se pinta una etiqueta por fila y luego hay que deshacer el
// camino para saber de cuál era.
function opcionesBusca(campo) {
  return (cache[campo.de] || [])
    .filter(campo.filtra || function () { return true; })
    .map(function (o) { return { id: o.id, txt: campo.etiqueta(o), fila: o }; });
}
// Deja solo lo del cliente elegido. Lo que no es de nadie se sigue ofreciendo
// —una obra sin cliente puede ser justo la que se está asignando— y lo que ya
// estuviera puesto también, para no romper un enlace al guardar.
function soloDelCliente(lista, cid, sel) {
  if (!cid) return lista;
  return lista.filter(function (o) {
    var de = o.cliente_id === undefined ? (o.fila || {}).cliente_id : o.cliente_id;
    // También lo del cliente final (ver finalDe).
    return !de || String(de) === String(cid) || String(finalDe(o.fila || o)) === String(cid) ||
           String(o.id) === String(sel);
  });
}
// El cliente final (la casa donde se trabaja) de una visita, un presupuesto
// o una obra. Las facturas de antes del 2026-12-29 pueden ir a su nombre, y lo
// que es suyo tiene que seguir ofreciéndose con él elegido.
function finalDe(f) { return (f && f.cliente_final_id) || null; }

// La casilla «Cliente final» de cualquier formulario. Solo sale si el cliente
// es subcontratista, y ofrece los clientes que nos ha dado él. Lo que ya
// estuviera guardado de antes se conserva mientras no se cambie el cliente.
// «mando» es el campo del cliente (campoMando, si es un buscador).
function montarFinal(mando, sel, campoMando) {
  if (!mando || !sel) return;
  var caja = sel.closest(".campo"), nota = document.createElement("small");
  nota.className = "final-nota";
  caja.appendChild(nota);
  function idCli() {
    if (!campoMando) return mando.value;
    var op = buscaElegida(campoMando, mando.value);
    return op ? String(op.id) : "";
  }
  var extra = sel.value ? { de: idCli(), id: sel.value } : null;
  function pintar(quiere) {
    var id = idCli(), todos = cache.clientes || [], antes = sel.value;
    var c = todos.filter(function (x) { return String(x.id) === id; })[0];
    var esSub = !!(c && Number(c.subcontratista)), vale = extra && extra.de === id ? extra.id : "";
    var lista = todos.filter(function (x) {
      return String(x.id) !== id && (String(x.id) === vale || (esSub ? String(x.subcontratista_id) === id : !!vale));
    });
    var ajeno = vale && !lista.some(function (x) { return String(x.id) === vale; });
    sel.innerHTML = '<option value="">' + (esSub ? "— sin indicar —" : "— el mismo cliente —") + "</option>" +
      (ajeno ? '<option value="' + esc(vale) + '">(lo lleva otra persona)</option>' : "") +
      lista.map(function (x) { return '<option value="' + x.id + '">' + esc(nombreCliente(x)) + "</option>"; }).join("");
    sel.value = quiere === undefined ? antes : quiere;
    if (sel.selectedIndex < 0) sel.value = "";
    caja.hidden = !esSub && !vale;
    nota.textContent = !esSub ? "" : lista.length ? "Los clientes de " + nombreCliente(c)
      : "Aún no tiene clientes suyos. Se ponen en la ficha de cada uno, en «Viene del subcontratista»";
    if (sel.value !== antes) sel.dispatchEvent(new Event("change", { bubbles: true }));
  }
  sel.refrescar = function () { pintar(); };
  sel.ponerFinal = function (id) {
    id = id ? String(id) : "";
    if (id) extra = { de: idCli(), id: id };
    pintar(id);
  };
  mando.addEventListener("change", sel.refrescar);
  pintar();
}

// En los certificados, los datos del titular salen del cliente final si lo hay
// y, si no, del cliente. Se rellena lo vacío o lo que se puso solo antes: lo
// escrito a mano manda. «datosDe(cliente)» da { campo: valor }.
function rellenarTitular(datosDe) {
  var cli = $("#k-cliente_id"), fin = $("#k-cliente_final_id"), puesto = {};
  function poner() {
    var c = (cache.clientes || []).filter(function (x) { return String(x.id) === (fin.value || cli.value); })[0];
    if (!c) return;
    var datos = datosDe(c), traido = false;
    Object.keys(datos).forEach(function (k) {
      var el = $("#k-" + k);
      if (!el || (el.value.trim() && el.value !== puesto[k])) return;
      if (datos[k] && el.value !== datos[k]) traido = true;
      el.value = puesto[k] = datos[k];
    });
    if (traido) avisar("Datos tomados de la ficha de " + nombreCliente(c));
  }
  montarFinal(cli, fin);
  cli.addEventListener("change", poner);
  fin.addEventListener("change", poner);
}
function titularYDireccion(c) {
  var calle = [c.direccion, c.numero].filter(Boolean).join(" ");
  return { titular: nombreCliente(c),
           direccion: [[calle, c.piso].filter(Boolean).join(", "), c.ayuntamiento || c.ciudad].filter(Boolean).join(" · ") };
}

function pintarDatalist(id, ops) {
  var dl = document.getElementById(id);
  if (!dl) return;
  dl.innerHTML = ops.map(function (o) {
    return '<option value="' + esc(o.txt) + '"></option>';
  }).join("");
}

function buscaElegida(campo, texto) {
  var q = llano(texto);
  if (!q) return null;
  var ops = opcionesBusca(campo);
  var exacto = ops.filter(function (o) { return llano(o.txt) === q; });
  if (exacto.length) return exacto[0];
  // Nadie teclea la etiqueta entera. Con que lo escrito deje una sola opción
  // en pie —el número del presupuesto, el nombre del cliente— ya se sabe cuál
  // es. Si deja dos, no: se elige a ciegas y no se acierta.
  var caben = ops.filter(function (o) { return llano(o.txt).indexOf(q) >= 0; });
  return caben.length === 1 ? caben[0] : null;
}

// El cliente que se llama exactamente así, si lo hay. Lo que se escribe en el
// campo es un nombre, no un id: al guardar hay que volver a buscarlo.
function clientePorNombre(lista, nombre) {
  var q = llano(nombre);
  if (!q) return null;
  return (cache[lista] || []).filter(function (o) {
    // Por el nombre completo, que es lo que ofrece el desplegable; también
    // por el de pila a secas, para lo que se escribió antes de los apellidos.
    return llano(nombreCliente(o)) === q || llano(o.nombre) === q;
  })[0] || null;
}

// Campos y columnas que tocan a este usuario: el responsable, solo al admin.
function camposDe(m) {
  return (m.campos || []).filter(function (c) {
    return (!c.soloAdmin || esAdmin()) && (!c.soloMiembro || !esAdmin()) &&
           (!c.conModulo || puedeVer(c.conModulo)) && (veClientes() || !esDeCliente(c)) &&
           (c.sociedad === undefined || variasSociedades());
  });
}
function columnasDe(m) {
  var deSoc = variasSociedades() && !socElegida() && (m.campos || []).some(function (c) { return c.sociedad !== undefined; });
  return (m.columnas || []).filter(function (c) {
    return (!c.soloAdmin || esAdmin()) && (veClientes() || !esDeCliente(c));
  }).concat(deSoc ? [{ c: "sociedad_id", t: "Sociedad", tipo: "sociedad" }] : []);
}

/* ── Router ───────────────────────────────────────────────────────────── */
var vistaActual = "dashboard";

function pintarMenu() {
  var h = "";
  ORDEN_MENU.forEach(function (grupo) {
    var items = grupo.items.map(function (x) { return typeof x === "string" ? { k: x, hijos: [] } : x; })
      .filter(function (x) { return puedeVer(x.k) || (x.siempre && x.hijos.some(puedeVer)); });
    if (!items.length) return;
    if (grupo.sep) h += '<div class="sep">' + esc(grupo.sep) + "</div>";
    items.forEach(function (x) {
      var m = MODULOS[x.k], hijos = x.hijos.filter(puedeVer);
      var abierto = x.siempre || x.k === vistaActual || hijos.indexOf(vistaActual) >= 0;
      h += '<a href="#' + x.k + '" data-vista="' + x.k + '"' + (x.k === vistaActual ? ' class="is-on"' : "") + ">" +
           svg(m.icono) + "<span>" + esc(m.titulo) + "</span>" +
           (hijos.length && !x.siempre ? svg(abierto ? ico.arriba : ico.abajo, "lat__flecha") : "") + "</a>";
      if (abierto) hijos.forEach(function (k) {
        var paso = x.siempre && pasoDe(k);
        h += '<a href="#' + k + '" class="lat__sub' + (paso ? " lat__paso" : "") + (k === vistaActual ? " is-on" : "") + '" data-vista="' + k + '">' +
             (paso ? '<b class="lat__num">' + paso.n + "</b>" : "") +
             "<span>" + esc(MODULOS[k].menu || MODULOS[k].titulo) + "</span></a>";
      });
    });
  });
  $("#menu").innerHTML = h;
  // Son enlaces (#vista), así que Ctrl+clic, el botón central o «Abrir en
  // una pestaña nueva» funcionan como en cualquier web. Un clic normal no
  // recarga: se cambia de vista aquí mismo.
  $$("#menu a").forEach(function (b) {
    b.addEventListener("click", function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      // Desde el menú, las notas se abren todas; filtradas, desde su obra.
      if (b.dataset.vista === "notas") NOTAS_OBRA = "";
      ir(b.dataset.vista);
      $("#lat").classList.remove("is-open");
    });
  });
}

// Vista a la que se vuelve al guardar o borrar desde un formulario, si no es
// la del propio módulo (la ficha de cliente). Cualquier navegación la olvida.
var VOLVER = null;

function ir(k) {
  VOLVER = null;
  if (!MODULOS[k] || !puedeVer(k)) k = "dashboard";
  // Certificados tiene submenú: la entrada de arriba abre el primero (CIE).
  if (k === "certificados") k = "certificados_cie";
  vistaActual = k;
  // Si la URL ya es de esta vista (al recargar, o con sus filtros), se deja
  // como está: lleva los filtros, que la vista vuelve a escribir al pintarse.
  if (vistaDeHash().k !== k) location.hash = k;
  pintarMenu();
  actualizarCampana();
  var m = MODULOS[k];
  $("#vista-titulo").textContent = m.titulo;
  $("#vista-sub").textContent = k === "dashboard" && !esAdmin()
    ? "Tu resumen: tus obras, tus horas y lo que has ganado" : m.sub;
  $("#vista-acciones").innerHTML = "";
  $("#vista").innerHTML = '<div class="vacia">Cargando…</div>';
  pintarFlujo(k);

  if (m.especial === "trabajos") return verTrabajos();
  if (m.especial === "dashboard") return verDashboard();
  if (m.especial === "equipo") return verMiembros();
  if (m.especial === "accesos") return verAccesos();
  if (m.especial === "blog") return verBlog();
  if (m.especial === "comunicaciones") return verComunicaciones();
  if (m.especial === "configuracion") return verConfiguracion();
  if (m.especial === "cubiertos") return verCubiertos();
  if (m.especial === "estatutos") return verEstatutos();
  if (m.especial === "documentacion") return verDocumentacion();
  if (m.especial === "guia") return verGuia();
  if (m.especial === "agenda") return verAgenda();
  if (m.especial === "contabilidad") return verContabilidad();
  if (m.especial === "obras") return verObras();
  if (m.especial === "stock") return verStock();
  if (m.especial === "visitas") return verVisitas();
  if (m.especial === "tareas") return verTareas();
  if (m.especial === "notas") return verNotas();
  if (m.especial === "fichaCliente") return verFichaCliente();
  if (m.especial === "fichaObra") return verFichaObra();
  if (m.especial === "fichaProfesional") return verFichaProfesional();
  if (m.especial === "listaEditable") return verListaEditable(k);
  if (m.especial === "origenes") return verOrigenes();
  if (m.especial === "documento") return verDocumentos(k);
  if (m.especial === "cie") return verCie();
  if (m.especial === "testSeguridad") return verTestsSeguridad();
  if (m.especial === "recomendaciones") return verRecomendaciones();
  if (m.especial === "velvet") return verVelvet();
  return verTabla(k);
}

// Los filtros de cada vista van en la URL: «#obras?cliente=Ana&estado=en curso».
// Así F5, un marcador o Ctrl+clic abren la vista tal y como estaba. Se
// escriben con replaceState (no llenan el historial ni disparan hashchange)
// cada vez que la vista se repinta, y se leen al arrancar y si cambia la URL.
// «#costes/obra/20» es la forma antigua del enlace a los gastos de una obra.
function vistaDeHash() {
  var h = location.hash.replace(/^#/, ""), p = {};
  var vieja = /^[^\/?]+\/obra\/(\d+)/.exec(h);
  if (vieja) p.obra = vieja[1];
  var i = h.indexOf("?");
  if (i >= 0) {
    try { new URLSearchParams(h.slice(i + 1)).forEach(function (v, c) { p[c] = v; }); } catch (e) {}
  }
  return { k: h.split(/[?\/]/)[0], p: p, filtrada: Object.keys(p).length > 0 };
}

// Pone en su sitio los filtros que trae la URL, antes de pintar la vista.
function aplicarFiltroUrl(h) {
  var p = h.p;
  if (!h.filtrada) return;
  // Las fichas solo llevan el id de lo que enseñan.
  if (/^ficha_/.test(h.k)) {
    if (Number(p.id)) {
      FICHA[h.k] = Number(p.id);
      if (h.k === "ficha_cliente") FICHA_ID = Number(p.id);
    }
    return;
  }
  if (h.k === "notas") NOTAS_OBRA = p.obra || "";
  else {
    FILTRO[h.k] = { cliente: "", obra: "", por: "", estado: "" };
    Object.keys(p).forEach(function (c) { if (c !== "q" && c !== "periodo") FILTRO[h.k][c] = p[c]; });
  }
  var periodo = /^\d{4}(-\d{2})?$/.test(p.periodo || "") ? p.periodo : "";
  // En Obras el periodo es un filtro más de la lista; en el Panel y en
  // orígenes, el periodo que comparten.
  if (h.k === "obras") FILTRO.obras.periodo = periodo;
  else if (periodo) PERIODO = periodo;
}

// La búsqueda escrita que trae la URL, para el cuadro «Buscar…».
function qUrl() { return vistaDeHash().k === vistaActual ? (vistaDeHash().p.q || "") : ""; }

// Escribe en la URL los filtros de la vista actual. Lo vacío no se escribe.
function actualizarUrl(cambios) {
  var h = vistaDeHash();
  if (h.k !== vistaActual) return;
  var p = Object.assign({}, h.p, cambios), qs = new URLSearchParams();
  Object.keys(p).forEach(function (c) {
    if (p[c] !== "" && p[c] !== null && p[c] !== undefined) qs.set(c, p[c]);
  });
  var texto = qs.toString().replace(/\+/g, "%20");
  try { history.replaceState(null, "", "#" + vistaActual + (texto ? "?" + texto : "")); } catch (e) {}
}

// Lo que se escribe en cualquier «Buscar…» también va a la URL.
document.addEventListener("input", function (e) {
  if (e.target && e.target.id === "buscar") actualizarUrl({ q: e.target.value.trim() });
});

window.addEventListener("hashchange", function () {
  var h = vistaDeHash();
  if (!MODULOS[h.k] || !puedeVer(h.k)) return;
  // La ficha que ya se está viendo, con su mismo id: no hay nada que repintar.
  if (h.k === vistaActual && /^ficha_/.test(h.k) && Number(h.p.id) === FICHA[h.k]) return;
  if (h.k !== vistaActual || h.filtrada) {
    aplicarFiltroUrl(h);
    ir(h.k);
  }
});

/* ── Vista genérica de tabla ──────────────────────────────────────────── */
// Filtro elegido en cada tabla que lo tiene. Se conserva al volver de guardar.
var FILTRO = {};

function verTabla(clave) {
  var m = MODULOS[clave];
  var refs = [];
  columnasDe(m).concat(camposDe(m)).forEach(function (c) {
    var de = listaDe(c);
    if (de && refs.indexOf(de) < 0) refs.push(de);
  });

  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nuevo</button>";
  $("#btn-nuevo").addEventListener("click", function () {
    var e = m.filtro && FILTRO[clave], inicial = null;
    if (e && (e.obra || e.cliente)) {
      inicial = {};
      if (e.obra) inicial[m.filtro.c] = e.obra === "ninguna" ? "ninguna" : Number(e.obra);
      if (e.cliente) inicial._cliente = e.cliente;
    }
    abrirFormulario(clave, null, inicial);
  });

  var fil = m.filtro;
  if (fil && fil.cliente && veClientes() && refs.indexOf(fil.cliente) < 0) refs.push(fil.cliente);
  // En Clientes el desplegable filtra la propia lista.
  var propio = m.filtroPropio;
  if (propio && refs.indexOf(propio) < 0) refs.push(propio);
  // Desplegables de otros campos: el profesional en los partes; el estado y
  // la categoría en los gastos. Cada uno guarda lo elegido (y lo pone en la
  // URL) con su nombre, «por» si no dice otro.
  var pors = [].concat(m.filtroPor || []).filter(function (x) { return !x.soloAdmin || esAdmin(); })
    .map(function (x) { return Object.assign({ param: "por" }, x); });
  // Con «ops» las opciones son fijas (el estado de una solicitud) y no hay
  // lista que cargar.
  pors.forEach(function (x) { if (x.de && refs.indexOf(x.de) < 0) refs.push(x.de); });

  Promise.all([api("/api/admin/" + m.recurso)].concat(refs.map(cargarRef)))
    .then(function (res) {
      var filas = res[0].filter(function (f) { return f.sociedad_id === undefined || deSociedad(f); });
      // Filtro por cliente y por obra. El cliente se escribe (va filtrando la
      // lista según se teclea) y, con él puesto, el desplegable de obras solo
      // ofrece las suyas.
      var est = (fil || propio || pors.length || m.filtrosUrl)
        ? (FILTRO[clave] = FILTRO[clave] || { cliente: "", obra: "", por: "" }) : null;
      $("#vista").innerHTML =
        '<div class="herr">' +
        ((fil && fil.cliente && veClientes()) || propio
          ? '<input id="filtro-cliente" list="lista-filtro-cliente" autocomplete="off" class="herr__cliente"' +
            ' placeholder="Cliente: escribe para filtrar…" value="' + esc(est.cliente) + '">' +
            '<datalist id="lista-filtro-cliente">' + (cache[fil ? fil.cliente : propio] || []).map(function (c) {
              return '<option value="' + esc(nombreCliente(c)) + '"></option>';
            }).join("") + "</datalist>"
          : "") +
        (fil ? '<select id="filtro" aria-label="' + esc(fil.todos) + '"></select>' : "") +
        (m.filtrosUrl ? '<select id="filtro-mes" aria-label="Fechas">' + opcionesMes(filas, est.mes) + "</select>" : "") +
        pors.map(function (por) {
          var elegido = est[por.param] || "";
          return '<select class="filtro-por" data-param="' + por.param + '" aria-label="' + esc(por.todos) + '">' +
            '<option value="">' + esc(por.todos) + "</option>" +
            (por.vacio ? '<option value="ninguno"' + (elegido === "ninguno" ? " selected" : "") + ">" +
                         esc(por.vacio) + "</option>" : "") +
            (por.ops ? por.ops.map(function (v) { return { nombre: v }; }) : cache[por.de] || []).map(function (o) {
              var v = String(o[por.campo || "id"]);
              return '<option value="' + esc(v) + '"' + (v === elegido ? " selected" : "") + ">" +
                     esc(o.titulo || o.nombre || nombreCliente(o)) + "</option>";
            }).join("") + "</select>";
        }).join("") +
        '<input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar…"></div>' +
        (m.filtrosUrl && (est.mano === "1" || est.pagado === "0")
          ? '<div class="herr herr--chips">' +
            (est.mano === "1" ? '<button class="btn btn--sm btn--fant" data-quitar-filtro="mano">Mano de obra ✕</button>' : "") +
            (est.pagado === "0" ? '<button class="btn btn--sm btn--fant" data-quitar-filtro="pagado">Sin pagar ✕</button>' : "") +
            "</div>"
          : "") +
        (m.encima ? '<div id="tabla-encima"></div>' : "") +
        (m.resumen ? '<div id="tabla-resumen"></div>' : "") +
        '<div class="tabla-caja"><div class="tabla-sel" id="tabla-sel" hidden></div><div class="tabla-scroll" id="caja-tabla"></div>' +
        (m.suma ? '<div class="tabla-suma" id="tabla-suma"></div>' : "") + "</div>";

      function clientesEscritos() { return clientesQueEncajan(fil.cliente, est && est.cliente); }
      function obraDe(id) {
        return (cache[fil.de] || []).filter(function (o) { return String(o.id) === String(id); })[0];
      }
      function pintarObras() {
        var clis = clientesEscritos();
        var obras = (cache[fil.de] || []).filter(function (o) {
          return !clis || clis.indexOf(String(o.cliente_id)) >= 0;
        });
        // La obra elegida se suelta si ya no es de los clientes que quedan.
        if (est.obra && est.obra !== "ninguna" &&
            !obras.some(function (o) { return String(o.id) === est.obra; })) est.obra = "";
        if (clis && est.obra === "ninguna") est.obra = "";
        $("#filtro").innerHTML =
          '<option value="">' + esc(clis ? "Todas sus obras (" + obras.length + ")" : fil.todos) + "</option>" +
          (clis ? "" : '<option value="ninguna"' + (est.obra === "ninguna" ? " selected" : "") + ">" +
                       esc(fil.vacio) + "</option>") +
          obras.map(function (o) {
            return '<option value="' + o.id + '"' + (String(o.id) === est.obra ? " selected" : "") + ">" +
                   esc(o.titulo || nombreCliente(o)) + "</option>";
          }).join("");
      }

      function repintar() {
        if (est) {
          var enUrl = { cliente: est.cliente, obra: est.obra };
          pors.forEach(function (por) { enUrl[por.param] = est[por.param]; });
          if (m.filtrosUrl) { enUrl.mes = est.mes || ""; enUrl.mano = est.mano || ""; enUrl.pagado = est.pagado || ""; }
          actualizarUrl(enUrl);
        }
        var q = llano($("#buscar").value);
        var clis = fil && fil.cliente ? clientesEscritos() : null;
        var vistas = filas.filter(function (f) {
          if (fil) {
            if (est.obra === "ninguna" && f[fil.c]) return false;
            if (est.obra && est.obra !== "ninguna" && String(f[fil.c]) !== est.obra) return false;
            if (clis) {
              var o = obraDe(f[fil.c]);
              if (!o || clis.indexOf(String(o.cliente_id)) < 0) return false;
            }
          }
          if (m.filtrosUrl) {
            if (est.mes && String(f.fecha || "").indexOf(est.mes) !== 0) return false;
            if (est.pagado === "0" && Number(f.pagado)) return false;
            if (est.mano === "1" && !(f.tiempo_id || esManoDeObra(f.categoria))) return false;
          }
          for (var i = 0; i < pors.length; i++) {
            var e = est[pors[i].param], c = pors[i].c;
            if (e && (e === "ninguno" ? f[c] : llano(f[c]) !== llano(e))) return false;
          }
          if (propio) {
            var cp = clientesQueEncajan(propio, est.cliente);
            if (cp && cp.indexOf(String(f.id)) < 0) return false;
          }
          return !q || textoBusqueda(m, f).indexOf(q) >= 0;
        });
        pintarFilas(clave, vistas);
        if (m.suma) $("#tabla-suma").innerHTML = m.suma(vistas);
        if (m.resumen) $("#tabla-resumen").innerHTML = m.resumen(vistas);
      }
      if (fil) pintarObras();
      repintar();
      if (m.encima) m.encima($("#tabla-encima"), filas, function () { ir(clave); });
      $("#buscar").addEventListener("input", repintar);
      if (fil) $("#filtro").addEventListener("change", function () {
        est.obra = this.value;
        repintar();
      });
      $$(".filtro-por").forEach(function (sel) {
        sel.addEventListener("change", function () {
          est[sel.dataset.param] = this.value;
          repintar();
        });
      });
      $$("[data-quitar-filtro]").forEach(function (b) {
        b.addEventListener("click", function () {
          est[b.dataset.quitarFiltro] = "";
          b.style.display = "none";
          repintar();
        });
      });
      if ($("#filtro-mes")) $("#filtro-mes").addEventListener("change", function () {
        est.mes = this.value;
        repintar();
      });
      if ($("#filtro-cliente")) $("#filtro-cliente").addEventListener("input", function () {
        est.cliente = this.value;
        if (fil) pintarObras();
        repintar();
      });
    })
    .catch(error);
}

// Ids de los clientes que encajan con lo escrito, o null si no hay nada
// escrito. Si el nombre está entero, solo ese: «Carmen López» no tiene por
// qué traer también a «Carmen López Díaz».
function clientesQueEncajan(lista, texto) {
  var q = llano(texto);
  if (!q) return null;
  // Todos los que contienen lo escrito, aunque uno se llame exactamente así:
  // «Ana» deja a «Ana», a «Ana Pérez» y a «Mariana».
  return (cache[lista] || []).filter(function (c) {
    return llano(nombreCliente(c)).indexOf(q) >= 0;
  }).map(function (c) { return String(c.id); });
}

// Lo que se busca en una fila: sus datos y además los nombres que enseña la
// tabla (la obra, el cliente, el profesional), no los números que guarda.
function textoBusqueda(m, f) {
  var partes = Object.keys(f).map(function (k) {
    return k === "lineas" ? lineasDe(f).map(function (l) { return l.concepto; }).join(" ") : f[k];
  });
  columnasDe(m).forEach(function (col) {
    if (col.tipo === "ref") partes.push(nombreDe(col.de, f[col.c]) || col.vacio || "");
    if (col.tipo === "clienteObra") partes.push(clienteDeObra(f[col.c]));
    if (col.tipo === "fecha") partes.push(fecha(f[col.c]));
  });
  return llano(partes.join(" "));
}

// Importe con IVA de un apunte que guarda la base.
function conIva(f) { return (Number(f.importe) || 0) * (1 + (Number(f.iva) || 0) / 100); }
// Lo que genera un parte, con el IVA de su gasto (21 % si el profesional es
// autónomo y factura; 0 si es de la plantilla).
function importeParte(f) { return (Number(f.importe) || 0) * (1 + (Number(f.iva_gasto) || 0) / 100); }

// Cliente de la obra de una fila, para los gastos, que cuelgan de la obra.
function clienteDeObra(obraId) {
  var o = (cache.obras || []).filter(function (x) { return x.id === obraId; })[0];
  return o && o.cliente_id ? nombreDe("clientes", o.cliente_id) : "";
}

function celda(col, fila) {
  var v = fila[col.c];
  if (col.tipo === "eur") return v ? eur(v) : "—";
  if (col.tipo === "sociedad") return esc(nombreSociedad(v));
  // Lo que genera un parte (horas × tarifa, con su IVA) y en qué estado está.
  if (col.tipo === "importeParte") {
    // El estado del gasto que genera el parte, el mismo que en Gastos.
    return v ? esc(eur(importeParte(fila))) + ' <span class="tag ' + (fila.pagado ? "tag--verde" : "tag--amber") + '">' +
               esc(fila.estado_gasto || (fila.pagado ? "pagado" : "Pendiente de cobro")) + "</span>" : "—";
  }
  if (col.tipo === "fecha") return esc(fecha(v));
  if (col.tipo === "estadoGasto") {
    var est = (cache["listas/gasto-estados"] || []).filter(function (e) { return e.nombre === v; })[0];
    return (v ? '<span class="tag ' + (est && est.pagado ? "tag--verde" : "tag--amber") + '">' + esc(v) + "</span>" : "—") +
      "";
  }
  if (col.tipo === "conIva") return fila[col.c] ? eur(conIva(fila)) : "—";
  if (col.tipo === "tique") {
    var nt = (fila.fotos || []).length + (fila.archivos || []).length;
    return nt ? '<span title="' + nt + " adjunto" + (nt === 1 ? "" : "s") + '">' + svg(ico.clip) + " " + nt + "</span>"
              : '<span style="color:var(--muted-2)">—</span>';
  }
  if (col.tipo === "clienteObra") return esc(clienteDeObra(v)) || "—";
  if (col.tipo === "duracion") {
    return "<b>" + esc(duracion(v)) + "</b>";
  }
  if (col.tipo === "ref") {
    return esc(nombreDe(col.de, v)) || (col.vacio ? '<span class="tag">' + esc(col.vacio) + "</span>" : "—");
  }
  if (col.tipo === "cantidad") {
    var bajo = fila.minimo > 0 && fila.cantidad <= fila.minimo;
    return '<span class="' + (bajo ? "tag tag--rojo" : "") + '">' +
           num(v) + " " + esc(fila.unidad || "") + "</span>";
  }
  if (col.tipo === "bool") {
    return '<span class="tag ' + (v ? "tag--verde" : "tag--amber") + '">' +
           esc(v ? col.si : col.no) + "</span>";
  }
  if (col.tipo === "tags") {
    if (!v) return "—";
    return String(v).split(",").map(function (x) {
      return '<span class="tag" style="margin-right:4px">' + esc(x.trim()) + "</span>";
    }).join("");
  }
  if (col.tipo === "estadoRapido") {
    // Desplegable en la propia fila: cambiar de estado no obliga a abrir la
    // ficha. El manejador está en pintarFilas.
    return '<select class="estado-rapido estado-rapido--' + esc(v) + '" data-estado="' +
      fila.id + '" aria-label="Estado de ' + esc(fila.nombre || "") + '">' +
      col.ops.map(function (o) {
        return "<option" + (o === v ? " selected" : "") + ">" + esc(o) + "</option>";
      }).join("") + "</select>";
  }
  if (col.tipo === "nombreCliente") return (esc(nombreCliente(fila)) || "—") +
    (Number(fila.subcontratista) ? ' <span class="tag tag--azul">Subcontratista</span>' : "");
  if (col.tipo === "tag") {
    var clase = "";
    if (v === "en curso" || v === "atendida" || v === "terminada") clase = " tag--verde";
    if (v === "pendiente" || v === "presupuesto") clase = " tag--amber";
    if (v === "cancelada" || v === "descartada") clase = " tag--rojo";
    return v ? '<span class="tag' + clase + '">' + esc(v) + "</span>" : "—";
  }
  return esc(v) || "—";
}

// Las casillas de una tabla y la barra con lo marcado y su botón.
function activarSeleccion(sel, caja, filas) {
  var barra = $("#tabla-sel"), todos = $("#sel-todos"), casillas = $$("[data-sel]", caja);
  function marcadas() {
    var ids = casillas.filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.sel; });
    return filas.filter(function (f) { return ids.indexOf(String(f.id)) >= 0; });
  }
  function pintar() {
    var ms = marcadas();
    casillas.forEach(function (c) { c.closest("tr").classList.toggle("is-sel", c.checked); });
    todos.checked = ms.length === casillas.length;
    todos.indeterminate = ms.length > 0 && ms.length < casillas.length;
    barra.hidden = !ms.length;
    if (!ms.length) return;
    barra.innerHTML = "<b>" + esc(sel.resumen(ms)) + "</b>" +
      '<button class="btn btn--fant btn--sm" id="sel-nada">Quitar selección</button>' +
      '<button class="btn btn--amber btn--sm" id="sel-ok">' + svg(ico.ok) + esc(sel.boton) + "</button>";
    $("#sel-nada").addEventListener("click", function () { marcar(false); });
    $("#sel-ok").addEventListener("click", function () { sel.fn(marcadas()); });
  }
  function marcar(v) { casillas.forEach(function (c) { c.checked = v; }); pintar(); }
  todos.addEventListener("change", function () { marcar(todos.checked); });
  casillas.forEach(function (c) { c.addEventListener("change", pintar); });
}

// Botones propios de cada fila, además de editar y borrar.
function accionesDe(m) { return m.acciones || (m.accion ? [m.accion] : []); }

function pintarFilas(clave, filas) {
  var m = MODULOS[clave], caja = $("#caja-tabla");
  // Al filtrar o buscar se empieza de cero: nunca queda marcado algo que no se ve.
  if ($("#tabla-sel")) $("#tabla-sel").hidden = true;
  if (!filas.length) {
    caja.innerHTML = '<div class="vacia">Todavía no hay nada aquí. Pulsa «Nuevo» para empezar.</div>';
    return;
  }
  var cols = columnasDe(m);
  var sel = m.seleccion && esAdmin() && filas.some(m.seleccion.puede) ? m.seleccion : null;
  var h = "<table><thead><tr>" + (sel
    ? '<th class="sel"><input type="checkbox" id="sel-todos" aria-label="Seleccionar todos los que se ven"></th>' : "");
  cols.forEach(function (c) { h += '<th' + (c.num ? ' class="num"' : "") + ">" + esc(c.t) + "</th>"; });
  h += '<th class="num">Acciones</th></tr></thead><tbody>';
  filas.forEach(function (f) {
    h += "<tr>" + (sel ? '<td class="sel">' + (sel.puede(f)
      ? '<input type="checkbox" data-sel="' + f.id + '" aria-label="Seleccionar ' + esc(f.concepto || f.nombre || "") + '">' : "") + "</td>" : "");
    cols.forEach(function (c, i) {
      // La primera columna (el nombre) lleva a la ficha, si el módulo la tiene.
      var v = celda(c, f);
      h += "<td" + (c.num ? ' class="num"' : "") + ">" + (i === 0 && m.ficha ? enlaceFicha(m.ficha, f.id, v) : v) + "</td>";
    });
    h += '<td class="acciones">' +
         accionesDe(m).map(function (a, i) {
           return a.oculta && a.oculta(f) ? ""
             : '<button data-accion="' + i + ":" + f.id + '" title="' + esc(a.titulo) + '">' + svg(ico[a.ico]) + "</button>";
         }).join("") +
         (m.soloAlta && !esAdmin()
           ? '<button data-editar="' + f.id + '" title="Ver o solicitar una modificación">' + svg(ico.lapiz) + "</button>"
           : '<button data-editar="' + f.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
             '<button class="borrar" data-borrar="' + f.id + '" title="Borrar">' + svg(ico.papelera) + "</button>") +
         "</td></tr>";
  });
  caja.innerHTML = h + "</tbody></table>";
  activarEnlacesFicha(caja);
  if (sel) activarSeleccion(sel, caja, filas);

  $$("[data-editar]", caja).forEach(function (b) {
    b.addEventListener("click", function () {
      abrirFormulario(clave, filas.filter(function (x) { return x.id == b.dataset.editar; })[0]);
    });
  });
  $$("[data-borrar]", caja).forEach(function (b) {
    b.addEventListener("click", function () { confirmarBorrado(clave, b.dataset.borrar); });
  });
  $$("[data-accion]", caja).forEach(function (b) {
    b.addEventListener("click", function () {
      var p = b.dataset.accion.split(":");
      accionesDe(m)[p[0]].fn(filas.filter(function (x) { return String(x.id) === p[1]; })[0]);
    });
  });
  // Cambio de estado desde la fila. Si el servidor lo rechaza, el desplegable
  // vuelve a su valor para no enseñar un estado que no se ha guardado.
  $$("[data-estado]", caja).forEach(function (sel) {
    sel.addEventListener("change", function () {
      var f = filas.filter(function (x) { return x.id == sel.dataset.estado; })[0];
      var antes = f.estado, ahora = sel.value;
      sel.disabled = true;
      api("/api/admin/" + m.recurso + "/" + f.id, { metodo: "PUT", datos: { estado: ahora } })
        .then(function () {
          f.estado = ahora;
          sel.className = "estado-rapido estado-rapido--" + ahora;
          actualizarCampana();
          avisar((f.nombre ? f.nombre + ": " : "") + ahora);
        })
        .catch(function (e) { sel.value = antes; avisar(e.message, "err"); })
        .finally(function () { sel.disabled = false; });
    });
  });
}

/* ── Modal ────────────────────────────────────────────────────────────── */
function modal(titulo, cuerpo, pie, ancho) {
  $("#modal-host").innerHTML =
    '<div class="modal" id="modal"><div class="modal__caja' + (ancho ? " modal__caja--ancho" : "") + '">' +
    '<div class="modal__cab"><h2>' + esc(titulo) + '</h2>' +
    '<button id="modal-x" aria-label="Cerrar">&times;</button></div>' +
    cuerpo + '<div class="modal__pie">' + pie + "</div></div></div>";
  $("#modal-x").addEventListener("click", cerrarModal);
  // A propósito NO se cierra al pinchar fuera: con un formulario a medio
  // rellenar, un clic despistado en el fondo tiraba todo lo escrito.
  // Se cierra con el aspa, con Cancelar o con Escape.
  document.addEventListener("keydown", escCierra);
}
function escCierra(e) { if (e.key === "Escape") cerrarModal(); }
function cerrarModal() {
  $("#modal-host").innerHTML = "";
  document.removeEventListener("keydown", escCierra);
}

// Los valores con los que se enseña un campo «soloSi». Con `clave`, los
// nombres de la lista que tienen ese papel (el estado «cancelada» de las
// citas, se llame como se llame).
function valoresSoloSi(s) {
  if (s.clave) {
    return (cache[s.de] || []).filter(function (x) { return x.clave === s.clave; })
      .map(function (x) { return x.nombre; });
  }
  return [].concat(s.valores || s.valor);
}

function campoHTML(campo, valor, esNuevo) {
  // La sociedad: en lo nuevo se puede dejar la que toque (la de su obra, su
  // presupuesto o su cliente), que la pone el servidor.
  if (campo.sociedad !== undefined) {
    campo = Object.assign({}, campo, { ops: (esNuevo && campo.sociedad ? [{ v: "", t: campo.sociedad }] : []).concat(opsSociedad(valor)) });
    if (esNuevo && !valor) valor = campo.c === "sociedad_id" && campo.sociedad === "La de su presupuesto" ? "" : socElegida() || (campo.sociedad ? "" : 1);
  }
  var v = valor === null || valor === undefined ? "" : valor;
  if (campo.tipo === "fechahora" && v) {
    v = String(v).replace(" ", "T").slice(0, 16);
    // Lo guardado solo con el día (antes de poder poner hora): a las 00:00,
    // para que el campo no salga vacío y se pierda al guardar.
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) v += "T00:00";
  }
  // El responsable por defecto y el profesional de quien ha entrado se ponen siempre que
  // estén vacíos, también al editar algo que no tenía a nadie. El resto de
  // valores por defecto, solo en lo nuevo.
  var deSesion = campo.pordefecto === "responsable" || campo.pordefecto === "miProfesional" ||
                 campo.pordefecto === "profesionalGasto";
  if ((esNuevo || deSesion) && v === "" && campo.pordefecto !== undefined) {
    v = campo.pordefecto === "hoy" ? new Date().toISOString().slice(0, 10)
      : campo.pordefecto === "responsable" ? respDefecto()
      : campo.pordefecto === "profesionalGasto" ? ((YO && (YO.profesional_defecto || YO.profesional_id)) || "")
      : campo.pordefecto === "miProfesional" ? ((YO && YO.profesional_id) || "")
      : campo.pordefecto;
  }
  if (campo.tipo === "lineasGasto")
    return '<div class="campo" id="f-lineas"><div class="glin-filas"></div><div class="glin-pie">' +
      '<button type="button" class="btn btn--fant btn--sm" id="f-linea-mas">' + svg(ico.mas) + "Añadir línea</button>" +
      '<span id="f-lineas-total"></span></div></div>';
  if (campo.tipo === "check")
    return '<div class="campo campo--check"><label><input type="checkbox" id="c-' + campo.c + '" data-c="' + campo.c + '"' +
      (Number(v) ? " checked" : "") + "><span>" + esc(campo.t) + "</span></label>" +
      (campo.ayuda ? '<small style="color:var(--muted-2);font-size:.79rem">' + esc(campo.ayuda) + "</small>" : "") + "</div>";
  if (campo.tipo === "oculto")
    return '<input type="hidden" id="c-' + campo.c + '" data-c="' + campo.c + '" value="' + esc(v) + '">';
  var h = '<div class="campo"' +
          (campo.soloSi ? ' data-solosi="' + esc(campo.soloSi.campo) + "=" +
                          esc(valoresSoloSi(campo.soloSi).join("|")) + '"' : "") +
          '><label for="c-' + campo.c + '">' + esc(campo.t) + (campo.req ? " *" : "") + "</label>";
  if (campo.tipo === "horario") {
    h += '<input type="hidden" id="c-' + campo.c + '" data-c="' + campo.c + '" value="' + esc(v) + '"><div id="f-horario"></div>';
  } else if (campo.tipo === "area") {
    h += '<textarea id="c-' + campo.c + '" data-c="' + campo.c + '">' + esc(v) + "</textarea>";
  } else if (campo.tipo === "select") {
    h += '<select id="c-' + campo.c + '" data-c="' + campo.c + '">';
    var enLista = campo.ops.some(function (o) {
      return String(typeof o === "object" ? o.v : o) === String(v);
    });
    if (v !== "" && !enLista) h += '<option value="' + esc(v) + '" selected>' + esc(v) + (campo.c === "iva" ? " %" : "") + "</option>";
    campo.ops.forEach(function (o) {
      var val = (typeof o === "object") ? o.v : o;
      var txt = (typeof o === "object") ? o.t : o;
      h += '<option value="' + esc(val) + '"' + (String(val) === String(v) ? " selected" : "") + ">" + esc(txt) + "</option>";
    });
    h += "</select>";
  } else if (campo.tipo === "multi") {
    var puestos = String(v || "").split(",").map(function (x) { return x.trim(); });
    h += '<div class="multi" data-multi="' + campo.c + '">';
    campo.ops.forEach(function (o) {
      h += "<label><input type=\"checkbox\" value=\"" + esc(o) + "\"" +
           (puestos.indexOf(o) >= 0 ? " checked" : "") + ">" + esc(o) + "</label>";
    });
    h += "</div>";
  } else if (campo.tipo === "varios") {
    // Casillas con los registros de una lista; se guardan sus ids.
    var marcados = [].concat(v || []).map(String);
    h += '<div class="multi" data-varios="' + campo.c + '">';
    (cache[campo.de] || []).filter(function (o) {
      return o.activo !== 0 || marcados.indexOf(String(o.id)) >= 0;
    }).forEach(function (o) {
      h += '<label><input type="checkbox" value="' + o.id + '"' +
           (marcados.indexOf(String(o.id)) >= 0 ? " checked" : "") + ">" + esc(o.nombre || o.titulo) + "</label>";
    });
    h += "</div>";
  } else if (campo.tipo === "provincia") {
    h += '<select id="c-' + campo.c + '" data-c="' + campo.c + '" data-provincia>';
    var prov = v || "Ourense";   // por defecto, la de casa
    PROVINCIAS.forEach(function (o) {
      h += '<option value="' + esc(o) + '"' + (o === prov ? " selected" : "") + ">" + esc(o) + "</option>";
    });
    h += "</select>";
  } else if (campo.tipo === "cp") {
    // Al escribirlo se pone la provincia sola (ver abrirFormulario).
    h += '<input id="c-' + campo.c + '" data-c="' + campo.c + '" data-cp' +
         ' inputmode="numeric" maxlength="5" autocomplete="off"' +
         ' placeholder="32001" value="' + esc(v) + '">';
  } else if (campo.tipo === "ciudad") {
    // input + datalist: se escribe y va filtrando, pero admite cualquier
    // valor. Un <select> obligaría a tener TODOS los municipios de España.
    h += '<input id="c-' + campo.c + '" data-c="' + campo.c + '" data-ciudad' +
         ' list="lista-' + campo.c + '" autocomplete="off"' +
         ' placeholder="Escribe para filtrar…" value="' + esc(v) + '">' +
         '<datalist id="lista-' + campo.c + '"></datalist>';
  } else if (campo.marcasAlEditar && !esNuevo) {
    h += '<div id="f-presus"><small style="color:var(--muted)">Cargando presupuestos…</small></div>';
  } else if (campo.tipo === "busca") {
    // Desplegable con buscador. Un <select> con doscientos presupuestos no hay
    // quien lo mire: aquí se escribe el número o el nombre del cliente y la
    // lista se va quedando corta sola. Lo que se guarda no es el texto, sino
    // el registro elegido (ver el guardado).
    var ops = opcionesBusca(campo);
    var yaEsta = ops.filter(function (o) { return String(o.id) === String(v); })[0];
    h += '<input id="c-' + campo.c + '" data-busca="' + campo.c + '"' +
         // Si además filtra obras, lo engancha el mismo código que en Gastos.
         (campo.filtraObras ? ' data-filtra-obras="' + esc(campo.filtraObras) + '" data-clientes="' + esc(campo.de) + '"' : "") +
         ' list="lista-' + campo.c + '" autocomplete="off"' +
         ' placeholder="' + esc(campo.placeholder || "Escribe para buscar…") + '"' +
         ' value="' + esc(yaEsta ? yaEsta.txt : "") + '">' +
         '<datalist id="lista-' + campo.c + '">' +
         ops.map(function (o) { return '<option value="' + esc(o.txt) + '"></option>'; }).join("") +
         "</datalist>";
  } else if (campo.tipo === "eurofijo") {
    // Importe que no se teclea: lo trae otro campo. Se enseña con formato de
    // euros, que es como se lee, y el número de verdad viaja en data-valor.
    h += '<input id="c-' + campo.c + '" data-c="' + campo.c + '" readonly' +
         ' data-valor="' + esc(v === "" ? "" : Number(v)) + '"' +
         ' placeholder="' + esc(campo.placeholder || "") + '"' +
         ' value="' + esc(v === "" ? "" : eur(v)) + '">';
  } else if (campo.tipo === "cliente") {
    // Desplegable de clientes que además deja escribir. Un nombre que no esté
    // en la lista no es un error: es un cliente nuevo y el servidor le abre
    // ficha al guardar. Con un <select> habría que darlo de alta antes, en
    // otra pestaña, y volver aquí a empezar de cero.
    h += '<input id="c-' + campo.c + '" data-c="' + campo.c + '" data-cliente="' + esc(campo.de) + '"' +
         ' list="lista-' + campo.c + '" autocomplete="off"' +
         ' placeholder="Elige un cliente o escribe un nombre nuevo"' +
         ' value="' + esc(v) + '">' +
         '<datalist id="lista-' + campo.c + '">' +
         (cache[campo.de] || []).map(function (o) {
           return '<option value="' + esc(o.nombre) + '"></option>';
         }).join("") + "</datalist>";
  } else if (campo.tipo === "lista") {
    // Desplegable con una lista que se edita en el panel (categorías y estados
    // de los gastos). Se guarda el nombre. Vacío: el primero, o el primer
    // estado pendiente. Un valor que ya no está en la lista se conserva.
    // Opciones que un miembro no puede elegir (la mano de obra en los gastos:
    // sale del parte de horas). Si ya la lleva, se conserva para no cambiarla.
    var items = (cache[campo.de] || []).filter(function (x) {
      return !campo.soloAdminSi || esAdmin() || !campo.soloAdminSi(x) || x.nombre === v;
    });
    // Hay listas donde no contestar es una respuesta: cómo nos conoció un
    // cliente no siempre se sabe, y poner el primero por defecto sería
    // inventárselo justo en el dato del que luego sale el informe.
    if (v === "" && !campo.vacio) {
      // Un gasto nuevo del administrador empieza pendiente de cobro (los de
      // los miembros los pone en aprobación el servidor).
      var pend = items.filter(function (x) { return x.clave === "cobro"; })[0] ||
                 items.filter(function (x) { return !x.pagado; })[0];
      v = ((campo.de === "listas/gasto-estados" && pend) || items[0] || {}).nombre || "";
    }
    h += '<select id="c-' + campo.c + '" data-c="' + campo.c + '">' +
         (campo.vacio ? '<option value=""' + (v === "" ? " selected" : "") + ">" +
                        esc(campo.vacio) + "</option>" : "") +
         (v && !items.some(function (x) { return x.nombre === v; })
           ? '<option value="' + esc(v) + '" selected>' + esc(v) + "</option>" : "") +
         items.map(function (x) {
           return '<option value="' + esc(x.nombre) + '"' + (x.nombre === v ? " selected" : "") + ">" + esc(x.nombre) + "</option>";
         }).join("") + "</select>";
  } else if (campo.tipo === "duracion") {
    // Horas y minutos por separado, que es como se piensa el tiempo. Lo que
    // se guarda son segundos, en un campo oculto que los dos van rellenando.
    var seg = Math.max(0, Number(v) || 0);
    h += '<div class="duracion" data-duracion="' + campo.c + '">' +
         '<input type="number" min="0" step="1" id="c-' + campo.c + '-h" value="' +
           Math.floor(seg / 3600) + '"><span>h</span>' +
         '<input type="number" min="0" max="59" step="1" id="c-' + campo.c + '-m" value="' +
           Math.round((seg % 3600) / 60) + '"><span>min</span></div>' +
         '<input type="hidden" id="c-' + campo.c + '" data-c="' + campo.c + '" value="' + seg + '">';
  } else if (campo.tipo === "filtraObras") {
    // No se guarda (no lleva data-c): solo sirve para encontrar la obra. Se
    // escribe y el desplegable de obras se queda con las de ese cliente.
    h += '<input id="c-' + campo.c + '" data-filtra-obras="' + esc(campo.para) + '"' +
         // La lista de clientes va en data-clientes y no en data-lista: ese lo
         // pisa el desplegable de sugerencias al enfocar el campo (guarda ahí
         // el id del datalist) y el filtro se quedaba sin clientes.
         ' data-clientes="' + esc(campo.de) + '" list="lista-' + campo.c + '" autocomplete="off"' +
         (campo.obras ? ' data-obras="' + esc(campo.obras) + '"' : "") +
         (campo.primero ? ' data-primero="1"' : "") +
         ' placeholder="' + (campo.primero ? "Escribe el nombre del cliente…" : "Escribe para filtrar las obras…") +
         '" value="' + esc(v) + '">' +
         '<datalist id="lista-' + campo.c + '">' + (cache[campo.de] || []).map(function (o) {
           return '<option value="' + esc(nombreCliente(o)) + '"></option>';
         }).join("") + "</datalist>";
  } else if (campo.tipo === "ref" && campo.sinObra) {
    // Aquí vacío no significa «sin rellenar» sino una elección: ninguna obra.
    // Por eso va aparte del vacío de verdad, que no deja guardar. Un registro
    // que ya existe sin obra se abre con esa opción elegida.
    var ninguna = (!esNuevo && v === "") || v === "ninguna";
    var conNinguna = true;
    h += '<select id="c-' + campo.c + '" data-c="' + campo.c + '">' +
         '<option value=""' + (!ninguna && v === "" ? " selected" : "") + ">— elige a qué va —</option>" +
         (conNinguna
           ? '<option value="ninguna"' + (ninguna ? " selected" : "") + ">" + esc(campo.sinObra) + "</option>"
           : "");
    if (v !== "" && !(cache[campo.de] || []).some(function (o) { return String(o.id) === String(v); })) {
      h += '<option value="' + esc(v) + '" selected>(lo lleva otra persona)</option>';
    }
    (cache[campo.de] || []).forEach(function (o) {
      h += '<option value="' + o.id + '"' + (String(o.id) === String(v) ? " selected" : "") + ">" +
           esc(o.titulo || nombreCliente(o)) + "</option>";
    });
    h += "</select>";
  } else if (campo.tipo === "ref") {
    var opciones = cache[campo.de] || [];
    // «soloYo»: un miembro solo se elige a sí mismo (y conserva el que ya
    // hubiera puesto el administrador).
    var soloYo = campo.soloYo && !esAdmin();
    if (soloYo) {
      opciones = opciones.filter(function (o) {
        return String(o.id) === String((YO && YO.profesional_id) || "") || String(o.id) === String(v);
      });
    }
    h += '<select id="c-' + campo.c + '" data-c="' + campo.c + '">' +
         (soloYo && opciones.length ? "" : '<option value="">' +
         (campo.de === "equipo" ? "— nadie: solo el administrador —"
          : campo.req ? "— elige " + esc(campo.t.toLowerCase()) + " —" : "— sin asignar —") + "</option>");
    // Si la ficha apunta a algo que esta persona no ve (el administrador la
    // enlazó con el cliente de un compañero), se conserva: sin esta opción el
    // desplegable saldría en blanco y al guardar se perdería el enlace.
    if (v !== "" && !(cache[campo.de] || []).some(function (o) { return String(o.id) === String(v); })) {
      h += '<option value="' + esc(v) + '" selected>(lo lleva otra persona)</option>';
    }
    opciones.forEach(function (o) {
      h += '<option value="' + o.id + '"' + (String(o.id) === String(v) ? " selected" : "") + ">" +
           esc(campo.etiqueta ? campo.etiqueta(o) : (o.titulo || nombreCliente(o))) + "</option>";
    });
    h += "</select>";
  } else if (campo.tipo === "avisos") {
    // Cada fila, «número + minutos/horas/días antes». Lo que se guarda son los
    // minutos separados por comas, en un campo oculto que las filas rellenan.
    h += '<div class="avisos" data-avisos="' + campo.c + '">' +
         String(v || "").split(",").filter(function (x) { return x.trim(); }).map(filaAviso).join("") +
         '<button type="button" class="btn btn--fant btn--sm avisos__mas">' + svg(ico.mas) + "Añadir aviso</button></div>" +
         '<input type="hidden" id="c-' + campo.c + '" data-c="' + campo.c + '" value="' + esc(v) + '">';
  } else {
    var tipo = campo.tipo === "numero" ? "number" : campo.tipo === "fecha" ? "date"
             : campo.tipo === "fechahora" ? "datetime-local"
             : campo.tipo === "email" ? "email" : "text";
    h += '<input id="c-' + campo.c + '" data-c="' + campo.c + '" type="' + tipo + '"' +
         (campo.tipo === "numero" ? ' step="any"' : "") +
         (campo.placeholder ? ' placeholder="' + esc(campo.placeholder) + '"' : "") +
         ' value="' + esc(v) + '">';
  }
  if (campo.ayuda) h += '<small style="color:var(--muted-2);font-size:.79rem">' + esc(campo.ayuda) + "</small>";
  return h + "</div>";
}

var UNIDADES_AVISO = [{ t: "minutos", uno: "minuto", m: 1 }, { t: "horas", uno: "hora", m: 60 },
                      { t: "días", uno: "día", m: 1440 }];
function filaAviso(minutos) {
  minutos = Number(minutos) || 0;
  var u = minutos && minutos % 1440 === 0 ? 1440 : minutos && minutos % 60 === 0 ? 60 : 1;
  var n = minutos ? minutos / u : "";
  return '<div class="avisos__fila">' +
    '<input type="number" min="1" step="1" inputmode="numeric" aria-label="Cuánto antes" value="' + n + '">' +
    '<select aria-label="Unidad">' + UNIDADES_AVISO.map(function (x) {
      return '<option value="' + x.m + '"' + (x.m === u ? " selected" : "") + ">" +
             (n === 1 ? x.uno : x.t) + "</option>";
    }).join("") + "</select><span>antes</span>" +
    '<button type="button" class="avisos__quitar" aria-label="Quitar este aviso">×</button></div>';
}
// «1 día y 30 minutos antes», para el resumen de la cita.
function textoAvisos(avisos) {
  var partes = String(avisos || "").split(",").filter(function (x) { return x.trim(); }).map(function (x) {
    var n = Number(x), u = n % 1440 === 0 ? 1440 : n % 60 === 0 ? 60 : 1, k = n / u;
    var nom = u === 1440 ? (k === 1 ? "día" : "días") : u === 60 ? (k === 1 ? "hora" : "horas")
            : (k === 1 ? "minuto" : "minutos");
    return k + " " + nom;
  });
  if (!partes.length) return "";
  return (partes.length > 1 ? partes.slice(0, -1).join(", ") + " y " + partes[partes.length - 1]
                            : partes[0]) + " antes";
}

/* ── Clientes: persona física o jurídica, y su horario ───────────────── */
var DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

// El formulario de cliente según el tipo: la razón social en vez del nombre y,
// en las empresas, el horario. El tipo se elige a mano (pedido el 2026-12-29).
function tipoDeCliente(registro) {
  var sel = $("#c-tipo");
  function pintar() {
    $('label[for="c-nombre"]').textContent = sel.value === "juridica" ? "Razón social *" : "Nombre *";
  }
  sel.addEventListener("change", pintar);
  // De quién puede venir: solo de un subcontratista, y no de sí mismo.
  var de = $("#c-subcontratista_id");
  if (de) $$("option", de).forEach(function (o) {
    var c = (cache.clientes || []).filter(function (x) { return String(x.id) === o.value; })[0];
    if (!o.value) o.textContent = "— ninguno: es cliente directo —";
    else if (c && !o.selected && (!Number(c.subcontratista) || (registro && registro.id === c.id))) o.remove();
  });
  pintar();
  editorHorario();
}

// El horario en la ficha: enlazado con su perfil de Google (se consulta cada
// vez) o escrito a mano, que también vale de reserva si Google falla.
function editorHorario() {
  var caja = $("#f-horario"), oculto = $("#c-horario"), lugar = $("#c-google_place_id"), descartado = $("#c-google_descartado");
  var dias = [];
  try { dias = JSON.parse(oculto.value || "[]"); } catch (e) { dias = []; }
  function hora(d, t, i) {
    var x = (dias[d] || [])[t] || [];
    return '<input type="time" data-d="' + d + '" data-t="' + t + '" data-i="' + i + '" value="' +
           esc(x[i] === "24:00" ? "00:00" : x[i] || "") + '" aria-label="' + DIAS_SEMANA[d] + (i ? ", cierra" : ", abre") + '">';
  }
  caja.innerHTML = '<div id="fh-google" class="fh-google"></div><div class="fh-dias">' + DIAS_SEMANA.map(function (n, d) {
    return '<div class="fh-dia"><span>' + n + "</span><div>" + hora(d, 0, 0) + "–" + hora(d, 0, 1) + "</div><div>" +
           hora(d, 1, 0) + "–" + hora(d, 1, 1) + "</div></div>";
  }).join("") + '</div><button type="button" class="btn btn--fant btn--sm" id="fh-copiar">Copiar el lunes hasta el viernes</button>' +
    '<small style="color:var(--muted-2);font-size:.79rem;display:block;margin-top:6px">Un día en blanco es que no abre. ' +
    "El segundo tramo es para quien cierra a mediodía.</small>";
  function guardar() {
    var v = DIAS_SEMANA.map(function (_, d) {
      return [0, 1].map(function (t) {
        return $$('input[data-d="' + d + '"][data-t="' + t + '"]', caja).map(function (i) { return i.value; });
      }).filter(function (x) { return x[0] || x[1]; });
    });
    // A medias también se manda: el servidor dice qué falta.
    oculto.value = v.some(function (x) { return x.length; }) ? JSON.stringify(v) : "";
  }
  $$('input[type="time"]', caja).forEach(function (i) { i.addEventListener("input", guardar); });
  $("#fh-copiar").addEventListener("click", function () {
    [1, 2, 3, 4].forEach(function (d) {
      $$('input[data-d="' + d + '"]', caja).forEach(function (i) {
        i.value = $('input[data-d="0"][data-t="' + i.dataset.t + '"][data-i="' + i.dataset.i + '"]', caja).value;
      });
    });
    guardar();
  });

  var g = $("#fh-google"), activo = false;
  function texto() { return [$("#c-nombre").value, $("#c-ciudad").value || $("#c-ayuntamiento").value].filter(Boolean).join(" ").trim(); }
  function pintar(lista) {
    g.innerHTML = !activo
      ? "<p>Para que el horario salga solo de Google, pon la clave de Google en Configuración. Mientras tanto, " +
        'míralo y escríbelo aquí: <a href="#" id="fh-ver">ver su perfil en Google</a>.</p>'
      : lugar.value
        ? "<p><b>Enlazado con su perfil de Google.</b> El horario se consulta cada vez. El de abajo solo se usa si Google no contesta. " +
          '<a href="#" id="fh-quitar">Quitar el enlace</a></p>'
        : '<button type="button" class="btn btn--amber btn--sm" id="fh-buscar">' + svg(ico.mapa) + "Buscar su horario en Google</button>" +
          (lista ? (lista.length ? listaNegocios(lista) : "<p>Google no encuentra ningún negocio con ese nombre.</p>")
            : descartado.value === "1" ? "<p>Marcado como que no está en Google: vale el horario de abajo.</p>"
            : "<p>Si no lo buscas tú, el panel lo busca solo al ponerle una visita, una obra o una cita.</p>");
    if ($("#fh-ver")) $("#fh-ver").addEventListener("click", function (e) {
      e.preventDefault();
      if (!texto()) { avisar("Escribe antes la razón social", "err"); return; }
      window.open("https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(texto()), "_blank", "noopener");
    });
    if ($("#fh-quitar")) $("#fh-quitar").addEventListener("click", function (e) { e.preventDefault(); lugar.value = ""; descartado.value = "1"; pintar(); });
    if ($("#fh-buscar")) $("#fh-buscar").addEventListener("click", function () {
      if (texto().length < 3) { avisar("Escribe antes la razón social", "err"); return; }
      this.disabled = true;
      api("/api/admin/horarios/buscar", { metodo: "POST", datos: { texto: texto() } }).then(pintar)
        .catch(function (err) { avisar(err.message, "err"); pintar(); });
    });
    $$("[data-lugar]", g).forEach(function (b) {
      b.addEventListener("click", function () { lugar.value = b.dataset.lugar; descartado.value = "0"; pintar(); });
    });
  }
  api("/api/admin/horarios/google").then(function (r) { activo = r.activo; if (document.body.contains(g)) pintar(); })
    .catch(function () {});
}

function tramosTexto(tramos) {
  if (!tramos.length) return "cerrado";
  if (tramos.length === 1 && tramos[0][0] === "00:00" && tramos[0][1] === "24:00") return "24 horas";
  return tramos.map(function (x) { return x[0] + "–" + x[1]; }).join(" y ");
}
// Los tramos de un día (AAAA-MM-DD): los de esa fecha si Google los da (los
// festivos de esta semana) o los del día de la semana.
function tramosDel(h, dia) {
  if (h.dias && h.dias[dia]) return h.dias[dia];
  var p = dia.split("-");
  return h.semanal[(new Date(+p[0], +p[1] - 1, +p[2]).getDay() + 6) % 7];
}
function fuenteHorario(h) {
  return h.fuente === "google"
    ? "según " + (h.negocio ? "el perfil de «" + esc(h.negocio) + "» en " : "") + (h.url ? '<a href="' + esc(h.url) + '" target="_blank" rel="noopener">Google Maps</a>' : "Google Maps") + ", consultado ahora"
    : "escrito a mano en su ficha" + (h.error ? " (" + esc(h.error) + ")" : "");
}

// El horario de un cliente. El servidor puede enlazarlo con su negocio de
// Google al preguntarlo: se apunta también en lo que ya está cargado.
function apuntarLugar(id, h) {
  (cache.clientes || []).forEach(function (x) { if (String(x.id) === String(id)) x.google_place_id = h.lugar || null; });
  return h;
}
function pedirHorario(id) {
  return api("/api/admin/clientes/" + id + "/horario").then(function (h) { return apuntarLugar(id, h); });
}
// La lista de negocios de Google para elegir uno.
function listaNegocios(lista) {
  return '<div class="eo-lista eo-lista--marcas fh-lista">' + lista.map(function (x) {
    return '<button type="button" class="eo-item" data-lugar="' + esc(x.id) + '"><b>' + esc(x.nombre) + "</b><small>" +
           esc(x.direccion) + "</small></button>";
  }).join("") + "</div>";
}
// Cuando Google no deja claro cuál es (o no es el que ha encontrado): se elige
// aquí mismo, se busca con otro nombre o se dice que no está.
function negocioHTML(h) {
  if (!h.candidatos)
    return h.lugar ? '<button type="button" class="enlace-ficha fh-otro" data-fh="otro">No es este negocio</button>' : "";
  return "<b>" + (h.candidatos.length ? "¿Cuál es en Google?" : h.corrige ? "Búscalo por el nombre con el que sale en Google." : "No lo encuentro en Google.") + "</b>" +
    (h.candidatos.length ? listaNegocios(h.candidatos) : "") +
    '<div class="fh-busca"><input type="text" data-fh-texto aria-label="Buscar en Google con otro nombre" placeholder="Nombre comercial y pueblo">' +
    '<button type="button" class="btn btn--fant btn--sm" data-fh="buscar">Buscar</button></div>' +
    '<button type="button" class="enlace-ficha fh-otro" data-fh="no">No está en Google</button>';
}
// «cambia(h)» recibe el horario nuevo; «actual()» da el que se está viendo.
function activarNegocio(caja, id, actual, cambia) {
  function elegir(lugar) {
    api("/api/admin/clientes/" + id() + "/horario/negocio", { metodo: "PUT", datos: { lugar: lugar } })
      .then(function (h) { cambia(apuntarLugar(id(), h)); }).catch(function (e) { avisar(e.message, "err"); });
  }
  function buscar() {
    var t = $("[data-fh-texto]", caja).value.trim();
    if (t.length < 3) { avisar("Escribe el nombre con el que sale en Google", "err"); return; }
    api("/api/admin/horarios/buscar", { metodo: "POST", datos: { texto: t } })
      .then(function (l) { cambia(Object.assign({}, actual(), { candidatos: l, error: null })); })
      .catch(function (e) { avisar(e.message, "err"); });
  }
  caja.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-lugar],[data-fh]");
    if (!b) return;
    if (b.dataset.lugar) elegir(b.dataset.lugar);
    else if (b.dataset.fh === "no") elegir(null);
    else if (b.dataset.fh === "otro") cambia(Object.assign({}, actual(), { candidatos: [], corrige: true }));
    else buscar();
  });
  caja.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && ev.target.matches("[data-fh-texto]")) { ev.preventDefault(); buscar(); }
  });
  // Escribir aquí no es cambiar el formulario.
  ["input", "change"].forEach(function (t) { caja.addEventListener(t, function (ev) { ev.stopPropagation(); }); });
}

// Enseña el horario del cliente junto a las fechas y avisa si alguna cae
// fuera. No impide guardar: la primera vez que se pulsa Guardar lo dice, y la
// segunda guarda. Lo que ya estaba así y no se toca no vuelve a preguntar.
function vigilarHorario(op) {
  var caja = document.createElement("div"), h = null, de = null, visto = null, turno = 0, espera = false, sigue = null;
  caja.className = "horario-cli";
  caja.hidden = true;
  // Detrás del campo; si va en una fila de dos, detrás de la fila.
  var campo = op.tras.closest(".rejilla-2") || op.tras.closest(".campo");
  campo.parentNode.insertBefore(caja, campo.nextSibling);
  function problemas() {
    if (!h || h.tipo !== "juridica") return [];
    if (h.cerrado) return [h.cerrado];
    if (!h.semanal) return [];
    var ms = op.momentos(), a = String((ms[0] || {}).v || ""), b = String((ms[1] || {}).v || "");
    var fuera = ms.map(function (x, i) {
      var v = String(x.v || ""), dia = v.slice(0, 10), hora = v.slice(11, 16);
      if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return null;
      var tramos = tramosDel(h, dia);
      // Las 00:00 son las obras que solo tienen día: se mira si abre.
      var bien = !hora || hora === "00:00" ? tramos.length
        : tramos.some(function (t) { return i ? hora > t[0] && hora <= t[1] : hora >= t[0] && hora < t[1]; });
      if (bien) return null;
      return x.t + " (" + diaLargo(dia) + (hora && hora !== "00:00" ? ", " + hora : "") + "): ese día " +
        (tramos.length ? "abre " + tramosTexto(tramos) : "no abre");
    }).filter(Boolean);
    // Empieza y termina abierto, pero cierra en medio.
    if (!fuera.length && a.length > 10 && b.slice(0, 10) === a.slice(0, 10) && b > a &&
        a.slice(11, 16) !== "00:00" && !tramosDel(h, a.slice(0, 10)).some(function (t) {
          return a.slice(11, 16) >= t[0] && b.slice(11, 16) <= t[1]; }))
      fuera.push("Cierra en medio: ese día abre " + tramosTexto(tramosDel(h, a.slice(0, 10))));
    return fuera;
  }
  function firma() { return de + "|" + op.momentos().map(function (x) { return x.v; }).join("|"); }
  function pintar() {
    if (visto !== null && visto !== firma() && op.boton.textContent === "Guardar igualmente") op.boton.textContent = "Guardar";
    caja.hidden = !espera && (!h || h.tipo !== "juridica");
    if (caja.hidden) return;
    if (!h) { caja.className = "horario-cli"; caja.textContent = "Consultando su horario en Google…"; return; }
    var p = problemas();
    var dias = op.momentos().map(function (x) { return String(x.v || "").slice(0, 10); })
      .filter(function (d, i, a) { return d.length === 10 && a.indexOf(d) === i; });
    caja.className = "horario-cli" + (p.length || (h.candidatos && !h.semanal) ? " horario-cli--mal" : "");
    caja.innerHTML = (h.cerrado ? "<b>" + esc(h.cerrado) + "</b><br>" : "") +
      (h.cerrado ? "" : !h.semanal ? "No sé qué horario tiene esta empresa." + (h.error ? " " + esc(h.error) : h.candidatos || h.lugar ? "" : " No está en Google: escríbelo en su ficha.")
        : (p.length ? "<b>Fuera del horario del cliente.</b><br>" + p.map(esc).join("<br>") : "") +
          (p.length ? "" : dias.length ? dias.map(function (d) { return "Horario del " + esc(diaLargo(d)) + ": <b>" + tramosTexto(tramosDel(h, d)) + "</b>"; }).join("<br>")
            : semanaTexto(h.semanal)) +
          "<small>" + fuenteHorario(h) + "</small>") +
      (h.candidatos || h.lugar ? '<div class="fh-negocio">' + negocioHTML(h) + "</div>" : "");
  }
  function mirar() {
    var id = op.cliente();
    if (String(id || "") === String(de || "")) { pintar(); return; }
    de = id; h = null;
    var cli = (cache.clientes || []).filter(function (x) { return String(x.id) === String(id); })[0];
    espera = !!id && !(cli && cli.tipo !== "juridica");
    var este = ++turno;
    pintar();
    if (!espera) { listo(); return; }
    pedirHorario(id).catch(function () { return { tipo: "juridica", semanal: null, dias: {}, error: "No se pudo consultar." }; })
      .then(function (r) {
        if (este !== turno) return;
        h = r; espera = false;
        pintar(); listo();
      });
  }
  // Se pulsó Guardar antes de saber el horario: ahora sí se guarda (o avisa).
  function listo() {
    if (!sigue) return;
    var t = sigue; sigue = null;
    op.boton.disabled = false; op.boton.textContent = t;
    if (document.body.contains(op.boton)) op.boton.click();
  }
  op.zona.addEventListener("change", function () { setTimeout(mirar, 0); });
  op.zona.addEventListener("input", function () { setTimeout(pintar, 0); });
  activarNegocio(caja, function () { return de; }, function () { return h; }, function (r) { h = r; visto = ""; pintar(); });
  mirar();
  // Lo que traía el registro al abrirlo (solo si ya existía).
  var inicial = op.nuevo === false ? firma() : "";
  return {
    frena: function () {
      mirar();
      if (espera) {
        if (!sigue) sigue = op.boton.textContent;
        op.boton.disabled = true; op.boton.textContent = "Mirando su horario…";
        return true;
      }
      var duda = h && h.candidatos && !h.semanal && !h.corrige;
      if ((!duda && !problemas().length) || firma() === visto || firma() === inicial) return false;
      visto = firma();
      pintar();
      caja.scrollIntoView({ block: "center" });
      op.boton.textContent = "Guardar igualmente";
      avisar((duda ? "No sé el horario de esta empresa: dime cuál es en Google" : "Está fuera del horario del cliente") +
             ". Si quieres dejarlo así, pulsa «Guardar igualmente»", "err");
      return true;
    }
  };
}
// Los siete días, juntando los seguidos que abren igual: «Lunes a viernes 09:00–14:00».
function semanaTexto(semanal) {
  var grupos = [];
  semanal.forEach(function (t, d) {
    var txt = tramosTexto(t), g = grupos[grupos.length - 1];
    if (g && g.txt === txt) g.a = d; else grupos.push({ de: d, a: d, txt: txt });
  });
  return grupos.map(function (g) {
    return DIAS_SEMANA[g.de] + (g.a > g.de ? (g.a === g.de + 1 ? " y " : " a ") + DIAS_SEMANA[g.a].toLowerCase() : "") + ": <b>" + g.txt + "</b>";
  }).join("<br>");
}

// El concepto de un gasto: la categoría y, detrás, lo que se quiera añadir
// («Material · Cable de 2,5»). Al cambiar de categoría cambia solo el
// principio. Editando no se toca nada hasta que se cambia la categoría.
var SEP_CONCEPTO = " · ";
function montarConcepto(esNuevo) {
  var sel = $("#c-categoria"), inp = $("#c-concepto");
  if (!sel || !inp) return;
  function delante() {
    var c = sel.value.trim();
    return c.charAt(0).toUpperCase() + c.slice(1);
  }
  // Sin nada detrás, el separador sobra.
  function limpiar() { inp.value = inp.value.replace(/\s*·\s*$/, "").trim(); }
  var puesta = delante();
  function montar() {
    limpiar();
    var resto = inp.value;
    if (puesta && resto === puesta) resto = "";
    else if (puesta && resto.indexOf(puesta + SEP_CONCEPTO) === 0) resto = resto.slice((puesta + SEP_CONCEPTO).length);
    puesta = delante();
    inp.value = [puesta, resto].filter(Boolean).join(SEP_CONCEPTO);
  }
  if (esNuevo) montar();
  sel.addEventListener("change", montar);
  // Al entrar en el campo queda listo para seguir escribiendo.
  inp.addEventListener("focus", function () {
    if (!puesta || inp.value !== puesta) return;
    inp.value = puesta + SEP_CONCEPTO;
    inp.setSelectionRange(inp.value.length, inp.value.length);
  });
  inp.addEventListener("blur", limpiar);
  $("#f-guardar").addEventListener("click", limpiar);   // antes que el que guarda
}

// Las líneas guardadas de un gasto, o [] si es de una sola.
function lineasDe(g) {
  var l = g && g.lineas;
  try { return (typeof l === "string" ? JSON.parse(l) : l) || []; } catch (e) { return []; }
}

// Editor de las líneas de un gasto. El detalle se ve siempre (pedido el
// 2026-12-28), salvo en el de un parte de horas; el botón de quitar, con más de una.
function editorLineasGasto(g) {
  var caja = $("#f-lineas"), filas = $(".glin-filas", caja);
  function poner(l) {
    var d = document.createElement("div");
    d.className = "glin";
    d.innerHTML =
      '<label class="glin__det"><span>Detalle</span><input class="gl-det" maxlength="200" placeholder="Qué es"></label>' +
      '<label><span>Total con IVA (€)</span><input class="gl-imp" type="number" step="0.01" inputmode="decimal"></label>' +
      '<label><span>IVA</span><select class="gl-iva">' + opcionesIva(l.iva) + "</select></label>" +
      '<button type="button" class="glin__quitar" title="Quitar la línea" aria-label="Quitar la línea">' + svg(ico.papelera) + "</button>";
    $(".gl-det", d).value = l.concepto || "";
    $(".gl-imp", d).value = l.importe === undefined ? "" : Math.round(conIva(l) * 100) / 100;
    filas.appendChild(d);
    return d;
  }
  function pintar() {
    var todas = $$(".glin", filas), total = 0;
    todas.forEach(function (d) { total += Number($(".gl-imp", d).value) || 0; });
    caja.classList.toggle("glin--una", !!(g && g.tiempo_id));
    caja.classList.toggle("glin--sola", todas.length === 1);
    $("#f-lineas-total").innerHTML = todas.length > 1 ? "Total: <b>" + eur(total) + "</b>" : "";
  }
  var puestas = lineasDe(g);
  if (!puestas.length) puestas = [g && g.importe !== null && g.importe !== undefined
    ? { importe: g.importe, iva: g.iva } : { iva: 21 }];
  puestas.forEach(poner);
  pintar();
  // El de un parte de horas sale de sus horas: no se reparte en líneas.
  if (g && g.tiempo_id) $("#f-linea-mas").hidden = true;
  filas.addEventListener("input", function (e) { if (e.target.classList.contains("gl-imp")) pintar(); });
  filas.addEventListener("click", function (e) {
    var b = e.target.closest(".glin__quitar");
    if (b) { b.closest(".glin").remove(); pintar(); }
  });
  $("#f-linea-mas").addEventListener("click", function () {
    var todas = $$(".glin", filas), ultima = todas[todas.length - 1];
    var nueva = poner({ iva: $(".gl-iva", ultima).value });
    pintar();
    $(".gl-det", nueva).focus();
  });
  return {
    // Rellena datos con lo escrito. Devuelve lo que falta, o null.
    leer: function (datos) {
      var falta = null, ls = $$(".glin", filas).map(function (d) {
        return { det: $(".gl-det", d).value.trim(), imp: $(".gl-imp", d).value.trim(), iva: Number($(".gl-iva", d).value) };
      });
      // Una línea añadida y dejada en blanco no cuenta.
      var llenas = ls.filter(function (l) { return l.det || l.imp !== ""; });
      if (!llenas.length) return "Importe con IVA incluido (€)";
      var out = llenas.map(function (l, i) {
        if (l.imp === "") falta = falta || (llenas.length > 1 ? "Importe de la línea " + (i + 1) : "Importe con IVA incluido (€)");
        // Con cuatro decimales: la base de 110 € al 10 % es 100, no 99,999999…
        return { concepto: l.det, importe: Math.round(Number(l.imp) / (1 + l.iva / 100) * 10000) / 10000, iva: l.iva };
      });
      if (out.length === 1 && !out[0].concepto) {
        datos.importe = out[0].importe; datos.iva = out[0].iva; datos.lineas = null;
      } else datos.lineas = out;
      return falta;
    }
  };
}

function abrirFormulario(clave, registro, inicial) {
  var m = MODULOS[clave], editando = !!registro;
  // Un miembro no edita lo que es «solo alta» (los gastos): propone cambios.
  var pideEdicion = !!(m.soloAlta && editando && !esAdmin());
  // "inicial": valores de partida para uno NUEVO (la agenda abre la cita en
  // el día que se pinchó). No es un registro: se crea, no se edita.
  var vals = registro || inicial || null;
  if (m.conIva && registro && registro.importe !== null && registro.importe !== undefined) {
    vals = Object.assign({}, registro, { importe: Math.round(conIva(registro) * 100) / 100 });
  }
  var refs = [];
  var campos = camposDe(m);
  campos.forEach(function (c) {
    var de = listaDe(c);
    if (de && refs.indexOf(de) < 0) refs.push(de);
  });

  // Las listas del formulario se piden de nuevo cada vez: la caché dura lo
  // que dure la pestaña, y una obra creada luego (o desde otro móvil) no
  // salía en el parte («Ese cliente no tiene obras»).
  refs.forEach(function (k) { delete cache[k]; });
  Promise.all(refs.map(cargarRef)).then(function () {
    var cuerpo = '<div class="aviso aviso--err" id="f-err" hidden></div>' +
      // El gasto de mano de obra de un parte se rehace cada vez que el parte
      // cambia: lo que se toque aquí (salvo el estado de pago) se pierde.
      (clave === "costes" && registro && registro.tiempo_id
        ? '<div class="aviso aviso--aviso">Este gasto sale de un parte de horas (horas × tarifa del profesional). ' +
          "Para cambiar el importe, corrige el parte o la tarifa; aquí solo cuenta el estado de pago.</div>"
        : "") +
      (pideEdicion
        ? '<div class="aviso aviso--aviso">Este gasto ya está apuntado' +
          (registro.estado ? " (" + esc(registro.estado) + ")" : "") + ". Cambia lo que haga falta y pulsa " +
          "«Solicitar modificación»: el gasto pasa a «Modificación solicitada» hasta que el administrador " +
          "la apruebe o la rechace." +
          (registro.edicion_pendiente ? " <b>Ya hay una petición esperando: la nueva la sustituye.</b>" : "") +
          "</div>"
        : "") +
      '<form id="f-form">';
    var buffer = [];
    campos.forEach(function (campo) {
      if (campo.mitad) {
        buffer.push(campo);
        if (buffer.length === 2) {
          cuerpo += '<div class="rejilla-2">' +
            campoHTML(buffer[0], vals && vals[buffer[0].c], !editando) +
            campoHTML(buffer[1], vals && vals[buffer[1].c], !editando) + "</div>";
          buffer = [];
        }
      } else {
        if (buffer.length) {
          cuerpo += campoHTML(buffer[0], vals && vals[buffer[0].c], !editando);
          buffer = [];
        }
        cuerpo += campoHTML(campo, vals && vals[campo.c], !editando);
      }
    });
    if (buffer.length) cuerpo += campoHTML(buffer[0], vals && vals[buffer[0].c], !editando);
    cuerpo += "</form>";
    if (pideEdicion) {
      cuerpo += '<div class="campo"><label for="f-motivo">Motivo del cambio</label>' +
        '<textarea id="f-motivo" maxlength="1000" placeholder="Qué está mal y por qué"></textarea></div>';
    }
    // Un miembro solo cambia el tique de un gasto suyo mientras está pendiente
    // de aprobación; después lo ve, pero no lo toca (lo mismo dice el servidor).
    var adjuntosFijos = pideEdicion && !gastoEnAprobacion(registro);
    if (m.fotos) {
      cuerpo += '<div class="vis-cab"><span class="vis-cab__t">' + esc(m.tituloFotos || "Imágenes") + "</span>" +
        (adjuntosFijos ? "" : '<span class="vis-cab__btns">' +
        '<label class="btn btn--amber btn--sm">' + svg(ico.camara) + "Hacer foto" +
          '<input type="file" accept="image/*" capture="environment" class="f-imagen" hidden></label>' +
        '<label class="btn btn--fant btn--sm">' + svg(ico.mas) + "Subir imagen" +
          '<input type="file" accept="image/*" multiple class="f-imagen" hidden></label></span>') + "</div>" +
        '<div class="fotos" id="f-fotos"></div>' +
        '<div class="vis-cab" style="margin-top:16px"><span class="vis-cab__t">' + esc(m.tituloArchivos || "Archivos") + "</span>" +
        (adjuntosFijos ? "" : '<span class="vis-cab__btns">' +
        '<label class="btn btn--fant btn--sm">' + svg(ico.clip) + "Adjuntar archivo" +
          '<input type="file" multiple class="f-archivo" hidden accept="' +
          EXT_ARCHIVO.map(function (e) { return "." + e; }).join(",") + '"></label></span>') + "</div>" +
        '<div class="adjuntos" id="f-archivos"></div>' +
        (adjuntosFijos
          ? '<small style="color:var(--muted-2);font-size:.79rem">El gasto ya está aprobado: el tique solo lo cambia el administrador.</small>'
          : '<small style="color:var(--muted-2);font-size:.79rem">PDF, Word, Excel, PowerPoint, OpenDocument, TXT o CSV, hasta 20 MB cada uno.</small>');
    }

    modal(pideEdicion ? "Pedir modificación del " + m.uno : m.uno ? (editando ? "Editar " + m.uno : m.nuevo || "Nueva " + m.uno)
               : (editando ? "Editar " : "Nuevo en ") + m.titulo.toLowerCase(), cuerpo,
      (editando && m.borrarDesdeFicha
        ? '<button class="btn btn--peligro" id="f-borrar" style="margin-right:auto">Borrar</button>'
        : "") +
      '<button class="btn btn--fant" id="f-cancelar">Cancelar</button>' +
      '<button class="btn btn--amber" id="f-guardar">' + (pideEdicion ? "Solicitar modificación" : "Guardar") + "</button>");

    var galeria = m.fotos ? galeriaFotos({
      caja: "#f-fotos", entradas: "#modal .f-imagen", guardar: "#f-guardar",
      existentes: registro && registro.fotos, fijas: adjuntosFijos,
      padre: function () { return m.recurso + "/" + (registro && registro.id); }
    }) : null;
    var adjuntos = m.fotos ? listaArchivos({
      caja: "#f-archivos", entradas: "#modal .f-archivo", guardar: "#f-guardar",
      existentes: registro && registro.archivos, fijas: adjuntosFijos,
      padre: function () { return m.recurso + "/" + (registro && registro.id); }
    }) : null;

    // La lista de ciudades depende de la provincia elegida y se rehace
    // cada vez que esta cambia.
    var selProv = $("#f-form [data-provincia]");
    function refrescarCiudades() {
      var prov = selProv ? selProv.value : "Ourense";
      var municipios = MUNICIPIOS[prov] || [];
      $$("#f-form [data-ciudad]").forEach(function (inp) {
        var dl = document.getElementById("lista-" + inp.dataset.c);
        if (!dl) return;
        dl.innerHTML = municipios.map(function (m) {
          return '<option value="' + esc(m) + '"></option>';
        }).join("");
      });
    }
    refrescarCiudades();

    // El código postal dice la provincia: en cuanto hay dos cifras se pone
    // sola. Si el CP no dice nada (a medio escribir), se deja lo que haya.
    var inpCP = $("#f-form [data-cp]");
    if (inpCP && selProv) {
      inpCP.addEventListener("input", function () {
        var prov = provinciaDeCP(inpCP.value);
        if (!prov || prov === selProv.value) return;
        selProv.value = prov;
        // Como si se hubiese elegido a mano: rehace la lista de concellos.
        selProv.dispatchEvent(new Event("change"));
      });
    }
    if (selProv) {
      selProv.addEventListener("change", function () {
        // Si la ciudad escrita no es de la provincia nueva, se limpia:
        // dejarla puesta daría un dato incoherente sin avisar.
        var prov = selProv.value, municipios = MUNICIPIOS[prov] || [];
        $$("#f-form [data-ciudad]").forEach(function (inp) {
          if (inp.value && municipios.indexOf(inp.value) < 0) inp.value = "";
        });
        refrescarCiudades();
      });
    }

    // Al escribir el nombre de un cliente que ya está fichado se traen su
    // correo y su teléfono, para no tener que ir a mirarlos. Solo se rellenan
    // los huecos y lo que se puso solo con el cliente anterior: un teléfono
    // escrito a mano no se pisa.
    var inpCli = $("#f-form [data-cliente]"), pegado = {};
    // En la solicitud el cliente es un desplegable: se traen igual sus datos.
    var selCliSol = m.recurso === "solicitudes" ? $("#c-cliente_id") : null;
    var origenCli = inpCli || selCliSol;
    if (origenCli) origenCli.addEventListener("change", function () {
      // Si el nombre pasa a ser el de otra persona —o el de nadie, porque se
      // está fichando a alguien nuevo—, lo que se trajo del cliente anterior
      // se borra. Dejarlo puesto acabaría dando de alta a un cliente nuevo
      // con el correo y el teléfono de otro.
      var elegidoSol = !inpCli && buscaElegida(campos.filter(function (c) { return c.c === "cliente_id"; })[0],
                                               selCliSol.value);
      var cli = inpCli ? clientePorNombre(inpCli.dataset.cliente, inpCli.value)
        : (elegidoSol ? elegidoSol.fila : null);
      var traido = false;
      ["email", "telefono"].forEach(function (c) {
        var el = $("#c-" + c);
        if (!el || (el.value.trim() && el.value !== pegado[c])) return;
        el.value = cli ? (cli[c] || "") : "";
        pegado[c] = el.value;
        if (el.value) traido = true;
      });
      if (cli && traido) avisar("Datos de contacto de " + nombreCliente(cli));
    });

    // Con un cliente elegido, el buscador solo sugiere lo suyo: buscar el
    // presupuesto de una obra entre los de toda la empresa es buscar de más.
    var selCliente = $("#c-cliente_id");
    function filtrarSugerencias() {
      $$("#f-form [data-busca]").forEach(function (inp) {
        var campo = campos.filter(function (c) { return c.c === inp.dataset.busca; })[0];
        if (!campo) return;
        var puesto = buscaElegida(campo, inp.value);
        pintarDatalist("lista-" + campo.c,
          soloDelCliente(opcionesBusca(campo), selCliente && selCliente.value,
                         puesto && puesto.id));
      });
    }
    if (selCliente) {
      filtrarSugerencias();
      selCliente.addEventListener("change", filtrarSugerencias);
    }

    var marcas = $("#f-presus") ? marcasDeObra(registro, selCliente) : null;

    // Antes que lo de las direcciones: al cambiar de cliente, el final del
    // anterior tiene que haberse quitado ya.
    var campoCli = campos.filter(function (c) { return c.c === "cliente_id"; })[0];
    function prepararFinal() {
      montarFinal(selCliente, $("#c-cliente_final_id"), campoCli && campoCli.tipo === "busca" ? campoCli : null);
    }
    if (selCliente && $("#c-cliente_final_id")) prepararFinal();

    // Al elegir en un desplegable con buscador, el campo que depende de él se
    // rellena solo (el importe de la obra sale del presupuesto). Si lo escrito
    // no es ninguna de las opciones se borra: dejar un texto a medias haría
    // creer que la obra tiene presupuesto cuando al guardar no tendría ninguno.
    $$("#f-form [data-busca]").forEach(function (inp) {
      var campo = campos.filter(function (c) { return c.c === inp.dataset.busca; })[0];
      if (!campo) return;
      inp.addEventListener("change", function () {
        var op = buscaElegida(campo, inp.value);
        if (op) inp.value = op.txt;      // se ve entero lo que ha quedado elegido
        else if (inp.value.trim()) {
          inp.value = "";
          avisar("Elige uno de la lista", "err");
        }
        (campo.trae || []).forEach(function (t) {
          var destino = $("#c-" + t.campo);
          if (!destino) return;
          var valor = op ? op.fila[t.de] : "";
          if (valor === null || valor === undefined) valor = "";
          if (destino.ponerFinal) destino.ponerFinal(valor);
          else if (destino.hasAttribute("data-valor")) {
            destino.dataset.valor = valor;
            destino.value = valor === "" ? "" : eur(valor);
          } else {
            // Se avisa del cambio a mano: de un cliente cuelgan otras cosas
            // (su dirección), y si no se dispara no se enteran.
            destino.value = valor;
            destino.dispatchEvent(new Event("change", { bubbles: true }));
          }
        });
      });
    });

    // Cliente para encontrar la obra: deja en el desplegable solo sus obras.
    // «Sin obra» y lo que lleva otra persona se ofrecen siempre. Al
    // editar, o al elegir la obra con el cliente vacío, se pone el de la obra.
    $$("#f-form [data-filtra-obras]").forEach(function (inp) {
      var sel = $("#c-" + inp.dataset.filtraObras);
      if (!sel) return;
      var todas = $$("option", sel).map(function (o) { return { v: o.value, t: o.text }; });
      function obraDe(id) {
        return (cache[inp.dataset.obras || "obras"] || []).filter(function (o) { return String(o.id) === String(id); })[0];
      }
      function clienteDeLaObra() {
        var o = obraDe(sel.value);
        if (!inp.value.trim() && o && o.cliente_id) inp.value = nombreDe(inp.dataset.clientes, o.cliente_id);
      }
      function filtrar() {
        var clis = clientesQueEncajan(inp.dataset.clientes, inp.value), antes = sel.value;
        var quedan = todas.filter(function (op) {
          var o = obraDe(op.v);
          // Vale el cliente de la obra y también su cliente final (la casa).
          return !clis || !o || clis.indexOf(String(o.cliente_id)) >= 0 ||
                 (finalDe(o) && clis.indexOf(String(finalDe(o))) >= 0);
        });
        // Con «primero el cliente», sin cliente no se ofrece ninguna obra
        // (salvo la que ya tuviera puesta), y con él, solo las suyas.
        if (inp.dataset.primero) {
          quedan = quedan.filter(function (op) { return op.v !== "" && (clis || op.v === antes); });
          var suyas = quedan.filter(function (op) { return obraDe(op.v); }).length;
          quedan.unshift({ v: "", t: !clis ? "— elige primero el cliente —"
                                   : suyas ? "— elige la obra —" : "Ese cliente no tiene obras" });
        }
        sel.innerHTML = quedan.map(function (op) {
          return '<option value="' + esc(op.v) + '">' + esc(op.t) + "</option>";
        }).join("");
        sel.value = antes;
        if (sel.value !== antes) sel.value = "";
        // Si el cliente tiene una sola obra, es esa.
        if (inp.dataset.primero && clis && !sel.value && quedan.length === 2) sel.value = quedan[1].v;
      }
      clienteDeLaObra();
      filtrar();
      inp.addEventListener("input", filtrar);
      // También al salir del campo: el buscador borra lo que no es un cliente.
      inp.addEventListener("change", filtrar);
      sel.addEventListener("change", clienteDeLaObra);
    });

    // Campos que solo se pintan cuando otro campo tiene cierto valor: el
    // motivo de la cancelación no tiene por qué estorbar mientras la cita
    // sigue en pie.
    $$("#f-form [data-solosi]").forEach(function (caja) {
      var partes = caja.dataset.solosi.split("="), mando = $("#c-" + partes[0]);
      if (!mando) return;
      var valores = partes[1].toLowerCase().split("|");
      var repintar = function () {
        caja.style.display = valores.indexOf(String(mando.value).trim().toLowerCase()) >= 0 ? "" : "none";
      };
      repintar();
      mando.addEventListener("change", repintar);
    });

    var lineasG = $("#f-lineas") ? editorLineasGasto(registro) : null;
    if (clave === "costes" && !(registro && registro.tiempo_id)) montarConcepto(!editando);
    if (clave === "clientes") tipoDeCliente(registro);
    var vigila = m.horario ? vigilarHorario({
      nuevo: !editando, tras: $("#c-" + m.horario[m.horario.length - 1][0]), zona: $("#f-form"), boton: $("#f-guardar"),
      cliente: function () {
        function puesto(c) {
          var inp = $("#c-" + c), campo = campos.filter(function (x) { return x.c === c; })[0];
          if (!inp || !campo) return null;
          if (campo.tipo !== "busca") return inp.value || null;
          var op = buscaElegida(campo, inp.value);
          return op && op.id;
        }
        // La casa a la que se va (el cliente final) o, si no hay, el cliente.
        var obra = (cache.obras || []).filter(function (o) { return String(o.id) === puesto("obra_id"); })[0];
        return puesto("cliente_final_id") || puesto("cliente_id") || (obra && (finalDe(obra) || obra.cliente_id));
      },
      momentos: function () {
        return m.horario.map(function (x) { return { t: x[1], v: ($("#c-" + x[0]) || {}).value }; });
      }
    }) : null;

    $("#f-cancelar").addEventListener("click", cerrarModal);
    if ($("#f-borrar")) $("#f-borrar").addEventListener("click", function () {
      confirmarBorrado(clave, registro.id);
    });

    // Al elegir la hora de inicio, la de fin se pone sola una hora después.
    // Si la cita ya duraba más (una obra de varios días), se desplaza entera
    // y conserva lo que dura, para no deshacer el fin que se había puesto.
    if (m.duracion) {
      var inpIni = $("#c-" + m.duracion.inicio), inpFin = $("#c-" + m.duracion.fin);
      var iniAntes = inpIni ? inpIni.value : "";
      var moverFin = function () {
        var nuevo = leerLocal(inpIni.value);
        if (!nuevo) return;
        var antes = leerLocal(iniAntes), fin = leerLocal(inpFin.value);
        var dura = (antes && fin && fin > antes) ? fin - antes : m.duracion.minutos * 60000;
        inpFin.value = escribirLocal(new Date(nuevo.getTime() + dura));
        iniAntes = inpIni.value;
      };
      if (inpIni && inpFin) {
        inpIni.addEventListener("input", moverFin);
        inpIni.addEventListener("change", moverFin);
      }
    }

    // Al elegir el cliente, la dirección se copia de su ficha. Solo se tocan
    // los campos vacíos o los que se rellenaron solos con el cliente anterior:
    // si alguien ya escribió otra dirección (una obra en una segunda vivienda),
    // se respeta.
    if (m.direccionDe) {
      var selCli = $("#c-" + m.direccionDe.campo), puesto = {};
      var libre = function (c) {
        var el = $("#c-" + c);
        return !!el && (!el.value.trim() || el.value === puesto[c]);
      };
      var copiarDireccion = function (forzar) {
        if (forzar === true) ["direccion", "numero", "piso", "cp", "ciudad", "ayuntamiento"].forEach(function (c) {
          if ($("#c-" + c)) puesto[c] = $("#c-" + c).value;
        });
        var idDir = (m.direccionDe.final && m.direccionDe.final()) || selCli.value;
        var cli = (cache[m.direccionDe.de] || []).filter(function (x) {
          return String(x.id) === String(idDir);
        })[0];
        if (!cli) return;
        // Lo que depende de la provincia se mira ANTES de cambiarla: al
        // cambiarla se vacía, y entonces ya parecería libre siempre.
        var deProvincia = { ciudad: libre("ciudad"), ayuntamiento: libre("ayuntamiento") };
        var copiado = false;
        // La provincia va primero: al cambiarla se rehace la lista de
        // municipios y se vacía una ciudad que no sea de esa provincia.
        var prov = $("#c-provincia");
        if (prov && cli.provincia && deProvincia.ciudad && prov.value !== cli.provincia) {
          prov.value = cli.provincia;
          prov.dispatchEvent(new Event("change"));
          copiado = true;
        }
        ["direccion", "numero", "piso", "cp", "ciudad", "ayuntamiento"].forEach(function (c) {
          var el = $("#c-" + c);
          if (!el || !(c in deProvincia ? deProvincia[c] : libre(c))) return;
          // Si el cliente nuevo no tiene ese dato, se vacía el que se rellenó
          // con el anterior: mejor un hueco que el código postal de otra ciudad.
          var valor = cli[c] || "";
          if (valor && el.value !== valor) copiado = true;
          el.value = valor;
          puesto[c] = valor;
        });
        if (copiado) avisar("Dirección copiada de la ficha de " + nombreCliente(cli));
      };
      if (selCli) selCli.addEventListener("change", copiarDireccion);
      // El cliente final manda en la dirección. Si ya hay otra que no se puso
      // sola (la obra ya existía), se pregunta antes de cambiarla.
      var selFin = $("#c-cliente_final_id");
      if (selFin) selFin.addEventListener("change", function () {
        var f = (cache.clientes || []).filter(function (x) { return String(x.id) === selFin.value; })[0];
        var ajena = !libre("direccion") && f && String(f.direccion || "").trim() &&
          llano([f.direccion, f.numero, f.piso].join(" ")) !==
          llano(["direccion", "numero", "piso"].map(function (c) { return $("#c-" + c).value; }).join(" "));
        if (ajena && !confirm("La obra ya tiene una dirección. ¿Cambiarla por la de " + nombreCliente(f) + "?")) return;
        copiarDireccion(!!ajena);
      });
      // Nueva y con el cliente ya puesto (Crear obra desde un presupuesto):
      // la dirección se copia sin esperar a que alguien toque el cliente.
      if (selCli && selCli.value && !registro && libre("direccion"))
        selCli.dispatchEvent(new Event("change"));
    }
    // Al elegir la obra de una cita, su dirección. Solo si el campo está
    // vacío o lo rellenó la obra elegida antes: lo escrito a mano se respeta.
    // Lo mismo al elegir el cliente o el cliente final: la de la casa del
    // final y, si no hay final, la del cliente.
    if (m.direccionDeObra && $("#c-direccion")) {
      var dirPuesta = null;
      var ponerDireccion = function (nueva, aviso) {
        var campo = $("#c-direccion"), actual = campo.value.trim();
        if (actual && actual !== dirPuesta) return;
        campo.value = nueva;
        dirPuesta = nueva;
        if (nueva) avisar(aviso);
      };
      if ($("#c-obra_id")) $("#c-obra_id").addEventListener("change", function () {
        var o = (cache.obras || []).filter(function (x) { return String(x.id) === $("#c-obra_id").value; })[0];
        ponerDireccion(o ? direccionCompleta(o) : "", "Dirección de la obra puesta");
      });
      var clienteElegido = function (c) {
        var inp = $("#c-" + c), campo = campos.filter(function (x) { return x.c === c; })[0];
        if (!inp || !campo) return null;
        if (campo.tipo !== "busca") return (cache.clientes || []).filter(function (x) { return String(x.id) === inp.value; })[0] || null;
        var op = buscaElegida(campo, inp.value);
        return op ? op.fila : null;
      };
      ["cliente_id", "cliente_final_id"].forEach(function (c) {
        var inp = $("#c-" + c);
        if (inp) inp.addEventListener("change", function () {
          var cli = clienteElegido("cliente_final_id") || clienteElegido("cliente_id");
          ponerDireccion(cli ? direccionCompleta(cli) : "",
                         cli ? "Dirección de " + nombreCliente(cli) + " puesta" : "");
        });
      });
    }
    // Al elegir la visita (en un gasto o una cita), sus clientes, si no hay
    // otros puestos. Se avisa del cambio: de ellos cuelga la dirección.
    if ($("#c-visita_id")) $("#c-visita_id").addEventListener("change", function () {
      var vis = (cache.visitas || []).filter(function (x) { return String(x.id) === $("#c-visita_id").value; })[0];
      if (!vis) return;
      var inp = $('#f-form [data-busca="cliente_id"]'), fin = $("#c-cliente_final_id");
      var cli = (cache.clientes || []).filter(function (x) { return x.id === vis.cliente_id; })[0];
      if (inp && !inp.value.trim() && cli) {
        inp.value = nombreCliente(cli);
        inp.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (fin && fin.ponerFinal && !fin.value && vis.cliente_final_id && inp && cli && inp.value === nombreCliente(cli))
        fin.ponerFinal(vis.cliente_final_id);
    });
    $$("#f-form [data-duracion]").forEach(function (caja) {
      var c = caja.dataset.duracion, oculto = $("#c-" + c);
      var horas = $("#c-" + c + "-h"), minutos = $("#c-" + c + "-m");
      function sincronizar() {
        oculto.value = String(Math.max(0, (Number(horas.value) || 0) * 3600 +
                                          (Number(minutos.value) || 0) * 60));
      }
      horas.addEventListener("input", sincronizar);
      minutos.addEventListener("input", sincronizar);
    });
    $$("#f-form [data-avisos]").forEach(function (caja) {
      var oculto = $("#c-" + caja.dataset.avisos);
      function sincronizar() {
        oculto.value = $$(".avisos__fila", caja).map(function (f) {
          var n = Number(f.querySelector("input").value), sel = f.querySelector("select");
          // «1 día», «2 días»: la unidad concuerda con el número.
          $$("option", sel).forEach(function (o, i) {
            o.textContent = n === 1 ? UNIDADES_AVISO[i].uno : UNIDADES_AVISO[i].t;
          });
          return n > 0 ? Math.round(n * Number(sel.value)) : 0;
        }).filter(Boolean).join(",");
      }
      caja.addEventListener("input", sincronizar);
      caja.addEventListener("change", sincronizar);
      caja.addEventListener("click", function (e) {
        var quitar = e.target.closest(".avisos__quitar"), mas = e.target.closest(".avisos__mas");
        if (quitar) {
          quitar.closest(".avisos__fila").remove();
        } else if (mas) {
          if ($$(".avisos__fila", caja).length >= 5) { avisar("Como mucho 5 avisos por cita", "err"); return; }
          mas.insertAdjacentHTML("beforebegin", filaAviso(60));
          var filas = $$(".avisos__fila", caja);
          filas[filas.length - 1].querySelector("input").focus();
        } else return;
        sincronizar();
      });
    });
    $("#f-guardar").addEventListener("click", function () {
      var datos = {}, falta = null;
      $$("#f-form [data-multi]").forEach(function (caja) {
        var marcados = $$("input:checked", caja).map(function (i) { return i.value; });
        var campo = m.campos.filter(function (c) { return c.c === caja.dataset.multi; })[0];
        if (campo && campo.req && !marcados.length) falta = falta || campo.t;
        datos[caja.dataset.multi] = marcados.join(", ") || null;
      });
      $$("#f-form [data-varios]").forEach(function (caja) {
        var antes = [].concat((vals && vals[caja.dataset.varios]) || []).map(Number);
        var marcados = $$("input:checked", caja).map(function (i) { return Number(i.value); });
        datos[caja.dataset.varios] = antes.filter(function (x) { return marcados.indexOf(x) >= 0; })
          .concat(marcados.filter(function (x) { return antes.indexOf(x) < 0; }));
      });
      $$("#f-form [data-c]").forEach(function (el) {
        var campo = m.campos.filter(function (c) { return c.c === el.dataset.c; })[0];
        var val = el.value.trim();
        if (campo.req && !val) falta = falta || campo.t;
        if (campo.tipo === "check") datos[el.dataset.c] = el.checked ? 1 : 0;
        else if (campo.tipo === "eurofijo") {
          // Vacío = sin importe conocido; no se manda, para no poner a cero
          // una obra antigua que lo tuviera escrito a mano.
          if (el.dataset.valor !== "") datos[el.dataset.c] = Number(el.dataset.valor);
        }
        else if (campo.tipo === "numero" || campo.tipo === "duracion") {
          // Vacío = no se envía. La columna aplica su valor por defecto;
          // mandar null rompería el NOT NULL de iva, importe, etc.
          if (val !== "") datos[el.dataset.c] = Number(val);
        }
        else if (campo.tipo === "ref" && campo.sinObra && val === "ninguna") datos[el.dataset.c] = null;
        else if (campo.tipo === "ref") datos[el.dataset.c] = val === "" ? null : Number(val);
        else if (campo.tipo === "select" && campo.ops && campo.ops.length && typeof campo.ops[0] === "object" &&
                 typeof campo.ops[0].v === "number")
          datos[el.dataset.c] = Number(val);
        else if (campo.tipo === "fecha") { if (val !== "") datos[el.dataset.c] = val; }
        else datos[el.dataset.c] = val || null;
      });
      // Los desplegables con buscador guardan el registro elegido, no el texto.
      $$("#f-form [data-busca]").forEach(function (inp) {
        var campo = campos.filter(function (c) { return c.c === inp.dataset.busca; })[0];
        if (!campo) return;
        var op = buscaElegida(campo, inp.value);
        datos[campo.c] = op ? op.id : null;
        // Lo escrito tiene que ser uno de la lista: antes se guardaba sin
        // nada y sin avisar. Y uno obligatorio no se puede dejar vacío.
        if (!op && inp.value.trim()) falta = falta || (campo.t + " (ese no existe: elígelo de la lista)");
        else if (!op && campo.req) falta = falta || campo.t;
      });
      // Si el nombre escrito es el de un cliente de la lista, la solicitud
      // queda colgada de su ficha. Si no lo es y es nueva, el servidor le abre
      // una; si no lo es y se está editando, no se toca el enlace que tuviera:
      // cambiarle una tilde al nombre no es motivo para soltarle el cliente.
      if (inpCli) {
        var elegido = clientePorNombre(inpCli.dataset.cliente, inpCli.value);
        if (elegido) datos.cliente_id = elegido.id;
      }
      if (marcas && marcas.listo()) {
        if (marcas.cambia() && !marcas.ids().length) falta = falta || "Presupuesto (marca al menos uno)";
        // El importe lo calcula el servidor con los presupuestos marcados.
        if (marcas.ids().length) delete datos.importe_venta;
      }
      var faltaLinea = lineasG && lineasG.leer(datos);
      falta = falta || faltaLinea;
      if (falta) { var e = $("#f-err"); e.textContent = "Falta: " + falta; e.hidden = false; return; }
      if (vigila && vigila.frena()) return;
      if (m.conIva && !lineasG && datos.importe !== undefined) {
        // Con cuatro decimales: la base de 110 € al 10 % es 100, no 99,999999…
        datos.importe = Math.round(datos.importe / (1 + (Number(datos.iva) || 0) / 100) * 10000) / 10000;
      }

      var btn = $("#f-guardar"); btn.disabled = true; btn.textContent = "Guardando…";
      if (pideEdicion) {
        // Mientras está en aprobación el tique se puede completar: se sube
        // antes, y si eso era todo lo que cambiaba, no hace falta pedir nada.
        var tiqueNuevo = (galeria ? galeria.pendientes() : 0) + (adjuntos ? adjuntos.pendientes() : 0);
        Promise.resolve(galeria ? galeria.subir() : null)
          .then(function () { return adjuntos ? adjuntos.subir() : null; })
          .then(function () {
            return api("/api/admin/" + m.recurso + "/" + registro.id + "/solicitar-edicion",
                       { metodo: "POST", datos: { cambios: datos, motivo: $("#f-motivo").value.trim() } })
              .then(function () { return "Modificación solicitada. La aplicará el administrador si la aprueba"; })
              .catch(function (err) {
                if (tiqueNuevo && /No has cambiado nada/.test(err.message)) return "Tique guardado";
                throw err;
              });
          })
          .then(function (msg) {
            invalidar(); cerrarModal();
            avisar(msg);
            ir(VOLVER || clave);
          })
          .catch(function (err) {
            var e = $("#f-err"); e.textContent = err.message; e.hidden = false;
            btn.disabled = false; btn.textContent = "Solicitar modificación";
          });
        return;
      }
      // Primero los presupuestos: si alguno no se puede poner, no se guarda nada.
      Promise.resolve(marcas && marcas.listo() && marcas.cambia()
        ? api("/api/admin/obras/" + registro.id + "/presupuestos", { metodo: "PUT", datos: { ids: marcas.ids() } }) : null)
        .then(function () {
          return api("/api/admin/" + m.recurso + (editando ? "/" + registro.id : ""),
                     { metodo: editando ? "PUT" : "POST", datos: datos });
        })
        .then(function (r) {
          // A partir de aquí ya existe: si falla una imagen, el siguiente
          // Guardar edita en vez de crear otra.
          registro = Object.assign({}, registro || {}, r); editando = true;
          return Promise.resolve(galeria ? galeria.subir() : null)
            .then(function () { return adjuntos ? adjuntos.subir() : null; });
        })
        .then(function () {
          invalidar(); cerrarModal(); ir(VOLVER || clave);
          // Una cita con avisos en un móvil que aún no los tiene activados:
          // se ofrece activarlos ahí mismo (si no, no llegaría nada).
          if (clave === "agenda" && datos.avisos) ofrecerAvisosMovil();
        })
        .catch(function (err) {
          var e = $("#f-err");
          var faltan = (galeria && galeria.pendientes()) || (adjuntos && adjuntos.pendientes());
          e.textContent = err.message + (faltan ? ". Falta algo por subir: pulsa Guardar otra vez." : "");
          e.hidden = false;
          btn.disabled = false; btn.textContent = "Guardar";
        });
    });
  });
}

function confirmarBorrado(clave, id) {
  var m = MODULOS[clave];
  modal("Confirmar borrado",
    "<p style='color:var(--muted)'>Se va a borrar este registro de <b>" + esc(m.titulo.toLowerCase()) +
    "</b>. No se puede deshacer.</p>",
    '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
    '<button class="btn btn--peligro" id="b-si">Borrar</button>');
  $("#b-no").addEventListener("click", cerrarModal);
  $("#b-si").addEventListener("click", function () {
    api("/api/admin/" + m.recurso + "/" + id, { metodo: "DELETE" })
      .then(function () { invalidar(); cerrarModal(); ir(VOLVER || clave); })
      .catch(error);
  });
}

/* ── Solicitud → cliente ──────────────────────────────────────────────── */
function pasarACliente(s) {
  modal("Pasar a cliente",
    '<p style="color:var(--muted);line-height:1.55">Se va a dar de alta a <b>' +
      esc(s.nombre) + "</b> como cliente" +
      (s.email ? ' con el correo <b>' + esc(s.email) + "</b>" : "") + ".<br>" +
      "Si ya hay un cliente con ese correo se enlaza con el que existe, " +
      "en vez de duplicarlo.</p>",
    '<button class="btn btn--fant" id="c-no">Cancelar</button>' +
    '<button class="btn btn--amber" id="c-si">Pasar a cliente</button>');
  $("#c-no").addEventListener("click", cerrarModal);
  $("#c-si").addEventListener("click", function () {
    this.disabled = true;
    api("/api/admin/solicitudes/" + s.id + "/convertir", { metodo: "POST" })
      .then(function (r) {
        invalidar();          // la caché de clientes se queda vieja si no
        cerrarModal();
        // El aviso va ANTES de repintar: si ir() falla por lo que sea, el
        // catch se lo tragaba y el usuario no llegaba a ver la confirmación.
        avisar(r.creado
          ? "Cliente creado: " + nombreCliente(r.cliente)
          : "Ya existía un cliente con ese correo. Solicitud enlazada con " +
            nombreCliente(r.cliente) + ".");
        ir("solicitudes");
      })
      .catch(function (e) { cerrarModal(); error(e); });
  });
}

/* Aviso breve flotante. No usa alert() para no cortar el flujo, y va colgado
   del <body> y no de #vista: la vista se repinta en cuanto responde la API y
   se llevaba por delante el aviso antes de que diese tiempo a leerlo. */
function avisar(texto, tipo) {
  var caja = document.createElement("div");
  caja.className = "toast" + (tipo === "err" ? " toast--err" : "");
  caja.textContent = texto;
  document.body.appendChild(caja);
  setTimeout(function () { caja.classList.add("toast--fuera"); }, 5200);
  setTimeout(function () { caja.remove(); }, 5600);
}

/* ── Cómo llegar ──────────────────────────────────────────────────────── */
/* Abre Google Maps con la ruta en coche desde donde estés hasta la dirección.
   Es el enlace oficial de rutas de Maps: en el móvil abre la app y deja la
   navegación lista para arrancar; en el ordenador abre la web. */
/* ── Mapa de clientes ─────────────────────────────────────────────────── */
// Un mapa sencillo de Galicia: los 313 concellos dibujados (admin/galicia.js,
// datos del IGN) y un punto en cada cliente. Sin teselas ni servicios de
// mapas: se carga el dibujo la primera vez que se abre Clientes.
var galiciaLista = null;
function cargarGalicia() {
  if (window.GALICIA_MAPA) return Promise.resolve(window.GALICIA_MAPA);
  if (galiciaLista) return galiciaLista;
  galiciaLista = new Promise(function (ok, mal) {
    var js = document.createElement("script");
    js.src = "galicia.js?v=1";
    js.onload = function () { ok(window.GALICIA_MAPA); };
    js.onerror = function () { galiciaLista = null; mal(new Error("No se pudo cargar el mapa")); };
    document.head.appendChild(js);
  });
  return galiciaLista;
}

function mapaClientes(el) {
  el.innerHTML =
    '<div class="tarjeta mapa-cli"><h3>Mapa de clientes <span id="mapa-cli-estado"></span></h3>' +
    '<div class="mapa-cli__cuerpo"><div class="mapa-cli__mapa" id="mapa-cli"></div>' +
    '<div class="mapa-cli__lado" id="mapa-cli-lado"></div></div></div>';
  var estado = $("#mapa-cli-estado");
  Promise.all([cargarGalicia(), api("/api/admin/clientes/mapa")]).then(function (r) {
    var G = r[0], datos = r[1];
    var caja = $("#mapa-cli");
    if (!caja) return;                       // se cambió de vista mientras cargaba
    var M = 12, NS = "http://www.w3.org/2000/svg";
    caja.innerHTML =
      '<svg viewBox="' + (-M) + " " + (-M) + " " + (G.w + 2 * M) + " " + (G.h + 2 * M) + '" role="img" aria-label="Mapa de Galicia con los clientes">' +
      '<g class="mg-concellos">' + G.concellos.map(function (c, i) {
        return '<path data-i="' + i + '" d="' + c.d + '"></path>';
      }).join("") + "</g>" +
      '<path class="mg-fronteras" d="' + G.fronteras + '"></path>' +
      '<path class="mg-contorno" d="' + G.contorno + '"></path>' +
      '<g class="mg-puntos"></g></svg>' +
      '<div class="mg-zoom"><button type="button" data-zoom="1" title="Acercar" aria-label="Acercar">+</button>' +
      '<button type="button" data-zoom="-1" title="Alejar" aria-label="Alejar">−</button>' +
      '<button type="button" data-zoom="0" title="Ver Galicia entera" aria-label="Ver Galicia entera">⟲</button></div>' +
      '<div class="mg-tip" id="mg-tip" hidden></div>';
    var svgEl = $("svg", caja), capa = $(".mg-puntos", caja), tip = $("#mg-tip");
    var trazos = $$(".mg-concellos path", caja);
    var puntos = [];
    // Los puntos miden lo mismo en pantalla sea cual sea el tamaño del mapa.
    var vbW = G.w + 2 * M, vbH = G.h + 2 * M, radio = 7;
    // Lo que se ve del dibujo (el viewBox): la rueda lo acerca o aleja
    // alrededor del ratón y arrastrar lo mueve. Galicia entera es lo más lejos.
    // La vista tiene la forma de la caja, para que al acercar se use entera.
    function completa() {
      var r = svgEl.getBoundingClientRect(), a = (r.width / r.height) || vbW / vbH;
      var w = a > vbW / vbH ? vbH * a : vbW, h = w / a;
      return { x: -M - (w - vbW) / 2, y: -M - (h - vbH) / 2, w: w, h: h };
    }
    var vb = completa();
    function pintarVista() {
      var F = completa();
      vb.w = Math.min(F.w, Math.max(F.w / 16, vb.w));
      vb.h = vb.w * F.h / F.w;
      // Que no se pierda Galicia de vista: el centro, dentro del dibujo.
      vb.x = Math.min(G.w + M - vb.w / 2, Math.max(-M - vb.w / 2, vb.x));
      vb.y = Math.min(G.h + M - vb.h / 2, Math.max(-M - vb.h / 2, vb.y));
      if (vb.w >= F.w) vb = F;
      svgEl.setAttribute("viewBox", [vb.x, vb.y, vb.w, vb.h].map(function (n) { return n.toFixed(2); }).join(" "));
      escalar();
    }
    function aDibujo(clientX, clientY) {
      var pt = svgEl.createSVGPoint();
      pt.x = clientX; pt.y = clientY;
      return pt.matrixTransform(svgEl.getScreenCTM().inverse());
    }
    function acercar(f, cx, cy) {
      var F = completa();
      var nw = Math.min(F.w, Math.max(F.w / 16, vb.w * f));
      f = nw / vb.w;
      vb.x = cx - (cx - vb.x) * f;
      vb.y = cy - (cy - vb.y) * f;
      vb.w = nw;
      pintarVista();
    }
    function escalar() {
      var r = svgEl.getBoundingClientRect();
      var sc = Math.min(r.width / vb.w, r.height / vb.h) || 1;
      radio = 6 / sc;
      $$(".mg-punto", capa).forEach(function (o) {
        o.setAttribute("r", radio.toFixed(1));
        o.style.strokeWidth = (2 / sc).toFixed(1);
      });
    }
    window.addEventListener("resize", function () { if (document.body.contains(caja)) pintarVista(); });

    function xy(p) { return [(p.lng - G.lon0) * G.k * G.s, (G.lat0 - p.lat) * G.s]; }
    // El concello de un punto: el trazado que lo contiene.
    function concelloDe(x, y) {
      var pt = svgEl.createSVGPoint ? svgEl.createSVGPoint() : null;
      if (!pt) return -1;
      pt.x = x; pt.y = y;
      for (var i = 0; i < trazos.length; i++) {
        if (trazos[i].isPointInFill && trazos[i].isPointInFill(pt)) return i;
      }
      return -1;
    }
    function poner(p) {
      var c = xy(p);
      p.x = c[0]; p.y = c[1];
      p.concello = concelloDe(p.x, p.y);
      puntos.push(p);
      var o = document.createElementNS(NS, "circle");
      o.setAttribute("cx", p.x.toFixed(1));
      o.setAttribute("cy", p.y.toFixed(1));
      o.setAttribute("class", "mg-punto" + (p.aprox ? " mg-punto--aprox" : ""));
      o.dataset.id = p.id;
      capa.appendChild(o);
      escalar();
    }
    // Los clientes de un mismo sitio (a pocos píxeles) salen juntos.
    function cerca(p) {
      return puntos.filter(function (q) { return Math.hypot(q.x - p.x, q.y - p.y) < radio * 1.5; });
    }
    function enTip(html, ev, fijo) {
      tip.innerHTML = html;
      tip.hidden = false;
      tip.classList.toggle("is-fijo", !!fijo);
      var r = caja.getBoundingClientRect();
      var x = ev.clientX - r.left, y = ev.clientY - r.top;
      tip.style.left = Math.min(Math.max(x, 90), r.width - 90) + "px";
      tip.style.top = y + "px";
    }
    function tipPuntos(lista) {
      return lista.map(function (q) {
        return '<a href="#ficha_cliente?id=' + q.id + '"><b>' + esc(q.nombre || "Cliente") + "</b></a>" +
               '<span class="mg-tip__sub">' + esc(q.donde || "") + (q.aprox ? " · aproximado" : "") + "</span>";
      }).join("");
    }
    var fijo = false;
    caja.addEventListener("mousemove", function (ev) {
      if (fijo || arrastre) return;
      var t = ev.target;
      if (t.classList && t.classList.contains("mg-punto")) {
        var p = puntos.filter(function (q) { return String(q.id) === t.dataset.id; })[0];
        if (p) return enTip(tipPuntos(cerca(p)), ev);
      }
      if (t.dataset && t.dataset.i !== undefined && t.parentNode.classList.contains("mg-concellos")) {
        var c = G.concellos[t.dataset.i];
        var n = puntos.filter(function (q) { return String(q.concello) === t.dataset.i; }).length;
        return enTip('<b class="mg-tip__t">' + esc(c.n) + "</b>" +
                     '<span class="mg-tip__sub">' + esc(c.p) + (n ? " · " + n + (n === 1 ? " cliente" : " clientes") : "") + "</span>", ev);
      }
      tip.hidden = true;
    });
    caja.addEventListener("mouseleave", function () { if (!fijo) tip.hidden = true; });
    // Al pinchar un punto la etiqueta se queda, para poder entrar en la ficha.
    // Rueda: acerca o aleja con el punto del ratón quieto.
    svgEl.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      var d = aDibujo(ev.clientX, ev.clientY);
      acercar(Math.exp(ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0018)), d.x, d.y);
      tip.hidden = true;
      fijo = false;
    }, { passive: false });
    // Arrastrar: mueve el mapa. Si se ha movido, el clic no abre nada.
    var arrastre = null, movido = false;
    svgEl.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0) return;
      arrastre = { x: ev.clientX, y: ev.clientY, vx: vb.x, vy: vb.y };
      movido = false;
    });
    window.addEventListener("pointermove", function (ev) {
      if (!arrastre) return;
      var dx = ev.clientX - arrastre.x, dy = ev.clientY - arrastre.y;
      if (!movido && Math.hypot(dx, dy) < 4) return;
      if (!movido) { movido = true; caja.classList.add("is-arrastrando"); tip.hidden = true; fijo = false; }
      var r = svgEl.getBoundingClientRect();
      var sc = Math.min(r.width / vb.w, r.height / vb.h) || 1;
      vb.x = arrastre.vx - dx / sc;
      vb.y = arrastre.vy - dy / sc;
      pintarVista();
    });
    window.addEventListener("pointerup", function () {
      if (!arrastre) return;
      arrastre = null;
      caja.classList.remove("is-arrastrando");
    });
    $(".mg-zoom", caja).addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-zoom]");
      if (!b) return;
      ev.stopPropagation();
      var z = Number(b.dataset.zoom);
      if (!z) { vb = completa(); pintarVista(); return; }
      acercar(z > 0 ? 0.6 : 1 / 0.6, vb.x + vb.w / 2, vb.y + vb.h / 2);
    });
    caja.addEventListener("click", function (ev) {
      var t = ev.target;
      if (movido) { movido = false; return; }
      if (t.closest && t.closest("#mg-tip a")) return;
      if (t.classList && t.classList.contains("mg-punto")) {
        var p = puntos.filter(function (q) { return String(q.id) === t.dataset.id; })[0];
        var lista = cerca(p);
        if (lista.length === 1) { location.hash = "#ficha_cliente?id=" + p.id; return; }
        fijo = true;
        return enTip(tipPuntos(lista), ev, true);
      }
      fijo = false;
      tip.hidden = true;
    });

    function lado(pendientes) {
      var por = {};
      ["A Coruña", "Lugo", "Ourense", "Pontevedra"].forEach(function (k) { por[k] = 0; });
      var fuera = 0;
      puntos.forEach(function (q) {
        if (q.concello >= 0) por[G.concellos[q.concello].p]++;
        else fuera++;
      });
      var falta = (datos.sin_direccion || 0) + (datos.no_encontrados || 0);
      $("#mapa-cli-lado").innerHTML =
        '<div class="mapa-cli__total"><b>' + puntos.length + "</b> " + (puntos.length === 1 ? "cliente" : "clientes") + " en el mapa</div>" +
        Object.keys(por).map(function (k) {
          return '<div class="mapa-cli__fila"><span>' + esc(k) + "</span><b>" + por[k] + "</b></div>";
        }).join("") +
        (fuera ? '<div class="mapa-cli__fila"><span>Fuera de Galicia</span><b>' + fuera + "</b></div>" : "") +
        '<div class="mapa-cli__nota">' +
        (pendientes ? "Situando " + pendientes + " más…" :
         falta ? falta + (falta === 1 ? " cliente" : " clientes") + " sin dirección o sin encontrar" : "Todos situados") +
        "</div>" +
        '<div class="mapa-cli__ley"><span><i class="mg-l"></i>Dirección exacta</span>' +
        '<span><i class="mg-l mg-l--aprox"></i>Solo el pueblo</span></div>';
      estado.textContent = "";
    }
    pintarVista();
    datos.puntos.forEach(poner);
    lado(datos.pendientes);
    // Los que faltan se van buscando de pocos en pocos (el buscador de
    // direcciones admite una consulta por segundo) y salen según llegan.
    function seguir(pendientes) {
      if (!pendientes || !document.body.contains(caja)) return;
      api("/api/admin/clientes/mapa/buscar", { metodo: "POST" }).then(function (b) {
        if (!document.body.contains(caja)) return;
        b.puntos.forEach(poner);
        if (b.error) { lado(0); $("#mapa-cli-lado .mapa-cli__nota").textContent = b.error; return; }
        if (!b.buscados) { lado(0); return; }
        lado(b.pendientes);
        seguir(b.pendientes);
      }).catch(function () { lado(0); });
    }
    seguir(datos.pendientes);
  }).catch(function (e) {
    var c = $("#mapa-cli");
    if (c) c.innerHTML = '<p class="mapa-cli__error">' + esc(e.message) + "</p>";
  });
}

function abrirMaps(f) {
  var ciudad = String(f.ciudad || "").trim();
  var provincia = String(f.provincia || "").trim();
  // En Ourense capital ciudad y provincia coinciden; no se repite.
  if (provincia.toLowerCase() === ciudad.toLowerCase()) provincia = "";
  var destino = [calleCliente(f), f.cp, ciudad, provincia, "España"]
    .map(function (x) { return String(x || "").trim(); })
    .filter(Boolean).join(", ");
  window.open("https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" +
              encodeURIComponent(destino), "_blank", "noopener");
}

/* ── Descarga del PDF ─────────────────────────────────────────────────── */
function descargarPdf(tipo, id, numero) {
  bajarPdf("/api/admin/documentos/" + tipo + "/" + id + "/pdf",
           (numero || NOMBRE_DOC[tipo].uno + "-" + id) + ".pdf");
}

// El PDF de una firma que se archivó al editar el presupuesto: lo que el
// cliente firmó aquel día, tal cual.
function descargarPdfFirma(d, firmaId) {
  bajarPdf("/api/admin/documentos/presupuestos/" + d.id + "/firmas/" + firmaId + "/pdf",
           (d.numero || "presupuesto-" + d.id) + "-firmado.pdf");
}

function bajarPdf(ruta, nombre) {
  // No se puede usar api(): eso espera JSON. Y tampoco vale un enlace
  // normal, porque la sesión va en la cabecera Authorization y un <a href>
  // no la manda. Se descarga a mano y se envuelve en un blob.
  fetch(API + ruta, {
    headers: { Authorization: "Bearer " + token }
  }).then(function (res) {
    if (res.status === 401) { salir(true); throw new Error("Sesión caducada"); }
    if (!res.ok) {
      // Una factura sin número o sin NIF se rechaza con 422 y un motivo
      // concreto; se enseña ese motivo en vez de un error genérico.
      return res.json().then(
        function (j) { throw new Error((j && j.detail) || "No se pudo generar el PDF"); },
        function () { throw new Error("No se pudo generar el PDF"); });
    }
    return res.blob();
  }).then(function (blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Se libera con retardo: revocarlo en el mismo tick corta la descarga
    // que acaba de empezar en algunos navegadores.
    setTimeout(function () { URL.revokeObjectURL(url); }, 8000);
  }).catch(function (e) { avisar(e.message, "err"); });
}

function error(err) {
  $("#vista").innerHTML = '<div class="aviso aviso--err">' + esc(err.message || err) + "</div>";
}

/* ── Dashboard ────────────────────────────────────────────────────────── */
// Periodo del panel: "2026" (un año) o "2026-09" (un mes). Por defecto, el
// año en curso. Se conserva mientras dura la sesión en el navegador.
var PERIODO = null;
var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
             "septiembre", "octubre", "noviembre", "diciembre"];

function periodoDe(fecha, tipo) {
  return tipo === "anio" ? String(fecha.getFullYear())
    : fecha.getFullYear() + "-" + ("0" + (fecha.getMonth() + 1)).slice(-2);
}
function nombrePeriodo(p) {
  if (p.length === 4) return "Año " + p;
  var n = MESES[Number(p.slice(5)) - 1];
  return n.charAt(0).toUpperCase() + n.slice(1) + " " + p.slice(0, 4);
}
// El periodo de al lado: un año o un mes antes (paso -1) o después (+1).
function periodoVecino(p, paso) {
  if (p.length === 4) return String(Number(p) + paso);
  return periodoDe(new Date(Number(p.slice(0, 4)), Number(p.slice(5)) - 1 + paso, 1), "mes");
}

// Pinta los botones de periodo en la barra de la vista y devuelve el elegido.
// Lo comparten el Panel y el informe de orígenes: el año o el mes elegido vale
// para los dos, así que al cambiarlo en uno sigue puesto al ir al otro.
function pintarPeriodo(repintar, porDefecto) {
  var hoy = new Date();
  var periodo = PERIODO || periodoDe(hoy, porDefecto || "anio");
  var actual = periodoDe(hoy, periodo.length === 4 ? "anio" : "mes");
  var anterior = periodoVecino(periodoDe(hoy, "mes"), -1);
  function boton(p, txt) {
    return '<button type="button" data-periodo="' + p + '"' + (p === periodo ? ' class="is-on"' : "") + ">" + txt + "</button>";
  }
  $("#vista-acciones").innerHTML =
    '<div class="periodo">' +
      '<div class="periodo__rapidos">' +
        boton(periodoDe(hoy, "anio"), "Este año") + boton(periodoDe(hoy, "mes"), "Este mes") +
        boton(anterior, "Mes anterior") +
      "</div>" +
      '<div class="periodo__nav">' +
        '<button type="button" data-periodo="' + periodoVecino(periodo, -1) + '" aria-label="Anterior">‹</button>' +
        "<b>" + esc(nombrePeriodo(periodo)) + "</b>" +
        '<button type="button" data-periodo="' + periodoVecino(periodo, 1) + '" aria-label="Siguiente"' +
          (periodo >= actual ? " disabled" : "") + ">›</button>" +
      "</div>" +
    "</div>";
  $$("#vista-acciones [data-periodo]").forEach(function (b) {
    b.addEventListener("click", function () {
      PERIODO = b.dataset.periodo;
      actualizarUrl({ periodo: PERIODO });
      repintar();
    });
  });
  return periodo;
}

function verDashboard() {
  // Un miembro mira sobre todo el mes en curso: lo que lleva ganado.
  var periodo = pintarPeriodo(verDashboard, esAdmin() ? "anio" : "mes");
  var esAnio = periodo.length === 4;

  api("/api/admin/dashboard?periodo=" + periodo + qsSociedad()).then(function (d) {
    if (d.miembro) return panelMiembro(d, periodo);
    var c = d.contadores, margenBruto = (d.periodo.ingresos || 0) - (d.periodo.gastos || 0);
    var irpfPer = irpfDeVarias(d.periodo.por_sociedad), margen = margenBruto - irpfPer;
    var del = esAnio ? "del año" : "del mes";

    var h = '<div class="metricas">' +
      // Lleva a Obras con el filtro «Obras activas», que cuenta lo mismo.
      metricaEnlace(c.obras_activas, "Obras activas", "", "#obras?estado=" + ESTADO_ACTIVAS) +
      // Cada caja lleva a la lista que suma su cifra, con el mismo filtro.
      (c.solicitudes_nuevas === null ? ""
        : metricaEnlace(c.solicitudes_nuevas, "Solicitudes sin atender", c.solicitudes_nuevas ? "metrica--azul" : "",
                        puedeVer("solicitudes") && "#solicitudes?estado=pendiente")) +
      // Resultados según la configuración del IVA; lo pendiente, siempre con IVA.
      metricaEnlace(eur(d.periodo.ingresos), "Ingresos " + del + " · " + etiquetaIva(), "metrica--verde",
                    puedeVer("ingresos") && "#ingresos?mes=" + periodo) +
      metricaEnlace(eur(d.periodo.gastos), "Gastos " + del + " · " + etiquetaIva(), "metrica--rojo",
                    puedeVer("costes") && "#costes?mes=" + periodo) +
      // El margen no es una lista: abre de dónde sale.
      metricaBoton(eur(margen), etiquetaMargen() + " " + del + " · " + etiquetaIva() +
              (irpfPer ? " · IRPF " + eur(irpfPer) : ""),
              margen >= 0 ? "metrica--verde" : "metrica--rojo", "pd-margen") +
      "</div>";

    h += '<div class="paneles--3 paneles">';

    // Evolución
    var ev = d.evolucion || [];
    var altura = function (v) { return v ? Math.max(3, v / tope * 100) : 0; };
    var tope = Math.max.apply(null, ev.map(function (m) { return Math.max(m.ingresos || 0, m.gastos || 0); }).concat([1]));
    h += '<div class="tarjeta"><h3>Ingresos y gastos <span>' +
         (esAnio ? esc(periodo) : "6 meses hasta " + esc(nombrePeriodo(periodo).toLowerCase())) +
         " · " + etiquetaIva() + "</span></h3>";
    if (!ev.length) h += '<div class="vacia">Sin movimientos todavía.</div>';
    else {
      h += '<div class="grafico">';
      ev.forEach(function (m) {
        h += '<div class="barra-col"><div class="barra-par">' +
             // Un mes sin movimientos no pinta barra: la rayita mínima hacía
             // creer que había algo.
             '<div class="barra barra--in" style="height:' + altura(m.ingresos) + '%"></div>' +
             '<div class="barra barra--out" style="height:' + altura(m.gastos) + '%"></div>' +
             "</div><small" + (m.mes === periodo ? ' class="is-on"' : "") + ">" +
             esc(String(m.mes).slice(5) + "/" + String(m.mes).slice(2, 4)) + "</small></div>";
      });
      h += '</div><div class="leyenda"><span><i style="background:var(--verde)"></i>Ingresos</span>' +
           '<span><i style="background:var(--rojo)"></i>Gastos</span></div>';
    }
    h += "</div>";

    // Pendientes
    h += '<div class="tarjeta"><h3>Pendiente <span>con IVA</span></h3>' +
         '<div style="display:grid;gap:14px">' +
         '<button type="button" class="pendiente-btn" data-pendiente="cobro" title="Ver el desglose">' +
         '<b style="font-family:var(--ff-h);font-size:1.5rem;color:var(--verde)">' + eur(d.pendientes.cobro) + "</b>" +
         '<div style="font-size:.83rem;color:var(--muted)">Por cobrar a clientes · ver desglose</div></button>' +
         '<button type="button" class="pendiente-btn" data-pendiente="pago" title="Ver el desglose">' +
         '<b style="font-family:var(--ff-h);font-size:1.5rem;color:var(--rojo)">' + eur(d.pendientes.pago) + "</b>" +
         '<div style="font-size:.83rem;color:var(--muted)">Por pagar a proveedores · ver desglose</div></button>' +
         "</div></div>";
    h += "</div>";

    // Obras y solicitudes recientes
    h += '<div class="paneles" style="margin-top:16px">';
    h += '<div class="tarjeta"><h3>Últimas obras <span>' + etiquetaMargen().toLowerCase() + " " + etiquetaIva() + "</span></h3>" + (d.obras_recientes.length
      ? '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + d.obras_recientes.map(function (o) {
          var m2 = margenNeto((o.importe_venta || 0) - (o.costes || 0), o.sociedad_id);
          return "<tr><td><b>" + enlaceFicha("ficha_obra", o.id, esc(o.titulo)) + "</b><div style='font-size:.8rem;color:var(--muted)'>" +
                 lugarObra(o) + "</div></td>" +
                 '<td><span class="tag">' + esc(o.estado) + "</span></td>" +
                 '<td class="num" style="color:' + (m2 >= 0 ? "var(--verde)" : "var(--rojo)") + '">' + eur(m2) + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="vacia">Sin obras todavía.</div>') + "</div>";

    if (puedeVer("solicitudes")) h += '<div class="tarjeta"><h3>Últimas solicitudes</h3>' + (d.solicitudes_recientes.length
      ? '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + d.solicitudes_recientes.map(function (s) {
          return "<tr><td><b>" + esc(s.nombre) + "</b><div style='font-size:.8rem;color:var(--muted)'>" +
                 esc(s.servicio || "") + "</div></td>" +
                 '<td><span class="tag ' + (s.estado === "pendiente" ? "tag--amber" : "") + '">' + esc(s.estado) + "</span></td>" +
                 '<td class="num" style="font-size:.82rem;color:var(--muted)">' + esc(fecha(s.creado)) + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="vacia">Ninguna todavía.</div>') + "</div>";
    h += "</div>";

    if (d.avisos_stock.length) {
      h += '<div class="tarjeta" style="margin-top:16px"><h3>Material bajo mínimo</h3>' +
        '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + d.avisos_stock.map(function (a) {
          return "<tr><td>" + esc(a.nombre) + '</td><td class="num"><span class="tag tag--rojo">' +
                 num(a.cantidad) + " " + esc(a.unidad || "") + '</span></td><td class="num" style="color:var(--muted);font-size:.83rem">mín. ' +
                 num(a.minimo) + "</td></tr>";
        }).join("") + "</tbody></table></div></div>";
    }

    $("#vista").innerHTML = h;
    activarEnlacesFicha($("#vista"));
    $$("[data-pendiente]").forEach(function (b) {
      b.addEventListener("click", function () { desglosePendiente(b.dataset.pendiente, d.pendientes); });
    });
    $("#pd-margen").addEventListener("click", function () { desgloseMargen(d.periodo, periodo, del); });
  }).catch(error);
}

// De dónde sale el margen del Panel: ingresos menos gastos del periodo y,
// si se aplica, el IRPF. Con un enlace a cada lista, filtrada igual.
function desgloseMargen(per, periodo, del) {
  var ingresos = per.ingresos || 0, gastos = per.gastos || 0;
  var bruto = ingresos - gastos, irpf = irpfDeVarias(per.por_sociedad);
  var fila = function (txt, importe, fuerte, clase) {
    return "<tr><td>" + (fuerte ? "<b>" + txt + "</b>" : txt) + '</td><td class="num' + (clase ? " " + clase : "") +
           '" style="white-space:nowrap">' + (fuerte ? "<b>" + eur(importe) + "</b>" : eur(importe)) + "</td></tr>";
  };
  var cuerpo = '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' +
    fila("Ingresos " + del, ingresos) +
    fila("− Gastos " + del, gastos, false, "fx-txt-rojo") +
    (hayIrpf()
      ? fila("Margen antes de IRPF", bruto, true) +
        fila("− IRPF (" + (txtIrpf() || "el de cada sociedad") + (irpf || bruto > 0 ? "" : ", no se aplica: no hay beneficio") + ")", irpf, false, irpf ? "fx-txt-rojo" : "") +
        fila("Margen tras IRPF", bruto - irpf, true, bruto - irpf < 0 ? "fx-txt-rojo" : "")
      : fila("Margen", bruto, true, bruto < 0 ? "fx-txt-rojo" : "")) +
    "</tbody></table></div>" +
    '<p style="color:var(--muted);font-size:.85rem;margin-top:12px">' + esc(nombrePeriodo(periodo)) + " · " +
    esc(etiquetaIva()) + ". Sale de los ingresos y los gastos apuntados con fecha de este periodo.</p>";
  modal(etiquetaMargen() + " " + del, cuerpo,
    (puedeVer("ingresos") ? '<a class="btn btn--fant" href="#ingresos?mes=' + periodo + '" data-cierra>Ver ingresos</a>' : "") +
    (puedeVer("costes") ? '<a class="btn btn--fant" href="#costes?mes=' + periodo + '" data-cierra>Ver gastos</a>' : "") +
    '<button class="btn btn--amber" id="pd-cerrar">Cerrar</button>');
  $("#pd-cerrar").addEventListener("click", cerrarModal);
  $$("#modal [data-cierra]").forEach(function (a) { a.addEventListener("click", cerrarModal); });
}

// Desglose de lo pendiente del panel general: qué hay por cobrar (facturas
// sin cobrar, ingresos a mano y obras terminadas sin facturar) o por pagar
// (gastos sin pagar), con IVA.
function desglosePendiente(cual, pend) {
  var cobro = cual === "cobro";
  var filas = (cobro ? pend.cobro_detalle : pend.pago_detalle) || [];
  var hoyIso = new Date().toISOString().slice(0, 10);
  var cuerpo = !filas.length
    ? '<div class="vacia">Nada pendiente.</div>'
    : '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + filas.map(function (x) {
        var sub = [];
        if (cobro && x.cliente) sub.push(esc(x.cliente));
        if (!cobro && x.a_quien) sub.push(esc(x.a_quien));
        if (!cobro && x.categoria) sub.push(esc(x.categoria));
        if (x.fecha) sub.push(fecha(x.fecha));
        if (x.vencimiento) sub.push(x.vencimiento < hoyIso
          ? "<b class='fx-txt-rojo'>vencida " + fecha(x.vencimiento) + "</b>"
          : "vence " + fecha(x.vencimiento));
        var obra = x.obra_id ? enlaceFicha("ficha_obra", x.obra_id, esc(x.obra || "Obra")) : "";
        return "<tr><td><b>" + esc(x.texto) + "</b>" + (obra ? " · " + obra : "") +
               "<div style='font-size:.8rem;color:var(--muted)'>" + sub.join(" · ") + "</div></td>" +
               '<td style="text-align:right;white-space:nowrap"><b>' + eur(x.importe) + "</b></td></tr>";
      }).join("") +
      '<tr><td><b>Total</b></td><td style="text-align:right;white-space:nowrap"><b>' +
      eur(cobro ? pend.cobro : pend.pago) + "</b></td></tr></tbody></table></div>";
  modal(cobro ? "Por cobrar a clientes · con IVA" : "Por pagar a proveedores · con IVA", cuerpo,
        (!cobro ? '<a class="btn btn--fant" href="#costes?pagado=0" id="pd-gastos">Ver en Gastos</a>' : "") +
        '<button class="btn btn--amber" id="pd-cerrar">Cerrar</button>', true);
  $("#pd-cerrar").addEventListener("click", cerrarModal);
  if ($("#pd-gastos")) $("#pd-gastos").addEventListener("click", cerrarModal);
  activarEnlacesFicha($("#modal"));
  $$("#modal [data-ficha]").forEach(function (a) { a.addEventListener("click", cerrarModal); });
}

// El panel de un miembro del equipo: sus obras activas, lo que ha ganado en
// el periodo (la mano de obra a su nombre de profesional) y lo que la empresa
// le debe. Ni márgenes ni facturación de clientes. Lo ganado lleva a Gastos
// con la mano de obra del periodo; lo pendiente, a todo lo que no está pagado.
function panelMiembro(d, periodo) {
  var esAnio = periodo.length === 4, del = esAnio ? "del año" : "del mes";
  var h = "";
  if (!d.profesional) {
    h += '<div class="aviso aviso--aviso">Tu usuario no está vinculado a una ficha de profesional, así que no ' +
         "hay horas ni importes a tu nombre. Pídeselo al administrador (Equipo → tu usuario → Profesional).</div>";
  }
  h += '<div class="metricas">' +
    metrica(d.obras_activas.length, "Obras activas en las que trabajas", "") +
    metrica(duracion(d.periodo.segundos), "Horas " + del, "metrica--azul") +
    metricaEnlace(eur(d.periodo.ganado), "Ganado " + del + " · " + etiquetaIva(), "metrica--verde",
                  puedeVer("costes") && "#costes?mano=1&mes=" + periodo) +
    metricaEnlace(eur(d.pendiente_empresa), "Pendiente de cobrar de la empresa · con IVA", "",
                  puedeVer("costes") && "#costes?pagado=0") +
    "</div>";

  h += '<div class="paneles">';
  var ev = d.evolucion || [];
  var tope = Math.max.apply(null, ev.map(function (m) { return m.ganado || 0; }).concat([1]));
  h += '<div class="tarjeta"><h3>Lo que has ganado <span>' +
       (esAnio ? esc(periodo) : "6 meses hasta " + esc(nombrePeriodo(periodo).toLowerCase())) +
       " · " + etiquetaIva() + "</span></h3><div class=\"grafico\">" +
       ev.map(function (m) {
         return '<div class="barra-col"><div class="barra-par">' +
           '<div class="barra barra--in" style="height:' + (m.ganado ? Math.max(3, m.ganado / tope * 100) : 0) +
           '%" title="' + esc(eur(m.ganado)) + '"></div></div><small' + (m.mes === periodo ? ' class="is-on"' : "") + ">" +
           esc(String(m.mes).slice(5) + "/" + String(m.mes).slice(2, 4)) + "</small></div>";
       }).join("") + "</div></div>";

  h += '<div class="tarjeta"><h3>Tus obras activas <span>horas que les has echado</span></h3>' +
    (d.obras_activas.length
      ? '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + d.obras_activas.map(function (o) {
          return "<tr><td><b>" + esc(o.titulo) + "</b><div style='font-size:.8rem;color:var(--muted)'>" +
                 lugarObra(o) + "</div></td>" +
                 '<td><span class="tag tag--verde">' + esc(o.estado) + "</span></td>" +
                 '<td class="num">' + esc(duracion(o.segundos)) + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="vacia">No tienes obras activas asignadas.</div>') + "</div>";
  h += "</div>";

  var term = d.obras_terminadas || [];
  if (term.length) {
    h += '<div class="tarjeta" style="margin-top:16px"><h3>Tus obras terminadas <span>horas, lo ganado (' +
         etiquetaIva() + ") y lo cobrado (con IVA)</span></h3>" +
      '<div class="tabla-scroll"><table class="tabla-corta"><thead><tr><th>Obra</th><th class="num">Horas</th>' +
      '<th class="num">Ganado</th><th class="num">Cobrado</th><th class="num">Pendiente</th></tr></thead><tbody>' +
      term.map(function (o) {
        return "<tr><td><b>" + esc(o.titulo) + "</b><div style='font-size:.8rem;color:var(--muted)'>" +
               lugarObra(o) +
               (o.fecha_fin_real ? " · terminada el " + esc(fechaYHora(o.fecha_fin_real)) : "") + "</div></td>" +
               '<td class="num">' + esc(duracion(o.segundos)) + "</td>" +
               '<td class="num"><b>' + esc(eur(o.ganado)) + "</b></td>" +
               '<td class="num">' + esc(eur(o.cobrado)) + "</td>" +
               '<td class="num">' + (o.pendiente > 0 ? '<span class="tag tag--amber">' + esc(eur(o.pendiente)) + "</span>" : "—") +
               "</td></tr>";
      }).join("") + "</tbody></table></div></div>";
  }

  if (puedeVer("solicitudes") && d.solicitudes_recientes.length) {
    h += '<div class="tarjeta" style="margin-top:16px"><h3>Tus últimas solicitudes</h3>' +
      '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + d.solicitudes_recientes.map(function (s) {
        return "<tr><td><b>" + esc(s.nombre) + "</b><div style='font-size:.8rem;color:var(--muted)'>" +
               esc(s.servicio || "") + "</div></td>" +
               '<td><span class="tag ' + (s.estado === "pendiente" ? "tag--amber" : "") + '">' + esc(s.estado) + "</span></td>" +
               '<td class="num" style="font-size:.82rem;color:var(--muted)">' + esc(fecha(s.creado)) + "</td></tr>";
      }).join("") + "</tbody></table></div></div>";
  }
  $("#vista").innerHTML = h;
}

// Un rato de trabajo, como lo diría una persona: «3 h 05 min», «45 min».
function duracion(seg) {
  seg = Math.max(0, Math.round(Number(seg) || 0));
  var h = Math.floor(seg / 3600), m = Math.round((seg % 3600) / 60);
  if (m === 60) { h++; m = 0; }
  if (h) return h + " h " + ("0" + m).slice(-2) + " min";
  // Un rato que no llega al minuto no es «0 min»: es que acaba de empezar.
  return m ? m + " min" : (seg ? "menos de 1 min" : "0 min");
}

function metrica(valor, etiqueta, clase) {
  return '<div class="metrica ' + (clase || "") + '"><b>' + esc(valor) + "</b><span>" + esc(etiqueta) + "</span></div>";
}
// La misma métrica, pero se pulsa y lleva a la lista que la explica.
function metricaEnlace(valor, etiqueta, clase, href) {
  if (!href) return metrica(valor, etiqueta, clase);
  return '<a class="metrica metrica--enlace ' + (clase || "") + '" href="' + esc(href) + '"><b>' + esc(valor) +
         "</b><span>" + esc(etiqueta) + " →</span></a>";
}

// Una métrica que se pulsa y abre algo en la misma pantalla (no navega).
function metricaBoton(valor, etiqueta, clase, id) {
  return '<button type="button" class="metrica metrica--enlace ' + (clase || "") + '" id="' + id + '"><b>' +
         esc(valor) + "</b><span>" + esc(etiqueta) + " →</span></button>";
}

// De dónde sale la cifra de «Gastos» de una obra: cada apunte que suma.
function desgloseGastos(o, din, filas) {
  var conIva = operaIva(o.sociedad_id);
  var cuerpo = filas.length
    ? '<p style="margin:0 0 12px;color:var(--muted);font-size:.9rem">Es la suma de estos ' +
        plural(filas.length, "gasto", "gastos") + " apuntados a la obra" +
        (conIva ? ", sin IVA (el IVA de los tiques se recupera)." : ", con IVA.") +
        " Los de <b>mano de obra</b> salen solos de los partes de horas.</p>" +
      '<div class="tabla-caja"><table class="tabla"><thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th>' +
        '<th>De quién</th><th class="num">Importe</th>' + (conIva ? '<th class="num">Con IVA</th>' : "") +
        "<th>Pagado</th></tr></thead><tbody>" +
      filas.map(function (g) {
        var cat = String(g.categoria || "");
        return "<tr><td>" + esc(fecha(g.fecha)) + "</td><td>" + esc(g.concepto) +
          (g.tiempo_id ? ' <span class="tag tag--azul">parte de horas</span>' : "") +
          (g.factura_ref ? "<br><small>" + esc(g.factura_ref) + "</small>" : "") + "</td><td>" +
          esc(cat.charAt(0).toUpperCase() + cat.slice(1)) + "</td><td>" + esc(g.quien || "—") +
          '</td><td class="num">' + eur(g.importe) + "</td>" +
          (conIva ? '<td class="num">' + eur(g.con_iva) + "</td>" : "") +
          "<td>" + (g.pagado ? '<span class="tag tag--verde">Sí</span>' : '<span class="tag tag--amber">No</span>') +
          "</td></tr>";
      }).join("") +
      '</tbody><tfoot><tr><th colspan="4" style="text-align:left">Total</th><th class="num">' + eur(din.gastos) + "</th>" +
        (conIva ? '<th class="num">' + eur(din.gastos_con_iva) + "</th>" : "") + "<th></th></tr></tfoot></table></div>"
    : '<div class="vacia">Esta obra todavía no tiene gastos apuntados.</div>';
  modal("Gastos de " + o.titulo, cuerpo,
    (puedeVer("costes") ? '<a class="btn btn--fant" href="#costes?obra=' + o.id + '" id="gd-lista">Abrir en Gastos para editarlos</a>' : "") +
    '<button class="btn btn--amber" id="gd-ok">Cerrar</button>', true);
  $("#gd-ok").addEventListener("click", cerrarModal);
  if ($("#gd-lista")) $("#gd-lista").addEventListener("click", cerrarModal);
}

/* ── Obras: tabla con rentabilidad y asignación ───────────────────────── */
// Verde si el estado cuenta como obra activa; rojo si es una cancelada.
function claseEstadoObra(nombre, estados) {
  var e = (estados || []).filter(function (x) { return x.nombre === nombre; })[0];
  if (e && e.activa) return "tag--verde";
  return /cancel/i.test(nombre || "") ? "tag--rojo" : "tag--amber";
}

// Un importe de la tabla de Obras que lleva a esa vista filtrada por la obra
// (presupuestos, facturas). Para quien no ve esa vista, solo el importe.
function enlaceObra(vista, obraId, texto, titulo) {
  return puedeVer(vista)
    ? '<a class="enlace-num" href="#' + vista + "?obra=" + obraId + '" title="' + esc(titulo) + '">' + texto + "</a>"
    : texto;
}

// Valor del filtro de estado de Obras que junta todos los estados marcados como
// activos (los que cuenta «Obras activas» del Panel). Con guion bajo delante
// para no chocar con el nombre de un estado.
var ESTADO_ACTIVAS = "_activas";

function verObras() {
  // Filtro por cliente (se escribe), por estado y por periodo. Se conserva al
  // volver de guardar una obra, como el de Gastos, y va en la URL.
  var est = FILTRO.obras = FILTRO.obras || { cliente: "", estado: "" };
  var repintarObras = function () {};

  // Periodo, como el del Panel: el año o el mes en que empezó la obra (su
  // fecha de inicio, o la de alta si no la tiene). «Todas», sin periodo.
  function pintarPeriodoObras() {
    var hoy = new Date(), p = est.periodo || "";
    var actual = p ? periodoDe(hoy, p.length === 4 ? "anio" : "mes") : "";
    function boton(v, txt) {
      return '<button type="button" data-periodo="' + v + '"' + (v === p ? ' class="is-on"' : "") + ">" + txt + "</button>";
    }
    $("#vista-acciones").innerHTML =
      '<div class="periodo"><div class="periodo__rapidos">' +
        boton("", "Todas") + boton(periodoDe(hoy, "anio"), "Este año") + boton(periodoDe(hoy, "mes"), "Este mes") +
        boton(periodoVecino(periodoDe(hoy, "mes"), -1), "Mes anterior") + "</div>" +
      (p ? '<div class="periodo__nav">' +
             '<button type="button" data-periodo="' + periodoVecino(p, -1) + '" aria-label="Anterior">‹</button>' +
             "<b>" + esc(nombrePeriodo(p)) + "</b>" +
             '<button type="button" data-periodo="' + periodoVecino(p, 1) + '" aria-label="Siguiente"' +
               (p >= actual ? " disabled" : "") + ">›</button></div>" : "") +
      "</div>" +
      '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nueva obra</button>";
    $("#btn-nuevo").addEventListener("click", nuevaObra);
    $$("#vista-acciones [data-periodo]").forEach(function (b) {
      b.addEventListener("click", function () {
        est.periodo = b.dataset.periodo;
        pintarPeriodoObras();
        repintarObras();
      });
    });
  }
  pintarPeriodoObras();

  var conNotas = puedeVer("notas");
  var conHoras = puedeVer("tiempos");
  Promise.all([api("/api/admin/informes/obras"), cargarRef("clientes"), cargarRef("obras")]
              .concat([esAdmin() ? cargarRef("equipo") : null, conNotas ? api("/api/admin/notas") : [],
                       cargarRef("listas/obra-estados")]))
    .then(function (res) {
      var obras = res[0].filter(deSociedad);
      var nNotas = {};
      res[4].forEach(function (n) { if (n.obra_id) nNotas[n.obra_id] = (nNotas[n.obra_id] || 0) + 1; });
      if (!obras.length) {
        $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">Todavía no hay obras. Pulsa «Nueva obra».</div></div>';
        return;
      }
      $("#vista").innerHTML =
        '<div class="herr">' +
          (veClientes()
            ? '<input id="filtro-cliente" list="lista-filtro-cliente" autocomplete="off" class="herr__cliente"' +
              ' placeholder="Cliente: escribe para filtrar…" value="' + esc(est.cliente) + '">' +
              '<datalist id="lista-filtro-cliente">' + (cache.clientes || []).map(function (c) {
                return '<option value="' + esc(nombreCliente(c)) + '"></option>';
              }).join("") + "</datalist>"
            : "") +
          '<select id="filtro-estado" aria-label="Estado"><option value="">Todos los estados</option>' +
          '<option value="' + ESTADO_ACTIVAS + '"' + (est.estado === ESTADO_ACTIVAS ? " selected" : "") +
            ">Obras activas</option>" +
          res[5].map(function (e) {
            return '<option value="' + esc(e.nombre) + '"' + (e.nombre === est.estado ? " selected" : "") + ">" +
                   esc(e.nombre) + "</option>";
          }).join("") + "</select>" +
          '<input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar obra…">' +
        "</div>" +
        '<div id="obras-resumen"></div>' +
        '<div class="tabla-caja"><div class="tabla-scroll" id="obras-tabla"></div></div>';

      function fila(o) {
        var bruto = (o.importe_venta || 0) - (o.costes || 0), margen = margenNeto(bruto, o.sociedad_id);
        return "<tr><td><b>" + enlaceFicha("ficha_obra", o.id, esc(o.titulo)) + "</b>" + tagSociedad(o.sociedad_id) +
             "</td>" + (veClientes() ? "<td>" + (o.cliente && o.cliente_id && puedeVer("clientes")
               ? enlaceFicha("ficha_cliente", o.cliente_id, esc(o.cliente)) : esc(o.cliente) || "—") +
               (o.cliente_final ? '<div class="fc-sub">para ' + esc(o.cliente_final) + "</div>" : "") + "</td>" : "") +
             '<td><span class="tag ' + claseEstadoObra(o.estado, res[5]) + '">' + esc(o.estado) + "</span></td>" +
             '<td><button class="btn btn--sm ' + (o.n_profesionales ? "btn--fant" : "btn--amber") +
             '" data-equipo="' + o.id + '" title="Asignar profesionales a esta obra">' +
             svg(ico.equipo) + (o.n_profesionales ? o.n_profesionales + " asignados" : "Asignar") + "</button></td>" +
             (conNotas
               ? '<td><button class="btn btn--sm btn--fant" data-notas="' + o.id + '" title="Ver las notas de esta obra">' +
                 svg(ico.nota) + (nNotas[o.id] ? nNotas[o.id] + " nota" + (nNotas[o.id] === 1 ? "" : "s") : "Notas") +
                 "</button></td>"
               : "") +
             // Las horas llevan a los partes de esta obra, como los gastos a los suyos.
             (conHoras ? '<td class="num"><a class="enlace-num" href="#tiempos?obra=' + o.id +
                         '" title="Ver los partes de esta obra">' + esc(duracion(o.segundos)) + "</a></td>" : "") +
             (veImporteObra() ? '<td class="num">' + enlaceObra("presupuestos", o.id, eur(o.importe_venta), "Ver los presupuestos de esta obra") +
             "</td>" : "") + '<td class="num">' +
             // Los gastos llevan a la lista de Gastos con esta obra filtrada.
             // Es un enlace: Ctrl+clic la abre en otra pestaña.
             (puedeVer("costes")
               ? '<a class="enlace-num" href="#costes?obra=' + o.id + '" title="' + (operaIva(o.sociedad_id)
                 ? "Sin IVA. En la lista de Gastos salen con IVA; abajo verás la base, que es esta cifra"
                 : "Con IVA, como en la lista de Gastos") + '">' + eur(o.costes) + "</a>"
               : eur(o.costes)) +
             "</td>" + (puedeVer("facturas")
               ? '<td class="num">' + enlaceObra("facturas", o.id, eur(o.facturado), "Ver las facturas de esta obra") + "</td>" : "") +
             (veImporteObra() ? '<td class="num" style="color:' + (margen >= 0 ? "var(--verde)" : "var(--rojo)") + '"' +
               (irpfDe(bruto, o.sociedad_id) ? ' title="Antes de IRPF: ' + eur(bruto) + '"' : "") + "><b>" + eur(margen) + "</b>" +
             notaMargen(bruto, o.importe_venta, o.sociedad_id) + "</td>" : "") +
             '<td class="acciones"><button data-ver="' + o.id + '" title="Resumen de la obra">' + svg(ico.ojo) + "</button>" +
             '<button data-editar="' + o.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
             '<button class="borrar" data-borrar="' + o.id + '" title="Borrar">' + svg(ico.papelera) + "</button></td></tr>";
      }

      function repintar() {
        actualizarUrl({ cliente: est.cliente, estado: est.estado, periodo: est.periodo });
        var clis = clientesQueEncajan("clientes", est.cliente), q = llano($("#buscar").value);
        var activos = res[5].filter(function (e) { return e.activa; }).map(function (e) { return e.nombre; });
        var vistas = obras.filter(function (o) {
          if (est.estado === ESTADO_ACTIVAS) { if (activos.indexOf(o.estado) < 0) return false; }
          else if (est.estado && o.estado !== est.estado) return false;
          if (est.periodo && String(o.fecha_inicio || o.creado || "").slice(0, est.periodo.length) !== est.periodo) return false;
          if (clis && clis.indexOf(String(o.cliente_id)) < 0) return false;
          return !q || llano([o.titulo, o.cliente, o.ciudad, o.estado].join(" ")).indexOf(q) >= 0;
        });

        // Resumen de lo que se ve: presupuestado, gastos y margen.
        var sum = function (c) { return vistas.reduce(function (a, o) { return a + (Number(o[c]) || 0); }, 0); };
        var venta = sum("importe_venta"), gastos = sum("costes"), bruto = venta - gastos;
        // El IRPF va sobre el beneficio de todas juntas: lo que pierde una
        // obra resta de lo que ganan las demás de su sociedad, como en la declaración.
        var irpf = irpfDeVarias(CONFIG.sociedades.map(function (s) {
          var suyas = vistas.filter(function (o) { return Number(o.sociedad_id) === s.id; });
          return { sociedad_id: s.id,
                   ingresos: suyas.reduce(function (a, o) { return a + (Number(o.importe_venta) || 0); }, 0),
                   gastos: suyas.reduce(function (a, o) { return a + (Number(o.costes) || 0); }, 0) };
        })), margen = bruto - irpf;
        $("#obras-resumen").innerHTML = '<div class="metricas">' +
          (veImporteObra()
            ? metrica(eur(venta), "Presupuestado " + etiquetaIva() + " · " + vistas.length + " obra" + (vistas.length === 1 ? "" : "s"), "metrica--azul")
            : metrica(vistas.length, "Obra" + (vistas.length === 1 ? "" : "s"), "metrica--azul")) +
          (conHoras ? metrica(duracion(sum("segundos")), "Horas imputadas", "") : "") +
          metrica(eur(gastos), "Gastos " + etiquetaIva(), "metrica--rojo") +
          (!veImporteObra() ? "" :
          (hayIrpf() ? metrica(eur(irpf), "IRPF " + txtIrpf() + (txtIrpf() ? " del" : "sobre el") + " margen de " + eur(bruto), "") : "") +
          metrica(eur(margen), etiquetaMargen() + (venta ? " · " + Math.round(margen / venta * 100) + " %" : ""),
                  margen >= 0 ? "metrica--verde" : "metrica--rojo")) +
          "</div>";

        var caja = $("#obras-tabla");
        if (!vistas.length) {
          caja.innerHTML = '<div class="vacia">Ninguna obra con estos filtros.</div>';
          return;
        }
        caja.innerHTML = "<table><thead><tr>" +
          "<th>Obra</th>" + (veClientes() ? "<th>Cliente</th>" : "") +
          "<th>Estado</th><th>Profesionales</th>" + (conNotas ? "<th>Notas</th>" : "") +
          (conHoras ? '<th class="num">Horas</th>' : "") +
          (veImporteObra() ? '<th class="num">Presupuestado</th>' : "") + '<th class="num">Gastos ' + etiquetaIva() + "</th>" +
          (puedeVer("facturas") ? '<th class="num">Facturado</th>' : "") +
          (veImporteObra() ? '<th class="num">' + etiquetaMargen() + "</th>" : "") + '<th class="num">Acciones</th></tr></thead><tbody>' +
          vistas.map(fila).join("") + "</tbody></table>";

        $$("[data-editar]", caja).forEach(function (b) {
          b.addEventListener("click", function () {
            api("/api/admin/obras").then(function (todas) {
              abrirFormulario("obras", todas.filter(function (x) { return x.id == b.dataset.editar; })[0]);
            });
          });
        });
        $$("[data-borrar]", caja).forEach(function (b) {
          b.addEventListener("click", function () { confirmarBorrado("obras", b.dataset.borrar); });
        });
        $$("[data-equipo]", caja).forEach(function (b) {
          b.addEventListener("click", function () { verEquipo(b.dataset.equipo); });
        });
        $$("[data-ver]", caja).forEach(function (b) {
          b.addEventListener("click", function () { abrirFichaObra(b.dataset.ver); });
        });
        activarEnlacesFicha(caja);
        $$("[data-notas]", caja).forEach(function (b) {
          b.addEventListener("click", function () { notasDeObra(b.dataset.notas); });
        });
      }
      repintarObras = repintar;
      repintar();
      if ($("#filtro-cliente")) $("#filtro-cliente").addEventListener("input", function () { est.cliente = this.value; repintar(); });
      $("#filtro-estado").addEventListener("change", function () { est.estado = this.value; repintar(); });
      $("#buscar").addEventListener("input", repintar);
    }).catch(error);
}

function verEquipo(obraId, volver) {
  // La vista de detrás (la lista de obras o la ficha de la obra). Se repinta
  // en cuanto se asigna o se quita a alguien, y no solo con «Cerrar»: si el
  // modal se cerraba con el aspa o con Escape, la fila seguía con el número
  // de antes.
  volver = volver || VOLVER || vistaActual;
  var cambiado = function () {
    verEquipo(obraId, volver);
    ir(volver);
    VOLVER = volver;   // ir() lo borra; el modal sigue abierto y es de esa vista
  };
  Promise.all([api("/api/admin/obras/" + obraId + "/profesionales"), cargarRef("profesionales")])
    .then(function (res) {
      var asignados = res[0], todos = res[1];
      var ids = asignados.map(function (a) { return a.profesional_id; });
      var libres = todos.filter(function (p) { return ids.indexOf(p.id) < 0 && p.activo; });

      var cuerpo = '<div class="aviso aviso--err" id="eq-err" hidden></div>';
      cuerpo += asignados.length
        ? '<div class="tabla-caja" style="margin-bottom:18px"><table><tbody>' + asignados.map(function (a) {
            return "<tr><td><b>" + esc(a.nombre) + '</b><div style="font-size:.8rem;color:var(--muted)">' +
                   esc(a.categoria) + (a.rol ? " · " + esc(a.rol) : "") + "</div></td>" +
                   '<td class="num" style="color:var(--muted);font-size:.85rem">' +
                   (a.tarifa_hora ? eur(a.tarifa_hora) + "/h" : "") + "</td>" +
                   '<td class="acciones"><button class="borrar" data-quitar="' + a.profesional_id + '">' + svg(ico.papelera) + "</button></td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p style="color:var(--muted);margin-bottom:18px">Todavía no hay nadie asignado a esta obra.</p>';

      if (libres.length) {
        cuerpo += '<div class="rejilla-2"><div class="campo"><label for="eq-pro">Añadir profesional</label>' +
          '<select id="eq-pro">' + libres.map(function (p) {
            return '<option value="' + p.id + '"' + (YO && p.id === YO.profesional_id ? " selected" : "") + ">" +
                   esc(p.nombre) + " — " + esc(p.categoria) + "</option>";
          }).join("") + "</select></div>" +
          '<div class="campo"><label for="eq-rol">Rol en la obra</label><input id="eq-rol" placeholder="Opcional"></div></div>';
      } else {
        cuerpo += '<p style="color:var(--muted-2);font-size:.88rem">No quedan profesionales activos por asignar.</p>';
      }

      modal("Profesionales de la obra", cuerpo,
        '<button class="btn btn--fant" id="eq-cerrar">Cerrar</button>' +
        (libres.length ? '<button class="btn btn--amber" id="eq-add">Asignar</button>' : ""));

      $("#eq-cerrar").addEventListener("click", cerrarModal);
      $$("[data-quitar]").forEach(function (b) {
        b.addEventListener("click", function () {
          api("/api/admin/obras/" + obraId + "/profesionales/" + b.dataset.quitar, { metodo: "DELETE" })
            .then(cambiado).catch(function (e) {
              var el = $("#eq-err"); el.textContent = e.message; el.hidden = false;
            });
        });
      });
      if (libres.length) {
        $("#eq-add").addEventListener("click", function () {
          api("/api/admin/obras/" + obraId + "/profesionales", {
            metodo: "POST",
            datos: { profesional_id: Number($("#eq-pro").value), rol: $("#eq-rol").value.trim() || null }
          }).then(cambiado).catch(function (e) {
            var el = $("#eq-err"); el.textContent = e.message; el.hidden = false;
          });
        });
      }
    }).catch(error);
}

/* ── Almacén: tabla con entradas y salidas ───────────────────────────── */
function verStock() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nuevo artículo</button>";
  $("#btn-nuevo").addEventListener("click", function () { abrirFormulario("stock", null); });

  Promise.all([api("/api/admin/stock"), cargarRef("proveedores"), cargarRef("obras")])
    .then(function (res) {
      var arts = res[0];
      if (!arts.length) {
        $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">El almacén está vacío. Pulsa «Nuevo artículo».</div></div>';
        return;
      }
      var h = '<div class="tabla-caja"><div class="tabla-scroll"><table><thead><tr>' +
        '<th>Artículo</th><th>Ref.</th><th>Categoría</th><th class="num">Existencias</th>' +
        '<th class="num">Mínimo</th><th class="num">Precio ud.</th><th class="num">Valor</th>' +
        '<th class="num">Acciones</th></tr></thead><tbody>';
      arts.forEach(function (a) {
        var bajo = a.minimo > 0 && a.cantidad <= a.minimo;
        h += "<tr><td><b>" + esc(a.nombre) + "</b>" +
             (a.ubicacion ? '<div style="font-size:.78rem;color:var(--muted-2)">' + esc(a.ubicacion) + "</div>" : "") +
             "</td><td>" + (esc(a.referencia) || "—") + "</td><td>" + (esc(a.categoria) || "—") + "</td>" +
             '<td class="num"><span class="tag ' + (bajo ? "tag--rojo" : "tag--verde") + '">' +
             num(a.cantidad) + " " + esc(a.unidad || "") + "</span></td>" +
             '<td class="num" style="color:var(--muted)">' + num(a.minimo) + "</td>" +
             '<td class="num">' + eur(a.precio_unitario) + '</td>' +
             '<td class="num">' + eur((a.cantidad || 0) * (a.precio_unitario || 0)) + "</td>" +
             '<td class="acciones">' +
             '<button data-mover="' + a.id + '" title="Entrada / salida">' + svg(ico.flechas) + "</button>" +
             '<button data-editar="' + a.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
             '<button class="borrar" data-borrar="' + a.id + '" title="Borrar">' + svg(ico.papelera) + "</button></td></tr>";
      });
      var total = arts.reduce(function (s, a) { return s + (a.cantidad || 0) * (a.precio_unitario || 0); }, 0);
      $("#vista").innerHTML = h + "</tbody></table></div>" +
        '<div style="padding:14px 16px;border-top:1px solid var(--line);text-align:right;font-size:.9rem">' +
        'Valor total del almacén: <b>' + eur(total) + "</b></div></div>";

      $$("[data-editar]").forEach(function (b) {
        b.addEventListener("click", function () {
          abrirFormulario("stock", arts.filter(function (x) { return x.id == b.dataset.editar; })[0]);
        });
      });
      $$("[data-borrar]").forEach(function (b) {
        b.addEventListener("click", function () { confirmarBorrado("stock", b.dataset.borrar); });
      });
      $$("[data-mover]").forEach(function (b) {
        b.addEventListener("click", function () {
          moverStock(arts.filter(function (x) { return x.id == b.dataset.mover; })[0]);
        });
      });
    }).catch(error);
}

function moverStock(art) {
  var obras = cache.obras || [];
  modal("Movimiento de almacén: " + art.nombre,
    '<div class="aviso aviso--err" id="mv-err" hidden></div>' +
    '<p style="color:var(--muted);margin-bottom:16px">Existencias actuales: <b>' +
      num(art.cantidad) + " " + esc(art.unidad || "") + "</b></p>" +
    '<div class="rejilla-2">' +
      '<div class="campo"><label for="mv-tipo">Tipo</label><select id="mv-tipo">' +
        '<option value="entrada">Entrada</option><option value="salida">Salida</option></select></div>' +
      '<div class="campo"><label for="mv-cant">Cantidad</label><input id="mv-cant" type="number" step="any" min="0"></div>' +
    "</div>" +
    '<div class="campo"><label for="mv-obra">Obra (si es salida a obra)</label><select id="mv-obra">' +
      '<option value="">— sin obra —</option>' +
      obras.map(function (o) { return '<option value="' + o.id + '">' + esc(o.titulo) + "</option>"; }).join("") +
    "</select><small style='color:var(--muted-2);font-size:.79rem'>Una salida a obra genera automáticamente su gasto de material.</small></div>" +
    '<div class="campo"><label for="mv-nota">Nota</label><input id="mv-nota" placeholder="Opcional"></div>',
    '<button class="btn btn--fant" id="mv-cancelar">Cancelar</button>' +
    '<button class="btn btn--amber" id="mv-ok">Registrar</button>');

  $("#mv-cancelar").addEventListener("click", cerrarModal);
  $("#mv-ok").addEventListener("click", function () {
    var cant = Number($("#mv-cant").value);
    if (!cant || cant <= 0) {
      var e = $("#mv-err"); e.textContent = "Indica una cantidad mayor que cero."; e.hidden = false; return;
    }
    api("/api/admin/stock/" + art.id + "/movimientos", {
      metodo: "POST",
      datos: {
        tipo: $("#mv-tipo").value, cantidad: cant,
        obra_id: $("#mv-obra").value ? Number($("#mv-obra").value) : null,
        nota: $("#mv-nota").value.trim() || null
      }
    }).then(function () { invalidar(); cerrarModal(); ir("stock"); })
      .catch(function (err) { var e = $("#mv-err"); e.textContent = err.message; e.hidden = false; });
  });
}

/* ── Listas editables: Gastos > Categorías / Estados, Obras > Estados ──── */
// Todas se gestionan igual: nombre, cuántos registros la usan, editar y
// borrar. Algunas llevan además una marca por elemento: si el gasto cuenta
// como pagado (lo que suma contabilidad en lo pendiente) o si la obra cuenta
// como activa (el contador del panel).
var LISTAS_EDIT = {
  "gasto-categorias": { una: "categoría", nueva: "Nueva categoría", ruta: "listas/gasto-categorias",
    ver: { vista: "costes", param: "categoria", titulo: "Ver los gastos de esta categoría" },
    cosas: "gastos", ayuda: "Si cambias el nombre de una categoría, cambia también en todos los gastos que la llevan." },
  "gasto-estados": { una: "estado", nueva: "Nuevo estado", ruta: "listas/gasto-estados", cosas: "gastos",
    ver: { vista: "costes", param: "estado", titulo: "Ver los gastos en este estado" },
    marca: { c: "pagado", si: "Pagado", no: "Pendiente de pago", pregunta: "Un gasto en este estado cuenta como" },
    ayuda: "El estado marcado como «Pagado» cuenta como pagado en contabilidad; el resto, como pendiente de pago. " +
           "Los gastos nuevos empiezan en el primer estado pendiente de la lista." },
  "cliente-origenes": { una: "origen", nueva: "Nuevo origen", ruta: "listas/cliente-origenes",
    cosas: "usos",
    ayuda: "Son las opciones del desplegable «¿Cómo nos conociste?» de la web y de la ficha del cliente. " +
           "Si cambias un nombre, cambia en los clientes y solicitudes que lo llevan." },
  "solicitud-procedencias": { una: "procedencia", nueva: "Nueva procedencia", ruta: "listas/solicitud-procedencias",
    cosas: "solicitudes",
    ayuda: "Por dónde llega una solicitud: web, teléfono, WhatsApp… Lo que llega por el formulario se marca solo como «Web». " +
           "Si cambias un nombre, cambia también en las solicitudes que lo llevan." },
  "cita-estados": { una: "estado", nueva: "Nuevo estado", ruta: "listas/cita-estados", cosas: "citas",
    ver: { vista: "agenda", param: "estado", titulo: "Ver las citas en este estado" },
    ayuda: "Si cambias el nombre de un estado, cambia también en todas las citas que lo llevan. " +
           "Pendiente, hecha y cancelada se pueden renombrar pero no borrar: con ellos la agenda sabe " +
           "qué citas tachar, cuáles marcar con ✓ y cuáles no mandar a Google Calendar. " +
           "Las citas nuevas empiezan en el de pendiente." },
  "obra-estados": { una: "estado", nueva: "Nuevo estado", ruta: "listas/obra-estados", cosas: "obras",
    ver: { vista: "obras", param: "estado", titulo: "Ver las obras en este estado" },
    marca: { c: "activa", si: "Obra activa", no: "No activa", pregunta: "Una obra en este estado cuenta como" },
    ayuda: "Las obras en un estado marcado como activo cuentan en «Obras activas» del panel. " +
           "Las obras nuevas empiezan en el primer estado de la lista." }
};

function verListaEditable(clave) {
  var L = LISTAS_EDIT[MODULOS[clave].lista];
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + esc(L.nueva) + "</button>";
  $("#btn-nuevo").addEventListener("click", function () { formListaEditable(clave, null); });

  api("/api/admin/" + L.ruta).then(function (filas) {
    cache[L.ruta] = filas;
    var h = '<div class="tabla-caja"><div class="tabla-scroll"><table><thead><tr><th>Nombre</th>' +
      (L.marca ? "<th>Cuenta como</th>" : "") +
      '<th class="num">' + esc(L.cosas.charAt(0).toUpperCase() + L.cosas.slice(1)) + '</th><th class="num">Acciones</th></tr></thead><tbody>';
    filas.forEach(function (f) {
      var si = L.marca && f[L.marca.c];
      // Pinchar el nombre lleva a la lista filtrada por él.
      var enlace = L.ver
        ? '<a class="enlace-num" href="#' + L.ver.vista + "?" + L.ver.param + "=" + encodeURIComponent(f.nombre) +
          '" title="' + esc(L.ver.titulo) + '"><b>' + esc(f.nombre) + "</b></a>"
        : "<b>" + esc(f.nombre) + "</b>";
      h += "<tr><td>" + enlace + "</td>" +
        (L.marca ? '<td><span class="tag ' + (si ? "tag--verde" : "tag--amber") + '">' +
                   esc(si ? L.marca.si : L.marca.no) + "</span></td>" : "") +
        '<td class="num">' + (L.ver && f.n
          ? '<a class="enlace-num" href="#' + L.ver.vista + "?" + L.ver.param + "=" + encodeURIComponent(f.nombre) +
            '" title="' + esc(L.ver.titulo) + '">' + f.n + "</a>"
          : f.n) + "</td>" +
        '<td class="acciones"><button data-editar="' + f.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
        '<button class="borrar" data-borrar="' + f.id + '" title="Borrar">' + svg(ico.papelera) + "</button></td></tr>";
    });
    $("#vista").innerHTML = h + "</tbody></table></div></div>" +
      '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55;margin-top:14px">' + esc(L.ayuda) + "</p>";
    function fila(id) { return filas.filter(function (x) { return String(x.id) === String(id); })[0]; }
    $$("[data-editar]").forEach(function (b) {
      b.addEventListener("click", function () { formListaEditable(clave, fila(b.dataset.editar)); });
    });
    $$("[data-borrar]").forEach(function (b) {
      b.addEventListener("click", function () { borrarDeLista(clave, fila(b.dataset.borrar), filas); });
    });
  }).catch(error);
}

function formListaEditable(clave, f) {
  var L = LISTAS_EDIT[MODULOS[clave].lista];
  var si = f && L.marca && f[L.marca.c];
  modal(f ? "Editar " + L.una : L.nueva,
    '<div class="aviso aviso--err" id="lg-err" hidden></div>' +
    '<div class="campo"><label for="lg-nombre">Nombre *</label><input id="lg-nombre" maxlength="60" value="' +
      esc(f ? f.nombre : "") + '"></div>' +
    (L.marca
      ? '<div class="campo"><label for="lg-marca">' + esc(L.marca.pregunta) + '</label><select id="lg-marca">' +
        '<option value="0"' + (si ? "" : " selected") + ">" + esc(L.marca.no) + "</option>" +
        '<option value="1"' + (si ? " selected" : "") + ">" + esc(L.marca.si) + "</option></select></div>"
      : "") +
    (f && f.n ? '<p style="color:var(--muted-2);font-size:.85rem">Lo llevan ' + f.n + " " + L.cosas +
                ": cambian con él.</p>" : ""),
    '<button class="btn btn--fant" id="lg-no">Cancelar</button><button class="btn btn--amber" id="lg-si">Guardar</button>');
  $("#lg-nombre").focus();
  $("#lg-no").addEventListener("click", cerrarModal);
  $("#lg-si").addEventListener("click", function () {
    var btn = this, datos = { nombre: $("#lg-nombre").value.trim() };
    if (L.marca) datos.marca = $("#lg-marca").value === "1";
    if (!datos.nombre) { var e = $("#lg-err"); e.textContent = "Pon un nombre."; e.hidden = false; return; }
    btn.disabled = true;
    api("/api/admin/" + L.ruta + (f ? "/" + f.id : ""), { metodo: f ? "PUT" : "POST", datos: datos })
      .then(function () { invalidar(); cerrarModal(); ir(clave); })
      .catch(function (err) {
        var e = $("#lg-err"); e.textContent = err.message; e.hidden = false; btn.disabled = false;
      });
  });
}

// Borrar uno que está en uso pide a cuál se pasan sus registros: ninguno se
// puede quedar con una categoría o un estado que ya no existe.
function borrarDeLista(clave, f, filas) {
  var L = LISTAS_EDIT[MODULOS[clave].lista];
  var otras = filas.filter(function (x) { return x.id !== f.id; });
  if (!otras.length) { avisar("No se puede borrar: tiene que quedar al menos uno", "err"); return; }
  modal("Borrar " + L.una,
    '<div class="aviso aviso--err" id="lg-err" hidden></div>' +
    (f.n
      ? '<p style="color:var(--muted);line-height:1.55">Hay <b>' + f.n + "</b> " + L.cosas + " con «" + esc(f.nombre) +
        "». Antes de borrar, di a dónde se pasan.</p>" +
        '<div class="campo"><label for="lg-mover">Pasarlos a</label><select id="lg-mover">' +
        otras.map(function (o) { return '<option value="' + esc(o.nombre) + '">' + esc(o.nombre) + "</option>"; }).join("") +
        "</select></div>"
      : "<p style='color:var(--muted)'>Se va a borrar «" + esc(f.nombre) + "». No lo usa nadie.</p>"),
    '<button class="btn btn--fant" id="lg-no">Cancelar</button><button class="btn btn--peligro" id="lg-si">Borrar</button>');
  $("#lg-no").addEventListener("click", cerrarModal);
  $("#lg-si").addEventListener("click", function () {
    var destino = $("#lg-mover") ? $("#lg-mover").value : "";
    api("/api/admin/" + L.ruta + "/" + f.id + (destino ? "?mover_a=" + encodeURIComponent(destino) : ""),
        { metodo: "DELETE" })
      .then(function (r) {
        invalidar(); cerrarModal();
        avisar(r.movidos ? r.movidos + " " + L.cosas + " pasados a «" + destino + "»" : "Borrado");
        ir(clave);
      })
      .catch(function (err) { var e = $("#lg-err"); e.textContent = err.message; e.hidden = false; });
  });
}

/* ── Reseñas de Google ────────────────────────────────────────────────── */
// El enlace para dejar reseña lo da el propio Perfil de Empresa. Se guarda una
// vez y se lee al entrar, para que al pulsar el botón se pueda abrir WhatsApp
// en el mismo clic: si se pidiera al servidor primero, el navegador bloquearía
// la ventana.
//
// La reseña NO se pide sola en ningún momento: solo cuando se pulsa el botón.
var RESENAS_URL = "";

function cargarEnlaceResenas() {
  if (!puedeVer("clientes")) return Promise.resolve("");
  return api("/api/admin/ajustes/resenas_url")
    .then(function (r) { RESENAS_URL = r.valor || ""; return RESENAS_URL; })
    .catch(function () { return ""; });
}

// El mismo texto que el correo de Tareas (tareas.py, MENSAJE_RESENA).
function textoResena(cliente, enlace) {
  var nombre = String(cliente.nombre || "").trim().split(" ")[0];
  return "Hola" + (nombre ? " " + nombre : "") + ",\n\n" +
    "Gracias por confiar en mí, ¿me dejarías una valoración en Google? " +
    "Solo lleva un minuto y me ayuda muchísimo a seguir creciendo y a que otros vecinos me encuentren.\n\n" +
    "Aquí tienes el enlace:\n" + (enlace || RESENAS_URL) + "\n\n¡Muchas gracias!";
}

// Guarda el enlace de reseñas. Solo el administrador.
function configurarResenas(despues) {
  if (!esAdmin()) {
    return avisar("Falta el enlace de reseñas. Que lo configure el administrador.", "err");
  }
  modal("Enlace para dejar reseña",
    '<div class="aviso aviso--err" id="re-err" hidden></div>' +
    '<p style="color:var(--muted);line-height:1.55">En tu Perfil de Empresa de Google, ' +
    'en «Pedir reseñas», Google te da un enlace corto. Pégalo aquí y se usará en todos ' +
    'los mensajes.</p>' +
    '<div class="campo"><label for="re-url">Enlace</label>' +
    '<input id="re-url" placeholder="https://g.page/r/..." value="' + esc(RESENAS_URL) + '"></div>',
    '<button class="btn btn--fant" id="re-no">Cancelar</button>' +
    '<button class="btn btn--amber" id="re-si">Guardar</button>');
  $("#re-no").addEventListener("click", cerrarModal);
  $("#re-si").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    api("/api/admin/ajustes/resenas_url", { metodo: "PUT", datos: { valor: $("#re-url").value.trim() } })
      .then(function (r) {
        RESENAS_URL = r.valor;
        cerrarModal();
        avisar("Enlace guardado");
        if (despues) despues();
      })
      .catch(function (e) { btn.disabled = false; var el = $("#re-err"); el.textContent = e.message; el.hidden = false; });
  });
}

// Abre WhatsApp con el mensaje escrito y apunta la fecha en la ficha.
function pedirResena(cliente, alTerminar) {
  var tel = telefonoWhatsApp(cliente.telefono);
  if (!tel) return avisar("Ese cliente no tiene un teléfono válido para WhatsApp", "err");
  if (!RESENAS_URL) return configurarResenas(function () { pedirResena(cliente, alTerminar); });

  var ventana = window.open("https://wa.me/" + tel + "?text=" + encodeURIComponent(textoResena(cliente)),
                            "_blank");
  if (!ventana) avisar("El navegador no ha dejado abrir WhatsApp", "err");
  api("/api/admin/clientes/" + cliente.id,
      { metodo: "PUT", datos: { resena_pedida: new Date().toISOString().slice(0, 10) } })
    .then(function () {
      invalidar();
      avisar("Apuntado: reseña pedida a " + cliente.nombre);
      if (alTerminar) alTerminar();
    })
    .catch(function (e) { avisar(e.message, "err"); });
}

/* ── Ficha de cliente ─────────────────────────────────────────────────── */
// Todo lo de un cliente en una página: datos, mapa, obras, presupuestos,
// facturas con lo cobrado y lo pendiente, visitas y notas. Lo que se abre
// desde aquí (editar, nueva nota, una factura…) vuelve aquí al guardar.
var FICHA_ID = null;
try { FICHA_ID = Number(sessionStorage.getItem("loureiro_ficha")) || null; } catch (e) {}

function abrirFicha(id) {
  FICHA_ID = FICHA.ficha_cliente = Number(id);
  try { sessionStorage.setItem("loureiro_ficha", String(FICHA_ID)); } catch (e) {}
  ir("ficha_cliente");
}

// Lo que se abre desde la ficha vuelve a ella al guardar o borrar.
function desdeFicha(fn) {
  return function () { VOLVER = "ficha_cliente"; fn.apply(null, arguments); };
}

// La calle con su número y su piso. Se escriben en campos distintos porque
// el impreso del boletín eléctrico los pide por separado, pero se leen
// juntos en cualquier otro sitio.
function calleCliente(c) {
  if (!c) return "";
  var calle = [c.direccion, c.numero]
    .map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(" ");
  var piso = String(c.piso || "").trim();
  return [calle, piso].filter(Boolean).join(", ");
}

function direccionCompleta(c) {
  // El concello se pone entre paréntesis cuando no es el nombre de la
  // población: «Sobrado (Barbadás)» es la dirección de verdad.
  var poblacion = [c.cp, c.ciudad].filter(Boolean).join(" ");
  var ayto = String(c.ayuntamiento || "").trim();
  if (ayto && llano(ayto) !== llano(c.ciudad || "")) {
    poblacion = poblacion ? poblacion + " (" + ayto + ")" : ayto;
  }
  return [calleCliente(c), poblacion, c.provincia]
    .map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(", ");
}

function verFichaCliente() {
  FICHA_ID = idFicha("ficha_cliente") || FICHA_ID;
  if (!FICHA_ID) return ir("clientes");
  FICHA.ficha_cliente = FICHA_ID;
  Promise.all([api("/api/admin/clientes/" + FICHA_ID + "/ficha"), cargarRef("clientes"), cargarRef("obras"),
               puedeVer("obras") ? cargarRef("listas/obra-estados") : null, esAdmin() ? cargarRef("equipo") : null,
               puedeVer("trabajos") ? cargarTrabajos().catch(function () { return []; }) : null])
    .then(function (res) {
      var d = res[0], c = d.cliente;
      // Sus trabajos (como pagador o como cliente final) y en qué paso están.
      var trabajos = (res[5] || []).filter(function (t) { return t.ids.indexOf(String(c.id)) >= 0; });
      var enCurso = trabajos.filter(function (t) { return !t.cerrado && !t.cancelado; });
      actualizarUrl({ id: c.id });
      $("#vista-titulo").textContent = nombreCliente(c);
      $("#vista-sub").textContent = ["Ficha de cliente", c.nif, c.ciudad].filter(Boolean).join(" · ");

      // Acciones de arriba.
      var acc = '<button class="btn btn--fant" id="fc-volver">← Clientes</button>' +
        '<button class="btn btn--fant" id="fc-editar">' + svg(ico.lapiz) + "Editar</button>";
      if (telefonoWhatsApp(c.telefono)) {
        acc += '<button class="btn btn--fant" id="fc-resena" title="Abre WhatsApp con el mensaje escrito">' +
               svg(ico.estrella) + (c.resena_pedida ? "Pedir reseña otra vez" : "Pedir reseña") + "</button>";
      }
      if (d.notas) acc += '<button class="btn btn--fant" id="fc-nota">' + svg(ico.nota) + "Nota</button>";
      if (d.visitas && puedeVer("visitas")) acc += '<button class="btn btn--fant" id="fc-visita">' + svg(ico.camara) + "Visita</button>";
      if (d.presupuestos) acc += '<button class="btn btn--amber" id="fc-presu">' + svg(ico.doc) + "Presupuesto</button>";
      $("#vista-acciones").innerHTML = '<div class="fc-acciones">' + acc + "</div>";

      var h = "";
      var obras = d.obras || [], presus = d.presupuestos || [];
      var presupuestado = presus.filter(function (p) { return p.estado !== "cancelado"; })
        .reduce(function (a, p) { return a + (p.total || 0); }, 0);
      var estados = res[3] || [];
      var esActiva = function (o) { return estados.some(function (e) { return e.activa && e.nombre === o.estado; }); };
      var activas = obras.filter(esActiva);

      // Avisos: lo que hay que mirar con este cliente.
      var al = [], hoy = isoDia(new Date());
      if (d.cuentas && d.cuentas.pendiente > 0) {
        var vencidas = (d.facturas || []).filter(function (x) { return x.estado === "emitida" && x.vencimiento && x.vencimiento < hoy; });
        al.push({ c: vencidas.length ? "rojo" : "amber", i: "recibo", t: "Debe <b>" + eur(d.cuentas.pendiente) + "</b>" +
                  (vencidas.length ? " · " + plural(vencidas.length, "factura vencida", "facturas vencidas") : "") });
      }
      var enviados = presus.filter(function (p) { return p.estado === "enviado" && !p.firmado_el; });
      if (enviados.length) {
        al.push({ c: "amber", i: "doc", t: plural(enviados.length, "presupuesto", "presupuestos") + " sin respuesta: <b>" +
                  eur(enviados.reduce(function (a, p) { return a + (p.total || 0); }, 0)) + "</b>" });
      }
      if (activas.length) al.push({ c: "azul", i: "obra", t: plural(activas.length, "obra en marcha", "obras en marcha") });
      if (d.citas && d.citas.proximas.length) {
        var pc = d.citas.proximas[0];
        al.push({ c: "azul", i: "calendario", t: "Próxima cita: <b>" + esc(fecha(pc.inicio)) + " " + esc(horaDe(pc.inicio)) + "</b> · " + esc(pc.titulo) });
      }
      var terminadas = obras.filter(function (o) { return o.fecha_fin_real || /termin/i.test(o.estado || ""); });
      if (terminadas.length && !c.resena_pedida && telefonoWhatsApp(c.telefono)) {
        al.push({ c: "amber", i: "estrella", t: "Tiene obras terminadas y no se le ha pedido reseña" });
      }
      if (!c.telefono && !c.email) al.push({ c: "amber", t: "Sin teléfono ni correo en la ficha" });
      h += alertasFicha(al, "Al día: no debe nada ni hay nada pendiente");

      // Números.
      h += '<div class="metricas">';
      if (d.obras) h += metrica(activas.length + " / " + obras.length, "Obras en marcha / en total", "");
      if (d.presupuestos) h += metrica(eur(presupuestado), "Presupuestado (" + presus.length + ")", "metrica--azul");
      // Cuántos presupuestos acaban en sí: los aceptados o firmados de los
      // que ya tienen respuesta o se han enviado.
      var decididos = presus.filter(function (p) { return p.estado !== "borrador"; });
      var aceptados = presus.filter(function (p) { return p.estado === "aceptado" || p.estado === "firmado" || p.firmado_el || p.obra_id; });
      if (d.presupuestos && decididos.length)
        h += metrica(aceptados.length + " de " + decididos.length, "Presupuestos aceptados · " +
                     Math.round(aceptados.length / decididos.length * 100) + " %", "");
      // Lo que ha dejado el cliente: la suma del margen de sus obras.
      if (d.obras && obras.length && veImporteObra()) {
        var benef = obras.reduce(function (a, o) { return o.cliente_id !== c.id ? a : a + margenNeto((o.importe_venta || 0) - (o.costes || 0), o.sociedad_id); }, 0);
        h += metrica(eur(benef), etiquetaMargen() + " de sus obras", benef >= 0 ? "metrica--verde" : "metrica--rojo");
      }
      if (d.cuentas) {
        h += metrica(eur(d.cuentas.facturado), "Facturado", "") +
             metrica(eur(d.cuentas.cobrado), "Pagado", "metrica--verde") +
             metrica(eur(d.cuentas.pendiente), "Debe", d.cuentas.pendiente > 0 ? "metrica--rojo" : "metrica--verde");
      }
      h += "</div>";

      // Trabajos: en qué paso está cada uno y qué toca ahora.
      if (res[5]) {
        h += '<div class="tarjeta fc-bloque"><h3>Trabajos <span>' + (enCurso.length ? enCurso.length + " en curso · " : "") +
          trabajos.length + " en total</span></h3>" +
          (trabajos.length ? '<div class="tr-lista" id="fc-trabajos"></div>'
            : '<div class="vacia">Sin trabajos todavía. Empieza con «Visita».</div>') + "</div>";
      }

      // Datos y mapa.
      var dir = direccionCompleta(c);
      h += '<div class="paneles fc-datos"><div class="tarjeta"><h3>Datos</h3><dl class="fc-dl">' +
        dato("Teléfono", c.telefono ? '<a href="tel:' + esc(c.telefono.replace(/\s/g, "")) + '">' + esc(c.telefono) + "</a>" +
             (telefonoWhatsApp(c.telefono) ? ' · <a href="https://wa.me/' + telefonoWhatsApp(c.telefono) +
               '" target="_blank" rel="noopener">WhatsApp</a>' : "") : "") +
        dato("Email", c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + "</a>" : "") +
        (variasSociedades() ? dato("Sociedad", esc(sociedadDe(c.sociedad_id).nombre)) : "") +
        dato("Tipo", c.tipo === "juridica" ? "Persona jurídica" : "Persona física") +
        (Number(c.subcontratista) ? dato("Subcontratista", "Sí: nos encarga trabajos para sus clientes") : "") +
        (c.subcontratista_id ? dato("Viene de", enlaceFicha("ficha_cliente", c.subcontratista_id,
          esc(nombreDe("clientes", c.subcontratista_id) || "su subcontratista"))) : "") +
        dato("NIF", esc(c.nif)) +
        (c.tipo === "juridica" ? dato("Horario", '<span id="fc-horario">Consultando…</span>') : "") +
        dato("Dirección", esc(dir)) +
        dato("Cliente desde", esc(fecha(c.creado))) +
        dato("Nos conoció por", esc(c.origen)) +
        dato("Reseña pedida", esc(fecha(c.resena_pedida))) +
        (esAdmin() ? dato("Responsable", esc(nombreDe("equipo", c.usuario_id))) : "") +
        "</dl>" + (c.notas ? '<div class="fc-notas-ficha">' + textoRico(c.notas) + "</div>" : "") + "</div>" +
        '<div class="tarjeta fc-mapa"><h3>Localización' +
          (c.direccion ? '<button class="btn btn--fant btn--sm" id="fc-ruta">' + svg(ico.mapa) + "Cómo llegar</button>" : "") +
        "</h3>" +
        (dir
          ? '<iframe title="Mapa" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=' +
            encodeURIComponent(dir + ", España") + '&z=15&output=embed"></iframe>'
          : '<div class="vacia">Sin dirección en la ficha.</div>') +
        "</div></div>";

      // Los clientes que nos ha dado, si es subcontratista.
      if (Number(c.subcontratista)) {
        var suyos = (cache.clientes || []).filter(function (x) { return x.subcontratista_id === c.id; });
        h += seccion("Sus clientes", suyos.length, suyos.map(function (x) {
          return "<tr><td><b>" + enlaceFicha("ficha_cliente", x.id, esc(nombreCliente(x))) + "</b></td><td>" +
            (esc(x.telefono) || "—") + "</td><td>" + (esc(direccionCompleta(x)) || "—") + "</td></tr>";
        }), "<th>Cliente</th><th>Teléfono</th><th>Dirección</th>");
      }

      // Agenda: lo próximo con este cliente y la última vez que se le vio.
      if (d.citas) {
        h += '<div class="tarjeta fc-bloque"><h3>Agenda <span>' + plural(d.citas.proximas.length, "próxima", "próximas") + "</span></h3>" +
          citasFicha(d.citas.proximas) +
          (d.citas.ultima ? '<div class="fx-ultima">Última: ' + esc(fecha(d.citas.ultima.inicio)) + " · " + esc(d.citas.ultima.titulo) +
            (d.citas.ultima.obra ? " · " + esc(d.citas.ultima.obra) : "") + "</div>" : "") + "</div>";
      }

      // Obras.
      if (d.obras) {
        h += seccion("Obras", obras.length, obras.map(function (o) {
          var margen = margenNeto((o.importe_venta || 0) - (o.costes || 0), o.sociedad_id);
          return '<tr data-obra="' + o.id + '"><td><b>' + esc(o.titulo) + "</b>" +
            (o.cliente_id !== c.id ? '<div class="fc-sub">como cliente final · la paga ' + esc(nombreDe("clientes", o.cliente_id) || "otro cliente") + "</div>"
             : o.cliente_final_id ? '<div class="fc-sub">para ' + esc(nombreDe("clientes", o.cliente_final_id)) + "</div>" : "") +
            "</td>" +
            '<td><span class="tag ' + claseEstadoObra(o.estado, cache["listas/obra-estados"]) + '">' + esc(o.estado) + "</span></td>" +
            (veImporteObra() ? '<td class="num">' + eur(o.importe_venta) + "</td>" : "") + '<td class="num">' + eur(o.costes) + "</td>" +
            (veImporteObra() ? '<td class="num" style="color:' + (margen >= 0 ? "var(--verde)" : "var(--rojo)") + '"><b>' + eur(margen) + "</b></td>" : "") + "</tr>";
        }), "<th>Obra</th><th>Estado</th>" + (veImporteObra() ? "<th class='num'>Venta</th>" : "") + "<th class='num'>Gastos " + etiquetaIva() + "</th>" +
            (veImporteObra() ? "<th class='num'>" + etiquetaMargen() + "</th>" : ""));
      }
      // Presupuestos y facturas.
      [["presupuestos", "Presupuestos"], ["facturas", "Facturas"]].forEach(function (t) {
        if (!d[t[0]]) return;
        h += seccion(t[1], d[t[0]].length, d[t[0]].map(function (x) {
          return '<tr data-doc="' + t[0] + ":" + x.id + '"><td><b>' + (esc(x.numero) || "#" + x.id) + "</b></td>" +
            "<td>" + esc(fecha(x.fecha)) + "</td><td>" + (esc(x.obra) || "—") + "</td>" +
            '<td><span class="tag ' + claseEstadoDoc(x.estado) + '">' + esc(x.estado) + "</span></td>" +
            '<td class="num"><b>' + eur(x.total) + "</b></td></tr>";
        }), "<th>Número</th><th>Fecha</th><th>Obra</th><th>Estado</th><th class='num'>Total</th>");
      });
      // Visitas.
      if (d.visitas) {
        h += '<div class="tarjeta fc-bloque"><h3>Visitas <span>' + d.visitas.length + "</span></h3>" +
          (d.visitas.length ? '<div class="vis-lista">' + d.visitas.map(function (v) {
            return '<button type="button" class="vis-item" data-visita="' + v.id + '">' +
              '<span class="vis-item__foto">' +
                (v.portada ? '<img alt="" data-foto="visitas/' + v.id + "/" + v.portada + '/m">' : svg(ico.camara)) +
                (v.n_fotos > 1 ? "<em>" + v.n_fotos + "</em>" : "") + "</span>" +
              '<span class="vis-item__txt"><b>' + esc(v.titulo || "Visita") + "</b><small>" + esc(fecha(v.fecha)) +
              (v.cliente_id !== c.id ? " · como cliente final" : v.cliente_final_id ? " · la casa es de otro cliente" : "") +
              (v.n_fotos ? " · " + v.n_fotos + " foto" + (v.n_fotos === 1 ? "" : "s") : "") + "</small></span></button>";
          }).join("") + "</div>" : '<div class="vacia">Sin visitas.</div>') + "</div>";
      }
      // Notas.
      if (d.notas) {
        h += '<div class="tarjeta fc-bloque"><h3>Notas <span>' + d.notas.length + "</span></h3>" +
          (d.notas.length ? '<div class="notas">' + d.notas.map(function (n) {
            return '<button type="button" class="nota" data-nota="' + n.id + '"><span class="nota__cab">' +
              (n.obra ? '<span class="tag tag--azul">' + esc(n.obra) + "</span>" : '<span class="tag">Del cliente</span>') +
              "<small>" + esc(fecha(n.actualizado || n.creado)) + "</small></span>" +
              (n.titulo ? "<b>" + esc(n.titulo) + "</b>" : "") +
              '<span class="nota__txt">' + textoRico(n.contenido) + "</span>" + miniaturasNota(n) + archivosNota(n) + "</button>";
          }).join("") + "</div>" : '<div class="vacia">Sin notas. Pulsa «Nota» arriba para añadir una.</div>') + "</div>";
      }
      $("#vista").innerHTML = h;
      if ($("#fc-trabajos")) pintarTrabajos($("#fc-trabajos"), enCurso.concat(trabajos.filter(function (t) { return t.cerrado; }),
        trabajos.filter(function (t) { return t.cancelado; })), "ficha_cliente");
      pintarFotos($("#vista"));

      // Manejadores.
      if ($("#fc-horario")) pedirHorario(c.id).then(function (h) {
        var el = $("#fc-horario");
        function pinta() {
          c.google_place_id = h.lugar || null;
          el.innerHTML = (h.cerrado ? "<b>" + esc(h.cerrado) + "</b><br>" : "") +
          (h.semanal ? semanaTexto(h.semanal) + '<br><small style="color:var(--muted-2)">' + fuenteHorario(h) + "</small>"
                     : "Sin poner" + (h.error ? ". " + esc(h.error) : "")) +
          (puedeVer("clientes") && (h.candidatos || h.lugar) ? '<div class="fh-negocio">' + negocioHTML(h) + "</div>" : "");
        }
        if (!el) return;
        activarNegocio(el, function () { return c.id; }, function () { return h; }, function (r) { h = r; pinta(); });
        pinta();
      }).catch(function () { if ($("#fc-horario")) $("#fc-horario").textContent = "No se pudo consultar"; });
      $("#fc-volver").addEventListener("click", function () { ir("clientes"); });
      $("#fc-editar").addEventListener("click", desdeFicha(function () { abrirFormulario("clientes", c); }));
      if ($("#fc-nota")) $("#fc-nota").addEventListener("click", desdeFicha(function () {
        abrirFormulario("notas", null, { cliente_id: c.id });
      }));
      if ($("#fc-visita")) $("#fc-visita").addEventListener("click", desdeFicha(function () {
        nuevaVisita(c.id);
      }));
      if ($("#fc-presu")) $("#fc-presu").addEventListener("click", desdeFicha(function () {
        nuevoPresupuesto(c.id);
      }));
      if ($("#fc-ruta")) $("#fc-ruta").addEventListener("click", function () { abrirMaps(c); });
      if ($("#fc-resena")) $("#fc-resena").addEventListener("click", function () {
        pedirResena(c, function () { ir("ficha_cliente"); });
      });
      // Una obra abre su resumen (y desde ahí se edita).
      $$("[data-obra]").forEach(function (tr) {
        tr.addEventListener("click", function () { abrirFichaObra(tr.dataset.obra); });
      });
      $$("[data-doc]").forEach(function (tr) {
        tr.addEventListener("click", desdeFicha(function () {
          var p = tr.dataset.doc.split(":");
          if (puedeVer(p[0])) editarDocumento(p[0], p[1]);
        }));
      });
      $$("[data-visita]").forEach(function (b) {
        b.addEventListener("click", desdeFicha(function () { abrirVisita(Number(b.dataset.visita)); }));
      });
      $$("[data-nota]").forEach(function (b) {
        b.addEventListener("click", desdeFicha(function () {
          abrirFormulario("notas", d.notas.filter(function (n) { return String(n.id) === b.dataset.nota; })[0]);
        }));
      });
    }).catch(function (e) {
      // Un cliente que ya no existe (o de otra persona): de vuelta a la lista.
      FICHA_ID = null;
      avisar(e.message, "err");
      ir("clientes");
    });

  function dato(t, v) { return v ? "<dt>" + esc(t) + "</dt><dd>" + v + "</dd>" : ""; }
  function seccion(titulo, n, filas, cab) {
    return '<div class="tarjeta fc-bloque"><h3>' + esc(titulo) + " <span>" + n + "</span></h3>" +
      (filas.length
        ? '<div class="tabla-scroll"><table class="fc-tabla"><thead><tr>' + cab + "</tr></thead><tbody>" +
          filas.join("") + "</tbody></table></div>"
        : '<div class="vacia">Nada todavía.</div>') + "</div>";
  }
}

/* ── Fichas de obra y de profesional ──────────────────────────────────── */
// Al pinchar una obra o un profesional se abre su resumen, como el Panel pero
// de esa obra o esa persona. El id va en la URL (#ficha_obra?id=12): F5,
// Ctrl+clic y un marcador abren la misma ficha.
var FICHA = { ficha_obra: null, ficha_profesional: null, ficha_cliente: null };

function abrirFichaObra(id) { FICHA.ficha_obra = Number(id); ir("ficha_obra"); }
function abrirFichaProfesional(id) { FICHA.ficha_profesional = Number(id); ir("ficha_profesional"); }
function idFicha(k) {
  var h = vistaDeHash();
  return FICHA[k] || (h.k === k ? Number(h.p.id) || null : null);
}

// Enlace a una ficha: un clic normal cambia de vista aquí mismo; Ctrl+clic o
// el botón central la abren en otra pestaña, como cualquier enlace.
function enlaceFicha(vista, id, html) {
  return '<a class="enlace-ficha" href="#' + vista + "?id=" + id + '" data-ficha="' + vista + ":" + id + '">' + html + "</a>";
}
function activarEnlacesFicha(caja) {
  $$("[data-ficha]", caja || document).forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      var p = a.dataset.ficha.split(":");
      if (p[0] === "ficha_obra") abrirFichaObra(p[1]);
      else if (p[0] === "ficha_profesional") abrirFichaProfesional(p[1]);
      else if (p[0] === "ficha_cliente") abrirFicha(p[1]);
    });
  });
}

// Avisos de la cabecera: lo que hay que mirar de un vistazo. Si no hay nada,
// un «todo en orden» para que no parezca que falta algo.
function alertasFicha(lista, bien) {
  if (!lista.length) lista = [{ c: "verde", t: bien || "Todo en orden" }];
  return '<div class="fx-alertas">' + lista.map(function (a) {
    return '<span class="fx-alerta fx-alerta--' + a.c + '">' + svg(ico[a.i || (a.c === "verde" ? "ok" : "campana")]) +
           "<span>" + a.t + "</span></span>";
  }).join("") + "</div>";
}

// Una barra de avance con su cifra: «Gastado del presupuesto · 62 %».
function barraFicha(titulo, valor, total, detalle, clase) {
  var pct = total > 0 ? valor / total * 100 : 0;
  var cls = clase || (pct > 100 ? "rojo" : pct >= 85 ? "amber" : "verde");
  return '<div class="fx-barra"><div class="fx-barra__cab"><span>' + esc(titulo) + "</span><b>" +
         (total > 0 ? Math.round(pct) + " %" : "—") + "</b></div>" +
         '<div class="fx-barra__pista"><i class="fx-' + cls + '" style="width:' + Math.min(100, Math.max(pct ? 1.5 : 0, pct)) + '%"></i></div>' +
         "<small>" + detalle + "</small></div>";
}

function diasEntre(a, b) {
  var x = new Date(String(a).slice(0, 10) + "T00:00:00"), y = new Date(String(b).slice(0, 10) + "T00:00:00");
  return Math.round((y - x) / 86400000);
}
function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }

// Citas en lista corta: el día en una pastilla y el resto al lado.
function citasFicha(citas, conObra) {
  if (!citas || !citas.length) return '<div class="vacia">Nada en la agenda.</div>';
  return '<div class="fx-citas">' + citas.map(function (c) {
    var dia = String(c.inicio).slice(0, 10).split("-");
    return '<div class="fx-cita ' + claseTipo(c.tipo) + '"><span class="fx-cita__dia"><b>' + Number(dia[2]) + "</b>" +
      esc(MESES[Number(dia[1]) - 1].slice(0, 3)) + '</span><span class="fx-cita__txt"><b>' + esc(c.titulo) + "</b><small>" +
      esc([nombreTipo(c.tipo), horaDe(c.inicio), conObra ? c.obra : c.profesional].filter(Boolean).join(" · ")) +
      "</small></span></div>";
  }).join("") + "</div>";
}

function fichaFallida(volver, texto) {
  return function (e) {
    $("#vista-acciones").innerHTML = "";
    $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">' + esc(e.message || texto) +
      '<div style="margin-top:14px"><button class="btn btn--fant" id="fx-volver">← Volver</button></div></div></div>';
    $("#fx-volver").addEventListener("click", function () { ir(volver); });
  };
}

function dt(t, v) { return v ? "<dt>" + esc(t) + "</dt><dd>" + v + "</dd>" : ""; }

/* Obra */
function verFichaObra() {
  var id = idFicha("ficha_obra");
  if (!id) return ir("obras");
  FICHA.ficha_obra = id;
  Promise.all([api("/api/admin/obras/" + id + "/resumen"), cargarRef("listas/obra-estados"),
               esAdmin() ? cargarRef("equipo") : null])
    .then(function (res) {
      var d = res[0], o = d.obra, din = d.dinero, hoy = isoDia(new Date());
      actualizarUrl({ id: id });
      $("#vista-titulo").textContent = o.titulo;
      $("#vista-sub").textContent = ["Obra", veClientes() ? o.cliente : "", o.ciudad, variasSociedades() ? nombreSociedad(o.sociedad_id) : ""].filter(Boolean).join(" · ");

      var acc = '<button class="btn btn--fant" id="fo-volver">← Obras</button>' +
        '<button class="btn btn--fant" id="fo-editar">' + svg(ico.lapiz) + "Editar</button>" +
        '<button class="btn btn--fant" id="fo-equipo">' + svg(ico.equipo) + "Profesionales</button>";
      if (puedeVer("notas")) acc += '<button class="btn btn--fant" id="fo-nota">' + svg(ico.nota) + "Nota</button>";
      if (puedeVer("tiempos")) acc += '<button class="btn btn--fant" id="fo-parte">' + svg(ico.reloj) + "Parte</button>";
      acc += '<button class="btn btn--amber" id="fo-gasto">' + svg(ico.euro) + "Gasto</button>";
      $("#vista-acciones").innerHTML = '<div class="fc-acciones">' + acc + "</div>";

      var margen = din.venta - din.gastos;
      // Con facturas, la venta es lo facturado (de ahí margen e IRPF).
      var deFact = din.venta_de === "facturas", nomVenta = deFact ? "Facturado" : "Presupuestado";
      var irpfObra = irpfDe(margen, o.sociedad_id), neto = margen - irpfObra;
      var pctGasto = din.venta ? Math.round(din.gastos / din.venta * 100) : null;
      var conFacturas = d.facturas !== null;
      var asignados = d.equipo.filter(function (e) { return e.asignado; });

      // Avisos.
      var al = [];
      var conImporte = veImporteObra();
      if (!conImporte) { /* sin lo presupuestado no hay margen que avisar */ }
      else if (margen < 0) al.push({ c: "rojo", t: "Pierde dinero: los gastos pasan de lo " + nomVenta.toLowerCase() + " en <b>" + eur(-margen) + "</b>" });
      else if (o.activa && pctGasto !== null && pctGasto >= 85) al.push({ c: "amber", t: "Gastado el <b>" + pctGasto + " %</b> de lo presupuestado" });
      if (conImporte && !din.venta) al.push({ c: "amber", t: "Sin importe presupuestado: no se puede saber el margen" });
      if (conFacturas && din.vencido > 0) al.push({ c: "rojo", i: "recibo", t: "Facturas vencidas sin cobrar: <b>" + eur(din.vencido) + "</b>" });
      else if (conFacturas && !o.activa && din.por_cobrar > 0) al.push({ c: "amber", i: "recibo", t: "Queda por cobrar <b>" + eur(din.por_cobrar) + "</b>" });
      if (o.activa && o.fecha_fin_prevista && !o.fecha_fin_real && o.fecha_fin_prevista < hoy) {
        al.push({ c: "rojo", i: "reloj", t: "Fin previsto superado hace <b>" + plural(diasEntre(o.fecha_fin_prevista, hoy), "día", "días") + "</b>" });
      }
      if (o.activa && !asignados.length) al.push({ c: "amber", i: "equipo", t: "No hay ningún profesional asignado" });
      if (o.activa && d.citas && !d.citas.proximas.length) al.push({ c: "azul", i: "calendario", t: "Sin citas próximas en la agenda" });
      d.tareas.forEach(function (t) { al.push({ c: "amber", i: "ok", t: "Tarea pendiente: " + esc(t.titulo) }); });
      if (din.por_pagar > 0) al.push({ c: "azul", i: "euro", t: "Por pagar de esta obra: <b>" + eur(din.por_pagar) + "</b>" });
      var h = alertasFicha(al, o.activa ? "La obra va bien: nada pendiente que mirar" : "Nada pendiente en esta obra");

      // El presupuesto de la obra: el enlazado o, si no hay, el primero que
      // se hizo para ella (como las notas internas del servidor). La caja de
      // lo presupuestado lleva a editarlo.
      var presObra = (d.presupuestos || []).filter(function (p) { return p.id === o.presupuesto_id; })[0] ||
        (d.presupuestos || []).slice().sort(function (a, b) { return a.id - b.id; })[0];
      // Si la caja dice «Facturado», sale de las facturas: ahí no lleva.
      // Los que suman en la obra: el principal y los que se le han añadido.
      var van = (d.presupuestos || []).filter(function (p) { return p.va; });
      var elige = d.presupuestos && puedeVer("presupuestos");
      var cajaVenta = presObra && !deFact && puedeVer("presupuestos")
        ? function (v, t, c) { return metricaBoton(v, t, c, "fo-presupuesto"); } : metrica;

      // Números.
      h += '<div class="metricas">' +
        // Lo presupuestado, siempre con IVA (lo que paga el cliente). Si se
        // opera con IVA, el margen sale de la base, que se indica debajo.
        (!conImporte ? "" : din.venta_con_iva != null && operaIva(o.sociedad_id)
          ? cajaVenta(eur(din.venta_con_iva), nomVenta + " · con IVA · base " + eur(din.venta), "metrica--azul")
          : cajaVenta(eur(din.venta), nomVenta + " · " + etiquetaIva(o.sociedad_id), "metrica--azul")) +
        // Gastos: lo que cuesta de verdad y, operando con IVA, lo que se paga
        // con el IVA de los tiques (que luego se recupera).
        (operaIva(o.sociedad_id) && din.gastos_con_iva != null
          ? metricaBoton(eur(din.gastos), "Gastos · sin IVA · total pagado " + eur(din.gastos_con_iva), "metrica--rojo", "fo-gastos")
          : metricaBoton(eur(din.gastos), "Gastos · " + etiquetaIva(o.sociedad_id), "metrica--rojo", "fo-gastos")) +
        (!conImporte ? "" : irpfObra
          ? metrica(eur(irpfObra), "IRPF · " + pctIrpf(o.sociedad_id) + " % del margen", "") +
            metrica(eur(neto), "Margen tras IRPF" + (din.venta ? " · " + Math.round(neto / din.venta * 100) + " %" : ""),
                    neto >= 0 ? "metrica--verde" : "metrica--rojo")
          : metrica(eur(margen), "Margen" + (din.venta ? " · " + Math.round(margen / din.venta * 100) + " %" : ""),
                    margen >= 0 ? "metrica--verde" : "metrica--rojo")) +
        (conFacturas ? metrica(eur(din.por_cobrar), "Por cobrar · con IVA", din.vencido > 0 ? "metrica--rojo" : din.por_cobrar > 0 ? "" : "metrica--verde") : "") +
        metrica(duracion(d.horas.segundos), "Horas · " + plural(d.horas.partes, "parte", "partes") + " en " + plural(d.horas.dias, "día", "días"), "") +
        "</div>";

      // Dinero.
      var maxCat = Math.max.apply(null, d.gastos_categoria.map(function (g) { return g.importe || 0; }).concat([1]));
      var cobrable = din.a_cobrar != null ? din.a_cobrar : (din.cobrado || 0) + (din.por_cobrar || 0);
      h += '<div class="paneles"><div class="tarjeta"><h3>Dinero <span>' + etiquetaIva(o.sociedad_id) + "</span></h3>" +
        (conImporte
          ? barraFicha("Gastado de lo " + nomVenta.toLowerCase(), din.gastos, din.venta,
                   eur(din.gastos) + " de " + eur(din.venta) + (margen >= 0 ? " · quedan " + eur(margen) : " · " + eur(-margen) + " de más"))
          : "") +
        (conFacturas
          ? (conImporte ? barraFicha("Facturado", din.facturado, din.venta, eur(din.facturado) + " de " + eur(din.venta), "azul") : "") +
            barraFicha("Cobrado", din.cobrado, cobrable,
                       eur(din.cobrado) + " de " + eur(cobrable) + " con IVA" + (din.vencido > 0 ? " · <b class='fx-txt-rojo'>" + eur(din.vencido) + " vencido</b>" : ""),
                       din.vencido > 0 ? "rojo" : "verde")
          : "") +
        (d.gastos_categoria.length
          ? '<div class="fx-sub-tit">Gastos por categoría</div><div class="fx-cats">' + d.gastos_categoria.map(function (g) {
              var cat = String(g.categoria || "");
              return '<div class="fx-cat"><span>' + esc(cat.charAt(0).toUpperCase() + cat.slice(1)) + "</span>" +
                '<div class="fx-cat__pista"><i style="width:' + Math.max(2, (g.importe || 0) / maxCat * 100) + '%"></i></div>' +
                "<b>" + eur(g.importe) + "</b></div>";
            }).join("") + "</div>"
          : '<div class="vacia" style="padding:14px 0 0">Todavía no hay gastos.</div>') +
        "</div>";

      // Plazo y datos.
      var plazo = "";
      if (o.fecha_inicio && (o.fecha_fin_prevista || o.fecha_fin_real)) {
        var fin = o.fecha_fin_real || o.fecha_fin_prevista;
        var total = Math.max(1, diasEntre(o.fecha_inicio, o.fecha_fin_prevista || fin));
        var hecho = o.fecha_fin_real ? diasEntre(o.fecha_inicio, o.fecha_fin_real) : diasEntre(o.fecha_inicio, hoy);
        var texto;
        if (o.fecha_fin_real) {
          var desvio = o.fecha_fin_prevista ? diasEntre(o.fecha_fin_prevista, o.fecha_fin_real) : 0;
          texto = "Terminada el " + fechaYHora(o.fecha_fin_real) + (o.fecha_fin_prevista
            ? (desvio > 0 ? " · " + plural(desvio, "día", "días") + " tarde" : desvio < 0 ? " · " + plural(-desvio, "día", "días") + " antes" : " · en plazo")
            : "");
        } else if (hecho < 0) texto = "Empieza en " + plural(-hecho, "día", "días");
        else if (hoy > o.fecha_fin_prevista) texto = plural(diasEntre(o.fecha_fin_prevista, hoy), "día", "días") + " de retraso";
        else texto = "Día " + hecho + " de " + total + " · quedan " + plural(diasEntre(hoy, o.fecha_fin_prevista), "día", "días");
        plazo = barraFicha("Plazo", Math.max(0, hecho), total, esc(fechaYHora(o.fecha_inicio)) + " → " + esc(fechaYHora(o.fecha_fin_prevista || fin)) + " · " + esc(texto),
                           o.fecha_fin_real ? "verde" : hecho > total ? "rojo" : hecho / total >= .85 ? "amber" : "azul");
      }
      var dir = direccionCompleta(o);
      h += '<div class="tarjeta"><h3>Estado <span class="tag ' + claseEstadoObra(o.estado, res[1]) + '">' + esc(o.estado) + "</span></h3>" +
        plazo + '<dl class="fc-dl" style="margin-top:' + (plazo ? "16px" : "0") + '">' +
        (veClientes() && o.cliente
          ? dt("Cliente", (puedeVer("clientes") && o.cliente_id ? enlaceFicha("ficha_cliente", o.cliente_id, esc(o.cliente)) : esc(o.cliente)) +
               (o.cliente_telefono ? ' · <a href="tel:' + esc(o.cliente_telefono.replace(/\s/g, "")) + '">' + esc(o.cliente_telefono) + "</a>" : ""))
          : "") +
        (veClientes() && o.cliente_final
          ? dt("Cliente final", (puedeVer("clientes") ? enlaceFicha("ficha_cliente", o.cliente_final_id, esc(o.cliente_final)) : esc(o.cliente_final)) +
               (o.cliente_final_telefono ? ' · <a href="tel:' + esc(o.cliente_final_telefono.replace(/\s/g, "")) + '">' + esc(o.cliente_final_telefono) + "</a>" : ""))
          : "") +
        dt("Dirección", dir ? esc(dir) + ' · <a href="#" id="fo-ruta">Cómo llegar</a>' : "") +
        dt(van.length > 1 ? "Presupuestos" : "Presupuesto", van.map(function (pres) {
          return esc(pres.numero || "#" + pres.id) + ' <span class="tag ' + claseEstadoDoc(pres.estado) + '">' +
                 esc(pres.firmado_el ? "firmado" : pres.estado) + "</span>";
        }).join("<br>") + (elige ? (van.length ? " · " : "") + '<a href="#" data-elegir-presu>' + (van.length ? "Cambiar" : "Elegir") + "</a>" : "")) +
        dt("Inicio", esc(fechaYHora(o.fecha_inicio))) +
        dt("Fin previsto", esc(fechaYHora(o.fecha_fin_prevista))) +
        dt("Fin real", esc(fechaYHora(o.fecha_fin_real))) +
        (esAdmin() ? dt("Responsable", esc(nombreDe("equipo", o.usuario_id))) : "") +
        dt("Alta", esc(fecha(o.creado))) +
        "</dl>" + (o.notas ? '<div class="fc-notas-ficha">' + textoRico(o.notas) + "</div>" : "") + "</div></div>";

      // Equipo y agenda.
      h += '<div class="paneles fc-bloque"><div class="tarjeta"><h3>Quién trabaja <span>' +
        plural(asignados.length, "asignado", "asignados") + "</span></h3>" +
        (d.equipo.length
          ? '<div class="tabla-scroll"><table class="tabla-corta"><thead><tr><th>Profesional</th><th class="num">Horas</th>' +
            '<th class="num" title="Horas × su tarifa, sin IVA">Mano de obra</th>' +
            '<th class="num" title="Material, desplazamientos… a su nombre, sin IVA">Otros gastos</th></tr></thead><tbody>' +
            d.equipo.map(function (e) {
              return "<tr><td><b>" + (puedeVer("profesionales") ? enlaceFicha("ficha_profesional", e.profesional_id, esc(e.nombre)) : esc(e.nombre)) +
                "</b>" + (e.asignado ? "" : ' <span class="tag">no asignado</span>') +
                '<div class="fc-sub">' + esc([e.rol || e.categoria, e.ultimo ? "último parte " + fecha(e.ultimo) : ""]
                  .filter(Boolean).join(" · ")) + "</div></td>" +
                '<td class="num">' + esc(duracion(e.segundos)) + '</td><td class="num">' + eur(e.mano_obra) +
                '</td><td class="num">' + (e.otros_gastos ? eur(e.otros_gastos) : "—") + "</td></tr>";
            }).join("") + "</tbody></table></div>"
          : '<div class="vacia">Nadie todavía. Pulsa «Profesionales» arriba para asignar.</div>') + "</div>";
      if (d.citas) {
        h += '<div class="tarjeta"><h3>Agenda <span>' + plural(d.citas.proximas.length, "próxima", "próximas") + "</span></h3>" +
          citasFicha(d.citas.proximas) +
          (d.citas.ultima ? '<div class="fx-ultima">Última: ' + esc(fecha(d.citas.ultima.inicio)) + " · " + esc(d.citas.ultima.titulo) + "</div>" : "") +
          "</div>";
      }
      h += "</div>";

      // Actividad y documentos.
      var icoAct = { gasto: "euro", parte: "reloj", factura: "recibo", nota: "nota" };
      h += '<div class="paneles fc-bloque"><div class="tarjeta"><h3>Lo último</h3>' +
        (d.actividad.length
          ? '<ul class="fx-linea">' + d.actividad.map(function (a) {
              return '<li class="fx-linea--' + a.tipo + '">' + svg(ico[icoAct[a.tipo]]) + "<div><b>" + esc(a.texto) + "</b><small>" +
                esc([fecha(a.fecha), a.detalle].filter(Boolean).join(" · ")) + "</small></div><span>" +
                (a.segundos !== undefined ? esc(duracion(a.segundos)) : a.importe !== undefined ? eur(a.importe) : "") + "</span></li>";
            }).join("") + "</ul>"
          : '<div class="vacia">Todavía no ha pasado nada en esta obra.</div>') + "</div>";
      var docs = [];
      (d.presupuestos || []).forEach(function (p) { docs.push(["presupuestos", "Presupuesto", p]); });
      (d.facturas || []).forEach(function (f) { docs.push(["facturas", "Factura", f]); });
      if (d.presupuestos || d.facturas) {
        h += '<div class="tarjeta"><h3>Presupuestos y facturas <span>con IVA</span></h3>' +
          (elige ? '<button class="btn btn--fant btn--sm" data-elegir-presu style="margin-bottom:12px">' + svg(ico.doc) +
                   "Elegir presupuestos</button>" : "") +
          (docs.length
            ? '<div class="tabla-scroll"><table class="tabla-corta fc-tabla"><tbody>' + docs.map(function (x) {
                return '<tr data-doc="' + x[0] + ":" + x[2].id + '"><td><b>' + esc(x[1]) + " " + (esc(x[2].numero) || "#" + x[2].id) + "</b>" +
                  '<div class="fc-sub">' + esc(fecha(x[2].fecha)) +
                    (x[0] === "presupuestos" && !x[2].va ? " · no suma en la obra" : "") + "</div></td>" +
                  '<td><span class="tag ' + claseEstadoDoc(x[2].estado) + '">' + esc(x[2].estado) + "</span></td>" +
                  '<td class="num"><b>' + eur(x[2].total) + "</b></td></tr>";
              }).join("") + "</tbody></table></div>"
            : '<div class="vacia">Ninguno todavía.</div>') + "</div>";
      }
      h += "</div>";

      // Lo que se apuntó en la solicitud de la que sale la obra.
      // Las notas internas del presupuesto si las hay; si no, las de la solicitud.
      // Si la obra ya las trae copiadas en sus notas (las obras nuevas), no se
      // repiten aquí: se ven arriba, en «Estado».
      var notasObra = String(o.notas || "");
      var yaEnObra = function (t) { t = String(t || "").trim(); return !!t && notasObra.indexOf(t) >= 0; };
      if (yaEnObra(d.notas_internas) || yaEnObra(textoDeSolicitud(d.solicitud))) {
        // nada: ya están en las notas de la obra
      } else if (String(d.notas_internas || "").trim()) {
        h += '<div class="tarjeta fc-bloque"><h3>Notas internas del presupuesto</h3>' +
          '<div style="white-space:pre-wrap;color:var(--muted);font-size:.88rem;line-height:1.5">' +
          esc(d.notas_internas) + "</div></div>";
      } else if (notasDeSolicitud(d.solicitud)) {
        h += '<div class="tarjeta fc-bloque">' + notasDeSolicitud(d.solicitud)
          .replace("Solo para ti: no salen en el PDF. ", "") + "</div>";
      }

      // Notas.
      if (d.notas && d.notas.length) {
        h += '<div class="tarjeta fc-bloque"><h3>Notas <a href="#notas?obra=' + id + '" id="fo-notas" class="fx-mas">Ver todas</a></h3>' +
          '<div class="notas">' + d.notas.map(function (n) {
            return '<div class="nota"><span class="nota__cab"><small>' + esc(fecha(n.cuando)) + "</small></span>" +
              (n.titulo ? "<b>" + esc(n.titulo) + "</b>" : "") + '<span class="nota__txt">' + textoRico(n.contenido) + "</span>" +
              (n.n_fotos ? '<small class="fc-sub">' + plural(n.n_fotos, "foto", "fotos") + "</small>" : "") + "</div>";
          }).join("") + "</div></div>";
      }

      $("#vista").innerHTML = h;
      activarEnlacesFicha($("#vista"));

      var deFicha = function (fn) { return function () { VOLVER = "ficha_obra"; fn.apply(null, arguments); }; };
      $("#fo-volver").addEventListener("click", function () { ir("obras"); });
      $("#fo-editar").addEventListener("click", deFicha(function () {
        api("/api/admin/obras").then(function (todas) {
          abrirFormulario("obras", todas.filter(function (x) { return x.id === o.id; })[0]);
        });
      }));
      $("#fo-equipo").addEventListener("click", deFicha(function () { verEquipo(o.id); }));
      if ($("#fo-nota")) $("#fo-nota").addEventListener("click", deFicha(function () {
        abrirFormulario("notas", null, { obra_id: o.id });
      }));
      if ($("#fo-parte")) $("#fo-parte").addEventListener("click", deFicha(function () {
        abrirFormulario("tiempos", null, { obra_id: o.id });
      }));
      $("#fo-gasto").addEventListener("click", deFicha(function () { abrirFormulario("costes", null, { obra_id: o.id }); }));
      $("#fo-gastos").addEventListener("click", function () { desgloseGastos(o, din, d.gastos_lista || []); });
      if ($("#fo-presupuesto")) $("#fo-presupuesto").addEventListener("click", deFicha(function () {
        elegirDocumento(van.length ? van : [presObra], "¿Qué presupuesto quieres ver?", "Esta obra lleva varios presupuestos.",
          function (p) { VOLVER = "ficha_obra"; editarDocumento("presupuestos", p.id); });
      }));
      $$("[data-elegir-presu]").forEach(function (b) {
        b.addEventListener("click", function (e) { e.preventDefault(); elegirPresupuestosDeObra(o); });
      });
      if ($("#fo-ruta")) $("#fo-ruta").addEventListener("click", function (e) { e.preventDefault(); abrirMaps(o); });
      if ($("#fo-notas")) $("#fo-notas").addEventListener("click", function (e) {
        if (e.ctrlKey || e.metaKey || e.button !== 0) return;
        e.preventDefault(); notasDeObra(o.id);
      });
      $$("[data-doc]").forEach(function (tr) {
        tr.addEventListener("click", deFicha(function () {
          var p = tr.dataset.doc.split(":");
          if (puedeVer(p[0])) editarDocumento(p[0], p[1]);
        }));
      });
    }).catch(fichaFallida("obras", "No se pudo abrir la obra."));
}

// Qué presupuesto o presupuestos lleva la obra: lo usan la ficha y el
// formulario de editar. Se ofrecen los que ya tiene, los de la misma solicitud
// o visita y los demás del cliente; sin cliente, todos. Los que cuentan en otra
// obra salen sin poder marcarse, diciendo en cuál están.
function presusParaObra(o, todos, obras, cliente) {
  var ocupa = {}, titulos = {};
  obras.forEach(function (x) {
    titulos[x.id] = x.titulo;
    if (x.id !== o.id && x.presupuesto_id) ocupa[x.presupuesto_id] = x.titulo;
  });
  todos.forEach(function (p) {
    if (p.obra_id && p.obra_id !== o.id && Number(p.en_obra)) ocupa[p.id] = titulos[p.obra_id] || p.obra || "otra obra";
  });
  function va(p) { return p.id === o.presupuesto_id || (p.obra_id === o.id && Number(p.en_obra) && p.estado !== "cancelado"); }
  var suyos = todos.filter(function (p) { return p.id === o.presupuesto_id || p.obra_id === o.id; });
  function mismo(p) {
    return p.obra_id === o.id || suyos.some(function (x) {
      return (x.solicitud_id && x.solicitud_id === p.solicitud_id) || (x.visita_id && x.visita_id === p.visita_id);
    });
  }
  var clientes = suyos.map(function (x) { return x.cliente_id; }).concat([Number(cliente) || null]).filter(Boolean);
  function delCliente(p) {
    return !clientes.length || clientes.indexOf(p.cliente_id) >= 0 || clientes.indexOf(p.cliente_final_id) >= 0;
  }
  function orden(p) { return va(p) ? 0 : ocupa[p.id] ? 3 : mismo(p) ? 1 : 2; }
  var lista = todos.filter(function (p) {
    return va(p) || (p.estado !== "cancelado" && (mismo(p) || delCliente(p)));
  }).sort(function (a, b) { return orden(a) - orden(b) || b.id - a.id; });
  return { lista: lista, va: va, mismo: mismo, ocupa: ocupa };
}
function sumaPresus(ps) { return ps.reduce(function (a, p) { return a + (Number(p.total) || 0); }, 0); }
// Las casillas dentro de «caja». «marcados», los ids puestos; «alCambiar(ps)».
function pintarMarcasPresus(caja, d, marcados, alCambiar) {
  caja.innerHTML = '<div class="eo-lista eo-lista--marcas">' + d.lista.map(function (p) {
    var enOtra = !d.va(p) && d.ocupa[p.id];
    return '<label class="eo-item eo-item--marca' + (enOtra ? " eo-item--no" : "") + '"><input type="checkbox" value="' + p.id + '"' +
      (marcados.indexOf(p.id) >= 0 && !enOtra ? " checked" : "") + (enOtra ? " disabled" : "") + ">" +
      "<span><b>" + esc((p.numero || "#" + p.id) + " · " + eur(p.total)) + "</b><small>" +
      esc([fecha(p.fecha), p.firmado_el ? "firmado" : p.estado, p.cliente,
           enOtra ? "ya está en la obra «" + enOtra + "»" : d.mismo(p) ? "" : "de otra solicitud"]
        .filter(Boolean).join(" · ")) + "</small></span></label>";
  }).join("") + '</div><p class="eo-total"></p>';
  function leer() {
    var ids = $$("input", caja).filter(function (i) { return i.checked; }).map(function (i) { return Number(i.value); });
    return d.lista.filter(function (p) { return ids.indexOf(p.id) >= 0; });
  }
  function total() {
    var ms = leer();
    $(".eo-total", caja).innerHTML = ms.length ? "Total de la obra: <b>" + eur(sumaPresus(ms)) + "</b> con IVA"
      : d.lista.length ? "Marca al menos uno." : "Este cliente no tiene presupuestos.";
    return ms;
  }
  $$("input", caja).forEach(function (i) { i.addEventListener("change", function () { alCambiar(total()); }); });
  total();
  return leer;
}
// El principal (del que salen las notas) va el primero, y no
// cambia mientras siga marcado.
function idsDeMarcados(o, ms) {
  var ids = ms.map(function (p) { return p.id; });
  return ids.indexOf(o.presupuesto_id) >= 0
    ? [o.presupuesto_id].concat(ids.filter(function (i) { return i !== o.presupuesto_id; })) : ids;
}
// El título automático de la obra con los presupuestos marcados, o null.
function tituloConMarcados(o, d, ms) {
  if (!ms.length) return null;
  var antes = d.lista.filter(d.va), nombres = d.lista.map(tituloDePresupuesto);
  if (antes.length) nombres.unshift(tituloDePresupuesto(Object.assign({}, antes.filter(function (p) {
    return p.id === o.presupuesto_id; })[0] || antes[0], { total: sumaPresus(antes) })));
  var principal = ms.filter(function (p) { return p.id === idsDeMarcados(o, ms)[0]; })[0];
  return tituloConOtroPresupuesto(o.titulo, nombres, Object.assign({}, principal, { total: sumaPresus(ms) }));
}
// Las casillas del formulario de editar la obra.
function marcasDeObra(o, selCliente) {
  var caja = $("#f-presus"), d = null, leer = null, obras = [], antes = [];
  var tit = $("#c-titulo"), puesto = o.titulo;
  function alCambiar(ms) {
    // El título automático y el importe se ponen al día a la vista.
    var t = tituloConMarcados(o, d, ms);
    if (t && tit && tit.value === puesto) { tit.value = t; puesto = t; }
    var imp = $("#c-importe_venta");
    if (imp && ms.length) {
      var base = ms.reduce(function (a, p) { return a + (Number(p.base) || 0); }, 0);
      imp.dataset.valor = base; imp.value = eur(base);
    }
    if (ms.length && selCliente && !selCliente.value && ms[0].cliente_id) selCliente.value = ms[0].cliente_id;
  }
  function pintar(ids) {
    d = presusParaObra(o, cache["documentos/presupuestos"] || [], obras, selCliente && selCliente.value);
    leer = pintarMarcasPresus(caja, d, ids, alCambiar);
  }
  function ids() { return idsDeMarcados(o, leer()); }
  api("/api/admin/obras").then(function (res) {
    if (!document.body.contains(caja)) return;
    obras = res;
    d = presusParaObra(o, cache["documentos/presupuestos"] || [], obras, selCliente && selCliente.value);
    pintar(d.lista.filter(d.va).map(function (p) { return p.id; }));
    antes = ids();
    if (selCliente) selCliente.addEventListener("change", function () { pintar(ids()); });
  }).catch(function () { caja.innerHTML = '<small style="color:var(--muted)">No se pudieron cargar los presupuestos.</small>'; });
  return {
    listo: function () { return !!leer; }, ids: ids,
    cambia: function () { return ids().slice().sort().join() !== antes.slice().sort().join(); }
  };
}
function elegirPresupuestosDeObra(o) {
  Promise.all([api("/api/admin/documentos/presupuestos"), api("/api/admin/obras")]).then(function (res) {
    var d = presusParaObra(o, res[0], res[1], o.cliente_id);
    if (!d.lista.length) { avisar("Este cliente no tiene presupuestos", "err"); return; }
    modal("Presupuestos de la obra",
      '<div class="aviso aviso--err" id="ep-err" hidden></div>' +
      '<p style="color:var(--muted);margin-top:0">Marca el que va con esta obra, o varios si se suman. ' +
        "Los que quites quedan sin obra; los gastos no se tocan.</p>" + '<div id="ep-caja"></div>',
      '<button class="btn btn--fant" id="ep-no">Cancelar</button>' +
      '<button class="btn btn--amber" id="ep-si">Guardar</button>');
    function alCambiar(ms) { $("#ep-si").disabled = !ms.length; }
    var leer = pintarMarcasPresus($("#ep-caja"), d, d.lista.filter(d.va).map(function (p) { return p.id; }), alCambiar);
    alCambiar(leer());
    $("#ep-no").addEventListener("click", cerrarModal);
    $("#ep-si").addEventListener("click", function () {
      var ms = leer(), btn = this, datos = { ids: idsDeMarcados(o, ms) }, titulo = tituloConMarcados(o, d, ms);
      if (titulo) datos.titulo = titulo;
      btn.disabled = true;
      api("/api/admin/obras/" + o.id + "/presupuestos", { metodo: "PUT", datos: datos }).then(function () {
        invalidar(); cerrarModal();
        avisar("La obra lleva " + plural(ms.length, "presupuesto", "presupuestos") + ": " + eur(sumaPresus(ms)));
        abrirFichaObra(o.id);
      }).catch(function (e) {
        $("#ep-err").textContent = e.message; $("#ep-err").hidden = false; btn.disabled = false;
      });
    });
  }).catch(error);
}
// Si la obra se llama como alguno de esos presupuestos, su título con el nuevo
// (y lo que se le hubiera añadido detrás). Si se llama de otra forma, null.
function tituloConOtroPresupuesto(titulo, nombres, p) {
  // Los importes llevan un espacio duro delante del €: se comparan sin mirarlo.
  var igual = function (t) { return String(t || "").replace(/\s/g, " "); };
  var de = nombres.filter(function (n) { return igual(titulo).indexOf(igual(n)) === 0; })[0];
  return de ? tituloDePresupuesto(p) + String(titulo).slice(de.length) : null;
}

/* Profesional */
function verFichaProfesional() {
  var id = idFicha("ficha_profesional");
  if (!id) return ir("profesionales");
  FICHA.ficha_profesional = id;
  Promise.all([api("/api/admin/profesionales/" + id + "/resumen"), cargarRef("listas/obra-estados")])
    .then(function (res) {
      var d = res[0], p = d.profesional, din = d.dinero, hoy = isoDia(new Date());
      actualizarUrl({ id: id });
      $("#vista-titulo").textContent = p.nombre;
      $("#vista-sub").textContent = [String(p.categoria || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean).join(", "),
        p.activo ? (p.autonomo ? "Autónomo" : "En plantilla") : "De baja"].filter(Boolean).join(" · ");

      var tel = String(p.telefono || "").replace(/\s/g, ""), wa = telefonoWhatsApp(p.telefono);
      $("#vista-acciones").innerHTML = '<div class="fc-acciones">' +
        '<button class="btn btn--fant" id="fp-volver">← Profesionales</button>' +
        '<button class="btn btn--fant" id="fp-editar">' + svg(ico.lapiz) + "Editar</button>" +
        (tel ? '<a class="btn btn--fant" href="tel:' + esc(tel) + '">Llamar</a>' : "") +
        (wa ? '<a class="btn btn--fant" href="https://wa.me/' + wa + '" target="_blank" rel="noopener">' + svg(ico.whatsapp) + "WhatsApp</a>" : "") +
        "</div>";

      var activas = d.obras.filter(function (o) { return o.activa; });
      var al = [];
      if (!p.activo) al.push({ c: "rojo", t: "Está de baja: no sale para asignar a obras nuevas" });
      if (din && din.pendiente > 0) al.push({ c: "amber", i: "euro", t: "Se le deben <b>" + eur(din.pendiente) + "</b> (con IVA)" });
      if (activas.length && (!d.horas.ultimo || diasEntre(d.horas.ultimo, hoy) > 14)) {
        al.push({ c: "azul", i: "reloj", t: d.horas.ultimo
          ? "Sin partes desde hace " + plural(diasEntre(d.horas.ultimo, hoy), "día", "días") + ", con obras activas"
          : "Tiene obras activas y ningún parte de horas" });
      }
      if (p.activo && !activas.length) al.push({ c: "azul", i: "obra", t: "Ahora mismo no está en ninguna obra activa" });
      if (!p.tarifa_hora) al.push({ c: "amber", t: "Sin tarifa por hora: sus partes no generan gasto de mano de obra" });
      var h = alertasFicha(al, "Todo en orden");

      // Cada caja se pulsa y enseña lo que suma (ver detalleProfesional).
      h += '<div class="metricas">' +
        metricaBoton(String(activas.length), activas.length === 1 ? "Obra activa" : "Obras activas", "metrica--azul", "fp-m-obras") +
        metricaBoton(duracion(d.horas.mes), "Horas este mes", "", "fp-m-horas-mes") +
        metricaBoton(duracion(d.horas.anio), "Horas este año", "", "fp-m-horas-anio") +
        (din ? metricaBoton(eur(din.ganado_anio), "Ganado este año · " + etiquetaIva(), "metrica--verde", "fp-m-ganado") +
               metricaBoton(eur(din.pendiente), "Pendiente de pagarle · con IVA",
                            din.pendiente > 0 ? "metrica--rojo" : "metrica--verde", "fp-m-pendiente") : "") +
        (d.citas ? metricaBoton(String(d.citas.mes), "Citas este mes", "", "fp-m-citas") : "") +
        "</div>";

      // Gráfico de horas de los últimos 12 meses.
      var ev = d.evolucion, mesHoy = hoy.slice(0, 7);
      var tope = Math.max.apply(null, ev.map(function (m) { return m.segundos || 0; }).concat([1]));
      h += '<div class="paneles paneles--3"><div class="tarjeta"><h3>Horas por mes <span>últimos 12 meses</span></h3><div class="grafico">' +
        ev.map(function (m) {
          return '<div class="barra-col"><div class="barra-par">' +
            '<div class="barra barra--in" style="height:' + (m.segundos ? Math.max(3, m.segundos / tope * 100) : 0) + '%" title="' +
            esc(duracion(m.segundos) + (m.ganado !== null ? " · " + eur(m.ganado) : "")) + '"></div></div><small' +
            (m.mes === mesHoy ? ' class="is-on"' : "") + ">" + esc(m.mes.slice(5) + "/" + m.mes.slice(2, 4)) + "</small></div>";
        }).join("") + "</div></div>";

      h += '<div class="tarjeta"><h3>Datos</h3><dl class="fc-dl">' +
        dt("Teléfono", p.telefono ? '<a href="tel:' + esc(tel) + '">' + esc(p.telefono) + "</a>" : "") +
        dt("Email", p.email ? '<a href="mailto:' + esc(p.email) + '">' + esc(p.email) + "</a>" : "") +
        dt("NIF", esc(p.nif)) +
        dt("Tarifa", p.tarifa_hora ? esc(eur(p.tarifa_hora)) + " / hora" : "") +
        dt("Opera en", esc([p.ciudades, p.provincia].filter(Boolean).join(" · "))) +
        dt("Horas en total", esc(duracion(d.horas.total))) +
        dt("Último parte", esc(fecha(d.horas.ultimo))) +
        (din ? dt("Ganado en total", esc(eur(din.ganado_total))) + dt("Pagado", esc(eur(din.pagado))) : "") +
        dt("Alta", esc(fecha(p.creado))) +
        "</dl>" + (p.notas ? '<div class="fc-notas-ficha">' + textoRico(p.notas) + "</div>" : "") + "</div></div>";

      // Obras.
      h += '<div class="tarjeta fc-bloque"><h3>Obras <span>' + plural(d.obras.length, "obra", "obras") + "</span></h3>" +
        (d.obras.length
          ? '<div class="tabla-scroll"><table class="fc-tabla"><thead><tr><th>Obra</th><th>Estado</th><th class="num">Horas</th>' +
            (din ? '<th class="num">Ganado</th><th class="num">Pendiente</th>' : "") +
            '<th class="num">Último parte</th></tr></thead><tbody>' +
            d.obras.map(function (o) {
              return "<tr" + (puedeVer("obras") ? ' data-ir-obra="' + o.id + '"' : "") + "><td><b>" + esc(o.titulo) + "</b>" +
                '<div class="fc-sub">' + esc([veClientes() ? o.cliente : "", o.ciudad, o.rol].filter(Boolean).join(" · ")) + "</div></td>" +
                '<td><span class="tag ' + claseEstadoObra(o.estado, res[1]) + '">' + esc(o.estado) + "</span></td>" +
                '<td class="num">' + esc(duracion(o.segundos)) + "</td>" +
                (din ? '<td class="num">' + eur(o.importe) + '</td><td class="num">' +
                       (o.pendiente > 0 ? '<span class="tag tag--amber">' + eur(o.pendiente) + "</span>" : "—") + "</td>" : "") +
                '<td class="num fc-sub">' + (esc(fecha(o.ultimo)) || "—") + "</td></tr>";
            }).join("") + "</tbody></table></div>"
          : '<div class="vacia">No ha trabajado todavía en ninguna obra.</div>') + "</div>";

      // Agenda y partes.
      h += '<div class="paneles fc-bloque">';
      if (d.citas) h += '<div class="tarjeta"><h3>Próximas citas <span>' + d.citas.proximas.length + "</span></h3>" +
        citasFicha(d.citas.proximas, true) + "</div>";
      h += '<div class="tarjeta"><h3>Últimos partes</h3>' +
        (d.partes.length
          ? '<ul class="fx-linea">' + d.partes.map(function (t) {
              return '<li class="fx-linea--parte">' + svg(ico.reloj) + "<div><b>" + esc(t.concepto || "Parte de horas") + "</b><small>" +
                esc([fecha(t.fecha), t.obra].filter(Boolean).join(" · ")) + "</small></div><span>" + esc(duracion(t.segundos)) + "</span></li>";
            }).join("") + "</ul>"
          : '<div class="vacia">Sin partes de horas.</div>') + "</div></div>";

      $("#vista").innerHTML = h;
      $("#fp-volver").addEventListener("click", function () { ir("profesionales"); });
      $("#fp-editar").addEventListener("click", function () {
        VOLVER = "ficha_profesional";
        cargarRef("profesionales").then(function () { abrirFormulario("profesionales", p); });
      });
      $$("[data-ir-obra]").forEach(function (tr) {
        tr.addEventListener("click", function () { abrirFichaObra(tr.dataset.irObra); });
      });
      ["obras", "horas-mes", "horas-anio", "ganado", "pendiente", "citas"].forEach(function (cual) {
        var b = $("#fp-m-" + cual);
        if (b) b.addEventListener("click", function () { detalleProfesional(cual, d, activas, res[1]); });
      });
    }).catch(fichaFallida("profesionales", "No se pudo abrir el profesional."));
}

// Lo que hay detrás de cada caja de la ficha del profesional: las obras
// activas, los partes del mes o del año, la mano de obra del año, lo que se
// le debe y las citas del mes. Las obras se abren desde aquí.
function detalleProfesional(cual, d, activas, estados) {
  var p = d.profesional, din = d.dinero, hoy = isoDia(new Date());
  var titulo = "", cuerpo = "", pie = "";
  function obraDe(x) {
    return x.obra_id && puedeVer("obras") ? enlaceFicha("ficha_obra", x.obra_id, esc(x.obra || "Obra"))
         : esc(x.obra || "");
  }
  function tabla(filas, fila, total) {
    return '<div class="tabla-scroll"><table class="tabla-corta"><tbody>' + filas.map(fila).join("") +
      (total !== undefined ? '<tr><td><b>Total</b></td><td style="text-align:right;white-space:nowrap"><b>' +
        total + "</b></td></tr>" : "") + "</tbody></table></div>";
  }
  function linea(texto, sub, valor) {
    return "<tr><td><b>" + texto + "</b><div style='font-size:.8rem;color:var(--muted)'>" +
           sub.filter(Boolean).join(" · ") + "</div></td>" +
           '<td style="text-align:right;white-space:nowrap"><b>' + valor + "</b></td></tr>";
  }
  function vacio(t) { return '<div class="vacia">' + t + "</div>"; }

  if (cual === "obras") {
    titulo = "Obras activas de " + p.nombre;
    cuerpo = activas.length ? tabla(activas, function (o) {
      return linea(puedeVer("obras") ? enlaceFicha("ficha_obra", o.id, esc(o.titulo)) : esc(o.titulo),
        [esc(veClientes() ? o.cliente : ""), esc(o.ciudad), esc(o.rol),
         o.ultimo ? "último parte " + esc(fecha(o.ultimo)) : ""],
        '<span class="tag ' + claseEstadoObra(o.estado, estados) + '">' + esc(o.estado) + "</span> " +
        esc(duracion(o.segundos)));
    }) : vacio("Ahora mismo no está en ninguna obra activa.");
  } else if (cual === "horas-mes" || cual === "horas-anio") {
    var delMes = cual === "horas-mes", mes = hoy.slice(0, 7);
    var partes = (d.partes_anio || []).filter(function (t) { return !delMes || String(t.fecha).indexOf(mes) === 0; });
    titulo = "Partes de horas " + (delMes ? "de este mes" : "de " + hoy.slice(0, 4)) + " · " + p.nombre;
    cuerpo = partes.length ? tabla(partes, function (t) {
      return linea(esc(t.concepto || "Parte de horas"), [esc(fecha(t.fecha)), obraDe(t)], esc(duracion(t.segundos)));
    }, esc(duracion(delMes ? d.horas.mes : d.horas.anio))) : vacio("Sin partes de horas en este periodo.");
    if (puedeVer("tiempos")) pie = '<a class="btn btn--fant" href="#tiempos?por=' + p.id + '" id="dp-ir">Ver en Partes</a>';
  } else if (cual === "ganado" && din) {
    var gan = din.ganado_detalle || [];
    titulo = "Ganado en " + hoy.slice(0, 4) + " · " + etiquetaIva() + " · " + p.nombre;
    cuerpo = gan.length ? tabla(gan, function (g) {
      return linea(esc(g.concepto), [esc(fecha(g.fecha)), obraDe(g),
        g.pagado ? '<span class="tag tag--verde">Pagado</span>' : '<span class="tag tag--amber">Sin pagar</span>'],
        eur(g.importe));
    }, eur(din.ganado_anio)) : vacio("No tiene mano de obra apuntada este año.");
    if (puedeVer("costes")) pie = '<a class="btn btn--fant" href="#costes?mano=1&mes=' + hoy.slice(0, 4) + '&profesional=' + p.id + '" id="dp-ir">Ver en Gastos</a>';
  } else if (cual === "pendiente" && din) {
    var pen = din.pendiente_detalle || [];
    titulo = "Pendiente de pagar a " + p.nombre + " · con IVA";
    cuerpo = pen.length ? tabla(pen, function (g) {
      var cat = String(g.categoria || "");
      return linea(esc(g.concepto), [esc(fecha(g.fecha)), obraDe(g),
        esc(cat.charAt(0).toUpperCase() + cat.slice(1))], eur(g.importe));
    }, eur(din.pendiente)) : vacio("No se le debe nada.");
    if (puedeVer("costes")) pie = '<a class="btn btn--fant" href="#costes?pagado=0&profesional=' + p.id + '" id="dp-ir">Ver en Gastos</a>';
  } else if (cual === "citas" && d.citas) {
    titulo = "Citas de este mes · " + p.nombre;
    cuerpo = citasFicha(d.citas.mes_lista || [], true);
    if (puedeVer("agenda")) pie = '<a class="btn btn--fant" href="#agenda" id="dp-ir">Ver en Agenda</a>';
  } else {
    return;
  }

  modal(titulo, cuerpo, pie + '<button class="btn btn--amber" id="dp-cerrar">Cerrar</button>', true);
  $("#dp-cerrar").addEventListener("click", cerrarModal);
  if ($("#dp-ir")) $("#dp-ir").addEventListener("click", cerrarModal);
  activarEnlacesFicha($("#modal"));
  $$("#modal [data-ficha]").forEach(function (a) { a.addEventListener("click", cerrarModal); });
}

/* ── Notas ────────────────────────────────────────────────────────────── */
// Obra por la que se está filtrando: "" todas, "sin" las que no son de
// ninguna, o el id de una obra. Se conserva al guardar una nota, y el botón
// «Notas» de la lista de obras entra ya con la suya puesta.
var NOTAS_OBRA = "";

function notasDeObra(obraId) {
  NOTAS_OBRA = String(obraId);
  ir("notas");
}

function verNotas() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nueva nota</button>";
  $("#btn-nuevo").addEventListener("click", function () {
    // Con una obra elegida en el filtro, la nota nueva ya va a esa obra.
    var obra = NOTAS_OBRA && NOTAS_OBRA !== "sin" ? Number(NOTAS_OBRA) : null;
    abrirFormulario("notas", null, obra ? { obra_id: obra } : null);
  });

  Promise.all([api("/api/admin/notas"), cargarRef("obras"), cargarRef("clientes")].concat(esAdmin() ? [cargarRef("equipo")] : []))
    .then(function (res) {
      var notas = res[0];
      // En el filtro solo salen las obras que tienen notas, más la elegida.
      var conNotas = {};
      notas.forEach(function (n) { if (n.obra_id) conNotas[n.obra_id] = (conNotas[n.obra_id] || 0) + 1; });
      var obras = (cache.obras || []).filter(function (o) {
        return conNotas[o.id] || String(o.id) === NOTAS_OBRA;
      });
      var sinObra = notas.filter(function (n) { return !n.obra_id; }).length;
      if (NOTAS_OBRA && NOTAS_OBRA !== "sin" && !obras.length) NOTAS_OBRA = "";

      $("#vista").innerHTML =
        '<div class="herr">' +
          '<select id="notas-obra" aria-label="Obra">' +
            '<option value="">Todas las notas (' + notas.length + ")</option>" +
            '<option value="sin"' + (NOTAS_OBRA === "sin" ? " selected" : "") + ">Sin obra (" + sinObra + ")</option>" +
            obras.map(function (o) {
              return '<option value="' + o.id + '"' + (String(o.id) === NOTAS_OBRA ? " selected" : "") + ">" +
                     esc(o.titulo) + " (" + (conNotas[o.id] || 0) + ")</option>";
            }).join("") +
          "</select>" +
          '<input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar en las notas…">' +
        "</div>" +
        '<div class="notas" id="notas-lista"></div>';

      function pintar() {
        actualizarUrl({ obra: NOTAS_OBRA });
        var q = llano($("#buscar").value);
        var filas = notas.filter(function (n) {
          if (NOTAS_OBRA === "sin" && n.obra_id) return false;
          if (NOTAS_OBRA && NOTAS_OBRA !== "sin" && String(n.obra_id) !== NOTAS_OBRA) return false;
          return !q || [n.titulo, n.contenido, nombreDe("obras", n.obra_id)].some(function (x) {
            return llano(x).indexOf(q) >= 0;
          });
        });
        var caja = $("#notas-lista");
        if (!filas.length) {
          caja.innerHTML = '<div class="tabla-caja"><div class="vacia">' +
            (notas.length ? "No hay notas con este filtro." : "Todavía no hay notas. Pulsa «Nueva nota».") +
            "</div></div>";
          return;
        }
        caja.innerHTML = filas.map(function (n) {
          return '<button type="button" class="nota" data-nota="' + n.id + '">' +
            '<span class="nota__cab">' +
              (n.obra_id ? '<span class="tag tag--azul">' + esc(nombreDe("obras", n.obra_id)) + "</span>"
                         : n.cliente_id ? '<span class="tag">' + esc(nombreDe("clientes", n.cliente_id)) + "</span>"
                         : '<span class="tag">Sin obra</span>') +
              "<small>" + esc(fecha(n.actualizado || n.creado)) +
              (esAdmin() && n.usuario_id ? " · " + esc(nombreDe("equipo", n.usuario_id)) : "") + "</small>" +
            "</span>" +
            (n.titulo ? "<b>" + esc(n.titulo) + "</b>" : "") +
            '<span class="nota__txt">' + textoRico(n.contenido) + "</span>" +
            miniaturasNota(n) + archivosNota(n) + "</button>";
        }).join("");
        pintarFotos(caja);
        $$("[data-nota]", caja).forEach(function (b) {
          b.addEventListener("click", function () {
            abrirFormulario("notas", notas.filter(function (x) { return String(x.id) === b.dataset.nota; })[0]);
          });
        });
      }
      pintar();
      $("#notas-obra").addEventListener("change", function () { NOTAS_OBRA = this.value; pintar(); });
      $("#buscar").addEventListener("input", pintar);
    }).catch(error);
}

/* ── Visitas: notas y fotos de la toma de datos ───────────────────────── */
// Las fotos piden sesión, así que no valen como src de un <img>: se bajan con
// el token y se enseñan desde un blob. Se guardan las URL ya hechas para no
// bajar dos veces la misma miniatura al repintar la lista.
var FOTOS = {};
// `padre` es de quién es la foto: "visitas/5" o "notas/3".
function urlFoto(padre, foto, mini) {
  var clave = padre + "/" + foto + (mini ? "/m" : "");
  if (FOTOS[clave]) return FOTOS[clave];
  FOTOS[clave] = fetch(API + "/api/admin/" + padre + "/fotos/" + foto + (mini ? "?mini=1" : ""),
                       { headers: { Authorization: "Bearer " + token } })
    .then(function (r) {
      if (!r.ok) throw new Error("No se ha podido cargar la foto");
      return r.blob();
    })
    .then(function (b) { return URL.createObjectURL(b); })
    .catch(function (e) { delete FOTOS[clave]; throw e; });
  return FOTOS[clave];
}
// Rellena los <img data-foto="visitas/5/12[/m]"> que haya dentro de `caja`.
function pintarFotos(caja) {
  $$("img[data-foto]", caja).forEach(function (img) {
    var p = img.dataset.foto.split("/"), mini = p[p.length - 1] === "m";
    if (mini) p.pop();
    var foto = p.pop();
    urlFoto(p.join("/"), foto, mini).then(function (u) { img.src = u; })
      .catch(function () { img.alt = "No se ha podido cargar"; img.classList.add("is-rota"); });
  });
}

// La foto del móvil pesa varios megas y no hace falta: se reduce aquí, antes
// de subirla. 1600 px de lado dan para ver una grieta o leer una etiqueta, y
// cada foto queda por debajo del mega que deja pasar Nginx por petición.
var FOTO_LADO = 1600, FOTO_MAX = 850000, MINI_LADO = 360;
function lienzo(img, lado) {
  var w = img.width, h = img.height, k = Math.min(1, lado / Math.max(w, h));
  var c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function cargarImagen(file) {
  // createImageBitmap endereza la foto según su EXIF. Si el navegador no lo
  // tiene, un <img>, que los navegadores de hoy también enderezan al pintar.
  if (window.createImageBitmap) {
    return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () {
      return cargarConImg(file);
    });
  }
  return cargarConImg(file);
}
function cargarConImg(file) {
  return new Promise(function (ok, ko) {
    var u = URL.createObjectURL(file), img = new Image();
    img.onload = function () { URL.revokeObjectURL(u); ok(img); };
    img.onerror = function () {
      URL.revokeObjectURL(u);
      ko(new Error("«" + file.name + "» no es una imagen que se pueda abrir"));
    };
    img.src = u;
  });
}
function reducirFoto(file) {
  return cargarImagen(file).then(function (img) {
    var lado = FOTO_LADO, calidad = 0.82, datos;
    // Si aun así pesa demasiado (fotos con mucho detalle), se baja la calidad y
    // luego el tamaño hasta que quepa.
    for (var i = 0; i < 8; i++) {
      datos = lienzo(img, lado).toDataURL("image/jpeg", calidad);
      if (datos.length <= FOTO_MAX) break;
      if (calidad > 0.6) calidad -= 0.1; else lado = Math.round(lado * 0.8);
    }
    return { imagen: datos, miniatura: lienzo(img, MINI_LADO).toDataURL("image/jpeg", 0.7) };
  });
}

// Visor a pantalla completa. Escape lo cierra a él y no a la ficha de debajo.
function verFotoGrande(padre, foto) {
  var capa = document.createElement("div");
  capa.className = "visor";
  capa.innerHTML = '<button class="visor__x" aria-label="Cerrar">&times;</button>' +
                   '<div class="vacia">Cargando…</div>';
  document.body.appendChild(capa);
  function cerrar() { capa.remove(); window.removeEventListener("keydown", tecla, true); }
  function tecla(e) { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }
  window.addEventListener("keydown", tecla, true);
  capa.addEventListener("click", cerrar);
  urlFoto(padre, foto, false).then(function (u) {
    capa.innerHTML = '<button class="visor__x" aria-label="Cerrar">&times;</button><img alt="" src="' + u + '">';
  }).catch(function (e) { cerrar(); avisar(e.message, "err"); });
}

function miniaturasNota(n) {
  var fotos = n.fotos || [];
  if (!fotos.length) return "";
  return '<span class="nota__fotos">' + fotos.slice(0, 3).map(function (f) {
    return '<img alt="" data-foto="notas/' + n.id + "/" + f + '/m">';
  }).join("") + (fotos.length > 3 ? "<em>+" + (fotos.length - 3) + "</em>" : "") + "</span>";
}
function archivosNota(n) {
  var a = n.archivos || [];
  if (!a.length) return "";
  return '<span class="nota__archivos">' + svg(ico.clip) +
    esc(a.length === 1 ? a[0].nombre : a.length + " archivos") + "</span>";
}

// Galería de un formulario: las fotos que ya tiene y las nuevas, que se
// preparan (reducidas) al elegirlas y se suben al guardar, cuando ya se sabe
// el id de lo que se está guardando. Las que ya estaban se borran al momento.
function galeriaFotos(o) {
  var existentes = (o.existentes || []).slice(), nuevas = [];
  function pintar() {
    var caja = $(o.caja);
    if (!caja) return;
    caja.innerHTML = existentes.map(function (f) {
      return '<div class="foto"><button type="button" class="foto__ver" data-ver="' + f + '" title="Ver en grande">' +
        '<img alt="" data-foto="' + o.padre() + "/" + f + '/m"></button>' +
        (o.fijas ? "" : '<button type="button" class="foto__x" data-quitar="' + f + '" title="Borrar la imagen">&times;</button>') +
        "</div>";
    }).join("") + nuevas.map(function (f, i) {
      return '<div class="foto foto--nueva"><img alt="" src="' + f.miniatura + '">' +
        '<span class="foto__marca">Sin subir</span>' +
        '<button type="button" class="foto__x" data-descartar="' + i + '" title="Quitar">&times;</button></div>';
    }).join("") || '<div class="fotos__vacia">Sin imágenes.</div>';
    pintarFotos(caja);
    $$("[data-ver]", caja).forEach(function (b) {
      b.addEventListener("click", function () { verFotoGrande(o.padre(), b.dataset.ver); });
    });
    $$("[data-descartar]", caja).forEach(function (b) {
      b.addEventListener("click", function () { nuevas.splice(Number(b.dataset.descartar), 1); pintar(); });
    });
    $$("[data-quitar]", caja).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("¿Borrar esta imagen? No se puede deshacer.")) return;
        b.disabled = true;
        api("/api/admin/" + o.padre() + "/fotos/" + b.dataset.quitar, { metodo: "DELETE" })
          .then(function () {
            existentes = existentes.filter(function (f) { return String(f) !== b.dataset.quitar; });
            pintar();
          })
          .catch(function (e) { b.disabled = false; avisar(e.message, "err"); });
      });
    });
  }
  function elegidas(input) {
    var files = Array.prototype.slice.call(input.files || []);
    input.value = "";
    if (!files.length) return;
    var btn = $(o.guardar);
    btn.disabled = true; btn.textContent = "Preparando imágenes…";
    files.reduce(function (cadena, file) {
      return cadena.then(function () {
        return reducirFoto(file).then(function (f) { nuevas.push(f); pintar(); })
          .catch(function (e) { avisar(e.message, "err"); });
      });
    }, Promise.resolve()).then(function () { btn.disabled = false; btn.textContent = "Guardar"; });
  }
  $$(o.entradas).forEach(function (inp) { inp.addEventListener("change", function () { elegidas(this); }); });
  pintar();
  return {
    pendientes: function () { return nuevas.length; },
    // Sube las nuevas de una en una; si una falla, las que quedan siguen ahí
    // para volver a intentarlo.
    subir: function () {
      var btn = $(o.guardar), total = nuevas.length, n = 0;
      return nuevas.slice().reduce(function (cadena, f) {
        return cadena.then(function () {
          n++;
          if (btn) btn.textContent = "Subiendo imagen " + n + " de " + total + "…";
          return api("/api/admin/" + o.padre() + "/fotos", { metodo: "POST", datos: f })
            .then(function (r) { nuevas.splice(nuevas.indexOf(f), 1); existentes.push(r.id); });
        });
      }, Promise.resolve());
    }
  };
}

// Archivos adjuntos (PDF, Word, Excel…). Van por trozos porque el servidor no
// deja pasar más de un mega por petición: se abre la subida, se manda cada
// trozo y se cierra, y el servidor comprueba que ha llegado entero.
var EXT_ARCHIVO = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "txt", "csv"];
var MAX_ARCHIVO = 20 * 1024 * 1024;

function tamanoLegible(b) {
  return b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + " KB" : (b / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
}
function trozoBase64(blob) {
  return new Promise(function (ok, ko) {
    var r = new FileReader();
    r.onload = function () { ok(String(r.result).split(",")[1] || ""); };
    r.onerror = function () { ko(new Error("No se ha podido leer el archivo")); };
    r.readAsDataURL(blob);
  });
}
// Se baja con la sesión (un enlace normal no la lleva) y se guarda con su nombre.
function descargarAdjunto(ruta, nombre) {
  fetch(API + "/api/admin/" + ruta, { headers: { Authorization: "Bearer " + token } })
    .then(function (r) { if (!r.ok) throw new Error("No se ha podido descargar"); return r.blob(); })
    .then(function (b) {
      var u = URL.createObjectURL(b), a = document.createElement("a");
      a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    })
    .catch(function (e) { avisar(e.message, "err"); });
}

function listaArchivos(o) {
  var existentes = (o.existentes || []).slice(), nuevos = [];
  function pintar() {
    var caja = $(o.caja);
    if (!caja) return;
    caja.innerHTML = existentes.map(function (a) {
      return '<div class="adjunto"><button type="button" class="adjunto__nombre" data-bajar="' + a.id + '" title="Descargar">' +
        svg(ico.clip) + "<span>" + esc(a.nombre) + "</span><small>" + tamanoLegible(a.tamano) + "</small></button>" +
        (o.fijas ? "" : '<button type="button" class="adjunto__x" data-quitar="' + a.id + '" title="Borrar el archivo">&times;</button>') +
        "</div>";
    }).join("") + nuevos.map(function (f, i) {
      return '<div class="adjunto adjunto--nuevo"><span class="adjunto__nombre">' + svg(ico.clip) +
        "<span>" + esc(f.name) + "</span><small>" + tamanoLegible(f.size) + " · sin subir</small></span>" +
        '<button type="button" class="adjunto__x" data-descartar="' + i + '" title="Quitar">&times;</button></div>';
    }).join("");
    $$("[data-bajar]", caja).forEach(function (b) {
      b.addEventListener("click", function () {
        var a = existentes.filter(function (x) { return String(x.id) === b.dataset.bajar; })[0];
        descargarAdjunto(o.padre() + "/archivos/" + a.id, a.nombre);
      });
    });
    $$("[data-descartar]", caja).forEach(function (b) {
      b.addEventListener("click", function () { nuevos.splice(Number(b.dataset.descartar), 1); pintar(); });
    });
    $$("[data-quitar]", caja).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("¿Borrar este archivo? No se puede deshacer.")) return;
        b.disabled = true;
        api("/api/admin/" + o.padre() + "/archivos/" + b.dataset.quitar, { metodo: "DELETE" })
          .then(function () {
            existentes = existentes.filter(function (a) { return String(a.id) !== b.dataset.quitar; });
            pintar();
          })
          .catch(function (e) { b.disabled = false; avisar(e.message, "err"); });
      });
    });
  }
  $$(o.entradas).forEach(function (inp) {
    inp.addEventListener("change", function () {
      Array.prototype.slice.call(inp.files || []).forEach(function (f) {
        var ext = String(f.name.split(".").pop()).toLowerCase();
        if (EXT_ARCHIVO.indexOf(ext) < 0) return avisar("«" + f.name + "»: solo PDF, Word, Excel, PowerPoint, OpenDocument, TXT o CSV", "err");
        if (f.size > MAX_ARCHIVO) return avisar("«" + f.name + "» pasa de 20 MB", "err");
        if (!f.size) return avisar("«" + f.name + "» está vacío", "err");
        nuevos.push(f);
      });
      inp.value = "";
      pintar();
    });
  });
  pintar();

  function subirUno(f) {
    var btn = $(o.guardar), base = "/api/admin/" + o.padre() + "/archivos";
    return api(base, { metodo: "POST", datos: { nombre: f.name, tamano: f.size } }).then(function (a) {
      var trozos = Math.ceil(f.size / a.trozo), i = 0;
      function siguiente() {
        if (i >= trozos) return api(base + "/" + a.id + "/fin", { metodo: "POST" });
        if (btn) btn.textContent = "Subiendo «" + f.name + "» " + Math.round(i / trozos * 100) + " %…";
        return trozoBase64(f.slice(i * a.trozo, (i + 1) * a.trozo)).then(function (b64) {
          return api(base + "/" + a.id + "/trozos/" + i, { metodo: "PUT", datos: { datos: b64 } });
        }).then(function () { i++; return siguiente(); });
      }
      return siguiente();
    });
  }
  return {
    pendientes: function () { return nuevos.length; },
    subir: function () {
      return nuevos.slice().reduce(function (cadena, f) {
        return cadena.then(function () {
          return subirUno(f).then(function (r) { nuevos.splice(nuevos.indexOf(f), 1); existentes.push(r); });
        });
      }, Promise.resolve());
    }
  };
}

function tituloVisita(v) { return v.titulo || "Visita"; }
// «Ana Pérez», o «Inmobiliaria X → para Ana Pérez» si la casa es de otro.
function clientesVisita(v) {
  return (v.cliente || "sin cliente") + (v.cliente_final ? " → para " + v.cliente_final : "");
}
function etiquetaVisita(v) {
  return fecha(v.fecha) + " · " + tituloVisita(v) + (v.cliente ? " · " + clientesVisita(v) : "") +
         (v.n_fotos ? " · " + v.n_fotos + " foto" + (v.n_fotos === 1 ? "" : "s") : "");
}
function chipsPresupuestos(lista) {
  return (lista || []).map(function (p) {
    var clase = p.estado === "cancelado" ? "tag--rojo"
              : (p.estado === "aceptado" || p.estado === "firmado") ? "tag--verde" : "tag--amber";
    return '<span class="tag ' + clase + '">' + esc(p.numero || "#" + p.id) + "</span>";
  }).join(" ");
}

/* ── Flujo de trabajo: solicitud → (visita) → presupuesto → obra → factura ─
   Desde el 2026-12-08 todo empieza en una solicitud (de la web, por teléfono,
   WhatsApp… ver Procedencias) y la visita es opcional: de la solicitud sale
   una visita o directamente un presupuesto. Lo de debajo es la regla anterior. 
   Es siempre el mismo y siempre en este orden (pedido el 2026-12-05): no hay
   presupuesto sin visita, ni obra sin presupuesto, ni factura sin obra. Las
   cuatro listas cuelgan de una sola entrada del menú, «Trabajos», que además
   enseña cada trabajo con el paso en el que está. El servidor exige el orden
   al crear; lo de antes de la regla se queda como estaba. */
var PASOS = [
  { k: "solicitudes", n: 1, txt: "Solicitud" },
  { k: "visitas", n: 2, txt: "Visita" },
  { k: "presupuestos", n: 3, txt: "Presupuesto" },
  { k: "obras", n: 4, txt: "Obra" },
  { k: "facturas", n: 5, txt: "Factura" }
];
function clienteObra(o) {
  return o && o.cliente_id && veClientes() && cache.clientes ? nombreDe("clientes", o.cliente_id) : "";
}
function pasoDe(k) { return PASOS.filter(function (p) { return p.k === k; })[0] || null; }

// La barra 1-2-3-4 de arriba de cada lista del flujo: dónde estás y qué
// tiene que haber antes. Cada paso lleva a su lista.
function pintarFlujo(k) {
  var caja = $("#flujo");
  if (!caja) return;
  var actual = pasoDe(k);
  if (!actual && k !== "trabajos") { caja.innerHTML = ""; caja.hidden = true; return; }
  var REGLA = {
    solicitudes: "Todo trabajo empieza con una solicitud: de la web, por teléfono, WhatsApp… De ella sale una visita o directamente un presupuesto.",
    visitas: "Una visita (toma de datos, notas y fotos) sale siempre de una solicitud. Si no hace falta, se pasa directo al presupuesto.",
    presupuestos: "Un presupuesto sale de una visita o directamente de una solicitud.",
    obras: "Una obra sale siempre de un presupuesto.",
    facturas: "Una factura sale siempre de una obra.",
    trabajos: "Cada trabajo, con el paso en el que está. Se avanza en orden: solicitud, visita (si hace falta), presupuesto, obra y factura."
  };
  caja.hidden = false;
  caja.innerHTML = '<ol class="flujo">' + PASOS.map(function (p) {
    var cls = actual ? (p.n < actual.n ? "is-hecho" : p.n === actual.n ? "is-on" : "") : "";
    return '<li class="' + cls + '"><a href="#' + p.k + '" data-vista="' + p.k + '">' +
      "<b>" + p.n + "</b><span>" + esc(p.txt) + "</span></a></li>";
  }).join("") + "</ol>" +
  '<p class="flujo__regla">' + esc(REGLA[k]) + "</p>";
  $$("[data-vista]", caja).forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      ir(a.dataset.vista);
    });
  });
}

// Elegir de qué paso anterior sale lo nuevo. Sin eso no se crea nada: es la
// forma de que el orden se cumpla también desde las listas sueltas.
function elegirOrigen(titulo, explica, filas, vacio, alElegir) {
  if (!filas.length) {
    modal(titulo, '<p style="color:var(--muted)">' + vacio + "</p>",
      '<button class="btn btn--amber" id="eo-ok">Entendido</button>');
    $("#eo-ok").addEventListener("click", cerrarModal);
    return;
  }
  modal(titulo,
    '<p style="color:var(--muted);margin-top:0">' + explica + "</p>" +
    '<div class="campo"><input type="search" id="eo-buscar" placeholder="Buscar…" aria-label="Buscar"></div>' +
    '<div class="eo-lista" id="eo-lista"></div>',
    '<button class="btn btn--fant" id="eo-no">Cancelar</button>');
  $("#eo-no").addEventListener("click", cerrarModal);
  function pintar(q) {
    q = llano(q);
    var vis = filas.filter(function (f) { return !q || llano(f.txt + " " + (f.sub || "")).indexOf(q) >= 0; });
    $("#eo-lista").innerHTML = vis.length ? vis.map(function (f) {
      return '<button type="button" class="eo-item" data-i="' + filas.indexOf(f) + '"><b>' + esc(f.txt) + "</b>" +
        (f.sub ? "<small>" + esc(f.sub) + "</small>" : "") + "</button>";
    }).join("") : '<div class="vacia">Nada coincide.</div>';
    $$("[data-i]", $("#eo-lista")).forEach(function (b) {
      b.addEventListener("click", function () { cerrarModal(); alElegir(filas[Number(b.dataset.i)].fila); });
    });
  }
  pintar("");
  $("#eo-buscar").addEventListener("input", function () { pintar(this.value); });
}

// Lo que sale de una solicitud va a nombre de un cliente: si aún no lo tiene,
// se le da de alta (o se enlaza con el que encaje) antes de seguir.
function clienteDeSolicitud(s) {
  if (s.cliente_id) return Promise.resolve(s.cliente_id);
  return api("/api/admin/solicitudes/" + s.id + "/convertir", { metodo: "POST" }).then(function (r) {
    invalidar();
    avisar(r.creado ? "Cliente creado: " + nombreCliente(r.cliente)
                    : "Solicitud enlazada con el cliente " + nombreCliente(r.cliente));
    return r.cliente.id;
  });
}
// Las notas de la solicitud, de solo lectura, en la ficha de la obra cuando su
// presupuesto no tiene notas internas. En el presupuesto van a «Notas
// internas», que no salen en el PDF.
// Lo apuntado en una solicitud, en texto: sus notas y el mensaje que trajo.
function textoDeSolicitud(s) {
  if (!s) return "";
  return [String(s.notas || "").trim(),
          String(s.mensaje || "").trim() ? "Mensaje: " + String(s.mensaje).trim() : ""]
    .filter(Boolean).join("\n\n");
}
// Lo que lleva el presupuesto que sale de una visita: lo de la solicitud y lo
// que se apuntó en la visita. La visita ya suele traer copiado lo de la
// solicitud (se rellena al crearla), así que no se repite lo que ya está.
function textoDeVisita(so, vi) {
  var vn = String((vi && vi.notas) || "").trim();
  var partes = [];
  if (so) {
    var sn = String(so.notas || "").trim(), sm = String(so.mensaje || "").trim();
    if (sn && vn.indexOf(sn) < 0) partes.push(sn);
    if (sm && vn.indexOf(sm) < 0) partes.push("Mensaje: " + sm);
  }
  if (vn) partes.push(partes.length ? "Visita: " + vn : vn);
  return partes.join("\n\n");
}
function notasDeSolicitud(s) {
  if (!s) return "";
  var partes = [];
  if (String(s.notas || "").trim()) partes.push(esc(s.notas));
  if (String(s.mensaje || "").trim()) partes.push("<i>Mensaje:</i> " + esc(s.mensaje));
  if (!partes.length) return "";
  return '<div class="campo"><label>Notas de la solicitud</label>' +
    '<div style="white-space:pre-wrap;padding:10px 12px;border:1px dashed var(--line-2);' +
    'border-radius:8px;color:var(--muted);font-size:.88rem;line-height:1.5">' +
    partes.join("<br><br>") + "</div>" +
    '<small style="color:var(--muted-2);font-size:.79rem">Solo para ti: no salen en el PDF. ' +
    "Se cambian en la solicitud.</small></div>";
}
function etiquetaSolicitud(s) {
  return fecha(s.creado) + " · " + (s.nombre || "") + (s.servicio ? " · " + s.servicio : "") +
         (s.procedencia ? " · " + s.procedencia : "");
}
// 2 · Visita: de una solicitud. Se rellena con su cliente, lo que pide y sus
// notas (las que se apuntaron en la solicitud y el mensaje del cliente).
function visitaDeSolicitud(s) {
  clienteDeSolicitud(s).then(function (cid) {
    abrirVisita(null, { cliente_id: cid, cliente_final_id: s.cliente_final_id || null, solicitud_id: s.id,
                        titulo: s.servicio || null, notas: textoDeSolicitud(s) || null });
  }).catch(error);
}
// 3 · Presupuesto directo de una solicitud, sin visita.
function presupuestoDeSolicitud(s) {
  clienteDeSolicitud(s).then(function (cid) {
    editarDocumento("presupuestos", null, { cliente_id: cid, cliente_final_id: s.cliente_final_id || null,
                                            solicitud_id: s.id });
  }).catch(error);
}
// Las solicitudes que pueden dar trabajo (de ese cliente, si se viene de su
// ficha): primero las pendientes.
function solicitudesAbiertas(clienteId) {
  return api("/api/admin/solicitudes").then(function (sols) {
    return sols.filter(function (x) {
      return x.estado !== "descartada" && (!clienteId || String(x.cliente_id) === String(clienteId));
    }).sort(function (a, b) {
      return (a.estado === "pendiente" ? 0 : 1) - (b.estado === "pendiente" ? 0 : 1) ||
             String(b.creado).localeCompare(String(a.creado));
    });
  });
}
function nuevaVisita(clienteId) {
  solicitudesAbiertas(clienteId).then(function (sols) {
    elegirOrigen("Nueva visita: ¿de qué solicitud?",
      "Una visita sale siempre de una solicitud. Elige la solicitud y se rellena con su cliente y lo que pide.",
      sols.map(function (x) { return { fila: x, txt: (x.nombre || "") + (x.servicio ? " · " + x.servicio : ""),
                                       sub: fecha(x.creado) + (x.procedencia ? " · " + x.procedencia : "") + " · " + x.estado }; }),
      "No hay ninguna solicitud" + (clienteId ? " de este cliente" : "") +
        ". Primero apunta la solicitud (Trabajos › 1 · Solicitud) y desde ella la visita.",
      visitaDeSolicitud);
  }).catch(error);
}

// 3 · Presupuesto: de una visita o directamente de una solicitud (de ese
// cliente, si viene de su ficha).
function nuevoPresupuesto(clienteId) {
  Promise.all([
    puedeVer("visitas") ? api("/api/admin/visitas") : Promise.resolve([]),
    puedeVer("solicitudes") || puedeVer("presupuestos") ? solicitudesAbiertas(clienteId).catch(function () { return []; })
                                                       : Promise.resolve([])
  ]).then(function (res) {
    var visitas = res[0], sols = res[1];
    if (clienteId) visitas = visitas.filter(function (v) {
      return String(v.cliente_id) === String(clienteId) || String(v.cliente_final_id) === String(clienteId);
    });
    // Primero las que aún no tienen presupuesto, que son las que esperan.
    visitas = visitas.slice().sort(function (a, b) {
      return (a.presupuestos.length ? 1 : 0) - (b.presupuestos.length ? 1 : 0);
    });
    var filas = visitas.map(function (v) {
      return { fila: { v: v }, txt: "Visita · " + tituloVisita(v) + " · " + clientesVisita(v),
               sub: fecha(v.fecha) + (v.presupuestos.length ? " · ya tiene " + plural(v.presupuestos.length, "presupuesto", "presupuestos") : " · sin presupuesto") };
    }).concat(sols.map(function (x) {
      return { fila: { s: x }, txt: "Solicitud · " + (x.nombre || "") + (x.servicio ? " · " + x.servicio : ""),
               sub: fecha(x.creado) + (x.procedencia ? " · " + x.procedencia : "") + " · presupuesto directo, sin visita" };
    }));
    elegirOrigen("Nuevo presupuesto: ¿de dónde sale?",
      "Un presupuesto sale de una visita o directamente de una solicitud. Elige y se rellena con su cliente.",
      filas,
      "No hay ninguna solicitud ni visita" + (clienteId ? " de este cliente" : "") +
        ". Primero apunta la solicitud (Trabajos › 1 · Solicitud).",
      function (f) {
        if (f.s) { presupuestoDeSolicitud(f.s); return; }
        var v = f.v;
        editarDocumento("presupuestos", null, { cliente_id: v.cliente_id,
          cliente_final_id: v.cliente_final_id || null, visita_id: v.id, solicitud_id: v.solicitud_id || null });
      });
  }).catch(error);
}

// 4 · Obra: de un presupuesto que aún no la tiene.
function nuevaObra() {
  invalidar();
  cargarRef("documentos/presupuestos").then(function (presus) {
    var libres = presus.filter(function (p) { return p.estado !== "cancelado" && !p.obra_id; });
    elegirOrigen("Nueva obra: ¿de qué presupuesto?",
      "Una obra sale siempre de un presupuesto. Solo se ofrecen los que aún no tienen obra.",
      libres.map(function (p) {
        return { fila: p, txt: (p.numero || "#" + p.id) + " · " + (p.cliente || "sin cliente"),
                 sub: fecha(p.fecha) + " · " + p.estado + " · " + eur(p.total) };
      }),
      "No hay presupuestos sin obra. Primero haz el presupuesto (Trabajos › 3 · Presupuesto).",
      obraParaPresupuesto);
  }).catch(error);
}
// Un presupuesto que acaba de pasar a aceptado abre el formulario de su obra
// (pedido el 2026-12-16), salvo que ya tenga una. Solo al pasar: volver a
// guardar uno que ya estaba aceptado no la vuelve a ofrecer. Si el trabajo ya
// tiene obra, se pregunta si es la misma (obraParaPresupuesto).
function obraSiAceptado(antes, p) {
  if (!p || p.estado !== "aceptado" || antes === "aceptado" || !puedeVer("obras") || (p.obra_id && Number(p.en_obra))) return;
  cargarRef("obras").then(function (obras) {
    var ya = (obras || []).some(function (o) { return String(o.presupuesto_id) === String(p.id); });
    if (ya) return;
    avisar("Presupuesto aceptado: ahora, su obra");
    obraParaPresupuesto(p);
  }).catch(error);
}
// La obra de un presupuesto. Si de la misma solicitud o visita ya hay una (se
// empezó con otro presupuesto y el cliente acepta después este), se pregunta si
// es la misma: entonces la obra cambia de presupuesto y conserva sus gastos,
// partes, citas y notas. Si no hay ninguna, se crea.
function obraParaPresupuesto(p) {
  Promise.all([cargarRef("obras"), api("/api/admin/documentos/presupuestos")]).then(function (res) {
    var mismos = res[1].filter(function (x) {
      return x.id !== p.id && ((p.solicitud_id && x.solicitud_id === p.solicitud_id) ||
                               (p.visita_id && x.visita_id === p.visita_id));
    });
    var obras = res[0].filter(function (o) {
      return o.presupuesto_id !== p.id && (o.id === p.obra_id || mismos.some(function (x) {
        return x.obra_id === o.id || o.presupuesto_id === x.id;
      }));
    });
    if (!obras.length) { obraDePresupuesto(p); return; }
    var filas = obras.map(function (o) {
      var viejo = res[1].filter(function (x) { return x.id === o.presupuesto_id; })[0];
      return { fila: { o: o, viejo: viejo }, txt: "La misma obra: " + o.titulo,
               sub: (viejo ? "Ahora tiene el " + (viejo.numero || "#" + viejo.id) + " (" + viejo.estado + ", " + eur(viejo.total) + "). " : "") +
                    "Pasa a tener este y conserva sus gastos, partes y notas." };
    });
    obras.forEach(function (o) {
      filas.push({ fila: { o: o, suma: true }, txt: "Se suma a esa obra: " + o.titulo,
                   sub: "La obra lleva los dos presupuestos y su importe es la suma (una ampliación)." });
    });
    // Ya enlazado con esa obra: no hace falta otra.
    filas.push(p.obra_id ? { fila: null, txt: "Dejarlo como está", sub: "La obra sigue con el presupuesto que tiene." }
                         : { fila: { nueva: true }, txt: "Es otra obra: crear una nueva", sub: "La que ya hay se queda como está." });
    var volver = VOLVER;
    elegirOrigen("¿Qué obra es la del " + (p.numero || "presupuesto #" + p.id) + "?",
      "De este trabajo ya hay " + plural(obras.length, "obra", "obras") + ". Este presupuesto es de " + eur(p.total) + ".",
      filas, "", function (f) {
        if (!f) return;
        VOLVER = volver;
        if (f.nueva) obraDePresupuesto(p);
        else if (f.suma) sumarPresupuestoAObra(f.o, p, res[1]);
        else cambiarPresupuestoDeObra(f.o, f.viejo, p);
      });
  }).catch(error);
}
function sumarPresupuestoAObra(o, p, presus) {
  var van = presus.filter(function (x) {
    return x.id === o.presupuesto_id || (x.obra_id === o.id && Number(x.en_obra) && x.estado !== "cancelado");
  });
  var datos = { ids: van.concat([p]).map(function (x) { return x.id; }) };
  var suma = function (ps) { return ps.reduce(function (t, x) { return t + (Number(x.total) || 0); }, 0); };
  var principal = van.filter(function (x) { return x.id === o.presupuesto_id; })[0];
  if (principal) {
    var titulo = tituloConOtroPresupuesto(o.titulo,
      [tituloDePresupuesto(Object.assign({}, principal, { total: suma(van) })), tituloDePresupuesto(principal)],
      Object.assign({}, principal, { total: suma(van.concat([p])) }));
    if (titulo) datos.titulo = titulo;
  }
  api("/api/admin/obras/" + o.id + "/presupuestos", { metodo: "PUT", datos: datos }).then(function () {
    invalidar();
    avisar("El " + (p.numero || "presupuesto #" + p.id) + " se ha sumado a la obra");
    abrirFichaObra(o.id);
  }).catch(error);
}
function cambiarPresupuestoDeObra(o, viejo, p) {
  var datos = { presupuesto_id: p.id };
  // Si la obra se llama como su presupuesto, pasa a llamarse como el nuevo.
  var titulo = viejo && tituloConOtroPresupuesto(o.titulo, [tituloDePresupuesto(viejo)], p);
  if (titulo) datos.titulo = titulo;
  api("/api/admin/obras/" + o.id, { metodo: "PUT", datos: datos }).then(function () {
    invalidar();
    avisar("La obra tiene ahora el presupuesto " + (p.numero || "#" + p.id));
    abrirFichaObra(o.id);
  }).catch(error);
}
function tituloDePresupuesto(p) {
  var c = (cache.clientes || []).filter(function (x) { return x.id === p.cliente_id; })[0];
  return [p.numero || "#" + p.id, p.cliente || nombreCliente(c), eur(p.total || 0)].filter(Boolean).join(" · ");
}
// La obra se llama por defecto como su presupuesto en los desplegables:
// número · cliente · precio («P-2026-107 · Velvet International · 1.234,56 €»,
// pedido el 2026-12-16). Va escrito en el campo, así que se le puede añadir
// lo que haga falta.
//
// Las notas viajan: la obra nace con las notas internas del presupuesto (que
// a su vez traen las de la solicitud y la visita). Si el presupuesto no tiene
// (los de antes de las notas internas), las de su solicitud.
function obraDePresupuesto(p) {
  var nada = function () { return []; };
  Promise.all([veClientes() ? cargarRef("clientes").catch(nada) : Promise.resolve([]),
               p.solicitud_id && !String(p.notas_internas || "").trim() && puedeVer("solicitudes")
                 ? cargarRef("solicitudes").catch(nada) : Promise.resolve([])]).then(function () {
    var titulo = tituloDePresupuesto(p);
    var sol = (cache.solicitudes || []).filter(function (x) { return String(x.id) === String(p.solicitud_id); })[0];
    var notas = String(p.notas_internas || "").trim() || textoDeSolicitud(sol);
    abrirFormulario("obras", null, { titulo: titulo, presupuesto_id: p.id, cliente_id: p.cliente_id || null,
                                     cliente_final_id: p.cliente_final_id || null,
                                     importe_venta: p.base, notas: notas || null });
  });
}

// 5 · Factura: de una obra. Si la obra tiene presupuesto, se traen sus líneas.
function nuevaFactura() {
  invalidar();
  Promise.all([cargarRef("obras"), api("/api/admin/documentos/facturas")].concat(veClientes() ? [cargarRef("clientes")] : [])).then(function (res) {
    var facturadas = {};
    res[1].forEach(function (f) { if (f.obra_id && f.estado !== "anulada") facturadas[f.obra_id] = true; });
    var obras = res[0].slice().sort(function (a, b) {
      return (facturadas[a.id] ? 1 : 0) - (facturadas[b.id] ? 1 : 0);
    });
    elegirOrigen("Nueva factura: ¿de qué obra?",
      "Una factura sale siempre de una obra. Si la obra tiene presupuesto, se traen sus líneas.",
      obras.map(function (o) {
        return { fila: o, txt: o.titulo + (clienteObra(o) ? " · " + clienteObra(o) : ""),
                 sub: (o.estado || "") + (facturadas[o.id] ? " · ya tiene factura" : " · sin facturar") };
      }),
      "No hay obras. Primero crea la obra (Trabajos › 4 · Obra).",
      facturaDeObra);
  }).catch(error);
}
function facturaDeObra(o) {
  // Siempre a quien nos paga (el subcontratista), nunca al cliente final.
  cargarRef("documentos/presupuestos").then(function () {
    var van = (cache["documentos/presupuestos"] || []).filter(function (p) {
      return p.id === o.presupuesto_id || (p.obra_id === o.id && Number(p.en_obra) && p.estado !== "cancelado");
    }), volver = VOLVER;
    elegirDocumento(van.length ? van : [{ id: o.presupuesto_id || null }], "Factura: ¿de qué presupuesto?",
      "Esta obra lleva varios presupuestos: cada uno se factura por separado.", function (p) {
        VOLVER = volver;
        editarDocumento("facturas", null, { obra_id: o.id, cliente_id: o.cliente_id || null,
                                            presupuesto_id: p.id });
      });
  }).catch(error);
}

var TRABAJOS_FILTRO = "";
// Los cobrados y los cancelados no salen en «Trabajos» salvo que se pidan
// (pedido el 2026-12-30): cada uno tiene su botón, que se pone y se quita.
var TRABAJOS_VER = { cobrados: false, cancelados: false };
// Los trabajos: una fila por obra o por lo que aún no la tiene (los
// presupuestos sin obra de una misma visita o solicitud van juntos), con su
// solicitud, su visita y sus facturas. Lo usan la vista «Trabajos» y la ficha
// de cliente.
function cargarTrabajos() {
  invalidar();
  var vacio = function () { return Promise.resolve([]); };
  return Promise.all([
    puedeVer("solicitudes") ? api("/api/admin/solicitudes") : vacio(),
    puedeVer("visitas") ? api("/api/admin/visitas") : vacio(),
    puedeVer("presupuestos") || puedeVer("obras") ? api("/api/admin/documentos/presupuestos") : vacio(),
    puedeVer("obras") ? cargarRef("obras") : vacio(),
    puedeVer("facturas") ? api("/api/admin/documentos/facturas") : vacio(),
    veClientes() ? cargarRef("clientes") : vacio()
  ]).then(function (res) {
    var sols = res[0], visitas = res[1], presus = res[2], obras = res[3], facturas = res[4];
    var usadoP = {}, usadaO = {}, usadaV = {};
    function obraDe(p) {
      return obras.filter(function (o) { return o.id === p.obra_id || o.presupuesto_id === p.id; })[0] || null;
    }
    // «juntos»: los presupuestos sin obra que comparten fila (p es el último).
    // «todos»: los de la solicitud entera, entre los que se elige.
    function trabajo(s, v, p, o, nDe, juntos, todos) {
      juntos = juntos || (p ? [p] : []);
      todos = todos || juntos;
      if (v) usadaV[v.id] = true;
      juntos.forEach(function (x) { usadoP[x.id] = true; });
      if (o) usadaO[o.id] = true;
      var fs = o ? facturas.filter(function (f) { return f.obra_id === o.id && f.estado !== "anulada"; }) : [];
      // El paso en el que está el trabajo, el que toca ahora. Con la visita
      // hecha, lo que toca es el presupuesto; si la visita es para otro día,
      // aún se está en la visita. Una solicitud sola espera su visita o su
      // presupuesto (paso 1).
      var visitaPendiente = v && !p && String(v.fecha || "").slice(0, 10) > isoDia(new Date());
      var paso = fs.length ? 5 : o ? 4 : (p || (v && !visitaPendiente)) ? 3 : v ? 2 : 1;
      var cerrado = fs.length > 0 && fs.every(function (f) { return f.estado === "cobrada"; });
      // Sin presupuesto vivo ni obra, el trabajo no sigue si se cancelaron los
      // que tuvo o si se dijo así en la visita: no hay que volver a pedir que
      // se presupueste (pedido el 2026-12-30). Va aparte, en «Cancelados».
      var cancelados = p || o ? [] : presus.filter(function (x) {
        return x.estado === "cancelado" && (v ? x.visita_id === v.id : s && x.solicitud_id === s.id && !x.visita_id);
      }).sort(function (a, b) { return a.id - b.id; });
      if (cancelados.length) paso = 3;
      var cancelado = !p && !o && (cancelados.length > 0 || !!(v && v.descartada));
      // Todos los clientes del trabajo (el que paga y el de la casa): la
      // ficha de cualquiera de ellos lo enseña.
      var ids = [s && s.cliente_id, v && v.cliente_id, v && v.cliente_final_id, p && p.cliente_id,
                 p && p.cliente_final_id, o && o.cliente_id, o && o.cliente_final_id]
        .filter(Boolean).map(String);
      return { s: s, v: v, vs: v ? [v] : [], p: p, o: o, fs: fs, juntos: juntos, todos: todos,
               libres: todos.filter(function (x) { return !obraDe(x); }), paso: paso, cerrado: cerrado,
               cancelado: cancelado, cancelados: cancelados, nDe: nDe || "", ids: ids,
               clienteId: (v && v.cliente_id) || (p && p.cliente_id) || (o && o.cliente_id) || (s && s.cliente_id) || null,
               titulo: (v && tituloVisita(v)) || (o && o.titulo) || (juntos.length > 1 && s && s.servicio) ||
                       (p && "Presupuesto " + (p.numero || p.id)) ||
                       (s && (s.servicio || "Solicitud")),
               cliente: (v && clientesVisita(v)) || (p && p.cliente) || clienteObra(o) || (s && s.nombre) || "",
               fecha: (fs[0] && fs[0].fecha) || (o && (o.fecha_inicio || o.creado)) || (p && p.fecha) || (v && v.fecha) ||
                      (s && s.creado) || "" };
    }
    function presusDe(v) {
      return presus.filter(function (p) { return p.visita_id === v.id && p.estado !== "cancelado"; })
        .sort(function (a, b) { return a.id - b.id; });
    }
    // Las filas de los presupuestos de una visita (o de los directos de una
    // solicitud): cada uno con obra, la suya; los que no la tienen, juntos.
    // Si del trabajo ya hay obra, un borrador o un rechazado sin ella es el que
    // se descartó: no es otro trabajo pendiente (pedido el 2026-12-24). No
    // lleva fila; se nombra en la de la obra y se abre desde «Presupuesto».
    function filasDe(s, v, suyos, todos) {
      var conObra = todos.some(obraDe);
      function sobra(p) { return conObra && !obraDe(p) && /^(borrador|rechazado)$/i.test(p.estado || ""); }
      var sobran = todos.filter(sobra);
      var nota = sobran.length ? "sin usar: " + sobran.map(function (p) {
        return (p.numero || "#" + p.id) + " (" + p.estado + ")"; }).join(", ") : "";
      suyos.filter(sobra).forEach(function (p) { usadoP[p.id] = true; if (v) usadaV[v.id] = true; });
      var sinObra = suyos.filter(function (p) { return !obraDe(p) && !sobra(p); });
      var hechas = {};
      suyos.forEach(function (p, i) {
        var o = obraDe(p);
        if (!o || hechas[o.id]) return;
        hechas[o.id] = true;
        // Los que lleva la obra, en una sola fila (con el principal delante).
        var suyas = suyos.filter(function (x) { return obraDe(x) === o; });
        var principal = suyas.filter(function (x) { return x.id === o.presupuesto_id; })[0] || p;
        lista.push(trabajo(s, v, principal, o, [suyas.length > 1 ? suyas.length + " presupuestos en la obra"
          : suyos.length > 1 && !nota ? "Presupuesto " + (i + 1) + " de " + suyos.length : "", nota]
          .filter(Boolean).join(" · "), suyas, todos));
      });
      if (sinObra.length) lista.push(trabajo(s, v, sinObra[sinObra.length - 1], null,
        sinObra.length > 1 ? sinObra.length + " presupuestos sin obra" : "", sinObra, todos));
    }
    var lista = [];
    // Cada solicitud, con lo que ha salido de ella: sus visitas (con sus
    // presupuestos) y los presupuestos hechos directamente, sin visita. Las
    // descartadas solo si llegaron a dar algo.
    sols.forEach(function (s) {
      var vs = visitas.filter(function (v) { return v.solicitud_id === s.id; });
      var directos = presus.filter(function (p) {
        return p.solicitud_id === s.id && !p.visita_id && p.estado !== "cancelado";
      }).sort(function (a, b) { return a.id - b.id; });
      var todos = vs.reduce(function (a, v) { return a.concat(presusDe(v)); }, directos)
        .sort(function (a, b) { return a.id - b.id; });
      if (!vs.length && !todos.length) {
        if (s.estado !== "descartada") lista.push(trabajo(s, null, null, null));
        return;
      }
      vs.forEach(function (v) {
        var suyos = presusDe(v);
        if (suyos.length) filasDe(s, v, suyos, todos);
        else lista.push(trabajo(s, v, null, null));
      });
      filasDe(s, null, directos, todos);
    });
    visitas.forEach(function (v) {
      if (usadaV[v.id]) return;
      // De una visita pueden salir varios presupuestos (el baño y la cocina,
      // o una opción cara y otra barata): al crear la obra se elige cuál, y
      // desde ahí cada uno sigue por su lado.
      var suyos = presusDe(v);
      if (!suyos.length) lista.push(trabajo(null, v, null, null));
      filasDe(null, v, suyos, suyos);
    });
    // Lo de antes del flujo (presupuestos sin visita, obras sin presupuesto)
    // también sale, para que no se pierda nada de vista.
    presus.forEach(function (p) {
      if (usadoP[p.id] || p.estado === "cancelado" || p.visita_id) return;
      lista.push(trabajo(null, null, p, obraDe(p)));
    });
    obras.forEach(function (o) { if (!usadaO[o.id]) lista.push(trabajo(null, null, null, o)); });
    lista = unaPorObra(lista);
    lista.sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
    return lista;
  });
}
// Una obra con presupuestos de orígenes distintos (uno con visita y otro sin
// ella, o de dos visitas) salía una vez por cada origen, con las mismas
// facturas en todas (visto el 2026-12-30). Se juntan en la fila del
// presupuesto principal, con todo lo de las demás.
function unaPorObra(lista) {
  var grupos = {}, salida = [];
  lista.forEach(function (t) {
    if (!t.o) { salida.push(t); return; }
    if (!grupos[t.o.id]) { grupos[t.o.id] = []; salida.push(grupos[t.o.id]); }
    grupos[t.o.id].push(t);
  });
  return salida.map(function (g) {
    if (!Array.isArray(g)) return g;
    var t = g.filter(function (x) { return x.p && x.p.id === x.o.presupuesto_id; })[0] || g[0];
    if (g.length < 2) return t;
    g.forEach(function (x) {
      if (x === t) return;
      t.s = t.s || x.s;
      t.v = t.v || x.v;
      ["juntos", "todos", "libres", "ids", "vs"].forEach(function (k) {
        t[k] = t[k].concat(x[k].filter(function (y) { return t[k].indexOf(y) < 0; }));
      });
    });
    t.nDe = t.juntos.length + " presupuestos en la obra";
    return t;
  });
}

// Con varios presupuestos o facturas se pregunta cuál; con uno solo, se va directo.
function elegirDocumento(docs, titulo, explica, alElegir) {
  if (docs.length < 2) { alElegir(docs[0]); return; }
  elegirOrigen(titulo, explica, docs.map(function (p) {
    return { fila: p, txt: (p.numero || "#" + p.id) + " · " + eur(p.total),
             sub: [fecha(p.fecha), p.estado, p.cliente].filter(Boolean).join(" · ") };
  }), "", alElegir);
}

// Pinta los trabajos en «caja»: los cuatro pasos y el botón del siguiente.
// «volver» es la vista a la que se vuelve al guardar lo que se abra.
function pintarTrabajos(caja, vis, volver) {
  function pastilla(n, txt, hecho, actual, attrs, detalle) {
    // hecho === "salto": el paso no hizo falta (un presupuesto sin visita).
    var salto = hecho === "salto";
    if (salto) hecho = false;
    return '<button type="button" class="tr-paso' + (hecho ? " is-hecho" : "") + (actual ? " is-on" : "") +
      (salto ? " is-salto" : "") + '"' +
      (attrs || " disabled") + "><b>" + (hecho ? "✓" : salto ? "–" : n) + "</b><span>" + esc(txt) +
      (detalle ? "<small>" + esc(detalle) + "</small>" : "") + "</span></button>";
  }
  // Una visita que se queda en nada se cierra desde su fila, y se recupera.
  function noSigue(t) {
    return t.v && !t.p && !t.o && !t.cancelado && puedeVer("visitas")
      ? '<button class="btn btn--fant btn--sm" data-descartar="1" title="Pasa a «Cancelados». No se borra nada">No sigue adelante</button>' : "";
  }
  function siguiente(t) {
    if (t.cancelado)
      return '<span class="tag tag--rojo">Cancelado</span>' + (t.cancelados.length
        ? (puedeVer("presupuestos") ? '<button class="btn btn--fant btn--sm" data-sig="' + (t.v ? "presupuesto" : "presu-sol") + '">' +
            svg(ico.mas) + "Otro presupuesto</button>" : "")
        : (puedeVer("visitas") ? '<button class="btn btn--fant btn--sm" data-descartar="">Recuperar</button>' : ""));
    if (t.cerrado) return '<span class="tag tag--verde">Cobrado</span>';
    if (t.paso === 5) return '<span class="tag tag--amber">Pendiente de cobro</span>';
    if (t.paso === 4 && puedeVer("facturas"))
      return '<button class="btn btn--amber btn--sm" data-sig="factura">' + svg(ico.recibo) + "Hacer factura</button>";
    if (t.paso === 3 && t.p && puedeVer("obras"))
      return '<button class="btn btn--amber btn--sm" data-sig="obra">' + svg(ico.obra) + "Crear obra</button>";
    if (t.paso === 2) return '<span class="tag tag--amber">Visita el ' + esc(fecha(t.v.fecha) + (t.v.hora ? " a las " + t.v.hora : "")) + "</span>";
    if (t.paso === 3 && !t.p && t.v && puedeVer("presupuestos"))
      return '<button class="btn btn--amber btn--sm" data-sig="presupuesto">' + svg(ico.doc) + "Hacer presupuesto</button>";
    // Solicitud sola: o se va a ver, o se presupuesta directamente.
    if (t.paso === 1)
      return (puedeVer("visitas")
               ? '<button class="btn btn--amber btn--sm" data-sig="visita">' + svg(ico.camara) + "Agendar visita</button>" : "") +
             (puedeVer("presupuestos")
               ? '<button class="btn btn--fant btn--sm" data-sig="presu-sol">' + svg(ico.doc) + "Presupuesto directo</button>" : "");
    return "";
  }
  // Con la visita (o la solicitud) ya presupuestada aún se puede sacar otro.
  function otroPresu(t) {
    return (t.v || t.s) && t.p && puedeVer("presupuestos")
      ? '<button class="btn btn--fant btn--sm" data-otro title="Otro presupuesto de la misma visita">' +
        svg(ico.mas) + "Otro presupuesto</button>" : "";
  }
  caja.innerHTML = vis.map(function (t, i) {
    var f = t.fs[0];
    // El cliente lleva a su ficha (salvo si ya se está en ella).
    var cli = esc(t.cliente);
    if (t.clienteId && puedeVer("clientes") && volver !== "ficha_cliente") cli = enlaceFicha("ficha_cliente", t.clienteId, cli);
    return '<div class="tr-item" data-t="' + i + '">' +
      '<div class="tr-item__cab"><b>' + esc(t.titulo) + "</b><small>" + cli +
        (t.nDe ? " · " + esc(t.nDe) : "") + "</small>" + tagSociedad(sociedadTrabajo(t)) + "</div>" +
      '<div class="tr-pasos">' +
        pastilla(1, "Solicitud", t.paso > 1 ? (t.s ? true : "salto") : false, t.paso === 1,
                 t.s ? ' data-abre="s"' : null,
                 t.s ? fecha(t.s.creado) + (t.s.procedencia ? " · " + t.s.procedencia : "") : (t.paso > 1 ? "sin solicitud" : "")) +
        pastilla(2, "Visita", t.paso > 2 ? (t.v ? true : "salto") : false, t.paso === 2,
                 t.v ? ' data-abre="v"' : null, t.vs.length > 1 ? plural(t.vs.length, "visita", "visitas") : t.v ? fecha(t.v.fecha) + (t.v.hora ? " " + t.v.hora : "") : (t.paso > 2 ? "sin visita" : "")) +
        pastilla(3, "Presupuesto", t.paso > 3, t.paso === 3 && !t.cancelado,
                 t.p || t.cancelados.length ? ' data-abre="p"' : null, t.cancelados.length
                   ? t.cancelados.map(function (p) { return p.numero || "#" + p.id; }).join(", ") + " · cancelado"
                   : t.cancelado ? "no sigue adelante" : t.juntos.length > 1
                   ? plural(t.juntos.length, "presupuesto", "presupuestos") + ": " +
                     t.juntos.map(function (p) { return eur(p.total); }).join(" / ")
                   : t.p ? (t.p.numero || "") + " · " + t.p.estado + " · " + eur(t.p.total) : t.paso === 3 ? "pendiente" : "") +
        pastilla(4, "Obra", t.paso > 4, t.paso === 4, t.o ? ' data-abre="o"' : null, t.o ? (t.o.estado || "") : "") +
        pastilla(5, "Factura", t.cerrado, t.paso === 5 && !t.cerrado, f ? ' data-abre="f"' : null,
                 f ? (t.fs.length > 1 ? plural(t.fs.length, "factura", "facturas") : (f.numero || "") + " · " + f.estado) +
                   " · " + eur(t.fs.reduce(function (a, x) { return a + (Number(x.total) || 0); }, 0)) : "") +
      "</div>" +
      '<div class="tr-item__sig">' + siguiente(t) + otroPresu(t) + noSigue(t) + "</div></div>";
  }).join("");
  activarEnlacesFicha(caja);
  $$(".tr-item", caja).forEach(function (el) {
    var t = vis[Number(el.dataset.t)];
    $$("[data-abre]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var a = b.dataset.abre;
        VOLVER = volver;
        if (a === "s") abrirFormulario("solicitudes", t.s);
        else if (a === "v" && t.vs.length > 1) elegirOrigen("¿Qué visita quieres ver?", "Esta obra viene de varias visitas.",
          t.vs.map(function (x) { return { fila: x, txt: tituloVisita(x), sub: fecha(x.fecha) + " · " + clientesVisita(x) }; }), "",
          function (x) { VOLVER = volver; abrirVisita(x.id); });
        else if (a === "v") abrirVisita(t.v.id);
        else if (a === "p") elegirDocumento(t.cancelado ? t.cancelados : t.todos, "¿Qué presupuesto quieres ver?",
          "Este trabajo tiene varios presupuestos." +
            (t.o ? (t.juntos.length > 1 ? " Los de esta obra son " : " El de esta obra es el ") +
                     t.juntos.map(function (p) { return esc(p.numero || "#" + p.id); }).join(", ") + "." : ""),
          function (p) { VOLVER = volver; editarDocumento("presupuestos", p.id); });
        else if (a === "o") abrirFichaObra(t.o.id);
        else elegirDocumento(t.fs, "¿Qué factura quieres ver?", "Esta obra tiene varias facturas.",
          function (x) { VOLVER = volver; editarDocumento("facturas", x.id); });
      });
    });
    var desc = $("[data-descartar]", el);
    if (desc) desc.addEventListener("click", function () {
      var fuera = !!desc.dataset.descartar;
      desc.disabled = true;
      api("/api/admin/visitas/" + t.v.id, { metodo: "PUT", datos: { descartada: fuera ? isoDia(new Date()) : null } })
        .then(function () {
          invalidar();
          avisar(fuera ? "Trabajo cancelado: queda en «Cancelados»" : "Trabajo recuperado");
          ir(volver);
        })
        .catch(function (e) { desc.disabled = false; avisar(e.message, "err"); });
    });
    var otro = $("[data-otro]", el);
    if (otro) otro.addEventListener("click", function () {
      VOLVER = volver;
      if (!t.v) { presupuestoDeSolicitud(t.s); return; }
      editarDocumento("presupuestos", null, { cliente_id: t.v.cliente_id,
        cliente_final_id: t.v.cliente_final_id || null, visita_id: t.v.id, solicitud_id: t.v.solicitud_id || null });
    });
    $$("[data-sig]", el).forEach(function (sig) { sig.addEventListener("click", function () {
      VOLVER = volver;
      if (sig.dataset.sig === "visita") visitaDeSolicitud(t.s);
      else if (sig.dataset.sig === "presu-sol") presupuestoDeSolicitud(t.s);
      else if (sig.dataset.sig === "presupuesto")
        editarDocumento("presupuestos", null, { cliente_id: t.v.cliente_id,
          cliente_final_id: t.v.cliente_final_id || null, visita_id: t.v.id, solicitud_id: t.v.solicitud_id || null });
      else if (sig.dataset.sig === "obra") elegirDocumento(t.libres, "Crear obra: ¿de qué presupuesto?",
        "Hay varios presupuestos sin obra. Elige el que se va a hacer.",
        function (p) { VOLVER = volver; obraParaPresupuesto(p); });
      else facturaDeObra(t.o);
    }); });
  });
}

// Vista «Trabajos»: un renglón por trabajo y, en cada uno, los cuatro pasos.
// La de su obra, su presupuesto o, si aún no los hay, su cliente.
function sociedadTrabajo(t) {
  var c = (cache.clientes || []).filter(function (x) { return x.id === t.clienteId; })[0];
  return (t.o || t.p || c || {}).sociedad_id || 1;
}
function verTrabajos() {
  $("#vista-acciones").innerHTML = puedeVer("solicitudes")
    ? '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nueva solicitud</button>" : "";
  if ($("#btn-nuevo")) $("#btn-nuevo").addEventListener("click", function () {
    VOLVER = "trabajos";
    abrirFormulario("solicitudes", null);
  });
  cargarTrabajos().then(function (lista) {
    lista = lista.filter(function (t) { return deSociedad({ sociedad_id: sociedadTrabajo(t) }); });
    var TABS = [["", "Todos"], ["1", "1 · Solicitud"], ["2", "2 · Visita"], ["3", "3 · Presupuesto"],
                ["4", "4 · Obra"], ["5", "5 · Factura"]];
    function delPaso(t, f) { return !f || String(t.paso) === f; }
    function aLaVista(t) {
      return t.cancelado ? TRABAJOS_VER.cancelados : t.cerrado ? TRABAJOS_VER.cobrados : true;
    }
    $("#vista").innerHTML =
      '<div class="herr"><div class="periodo__rapidos" id="tr-tabs">' + TABS.map(function (x) {
        return '<button type="button" data-f="' + x[0] + '"' + (x[0] === TRABAJOS_FILTRO ? ' class="is-on"' : "") + ">" +
          esc(x[1]) + " <em></em></button>";
      }).join("") + "</div>" +
      '<div class="periodo__rapidos" id="tr-ver">' + [["cobrados", "Cobrados"], ["cancelados", "Cancelados"]].map(function (x) {
        var n = lista.filter(function (t) { return x[0] === "cancelados" ? t.cancelado : t.cerrado && !t.cancelado; }).length;
        return '<button type="button" data-ver="' + x[0] + '" title="Mostrar u ocultar los ' + x[0] + '" aria-pressed="' +
          TRABAJOS_VER[x[0]] + '"' + (TRABAJOS_VER[x[0]] ? ' class="is-on"' : "") + ">" + x[1] + " <em>" + n + "</em></button>";
      }).join("") + "</div>" +
      '<input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar por cliente, título o número…"></div>' +
      '<div class="tr-lista" id="tr-lista"></div>';
    function pintar() {
      actualizarUrl({ q: $("#buscar").value });
      var q = llano($("#buscar").value);
      $$("#tr-tabs [data-f]").forEach(function (b) {
        $("em", b).textContent = lista.filter(function (t) { return aLaVista(t) && delPaso(t, b.dataset.f); }).length;
      });
      var casan = lista.filter(function (t) {
        return delPaso(t, TRABAJOS_FILTRO) && (!q || llano([t.titulo, t.cliente, t.o && t.o.titulo,
                                                            t.s && t.s.nombre, t.s && t.s.servicio]
          .concat(t.fs.concat(t.p ? [t.p] : [], t.juntos, t.todos, t.cancelados).map(function (f) { return f.numero; })).join(" ")).indexOf(q) >= 0);
      });
      var vis = casan.filter(aLaVista);
      var caja = $("#tr-lista");
      if (!vis.length) {
        caja.innerHTML = '<div class="tabla-caja"><div class="vacia">' + (lista.length
          ? (q ? "Nada coincide con la búsqueda." : "No hay trabajos en este paso.") + (casan.length
            ? " Hay " + casan.length + " entre los cobrados o cancelados: actívalos arriba para verlos." : "") : "Todavía no hay trabajos. Empieza con «Nueva solicitud».") + "</div></div>";
        return;
      }
      pintarTrabajos(caja, vis, "trabajos");
    }
    $$("#tr-tabs [data-f]").forEach(function (b) {
      b.addEventListener("click", function () {
        TRABAJOS_FILTRO = b.dataset.f;
        $$("#tr-tabs [data-f]").forEach(function (x) { x.classList.toggle("is-on", x === b); });
        pintar();
      });
    });
    $$("#tr-ver [data-ver]").forEach(function (b) {
      b.addEventListener("click", function () {
        var ver = TRABAJOS_VER[b.dataset.ver] = !TRABAJOS_VER[b.dataset.ver];
        b.classList.toggle("is-on", ver);
        b.setAttribute("aria-pressed", ver);
        pintar();
      });
    });
    $("#buscar").addEventListener("input", pintar);
    pintar();
  }).catch(error);
}

function verVisitas() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nueva visita</button>";
  $("#btn-nuevo").addEventListener("click", function () { nuevaVisita(); });

  Promise.all([api("/api/admin/visitas"), cargarRef("clientes")]).then(function (res) {
    var visitas = res[0];
    if (!visitas.length) {
      $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">Todavía no hay visitas. ' +
        "Pulsa «Nueva visita» cuando vayas a casa de un cliente a tomar datos.</div></div>";
      return;
    }
    $("#vista").innerHTML =
      '<div class="herr"><input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar por cliente, dirección o notas…"></div>' +
      '<div class="vis-lista" id="vis-lista"></div>';
    function pintar(filas) {
      var caja = $("#vis-lista");
      if (!filas.length) { caja.innerHTML = '<div class="vacia">Nada coincide con la búsqueda.</div>'; return; }
      caja.innerHTML = filas.map(function (v) {
        return '<button type="button" class="vis-item" data-visita="' + v.id + '">' +
          '<span class="vis-item__foto">' +
            (v.portada ? '<img alt="" data-foto="visitas/' + v.id + "/" + v.portada + '/m">' : svg(ico.camara)) +
            (v.n_fotos > 1 ? "<em>" + v.n_fotos + "</em>" : "") + "</span>" +
          '<span class="vis-item__txt"><b>' + esc(tituloVisita(v)) + "</b>" +
            "<small>" + esc(fecha(v.fecha) + (v.hora ? " " + v.hora : "")) + " · " + esc(clientesVisita(v)) + "</small>" +
            (v.direccion ? "<small>" + esc(v.direccion) + "</small>" : "") +
            (v.presupuestos.length
              ? '<span class="vis-item__presu">' + chipsPresupuestos(v.presupuestos) + "</span>"
              : '<small class="vis-item__sin">' + (v.descartada ? "No sigue adelante" : "Sin presupuesto todavía") + "</small>") +
          "</span></button>";
      }).join("");
      $$("[data-visita]", caja).forEach(function (b) {
        b.addEventListener("click", function () { abrirVisita(Number(b.dataset.visita)); });
      });
      pintarFotos(caja);
    }
    pintar(visitas);
    $("#buscar").addEventListener("input", function () {
      var q = llano(this.value);
      pintar(!q ? visitas : visitas.filter(function (v) {
        return [v.titulo, v.cliente, v.cliente_final, v.direccion, v.notas, fecha(v.fecha)]
          .concat(v.presupuestos.map(function (p) { return p.numero; }))
          .some(function (x) { return llano(x).indexOf(q) >= 0; });
      }));
    });
  }).catch(error);
}

// Ficha de la visita: datos, notas y fotos en una sola ventana, que es como se
// usa en la obra con el móvil en la mano. Las fotos nuevas se preparan al
// elegirlas y se suben al guardar; si se corta la cobertura a medias, la
// ventana sigue abierta con las que faltan y basta con volver a Guardar.
function abrirVisita(id, inicial) {
  var puedeEditar = puedeVer("visitas");
  Promise.all([
    id ? api("/api/admin/visitas/" + id) : Promise.resolve(null),
    cargarRef("clientes"),
    cargarRef("solicitudes").catch(function () { return []; })
  ].concat(esAdmin() ? [cargarRef("equipo")] : [])).then(function (res) {
    var v = res[0] || Object.assign({
      fecha: new Date().toISOString().slice(0, 10), fotos: [], presupuestos: [],
      usuario_id: respDefecto()
    }, inicial || {});
    var nuevas = [];               // fotos elegidas, ya reducidas, sin subir

    // Dos clientes: el cliente, a quien se le factura y contra quien va todo
    // lo contable y legal (el presupuesto de la visita es suyo), y el cliente
    // final, la casa a la que se va y de la que sale la dirección. Si son el
    // mismo, el final se deja en blanco.
    function opcionesCli(sel) {
      return (cache.clientes || []).map(function (o) {
        return '<option value="' + o.id + '"' + (String(o.id) === String(sel) ? " selected" : "") + ">" +
               esc(nombreCliente(o)) + "</option>";
      }).join("");
    }
    // La solicitud de la que sale (obligatoria en las nuevas). Las de antes
    // de la regla pueden no tenerla.
    function opcionesSol(sel) {
      var lista = (cache.solicitudes || []).filter(function (o) {
        return o.estado !== "descartada" || String(o.id) === String(sel);
      });
      var ajena = sel && !lista.some(function (o) { return String(o.id) === String(sel); });
      return '<option value="">' + (id ? "— sin solicitud —" : "— elige la solicitud —") + "</option>" +
        (ajena ? '<option value="' + esc(sel) + '" selected>(lo lleva otra persona)</option>' : "") +
        lista.map(function (o) {
          return '<option value="' + o.id + '"' + (String(o.id) === String(sel) ? " selected" : "") + ">" +
                 esc(etiquetaSolicitud(o)) + "</option>";
        }).join("");
    }
    var cuerpo = '<div class="aviso aviso--err" id="v-err" hidden></div>' +
      '<div class="campo"><label for="v-sol">Solicitud' + (id ? "" : " *") + '</label><select id="v-sol">' +
        opcionesSol(v.solicitud_id) + "</select></div>" +
      '<div class="rejilla-2">' +
        '<div class="campo"><label for="v-cliente">Cliente (a quien se factura) *</label><select id="v-cliente">' +
          '<option value="">— elige el cliente —</option>' + opcionesCli(v.cliente_id) + "</select></div>" +
        '<div class="campo"><label for="v-final">Cliente final (la dirección)</label><select id="v-final">' +
          '<option value="">— el mismo cliente —</option>' + opcionesCli(v.cliente_final_id) + "</select></div>" +
      "</div>" +
      '<div class="rejilla-2">' +
        '<div class="campo"><label for="v-fecha">Fecha</label><input id="v-fecha" type="date" value="' +
          esc(v.fecha) + '"></div>' +
        '<div class="campo"><label for="v-hora">Hora (opcional)</label><input id="v-hora" type="time" value="' +
          esc(v.hora) + '"></div>' +
      "</div>" +
        '<div class="campo"><label for="v-titulo">Qué quiere hacer</label><input id="v-titulo" value="' +
          esc(v.titulo) + '" placeholder="Reforma del baño, ventanas…"></div>' +
      '<div class="campo"><label for="v-dir">Dirección</label><input id="v-dir" value="' + esc(v.direccion) +
        '" placeholder="Se copia de la ficha del cliente"></div>' +
      '<div class="campo"><label for="v-notas">Notas</label><textarea id="v-notas" class="v-notas" ' +
        'placeholder="Medidas, estado, materiales, lo que ha pedido el cliente…">' + esc(v.notas) + "</textarea></div>" +
      (esAdmin()
        ? '<div class="campo"><label for="v-resp">Responsable</label><select id="v-resp">' +
          '<option value="">— nadie: solo el administrador —</option>' +
          (cache.equipo || []).map(function (o) {
            return '<option value="' + o.id + '"' + (String(o.id) === String(v.usuario_id || respDefecto()) ? " selected" : "") + ">" +
                   esc(o.nombre || o.email) + "</option>";
          }).join("") + "</select>" +
          '<small style="color:var(--muted-2);font-size:.79rem">Solo lo ven esa persona y el administrador.</small></div>'
        : "") +
      '<div class="vis-cab"><span class="vis-cab__t">Fotos</span>' +
        (puedeEditar
          ? '<span class="vis-cab__btns"><label class="btn btn--amber btn--sm">' + svg(ico.camara) + "Hacer foto" +
              '<input type="file" accept="image/*" capture="environment" id="v-camara" hidden></label>' +
            '<label class="btn btn--fant btn--sm">' + svg(ico.mas) + "De la galería" +
              '<input type="file" accept="image/*" multiple id="v-galeria" hidden></label></span>'
          : "") +
      "</div>" +
      '<div class="fotos" id="v-fotos"></div>' +
      // Las citas de la agenda enlazadas con esta visita.
      (id && (v.citas || []).length
        ? '<div class="vis-cab" style="margin-top:20px"><span class="vis-cab__t">En la agenda</span></div>' +
          '<div style="font-size:.88rem;color:var(--muted)">' + v.citas.map(function (c) {
            return '<span class="tag tag--azul">' + esc(fecha(c.inicio) + " " + horaDe(c.inicio)) + "</span> " +
                   esc(c.titulo) + (c.estado ? " · " + esc(c.estado) : "");
          }).join("<br>") + "</div>"
        : "") +
      (id
        ? '<div class="vis-cab" style="margin-top:20px"><span class="vis-cab__t">Presupuestos de esta visita</span>' +
          (puedeVer("presupuestos")
            ? '<button type="button" class="btn btn--fant btn--sm" id="v-presu">' + svg(ico.doc) +
              (v.presupuestos.length ? "Otro presupuesto" : "Hacer presupuesto") + "</button>"
            : "") + "</div>" +
          '<div style="font-size:.88rem;color:var(--muted)">' +
          (v.presupuestos.length ? chipsPresupuestos(v.presupuestos) : "Todavía ninguno.") + "</div>"
        : "");

    modal(id ? tituloVisita(v) : "Nueva visita", cuerpo,
      (id && puedeEditar ? '<button class="btn btn--peligro" id="v-borrar" style="margin-right:auto">Borrar</button>' : "") +
      '<button class="btn btn--fant" id="v-cancelar">' + (puedeEditar ? "Cancelar" : "Cerrar") + "</button>" +
      (puedeEditar ? '<button class="btn btn--amber" id="v-guardar">Guardar</button>' : ""), true);

    function pintarGaleria() {
      var h = (v.fotos || []).map(function (f) {
        return '<div class="foto"><button type="button" class="foto__ver" data-ver="' + f.id + '" title="Ver en grande">' +
          '<img alt="" data-foto="visitas/' + id + "/" + f.id + '/m"></button>' +
          (puedeEditar ? '<button type="button" class="foto__x" data-quitar="' + f.id + '" title="Borrar la foto">&times;</button>' : "") +
          "</div>";
      }).join("") + nuevas.map(function (f, i) {
        return '<div class="foto foto--nueva"><img alt="" src="' + f.miniatura + '">' +
          '<span class="foto__marca">Sin subir</span>' +
          '<button type="button" class="foto__x" data-descartar="' + i + '" title="Quitar">&times;</button></div>';
      }).join("");
      $("#v-fotos").innerHTML = h || '<div class="fotos__vacia">' +
        (puedeEditar ? "Sin fotos. Hazlas desde aquí mismo con el móvil." : "Sin fotos.") + "</div>";
      pintarFotos($("#v-fotos"));
      $$("[data-ver]", $("#v-fotos")).forEach(function (b) {
        b.addEventListener("click", function () { verFotoGrande("visitas/" + id, b.dataset.ver); });
      });
      $$("[data-descartar]", $("#v-fotos")).forEach(function (b) {
        b.addEventListener("click", function () { nuevas.splice(Number(b.dataset.descartar), 1); pintarGaleria(); });
      });
      $$("[data-quitar]", $("#v-fotos")).forEach(function (b) {
        b.addEventListener("click", function () {
          if (!confirm("¿Borrar esta foto? No se puede deshacer.")) return;
          b.disabled = true;
          api("/api/admin/visitas/" + id + "/fotos/" + b.dataset.quitar, { metodo: "DELETE" })
            .then(function () {
              v.fotos = v.fotos.filter(function (f) { return String(f.id) !== b.dataset.quitar; });
              pintarGaleria();
            })
            .catch(function (e) { b.disabled = false; avisar(e.message, "err"); });
        });
      });
    }
    pintarGaleria();

    function elegidas(input) {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = "";           // para poder volver a elegir la misma
      if (!files.length) return;
      var btn = $("#v-guardar");
      btn.disabled = true; btn.textContent = "Preparando fotos…";
      // De una en una: reducir diez fotos de 12 megapíxeles a la vez puede
      // dejar sin memoria a un móvil modesto.
      files.reduce(function (cadena, file) {
        return cadena.then(function () {
          return reducirFoto(file).then(function (f) { nuevas.push(f); pintarGaleria(); })
            .catch(function (e) { avisar(e.message, "err"); });
        });
      }, Promise.resolve()).then(function () {
        btn.disabled = false; btn.textContent = "Guardar";
      });
    }
    if ($("#v-camara")) $("#v-camara").addEventListener("change", function () { elegidas(this); });
    if ($("#v-galeria")) $("#v-galeria").addEventListener("change", function () { elegidas(this); });

    // La dirección sale de la ficha del cliente final (o del cliente, si no
    // hay final), salvo que ya se haya escrito otra a mano (una segunda
    // vivienda, un local).
    var dirPuesta = "";
    function rellenarDireccion() {
      var sel = $("#v-final").value || $("#v-cliente").value;
      var c = (cache.clientes || []).filter(function (x) { return String(x.id) === sel; })[0];
      var dir = $("#v-dir");
      if (dir.value.trim() && dir.value !== dirPuesta) return;
      dir.value = dirPuesta = c
        ? [calleCliente(c), [c.cp, c.ciudad].filter(Boolean).join(" ")].filter(Boolean).join(", ")
        : "";
    }
    montarFinal($("#v-cliente"), $("#v-final"));
    $("#v-cliente").addEventListener("change", rellenarDireccion);
    $("#v-final").addEventListener("change", rellenarDireccion);
    // Elegir la solicitud pone su cliente y lo que pide, si aún no están.
    $("#v-sol").addEventListener("change", function () {
      var sel = this.value;
      var so = (cache.solicitudes || []).filter(function (x) { return String(x.id) === sel; })[0];
      if (!so) return;
      if (so.cliente_id && !$("#v-cliente").value) {
        $("#v-cliente").value = so.cliente_id;
        $("#v-final").ponerFinal(so.cliente_final_id);
        rellenarDireccion();
      }
      if (so.servicio && !$("#v-titulo").value.trim()) $("#v-titulo").value = so.servicio;
    });
    if (!id && (v.cliente_id || v.cliente_final_id) && !v.direccion) rellenarDireccion();
    var vigila = puedeEditar ? vigilarHorario({
      nuevo: !id, tras: $("#v-hora"), zona: $("#modal"), boton: $("#v-guardar"),
      cliente: function () { return $("#v-final").value || $("#v-cliente").value; },
      momentos: function () {
        return [{ t: "La visita", v: $("#v-fecha").value + ($("#v-hora").value ? "T" + $("#v-hora").value : "") }];
      }
    }) : null;

    function hayPendientes(que) {
      return !nuevas.length || confirm("Hay " + nuevas.length + " foto" + (nuevas.length === 1 ? "" : "s") +
                                       " sin subir. " + que);
    }
    if ($("#v-presu")) $("#v-presu").addEventListener("click", function () {
      if (!hayPendientes("Si sigues se pierden. ¿Seguir?")) return;
      editarDocumento("presupuestos", null, { cliente_id: v.cliente_id, cliente_final_id: v.cliente_final_id || null,
                                              visita_id: id, solicitud_id: v.solicitud_id || null });
    });
    $("#v-cancelar").addEventListener("click", function () {
      if (hayPendientes("¿Cerrar sin subirlas?")) cerrarModal();
    });
    if ($("#v-borrar")) $("#v-borrar").addEventListener("click", function () {
      var n = (v.fotos || []).length;
      if (!confirm("Se borra la visita con sus notas" + (n ? " y sus " + n + " fotos" : "") +
                   ". Los presupuestos que salieron de ella se quedan. ¿Borrar?")) return;
      api("/api/admin/visitas/" + id, { metodo: "DELETE" })
        .then(function () { invalidar(); cerrarModal(); avisar("Visita borrada"); ir(VOLVER || "visitas"); })
        .catch(function (e) { avisar(e.message, "err"); });
    });

    if ($("#v-guardar")) $("#v-guardar").addEventListener("click", function () {
      var err = $("#v-err"), btn = this;
      err.hidden = true;
      var datos = {
        cliente_id: $("#v-cliente").value ? Number($("#v-cliente").value) : null,
        cliente_final_id: $("#v-final").value ? Number($("#v-final").value) : null,
        fecha: $("#v-fecha").value || null,
        hora: $("#v-hora").value || null,
        titulo: $("#v-titulo").value.trim() || null,
        direccion: $("#v-dir").value.trim() || null,
        notas: $("#v-notas").value.trim() || null,
        solicitud_id: $("#v-sol").value ? Number($("#v-sol").value) : null
      };
      if (!id && !datos.solicitud_id) {
        err.textContent = "Una visita sale siempre de una solicitud: elige de cuál."; err.hidden = false; return;
      }
      if (!datos.cliente_id) { err.textContent = "Elige el cliente de la visita."; err.hidden = false; return; }
      if (vigila && vigila.frena()) return;
      if (datos.cliente_final_id === datos.cliente_id) datos.cliente_final_id = null;
      if (esAdmin()) datos.usuario_id = $("#v-resp").value ? Number($("#v-resp").value) : null;
      btn.disabled = true; btn.textContent = "Guardando…";

      api("/api/admin/visitas" + (id ? "/" + id : ""), { metodo: id ? "PUT" : "POST", datos: datos })
        .then(function (r) {
          id = r.id;            // si falla una foto, el siguiente Guardar ya edita
          var total = nuevas.length, n = 0;
          return nuevas.slice().reduce(function (cadena, f) {
            return cadena.then(function () {
              n++;
              btn.textContent = "Subiendo foto " + n + " de " + total + "…";
              return api("/api/admin/visitas/" + id + "/fotos", { metodo: "POST", datos: f })
                .then(function () { nuevas.splice(nuevas.indexOf(f), 1); });
            });
          }, Promise.resolve());
        })
        .then(function () {
          invalidar(); cerrarModal(); avisar("Visita guardada"); ir(VOLVER || "visitas");
        })
        .catch(function (e) {
          err.textContent = e.message + (nuevas.length
            ? ". Faltan " + nuevas.length + " foto" + (nuevas.length === 1 ? "" : "s") +
              " por subir: pulsa Guardar otra vez cuando tengas cobertura."
            : "");
          err.hidden = false;
          btn.disabled = false; btn.textContent = "Guardar";
          pintarGaleria();
        });
    });
  }).catch(error);
}

/* ── Presupuestos y facturas ──────────────────────────────────────────── */
var ESTADOS_DOC = {
  presupuestos: ["borrador", "enviado", "firmado", "aceptado", "cancelado"],
  facturas: ["emitida", "cobrada", "anulada"],
  proformas: ["borrador", "enviada", "aceptada", "facturada", "anulada"]
};

var NOMBRE_DOC = {
  presupuestos: { uno: "presupuesto", nuevo: "Nuevo presupuesto" },
  proformas:    { uno: "proforma",    nuevo: "Nueva proforma" },
  facturas:     { uno: "factura",     nuevo: "Nueva factura" }
};

function claseEstadoDoc(e) {
  return ["aceptado", "aceptada", "cobrada", "facturada", "firmado"].indexOf(e) >= 0 ? "tag--verde"
       : (e === "cancelado" || e === "anulada") ? "tag--rojo" : "tag--amber";
}

function verDocumentos(clave) {
  var m = MODULOS[clave], tipo = m.tipo;
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) +
    NOMBRE_DOC[tipo].nuevo + "</button>";
  if (tipo === "presupuestos" && esAdmin()) {
    $("#vista-acciones").innerHTML =
      '<button class="btn btn--fant" id="btn-condiciones">' + svg(ico.doc) + "Condiciones</button>" +
      $("#vista-acciones").innerHTML;
    $("#btn-condiciones").addEventListener("click", editarCondiciones);
  }
  // Con la lista filtrada por una obra (el enlace de la tabla de Obras), lo
  // nuevo sale ya con esa obra y su cliente puestos.
  $("#btn-nuevo").addEventListener("click", function () {
    var oid = (FILTRO[clave] || {}).obra;
    var obra = oid && oid !== "sin" && (cache.obras || []).filter(function (o) { return String(o.id) === String(oid); })[0];
    // El orden del flujo: el presupuesto sale de una visita y la factura de
    // una obra. Con la lista ya filtrada por una obra, la factura es de esa.
    if (tipo === "presupuestos") return nuevoPresupuesto();
    if (tipo === "facturas") return obra ? facturaDeObra(obra) : nuevaFactura();
    editarDocumento(tipo, null, obra ? { obra_id: obra.id, cliente_id: obra.cliente_id || null } : null);
  });

  Promise.all([api("/api/admin/documentos/" + tipo), cargarRef("clientes"), cargarRef("obras")]
              .concat(esAdmin() ? [cargarRef("equipo")] : []))
    .then(function (res) {
      var docs = res[0].filter(deSociedad);
      if (!docs.length) {
        $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">Todavía no hay ' +
          esc(m.titulo.toLowerCase()) + ". Pulsa el botón de arriba para crear el primero.</div></div>";
        return;
      }
      // Filtros (cliente, obra de ese cliente, estado y búsqueda) y resumen por
      // estado de lo que queda, como en Gastos. Se conservan al volver.
      var est = FILTRO[clave] = FILTRO[clave] || { cliente: "", obra: "", estado: "" };
      $("#vista").innerHTML =
        '<div class="herr">' +
          (veClientes()
            ? '<input id="filtro-cliente" list="lista-filtro-cliente" autocomplete="off" class="herr__cliente"' +
              ' placeholder="Cliente: escribe para filtrar…" value="' + esc(est.cliente) + '">' +
              '<datalist id="lista-filtro-cliente">' + (cache.clientes || []).map(function (c) {
                return '<option value="' + esc(nombreCliente(c)) + '"></option>';
              }).join("") + "</datalist>"
            : "") +
          '<select id="filtro-obra" aria-label="Obra"></select>' +
          '<select id="filtro-estado" aria-label="Estado"><option value="">Todos los estados</option>' +
          ESTADOS_DOC[tipo].map(function (e) {
            return '<option value="' + esc(e) + '"' + (e === est.estado ? " selected" : "") + ">" + esc(e) + "</option>";
          }).join("") + "</select>" +
          '<input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar…">' +
        "</div>" +
        '<div id="tabla-resumen"></div>' +
        '<div class="tabla-caja"><div class="tabla-scroll" id="docs-tabla"></div>' +
        '<div class="tabla-suma" id="tabla-suma"></div></div>';

      function pintarObras() {
        var clis = clientesQueEncajan("clientes", est.cliente);
        var obras = (cache.obras || []).filter(function (o) {
          return !clis || clis.indexOf(String(o.cliente_id)) >= 0;
        });
        if (est.obra && est.obra !== "sin" && !obras.some(function (o) { return String(o.id) === est.obra; })) est.obra = "";
        $("#filtro-obra").innerHTML =
          '<option value="">' + (clis ? "Todas sus obras (" + obras.length + ")" : "Todas las obras") + "</option>" +
          '<option value="sin"' + (est.obra === "sin" ? " selected" : "") + ">Sin obra</option>" +
          obras.map(function (o) {
            return '<option value="' + o.id + '"' + (String(o.id) === est.obra ? " selected" : "") + ">" + esc(o.titulo) + "</option>";
          }).join("");
      }

      function repintar() {
        actualizarUrl({ cliente: est.cliente, obra: est.obra, estado: est.estado });
        var clis = clientesQueEncajan("clientes", est.cliente), q = llano($("#buscar").value);
        var vistas = docs.filter(function (d) {
          if (clis && clis.indexOf(String(d.cliente_id)) < 0) return false;
          if (est.obra === "sin" && d.obra_id) return false;
          if (est.obra && est.obra !== "sin" && String(d.obra_id) !== est.obra) return false;
          if (est.estado && d.estado !== est.estado) return false;
          return !q || llano([d.numero, d.cliente, d.cliente_final, d.obra, d.notas, d.estado, fecha(d.fecha)].join(" ")).indexOf(q) >= 0;
        });

        var por = {}, total = 0, base = 0;
        vistas.forEach(function (d) {
          por[d.estado] = por[d.estado] || { n: 0, t: 0 };
          por[d.estado].n++; por[d.estado].t += d.total || 0;
          total += d.total || 0; base += d.base || 0;
        });
        var cuantos = function (n) { return n + " " + (n === 1 ? NOMBRE_DOC[tipo].uno : m.titulo.toLowerCase()); };
        $("#tabla-resumen").innerHTML = '<div class="metricas">' +
          ESTADOS_DOC[tipo].map(function (e) {
            var x = por[e] || { n: 0, t: 0 };
            return metrica(eur(x.t), e + " · " + cuantos(x.n), claseEstadoDoc(e).replace("tag--", "metrica--").replace("metrica--amber", ""));
          }).join("") +
          metrica(eur(total), "Total · " + cuantos(vistas.length), "metrica--azul") + "</div>";
        $("#tabla-suma").innerHTML = "Total de lo que se ve: <b>" + eur(total) + "</b>" +
          ' <span style="color:var(--muted)">· base ' + eur(base) + " · IVA " + eur(total - base) + "</span>";

        if (!vistas.length) {
          $("#docs-tabla").innerHTML = '<div class="vacia">Nada con estos filtros.</div>';
          return;
        }
        // En Presupuestos y Facturas no hace falta (pedido el 2026-12-28); en proformas, sí.
        var conResp = esAdmin() && tipo === "proformas";
        var h = "<table><thead><tr>" +
          "<th>Número</th><th>Cliente</th><th>Obra</th>" + (conResp ? "<th>Responsable</th>" : "") +
          "<th>Fecha</th><th>Estado</th>" +
          '<th class="num">Base</th><th class="num">IVA</th><th class="num">Total</th>' +
          '<th class="num">Acciones</th></tr></thead><tbody>';
        vistas.forEach(function (d) {
          var clase = claseEstadoDoc(d.estado);
          h += "<tr><td><b>" + (esc(d.numero) || "#" + d.id) + "</b>" + tagSociedad(d.sociedad_id) +
               '<div style="font-size:.78rem;color:var(--muted-2)">' + d.n_lineas +
               " línea" + (d.n_lineas === 1 ? "" : "s") + "</div></td>" +
               "<td>" + (d.cliente && d.cliente_id && puedeVer("clientes")
                 ? enlaceFicha("ficha_cliente", d.cliente_id, esc(d.cliente)) : esc(d.cliente) || "—") +
               (d.cliente_final ? '<div style="font-size:.78rem;color:var(--muted-2)">para ' +
                 (d.cliente_final_id && puedeVer("clientes")
                   ? enlaceFicha("ficha_cliente", d.cliente_final_id, esc(d.cliente_final)) : esc(d.cliente_final)) + "</div>" : "") +
               "</td><td>" + (esc(d.obra) || "—") + "</td>" +
               (conResp ? "<td>" + (esc(nombreDe("equipo", d.usuario_id)) || "—") + "</td>" : "") +
               "<td>" + esc(fecha(d.fecha)) + "</td>" +
               '<td><span class="tag ' + clase + '">' + esc(d.estado) + "</span></td>" +
               '<td class="num">' + eur(d.base) + '</td>' +
               '<td class="num" style="color:var(--muted)">' + eur(d.iva) + "</td>" +
               '<td class="num"><b>' + eur(d.total) + "</b></td>" +
               '<td class="acciones">' +
               (tipo === "presupuestos" && !d.firmado_el && d.estado !== "cancelado"
                 ? '<button data-firmar="' + d.id + '" title="Enviar al cliente para que lo firme">' +
                   svg(ico.firma) + "</button>"
                 : "") +
               (tipo === "presupuestos" && (d.firmado_el || d.firmas_previas)
                 ? '<button data-verfirma="' + d.id + '" title="' +
                   (d.firmado_el ? "Ver la firma del cliente" : "Ver las firmas de antes de editarlo") +
                   '">' + svg(ico.firma) + "</button>"
                 : "") +
               (tipo === "presupuestos" && !d.firmado_el && d.estado !== "aceptado" && d.estado !== "cancelado"
                 ? '<button data-aceptar="' + d.id + '" title="Marcar como aceptado">' + svg(ico.ok) + "</button>"
                 : "") +
               (tipo === "presupuestos" && d.estado !== "cancelado"
                 ? '<button data-cancelar="' + d.id + '" title="Cancelar el presupuesto">' + svg(ico.no) + "</button>"
                 : "") +
               (d.visita_id && puedeVer("visitas")
                 ? '<button data-visita="' + d.visita_id + '" title="Ver la visita: notas y fotos">' +
                   svg(ico.camara) + "</button>"
                 : "") +
               '<button data-pdf="' + d.id + '" data-num="' + esc(d.numero || "") +
                 '" title="Descargar PDF">' + svg(ico.descarga) + "</button>" +
               (tipo === "presupuestos" && puedeVer("proformas")
                 ? '<button data-proforma="' + d.id + '" title="Crear proforma">' + svg(ico.proforma) + "</button>"
                 : "") +
               (tipo === "presupuestos" && !d.obra_id && d.estado !== "cancelado" && puedeVer("obras")
                 ? '<button data-crearobra="' + d.id + '" title="Paso 3: crear la obra de este presupuesto">' + svg(ico.obra) + "</button>"
                 : "") +
               // Se factura una obra: sin obra no hay botón (paso 3 antes del 4).
               (tipo !== "facturas" && d.obra_id && puedeVer("facturas")
                 ? '<button data-facturar="' + d.id + '" title="Convertir en factura">' + svg(ico.recibo) + "</button>"
                 : "") +
               '<button data-editar="' + d.id + '" title="' +
                 (d.firmado_el ? "Editar: la firma se archiva y vuelve a borrador" : "Editar") +
                 '">' + svg(ico.lapiz) + "</button>" +
               // Borrar un presupuesto firmado no: se llevaría por delante la
               // prueba de lo que aceptó el cliente. Para eso está cancelarlo.
               (d.firmado_el
                 ? ""
                 : '<button class="borrar" data-borrar="' + d.id + '" title="Borrar">' +
                   svg(ico.papelera) + "</button>") +
               "</td></tr>";
        });
        $("#docs-tabla").innerHTML = h + "</tbody></table>";
        activarEnlacesFicha($("#docs-tabla"));
        enganchar();
      }

      function enganchar() {
        $$("[data-pdf]").forEach(function (b) {
          b.addEventListener("click", function () {
            descargarPdf(tipo, b.dataset.pdf, b.dataset.num);
          });
        });
        $$("[data-visita]").forEach(function (b) {
          b.addEventListener("click", function () { abrirVisita(Number(b.dataset.visita)); });
        });
        $$("[data-crearobra]").forEach(function (b) {
          b.addEventListener("click", function () {
            obraParaPresupuesto(docs.filter(function (x) { return String(x.id) === b.dataset.crearobra; })[0]);
          });
        });
        $$("[data-aceptar]").forEach(function (b) {
          b.addEventListener("click", function () {
            b.disabled = true;
            api("/api/admin/documentos/" + tipo + "/" + b.dataset.aceptar + "/estado",
                { metodo: "POST", datos: { estado: "aceptado" } })
              .then(function () {
                avisar("Presupuesto aceptado"); ir(clave);
                return api("/api/admin/documentos/" + tipo + "/" + b.dataset.aceptar)
                  .then(function (p) { obraSiAceptado(null, p); });
              })
              .catch(function (e) { b.disabled = false; avisar(e.message, "err"); });
          });
        });
        $$("[data-cancelar]").forEach(function (b) {
          b.addEventListener("click", function () { cancelarPresupuesto(tipo, b.dataset.cancelar, clave); });
        });
        $$("[data-firmar]").forEach(function (b) {
          b.addEventListener("click", function () {
            var d = docs.filter(function (x) { return String(x.id) === b.dataset.firmar; })[0];
            enviarAFirmar(d, clave);
          });
        });
        $$("[data-verfirma]").forEach(function (b) {
          b.addEventListener("click", function () {
            var d = docs.filter(function (x) { return String(x.id) === b.dataset.verfirma; })[0];
            verFirma(d);
          });
        });
        $$("[data-editar]").forEach(function (b) {
          b.addEventListener("click", function () { editarDocumento(tipo, b.dataset.editar); });
        });
        $$("[data-borrar]").forEach(function (b) {
          b.addEventListener("click", function () {
            modal("Confirmar borrado",
              "<p style='color:var(--muted)'>Se va a borrar este documento y todas sus líneas. No se puede deshacer.</p>",
              '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
              '<button class="btn btn--peligro" id="b-si">Borrar</button>');
            $("#b-no").addEventListener("click", cerrarModal);
            $("#b-si").addEventListener("click", function () {
              api("/api/admin/documentos/" + tipo + "/" + b.dataset.borrar, { metodo: "DELETE" })
                .then(function () { cerrarModal(); ir(clave); }).catch(error);
            });
          });
        });
        $$("[data-facturar]").forEach(function (b) {
          b.addEventListener("click", function () {
            modal("Convertir en factura",
              "<p style='color:var(--muted)'>Se creará una factura con las mismas líneas y " +
                (tipo === "presupuestos" ? "el presupuesto quedará como <b>aceptado</b>."
                                         : "la proforma quedará como <b>facturada</b>.") + "</p>",
              '<button class="btn btn--fant" id="fa-no">Cancelar</button>' +
              '<button class="btn btn--amber" id="fa-si">Crear factura</button>');
            $("#fa-no").addEventListener("click", cerrarModal);
            $("#fa-si").addEventListener("click", function () {
              api("/api/admin/documentos/" + tipo + "/" + b.dataset.facturar + "/facturar",
                  { metodo: "POST" })
                .then(function () { cerrarModal(); ir("facturas"); })
                .catch(function (e) { cerrarModal(); error(e); });
            });
          });
        });
        $$("[data-proforma]").forEach(function (b) {
          b.addEventListener("click", function () {
            modal("Crear proforma",
              "<p style='color:var(--muted)'>Se creará una factura proforma con las mismas líneas, " +
              "con su propia numeración, y el presupuesto quedará como <b>aceptado</b>. " +
              "La proforma no cuenta en la contabilidad: no es una factura.</p>",
              '<button class="btn btn--fant" id="pf-no">Cancelar</button>' +
              '<button class="btn btn--amber" id="pf-si">Crear proforma</button>');
            $("#pf-no").addEventListener("click", cerrarModal);
            $("#pf-si").addEventListener("click", function () {
              api("/api/admin/documentos/presupuestos/" + b.dataset.proforma + "/proforma",
                  { metodo: "POST" })
                .then(function () { cerrarModal(); ir("proformas"); })
                .catch(function (e) { cerrarModal(); error(e); });
            });
          });
        });
      }

      pintarObras();
      repintar();
      $("#filtro-cliente").addEventListener("input", function () { est.cliente = this.value; pintarObras(); repintar(); });
      $("#filtro-obra").addEventListener("change", function () { est.obra = this.value; repintar(); });
      $("#filtro-estado").addEventListener("change", function () { est.estado = this.value; repintar(); });
      $("#buscar").addEventListener("input", repintar);
    }).catch(error);
}

/* ── Tareas ───────────────────────────────────────────────────────────── */
// Lo que queda por hacer al terminar una obra. Hoy, una sola clase: pedirle la
// valoración al cliente. La crea el servidor al pasar la obra a «terminada» y
// avisa en la campanita hasta que se manda o se descarta.
var TAREAS_FILTRO = "pendiente";

// ¿Está el gasto esperando a que lo apruebe el administrador? Se mira por la
// clave del estado, no por el nombre, que se puede cambiar.
function gastoConClave(f, clave) {
  return (cache["listas/gasto-estados"] || []).some(function (e) {
    return e.clave === clave && e.nombre === f.estado;
  });
}
function gastoEnAprobacion(f) { return gastoConClave(f, "validacion"); }
// Varios gastos pagados de una vez. Se confirma antes, con el total delante; si
// hay más de un estado que cuente como pagado, se elige cuál.
function pagarGastos(filas) {
  var estados = (cache["listas/gasto-estados"] || []).filter(function (e) { return e.pagado; });
  if (!estados.length) { avisar("No hay ningún estado de pagado en Gastos › Estados", "err"); return; }
  var sinAprobar = filas.filter(gastoEnAprobacion).length;
  modal("Marcar como pagados",
    '<div class="aviso aviso--err" id="pg-err" hidden></div>' +
    '<p style="margin-top:0">' + esc(MODULOS.costes.seleccion.resumen(filas)) + " (IVA incluido)</p>" +
    (sinAprobar
      ? '<div class="aviso aviso--aviso">' + (sinAprobar === 1 ? "Uno está pendiente de aprobación: quedará aprobado y pagado."
          : sinAprobar + " están pendientes de aprobación: quedarán aprobados y pagados.") + "</div>" : "") +
    (estados.length > 1
      ? '<div class="campo"><label for="pg-estado">Estado</label><select id="pg-estado">' + estados.map(function (e) {
          return "<option>" + esc(e.nombre) + "</option>"; }).join("") + "</select></div>" : ""),
    '<button class="btn btn--fant" id="pg-no">Cancelar</button>' +
    '<button class="btn btn--amber" id="pg-si">Marcar como pagados</button>');
  $("#pg-no").addEventListener("click", cerrarModal);
  $("#pg-si").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    api("/api/admin/costes/pagar", { metodo: "POST", datos: {
      ids: filas.map(function (f) { return f.id; }),
      estado: $("#pg-estado") ? $("#pg-estado").value : estados[0].nombre
    } }).then(function (r) {
      invalidar(); cerrarModal(); actualizarCampana();
      avisar(plural(r.pagados, "gasto pagado", "gastos pagados"));
      ir("costes");
    }).catch(function (e) {
      $("#pg-err").textContent = e.message; $("#pg-err").hidden = false;
      btn.disabled = false;
    });
  });
}
// Opciones del filtro de fechas: cada año con los meses que tienen algo,
// del más reciente al más antiguo. Lo elegido sale aunque no tenga filas.
function opcionesMes(filas, elegido) {
  var hay = {};
  filas.forEach(function (f) { var m = String(f.fecha || "").slice(0, 7); if (/^\d{4}-\d{2}$/.test(m)) hay[m] = 1; });
  if (/^\d{4}-\d{2}$/.test(elegido || "")) hay[elegido] = 1;
  var anios = {};
  Object.keys(hay).forEach(function (m) { anios[m.slice(0, 4)] = 1; });
  if (/^\d{4}$/.test(elegido || "")) anios[elegido] = 1;
  var op = function (v, t) {
    return '<option value="' + v + '"' + (v === (elegido || "") ? " selected" : "") + ">" + esc(t) + "</option>";
  };
  return op("", "Todas las fechas") + Object.keys(anios).sort().reverse().map(function (a) {
    return op(a, "Todo " + a) + Object.keys(hay).filter(function (m) { return m.slice(0, 4) === a; })
      .sort().reverse().map(function (m) { return op(m, "· " + textoMes(m)); }).join("");
  }).join("");
}
// «2026-12» → «diciembre de 2026»; «2026» → «año 2026».
function textoMes(p) {
  var MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
             "septiembre", "octubre", "noviembre", "diciembre"];
  var m = /^(\d{4})(?:-(\d{2}))?$/.exec(p || "");
  if (!m) return p;
  return m[2] ? MES[Number(m[2]) - 1] + " de " + m[1] : "año " + m[1];
}
function esManoDeObra(nombre) { return String(nombre || "").trim().toLowerCase() === "mano de obra"; }
function esTareaCita(t) { return t.tipo === "cita" || t.tipo === "cita_borrada"; }
// De una cita borrada ya no queda la cita: lo que se enseña va en la tarea.
function datosCita(t) {
  if (t.tipo !== "cita_borrada") {
    return { titulo: t.cita_titulo, inicio: t.cita_inicio, direccion: t.cita_direccion };
  }
  try { return JSON.parse(t.cambios || "{}"); } catch (e) { return {}; }
}
function esTareaGasto(t) { return t.tipo === "validar_gasto" || t.tipo === "editar_gasto"; }

function textoLineas(g) {
  return lineasDe(g).map(function (l, i) {
    return (l.concepto || "Línea " + (i + 1)) + ": " + eur(conIva(l)) + " (IVA " + l.iva + " %)";
  }).join(" · ");
}

// Cómo se lee un valor de un gasto en la tarea de aprobar su edición.
function valorGasto(c, v, iva) {
  if (v === null || v === undefined || v === "") {
    return c === "obra_id" ? "Sin obra" : "—";
  }
  if (c === "importe") return eur(Number(v) * (1 + (Number(iva) || 0) / 100)) + " (IVA incl.)";
  if (c === "iva") return String(Math.round(v * 100) / 100).replace(".", ",") + " %";
  if (c === "lineas") return textoLineas({ lineas: v });
  if (c === "fecha") return fecha(v);
  if (c === "obra_id") return nombreDe("obras", v);
  if (c === "profesional_id") return nombreDe("profesionales", v);
  if (c === "proveedor_id") return nombreDe("proveedores", v);
  return String(v);
}

// La tarea de aprobar un gasto o una edición de gasto (solo el administrador).
function abrirTareaGasto(t) {
  var edicion = t.tipo === "editar_gasto";
  var cambios = {};
  try { cambios = JSON.parse(t.cambios || "{}"); } catch (e) { cambios = {}; }
  Promise.all([cargarRef("costes"), cargarRef("obras"), cargarRef("profesionales"), cargarRef("proveedores")])
    .catch(function () { return []; })
    .then(function () {
      var g = (cache.costes || []).filter(function (x) { return x.id === t.coste_id; })[0];
      var pendiente = t.estado === "pendiente";
      var etiquetas = {};
      MODULOS.costes.campos.forEach(function (c) { etiquetas[c.c] = c.t; });
      etiquetas.importe = "Total"; etiquetas.iva = "IVA"; etiquetas.lineas = "Líneas";
      var cuerpo = '<div class="aviso aviso--err" id="tg-err" hidden></div>';
      if (!g) {
        cuerpo += "<p style='color:var(--muted)'>Ese gasto ya no existe.</p>";
      } else {
        cuerpo += '<p style="color:var(--muted);line-height:1.55">' +
          esc(t.solicita || "Un miembro") + (edicion ? " solicita modificar este gasto:" : " ha apuntado este gasto:") + "</p>" +
          '<div class="tabla-caja"><table><tbody>' +
          "<tr><th>Concepto</th><td>" + esc(g.concepto) + "</td></tr>" +
          "<tr><th>Obra</th><td>" + esc(valorGasto("obra_id", g.obra_id)) + "</td></tr>" +
          "<tr><th>Fecha</th><td>" + esc(fecha(g.fecha)) + "</td></tr>" +
          "<tr><th>Total</th><td>" + esc(valorGasto("importe", g.importe, g.iva)) + "</td></tr>" +
          (lineasDe(g).length ? "<tr><th>Líneas</th><td>" + esc(textoLineas(g)) + "</td></tr>" : "") +
          "<tr><th>Categoría</th><td>" + esc(g.categoria || "—") + "</td></tr>" +
          "<tr><th>Estado</th><td>" + esc(g.estado || "—") + "</td></tr>" +
          "</tbody></table></div>" +
          ((g.fotos || []).length || (g.archivos || []).length
            ? '<h3 style="margin:16px 0 8px">Tique</h3><div class="fotos" id="tg-fotos">' +
              (g.fotos || []).map(function (f) {
                return '<div class="foto"><button type="button" class="foto__ver" data-ver="' + f + '" title="Ver en grande">' +
                  '<img alt="" data-foto="costes/' + g.id + "/" + f + '/m"></button></div>';
              }).join("") + "</div>" +
              '<div class="adjuntos">' + (g.archivos || []).map(function (a) {
                return '<div class="adjunto"><button type="button" class="adjunto__nombre" data-bajar="' + a.id + '" title="Descargar">' +
                  svg(ico.clip) + "<span>" + esc(a.nombre) + "</span><small>" + tamanoLegible(a.tamano) + "</small></button></div>";
              }).join("") + "</div>"
            : '<p style="color:var(--muted-2);font-size:.88rem;margin-top:10px">Sin tique adjunto.</p>');
        if (edicion) {
          var iva = cambios.iva !== undefined ? cambios.iva : g.iva;
          cuerpo += '<h3 style="margin:16px 0 8px">Cambios que solicita</h3>' +
            '<div class="tabla-caja"><table><thead><tr><th>Campo</th><th>Ahora</th><th>Pasaría a</th></tr></thead><tbody>' +
            Object.keys(cambios).map(function (c) {
              return "<tr><td>" + esc(etiquetas[c] || c) + "</td><td>" + esc(valorGasto(c, g[c], g.iva)) +
                "</td><td><b>" + esc(valorGasto(c, cambios[c], iva)) + "</b></td></tr>";
            }).join("") + "</tbody></table></div>" +
            (t.motivo ? '<p style="line-height:1.55"><b>Motivo:</b> ' + esc(t.motivo) + "</p>" : "");
        }
      }
      if (!pendiente) cuerpo += '<p style="margin:12px 0 0">' + estadoTarea(t) + "</p>";
      modal(t.titulo, cuerpo,
        (pendiente && g
          ? '<button class="btn btn--fant btn--sm" id="tg-rechazar" style="margin-right:auto">Rechazar</button>' +
            '<button class="btn btn--fant" id="tg-no">Cerrar</button>' +
            '<button class="btn btn--amber" id="tg-si">' + (edicion ? "Aprobar modificación" : "Aprobar gasto") + "</button>"
          : '<button class="btn btn--fant" id="tg-no">Cerrar</button>'), true);
      $("#tg-no").addEventListener("click", cerrarModal);
      if (g) {
        if ($("#tg-fotos")) pintarFotos($("#tg-fotos"));
        $$("#modal [data-ver]").forEach(function (b) {
          b.addEventListener("click", function () { verFotoGrande("costes/" + g.id, b.dataset.ver); });
        });
        $$("#modal [data-bajar]").forEach(function (b) {
          var a = (g.archivos || []).filter(function (x) { return String(x.id) === b.dataset.bajar; })[0];
          b.addEventListener("click", function () { descargarAdjunto("costes/" + g.id + "/archivos/" + a.id, a.nombre); });
        });
      }
      function listo(msg) {
        cerrarModal(); invalidar(); avisar(msg); actualizarCampana();
        if (vistaActual === "tareas") verTareas();
      }
      function fallo(e) { var el = $("#tg-err"); el.textContent = e.message; el.hidden = false; }
      if ($("#tg-si")) $("#tg-si").addEventListener("click", function () {
        this.disabled = true;
        api("/api/admin/tareas/" + t.id + "/aprobar", { metodo: "POST" })
          .then(function () { listo(edicion ? "Modificación aplicada" : "Gasto aprobado: pendiente de cobro"); })
          .catch(fallo);
      });
      if ($("#tg-rechazar")) $("#tg-rechazar").addEventListener("click", function () {
        api("/api/admin/tareas/" + t.id + "/estado", { metodo: "PUT", datos: { estado: "descartada" } })
          .then(function () { listo(edicion ? "Modificación rechazada: el gasto vuelve a su estado" : "Tarea rechazada"); })
          .catch(fallo);
      });
    });
}

// Aviso de una cita nueva en una obra que lleva quien la recibe.
function abrirTareaCita(t) {
  var pendiente = t.estado === "pendiente", borrada = t.tipo === "cita_borrada", dc = datosCita(t);
  var accion = borrada ? "borrado" : "puesto";
  modal(t.titulo,
    '<div class="aviso aviso--err" id="tc-err" hidden></div>' +
    '<p style="color:var(--muted);line-height:1.55">' +
      (YO && t.solicita_id === YO.id ? "Has " + accion : esc(t.solicita || "Alguien del equipo") + " ha " + accion) +
      " una cita" + (t.obra ? " en la obra <b>" + esc(t.obra) + "</b>" : "") + ".</p>" +
    (dc.titulo
      ? '<div class="tabla-caja"><table><tbody>' +
        "<tr><th>" + (borrada ? "Qué era" : "Qué es") + "</th><td>" + esc(dc.titulo) + "</td></tr>" +
        "<tr><th>Cuándo</th><td>" + esc(fechaHora(dc.inicio)) + "</td></tr>" +
        (dc.direccion && dc.direccion.replace(/[ ,]/g, "")
          ? "<tr><th>Dónde</th><td>" + esc(dc.direccion) + "</td></tr>" : "") +
        "</tbody></table></div>"
      : "<p style='color:var(--muted)'>La cita ya no existe.</p>") +
    (pendiente ? "" : '<p style="margin:12px 0 0">' + estadoTarea(t) + "</p>"),
    (pendiente
      ? '<button class="btn btn--fant btn--sm" id="tc-descartar" style="margin-right:auto">Descartar</button>' +
        '<button class="btn btn--fant" id="tc-agenda">Ver en la agenda</button>' +
        '<button class="btn btn--amber" id="tc-hecha">Entendido</button>'
      : '<button class="btn btn--fant" id="tc-agenda">Ver en la agenda</button>' +
        '<button class="btn btn--amber" id="tc-no">Cerrar</button>'));
  function estado(nuevo, msg) {
    api("/api/admin/tareas/" + t.id + "/estado", { metodo: "PUT", datos: { estado: nuevo } })
      .then(function () {
        cerrarModal(); invalidar(); avisar(msg); actualizarCampana();
        if (vistaActual === "tareas") verTareas();
      })
      .catch(function (e) { var el = $("#tc-err"); el.textContent = e.message; el.hidden = false; });
  }
  if ($("#tc-no")) $("#tc-no").addEventListener("click", cerrarModal);
  $("#tc-agenda").addEventListener("click", function () { cerrarModal(); ir("agenda"); });
  if ($("#tc-hecha")) $("#tc-hecha").addEventListener("click", function () { estado("hecha", "Tarea hecha"); });
  if ($("#tc-descartar")) $("#tc-descartar").addEventListener("click", function () { estado("descartada", "Tarea descartada"); });
}

function estadoTarea(t) {
  if (t.estado === "pendiente") return '<span class="tag tag--amber">Pendiente</span>';
  if (t.estado === "descartada") return '<span class="tag">' + (esTareaGasto(t) ? "Rechazada" : "Descartada") + "</span>";
  return '<span class="tag tag--verde">Hecha' +
    (t.canal === "correo" ? " · por correo" : t.canal === "whatsapp" ? " · por WhatsApp" : "") + "</span>";
}

// Mandarla no cierra la tarea (eso es «Ya la pedí»): se apunta por dónde y cuándo.
function enviadaTarea(t) {
  if (!t.enviada_el) return "";
  return "Enviada por " + (t.canal === "correo" ? "correo" : "WhatsApp") + " " + hace(t.enviada_el);
}

function verTareas() {
  api("/api/admin/tareas").then(function (tareas) {
    var n = tareas.filter(function (t) { return t.estado === "pendiente"; }).length;
    $("#vista").innerHTML =
      '<div class="herr"><select id="tr-filtro" aria-label="Estado">' +
        '<option value="pendiente">Pendientes (' + n + ")</option>" +
        '<option value="hecha">Hechas</option><option value="descartada">Descartadas</option>' +
        '<option value="">Todas</option></select></div>' +
      '<div class="vis-lista" id="tr-lista"></div>';
    $("#tr-filtro").value = TAREAS_FILTRO;
    function pintar() {
      var filas = tareas.filter(function (t) { return !TAREAS_FILTRO || t.estado === TAREAS_FILTRO; });
      var caja = $("#tr-lista");
      if (!filas.length) {
        caja.innerHTML = '<div class="vacia">' + (TAREAS_FILTRO === "pendiente"
          ? (esAdmin()
              ? "No hay nada pendiente. Aquí salen pedir la valoración al cliente cuando una obra pasa a «terminada», " +
                "las citas de tus obras y aprobar los gastos y las modificaciones que solicitan los miembros."
              : "No tienes nada pendiente. Aquí te irá saliendo lo que tengas que hacer o revisar.")
          : "No hay tareas en este estado.") + "</div>";
        return;
      }
      caja.innerHTML = filas.map(function (t) {
        return '<button type="button" class="vis-item" data-tarea="' + t.id + '">' +
          '<span class="vis-item__foto tarea__ico">' + svg(esTareaGasto(t) ? ico.euro : esTareaCita(t) ? ico.calendario : ico.estrella) + "</span>" +
          '<span class="vis-item__txt"><b>' + esc(t.titulo) + "</b>" +
            (esTareaCita(t)
              ? "<small>" + esc((t.tipo === "cita_borrada" ? "Borrada · " : "") + fechaHora(datosCita(t).inicio)) + "</small>" +
                "<small>" + esc(t.obra || "") + (t.solicita ? " · de " + esc(t.solicita) : "") + "</small>"
              : esTareaGasto(t)
              ? "<small>" + esc("De " + (t.solicita || "un miembro")) + "</small>" +
                "<small>" + esc(t.obra || "Sin obra") + "</small>"
              : "<small>" + esc(t.cliente || "Sin cliente") + "</small>" +
                "<small>" + esc(t.obra || "Sin obra") + "</small>") +
            '<span class="vis-item__presu">' + estadoTarea(t) +
              '<small class="tarea__cuando">' + esc(t.estado === "pendiente"
                ? (enviadaTarea(t) || hace(t.creado)) : hace(t.hecha_el)) +
              "</small></span>" +
          "</span></button>";
      }).join("");
      $$("[data-tarea]", caja).forEach(function (b) {
        b.addEventListener("click", function () { abrirTarea(Number(b.dataset.tarea)); });
      });
    }
    pintar();
    $("#tr-filtro").addEventListener("change", function () { TAREAS_FILTRO = this.value; pintar(); });
  }).catch(error);
}

// La tarea abierta: a quién se le pide y por dónde. Cada canal se ofrece solo
// si hay a dónde mandarlo; desactivado se sigue viendo, con lo que falta.
function abrirTarea(id) {
  api("/api/admin/tareas").then(function (lista) {
    var t = lista.filter(function (x) { return x.id === id; })[0];
    if (!t) return avisar("Esa tarea ya no existe", "err");
    if (esTareaGasto(t)) return abrirTareaGasto(t);
    if (esTareaCita(t)) return abrirTareaCita(t);
    var email = String(t.email || "").trim();
    var tel = telefonoWhatsApp(t.telefono);
    var sinCliente = "La obra no tiene cliente";
    var hecha = t.estado !== "pendiente";
    var otraVez = hecha || t.enviada_el;

    function opcion(canal, icono, titulo, destino, falta) {
      return '<button type="button" class="envio' + (destino ? "" : " envio--off") + '" data-canal="' + canal + '"' +
        (destino ? "" : " disabled") + ">" + svg(icono) +
        "<span><b>" + esc(titulo) + "</b><small>" + esc(destino || falta) + "</small></span></button>";
    }
    modal("Pedir valoración" + (t.cliente ? " a " + t.cliente : ""),
      '<div class="aviso aviso--err" id="tr-err" hidden></div>' +
      '<p style="color:var(--muted);line-height:1.55">Se ha terminado la obra <b>' + esc(t.obra || "sin obra") +
      "</b>" + (t.fecha_fin_real ? " (" + esc(fechaYHora(t.fecha_fin_real)) + ")" : "") +
      ". Mándale al cliente el enlace para que deje su valoración en Google.</p>" +
      (hecha ? '<p style="margin:0 0 6px">' + estadoTarea(t) + ' <small style="color:var(--muted-2)">' +
               esc(fecha(t.hecha_el)) + "</small></p>" : "") +
      (t.enviada_el && !hecha
        ? '<p style="color:var(--muted);line-height:1.55">' + esc(enviadaTarea(t)) +
          ". Cuando des la petición por hecha, pulsa «Ya la pedí» y saldrá de pendientes.</p>"
        : t.resena_pedida && !hecha ? '<p style="color:var(--muted-2);font-size:.88rem">Ya se le pidió una reseña el ' +
               esc(fecha(t.resena_pedida)) + ".</p>" : "") +
      '<div class="envios">' +
        opcion("whatsapp", ico.whatsapp, otraVez ? "Otra vez por WhatsApp" : "Por WhatsApp", tel ? t.telefono : "",
               t.cliente_id ? (t.telefono ? "El teléfono de la ficha no parece válido" : "El cliente no tiene teléfono en su ficha")
                            : sinCliente) +
        opcion("correo", ico.buzon, otraVez ? "Otra vez por correo" : "Por correo", email,
               t.cliente_id ? "El cliente no tiene correo en su ficha" : sinCliente) +
      "</div>",
      (hecha
        ? '<button class="btn btn--fant btn--sm" id="tr-reabrir" style="margin-right:auto">Volver a pendiente</button>'
        : '<button class="btn btn--fant btn--sm" id="tr-descartar" style="margin-right:auto">Descartar</button>' +
          '<button class="btn btn--fant btn--sm" id="tr-hecha" title="La da por hecha y sale de pendientes">Ya la pedí</button>') +
      '<button class="btn btn--fant" id="tr-no">Cerrar</button>');
    $("#tr-no").addEventListener("click", cerrarModal);

    function listo(msg) {
      cerrarModal();
      invalidar();
      if (msg) avisar(msg);
      actualizarCampana();
      if (vistaActual === "tareas") verTareas();
    }
    function fallo(e) {
      $$(".envios [data-canal]").forEach(function (b) { b.classList.remove("is-cargando"); });
      // Sin el enlace de reseñas no hay nada que mandar: se pide y se vuelve.
      if (/enlace de reseñas/.test(e.message)) {
        cerrarModal();
        return configurarResenas(function () { abrirTarea(id); });
      }
      var err = $("#tr-err");
      if (!err) return avisar(e.message, "err");
      err.textContent = e.message; err.hidden = false;
    }
    function estado(nuevo, msg) {
      api("/api/admin/tareas/" + id + "/estado", { metodo: "PUT", datos: { estado: nuevo } })
        .then(function () { listo(msg); }).catch(fallo);
    }
    if ($("#tr-descartar")) $("#tr-descartar").addEventListener("click", function () { estado("descartada", "Tarea descartada"); });
    if ($("#tr-hecha")) $("#tr-hecha").addEventListener("click", function () { estado("hecha", "Tarea hecha"); });
    if ($("#tr-reabrir")) $("#tr-reabrir").addEventListener("click", function () { estado("pendiente", "Tarea pendiente otra vez"); });

    $$(".envios [data-canal]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (b.disabled || b.classList.contains("is-cargando")) return;
        b.classList.add("is-cargando");
        if (b.dataset.canal === "correo") {
          api("/api/admin/tareas/" + id + "/enviar", { metodo: "POST", datos: { canal: "correo" } })
            .then(function (r) { listo("Enviada a " + r.email + ". Sigue pendiente hasta que pulses «Ya la pedí»"); })
            .catch(fallo);
          return;
        }
        // WhatsApp sale del teléfono de quien lo manda. La ventana se abre
        // antes de ir al servidor: abierta después, el navegador la bloquea.
        var ventana = window.open("", "_blank");
        api("/api/admin/tareas/" + id + "/enviar", { metodo: "POST", datos: { canal: "whatsapp" } })
          .then(function (r) {
            var texto = textoResena({ nombre: r.nombre }, r.enlace);
            var url = "https://wa.me/" + tel + "?text=" + encodeURIComponent(texto);
            if (ventana) ventana.location.href = url;
            else avisar("El navegador no ha dejado abrir WhatsApp", "err");
            listo("WhatsApp abierto. Sigue pendiente hasta que pulses «Ya la pedí»");
          })
          .catch(function (e) { if (ventana) ventana.close(); fallo(e); });
      });
    });
  }).catch(function (e) { avisar(e.message, "err"); });
}

/* ── Firma del presupuesto ────────────────────────────────────────────── */
// Teléfono listo para wa.me: solo cifras y con prefijo de país. Un móvil
// español de 9 cifras lleva el 34 delante; si ya trae prefijo (+351, 0033…) se
// respeta. Si no salen al menos 9 cifras no es un teléfono que valga.
function telefonoWhatsApp(t) {
  var n = String(t || "").replace(/[^\d+]/g, "");
  if (n.indexOf("00") === 0) n = n.slice(2);
  n = n.replace(/\D/g, "");
  if (n.length === 9) n = "34" + n;
  return n.length >= 11 ? n : "";
}

function enviarAFirmar(d, clave) {
  var numero = d.numero || "#" + d.id;
  var cli = (cache.clientes || []).filter(function (c) { return c.id === d.cliente_id; })[0];
  var email = cli && String(cli.email || "").trim();
  var tel = cli && telefonoWhatsApp(cli.telefono);

  // Cada canal se ofrece solo si hay a dónde mandarlo. Desactivado se sigue
  // viendo, con el motivo: así se sabe qué falta en la ficha del cliente.
  function opcion(canal, icono, titulo, destino, falta) {
    return '<button type="button" class="envio' + (destino ? "" : " envio--off") + '" data-canal="' + canal + '"' +
      (destino ? "" : " disabled") + ">" + svg(icono) +
      "<span><b>" + esc(titulo) + "</b><small>" + esc(destino || falta) + "</small></span></button>";
  }
  var sinCliente = "El presupuesto no tiene cliente";
  modal("Mandar a firmar " + numero,
    '<div class="aviso aviso--err" id="fm-err" hidden></div>' +
    '<p style="color:var(--muted);line-height:1.55">Le llega al cliente un enlace privado donde ' +
    "puede leer el presupuesto con sus condiciones y firmarlo desde el móvil. " +
    "Al firmar se guarda el PDF tal cual, con la fecha, la hora y su firma.</p>" +
    '<div class="envios">' +
      opcion("correo", ico.buzon, "Por correo", email, cli ? "El cliente no tiene correo en su ficha" : sinCliente) +
      opcion("whatsapp", ico.whatsapp, "Por WhatsApp", tel ? cli.telefono : "",
             cli ? (cli.telefono ? "El teléfono de la ficha no parece válido" : "El cliente no tiene teléfono en su ficha")
                 : sinCliente) +
    "</div>" +
    '<p style="color:var(--muted-2);font-size:.88rem;line-height:1.55">Mientras no lo firme puedes ' +
    "seguir editándolo. Si lo editas después de firmado, la firma se archiva y hay que volver a mandárselo.</p>",
    '<button class="btn btn--fant btn--sm" id="fm-enlace" style="margin-right:auto">Solo copiar el enlace</button>' +
    '<button class="btn btn--fant" id="fm-no">Cancelar</button>');
  $("#fm-no").addEventListener("click", cerrarModal);

  function fallo(e) {
    var err = $("#fm-err");
    if (!err) return avisar(e.message, "err");
    err.textContent = e.message; err.hidden = false;
    $$(".envios [data-canal]").forEach(function (b) { b.classList.remove("is-cargando"); });
  }
  function pedir(canal) {
    return api("/api/admin/documentos/presupuestos/" + d.id + "/enviar-firma",
               { metodo: "POST", datos: { canal: canal } });
  }

  $$(".envios [data-canal]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.disabled || b.classList.contains("is-cargando")) return;
      b.classList.add("is-cargando");
      if (b.dataset.canal === "correo") {
        pedir("correo").then(function (r) {
          cerrarModal();
          if (r.enviado) { avisar("Enviado a " + r.email); ir(clave); return; }
          // Si el correo falla, el enlace se enseña para pasarlo a mano.
          enlaceParaCopiar(numero, r.enlace, r.motivo);
          ir(clave);
        }).catch(fallo);
        return;
      }
      // WhatsApp se abre desde aquí, con el mensaje ya escrito, y sale del
      // teléfono de quien lo manda. La ventana se abre antes de pedir el enlace:
      // abierta después de esperar al servidor, el navegador la bloquea.
      var ventana = window.open("", "_blank");
      pedir("whatsapp").then(function (r) {
        var nombre = String(r.nombre || "").split(" ")[0];
        var texto = "Hola" + (nombre ? " " + nombre : "") + ", te paso el presupuesto " + numero +
          " de Loureiro Soluciones. Puedes leerlo y, si estás de acuerdo, firmarlo desde el móvil aquí:\n" +
          r.enlace + "\n\nEl enlace es personal, no lo compartas.";
        var url = "https://wa.me/" + tel + "?text=" + encodeURIComponent(texto);
        cerrarModal();
        if (ventana) ventana.location.href = url;
        else enlaceParaCopiar(numero, r.enlace, "El navegador no ha dejado abrir WhatsApp.");
        ir(clave);
      }).catch(function (e) { if (ventana) ventana.close(); fallo(e); });
    });
  });

  $("#fm-enlace").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    pedir("whatsapp").then(function (r) {
      cerrarModal();
      enlaceParaCopiar(numero, r.enlace, "");
      ir(clave);
    }).catch(function (e) { btn.disabled = false; fallo(e); });
  });
}

function enlaceParaCopiar(numero, enlace, motivo) {
  modal("Pásale el enlace al cliente",
    '<p style="color:var(--muted);line-height:1.55">' + esc(motivo || "") +
    " Puedes mandárselo por WhatsApp. Con él lee el presupuesto " + esc(numero) + " y lo firma.</p>" +
    '<div class="ag-url"><input id="fm-url" readonly value="' + esc(enlace) + '">' +
    '<button class="btn btn--fant btn--sm" id="fm-copiar">Copiar</button></div>',
    '<button class="btn btn--amber" id="fm-ok">Hecho</button>');
  $("#fm-ok").addEventListener("click", cerrarModal);
  $("#fm-copiar").addEventListener("click", function () {
    var inp = $("#fm-url");
    inp.select();
    var hecho = function () { avisar("Enlace copiado"); };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(inp.value).then(hecho, function () { document.execCommand("copy"); hecho(); });
    } else { document.execCommand("copy"); hecho(); }
  });
}

function verFirma(d) {
  api("/api/admin/documentos/presupuestos/" + d.id + "/firma").then(function (f) {
    var fila = function (k, v) {
      return "<tr><td style='color:var(--muted);white-space:nowrap;padding:6px 14px 6px 0'>" + esc(k) +
             "</td><td style='word-break:break-all'>" + esc(v || "—") + "</td></tr>";
    };
    // Las firmas archivadas: las que tenía antes de que se editara. Se enseñan
    // con su fecha y su PDF, que es lo que prueba qué aceptó aquel día.
    var antes = (f.anteriores || []).map(function (a) {
      return '<div style="border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:10px">' +
        "<b>" + esc(a.firmante_nombre || "Sin nombre") + "</b>" +
        '<span style="color:var(--muted-2)"> · firmado el ' + esc(fecha(a.firmado_el)) +
        " · archivado el " + esc(fecha(a.anulada_el)) + "</span>" +
        '<div style="color:var(--muted);font-size:.82rem;word-break:break-all;margin-top:6px">' +
        "Huella del PDF: " + esc(a.hash_pdf || "—") + "</div>" +
        '<button class="btn btn--fant btn--sm" data-pdffirma="' + a.id +
        '" style="margin-top:9px">' + svg(ico.descarga) + "Descargar lo que firmó</button></div>";
    }).join("");

    modal("Firma de " + esc(d.numero || "#" + d.id),
      (f.firmado_el
        ? (f.imagen
            ? '<div style="background:#fff;border-radius:10px;padding:10px;margin-bottom:16px;text-align:center">' +
              '<img src="' + esc(f.imagen) + '" alt="Firma del cliente" style="max-width:100%;height:110px;object-fit:contain"></div>'
            : "") +
          '<div class="tabla-caja"><div class="tabla-scroll"><table><tbody>' +
          fila("Firmado por", f.firmante_nombre) +
          fila("NIF", f.firmante_nif) +
          fila("Fecha y hora (UTC)", f.firmado_el) +
          fila("Dirección IP", f.ip) +
          fila("Navegador", f.agente) +
          fila("Huella del documento", f.huella) +
          fila("Huella del PDF firmado", f.hash_pdf) +
          "</tbody></table></div></div>" +
          '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55;margin-top:14px">Estas son ' +
          "las pruebas de la aceptación. El PDF que se descarga es exactamente el que firmó el cliente.</p>"
        : '<p style="color:var(--muted);line-height:1.55">Este presupuesto <b>no está firmado ' +
          "ahora mismo</b>: se editó después de firmarlo, así que aquella firma dejó de valer para " +
          "lo que pone hoy. Si quieres que lo vuelva a firmar, mándaselo otra vez.</p>") +
      (antes
        ? '<h3 style="font-size:.95rem;margin:22px 0 4px">Firmas de antes de editarlo</h3>' +
          '<p style="color:var(--muted-2);font-size:.84rem;margin:0 0 6px">Ya no valen para el ' +
          "presupuesto de ahora, pero se guardan enteras: son la prueba de lo que se aceptó " +
          "en su día.</p>" + antes
        : ""),
      '<button class="btn btn--amber" id="vf-ok">Cerrar</button>', true);
    $$("[data-pdffirma]").forEach(function (b) {
      b.addEventListener("click", function () {
        descargarPdfFirma(d, b.dataset.pdffirma);
      });
    });
    $("#vf-ok").addEventListener("click", cerrarModal);
  }).catch(function (e) { avisar(e.message, "err"); });
}

function editarCondiciones() {
  api("/api/admin/condiciones").then(function (r) {
    modal("Condiciones de contratación",
      '<div class="aviso aviso--err" id="cd-err" hidden></div>' +
      '<p style="color:var(--muted);line-height:1.55">Este texto sale en todos los presupuestos, ' +
      "en su hoja de condiciones, y es lo que acepta el cliente al firmar. La primera línea de cada " +
      "párrafo hace de título; deja una línea en blanco entre bloques.</p>" +
      '<div class="campo"><textarea id="cd-texto" style="min-height:320px">' + esc(r.texto) + "</textarea></div>",
      '<button class="btn btn--fant" id="cd-no">Cancelar</button>' +
      '<button class="btn btn--amber" id="cd-si">Guardar</button>', true);
    $("#cd-no").addEventListener("click", cerrarModal);
    $("#cd-si").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true; btn.textContent = "Guardando…";
      api("/api/admin/condiciones", { metodo: "PUT", datos: { texto: $("#cd-texto").value } })
        .then(function () { cerrarModal(); avisar("Condiciones guardadas"); })
        .catch(function (e) {
          var err = $("#cd-err");
          err.textContent = e.message; err.hidden = false;
          btn.disabled = false; btn.textContent = "Guardar";
        });
    });
  }).catch(function (e) { avisar(e.message, "err"); });
}

function cancelarPresupuesto(tipo, id, clave) {
  modal("Cancelar el presupuesto",
    '<div class="aviso aviso--err" id="cx-err" hidden></div>' +
    '<p style="color:var(--muted);line-height:1.55">Queda como cancelado, con la fecha de hoy. ' +
    "No se borra: sigue ahí con su número y sus líneas.</p>" +
    '<div class="campo"><label for="cx-motivo">Motivo de la cancelación *</label>' +
    '<textarea id="cx-motivo" placeholder="Lo deja para el año que viene, cogió otra oferta, no contesta…"></textarea></div>',
    '<button class="btn btn--fant" id="cx-no">Volver</button>' +
    '<button class="btn btn--peligro" id="cx-si">Cancelar el presupuesto</button>');
  $("#cx-no").addEventListener("click", cerrarModal);
  $("#cx-motivo").focus();
  $("#cx-si").addEventListener("click", function () {
    var motivo = $("#cx-motivo").value.trim(), err = $("#cx-err"), btn = this;
    if (!motivo) { err.textContent = "Escribe el motivo."; err.hidden = false; return; }
    btn.disabled = true;
    api("/api/admin/documentos/" + tipo + "/" + id + "/estado",
        { metodo: "POST", datos: { estado: "cancelado", motivo: motivo } })
      .then(function () { cerrarModal(); avisar("Presupuesto cancelado"); ir(clave); })
      .catch(function (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; });
  });
}

// El presupuesto del que sale una factura o una proforma. Se busca igual que
// en las obras: por número o por el nombre del cliente.
var CAMPO_PRESUPUESTO = {
  c: "presupuesto_id", de: "documentos/presupuestos",
  etiqueta: function (p) {
    return p.numero + " · " + (p.cliente || "sin cliente") + " · " + eur(p.total);
  },
  filtra: function (p) { return p.estado !== "cancelado"; }
};

// `inicial`: valores de partida de uno nuevo. La ficha de una visita abre así
// el presupuesto, ya con su cliente y colgado de ella.
// Precio con IVA de una línea que guarda la base, y al revés. La base se
// guarda con seis decimales: con dos, 21 € con IVA al 21 % serían 17,36 € y
// siete unidades ya no sumarían 147 €.
function pvpDe(l) { return Math.round((Number(l.precio) || 0) * (1 + (Number(l.iva) || 0) / 100) * 100) / 100; }
function baseDe(pvp, iva) { return Math.round(pvp / (1 + (iva || 0) / 100) * 1e6) / 1e6; }

function editarDocumento(tipo, id, inicial) {
  var esFactura = tipo === "facturas";
  // Solo el presupuesto dice de qué visita sale: es el documento que se hace
  // con las notas y las fotos delante.
  var deVisita = tipo === "presupuestos";
  // Facturas y proformas salen de un presupuesto; un presupuesto no sale de
  // otro, así que ahí el campo no pinta nada.
  var dePresupuesto = tipo === "facturas" || tipo === "proformas";
  // Presupuestos sin IVA (Configuración): sin columna de IVA ni desglose. El
  // precio se escribe igual, y cada línea guarda su IVA aunque no se vea.
  var sinIva = false, soc = 1;
  function ivaNuevo() { return Number(sociedadDe(soc).iva_defecto); }
  function registro(lista, rid) {
    return (cache[lista] || []).filter(function (o) { return String(o.id) === String(rid); })[0] || {};
  }
  // La sociedad que le toca: la de la obra, la del presupuesto o la del cliente.
  function socDe(obra, presu, cliente) {
    return (deVisita ? 0 : registro("obras", obra).sociedad_id || registro("documentos/presupuestos", presu).sociedad_id) ||
           registro("clientes", cliente).sociedad_id || socElegida() || 1;
  }
  function ponerSoc(v) { soc = Number(v) || 1; sinIva = tipo === "presupuestos" && !sociedadDe(soc).presupuestos_con_iva; }
  Promise.all([
    id ? api("/api/admin/documentos/" + tipo + "/" + id) : Promise.resolve(null),
    cargarRef("clientes"), cargarRef("obras")
  ].concat(esAdmin() ? [cargarRef("equipo")] : [])
   .concat(dePresupuesto ? [cargarRef("documentos/presupuestos")] : [])
   .concat(deVisita ? [cargarRef("visitas"), cargarRef("solicitudes").catch(function () { return []; })] : [])).then(function (res) {
    var doc = res[0] || Object.assign({
      lineas: [], estado: ESTADOS_DOC[tipo][0],
      fecha: new Date().toISOString().slice(0, 10),
      usuario_id: respDefecto()
    }, inicial || {});
    var estadoAntes = doc.estado;   // para saber si al guardar pasa a aceptado
    var lineas = (doc.lineas || []).map(function (l) {
      return {
        concepto: l.concepto, cantidad: l.cantidad, unidad: l.unidad,
        precio: l.precio, iva: l.iva, pvp: pvpDe(l), dePresu: false
      };
    });
    ponerSoc(doc.sociedad_id || socDe(doc.obra_id, doc.presupuesto_id, doc.cliente_id));
    if (!lineas.length) lineas.push({ concepto: "", cantidad: 1, unidad: "ud", precio: 0, iva: ivaNuevo(), pvp: 0 });

    function mismaLinea(a, b) {
      return String(a.concepto).trim() === String(b.concepto).trim() &&
             Number(a.cantidad) === Number(b.cantidad) &&
             Number(a.precio) === Number(b.precio) &&
             Number(a.iva) === Number(b.iva);
    }

    // De un documento que ya venía de un presupuesto se marca qué líneas son
    // todavía las suyas. Así, al elegir otro presupuesto, se sustituyen esas y
    // se quedan las que se añadieron a mano. Si el presupuesto ya no está, se
    // quedan todas como propias, que es lo prudente.
    if (doc.presupuesto_id) {
      api("/api/admin/documentos/" + tipo + "/desde-presupuesto/" + doc.presupuesto_id)
        .then(function (r) {
          lineas.forEach(function (l) {
            l.dePresu = r.lineas.some(function (o) { return mismaLinea(l, o); });
          });
        })
        .catch(function () {});
    }

    function opciones(lista, sel, deCliente) {
      // Igual que en los formularios: un enlace con algo de otra persona se conserva.
      var ajeno = sel && !(cache[lista] || []).some(function (o) { return String(o.id) === String(sel); });
      return '<option value="">' + (lista === "equipo" ? "— nadie: solo el administrador —" : "— sin asignar —") +
        "</option>" + (ajeno ? '<option value="' + esc(sel) + '" selected>(lo lleva otra persona)</option>' : "") +
        soloDelCliente(cache[lista] || [], deCliente, sel).map(function (o) {
        return '<option value="' + o.id + '"' + (String(o.id) === String(sel) ? " selected" : "") + ">" +
               esc(o.titulo || nombreCliente(o)) + "</option>";
      }).join("");
    }

    // Las solicitudes del cliente elegido (de ellas sale el presupuesto si no hay visita).
    function opcionesSolicitud(sel, cid) {
      var lista = (cache.solicitudes || []).filter(function (o) {
        return o.estado !== "descartada" || String(o.id) === String(sel);
      });
      var ajena = sel && !lista.some(function (o) { return String(o.id) === String(sel); });
      return '<option value="">— sin solicitud —</option>' +
        (ajena ? '<option value="' + esc(sel) + '" selected>(lo lleva otra persona)</option>' : "") +
        soloDelCliente(lista, cid, sel).map(function (o) {
          return '<option value="' + o.id + '"' + (String(o.id) === String(sel) ? " selected" : "") + ">" +
                 esc(etiquetaSolicitud(o)) + "</option>";
        }).join("");
    }

    // Las visitas del cliente elegido, con fecha y fotos para reconocerlas.
    function opcionesVisita(sel, cid) {
      var ajena = sel && !(cache.visitas || []).some(function (o) { return String(o.id) === String(sel); });
      return '<option value="">— sin visita —</option>' +
        (ajena ? '<option value="' + esc(sel) + '" selected>(lo lleva otra persona)</option>' : "") +
        soloDelCliente(cache.visitas || [], cid, sel).map(function (o) {
          return '<option value="' + o.id + '"' + (String(o.id) === String(sel) ? " selected" : "") + ">" +
                 esc(etiquetaVisita(o)) + "</option>";
        }).join("");
    }

    function campoPresupuesto(sel) {
      var ops = soloDelCliente(opcionesBusca(CAMPO_PRESUPUESTO), doc.cliente_id, sel);
      var yaEsta = ops.filter(function (o) { return String(o.id) === String(sel); })[0];
      return '<div class="campo"><label for="d-presu">Presupuesto</label>' +
        '<input id="d-presu" list="lista-d-presu" autocomplete="off"' +
        ' placeholder="Escribe el número o el cliente" value="' +
        esc(yaEsta ? yaEsta.txt : "") + '">' +
        '<datalist id="lista-d-presu">' +
        ops.map(function (o) { return '<option value="' + esc(o.txt) + '"></option>'; }).join("") +
        "</datalist>" +
        '<small style="color:var(--muted-2);font-size:.79rem">Al elegirlo se traen ' +
        "sus líneas, su cliente, su obra y sus notas. Las líneas que añadas aparte se " +
        "quedan como están.</small></div>";
    }

    var cuerpo = '<div class="aviso aviso--err" id="d-err" hidden></div>' +
      (doc.firmado_el
        ? '<div class="aviso aviso--aviso">Este presupuesto lo firmó <b>' +
          esc(doc.firmante_nombre || "el cliente") + "</b> el " + esc(fecha(doc.firmado_el)) +
          ". Si guardas cambios, esa firma se guarda aparte y el presupuesto vuelve a " +
          "<b>borrador</b>: lo que pone ahora ya no es lo que firmó, y hay que mandárselo " +
          "otra vez.</div>"
        : "") +
      (variasSociedades()
        ? '<div class="campo"><label for="d-soc">Sociedad que lo emite</label><select id="d-soc"' + (esFactura && id ? " disabled" : "") + ">" +
          opsSociedad(soc).map(function (o) {
            return '<option value="' + o.v + '"' + (o.v === String(soc) ? " selected" : "") + ">" + esc(o.t) + "</option>";
          }).join("") + "</select>" +
          (esFactura ? '<small style="color:var(--muted-2);font-size:.79rem">' + (id
            ? "Su número es de la serie de esta sociedad: ya no se cambia."
            : "La factura y su obra son siempre de la misma sociedad.") + "</small>" : "") + "</div>"
        : "") +
      '<div class="rejilla-2">' +
        // El número no se escribe: lo pone la serie al guardar y luego ya no
        // cambia. Se enseña para poder leerlo y copiarlo, nada más. En el
        // presupuesto ni eso: es interno y va en el título de la ventana.
        (tipo === "presupuestos" ? "" :
        '<div class="campo"><label for="d-numero">Número</label>' +
          '<input id="d-numero" readonly value="' + esc(doc.numero) +
          '" placeholder="Se pone solo al guardar">' +
          (doc.numero ? "" :
            '<small style="color:var(--muted-2);font-size:.79rem">' +
            (esFactura
              ? "Va detrás de la última factura. La serie tiene que ser correlativa, "
                + "así que no se toca a mano."
              : "Sigue la serie y no se toca a mano.") + "</small>") + "</div>") +
        '<div class="campo"><label for="d-fecha">Fecha</label><input id="d-fecha" type="date" value="' +
          esc(doc.fecha) + '"></div>' +
      "</div>" +
      (dePresupuesto ? campoPresupuesto(doc.presupuesto_id) : "") +
      // El presupuesto, como la visita, lleva dos clientes: el cliente (a quien
      // se factura, el que firma) y el cliente final (la casa donde se trabaja).
      (deVisita
        ? '<div class="rejilla-2">' +
            '<div class="campo"><label for="d-cliente">Cliente (a quien se factura)</label><select id="d-cliente">' +
              opciones("clientes", doc.cliente_id) + "</select></div>" +
            '<div class="campo"><label for="d-final">Cliente final (la dirección)</label><select id="d-final">' +
              opciones("clientes", doc.cliente_final_id).replace("— sin asignar —", "— el mismo cliente —") +
              "</select></div>" +
          "</div>" +
          '<div class="rejilla-2">' +
            '<div class="campo"><label for="d-obra">Obra</label><select id="d-obra">' +
              opciones("obras", doc.obra_id, doc.cliente_id) + "</select></div>" +
            '<div class="campo"><label for="d-visita">Visita</label><select id="d-visita">' +
              opcionesVisita(doc.visita_id, doc.cliente_id) + "</select></div>" +
          "</div>" +
          '<div class="campo"><label for="d-sol">Solicitud</label><select id="d-sol">' +
            opcionesSolicitud(doc.solicitud_id, doc.cliente_id) + "</select>" +
            '<small style="color:var(--muted-2);font-size:.79rem">Sale de una visita o, si no hizo falta ir, ' +
            "directamente de la solicitud: elige al menos una de las dos.</small></div>"
        : '<div class="rejilla-2">' +
            '<div class="campo"><label for="d-cliente">Cliente</label><select id="d-cliente">' +
              opciones("clientes", doc.cliente_id) + "</select></div>" +
            '<div class="campo"><label for="d-obra">Obra</label><select id="d-obra">' +
              opciones("obras", doc.obra_id, doc.cliente_id) + "</select></div>" +
          "</div>") +
      '<div class="rejilla-2">' +
        '<div class="campo"><label for="d-estado">Estado</label><select id="d-estado">' +
          ESTADOS_DOC[tipo].map(function (e) {
            return "<option" + (e === doc.estado ? " selected" : "") + ">" + esc(e) + "</option>";
          }).join("") + "</select></div>" +
        (esFactura
          ? '<div class="campo"><label for="d-venc">Vencimiento</label><input id="d-venc" type="date" value="' + esc(doc.vencimiento) + '"></div>'
          : '<div class="campo"><label for="d-validez">Validez (días)</label><input id="d-validez" type="number" value="' + (doc.validez || 30) + '"></div>') +
      "</div>" +
      (tipo === "presupuestos"
        ? '<div class="campo" id="d-motivo-caja"><label for="d-motivo">Motivo de la cancelación</label>' +
          '<textarea id="d-motivo">' + esc(doc.motivo_cancelacion) + "</textarea>" +
          (doc.cancelado_el ? '<small style="color:var(--muted-2);font-size:.79rem">Cancelado el ' +
            esc(fecha(doc.cancelado_el)) + "</small>" : "") + "</div>"
        : "") +
      (esAdmin()
        ? '<div class="campo"><label for="d-resp">Responsable</label><select id="d-resp">' +
          opciones("equipo", doc.usuario_id || respDefecto()) + "</select>" +
          '<small style="color:var(--muted-2);font-size:.79rem">Solo lo ven esa persona y el administrador.</small></div>'
        : "") +
      '<label style="font-size:.83rem;color:var(--muted);display:block;margin:18px 0 8px">Líneas</label>' +
      '<div class="lineas-cab" id="d-lineas-cab"></div>' +
      '<div class="lineas" id="d-lineas"></div>' +
      '<button class="btn btn--fant btn--sm" id="d-add" style="margin-top:10px">' +
        svg(ico.mas) + "Añadir línea</button>" +
      '<div class="totales" id="d-totales"></div>' +
      // Notas solo para la empresa, antes de las que salen en el PDF. Vienen
      // con lo que se apuntó en la solicitud y se pueden completar.
      (deVisita
        ? '<div class="campo" style="margin-top:16px"><label for="d-notas-int">Notas internas</label>' +
          '<textarea id="d-notas-int">' + esc(doc.notas_internas) + "</textarea>" +
          '<small style="color:var(--muted-2);font-size:.79rem">Solo para ti: no salen en el PDF. ' +
          "Traen lo que se apuntó en la solicitud.</small></div>"
        : "") +
      '<div class="campo" style="margin-top:16px"><label for="d-notas">Notas' +
        (deVisita ? " (salen en el PDF)" : "") + '</label><textarea id="d-notas">' +
        esc(doc.notas) + "</textarea></div>";

    modal(id ? "Editar " + NOMBRE_DOC[tipo].uno + (tipo === "presupuestos" && doc.numero ? " " + doc.numero : "")
             : NOMBRE_DOC[tipo].nuevo, cuerpo,
      '<button class="btn btn--fant" id="d-cancelar">Cancelar</button>' +
      '<button class="btn btn--amber" id="d-guardar">Guardar</button>', true);

    function pintarLineas() {
      $("#d-lineas-cab").innerHTML = "<span>Concepto</span><span>Cant.</span><span>Ud.</span>" +
        (sinIva ? "<span>Precio</span><span></span><span>Importe</span>"
                : "<span>Precio IVA incl.</span><span>IVA %</span><span>Importe IVA incl.</span>") + "<span></span>";
      $("#d-lineas").innerHTML = lineas.map(function (l, i) {
        return '<div class="linea" data-i="' + i + '">' +
          '<input class="l-concepto" placeholder="Concepto" value="' + esc(l.concepto) + '">' +
          '<input class="l-cant" type="number" step="any" placeholder="Cant." value="' + esc(l.cantidad) + '">' +
          '<input class="l-ud" placeholder="ud" value="' + esc(l.unidad) + '">' +
          '<input class="l-precio" type="number" step="any" placeholder="' + (sinIva ? "Precio" : "Precio con IVA") +
            '" value="' + esc(l.pvp) + '">' +
          (sinIva ? '<input class="l-iva" type="hidden" value="' + esc(l.iva) + '"><span></span>'
                  : '<select class="l-iva" aria-label="IVA">' + opcionesIva(l.iva) + "</select>") +
          '<span class="l-total">' + eur((l.cantidad || 0) * (l.pvp || 0)) + "</span>" +
          '<button class="l-borrar" title="Quitar línea">' + svg(ico.papelera) + "</button>" +
          "</div>";
      }).join("");
      $$("#d-lineas .linea").forEach(function (fila) {
        var i = Number(fila.dataset.i);
        function leer() {
          // Se escribe el precio con IVA, como pone el tique; la base sale de
          // ahí. Si se cambia el IVA, el precio con IVA escrito se mantiene.
          var pvp = Number($(".l-precio", fila).value) || 0, iva = Number($(".l-iva", fila).value) || 0;
          lineas[i] = {
            concepto: $(".l-concepto", fila).value,
            cantidad: Number($(".l-cant", fila).value) || 0,
            unidad: $(".l-ud", fila).value || "ud",
            pvp: pvp, iva: iva, precio: baseDe(pvp, iva)
          };
          $(".l-total", fila).textContent = eur(lineas[i].cantidad * pvp);
          pintarTotales();
        }
        $$("input, select", fila).forEach(function (inp) { inp.addEventListener("input", leer); });
        $(".l-borrar", fila).addEventListener("click", function () {
          lineas.splice(i, 1);
          if (!lineas.length) lineas.push({ concepto: "", cantidad: 1, unidad: "ud", precio: 0, iva: ivaNuevo(), pvp: 0 });
          pintarLineas(); pintarTotales();
        });
      });
    }

    function pintarTotales() {
      var base = lineas.reduce(function (a, l) { return a + (l.cantidad || 0) * (l.precio || 0); }, 0);
      var iva = lineas.reduce(function (a, l) {
        return a + (l.cantidad || 0) * (l.precio || 0) * (l.iva || 0) / 100;
      }, 0);
      $("#d-totales").innerHTML = (sinIva ? "" :
        "<div><span>Base imponible</span><b>" + eur(base) + "</b></div>" +
        "<div><span>IVA</span><b>" + eur(iva) + "</b></div>") +
        '<div class="grande"><span>Total</span><b>' + eur(base + iva) + "</b></div>";
    }

    pintarLineas(); pintarTotales();

    // Al cambiar de sociedad cambia el IVA que se propone: las líneas que
    // llevaban el de la anterior pasan al de la nueva, con el mismo precio final.
    function cambiarSoc(v, desdeObra) {
      var antes = ivaNuevo();
      if (Number(v) === soc) return;
      ponerSoc(v);
      if ($("#d-soc")) $("#d-soc").value = String(soc);
      lineas.forEach(function (l) {
        if (Number(l.iva) === antes) { l.iva = ivaNuevo(); l.precio = baseDe(Number(l.pvp) || 0, l.iva); }
      });
      pintarLineas(); pintarTotales();
      var o = registro("obras", $("#d-obra").value);
      if (!deVisita && !desdeObra && o.id && Number(o.sociedad_id) !== soc) {
        $("#d-obra").value = "";
        avisar("Se ha quitado la obra: es de otra sociedad");
      }
    }
    // Mientras no se elija a mano, sigue a la obra, el presupuesto o el cliente.
    var socAMano = !!doc.sociedad_id;
    function seguirSoc() {
      var obra = $("#d-obra").value, deObra = !deVisita && registro("obras", obra).sociedad_id;
      if (esFactura && id) return;
      if (deObra) return cambiarSoc(deObra, true);
      if (socAMano) return;
      var p = $("#d-presu") && buscaElegida(CAMPO_PRESUPUESTO, $("#d-presu").value);
      cambiarSoc(socDe(null, p && p.id, $("#d-cliente").value));
    }
    if ($("#d-soc")) $("#d-soc").addEventListener("change", function () { socAMano = true; cambiarSoc(this.value); });
    $("#d-obra").addEventListener("change", seguirSoc);

    // El motivo solo estorba mientras el presupuesto sigue vivo.
    if ($("#d-motivo-caja")) {
      var selEstado = $("#d-estado");
      var verMotivo = function () {
        $("#d-motivo-caja").style.display = selEstado.value === "cancelado" ? "" : "none";
      };
      verMotivo();
      selEstado.addEventListener("change", verMotivo);
    }

    // Al elegir el presupuesto, la factura se rellena con lo suyo. Las notas
    // solo se pisan si están vacías o si las puso otro presupuesto antes: lo
    // que se haya escrito a mano no se toca.
    var inpPresu = $("#d-presu"), pegado = {};
    if (inpPresu) inpPresu.addEventListener("change", function () {
      var op = buscaElegida(CAMPO_PRESUPUESTO, inpPresu.value);
      if (!op) {
        if (inpPresu.value.trim()) { inpPresu.value = ""; avisar("Elige uno de la lista", "err"); }
        return;
      }
      inpPresu.value = op.txt;
      api("/api/admin/documentos/" + tipo + "/desde-presupuesto/" + op.id).then(function (r) {
        var propias = lineas.filter(function (l) {
          return !l.dePresu && String(l.concepto).trim();
        });
        lineas = r.lineas.map(function (l) {
          return { concepto: l.concepto, cantidad: l.cantidad, unidad: l.unidad,
                   precio: l.precio, iva: l.iva, pvp: pvpDe(l), dePresu: true };
        }).concat(propias);
        // El cliente lo manda siempre el presupuesto: una factura con las líneas
        // de un presupuesto y el nombre de otro cliente está mal emitida, y es
        // un fallo que no se ve hasta que la recibe quien no era.
        if (r.cabecera.cliente_id) {
          $("#d-cliente").value = r.cabecera.cliente_id;
          pegado.cliente = $("#d-cliente").value;
        }
        // La obra y las notas solo se pegan si están vacías o si las puso otro
        // presupuesto antes: lo elegido o escrito a mano no se toca. Si el
        // presupuesto nuevo no trae obra, se quita la que pegó el anterior.
        ["obra", "notas"].forEach(function (k) {
          var el = $("#d-" + k);
          var valor = r.cabecera[k === "obra" ? "obra_id" : "notas"];
          valor = valor === null || valor === undefined ? "" : String(valor);
          if (el.value.trim() && el.value !== pegado[k]) return;
          el.value = valor;
          pegado[k] = el.value;
        });
        pintarLineas(); pintarTotales();
        filtrarPorCliente();
        seguirSoc();
        avisar("Traído del presupuesto " + (r.presupuesto.numero || op.id));
      }).catch(function (e) { avisar(e.message, "err"); });
    });

    // Una factura nueva que llega ya con el presupuesto de su obra (desde
    // «Trabajos» o «Nueva factura») se trae sus líneas sin tener que tocar nada.
    if (!id && inpPresu && inpPresu.value && inicial && inicial.presupuesto_id) {
      inpPresu.dispatchEvent(new Event("change"));
    }

    // Con un cliente elegido, la obra y el presupuesto que se ofrecen son los
    // suyos: buscar entre los de toda la empresa es buscar de más. Y si lo que
    // había puesto era de otro cliente se quita, porque una factura a nombre de
    // Carmen colgada de la obra de Manuel no la cuadra nadie.
    if ($("#d-final")) montarFinal($("#d-cliente"), $("#d-final"));
    function filtrarPorCliente() {
      var cid = $("#d-cliente").value;
      if ($("#d-final")) $("#d-final").refrescar();
      var selObra = $("#d-obra");
      var obra = (cache.obras || []).filter(function (o) {
        return String(o.id) === selObra.value;
      })[0];
      var sobra = cid && obra && obra.cliente_id && String(obra.cliente_id) !== String(cid) &&
                  String(finalDe(obra)) !== String(cid);
      selObra.innerHTML = opciones("obras", sobra ? "" : selObra.value, cid);

      var quitado = sobra ? ["la obra"] : [];
      var selVisita = $("#d-visita");
      if (selVisita) {
        var visita = (cache.visitas || []).filter(function (o) { return String(o.id) === selVisita.value; })[0];
        var sobraVisita = cid && visita && visita.cliente_id && String(visita.cliente_id) !== String(cid) &&
                          String(visita.cliente_final_id) !== String(cid);
        selVisita.innerHTML = opcionesVisita(sobraVisita ? "" : selVisita.value, cid);
        if (sobraVisita) quitado.push("la visita");
      }
      var selSol = $("#d-sol");
      if (selSol) {
        var so = (cache.solicitudes || []).filter(function (o) { return String(o.id) === selSol.value; })[0];
        var sobraSol = cid && so && so.cliente_id && String(so.cliente_id) !== String(cid);
        selSol.innerHTML = opcionesSolicitud(sobraSol ? "" : selSol.value, cid);
        if (sobraSol) quitado.push("la solicitud");
      }
      if (inpPresu) {
        var elegido = buscaElegida(CAMPO_PRESUPUESTO, inpPresu.value);
        if (cid && elegido && elegido.fila.cliente_id &&
            String(elegido.fila.cliente_id) !== String(cid) &&
            String(elegido.fila.cliente_final_id) !== String(cid)) {
          inpPresu.value = "";
          elegido = null;
          quitado.push("el presupuesto");
        }
        pintarDatalist("lista-d-presu",
          soloDelCliente(opcionesBusca(CAMPO_PRESUPUESTO), cid, elegido && elegido.id));
      }
      if (quitado.length) {
        avisar("Se ha quitado " + quitado.join(" y ") + ": era de otro cliente");
      }
    }
    $("#d-cliente").addEventListener("change", function () { filtrarPorCliente(); seguirSoc(); });

    // Elegir la visita antes que el cliente pone el cliente de la visita.
    if ($("#d-visita")) $("#d-visita").addEventListener("change", function () {
      var sel = this.value;
      var visita = (cache.visitas || []).filter(function (o) { return String(o.id) === sel; })[0];
      if (visita && visita.cliente_id && !$("#d-cliente").value) {
        $("#d-cliente").value = visita.cliente_id;
        filtrarPorCliente();
        seguirSoc();
      }
      if (visita && visita.cliente_final_id && $("#d-final") && !$("#d-final").value) {
        if (String(visita.cliente_id) === $("#d-cliente").value) $("#d-final").ponerFinal(visita.cliente_final_id);
      }
      // La solicitud es la de la visita.
      if (visita && visita.solicitud_id && $("#d-sol") && !$("#d-sol").value) {
        $("#d-sol").innerHTML = opcionesSolicitud(visita.solicitud_id, $("#d-cliente").value);
      }
    });
    if ($("#d-sol")) $("#d-sol").addEventListener("change", function () {
      var sel = this.value;
      var so = (cache.solicitudes || []).filter(function (o) { return String(o.id) === sel; })[0];
      if (so && so.cliente_id && !$("#d-cliente").value) {
        $("#d-cliente").value = so.cliente_id;
        filtrarPorCliente();
        if ($("#d-final") && so.cliente_final_id) $("#d-final").ponerFinal(so.cliente_final_id);
        seguirSoc();
      }
    });

    // Las notas internas se rellenan con las de la solicitud elegida (o la de
    // la visita). Solo si están vacías o siguen siendo lo que se puso solo:
    // lo que se haya escrito a mano no se pisa al cambiar de solicitud.
    var notasPuestas = null;
    function rellenarNotasInt() {
      var caja = $("#d-notas-int");
      if (!caja) return;
      var sid = $("#d-sol") && $("#d-sol").value, vi = null;
      // De una visita: lo apuntado en ella, además de lo de su solicitud.
      if ($("#d-visita") && $("#d-visita").value) {
        vi = (cache.visitas || []).filter(function (o) { return String(o.id) === $("#d-visita").value; })[0];
        if (!sid) sid = vi && vi.solicitud_id;
      }
      var so = sid && (cache.solicitudes || []).filter(function (o) { return String(o.id) === String(sid); })[0];
      var texto = vi ? textoDeVisita(so, vi) : textoDeSolicitud(so);
      if (caja.value.trim() && caja.value !== notasPuestas) return;
      if (!texto && notasPuestas === null) return;
      caja.value = texto;
      notasPuestas = texto;
    }
    ["#d-sol", "#d-visita", "#d-cliente"].forEach(function (s) {
      if ($(s)) $(s).addEventListener("change", rellenarNotasInt);
    });
    rellenarNotasInt();

    $("#d-add").addEventListener("click", function () {
      lineas.push({ concepto: "", cantidad: 1, unidad: "ud", precio: 0, iva: ivaNuevo(), pvp: 0 });
      pintarLineas(); pintarTotales();
    });
    $("#d-cancelar").addEventListener("click", cerrarModal);
    $("#d-guardar").addEventListener("click", function () {
      // dePresu es una marca del editor, no una columna: no sale de aquí.
      var utiles = lineas.filter(function (l) { return String(l.concepto).trim(); })
        .map(function (l) {
          return { concepto: l.concepto, cantidad: l.cantidad, unidad: l.unidad,
                   precio: l.precio, iva: l.iva };
        });
      if (!utiles.length) {
        var e = $("#d-err");
        e.textContent = "Añade al menos una línea con concepto.";
        e.hidden = false;
        return;
      }
      var cabecera = {
        fecha: $("#d-fecha").value || null,
        cliente_id: $("#d-cliente").value ? Number($("#d-cliente").value) : null,
        obra_id: $("#d-obra").value ? Number($("#d-obra").value) : null,
        visita_id: $("#d-visita") && $("#d-visita").value ? Number($("#d-visita").value) : null,
        solicitud_id: $("#d-sol") && $("#d-sol").value ? Number($("#d-sol").value) : null,
        estado: $("#d-estado").value,
        notas: $("#d-notas").value.trim() || null
      };
      if (variasSociedades()) cabecera.sociedad_id = soc;
      if ($("#d-notas-int")) cabecera.notas_internas = $("#d-notas-int").value.trim() || null;
      if ($("#d-final")) {
        cabecera.cliente_final_id = $("#d-final").value ? Number($("#d-final").value) : null;
        if (cabecera.cliente_final_id === cabecera.cliente_id) cabecera.cliente_final_id = null;
      }
      if (inpPresu) {
        var elegido = buscaElegida(CAMPO_PRESUPUESTO, inpPresu.value);
        cabecera.presupuesto_id = elegido ? elegido.id : null;
      }
      // El orden del flujo, también aquí (el servidor lo exige igual).
      var faltaPaso = !id && (tipo === "presupuestos" && !cabecera.visita_id && !cabecera.solicitud_id
        ? "Un presupuesto sale siempre de una solicitud o de una visita: elige de cuál."
        : esFactura && !cabecera.obra_id ? "Una factura sale siempre de una obra: elige de cuál." : "");
      if (faltaPaso) { var ef = $("#d-err"); ef.textContent = faltaPaso; ef.hidden = false; return; }
      if (esFactura) cabecera.vencimiento = $("#d-venc").value || null;
      else cabecera.validez = Number($("#d-validez").value) || 30;
      if (esAdmin()) cabecera.usuario_id = $("#d-resp").value ? Number($("#d-resp").value) : null;
      if ($("#d-motivo")) cabecera.motivo_cancelacion = $("#d-motivo").value.trim() || null;

      var btn = $("#d-guardar");
      btn.disabled = true; btn.textContent = "Guardando…";
      api("/api/admin/documentos/" + tipo + (id ? "/" + id : ""),
          { metodo: id ? "PUT" : "POST", datos: { cabecera: cabecera, lineas: utiles } })
        .then(function (r) {
          invalidar(); cerrarModal(); ir(VOLVER || tipo);
          if (tipo === "presupuestos") obraSiAceptado(id ? estadoAntes : null, r);
        })
        .catch(function (err) {
          var e = $("#d-err"); e.textContent = err.message; e.hidden = false;
          btn.disabled = false; btn.textContent = "Guardar";
        });
    });
  }).catch(error);
}

/* ── Contabilidad ─────────────────────────────────────────────────────── */
function verContabilidad() {
  var anio = new Date().getFullYear();
  api("/api/admin/informes/contabilidad?anio=" + anio + qsSociedad()).then(function (d) {
    var t = d.totales;
    var resultado = (t.ingresos || 0) - (t.gastos || 0);
    // El IRPF va sobre el resultado del año entero (lo que se pierde un mes
    // resta de lo que se gana otro), como en la declaración. Ver irpfDe.
    var irpf = irpfDeVarias(d.por_sociedad), resultadoNeto = resultado - irpf;
    var ivaLiquidar = (t.iva_repercutido || 0) - (t.iva_soportado || 0);
    var hayIva = d.con_iva !== false;

    var h = '<div class="metricas">' +
      metrica(eur(t.ingresos), "Ingresos " + anio + " · " + etiquetaIva(), "metrica--verde") +
      metrica(eur(t.gastos), "Gastos " + anio + " · " + etiquetaIva(), "metrica--rojo") +
      metrica(eur(resultado), hayIrpf() ? "Resultado antes de IRPF" : "Resultado",
              resultado >= 0 ? (hayIrpf() ? "" : "metrica--verde") : "metrica--rojo") +
      (hayIrpf()
        ? metrica(eur(irpf), "IRPF estimado · " + (txtIrpf() ? txtIrpf() + " del resultado" : "el de cada sociedad"), "") +
          metrica(eur(resultadoNeto), "Resultado tras IRPF", resultadoNeto >= 0 ? "metrica--verde" : "metrica--rojo")
        : "") +
      (hayIva ? metrica(eur(ivaLiquidar), "IVA a liquidar", "metrica--azul") : "") +
      metrica(eur(t.pendiente_cobro), "Pendiente de cobro", "") +
      metrica(eur(t.pendiente_pago), "Pendiente de pago", "") +
      "</div>";

    var meses = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio",
                 "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    h += '<div class="paneles">';
    h += '<div class="tarjeta"><h3>Mes a mes <span>' + anio + "</span></h3>" + (d.meses.length
      ? '<div class="tabla-scroll"><table><thead><tr><th>Mes</th><th class="num">Ingresos</th>' +
        '<th class="num">Gastos</th><th class="num">Resultado</th></tr></thead><tbody>' +
        d.meses.map(function (m) {
          var r = (m.ingresos || 0) - (m.gastos || 0);
          return "<tr><td>" + esc(meses[parseInt(m.mes, 10)] || m.mes) + '</td><td class="num">' + eur(m.ingresos) +
                 '</td><td class="num">' + eur(m.gastos) + '</td><td class="num" style="color:' +
                 (r >= 0 ? "var(--verde)" : "var(--rojo)") + '"><b>' + eur(r) + "</b></td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="vacia">Sin movimientos este año.</div>') + "</div>";

    h += '<div class="tarjeta"><h3>Gastos por categoría</h3>' + (d.gastos_por_categoria.length
      ? '<div class="tabla-scroll"><table><tbody>' + d.gastos_por_categoria.map(function (g) {
          var pct = t.gastos ? Math.round(g.total / t.gastos * 100) : 0;
          return "<tr><td>" + esc(g.categoria) + '<div style="height:4px;border-radius:2px;background:var(--amber);width:' +
                 Math.max(4, pct) + '%;margin-top:6px"></div></td>' +
                 '<td class="num">' + eur(g.total) + '<div style="font-size:.76rem;color:var(--muted)">' + pct + "%</div></td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="vacia">Sin gastos registrados.</div>') + "</div>";
    h += "</div>";

    h += '<div class="tarjeta" style="margin-top:16px"><h3>IRPF <span>' + anio + "</span></h3>" +
      (hayIrpf()
        ? '<div class="tabla-scroll"><table><tbody>' +
          "<tr><td>Resultado (ingresos − gastos, " + etiquetaIva() + ")</td><td class=\"num\">" + eur(resultado) + "</td></tr>" +
          "<tr><td>IRPF estimado (" + (txtIrpf() ? txtIrpf() + " del resultado" : "el de cada sociedad sobre lo que gana") + (irpf || resultado > 0 ? "" : "; sin beneficio no hay") +
            ")</td><td class=\"num\">" + eur(irpf) + "</td></tr>" +
          "<tr><td><b>Resultado tras IRPF</b></td><td class=\"num\"><b>" + eur(resultadoNeto) + "</b></td></tr>" +
          "</tbody></table></div>" +
          '<p style="color:var(--muted-2);font-size:.83rem;margin-top:10px">Se calcula sobre el resultado del año, no ' +
          "sobre lo facturado. Las retenciones que te practiquen en las facturas y los pagos fraccionados son " +
          "adelantos de este mismo IRPF: no se suman, se descuentan de lo que salga en la declaración.</p>"
        : '<p style="color:var(--muted)">No hay porcentaje de IRPF puesto. Ponlo en Configuración › Sociedades y aquí ' +
          "verás el IRPF estimado del año y el resultado tras IRPF.</p>") +
      "</div>";

    h += '<div class="tarjeta" style="margin-top:16px"><h3>IVA</h3>' +
      (hayIva
        ? '<div class="tabla-scroll"><table><tbody>' +
          "<tr><td>IVA repercutido (facturado a clientes)</td><td class=\"num\">" + eur(t.iva_repercutido) + "</td></tr>" +
          "<tr><td>IVA soportado (pagado en compras)</td><td class=\"num\">" + eur(t.iva_soportado) + "</td></tr>" +
          "<tr><td><b>Diferencia a liquidar</b></td><td class=\"num\"><b>" + eur(ivaLiquidar) + "</b></td></tr>" +
          "</tbody></table></div>"
        : '<p style="color:var(--muted)">Se opera sin IVA (Configuración › Sociedades): no hay IVA que liquidar y ' +
          "todos los importes de arriba llevan el IVA dentro.</p>") +
      '<p style="color:var(--muted-2);font-size:.83rem;margin-top:14px">' +
      "Estos números son para llevar el control interno del negocio. No sustituyen a tu gestoría " +
      "ni a las declaraciones fiscales: sirven para que sepas en todo momento cómo vas.</p></div>";

    if (variasSociedades() && !socElegida()) {
      h += '<div class="tarjeta" style="margin-top:16px"><h3>Por sociedad <span>' + anio + "</span></h3>" +
        '<div class="tabla-scroll"><table><thead><tr><th>Sociedad</th><th class="num">Ingresos</th><th class="num">Gastos</th>' +
        '<th class="num">IRPF</th><th class="num">Resultado</th></tr></thead><tbody>' +
        enUso().map(function (s) {
          var x = d.por_sociedad.filter(function (p) { return p.sociedad_id === s.id; })[0] || {};
          var r = (x.ingresos || 0) - (x.gastos || 0), i = irpfDe(r, s.id);
          return "<tr><td><b>" + esc(s.marca || s.nombre) + '</b><div style="font-size:.76rem;color:var(--muted)">' + etiquetaIva(s.id) +
            '</div></td><td class="num">' + eur(x.ingresos) + '</td><td class="num">' + eur(x.gastos) + '</td><td class="num">' + eur(i) +
            '</td><td class="num"><b>' + eur(r - i) + "</b></td></tr>";
        }).join("") + "</tbody></table></div></div>";
    }
    $("#vista").innerHTML = h;
  }).catch(error);
}

/* ── De dónde vienen los clientes ─────────────────────────── */
// Para saber dónde merece la pena gastar: qué trae cada canal en clientes,
// solicitudes, obras y dinero facturado. Un canal a cero también dice algo,
// así que sale en la tabla igual, apagado.
function verOrigenes() {
  var periodo = pintarPeriodo(verOrigenes);

  api("/api/admin/informes/origenes?periodo=" + periodo).then(function (d) {
    var t = d.totales;
    var del = periodo.length === 4 ? "del año" : "del mes";

    var h = '<div class="metricas">' +
      metrica(t.clientes, "Clientes nuevos " + del, "") +
      metrica(t.solicitudes, "Solicitudes " + del, "") +
      metrica(t.obras, "Obras " + del, "") +
      metrica(eur(t.facturado), "Facturado " + del + " · " + etiquetaIva(), "metrica--verde") +
      "</div>";

    h += '<div class="tarjeta" style="margin-top:16px"><h3>Por dónde llegaron <span>' +
         esc(nombrePeriodo(periodo)) + "</span></h3>";

    if (!t.clientes && !t.solicitudes && !t.obras && !t.facturado) {
      h += '<div class="vacia">Nada apuntado en este periodo.</div>';
    } else {
      h += '<div class="tabla-scroll"><table><thead><tr><th>Canal</th>' +
        '<th class="num">Clientes</th><th class="num">Solicitudes</th>' +
        '<th class="num">Obras</th><th class="num">Facturado</th></tr></thead><tbody>' +
        d.items.map(function (f) {
          var pct = t.facturado ? Math.round(f.facturado / t.facturado * 100) : 0;
          var vacio = !f.clientes && !f.solicitudes && !f.obras && !f.facturado;
          return "<tr" + (vacio ? ' style="opacity:.45"' : "") + "><td><b>" + esc(f.origen) + "</b>" +
            (f.facturado ? '<div style="height:4px;border-radius:2px;background:var(--amber);width:' +
              Math.max(4, pct) + '%;margin-top:6px"></div>' : "") + "</td>" +
            '<td class="num">' + f.clientes + "</td>" +
            '<td class="num">' + f.solicitudes + "</td>" +
            '<td class="num">' + f.obras + "</td>" +
            '<td class="num"><b>' + eur(f.facturado) + "</b>" +
            (f.facturado ? '<div style="font-size:.76rem;color:var(--muted)">' + pct + "%</div>" : "") +
            "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }

    h += '<p style="color:var(--muted-2);font-size:.83rem;margin-top:14px">' +
      "Cada cosa cuenta en el periodo en que se dio de alta, y el facturado va " + etiquetaIva() + ". " +
      "El canal se apunta en la ficha del cliente, y las solicitudes de la web lo traen " +
      "puesto si la persona lo dice. Los canales se cambian en Clientes › Orígenes.</p></div>";

    $("#vista").innerHTML = h;
  }).catch(error);
}

/* ── Certificados de instalación eléctrica (CIE) ──────────────────────── */
// El boletín eléctrico. Los campos son los del impreso IN614C de la Xunta,
// y el PDF que se descarga ES ese impreso con los datos escritos encima, no
// una imitación: es lo que hay que presentar.
var CIE_TIPOS = [
  { v: "nueva", t: "Nueva" }, { v: "reforma", t: "Reforma" },
  { v: "cambio_tension", t: "Cambio de tensión" }, { v: "cambio_titular", t: "Cambio de titular" },
  { v: "ampliacion", t: "Ampliación" }, { v: "otras", t: "Otras modificaciones" }
];
var CIE_GRADOS = ["BÁSICO", "ELEVADO", "ESPECIAL"];
var CIE_FILAS = 8;     // las que tiene el impreso, ni una más

// Quién firma los boletines: la empresa instaladora habilitada y la persona
// que la representa. Va aquí, y no en los datos de la empresa del servidor,
// porque es el instalador el que firma el certificado, no Loureiro. Se puede
// cambiar a mano en cada certificado.
var CIE_FIRMA = {
  empresa_nif: "05936472B",
  instalador: "KEVIN HUERTAS DOMENECH",
  instalador_nif: "05936472B"
};

// Los circuitos de una vivienda normal, que son casi siempre los mismos.
var CIE_TIPICOS = [
  { designacion: "C1 - Iluminación", seccion: "1,5", interruptor: "10" },
  { designacion: "C2 - Tomas de uso general y frigorífico", seccion: "2,5", interruptor: "16" },
  { designacion: "C3 - Cocina y horno", seccion: "6", interruptor: "25" },
  { designacion: "C4.1 - Lavadora", seccion: "2,5", interruptor: "16" },
  { designacion: "C4.2 - Lavavajillas", seccion: "2,5", interruptor: "16" },
  { designacion: "C4.3 - Termo eléctrico", seccion: "2,5", interruptor: "16" },
  { designacion: "C5 - Tomas de baños y auxiliares de cocina", seccion: "2,5", interruptor: "16" }
];

function verCie() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--fant" id="btn-test">' + svg(ico.ok) + "Test de seguridad</button>" +
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nuevo certificado</button>";
  $("#btn-nuevo").addEventListener("click", function () { editarCie(null); });
  $("#btn-test").addEventListener("click", function () { editarTest(null); });

  Promise.all([api("/api/admin/cie"), cargarRef("clientes")]).then(function (res) {
    var filas = res[0];
    $("#vista").innerHTML =
      '<div class="herr"><input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar por titular o dirección…"></div>' +
      '<div class="tabla-caja"><div class="tabla-scroll" id="caja-cie"></div></div>';

    function pintar() {
      var q = llano($("#buscar").value);
      var vistas = filas.filter(function (f) {
        return !q || llano([f.numero, f.titular, f.titular_nif, f.emplazamiento,
                            f.ayuntamiento, f.cliente].join(" ")).indexOf(q) >= 0;
      });
      var caja = $("#caja-cie");
      if (!vistas.length) {
        caja.innerHTML = '<div class="vacia">Todavía no hay certificados. Pulsa «Nuevo certificado».</div>';
        return;
      }
      caja.innerHTML = "<table><thead><tr><th>Número</th><th>Fecha</th><th>Titular</th>" +
        "<th>Emplazamiento</th><th>Cliente</th><th class=\"num\">Circuitos</th><th>Tramitado</th>" +
        "<th class=\"num\">Acciones</th></tr></thead><tbody>" +
        vistas.map(function (f) {
          var sitio = [f.emplazamiento, f.numero_via, f.ayuntamiento].filter(Boolean).join(" ");
          return "<tr><td><b>" + (esc(f.numero) || "—") + "</b></td>" +
            "<td>" + esc(fecha(f.fecha)) + "</td>" +
            "<td>" + (esc(f.titular) || "—") +
            (f.titular_nif ? '<div style="font-size:.78rem;color:var(--muted-2)">' + esc(f.titular_nif) + "</div>" : "") +
            "</td><td>" + (esc(sitio) || "—") + "</td>" +
            "<td>" + (esc(f.cliente) || "—") + '</td><td class="num">' + f.n_circuitos + "</td>" +
            "<td>" + (f.tiene_boletin || f.tiene_memoria
              ? (f.tiene_boletin ? '<span class="tag tag--verde" style="margin-right:4px">CIE firmado</span>' : "") +
                (f.tiene_memoria ? '<span class="tag tag--verde">Memoria</span>' : "")
              : '<span class="tag tag--amber">' + (f.ref_catastral ? "pendiente" : "sin ref. catastral") + "</span>") +
            "</td>" +
            '<td class="acciones">' +
              '<button data-pdf="' + f.id + '" title="Descargar el impreso oficial relleno">' + svg(ico.descarga) + "</button>" +
              '<button data-editar="' + f.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
              '<button class="borrar" data-borrar="' + f.id + '" title="Borrar">' + svg(ico.papelera) + "</button>" +
            "</td></tr>";
        }).join("") + "</tbody></table>";

      $$("[data-pdf]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var f = filas.filter(function (x) { return String(x.id) === b.dataset.pdf; })[0];
          bajarPdf("/api/admin/cie/" + f.id + "/pdf", (f.numero || "CIE-" + f.id) + ".pdf");
        });
      });
      $$("[data-editar]", caja).forEach(function (b) {
        b.addEventListener("click", function () { editarCie(b.dataset.editar); });
      });
      $$("[data-borrar]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var cual = b.dataset.borrar;
          modal("Confirmar borrado",
            "<p style='color:var(--muted)'>Se va a borrar este certificado y sus circuitos. " +
            "No se puede deshacer.</p>",
            '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
            '<button class="btn btn--peligro" id="b-si">Borrar</button>');
          $("#b-no").addEventListener("click", cerrarModal);
          $("#b-si").addEventListener("click", function () {
            api("/api/admin/cie/" + cual, { metodo: "DELETE" })
              .then(function () { cerrarModal(); avisar("Certificado borrado"); ir("certificados"); })
              .catch(function (e) { avisar(e.message, "err"); });
          });
        });
      });
    }
    pintar();
    $("#buscar").addEventListener("input", pintar);
  }).catch(error);
}

// Lo que el técnico devuelve una vez tramitado el boletín: uno de cada, en PDF.
var CIE_ADJUNTOS = [
  { clase: "boletin", t: "CIE oficial firmado" },
  { clase: "memoria", t: "Memoria técnica" }
];

// Un hueco de adjunto del certificado: el PDF que hay (descargar, sustituir,
// borrar) o el botón para subirlo. Va por trozos, como los de las notas.
function adjuntoCie(id, d, actual) {
  var caja = $("#cie-adj-" + d.clase), base = "/api/admin/cie/" + id + "/archivos";
  if (!caja) return;
  function boton(texto) {
    return '<label class="btn btn--fant btn--sm">' + svg(ico.clip) + "<span>" + texto + "</span>" +
      '<input type="file" accept="application/pdf,.pdf" hidden></label>';
  }
  caja.innerHTML = actual
    ? '<div class="adjuntos"><div class="adjunto"><button type="button" class="adjunto__nombre" data-bajar title="Descargar">' +
        svg(ico.clip) + "<span>" + esc(actual.nombre) + "</span><small>" + tamanoLegible(actual.tamano) + "</small></button>" +
        '<button type="button" class="adjunto__x" data-quitar title="Borrar el archivo">&times;</button></div></div>' +
      boton("Sustituir")
    : boton("Subir PDF");

  var bajar = $("[data-bajar]", caja), quitar = $("[data-quitar]", caja);
  if (bajar) bajar.addEventListener("click", function () {
    descargarAdjunto("cie/" + id + "/archivos/" + actual.id, actual.nombre);
  });
  if (quitar) quitar.addEventListener("click", function () {
    if (!confirm("¿Borrar «" + actual.nombre + "»? No se puede deshacer.")) return;
    quitar.disabled = true;
    api(base + "/" + actual.id, { metodo: "DELETE" })
      .then(function () { avisar(d.t + " borrado"); adjuntoCie(id, d, null); })
      .catch(function (e) { quitar.disabled = false; avisar(e.message, "err"); });
  });

  var inp = $("input[type=file]", caja), etiqueta = inp.parentNode;
  inp.addEventListener("change", function () {
    var f = inp.files && inp.files[0];
    inp.value = "";
    if (!f) return;
    if (String(f.name.split(".").pop()).toLowerCase() !== "pdf") return avisar("«" + f.name + "» no es un PDF", "err");
    if (f.size > MAX_ARCHIVO) return avisar("«" + f.name + "» pasa de 20 MB", "err");
    if (!f.size) return avisar("«" + f.name + "» está vacío", "err");
    etiqueta.style.pointerEvents = "none";
    api(base, { metodo: "POST", datos: { clase: d.clase, nombre: f.name, tamano: f.size } }).then(function (a) {
      var trozos = Math.ceil(f.size / a.trozo), i = 0;
      function siguiente() {
        if (i >= trozos) return api(base + "/" + a.id + "/fin", { metodo: "POST" });
        $("span", etiqueta).textContent = "Subiendo " + Math.round(i / trozos * 100) + " %…";
        return trozoBase64(f.slice(i * a.trozo, (i + 1) * a.trozo)).then(function (b64) {
          return api(base + "/" + a.id + "/trozos/" + i, { metodo: "PUT", datos: { datos: b64 } });
        }).then(function () { i++; return siguiente(); });
      }
      return siguiente();
    }).then(function (r) {
      avisar(d.t + " adjuntado");
      adjuntoCie(id, d, r);
    }).catch(function (e) {
      avisar(e.message, "err");
      adjuntoCie(id, d, actual);
    });
  });
}

function editarCie(id) {
  Promise.all([
    id ? api("/api/admin/cie/" + id) : Promise.resolve(null),
    cargarRef("clientes"), cargarRef("obras")
  ]).then(function (res) {
    var c = res[0] || {
      fecha: new Date().toISOString().slice(0, 10),
      provincia: "OURENSE", grado: "BÁSICO", tipo_instalacion: "nueva",
      di_tension: "230", uso: "Vivienda", circuitos: [],
      empresa_nif: CIE_FIRMA.empresa_nif,
      instalador: CIE_FIRMA.instalador,
      instalador_nif: CIE_FIRMA.instalador_nif,
      usuario_id: respDefecto()
    };
    var circuitos = (c.circuitos || []).slice(0, CIE_FILAS);
    while (circuitos.length < CIE_FILAS) circuitos.push({});

    function campo(clave, etiqueta, ayuda, tipo) {
      var v = c[clave] === null || c[clave] === undefined ? "" : c[clave];
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<input id="k-' + clave + '" data-k="' + clave + '" type="' + (tipo || "text") +
        '" value="' + esc(v) + '">' +
        (ayuda ? '<small style="color:var(--muted-2);font-size:.78rem">' + esc(ayuda) + "</small>" : "") +
        "</div>";
    }
    function dos(a, b) { return '<div class="rejilla-2">' + a + b + "</div>"; }
    function seleccion(clave, etiqueta, opciones) {
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<select id="k-' + clave + '" data-k="' + clave + '">' +
        opciones.map(function (o) {
          var v = o.v === undefined ? o : o.v, t = o.t === undefined ? o : o.t;
          return '<option value="' + esc(v) + '"' + (String(c[clave] || "") === String(v) ? " selected" : "") +
                 ">" + esc(t) + "</option>";
        }).join("") + "</select></div>";
    }
    function refer(clave, etiqueta, lista) {
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<select id="k-' + clave + '" data-k="' + clave + '" data-num="1"><option value="">— ninguno —</option>' +
        (cache[lista] || []).map(function (o) {
          return '<option value="' + o.id + '"' + (String(c[clave] || "") === String(o.id) ? " selected" : "") +
                 ">" + esc(o.titulo || nombreCliente(o)) + "</option>";
        }).join("") + "</select></div>";
    }

    var cuerpo = '<div class="aviso aviso--err" id="cie-err" hidden></div><form id="cie-form">' +
      '<h3 class="cie-tit">Titular y emplazamiento</h3>' +
      dos(refer("cliente_id", "Cliente (opcional)", "clientes"), refer("cliente_final_id", "Cliente final", "clientes")) +
      refer("obra_id", "Obra (opcional)", "obras") +
      dos(campo("titular", "Titular"), campo("titular_nif", "NIF")) +
      campo("emplazamiento", "Emplazamiento") +
      dos(campo("numero_via", "Número"), campo("piso", "Piso")) +
      campo("ref_catastral", "Referencia catastral *",
            "Obligatoria para sacar el PDF (se puede guardar sin ella). 20 caracteres: está en el recibo del IBI o en la Sede del Catastro") +
      dos(campo("provincia", "Provincia"), campo("ayuntamiento", "Ayuntamiento")) +
      campo("distribuidora", "Empresa distribuidora", "Si no la hay, se pone «NO DISPONE»") +
      dos(campo("uso", "Uso al que se destina", "Vivienda, local, garaje…"),
          campo("superficie", "Superficie (m²)")) +
      dos(seleccion("tipo_instalacion", "Tipo de instalación", CIE_TIPOS),
          seleccion("grado", "Grado de electrificación", CIE_GRADOS)) +

      '<h3 class="cie-tit">Derivación individual</h3>' +
      dos(campo("di_longitud", "Longitud (m)"), campo("di_seccion", "Sección (mm²)")) +
      dos(campo("di_tension", "Tensión (V)"), campo("di_potencia", "Potencia máxima admisible (W)")) +

      '<h3 class="cie-tit">Protecciones</h3>' +
      dos(campo("prot_iga", "Interruptor general automático (A)"),
          campo("prot_resistencia", "Resistencia a tierra (Ω)")) +
      dos(campo("prot_dif1_int", "Diferencial 1 · intensidad (A)"),
          campo("prot_dif1_sens", "Diferencial 1 · sensibilidad (A)")) +
      dos(campo("prot_dif2_int", "Diferencial 2 · intensidad (A)"),
          campo("prot_dif2_sens", "Diferencial 2 · sensibilidad (A)")) +

      '<h3 class="cie-tit">Circuitos <button type="button" class="btn btn--fant btn--sm" id="cie-tipicos">Poner los típicos</button></h3>' +
      '<div class="tabla-scroll"><table class="cie-circuitos"><thead><tr><th>Nº</th><th>Designación</th>' +
      '<th>Sección mm²</th><th>Interruptor (A)</th></tr></thead><tbody>' +
      circuitos.map(function (ci, i) {
        return "<tr>" +
          '<td><input data-ci="numero" data-fila="' + i + '" value="' + esc(ci.numero || (i + 1)) + '"></td>' +
          '<td><input data-ci="designacion" data-fila="' + i + '" value="' + esc(ci.designacion || "") + '"></td>' +
          '<td><input data-ci="seccion" data-fila="' + i + '" value="' + esc(ci.seccion || "") + '"></td>' +
          '<td><input data-ci="interruptor" data-fila="' + i + '" value="' + esc(ci.interruptor || "") + '"></td>' +
          "</tr>";
      }).join("") + "</tbody></table></div>" +
      '<div class="campo"><label for="k-observaciones">Observaciones</label>' +
      '<textarea id="k-observaciones" data-k="observaciones" rows="3">' + esc(c.observaciones || "") + "</textarea></div>" +

      '<h3 class="cie-tit">Inspección inicial</h3>' +
      dos(campo("organismo_control", "Organismo de control"), campo("acta_numero", "Acta nº")) +

      '<h3 class="cie-tit">Quién lo firma</h3>' +
      dos(campo("empresa_nif", "NIF de la empresa instaladora"), campo("fecha", "Fecha", "", "date")) +
      dos(campo("instalador", "Instalador/a"), campo("instalador_nif", "DNI del instalador/a")) +
      "</form>" +

      // Lo que devuelve el técnico cuando ya lo ha tramitado. Se sube al
      // momento, sin esperar a «Guardar»: no depende de lo demás del formulario.
      '<h3 class="cie-tit">Boletín tramitado</h3>' +
      (id ? '<div class="rejilla-2">' +
              CIE_ADJUNTOS.map(function (d) {
                return '<div class="campo"><label>' + esc(d.t) + '</label><div id="cie-adj-' + d.clase + '"></div></div>';
              }).join("") + "</div>"
          : '<p style="color:var(--muted-2);font-size:.86rem">Guarda el certificado para poder adjuntar el CIE firmado y la memoria técnica.</p>');

    modal("Certificado de instalación eléctrica" + (c.numero ? " · " + c.numero : ""), cuerpo,
      '<button class="btn btn--fant" id="cie-no">Cancelar</button>' +
      '<button class="btn btn--fant" id="cie-pdf"' + (id ? "" : " disabled title=\"Guarda primero\"") + ">" +
      svg(ico.descarga) + "PDF</button>" +
      '<button class="btn btn--amber" id="cie-si">Guardar</button>', true);

    $("#cie-tipicos").addEventListener("click", function () {
      CIE_TIPICOS.forEach(function (t, i) {
        $$('[data-fila="' + i + '"]').forEach(function (inp) {
          if (inp.dataset.ci === "numero") inp.value = i + 1;
          else if (t[inp.dataset.ci] !== undefined) inp.value = t[inp.dataset.ci];
        });
      });
    });
    // Al elegir el cliente se trae lo que ya está en su ficha: titular, NIF
    // y el emplazamiento.
    rellenarTitular(function (cli) {
      var mayus = function (x) { return String(x || "").trim().toUpperCase(); };
      return {
        titular: nombreCliente(cli),
        titular_nif: cli.nif || "",
        emplazamiento: cli.direccion || "",
        numero_via: cli.numero || "",
        piso: cli.piso || "",
        provincia: mayus(cli.provincia),
        ayuntamiento: mayus(cli.ayuntamiento || cli.ciudad)
      };
    });

    $("#cie-no").addEventListener("click", cerrarModal);
    if (id) $("#cie-pdf").addEventListener("click", function () {
      // Sin referencia catastral el técnico no puede tramitarlo. El servidor
      // también lo comprueba, con lo guardado; esto avisa antes.
      if (!$("#k-ref_catastral").value.trim()) {
        var e = $("#cie-err");
        e.textContent = "Falta la referencia catastral: sin ella no se genera el PDF. Escríbela y guarda.";
        e.hidden = false;
        $("#k-ref_catastral").focus();
        return;
      }
      bajarPdf("/api/admin/cie/" + id + "/pdf", (c.numero || "CIE-" + id) + ".pdf");
    });
    if (id) CIE_ADJUNTOS.forEach(function (d) { adjuntoCie(id, d, (c.archivos || {})[d.clase]); });

    $("#cie-si").addEventListener("click", function () {
      var datos = { circuitos: [] };
      $$("#cie-form [data-k]").forEach(function (el) {
        var v = el.value.trim();
        datos[el.dataset.k] = el.dataset.num ? (v === "" ? null : Number(v)) : v;
      });
      for (var i = 0; i < CIE_FILAS; i++) {
        var fila = {};
        $$('#cie-form [data-fila="' + i + '"]').forEach(function (inp) { fila[inp.dataset.ci] = inp.value.trim(); });
        if (fila.designacion || fila.seccion || fila.interruptor) datos.circuitos.push(fila);
      }
      if (!datos.titular) {
        var e = $("#cie-err");
        e.textContent = "Falta el titular.";
        e.hidden = false;
        return;
      }
      var btn = $("#cie-si");
      btn.disabled = true;
      btn.textContent = "Guardando…";
      api("/api/admin/cie" + (id ? "/" + id : ""), { metodo: id ? "PUT" : "POST", datos: datos })
        .then(function (r) {
          cerrarModal();
          avisar("Certificado " + (r.numero || "") + " guardado");
          ir("certificados");
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = "Guardar";
          var e = $("#cie-err");
          e.textContent = err.message;
          e.hidden = false;
        });
    });
  }).catch(error);
}

/* ── Test de seguridad del cuadro ─────────────────────────────────────── */
// La guía de «Pruebas de seguridad en un cuadro de vivienda» hecha lista para
// ir marcando en la casa. Los puntos, la nota y los defectos los pone el
// servidor (test_seguridad_puntos.py): aquí solo se pinta y se marca, y cada
// vez que cambia algo se le vuelve a pedir la cuenta. Así la nota de la
// pantalla y la del PDF salen de la misma fórmula.
var TS_NIVEL = { peligro: "rojo", deficiente: "naranja", mejorable: "ambar", correcta: "verde", sin_datos: "gris" };
var TS_GRAVEDAD = { muy_grave: "Muy grave", grave: "Grave", leve: "Leve" };

function tsNota(t) {
  return '<span class="ts-pastilla ts-pastilla--' + (TS_NIVEL[t.nivel] || "gris") + '">' +
    (t.puntuacion === null || t.puntuacion === undefined ? "—" : t.puntuacion) + "</span>";
}

// «1 grave», «3 graves»: cuántos defectos hay de una clase.
function tsCuenta(n, clase, color) {
  n = n || 0;
  return '<span class="ts-cuenta ts-cuenta--' + color + '">' + n + " " + clase + (n === 1 ? "" : "s") + "</span>";
}

/* ── Hojas de recomendaciones ─────────────────────────────────────────── */
// Lo que el electricista vio en una visita u obra y lo que recomienda, con el
// porqué. El PDF lo maqueta el servidor (recomendaciones_pdf.py); aquí solo
// se escribe.
var REC_PRIORIDADES = [
  { k: "urgente", txt: "Urgente", color: "rojo", ayuda: "Hay riesgo: cuanto antes" },
  { k: "recomendada", txt: "Recomendable", color: "naranja", ayuda: "En los próximos meses" },
  { k: "mejora", txt: "Mejora", color: "verde", ayuda: "Sin prisa" }
];

/* ── Parte Velvet ─────────────────────────────────────────────────────── */
// Los partes de trabajo de Velvet International: una lista y un editor con
// firmas y fotos. Se guardan en el servidor (velvet.py) y el PDF se escribe
// sobre el impreso de Velvet al descargarlo. Solo el administrador.
// El cliente es el de la obra. Los partes de antes nacían con este nombre
// puesto: se reconoce para cambiarlo por el del cliente.
var VELVET_CLIENTE_ANTIGUO = "Andrés Alonso Martínez";

function velvetVacio() {
  return { id: null, obra_id: null, cliente: "", direccion: "", trabajos: "", materiales: "",
           observaciones: "", firma_cliente: null, firma_operario: null, fotos: [],
           filas: [{ fecha: isoDia(new Date()), operarios: "", entrada: "", salida: "" }] };
}

function nombrePdfVelvet(v) {
  var dia = (v.filas || []).filter(function (f) { return f.fecha; }).map(function (f) { return f.fecha; })[0] ||
            (v.fecha || isoDia(new Date()));
  var cli = llano(v.cliente).normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return "parte-velvet-" + dia + (cli ? "-" + cli : "") + ".pdf";
}

function verVelvet() {
  if (!esAdmin()) { $("#vista").innerHTML = '<div class="vacia">Solo el administrador.</div>'; return; }
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="vv-nuevo">' + svg(ico.mas) + "Nuevo parte</button>";
  $("#vv-nuevo").addEventListener("click", function () { editarVelvet(null); });
  api("/api/admin/velvet").then(function (filas) {
    $("#vista").innerHTML =
      '<div class="herr"><input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar por cliente, dirección u obra…"></div>' +
      '<div class="tabla-caja"><div class="tabla-scroll" id="vv-lista"></div></div>';
    function pintar() {
      var q = llano($("#buscar").value);
      var vistas = filas.filter(function (f) {
        return !q || llano([f.cliente, f.direccion, f.obra, fecha(f.fecha)].join(" ")).indexOf(q) >= 0;
      });
      var caja = $("#vv-lista");
      if (!vistas.length) {
        caja.innerHTML = '<div class="vacia">' + (filas.length ? "No hay partes con esa búsqueda."
          : "Todavía no hay partes de Velvet. Pulsa «Nuevo parte».") + "</div>";
        return;
      }
      var marca = function (si, t) {
        return '<span class="tag ' + (si ? "tag--verde" : "") + '">' + (si ? "✓ " : "") + t + "</span>";
      };
      caja.innerHTML = "<table><thead><tr><th>Fecha</th><th>Cliente</th><th>Dirección</th><th>Firmas</th>" +
        '<th class="num">Fotos</th><th class="num">Acciones</th></tr></thead><tbody>' +
        vistas.map(function (f) {
          return '<tr data-abrir="' + f.id + '" style="cursor:pointer"><td>' + (esc(fecha(f.fecha)) || "—") + "</td>" +
            "<td><b>" + (esc(f.cliente) || "—") + "</b></td>" +
            "<td>" + (esc(f.direccion) || "—") + (f.obra ? '<div class="fc-sub">' + esc(f.obra) + "</div>" : "") + "</td>" +
            "<td>" + marca(f.firmado_cliente, "cliente") + " " + marca(f.firmado_operario, "operario") + "</td>" +
            '<td class="num">' + (f.n_fotos || "—") + "</td>" +
            '<td class="acciones">' +
              '<button data-pdf="' + f.id + '" title="Descargar el PDF">' + svg(ico.descarga) + "</button>" +
              '<button data-editar="' + f.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
              '<button class="borrar" data-borrar="' + f.id + '" title="Borrar">' + svg(ico.papelera) + "</button>" +
            "</td></tr>";
        }).join("") + "</tbody></table>";
      $$("[data-abrir]", caja).forEach(function (tr) {
        tr.addEventListener("click", function (e) {
          if (e.target.closest("button")) return;
          editarVelvet(Number(tr.dataset.abrir));
        });
      });
      $$("[data-editar]", caja).forEach(function (b) {
        b.addEventListener("click", function () { editarVelvet(Number(b.dataset.editar)); });
      });
      $$("[data-pdf]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var f = filas.filter(function (x) { return String(x.id) === b.dataset.pdf; })[0];
          bajarPdf("/api/admin/velvet/" + b.dataset.pdf + "/pdf", nombrePdfVelvet(f));
        });
      });
      $$("[data-borrar]", caja).forEach(function (b) {
        b.addEventListener("click", function () { borrarVelvet(Number(b.dataset.borrar)); });
      });
    }
    pintar();
    $("#buscar").addEventListener("input", pintar);
  }).catch(error);
}

function borrarVelvet(id) {
  if (!confirm("¿Borrar este parte, con sus firmas y fotos? No se puede deshacer.")) return;
  api("/api/admin/velvet/" + id, { metodo: "DELETE" })
    .then(function () { avisar("Parte borrado"); verVelvet(); })
    .catch(error);
}

// Lienzo para firmar con el dedo o el ratón. Guarda la firma como PNG; la
// que ya había se pinta de fondo y se puede completar o borrar.
function padFirma(caja, inicial) {
  var valor = inicial || null;
  caja.innerHTML = '<canvas class="vv-firma__lienzo" aria-label="Firma"></canvas>' +
    '<div class="vv-firma__pie"><small>Firma aquí con el dedo o el ratón</small>' +
    '<button type="button" class="btn btn--fant btn--sm">Borrar firma</button></div>';
  var cv = $("canvas", caja), ctx = null, dibujando = false, ultimo = null;
  function preparar() {
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.round(r.width * dpr));
    cv.height = Math.max(1, Math.round(r.height * dpr));
    ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = ctx.fillStyle = "#1a1f3a";
    if (valor) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(r.width / img.width, r.height / img.height), w = img.width * s, h = img.height * s;
        ctx.drawImage(img, (r.width - w) / 2, (r.height - h) / 2, w, h);
      };
      img.src = valor;
    }
  }
  function punto(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    dibujando = true; ultimo = punto(e);
    ctx.beginPath(); ctx.arc(ultimo.x, ultimo.y, 1.2, 0, Math.PI * 2); ctx.fill();
  });
  cv.addEventListener("pointermove", function (e) {
    if (!dibujando) return;
    var p = punto(e);
    ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ultimo = p;
  });
  function fin() {
    if (!dibujando) return;
    dibujando = false;
    valor = cv.toDataURL("image/png");
  }
  cv.addEventListener("pointerup", fin);
  cv.addEventListener("pointercancel", fin);
  $("button", caja).addEventListener("click", function () {
    ctx.clearRect(0, 0, cv.width, cv.height);
    valor = null;
  });
  preparar();
  return { valor: function () { return valor; } };
}

function editarVelvet(id) {
  $("#vista").innerHTML = '<div class="vacia">Cargando…</div>';
  Promise.all([id ? api("/api/admin/velvet/" + id) : Promise.resolve(velvetVacio()),
               cargarRef("obras"), cargarRef("clientes"), api("/api/admin/tiempos")]).then(function (res) {
    var v = res[0], partes = res[3] || [];
    if (!v.filas || !v.filas.length) v.filas = [{ fecha: "", operarios: "", entrada: "", salida: "" }];
    function clienteDeLaObra() {
      var o = (cache.obras || []).filter(function (x) { return x.id === v.obra_id; })[0];
      var c = o && (cache.clientes || []).filter(function (x) { return x.id === o.cliente_id; })[0];
      return c ? nombreCliente(c) : "";
    }
    // Un parte de antes, con el nombre que se ponía solo: al abrirlo se propone
    // el cliente de su obra. Si el cliente ya lo firmó, no se toca.
    if (v.cliente === VELVET_CLIENTE_ANTIGUO && !v.firma_cliente) v.cliente = clienteDeLaObra() || v.cliente;
    $("#vista-acciones").innerHTML =
      '<button class="btn btn--fant" id="vv-volver">← Partes</button>' +
      '<button class="btn btn--fant" id="vv-pdf">' + svg(ico.descarga) + "Guardar y descargar PDF</button>" +
      '<button class="btn btn--amber" id="vv-guardar">Guardar</button>';
    var area = function (id_, t, valor, ayuda) {
      return '<div class="campo"><label for="' + id_ + '">' + t + "</label>" +
             '<textarea id="' + id_ + '" rows="4">' + esc(valor || "") + "</textarea>" +
             (ayuda ? '<small style="color:var(--muted-2);font-size:.79rem">' + ayuda + "</small>" : "") + "</div>";
    };
    $("#vista").innerHTML =
      '<div class="aviso aviso--err" id="vv-err" hidden></div>' +
      '<div class="tarjeta vv-form" style="max-width:880px">' +
        '<h3 style="margin:0 0 12px">' + (v.id ? "Parte de trabajo" : "Nuevo parte de trabajo") + "</h3>" +
        '<div class="campo"><label for="vv-obra">Obra</label><select id="vv-obra">' +
          '<option value="">— sin obra —</option>' +
          (cache.obras || []).map(function (o) {
            return '<option value="' + o.id + '"' + (String(o.id) === String(v.obra_id || "") ? " selected" : "") + ">" +
                   esc(o.titulo) + "</option>";
          }).join("") + "</select>" +
          '<small style="color:var(--muted-2);font-size:.79rem">Al elegirla se ponen su cliente, su dirección y, en cada día, ' +
          "cuántos profesionales tienen parte de horas en ella.</small></div>" +
        '<div class="rejilla-2">' +
          '<div class="campo"><label for="vv-cliente">Cliente</label><input id="vv-cliente" value="' + esc(v.cliente || "") + '"></div>' +
          '<div class="campo"><label for="vv-direccion">Dirección</label><input id="vv-direccion" value="' + esc(v.direccion || "") + '"></div>' +
        "</div>" +
        '<h3 style="margin:18px 0 8px">Días <span style="color:var(--muted);font-weight:400;font-size:.85rem">(hasta 3)</span></h3>' +
        '<div id="vv-filas"></div>' +
        '<button type="button" class="btn btn--fant btn--sm" id="vv-mas">' + svg(ico.mas) + "Añadir día</button>" +
        '<div style="margin-top:18px">' +
          area("vv-trabajos", "Trabajos realizados", v.trabajos) +
          area("vv-materiales", "Materiales utilizados", v.materiales, "Uno por línea, si quieres") +
          area("vv-observaciones", "Observaciones generales", v.observaciones,
               "Si el texto es largo, en el PDF la letra se hace más pequeña para que quepa") +
        "</div>" +
        '<div class="vv-firmas">' +
          '<div><div class="vis-cab__t" style="margin-bottom:6px">Firma y sello cliente</div><div class="vv-firma" id="vv-firma-cliente"></div></div>' +
          '<div><div class="vis-cab__t" style="margin-bottom:6px">Firma operario</div><div class="vv-firma" id="vv-firma-operario"></div></div>' +
        "</div>" +
        '<div class="vis-cab" style="margin-top:18px"><span class="vis-cab__t">Fotos <small>(van en hojas al final del PDF)</small></span>' +
          '<span class="vis-cab__btns">' +
          '<label class="btn btn--amber btn--sm">' + svg(ico.camara) + "Hacer foto" +
            '<input type="file" accept="image/*" capture="environment" class="vv-imagen" hidden></label>' +
          '<label class="btn btn--fant btn--sm">' + svg(ico.mas) + "Subir imagen" +
            '<input type="file" accept="image/*" multiple class="vv-imagen" hidden></label></span></div>' +
        '<div class="fotos" id="vv-fotos"></div>' +
        (v.id ? '<div style="margin-top:22px;border-top:1px solid var(--line);padding-top:14px">' +
                '<button type="button" class="btn btn--peligro btn--sm" id="vv-borrar">Borrar este parte</button></div>' : "") +
      "</div>";

    var firmaCliente = padFirma($("#vv-firma-cliente"), v.firma_cliente);
    var firmaOperario = padFirma($("#vv-firma-operario"), v.firma_operario);
    var galeria = galeriaFotos({
      caja: "#vv-fotos", entradas: "#vista .vv-imagen", guardar: "#vv-guardar",
      existentes: v.fotos, padre: function () { return "velvet/" + v.id; }
    });

    function fila(f, i) {
      return '<div class="vv-fila" data-i="' + i + '">' +
        '<div class="campo"><label>Fecha</label><input type="date" data-k="fecha" value="' + esc(f.fecha) + '"></div>' +
        '<div class="campo"><label>Operarios</label><input type="number" min="0" max="99" step="1" inputmode="numeric" ' +
          'data-k="operarios" value="' + esc(f.operarios) + '" placeholder="Nº"></div>' +
        '<div class="campo"><label>Entrada</label><input type="time" data-k="entrada" value="' + esc(f.entrada) + '"></div>' +
        '<div class="campo"><label>Salida</label><input type="time" data-k="salida" value="' + esc(f.salida) + '"></div>' +
        (v.filas.length > 1
          ? '<button type="button" class="vv-fila__x" data-quitar-dia="' + i + '" title="Quitar el día">' + svg(ico.papelera) + "</button>"
          : "<span></span>") + "</div>";
    }
    function pintarFilas() {
      $("#vv-filas").innerHTML = v.filas.map(fila).join("");
      $("#vv-mas").hidden = v.filas.length >= 3;
      $$("[data-quitar-dia]").forEach(function (b) {
        b.addEventListener("click", function () { v.filas.splice(Number(b.dataset.quitarDia), 1); pintarFilas(); });
      });
    }
    // Cuántos profesionales tienen parte de horas en la obra ese día.
    function operariosDe(dia) {
      if (!v.obra_id || !dia) return "";
      var pros = {};
      partes.forEach(function (t) {
        if (String(t.obra_id) === String(v.obra_id) && String(t.fecha || "").slice(0, 10) === dia && t.profesional_id)
          pros[t.profesional_id] = 1;
      });
      var n = Object.keys(pros).length;
      return n ? String(n) : "";
    }
    pintarFilas();

    $("#vv-obra").addEventListener("change", function () {
      // El cliente se cambia si estaba vacío o venía puesto solo (de la obra
      // anterior o del nombre antiguo); si se escribió a mano, se respeta.
      var actual = String(v.cliente || "").trim();
      var puestoSolo = !actual || actual === VELVET_CLIENTE_ANTIGUO || actual === clienteDeLaObra().trim();
      v.obra_id = this.value ? Number(this.value) : null;
      var o = (cache.obras || []).filter(function (x) { return x.id === v.obra_id; })[0];
      if (!o) return;
      // La dirección y el cliente, los de la obra.
      var dir = [[o.direccion, o.numero, o.piso].filter(Boolean).join(" "),
                 [o.cp, o.ciudad].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      if (dir) { v.direccion = dir; $("#vv-direccion").value = dir; }
      if (puestoSolo) { v.cliente = clienteDeLaObra(); $("#vv-cliente").value = v.cliente; }
      v.filas.forEach(function (f) { if (!String(f.operarios || "").trim()) f.operarios = operariosDe(f.fecha); });
      pintarFilas();
    });
    $("#vista .vv-form").addEventListener("input", function (e) {
      var el = e.target;
      if (el.id === "vv-cliente") v.cliente = el.value;
      else if (el.id === "vv-direccion") v.direccion = el.value;
      else if (el.id === "vv-trabajos") v.trabajos = el.value;
      else if (el.id === "vv-materiales") v.materiales = el.value;
      else if (el.id === "vv-observaciones") v.observaciones = el.value;
      else if (el.dataset.k && el.closest(".vv-fila")) {
        var f = v.filas[Number(el.closest(".vv-fila").dataset.i)];
        f[el.dataset.k] = el.value;
        if (el.dataset.k === "fecha" && !String(f.operarios || "").trim()) {
          f.operarios = operariosDe(f.fecha);
          el.closest(".vv-fila").querySelector('[data-k="operarios"]').value = f.operarios;
        }
      }
    });
    $("#vv-mas").addEventListener("click", function () {
      if (v.filas.length >= 3) return;
      var ultima = v.filas[v.filas.length - 1] || {};
      var f = { fecha: "", operarios: "", entrada: ultima.entrada || "", salida: ultima.salida || "" };
      if (ultima.fecha) {
        var d = new Date(ultima.fecha + "T12:00");
        d.setDate(d.getDate() + 1);
        f.fecha = isoDia(d);
        f.operarios = operariosDe(f.fecha);
      }
      v.filas.push(f);
      pintarFilas();
    });

    // Guarda el parte y luego sube las fotos nuevas (necesitan su id).
    function guardar() {
      var err = $("#vv-err"), btn = $("#vv-guardar"), btnPdf = $("#vv-pdf");
      err.hidden = true;
      btn.disabled = btnPdf.disabled = true; btn.textContent = "Guardando…";
      var datos = {
        obra_id: v.obra_id || null, cliente: v.cliente, direccion: v.direccion,
        filas: v.filas.map(function (f) {
          return { fecha: f.fecha || "", operarios: String(f.operarios || ""), entrada: f.entrada || "", salida: f.salida || "" };
        }),
        trabajos: v.trabajos || "", materiales: v.materiales || "", observaciones: v.observaciones || "",
        firma_cliente: firmaCliente.valor(), firma_operario: firmaOperario.valor()
      };
      return api("/api/admin/velvet" + (v.id ? "/" + v.id : ""), { metodo: v.id ? "PUT" : "POST", datos: datos })
        .then(function (r) {
          v.id = r.id;
          return galeria.subir();
        })
        .then(function () {
          btn.disabled = btnPdf.disabled = false; btn.textContent = "Guardar";
          if (!$("#vv-borrar")) {
            // Recién creado: ya se puede borrar.
            $(".vv-form").insertAdjacentHTML("beforeend",
              '<div style="margin-top:22px;border-top:1px solid var(--line);padding-top:14px">' +
              '<button type="button" class="btn btn--peligro btn--sm" id="vv-borrar">Borrar este parte</button></div>');
            $("#vv-borrar").addEventListener("click", function () { borrarVelvet(v.id); });
          }
          avisar("Parte guardado");
          return v.id;
        })
        .catch(function (e) {
          btn.disabled = btnPdf.disabled = false; btn.textContent = "Guardar";
          err.textContent = e.message; err.hidden = false;
          window.scrollTo(0, 0);
          throw e;
        });
    }
    $("#vv-guardar").addEventListener("click", function () { guardar().catch(function () {}); });
    $("#vv-pdf").addEventListener("click", function () {
      guardar().then(function (id_) { bajarPdf("/api/admin/velvet/" + id_ + "/pdf", nombrePdfVelvet(v)); })
        .catch(function () {});
    });
    $("#vv-volver").addEventListener("click", verVelvet);
    if ($("#vv-borrar")) $("#vv-borrar").addEventListener("click", function () { borrarVelvet(v.id); });
  }).catch(error);
}

function verRecomendaciones() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nueva hoja</button>";
  $("#btn-nuevo").addEventListener("click", function () { editarRecomendacion(null); });

  api("/api/admin/recomendaciones").then(function (filas) {
    $("#vista").innerHTML =
      '<div class="herr"><input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar por cliente o dirección…"></div>' +
      '<div class="tabla-caja"><div class="tabla-scroll" id="caja-rec"></div></div>';

    function pintar() {
      var q = llano($("#buscar").value);
      var vistas = filas.filter(function (f) {
        return !q || llano([f.numero, f.titular, f.direccion, f.cliente, f.autor].join(" ")).indexOf(q) >= 0;
      });
      var caja = $("#caja-rec");
      if (!vistas.length) {
        caja.innerHTML = '<div class="vacia">Todavía no hay hojas de recomendaciones. Pulsa «Nueva hoja».</div>';
        return;
      }
      caja.innerHTML = "<table><thead><tr><th>Número</th><th>Fecha</th><th>Cliente</th>" +
        "<th>Dirección</th><th>Recomendaciones</th><th>Electricista</th>" +
        "<th class=\"num\">Acciones</th></tr></thead><tbody>" +
        vistas.map(function (f) {
          var cuentas = [[f.urgentes, "urgente", "rojo"], [f.recomendadas, "recomendable", "naranja"],
                         [f.mejoras, "mejora", "verde"]]
            .filter(function (d) { return d[0]; })
            .map(function (d) { return tsCuenta(d[0], d[1], d[2]); })
            .join(" ");
          return "<tr><td><b>" + (esc(f.numero) || "—") + "</b></td>" +
            "<td>" + esc(fecha(f.fecha)) + "</td>" +
            "<td>" + (esc(f.titular) || "—") + "</td><td>" + (esc(f.direccion) || "—") + "</td>" +
            "<td>" + (cuentas || '<span style="color:var(--muted-2)">ninguna</span>') + "</td>" +
            "<td>" + (esc(f.autor) || "—") + "</td>" +
            '<td class="acciones">' +
              '<button data-pdf="' + f.id + '" title="Descargar la hoja">' + svg(ico.descarga) + "</button>" +
              '<button data-editar="' + f.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
              '<button class="borrar" data-borrar="' + f.id + '" title="Borrar">' + svg(ico.papelera) + "</button>" +
            "</td></tr>";
        }).join("") + "</tbody></table>";

      $$("[data-pdf]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var f = filas.filter(function (x) { return String(x.id) === b.dataset.pdf; })[0];
          bajarPdf("/api/admin/recomendaciones/" + f.id + "/pdf", (f.numero || "REC-" + f.id) + ".pdf");
        });
      });
      $$("[data-editar]", caja).forEach(function (b) {
        b.addEventListener("click", function () { editarRecomendacion(b.dataset.editar); });
      });
      $$("[data-borrar]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var cual = b.dataset.borrar;
          modal("Confirmar borrado",
            "<p style='color:var(--muted)'>Se va a borrar esta hoja de recomendaciones. No se puede deshacer.</p>",
            '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
            '<button class="btn btn--peligro" id="b-si">Borrar</button>');
          $("#b-no").addEventListener("click", cerrarModal);
          $("#b-si").addEventListener("click", function () {
            api("/api/admin/recomendaciones/" + cual, { metodo: "DELETE" })
              .then(function () { cerrarModal(); avisar("Hoja borrada"); ir("recomendaciones"); })
              .catch(function (e) { avisar(e.message, "err"); });
          });
        });
      });
    }
    pintar();
    $("#buscar").addEventListener("input", pintar);
  }).catch(error);
}

function editarRecomendacion(id) {
  // Las visitas solo si se pueden leer: sin ellas, la hoja se hace igual.
  var visitas = cargarRef("visitas").catch(function () { return []; });
  Promise.all([
    id ? api("/api/admin/recomendaciones/" + id) : Promise.resolve(null),
    cargarRef("clientes"), cargarRef("obras"), visitas
  ]).then(function (res) {
    var h = res[0] || {
      fecha: new Date().toISOString().slice(0, 10),
      autor: (YO && YO.nombre) || "",
      usuario_id: respDefecto(),
      puntos: []
    };
    // Las recomendaciones, tal como se van escribiendo. Se pintan desde aquí.
    var P = (h.puntos || []).map(function (p) { return Object.assign({}, p); });
    if (!P.length) P.push({ prioridad: "urgente", titulo: "" });

    function campo(clave, etiqueta, tipo, ph) {
      var v = h[clave] === null || h[clave] === undefined ? "" : h[clave];
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<input id="k-' + clave + '" data-k="' + clave + '" type="' + (tipo || "text") +
        '" value="' + esc(v) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + "></div>";
    }
    function texto(clave, etiqueta, filas, ph) {
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<textarea id="k-' + clave + '" data-k="' + clave + '" rows="' + filas + '" placeholder="' + esc(ph) + '">' +
        esc(h[clave] || "") + "</textarea></div>";
    }
    function dos(a, b) { return '<div class="rejilla-2">' + a + b + "</div>"; }
    function refer(clave, etiqueta, lista) {
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<select id="k-' + clave + '" data-k="' + clave + '" data-num="1"><option value="">— ninguna —</option>' +
        (cache[lista] || []).map(function (o) {
          var nom = lista === "clientes" ? nombreCliente(o)
            : lista === "visitas" ? [o.titulo || "Visita", o.cliente, fecha(o.fecha)].filter(Boolean).join(" · ")
            : o.titulo || "";
          return '<option value="' + o.id + '"' + (String(h[clave] || "") === String(o.id) ? " selected" : "") +
                 ">" + esc(nom) + "</option>";
        }).join("") + "</select></div>";
    }

    function puntoHTML(p, i) {
      return '<section class="rec-punto rec-punto--' + p.prioridad + '" data-i="' + i + '">' +
        '<div class="rec-punto__cab"><b>Recomendación ' + (i + 1) + "</b>" +
          '<span class="rec-punto__mover">' +
            (i > 0 ? '<button type="button" data-subir="' + i + '" title="Subir">' + svg(ico.arriba) + "</button>" : "") +
            (i < P.length - 1 ? '<button type="button" data-bajar="' + i + '" title="Bajar">' + svg(ico.abajo) + "</button>" : "") +
            '<button type="button" class="borrar" data-quitar="' + i + '" title="Quitar">' + svg(ico.papelera) + "</button>" +
          "</span></div>" +
        '<div class="rec-prio">' + REC_PRIORIDADES.map(function (r) {
          return '<button type="button" class="rec-prio__b rec-prio__b--' + r.k + (p.prioridad === r.k ? " is-on" : "") +
            '" data-prio="' + r.k + '" data-i="' + i + '">' + esc(r.txt) + "<small>" + esc(r.ayuda) + "</small></button>";
        }).join("") + "</div>" +
        '<div class="campo"><label>Qué recomendamos</label>' +
          '<input data-p="titulo" data-i="' + i + '" value="' + esc(p.titulo || "") +
          '" placeholder="Ej.: Instalar un interruptor diferencial de 30 mA"></div>' +
        '<div class="campo"><label>Lo que hemos visto</label>' +
          '<textarea data-p="visto" data-i="' + i + '" rows="2" placeholder="Ej.: El cuadro no tiene diferencial, solo dos automáticos.">' +
          esc(p.visto || "") + "</textarea></div>" +
        '<div class="campo"><label>Por qué se lo recomendamos</label>' +
          '<textarea data-p="porque" data-i="' + i + '" rows="2" placeholder="Explícalo para alguien que no es electricista.">' +
          esc(p.porque || "") + "</textarea></div>" +
        '<div class="campo" style="margin-bottom:0"><label>Coste orientativo (opcional)</label>' +
          '<input data-p="coste" data-i="' + i + '" value="' + esc(p.coste || "") + '" placeholder="Ej.: 150 – 220 €"></div>' +
        "</section>";
    }
    function pintarPuntos() {
      $("#rec-puntos").innerHTML = P.length ? P.map(puntoHTML).join("")
        : '<p class="ts-ayuda">Sin recomendaciones: la hoja dirá que no hay nada que cambiar.</p>';
    }

    var cuerpo = '<div class="aviso aviso--err" id="rec-err" hidden></div><form id="rec-form">' +
      '<h3 class="cie-tit">De dónde sale</h3>' +
      dos(refer("cliente_id", "Cliente (opcional)", "clientes"), refer("cliente_final_id", "Cliente final", "clientes")) +
      refer("visita_id", "Visita (opcional)", "visitas") +
      dos(refer("obra_id", "Obra (opcional)", "obras"), campo("fecha", "Fecha", "date")) +
      dos(campo("titular", "Nombre del cliente en la hoja"), campo("direccion", "Dirección")) +
      campo("autor", "Electricista") +
      '<h3 class="cie-tit">Lo que hemos visto</h3>' +
      texto("visto", "En general (opcional)", 3,
            "Cómo está la instalación y qué se ha revisado. Lo concreto va en cada recomendación.") +
      '<h3 class="cie-tit">Recomendaciones</h3>' +
      '<p class="ts-ayuda" style="margin-bottom:12px">En el PDF salen ordenadas de la más urgente a la que puede ' +
      "esperar. Escribe el porqué pensando en alguien que no es electricista.</p>" +
      '<div id="rec-puntos"></div>' +
      '<button type="button" class="btn btn--fant btn--sm" id="rec-mas" style="margin-top:10px">' +
        svg(ico.mas) + "Añadir recomendación</button>" +
      '<h3 class="cie-tit">En resumen</h3>' +
      texto("conclusion", "Conclusión (opcional)", 2, "Ej.: Lo primero es el diferencial; lo demás puede ir después.") +
      "</form>";

    modal("Hoja de recomendaciones" + (h.numero ? " · " + h.numero : ""), cuerpo,
      '<button class="btn btn--fant" id="rec-no">Cancelar</button>' +
      '<button class="btn btn--fant" id="rec-pdf"' + (id ? "" : " disabled title=\"Guarda primero\"") + ">" +
      svg(ico.descarga) + "PDF</button>" +
      '<button class="btn btn--amber" id="rec-si">Guardar</button>', true);
    pintarPuntos();

    var form = $("#rec-form");
    form.addEventListener("input", function (ev) {
      var el = ev.target;
      if (el.dataset.p) P[+el.dataset.i][el.dataset.p] = el.value;
    });
    form.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("button") : null;
      if (!b || !form.contains(b)) return;
      var d = b.dataset, i;
      if (d.prio) {
        P[+d.i].prioridad = d.prio;
      } else if (d.subir) {
        i = +d.subir; P.splice(i - 1, 0, P.splice(i, 1)[0]);
      } else if (d.bajar) {
        i = +d.bajar; P.splice(i + 1, 0, P.splice(i, 1)[0]);
      } else if (d.quitar) {
        P.splice(+d.quitar, 1);
      } else if (b.id === "rec-mas") {
        P.push({ prioridad: "recomendada", titulo: "" });
        pintarPuntos();
        var ultimo = $$('#rec-puntos [data-p="titulo"]').pop();
        if (ultimo) ultimo.focus();
        return;
      } else return;
      pintarPuntos();
    });

    // Al elegir cliente o visita se rellena lo que esté vacío.
    function rellenar(datos) {
      Object.keys(datos).forEach(function (k) {
        var el = $("#k-" + k);
        if (el && !el.value.trim() && datos[k]) el.value = datos[k];
      });
    }
    rellenarTitular(titularYDireccion);
    $("#k-visita_id").addEventListener("change", function () {
      var v = (cache.visitas || []).filter(function (x) { return String(x.id) === $("#k-visita_id").value; })[0];
      if (!v) return;
      if (v.cliente_id && !$("#k-cliente_id").value) {
        $("#k-cliente_id").value = String(v.cliente_id);
        $("#k-cliente_final_id").ponerFinal(v.cliente_final_id);
      }
      var suyo = (cache.clientes || []).filter(function (x) { return x.id === (v.cliente_final_id || v.cliente_id); })[0];
      var datos = suyo ? titularYDireccion(suyo) : {};
      if (v.direccion) datos.direccion = v.direccion;
      datos.visto = v.notas;
      datos.fecha = v.fecha;
      rellenar(datos);
    });

    $("#rec-no").addEventListener("click", cerrarModal);
    if (id) $("#rec-pdf").addEventListener("click", function () {
      bajarPdf("/api/admin/recomendaciones/" + id + "/pdf", (h.numero || "REC-" + id) + ".pdf");
    });

    $("#rec-si").addEventListener("click", function () {
      var datos = {};
      $$("#rec-form [data-k]").forEach(function (el) {
        var v = el.value.trim();
        datos[el.dataset.k] = el.dataset.num ? (v === "" ? null : Number(v)) : v;
      });
      datos.puntos = P.filter(function (p) { return (p.titulo || "").trim(); });
      var e = $("#rec-err");
      var fallo = !datos.titular ? "Falta el nombre del cliente."
        : P.some(function (p) { return !(p.titulo || "").trim() && ((p.visto || "").trim() || (p.porque || "").trim()); })
          ? "Hay una recomendación sin «Qué recomendamos». Escríbelo o quítala." : "";
      if (fallo) {
        e.textContent = fallo;
        e.hidden = false;
        $("#modal .modal__caja").scrollTop = 0;
        return;
      }
      if (h.usuario_id !== undefined) datos.usuario_id = h.usuario_id;
      var btn = $("#rec-si");
      btn.disabled = true;
      btn.textContent = "Guardando…";
      api("/api/admin/recomendaciones" + (id ? "/" + id : ""), { metodo: id ? "PUT" : "POST", datos: datos })
        .then(function (r) {
          cerrarModal();
          avisar("Hoja " + (r.numero || "") + " guardada");
          ir("recomendaciones");
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = "Guardar";
          e.textContent = err.message;
          e.hidden = false;
          $("#modal .modal__caja").scrollTop = 0;
        });
    });
  }).catch(error);
}

function verTestsSeguridad() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nuevo test</button>";
  $("#btn-nuevo").addEventListener("click", function () { editarTest(null); });

  api("/api/admin/tests-seguridad").then(function (filas) {
    $("#vista").innerHTML =
      '<div class="herr"><input type="search" id="buscar" value="' + esc(qUrl()) + '" placeholder="Buscar por titular o dirección…"></div>' +
      '<div class="tabla-caja"><div class="tabla-scroll" id="caja-ts"></div></div>';

    function pintar() {
      var q = llano($("#buscar").value);
      var vistas = filas.filter(function (f) {
        return !q || llano([f.numero, f.titular, f.direccion, f.cliente].join(" ")).indexOf(q) >= 0;
      });
      var caja = $("#caja-ts");
      if (!vistas.length) {
        caja.innerHTML = '<div class="vacia">Todavía no hay tests de seguridad. Pulsa «Nuevo test».</div>';
        return;
      }
      caja.innerHTML = "<table><thead><tr><th>Número</th><th>Fecha</th><th>Titular</th>" +
        "<th>Dirección</th><th class=\"num\">Puntuación</th><th>Defectos</th>" +
        "<th class=\"num\">Acciones</th></tr></thead><tbody>" +
        vistas.map(function (f) {
          var defectos = [[f.muy_graves, "muy grave", "rojo"], [f.graves, "grave", "naranja"],
                          [f.leves, "leve", "gris"]]
            .filter(function (d) { return d[0]; })
            .map(function (d) { return tsCuenta(d[0], d[1], d[2]); })
            .join(" ");
          return "<tr><td><b>" + (esc(f.numero) || "—") + "</b></td>" +
            "<td>" + esc(fecha(f.fecha)) + "</td>" +
            "<td>" + (esc(f.titular) || "—") + "</td><td>" + (esc(f.direccion) || "—") + "</td>" +
            '<td class="num">' + tsNota(f) + "</td>" +
            "<td>" + (defectos || '<span style="color:var(--muted-2)">ninguno</span>') +
            (f.pendientes ? '<div style="font-size:.78rem;color:var(--muted-2)">' + f.pendientes + " sin comprobar</div>" : "") +
            "</td>" +
            '<td class="acciones">' +
              '<button data-pdf="' + f.id + '" title="Descargar el informe">' + svg(ico.descarga) + "</button>" +
              '<button data-editar="' + f.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
              '<button class="borrar" data-borrar="' + f.id + '" title="Borrar">' + svg(ico.papelera) + "</button>" +
            "</td></tr>";
        }).join("") + "</tbody></table>";

      $$("[data-pdf]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var f = filas.filter(function (x) { return String(x.id) === b.dataset.pdf; })[0];
          bajarPdf("/api/admin/tests-seguridad/" + f.id + "/pdf", (f.numero || "TS-" + f.id) + ".pdf");
        });
      });
      $$("[data-editar]", caja).forEach(function (b) {
        b.addEventListener("click", function () { editarTest(b.dataset.editar); });
      });
      $$("[data-borrar]", caja).forEach(function (b) {
        b.addEventListener("click", function () {
          var cual = b.dataset.borrar;
          modal("Confirmar borrado",
            "<p style='color:var(--muted)'>Se va a borrar este test de seguridad. No se puede deshacer.</p>",
            '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
            '<button class="btn btn--peligro" id="b-si">Borrar</button>');
          $("#b-no").addEventListener("click", cerrarModal);
          $("#b-si").addEventListener("click", function () {
            api("/api/admin/tests-seguridad/" + cual, { metodo: "DELETE" })
              .then(function () { cerrarModal(); avisar("Test borrado"); ir("tests_seguridad"); })
              .catch(function (e) { avisar(e.message, "err"); });
          });
        });
      });
    }
    pintar();
    $("#buscar").addEventListener("input", pintar);
  }).catch(error);
}

// La cabecera con la nota: se queda pegada arriba mientras se baja por la lista.
function tsCabeceraHTML(r) {
  var n = r.n || {};
  return '<div class="ts-nota__num ts-nota__num--' + (TS_NIVEL[r.nivel] || "gris") + '">' +
      (r.puntuacion === null || r.puntuacion === undefined ? "—" : r.puntuacion) +
      "<small>sobre 100</small></div>" +
    '<div class="ts-nota__txt"><b>' + esc(r.veredicto) + "</b>" +
      '<div class="ts-nota__cuentas">' +
        tsCuenta(n.muy_grave, "muy grave", "rojo") + tsCuenta(n.grave, "grave", "naranja") +
        tsCuenta(n.leve, "leve", "gris") +
        "<span>" + r.hechas + " de " + r.total + " comprobados</span>" +
      "</div></div>";
}

// El final del formulario: lo mismo que saldrá en el PDF, de más a menos grave.
function tsInformeHTML(r) {
  if (r.nivel === "sin_datos") return '<p class="ts-informe__vacio">' + esc(r.porque) + "</p>";
  var h = '<p class="ts-informe__porque ts-informe__porque--' + TS_NIVEL[r.nivel] + '"><b>' +
          esc(r.veredicto) + ".</b> " + esc(r.porque) + "</p>";
  ["muy_grave", "grave", "leve"].forEach(function (g) {
    (r.defectos[g] || []).forEach(function (d) {
      h += '<div class="ts-defecto ts-defecto--' + g + '">' +
        '<p class="ts-defecto__tit"><span>' + esc(TS_GRAVEDAD[g]) + "</span> " + esc(d.numero) + " · " +
        esc(d.defecto) + (d.detalle ? " <i>(" + esc(d.detalle) + ")</i>" : "") + "</p>" +
        "<p><b>Qué hacer:</b> " + esc(d.recomendacion) + "</p>" +
        "<p><b>Por qué:</b> " + esc(d.porque) + "</p></div>";
    });
  });
  if (r.siempre) h += '<p class="ts-informe__siempre"><b>Además:</b> ' + esc(r.siempre) + "</p>";
  if (r.pendientes) {
    h += '<p class="ts-informe__siempre">Quedan ' + r.pendientes +
         " puntos sin comprobar: la puntuación solo cuenta lo revisado.</p>";
  }
  return h;
}

function editarTest(id) {
  Promise.all([
    api("/api/admin/tests-seguridad/plantilla"),
    id ? api("/api/admin/tests-seguridad/" + id) : Promise.resolve(null),
    cargarRef("clientes"), cargarRef("obras")
  ]).then(function (res) {
    var plantilla = res[0];
    var t = res[1] || {
      fecha: new Date().toISOString().slice(0, 10),
      instalador: (YO && YO.nombre) || "",
      usuario_id: respDefecto(),
      respuestas: { estados: {}, valores: {} }
    };
    // Lo marcado. Es lo único que se manda al servidor para que haga la cuenta.
    var R = { estados: Object.assign({}, t.respuestas.estados), valores: Object.assign({}, t.respuestas.valores) };

    function campo(clave, etiqueta, tipo) {
      var v = t[clave] === null || t[clave] === undefined ? "" : t[clave];
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<input id="k-' + clave + '" data-k="' + clave + '" type="' + (tipo || "text") +
        '" value="' + esc(v) + '"></div>';
    }
    function dos(a, b) { return '<div class="rejilla-2">' + a + b + "</div>"; }
    function refer(clave, etiqueta, lista) {
      return '<div class="campo"><label for="k-' + clave + '">' + esc(etiqueta) + "</label>" +
        '<select id="k-' + clave + '" data-k="' + clave + '" data-num="1"><option value="">— ninguno —</option>' +
        (cache[lista] || []).map(function (o) {
          return '<option value="' + o.id + '"' + (String(t[clave] || "") === String(o.id) ? " selected" : "") +
                 ">" + esc(o.titulo || nombreCliente(o)) + "</option>";
        }).join("") + "</select></div>";
    }
    function medidaHTML(m) {
      return '<label class="ts-medida">' + esc(m.etiqueta) +
        '<span><input data-m="' + m.clave + '" inputmode="decimal" value="' + esc(R.valores[m.clave] || "") + '">' +
        (m.unidad ? "<em>" + esc(m.unidad) + "</em>" : "") + "</span></label>";
    }
    function puntoHTML(p) {
      var e = R.estados[p.clave];
      var boton = function (estado, texto) {
        return '<button type="button" class="ts-b ts-b--' + estado + (e === estado ? " is-on" : "") +
               '" data-p="' + p.clave + '" data-e="' + estado + '">' + texto + "</button>";
      };
      return '<div class="ts-punto" data-punto="' + p.clave + '">' +
        '<div class="ts-punto__txt">' + esc(p.texto) +
          ' <span class="ts-grav ts-grav--' + p.gravedad + '">' + esc(plantilla.gravedades[p.gravedad]) + "</span>" +
          (p.medidas.length ? '<div class="ts-medidas">' + p.medidas.map(medidaHTML).join("") + "</div>" : "") +
        "</div>" +
        '<div class="ts-punto__res">' +
          (p.auto
            ? '<span class="ts-auto" data-auto="' + p.clave + '">Escribe la medida</span>'
            : boton("ok", "Sí") + boton("fallo", "No") + (p.na ? boton("na", "N/A") : "")) +
        "</div></div>";
    }

    var cuerpo = '<div class="aviso aviso--err" id="ts-err" hidden></div>' +
      '<div class="ts-nota" id="ts-nota"></div><form id="ts-form">' +
      '<h3 class="cie-tit">Vivienda</h3>' +
      dos(refer("cliente_id", "Cliente (opcional)", "clientes"), refer("cliente_final_id", "Cliente final", "clientes")) +
      refer("obra_id", "Obra (opcional)", "obras") +
      dos(campo("titular", "Titular"), campo("direccion", "Dirección")) +
      dos(campo("instalador", "Quién lo revisa"), campo("fecha", "Fecha", "date")) +
      '<p class="ts-ayuda">Marca <b>Sí</b> si se cumple y <b>No</b> si hay defecto. Lo que no se marca ' +
      "queda como «sin comprobar» y no cuenta en la nota. Donde hay una medida, se escribe el valor y " +
      "el resultado sale solo.</p>" +
      plantilla.bloques.map(function (b) {
        return '<h3 class="cie-tit">' + esc(b.titulo) + "</h3>" +
          (b.nota ? '<p class="ts-ayuda">' + esc(b.nota) + "</p>" : "") +
          b.grupos.map(function (g) {
            return '<section class="ts-grupo"><h4><span>' + esc(g.numero) + "</span>" + esc(g.titulo) + "</h4>" +
              g.puntos.map(puntoHTML).join("") + "</section>";
          }).join("");
      }).join("") +
      '<div class="campo" style="margin-top:16px"><label for="k-observaciones">Observaciones</label>' +
      '<textarea id="k-observaciones" data-k="observaciones" rows="3">' + esc(t.observaciones || "") + "</textarea></div>" +
      '<h3 class="cie-tit">Resultado y recomendaciones</h3><div id="ts-informe"></div>' +
      "</form>";

    modal("Test de seguridad" + (t.numero ? " · " + t.numero : ""), cuerpo,
      '<button class="btn btn--fant" id="ts-no">Cancelar</button>' +
      '<button class="btn btn--fant" id="ts-pdf"' + (id ? "" : " disabled title=\"Guarda primero\"") + ">" +
      svg(ico.descarga) + "PDF</button>" +
      '<button class="btn btn--amber" id="ts-si">Guardar</button>', true);

    function pintarResultado(r) {
      $("#ts-nota").innerHTML = tsCabeceraHTML(r);
      $("#ts-informe").innerHTML = tsInformeHTML(r);
      $$("[data-auto]").forEach(function (el) {
        var e = r.estados[el.dataset.auto];
        el.className = "ts-auto" + (e ? " ts-auto--" + e : "");
        el.textContent = e ? (e === "ok" ? "Correcto" : "Defecto") + " · " + (r.detalles[el.dataset.auto] || "")
                           : "Escribe la medida";
      });
    }
    // La cuenta la hace el servidor. Si se marca deprisa, solo vale la última
    // respuesta: una que llegue tarde no puede pisar a la buena.
    var turno = 0, espera = null;
    function evaluar() {
      var mio = ++turno;
      api("/api/admin/tests-seguridad/evaluar", { metodo: "POST", datos: R })
        .then(function (r) { if (mio === turno && $("#ts-nota")) pintarResultado(r); })
        .catch(function () {});
    }
    function evaluarLuego() { clearTimeout(espera); espera = setTimeout(evaluar, 350); }

    if (t.resultado) pintarResultado(t.resultado); else evaluar();

    $("#ts-form").addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest(".ts-b") : null;
      if (!b) return;
      var p = b.dataset.p;
      // Pulsar otra vez el que está marcado lo desmarca.
      if (R.estados[p] === b.dataset.e) delete R.estados[p]; else R.estados[p] = b.dataset.e;
      $$('.ts-b[data-p="' + p + '"]').forEach(function (x) {
        x.classList.toggle("is-on", R.estados[p] === x.dataset.e);
      });
      evaluar();
    });
    $("#ts-form").addEventListener("input", function (ev) {
      var m = ev.target.dataset && ev.target.dataset.m;
      if (!m) return;
      var v = ev.target.value.trim();
      if (v) R.valores[m] = v; else delete R.valores[m];
      evaluarLuego();
    });

    // Al elegir el cliente se trae su nombre y su dirección.
    rellenarTitular(titularYDireccion);

    $("#ts-no").addEventListener("click", cerrarModal);
    if (id) $("#ts-pdf").addEventListener("click", function () {
      bajarPdf("/api/admin/tests-seguridad/" + id + "/pdf", (t.numero || "TS-" + id) + ".pdf");
    });

    $("#ts-si").addEventListener("click", function () {
      var datos = { respuestas: R };
      $$("#ts-form [data-k]").forEach(function (el) {
        var v = el.value.trim();
        datos[el.dataset.k] = el.dataset.num ? (v === "" ? null : Number(v)) : v;
      });
      var e = $("#ts-err");
      if (!datos.titular) {
        e.textContent = "Falta el titular.";
        e.hidden = false;
        $("#modal .modal__caja").scrollTop = 0;
        return;
      }
      if (t.usuario_id !== undefined) datos.usuario_id = t.usuario_id;
      var btn = $("#ts-si");
      btn.disabled = true;
      btn.textContent = "Guardando…";
      api("/api/admin/tests-seguridad" + (id ? "/" + id : ""), { metodo: id ? "PUT" : "POST", datos: datos })
        .then(function (r) {
          cerrarModal();
          avisar("Test " + (r.numero || "") + " guardado");
          ir("tests_seguridad");
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = "Guardar";
          e.textContent = err.message;
          e.hidden = false;
          $("#modal .modal__caja").scrollTop = 0;
        });
    });
  }).catch(error);
}

/* ── Agenda ───────────────────────────────────────────────────────────── */
// Estado de la vista. Se conserva al volver de guardar una cita, para no
// saltar al mes actual cada vez que se toca algo.
// sel: días marcados con Ctrl + clic (para el menú del botón derecho).
// festivos: { "AAAA-MM-DD": nombre } de lo que se está viendo.
var AG = { mes: null, vista: null, pro: "", citas: [], sel: [], festivos: {} };
var AG_DIAS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
var AG_MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
                "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function dos(n) { return (n < 10 ? "0" : "") + n; }
function isoDia(d) { return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate()); }
function horaDe(s) { return String(s || "").slice(11, 16); }
function diaLargo(iso) {
  var p = iso.split("-");
  return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("es-ES",
    { weekday: "long", day: "numeric", month: "long" });
}

function nuevaCita(dia) {
  abrirFormulario("agenda", null, {
    inicio: dia + "T09:00", fin: dia + "T10:00", tipo: "visita", estado: "pendiente",
    profesional_id: AG.pro ? Number(AG.pro) : (YO && YO.profesional_id) || null,
    profesionales: AG.pro ? [Number(AG.pro)] : (YO && YO.profesional_id) ? [YO.profesional_id] : []
  });
}

function abrirCita(id) {
  var c = AG.citas.filter(function (x) { return String(x.id) === String(id); })[0];
  if (c) abrirFormulario("agenda", c);
}

// Fechas "AAAA-MM-DDTHH:MM" en hora local. Se leen a mano y no con
// new Date(texto): así no hay dudas de si el navegador lo toma como UTC.
function leerLocal(s) {
  s = String(s || "");
  if (s.length < 16) return null;
  var f = s.slice(0, 10).split("-"), h = s.slice(11, 16).split(":");
  var d = new Date(+f[0], +f[1] - 1, +f[2], +h[0], +h[1]);
  return isNaN(d.getTime()) ? null : d;
}
function escribirLocal(d) { return isoDia(d) + "T" + dos(d.getHours()) + ":" + dos(d.getMinutes()); }
function fechaHora(s) {
  var d = leerLocal(s);
  return d ? d.getDate() + " " + AG_MESES[d.getMonth()].slice(0, 3) + " " + horaDe(s) : "";
}

/* Días que ocupa una cita, del de inicio al de fin. Una que acaba justo a
   las 00:00 no ocupa el día siguiente. */
function diasDeCita(c) {
  var ini = leerLocal(c.inicio), fin = leerLocal(c.fin_efectivo) || ini;
  var ultimo = new Date(fin.getTime());
  if (fin > ini && fin.getHours() === 0 && fin.getMinutes() === 0) ultimo.setDate(ultimo.getDate() - 1);
  var dias = [], d = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate());
  var tope = new Date(ultimo.getFullYear(), ultimo.getMonth(), ultimo.getDate());
  while (d <= tope) { dias.push(isoDia(d)); d.setDate(d.getDate() + 1); }
  return dias;
}

var CLASE_TIPO = { "visita": "visita", "presupuesto": "presupuesto", "obra": "obra",
                   "revisión": "revision", "otro": "otro" };
function claseTipo(t) { return "tipo-" + (CLASE_TIPO[t] || "otro"); }
function nombreTipo(t) { t = String(t || "otro"); return t.charAt(0).toUpperCase() + t.slice(1); }

function textoCita(c, varios) {
  var rango = varios ? fechaHora(c.inicio) + " → " + fechaHora(c.fin_efectivo)
                     : horaDe(c.inicio) + "–" + horaDe(c.fin_efectivo);
  return nombreTipo(c.tipo) + ": " + c.titulo + " · " + rango +
    (c.cliente ? " · " + c.cliente : "") + (c.profesional ? " (" + c.profesional + ")" : "") +
    (c.estado_clave !== "pendiente" ? " · " + c.estado : "") +
    (c.estado_clave === "cancelada" && c.cancelada_por ? " (la cancela el " + c.cancelada_por + ")" : "") +
    (c.motivo_cancelacion ? ": " + c.motivo_cancelacion : "") +
    (c.avisos ? " · Aviso " + textoAvisos(c.avisos) : "") +
    (c.solapa ? ". ¡Un profesional de esta cita tiene otra a la vez!" : "");
}
function clasesCita(c) {
  return claseTipo(c.tipo) + " ag-est--" + esc(c.estado_clave || "otro") + (c.solapa ? " ag-cita--solapa" : "");
}
function etiquetaCita(c) {
  return (c.estado_clave === "hecha" ? "✓ " : "") + "<b>" + esc(horaDe(c.inicio)) + "</b> " + esc(c.titulo);
}

/* Lo que dura una cita (pedido el 2026-12-28): en el mes, el alto de cada una
   es su duración, para ver de un vistazo cuál ocupa más. Una jornada entera
   (AG_JORNADA horas) llena el cuadrado del día; lo que pase de ahí, también. */
var AG_JORNADA = 8;
function horasCita(c) {
  var ini = leerLocal(c.inicio), fin = leerLocal(c.fin_efectivo) || ini;
  return Math.max(0, (fin - ini) / 3600000);
}
function horasEnCelda(c) { return Math.min(AG_JORNADA, horasCita(c)); }
function duraCita(c) {
  var dias = diasDeCita(c).length;
  return dias > 1 ? dias + " días" : duracion(horasCita(c) * 3600).replace(" h 00 min", " h");
}
function contenidoCita(c) {
  return '<span class="ag-tit">' + etiquetaCita(c) + '</span><small class="ag-dura">' + esc(duraCita(c)) + "</small>";
}

/* Cita de un solo día: una ficha dentro de la celda, tan alta como dura. */
function chipCita(c) {
  var n = horasEnCelda(c);
  return '<button type="button" class="ag-cita ' + clasesCita(c) + (n >= 3 ? " ag-cita--alta" : "") +
    '" style="--h:' + Math.round(n * 100) / 100 + '" data-cita="' + c.id +
    '" title="' + esc(textoCita(c, false)) + '">' + contenidoCita(c) + "</button>";
}

/* El mes se pinta por semanas. Las citas de varios días NO van dentro de las
   celdas: son una barra por semana, pintada encima de la fila y con fondo
   opaco, así que se ve como una línea seguida sin que la corten los bordes de
   los días. Cada barra ocupa un carril (una jornada de alto, porque llena sus
   días) y las celdas dejan ese hueco arriba para que las fichas de un solo día
   queden debajo. */
function pintarMes(desde, hasta, primero, citas) {
  var hoy = isoDia(new Date());
  var barras = [], porDia = {};
  citas.forEach(function (c) {
    var dias = diasDeCita(c);
    if (dias.length > 1) barras.push({ c: c, dias: dias });
    else (porDia[dias[0]] = porDia[dias[0]] || []).push(c);
  });
  var h = "", tope = AG_JORNADA;   // horas que apila la semana más cargada
  var cab = '<div class="ag-cab">' +
    AG_DIAS.map(function (d) { return "<div>" + d + "</div>"; }).join("") + '</div><div class="ag-dias">';
  var d = new Date(desde);
  while (d <= hasta) {
    var semana = [];
    for (var i = 0; i < 7; i++) { semana.push(isoDia(d)); d.setDate(d.getDate() + 1); }

    // Trozo de cada cita de varios días que cae en esta semana
    var trozos = [];
    barras.forEach(function (b) {
      var cols = [];
      semana.forEach(function (k, col) { if (b.dias.indexOf(k) >= 0) cols.push(col); });
      if (!cols.length) return;
      var a = cols[0], z = cols[cols.length - 1];
      var empieza = b.dias[0] === semana[a];
      trozos.push({
        c: b.c, a: a, z: z, empieza: empieza,
        acaba: b.dias[b.dias.length - 1] === semana[z]
      });
    });
    // Carriles: cada barra en la primera altura libre; antes las que empiezan
    // antes y, a igualdad, las más largas.
    trozos.sort(function (x, y) { return x.a - y.a || (y.z - y.a) - (x.z - x.a) || x.c.id - y.c.id; });
    var carriles = [];
    trozos.forEach(function (s) {
      var n = 0;
      while (carriles[n] !== undefined && carriles[n] >= s.a) n++;
      carriles[n] = s.z;
      s.carril = n;
    });

    tope = Math.max(tope, carriles.length * AG_JORNADA + Math.max.apply(null, semana.map(function (k) {
      return (porDia[k] || []).reduce(function (a, c) { return a + horasEnCelda(c); }, 0);
    })));

    h += '<div class="ag-semana" style="--carriles:' + carriles.length + '">';
    semana.forEach(function (k) {
      var dd = leerLocal(k + "T00:00");
      var fichas = (porDia[k] || []).sort(function (x, y) {
        return x.inicio < y.inicio ? -1 : x.inicio > y.inicio ? 1 : x.id - y.id;
      });
      var fest = AG.festivos.hasOwnProperty(k);
      h += '<div class="ag-dia' + (dd.getMonth() !== primero.getMonth() ? " ag-dia--fuera" : "") +
        (k === hoy ? " ag-dia--hoy" : "") + (fest ? " ag-dia--festivo" : "") +
        (AG.sel.indexOf(k) >= 0 ? " is-sel" : "") + '" data-dia="' + k + '">' +
        (fest ? '<span class="ag-festivo">' + esc(AG.festivos[k] || "Festivo") + "</span>" : "") +
        '<span class="ag-num">' + dd.getDate() + "</span>" + fichas.map(chipCita).join("") + "</div>";
    });
    trozos.forEach(function (s) {
      h += '<button type="button" class="ag-barra-cita ' + clasesCita(s.c) +
        (s.empieza ? "" : " ag-barra-cita--viene") + (s.acaba ? "" : " ag-barra-cita--sigue") +
        '" style="--col:' + s.a + ";--span:" + (s.z - s.a + 1) + ";--carril:" + s.carril +
        ";--mi:" + (s.empieza ? "3px" : "0px") + ";--md:" + (s.acaba ? "3px" : "0px") + '"' +
        ' data-cita="' + s.c.id + '" title="' + esc(textoCita(s.c, true)) + '">' +
        // En las semanas en que sigue, solo el nombre: el bloque es grande y
        // vacío no se sabría de qué es.
        (s.empieza ? contenidoCita(s.c) : '<span class="ag-tit">' + esc(s.c.titulo) + "</span>") + "</button>";
    });
    h += "</div>";
  }
  // La escala es la misma en todo el mes, para poder comparar. Si alguna semana
  // va muy cargada, la hora encoge para que el mes no se haga eterno.
  var hora = Math.max(9, Math.min(18, Math.floor(300 / tope)));
  return '<div class="ag-mesgrid" style="--hora-mes:' + hora + 'px">' + cab + h + "</div></div>";
}

function leyendaTipos() {
  return '<div class="ag-leyenda">' + TIPOS_CITA.map(function (t) {
    return '<span class="' + claseTipo(t) + '">' + esc(nombreTipo(t)) + "</span>";
  }).join("") + "</div>";
}

function pintarLista(primero, citas) {
  var mes = isoDia(primero).slice(0, 7), inicioMes = isoDia(primero);
  // Entra toda cita que ocupe algún día del mes; la que empezó el mes
  // anterior se agrupa en el día 1.
  var clave = function (c) { var k = c.inicio.slice(0, 10); return k < inicioMes ? inicioMes : k; };
  var delMes = citas.filter(function (c) {
    return diasDeCita(c).some(function (k) { return k.slice(0, 7) === mes; });
  }).sort(function (a, b) {
    var ka = clave(a), kb = clave(b);
    if (ka !== kb) return ka < kb ? -1 : 1;
    return a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : a.id - b.id;
  });
  if (!delMes.length) {
    return '<div class="tabla-caja"><div class="vacia">No hay citas este mes. ' +
      "Pulsa «Nueva cita» para crear la primera.</div></div>";
  }
  var h = '<div class="ag-lista">', dia = "";
  delMes.forEach(function (c) {
    var k = clave(c);
    if (k !== dia) {
      if (dia) h += "</div>";
      dia = k;
      h += '<div class="ag-grupo"><h3>' + esc(diaLargo(k)) + "</h3>";
    }
    var varios = diasDeCita(c).length > 1;
    var horas = varios ? fechaHora(c.inicio) + " → " + fechaHora(c.fin_efectivo)
                       : horaDe(c.inicio) + "–" + horaDe(c.fin_efectivo);
    var detalle = c.estado_clave === "cancelada"
      ? "Cancelada" + (c.cancelada_por ? " por el " + c.cancelada_por : "") +
        (c.motivo_cancelacion ? ": " + c.motivo_cancelacion : "")
      : [nombreTipo(c.tipo), c.cliente, c.profesional, c.direccion_efectiva].filter(Boolean).join(" · ");
    var clase = c.estado_clave === "hecha" ? " tag--verde" : c.estado_clave === "cancelada" ? " tag--rojo"
              : c.estado_clave === "pendiente" ? " tag--amber" : "";
    h += '<button type="button" class="ag-item ' + claseTipo(c.tipo) + ' ag-item--' + esc(c.estado_clave || "otro") +
      '" data-cita="' + c.id + '">' +
      '<span class="ag-hora' + (varios ? " ag-hora--varios" : "") + '">' + esc(horas) +
      "<small>" + esc(duraCita(c)) + "</small></span>" +
      '<span class="ag-txt"><b>' + esc(c.titulo) + "</b>" +
      (detalle ? "<small>" + esc(detalle) + "</small>" : "") +
      (c.solapa ? '<small class="ag-solapa">' + ((c.profesionales || []).length > 1
        ? "Uno de estos profesionales tiene otra cita a la vez" : "Este profesional tiene otra cita a la vez") +
        "</small>" : "") +
      "</span>" + '<span class="tag' + clase + '">' + esc(c.estado) + "</span></button>";
  });
  return h + "</div></div>";
}

/* ── Selección de días y festivos ── */
// La celda del día bajo el puntero. Las barras de citas de varios días van
// por encima de las celdas y no dentro, así que se busca por la posición.
function celdaBajo(e) {
  var c = e.target.closest && e.target.closest("[data-dia]");
  if (c) return c;
  return document.elementsFromPoint(e.clientX, e.clientY).filter(function (x) {
    return x.matches && x.matches("[data-dia]");
  })[0] || null;
}
function alternarDiaAgenda(celda) {
  var k = celda.dataset.dia, i = AG.sel.indexOf(k);
  if (i >= 0) AG.sel.splice(i, 1); else AG.sel.push(k);
  celda.classList.toggle("is-sel", i < 0);
}
function soltarSeleccionAgenda() {
  AG.sel = [];
  $$(".ag-dia.is-sel").forEach(function (c) { c.classList.remove("is-sel"); });
}
function cerrarMenuAgenda() {
  var m = $("#ag-menu");
  if (m) m.remove();
  document.removeEventListener("mousedown", fueraMenuAgenda, true);
  document.removeEventListener("keydown", teclaMenuAgenda, true);
  window.removeEventListener("blur", cerrarMenuAgenda);
  window.removeEventListener("scroll", cerrarMenuAgenda, true);
}
function fueraMenuAgenda(e) { if (!e.target.closest("#ag-menu")) cerrarMenuAgenda(); }
function teclaMenuAgenda(e) { if (e.key === "Escape") { cerrarMenuAgenda(); soltarSeleccionAgenda(); } }

/* Menú del botón derecho sobre los días seleccionados. */
function menuDiasAgenda(x, y) {
  cerrarMenuAgenda();
  var dias = AG.sel.slice().sort();
  if (!dias.length) return;
  var con = dias.filter(function (k) { return AG.festivos.hasOwnProperty(k); }).length;
  var h = '<div class="ag-menu" id="ag-menu" role="menu"><div class="ag-menu__cab">' +
    esc(dias.length === 1 ? diaLargo(dias[0]) : dias.length + " días seleccionados") + "</div>";
  if (con < dias.length) h += '<button type="button" role="menuitem" data-agm="marcar">' +
    (dias.length === 1 ? "Marcar como festivo" : "Marcar los " + dias.length + " como festivos") + "</button>";
  if (con) h += '<button type="button" role="menuitem" data-agm="quitar">Quitar festivo' +
    (dias.length > 1 ? " (" + con + ")" : "") + "</button>";
  if (dias.length === 1) h += '<button type="button" role="menuitem" data-agm="cita">Nueva cita este día</button>';
  else h += '<button type="button" role="menuitem" data-agm="soltar">Quitar la selección</button>';
  document.body.insertAdjacentHTML("beforeend", h + "</div>");
  var m = $("#ag-menu");
  // Que no se salga de la pantalla.
  m.style.left = Math.max(8, Math.min(x, window.innerWidth - m.offsetWidth - 8)) + "px";
  m.style.top = Math.max(8, Math.min(y, window.innerHeight - m.offsetHeight - 8)) + "px";
  $$("[data-agm]", m).forEach(function (b) {
    b.addEventListener("click", function () {
      var que = b.dataset.agm;
      cerrarMenuAgenda();
      if (que === "soltar") soltarSeleccionAgenda();
      else if (que === "cita") { soltarSeleccionAgenda(); nuevaCita(dias[0]); }
      else guardarFestivos(dias, que === "marcar");
    });
  });
  document.addEventListener("mousedown", fueraMenuAgenda, true);
  document.addEventListener("keydown", teclaMenuAgenda, true);
  window.addEventListener("blur", cerrarMenuAgenda);
  window.addEventListener("scroll", cerrarMenuAgenda, true);
}

function guardarFestivos(dias, festivo) {
  api("/api/admin/agenda/festivos", { metodo: "POST", datos: { fechas: dias, festivo: festivo } })
    .then(function () {
      AG.sel = [];
      avisar(!festivo ? "Festivo quitado." : dias.length === 1 ? "Día marcado como festivo."
                      : dias.length + " días marcados como festivos.");
      verAgenda();
    })
    .catch(function (e) { avisar(e.message, "err"); });
}

function verAgenda() {
  cerrarMenuAgenda();
  var hoy = new Date();
  if (!AG.mes) AG.mes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  if (!AG.vista) AG.vista = window.innerWidth < 760 ? "lista" : "mes";

  $("#vista-acciones").innerHTML =
    '<button class="btn btn--fant" id="ag-avisos">' + svg(ico.campana) + "Avisos en el móvil</button>" +
    '<button class="btn btn--fant" id="ag-sync">' + svg(ico.sincro) + "Google Calendar</button>" +
    '<button class="btn btn--amber" id="ag-nueva">' + svg(ico.mas) + "Nueva cita</button>";
  $("#ag-nueva").addEventListener("click", function () { nuevaCita(isoDia(new Date())); });
  $("#ag-sync").addEventListener("click", verSuscripcion);
  $("#ag-avisos").addEventListener("click", verAvisosMovil);

  // La rejilla va de lunes a domingo: empieza el lunes de la semana del día 1
  // y acaba el domingo de la semana del último día del mes.
  var primero = AG.mes;
  var desde = new Date(primero);
  desde.setDate(1 - ((primero.getDay() + 6) % 7));
  var ultimo = new Date(primero.getFullYear(), primero.getMonth() + 1, 0);
  var hasta = new Date(ultimo);
  hasta.setDate(ultimo.getDate() + (6 - ((ultimo.getDay() + 6) % 7)));

  // El estado puede venir en la URL (el enlace de Agenda > Estados).
  var hv = vistaDeHash();
  if (hv.k === "agenda") AG.estado = hv.p.estado || "";
  var rango = "desde=" + isoDia(desde) + "&hasta=" + isoDia(hasta);
  Promise.all([api("/api/admin/agenda?" + rango),
               cargarRef("profesionales"), cargarRef("listas/cita-estados"),
               api("/api/admin/agenda/festivos?" + rango).catch(function () { return []; })])
    .then(function (res) {
      AG.citas = res[0];
      AG.festivos = {};
      res[3].forEach(function (f) { AG.festivos[f.fecha] = f.nombre || ""; });
      // La selección es de lo que se ve: al cambiar de mes se suelta.
      AG.sel = AG.sel.filter(function (k) { return k >= isoDia(desde) && k <= isoDia(hasta); });
      var citas = AG.citas.filter(function (c) {
        return (!AG.pro || (c.profesionales || [c.profesional_id]).map(String).indexOf(AG.pro) >= 0) &&
               (!AG.estado || String(c.estado).toLowerCase() === AG.estado.toLowerCase());
      });
      var h = '<div class="ag-barra"><div class="ag-nav">' +
        '<button class="btn btn--fant btn--sm" id="ag-prev" aria-label="Mes anterior">‹</button>' +
        '<button class="btn btn--fant btn--sm" id="ag-hoy">Hoy</button>' +
        '<button class="btn btn--fant btn--sm" id="ag-sig" aria-label="Mes siguiente">›</button>' +
        '<h2 class="ag-mes">' + AG_MESES[primero.getMonth()] + " " + primero.getFullYear() + "</h2></div>" +
        '<div class="ag-filtros"><select id="ag-pro" aria-label="Profesional">' +
        '<option value="">Todos los profesionales</option>' +
        (cache.profesionales || []).map(function (p) {
          return '<option value="' + p.id + '"' + (String(p.id) === AG.pro ? " selected" : "") + ">" +
                 esc(p.nombre) + "</option>";
        }).join("") + "</select>" +
        '<select id="ag-est" aria-label="Estado"><option value="">Todos los estados</option>' +
        (cache["listas/cita-estados"] || []).map(function (e) {
          return '<option value="' + esc(e.nombre) + '"' +
                 (AG.estado && e.nombre.toLowerCase() === AG.estado.toLowerCase() ? " selected" : "") + ">" +
                 esc(e.nombre) + "</option>";
        }).join("") + "</select>" +
        '<div class="ag-vistas">' +
        '<button type="button" data-agvista="mes"' + (AG.vista === "mes" ? ' class="is-on"' : "") + ">Mes</button>" +
        '<button type="button" data-agvista="lista"' + (AG.vista === "lista" ? ' class="is-on"' : "") + ">Lista</button>" +
        "</div></div></div>";
      h += AG.vista === "mes" ? pintarMes(desde, hasta, primero, citas) : pintarLista(primero, citas);
      h += leyendaTipos();
      $("#vista").innerHTML = h;

      var v = $("#vista");
      $("#ag-prev").addEventListener("click", function () {
        AG.mes = new Date(primero.getFullYear(), primero.getMonth() - 1, 1); verAgenda();
      });
      $("#ag-sig").addEventListener("click", function () {
        AG.mes = new Date(primero.getFullYear(), primero.getMonth() + 1, 1); verAgenda();
      });
      $("#ag-hoy").addEventListener("click", function () { AG.mes = null; verAgenda(); });
      $("#ag-pro").addEventListener("change", function () { AG.pro = this.value; verAgenda(); });
      $("#ag-est").addEventListener("change", function () {
        AG.estado = this.value;
        history.replaceState(null, "", "#agenda" + (AG.estado ? "?estado=" + encodeURIComponent(AG.estado) : ""));
        verAgenda();
      });
      $$("[data-agvista]", v).forEach(function (b) {
        b.addEventListener("click", function () { AG.vista = b.dataset.agvista; verAgenda(); });
      });
      $$("[data-cita]", v).forEach(function (b) {
        b.addEventListener("click", function (e) {
          e.stopPropagation();
          // Con Ctrl, el clic marca el día que hay debajo, también sobre una
          // barra de varios días, que no está dentro de ninguna celda.
          if (e.ctrlKey || e.metaKey) { var c = celdaBajo(e); if (c) alternarDiaAgenda(c); return; }
          abrirCita(b.dataset.cita);
        });
      });
      // Al pasar por encima de una cita de varios días se iluminan todos sus
      // trozos, también los de las otras semanas.
      $$("[data-cita]", v).forEach(function (b) {
        var todos = function () { return $$('[data-cita="' + b.dataset.cita + '"]', v); };
        b.addEventListener("mouseenter", function () { todos().forEach(function (x) { x.classList.add("is-hover"); }); });
        b.addEventListener("mouseleave", function () { todos().forEach(function (x) { x.classList.remove("is-hover"); }); });
      });
      // Pinchar en un hueco del día abre una cita nueva ese día. Con Ctrl (o
      // Cmd en Mac) el día se marca o se desmarca, para luego hacer algo con
      // todos a la vez desde el botón derecho.
      $$("[data-dia]", v).forEach(function (celda) {
        celda.addEventListener("click", function (e) {
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); alternarDiaAgenda(celda); return; }
          if (AG.sel.length) { soltarSeleccionAgenda(); return; }
          nuevaCita(celda.dataset.dia);
        });
      });
      // Botón derecho en cualquier punto del mes (celda, ficha o barra): el
      // día que hay debajo. En el Mac, Ctrl + clic llega como botón derecho
      // con el botón principal: ahí marca el día, como en Windows.
      var rejilla = $(".ag-mesgrid", v);
      if (rejilla) rejilla.addEventListener("contextmenu", function (e) {
        var celda = celdaBajo(e);
        if (!celda) return;
        if (e.ctrlKey && e.button === 0) { e.preventDefault(); alternarDiaAgenda(celda); return; }
        if (!esAdmin()) return;   // solo él cambia los festivos: al resto, el menú normal
        e.preventDefault();
        // Botón derecho fuera de la selección: se trabaja solo con ese día.
        if (AG.sel.indexOf(celda.dataset.dia) < 0) { soltarSeleccionAgenda(); alternarDiaAgenda(celda); }
        menuDiasAgenda(e.clientX, e.clientY);
      });
    })
    .catch(error);
}

function verSuscripcion() {
  api("/api/admin/agenda/suscripcion").then(function (r) {
    modal("Ver la agenda en Google Calendar",
      '<p style="color:var(--muted);line-height:1.55">Añade este enlace <b>una sola vez</b> en ' +
      "Google Calendar y " + (r.completa ? "las citas del panel" : "<b>tus citas</b>") +
      " aparecerán solas, también en el móvil.</p>" +
      '<div class="ag-url"><input id="ag-url" readonly value="' + esc(r.url) + '">' +
      '<button class="btn btn--fant btn--sm" id="ag-copiar">Copiar</button></div>' +
      '<ol class="ag-pasos">' +
        "<li>Abre <b>Google Calendar en el ordenador</b> (calendar.google.com). Desde la app del móvil no se puede añadir por enlace.</li>" +
        "<li>En la columna de la izquierda, junto a <b>Otros calendarios</b>, pulsa <b>+</b> y elige <b>Desde URL</b>.</li>" +
        "<li>Pega el enlace y pulsa <b>Añadir calendario</b>. En poco rato lo verás también en el móvil.</li>" +
      "</ol>" +
      '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55">Va solo del panel a Google: las citas ' +
      "se crean y se cambian aquí. Google vuelve a leer el enlace cada varias horas, así que un cambio " +
      "puede tardar en verse allí. <b>El enlace da acceso a tu agenda</b>: no lo compartas. Si se filtra, " +
      "pulsa «Cambiar enlace» y el anterior deja de funcionar.</p>",
      '<button class="btn btn--fant" id="ag-renovar">Cambiar enlace</button>' +
      '<button class="btn btn--amber" id="ag-cerrar">Hecho</button>');
    $("#ag-cerrar").addEventListener("click", cerrarModal);
    $("#ag-copiar").addEventListener("click", function () {
      var inp = $("#ag-url");
      inp.select();
      var hecho = function () { avisar("Enlace copiado"); };
      if (navigator.clipboard) {
        navigator.clipboard.writeText(inp.value).then(hecho, function () { document.execCommand("copy"); hecho(); });
      } else { document.execCommand("copy"); hecho(); }
    });
    $("#ag-renovar").addEventListener("click", function () {
      // Primer clic avisa, el segundo cambia: cambiarlo rompe la suscripción
      // que ya esté puesta en Google.
      var b = this;
      if (!b.dataset.seguro) {
        b.dataset.seguro = "1";
        b.textContent = "¿Seguro? El enlace actual dejará de funcionar";
        b.className = "btn btn--peligro";
        return;
      }
      api("/api/admin/agenda/suscripcion/renovar", { metodo: "POST" }).then(function (n) {
        $("#ag-url").value = n.url;
        b.dataset.seguro = "";
        b.textContent = "Cambiar enlace";
        b.className = "btn btn--fant";
        avisar("Enlace nuevo creado. Tendrás que añadirlo otra vez en Google Calendar.");
      }).catch(function (e) { avisar(e.message, "err"); });
    });
  }).catch(function (e) { avisar(e.message, "err"); });
}

/* ── Avisos en el móvil (Web Push) ───────────────────────────────────── */
/* Cada dispositivo se activa una vez: pide permiso, se suscribe con la clave
   pública del servidor y deja la suscripción a nombre de quien ha entrado.
   En iPhone solo funciona con el panel añadido a la pantalla de inicio. */
function pushDisponible() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
function esIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
         (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function esApp() {
  return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
         navigator.standalone === true;
}
function claveBytes(b64) {
  var s = (b64 + "===".slice((b64.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  var bin = atob(s), out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function registroSW() {
  // updateViaCache "none": nginx sirve los .js con caché de 30 días, y el
  // service worker tiene que poder actualizarse sin esperar a que caduque.
  return navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/", updateViaCache: "none" })
    .then(function () { return navigator.serviceWorker.ready; });
}
function guardarSuscripcion(sub) {
  var j = sub.toJSON();
  return api("/api/admin/push/suscripcion", { metodo: "POST",
    datos: { endpoint: j.endpoint, keys: j.keys, agente: navigator.userAgent.slice(0, 300) } });
}
// Al entrar: si este dispositivo ya tenía los avisos, se vuelve a dejar la
// suscripción a nombre de quien ha entrado (pudo ser otro en este móvil).
function resincronizarPush() {
  // Viendo el panel como otra persona no: el móvil es del administrador.
  if (!pushDisponible() || !puedeVer("agenda") || (YO && YO.suplantado_por) ||
      Notification.permission !== "granted") return;
  registroSW().then(function (reg) { return reg.pushManager.getSubscription(); })
    .then(function (sub) { if (sub) return guardarSuscripcion(sub); })
    .catch(function () {});
}

var avisosOfrecidos = false;
function ofrecerAvisosMovil() {
  if (avisosOfrecidos || (YO && YO.suplantado_por)) return;
  // En un iPhone fuera de la pantalla de inicio también: la ventana explica cómo.
  if (!pushDisponible()) { if (esIOS() && !esApp()) { avisosOfrecidos = true; verAvisosMovil(); } return; }
  if (Notification.permission === "denied") return;
  registroSW().then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
    if (sub && Notification.permission === "granted") return;
    avisosOfrecidos = true;
    verAvisosMovil();
  }).catch(function () {});
}

function verAvisosMovil() {
  var cerrar = '<button class="btn btn--amber" id="pu-cerrar">Hecho</button>';
  function pintar(cuerpo, botones) {
    modal("Avisos en el móvil", cuerpo, botones || cerrar);
    var b = $("#pu-cerrar");
    if (b) b.addEventListener("click", cerrarModal);
  }
  var intro = '<p style="color:var(--muted);line-height:1.55">Con los avisos activados, este dispositivo ' +
    "muestra una notificación cuando llega la hora de un aviso de una cita (el campo <b>Avisar antes</b>). " +
    "Los avisos ya no llegan por correo: sin esto activado, no te enterarás.</p>";

  if (YO && YO.suplantado_por) {
    pintar(intro + '<div class="aviso aviso--aviso">Estás viendo el panel como otra persona. ' +
      "Los avisos se activan desde su propio móvil, con su usuario.</div>");
    return;
  }
  if (!pushDisponible()) {
    if (esIOS() && !esApp()) {
      pintar(intro + '<ol class="ag-pasos">' +
        "<li>Abre el panel en <b>Safari</b>.</li>" +
        "<li>Pulsa el botón <b>Compartir</b> (el cuadrado con la flecha) y elige <b>Añadir a pantalla de inicio</b>.</li>" +
        "<li>Abre el panel desde ese icono nuevo, entra con tu usuario y vuelve aquí, a <b>Agenda › Avisos en el móvil</b>.</li>" +
        "</ol>" +
        '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55">En iPhone, Apple solo deja ' +
        "mandar notificaciones a las webs añadidas a la pantalla de inicio (iOS 16.4 o posterior).</p>");
    } else {
      pintar(intro + '<div class="aviso aviso--aviso">Este navegador no admite notificaciones. ' +
        "Prueba con Chrome en Android o, en iPhone, con el panel añadido a la pantalla de inicio.</div>");
    }
    return;
  }

  Promise.all([api("/api/admin/push/clave"),
               registroSW().then(function (reg) { return reg.pushManager.getSubscription(); })])
    .then(function (res) {
      var clave = res[0].clave, sub = res[1];
      var bloqueado = Notification.permission === "denied";
      var activo = !!sub && Notification.permission === "granted";
      var estado = activo
        ? '<div class="aviso aviso--ok">Los avisos están <b>activados en este dispositivo</b>.</div>'
        : bloqueado
          ? '<div class="aviso aviso--err">Las notificaciones están <b>bloqueadas</b> para el panel en este ' +
            "dispositivo. Actívalas en los ajustes del navegador (o del iPhone: Ajustes › Notificaciones › Loureiro) " +
            "y vuelve a abrir esta ventana.</div>"
          : '<div class="aviso aviso--aviso">Los avisos <b>no están activados</b> en este dispositivo.</div>';
      var otros = res[0].dispositivos - (activo ? 1 : 0);
      pintar(intro + estado +
        (otros > 0 ? '<p style="color:var(--muted-2);font-size:.84rem">Tienes los avisos activados en ' +
          otros + " dispositivo" + (otros === 1 ? "" : "s") + " más.</p>" : ""),
        (activo
          ? '<button class="btn btn--fant" id="pu-quitar" style="margin-right:auto">Desactivar</button>' +
            '<button class="btn btn--fant" id="pu-prueba">Enviar una prueba</button>'
          : bloqueado ? "" : '<button class="btn btn--fant" id="pu-activar">' + svg(ico.campana) + "Activar avisos</button>") +
        cerrar);

      var bAct = $("#pu-activar"), bPrueba = $("#pu-prueba"), bQuitar = $("#pu-quitar");
      function prueba() {
        return api("/api/admin/push/prueba", { metodo: "POST" })
          .then(function () { avisar("Notificación de prueba enviada"); });
      }
      if (bAct) bAct.addEventListener("click", function () {
        bAct.disabled = true;
        Notification.requestPermission().then(function (permiso) {
          if (permiso !== "granted") throw new Error("No has dado permiso para las notificaciones");
          return navigator.serviceWorker.ready;
        }).then(function (reg) {
          var opciones = { userVisibleOnly: true, applicationServerKey: claveBytes(clave) };
          return reg.pushManager.subscribe(opciones).catch(function () {
            // Una suscripción vieja con otra clave: se quita y se hace de nuevo.
            return reg.pushManager.getSubscription().then(function (vieja) {
              return (vieja ? vieja.unsubscribe() : Promise.resolve()).then(function () {
                return reg.pushManager.subscribe(opciones);
              });
            });
          });
        }).then(guardarSuscripcion).then(prueba).then(verAvisosMovil)
          .catch(function (e) { bAct.disabled = false; avisar(e.message || "No se pudieron activar", "err"); });
      });
      if (bPrueba) bPrueba.addEventListener("click", function () {
        prueba().catch(function (e) { avisar(e.message, "err"); });
      });
      if (bQuitar) bQuitar.addEventListener("click", function () {
        var endpoint = sub.endpoint;
        sub.unsubscribe().then(function () {
          return api("/api/admin/push/baja", { metodo: "POST", datos: { endpoint: endpoint } });
        }).then(function () { avisar("Avisos desactivados en este dispositivo"); verAvisosMovil(); })
          .catch(function (e) { avisar(e.message, "err"); });
      });
    })
    .catch(function (e) { avisar(e.message, "err"); });
}

/* ── Estatutos: cómo funciona la empresa ──────────────────────────────── */
/* El texto se guarda en crudo y se pinta aquí. Se escapa SIEMPRE antes de
   reconocer el formato, así que lo que escriba el administrador no puede
   colar etiquetas en una página que lee todo el equipo. */
function negrita(t) {
  return esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
}

function textoRico(txt) {
  var h = "", lista = false;
  String(txt || "").split(/\r?\n/).forEach(function (linea) {
    var t = linea.trim();
    var cerrar = function () { if (lista) { h += "</ul>"; lista = false; } };
    if (!t) { cerrar(); return; }
    if (t.indexOf("## ") === 0) { cerrar(); h += "<h4>" + negrita(t.slice(3)) + "</h4>"; return; }
    if (t.indexOf("- ") === 0) {
      if (!lista) { h += "<ul>"; lista = true; }
      h += "<li>" + negrita(t.slice(2)) + "</li>";
      return;
    }
    cerrar();
    h += "<p>" + negrita(t) + "</p>";
  });
  if (lista) h += "</ul>";
  return h;
}

/* ── Documentación ────────────────────────────────────────────────────────
   Informes que vienen con la aplicación (no se escriben desde el panel: son
   documentos con citas del reglamento). El contenido llega del servidor como
   bloques y aquí se pinta cada tipo; el PDF se hace allí con los mismos
   bloques, así que lo que se lee en pantalla y lo que se descarga es lo
   mismo.                                                                 */
var GUIA_SLUG = "";

function verDocumentacion() {
  api("/api/admin/documentacion").then(function (docs) {
    if (!docs.length) {
      $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">' +
        "Todavía no hay documentos.</div></div>";
      return;
    }
    $("#vista").innerHTML = '<div class="docs">' + docs.map(function (d) {
      return '<article class="tarjeta doc-tarj"><h3>' + esc(d.titulo) + "</h3>" +
        (d.subtitulo ? '<p class="doc-tarj__sub">' + esc(d.subtitulo) + "</p>" : "") +
        (d.resumen ? '<p class="doc-tarj__txt">' + esc(d.resumen) + "</p>" : "") +
        '<div class="doc-tarj__pie">' +
          '<span>Actualizado ' + esc(fecha(d.actualizado)) + "</span>" +
          '<div class="doc-tarj__btns">' +
            '<button class="btn btn--fant" data-pdf="' + esc(d.slug) + '">' +
              svg(ico.descarga) + "PDF</button>" +
            '<button class="btn btn--amber" data-abrir="' + esc(d.slug) + '">' +
              svg(ico.ojo) + "Leer</button>" +
          "</div></div></article>";
    }).join("") + "</div>";

    $$("[data-abrir]").forEach(function (b) {
      b.addEventListener("click", function () {
        GUIA_SLUG = b.dataset.abrir;
        ir("guia");
      });
    });
    $$("[data-pdf]").forEach(function (b) {
      b.addEventListener("click", function () {
        bajarPdf("/api/admin/documentacion/" + b.dataset.pdf + "/pdf", b.dataset.pdf + ".pdf");
      });
    });
  }).catch(error);
}

// Un bloque del documento. Son los mismos tipos que imprime el PDF.
function bloqueHTML(b) {
  if (b.tipo === "p") return "<p>" + negrita(b.texto) + "</p>";
  if (b.tipo === "lista") {
    return "<ul>" + b.puntos.map(function (p) { return "<li>" + negrita(p) + "</li>"; }).join("") + "</ul>";
  }
  if (b.tipo === "pasos") {
    return "<ol>" + b.puntos.map(function (p) { return "<li>" + negrita(p) + "</li>"; }).join("") + "</ol>";
  }
  if (b.tipo === "cita") {
    return '<blockquote class="doc-cita">«' + negrita(b.texto) + "»" +
           '<cite>' + esc(b.fuente) + "</cite></blockquote>";
  }
  if (b.tipo === "aviso") return '<div class="doc-aviso">' + negrita(b.texto) + "</div>";
  if (b.tipo === "fuente") return '<p class="doc-fuente">Fuente: ' + negrita(b.texto) + "</p>";
  if (b.tipo === "tabla") return tablaDocHTML(b);
  if (b.tipo === "prueba") return pruebaHTML(b);
  if (b.tipo === "video") return videoHTML(b);
  return "";
}

// Un vídeo de YouTube, que se ve aquí mismo (sin cookies de seguimiento) y
// con el enlace por si se quiere abrir en la aplicación.
function videoHTML(b) {
  var m = /(?:v=|youtu\.be\/|embed\/)([\w-]{11})/.exec(b.url || "");
  return (b.texto ? "<p>" + negrita(b.texto) + "</p>" : "") +
    (m ? '<div class="doc-video"><iframe src="https://www.youtube-nocookie.com/embed/' + m[1] + '" ' +
         'title="' + esc(b.texto || "Vídeo") + '" loading="lazy" allowfullscreen ' +
         'allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"></iframe></div>' : "") +
    '<p class="doc-fuente"><a href="' + esc(b.url) + '" target="_blank" rel="noopener">' +
    "Abrir el vídeo en YouTube</a></p>";
}

// Las notas del equipo al final de un documento: cualquiera las añade; las
// borra quien las escribió o el administrador.
function notasDoc(slug) {
  var caja = $("#doc-notas");
  if (!caja) return;
  var pintar = function (notas) {
    caja.innerHTML = "<h3>Notas del equipo</h3>" +
      (notas.length ? notas.map(function (n) {
        var mia = esAdmin() || (YO && n.usuario_id === YO.id);
        return '<div class="doc-nota"><div class="doc-nota__texto">' + textoRico(n.texto) + "</div>" +
          '<div class="doc-nota__pie">' + esc(n.autor || "—") + " · " + esc(hace(n.creado)) +
          (mia ? ' <button class="borrar" data-borrar-nota="' + n.id + '" title="Borrar la nota">' +
                 svg(ico.papelera) + "</button>" : "") + "</div></div>";
      }).join("") : '<p class="doc-nota__vacia">Todavía no hay notas.</p>') +
      '<div class="campo"><label for="doc-nota-txt">Añadir una nota</label>' +
      '<textarea id="doc-nota-txt" rows="3" placeholder="Lo que conviene saber al hacerlo"></textarea></div>' +
      '<div class="aviso aviso--err" id="doc-nota-err" hidden></div>' +
      '<button class="btn btn--amber" id="doc-nota-add">' + svg(ico.mas) + "Añadir nota</button>";
    var err = function (e) { var el = $("#doc-nota-err"); el.textContent = e.message; el.hidden = false; };
    $("#doc-nota-add").addEventListener("click", function () {
      var t = $("#doc-nota-txt").value.trim(), btn = this;
      if (!t) return;
      btn.disabled = true;
      api("/api/admin/documentacion/" + slug + "/notas", { metodo: "POST", datos: { texto: t } })
        .then(pintar).catch(function (e) { btn.disabled = false; err(e); });
    });
    $$("[data-borrar-nota]", caja).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("¿Borrar esta nota?")) return;
        api("/api/admin/documentacion/" + slug + "/notas/" + b.dataset.borrarNota, { metodo: "DELETE" })
          .then(pintar).catch(err);
      });
    });
  };
  api("/api/admin/documentacion/" + slug + "/notas").then(pintar).catch(error);
}

function tablaDocHTML(b) {
  return (b.titulo ? "<h4>" + esc(b.titulo) + "</h4>" : "") +
    '<div class="tabla-caja doc-tabla"><table><thead><tr>' +
    b.cabecera.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") +
    "</tr></thead><tbody>" +
    b.filas.map(function (fila) {
      return "<tr>" + fila.map(function (c) {
        return "<td>" + (String(c).trim() ? negrita(c) : "&nbsp;") + "</td>";
      }).join("") + "</tr>";
    }).join("") + "</tbody></table></div>";
}

function pruebaHTML(b) {
  var h = '<section class="doc-prueba"><h4><span>' + esc(b.numero) + "</span> " + esc(b.titulo) + "</h4>" +
    "<p>" + negrita(b.mide) + "</p>" +
    '<p class="doc-prueba__et">Cómo se hace</p><ol>' +
    b.pasos.map(function (p) { return "<li>" + negrita(p) + "</li>"; }).join("") + "</ol>" +
    '<p class="doc-prueba__et">Qué valor vale</p><p>' + negrita(b.criterio) + "</p>";
  if (b.limite) {
    h += '<p class="doc-prueba__et">Límite de este equipo</p><p>' + negrita(b.limite) + "</p>";
  }
  if (b.aviso) h += '<p class="doc-prueba__nota">' + negrita(b.aviso) + "</p>";
  return h + '<p class="doc-fuente">Fuente: ' + esc(b.fuente) + "</p></section>";
}

function verGuia() {
  if (!GUIA_SLUG) return ir("documentacion");
  api("/api/admin/documentacion/" + GUIA_SLUG).then(function (d) {
    $("#vista-titulo").textContent = d.titulo;
    $("#vista-sub").textContent = d.subtitulo || "";
    $("#vista-acciones").innerHTML =
      '<button class="btn btn--fant" id="doc-volver">← Documentación</button>' +
      '<button class="btn btn--amber" id="doc-pdf">' + svg(ico.descarga) + "Descargar PDF</button>";
    $("#doc-volver").addEventListener("click", function () { ir("documentacion"); });
    $("#doc-pdf").addEventListener("click", function () {
      bajarPdf("/api/admin/documentacion/" + d.slug + "/pdf", d.slug + ".pdf");
    });

    var h = '<article class="doc">';
    if (d.resumen) h += '<p class="doc__resumen">' + negrita(d.resumen) + "</p>";
    if (d.equipo && d.equipo.length) {
      h += tablaDocHTML({ titulo: "Con qué se hace", cabecera: ["Aparato", "Qué se mide con él"],
                          filas: d.equipo });
    }
    (d.secciones || []).forEach(function (sec) {
      h += "<h3>" + esc(sec.titulo) + "</h3>";
      sec.bloques.forEach(function (b) { h += bloqueHTML(b); });
    });
    if (d.fuentes && d.fuentes.length) {
      h += "<h3>Fuentes</h3>";
      d.fuentes.forEach(function (f) {
        h += '<p class="doc__fuente"><b>' + esc(f.titulo) + "</b><br>" + esc(f.detalle) +
             (f.url ? '<br><a href="' + esc(f.url) + '" target="_blank" rel="noopener">' +
                      esc(f.url) + "</a>" : "") + "</p>";
      });
    }
    if (d.aviso) h += bloqueHTML({ tipo: "aviso", texto: d.aviso });
    h += '<section class="doc-notas" id="doc-notas"></section>';
    h += '<p class="doc__pie">Actualizado ' + esc(fecha(d.actualizado)) + "</p>";
    $("#vista").innerHTML = h + "</article>";
    notasDoc(d.slug);
  }).catch(error);
}

function verEstatutos() {
  if (esAdmin()) {
    $("#vista-acciones").innerHTML =
      '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nueva sección</button>";
    $("#btn-nuevo").addEventListener("click", function () { formSeccion(null); });
  }

  api("/api/admin/estatutos").then(function (secciones) {
    if (!secciones.length) {
      $("#vista").innerHTML = '<div class="tabla-caja"><div class="vacia">' +
        (esAdmin()
          ? "Aquí se escribe cómo funciona la empresa, para que todo el equipo lo tenga a mano: " +
            "cómo se atiende una solicitud, qué se mira en una visita, cómo se cobra una obra, " +
            "qué hacer ante una urgencia. Pulsa «Nueva sección» para empezar."
          : "Todavía no hay nada escrito. Cuando el administrador lo redacte, aparecerá aquí.") +
        "</div></div>";
      return;
    }
    var h = '<div class="estatutos">';
    secciones.forEach(function (s, i) {
      h += '<article class="tarjeta est"><div class="est__cab"><h3>' + esc(s.titulo) + "</h3>" +
        (esAdmin()
          ? '<div class="acciones">' +
            (i > 0 ? '<button data-sube="' + s.id + '" title="Subir">' + svg(ico.arriba) + "</button>" : "") +
            (i < secciones.length - 1 ? '<button data-baja="' + s.id + '" title="Bajar">' + svg(ico.abajo) + "</button>" : "") +
            '<button data-editar="' + s.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
            '<button class="borrar" data-borrar="' + s.id + '" title="Borrar">' + svg(ico.papelera) + "</button>" +
            "</div>"
          : "") +
        "</div>" +
        '<div class="est__texto">' + textoRico(s.contenido) + "</div>" +
        (s.actualizado
          ? '<p class="est__pie">Actualizado ' + esc(hace(s.actualizado)) +
            (s.autor_nombre || s.autor_email ? " por " + esc(s.autor_nombre || s.autor_email) : "") + "</p>"
          : "") +
        "</article>";
    });
    $("#vista").innerHTML = h + "</div>";

    var buscar = function (id) { return secciones.filter(function (x) { return String(x.id) === String(id); })[0]; };
    $$("[data-editar]").forEach(function (b) {
      b.addEventListener("click", function () { formSeccion(buscar(b.dataset.editar)); });
    });
    var mover = function (b, hacia) {
      b.disabled = true;
      api("/api/admin/estatutos/" + b.dataset[hacia === "arriba" ? "sube" : "baja"] + "/mover?hacia=" + hacia,
          { metodo: "POST" })
        .then(function () { ir("estatutos"); })
        .catch(function (e) { b.disabled = false; avisar(e.message, "err"); });
    };
    $$("[data-sube]").forEach(function (b) { b.addEventListener("click", function () { mover(b, "arriba"); }); });
    $$("[data-baja]").forEach(function (b) { b.addEventListener("click", function () { mover(b, "abajo"); }); });
    $$("[data-borrar]").forEach(function (b) {
      b.addEventListener("click", function () {
        var s = buscar(b.dataset.borrar);
        modal("Borrar la sección",
          "<p style='color:var(--muted);line-height:1.55'>Se va a borrar <b>" + esc(s.titulo) +
          "</b> de los estatutos. No se puede deshacer.</p>",
          '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
          '<button class="btn btn--peligro" id="b-si">Borrar</button>');
        $("#b-no").addEventListener("click", cerrarModal);
        $("#b-si").addEventListener("click", function () {
          api("/api/admin/estatutos/" + s.id, { metodo: "DELETE" })
            .then(function () { cerrarModal(); ir("estatutos"); })
            .catch(function (e) { cerrarModal(); avisar(e.message, "err"); });
        });
      });
    });
  }).catch(error);
}

function formSeccion(s) {
  var editando = !!s;
  s = s || { titulo: "", contenido: "" };
  modal(editando ? "Editar sección" : "Nueva sección",
    '<div class="aviso aviso--err" id="es-err" hidden></div>' +
    '<div class="campo"><label for="es-titulo">Título *</label>' +
    '<input id="es-titulo" value="' + esc(s.titulo) + '" placeholder="Cómo atendemos una solicitud"></div>' +
    '<div class="campo"><label for="es-texto">Contenido</label>' +
    '<textarea id="es-texto" style="min-height:260px">' + esc(s.contenido) + "</textarea>" +
    '<small style="color:var(--muted-2);font-size:.79rem">Puedes usar <b>## </b> al principio de una ' +
    'línea para un subtítulo, <b>- </b> para viñetas y <b>**negrita**</b>.</small></div>',
    '<button class="btn btn--fant" id="es-cancelar">Cancelar</button>' +
    '<button class="btn btn--amber" id="es-guardar">Guardar</button>', true);

  $("#es-cancelar").addEventListener("click", cerrarModal);
  $("#es-titulo").focus();
  $("#es-guardar").addEventListener("click", function () {
    var datos = { titulo: $("#es-titulo").value.trim(), contenido: $("#es-texto").value };
    var err = $("#es-err"), btn = this;
    if (!datos.titulo) { err.textContent = "Ponle un título."; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = "Guardando…";
    api("/api/admin/estatutos" + (editando ? "/" + s.id : ""),
        { metodo: editando ? "PUT" : "POST", datos: datos })
      .then(function () { cerrarModal(); ir("estatutos"); })
      .catch(function (e) {
        err.textContent = e.message; err.hidden = false;
        btn.disabled = false; btn.textContent = "Guardar";
      });
  });
}

/* ── Equipo: quién entra al panel y a qué ─────────────────────────────── */
// Módulos que se pueden dar a un miembro, en el orden del menú.
var MODULOS_EQUIPO = ["agenda", "solicitudes", "visitas", "obras", "tiempos", "notas", "clientes",
  "profesionales", "presupuestos", "facturas", "certificados",
  "contabilidad", "proveedores", "blog"];

/* ── Configuración ────────────────────────────────────────────────────── */
// Cómo funciona el panel para toda la empresa. Solo el administrador.
function verConfiguracion() {
  Promise.all([api("/api/admin/configuracion"), api("/api/admin/horarios/google")]).then(function (r) {
    var hayGoogle = r[1].activo;
    CONFIG = r[0];
    pintarSociedades();
    function linea(t, v) { return "<div><dt>" + t + "</dt><dd>" + v + "</dd></div>"; }
    $("#vista").innerHTML =
      '<div class="tarjeta" style="max-width:760px"><h3>Sociedades</h3>' +
      "<p>Cada sociedad es una empresa independiente, con sus datos, sus impuestos y su numeración de presupuestos y facturas. " +
      "Cada cliente es de una, y de ahí sale la que se propone en lo que se le haga; en cada presupuesto, obra o gasto se puede elegir otra. " +
      "Una sociedad desactivada no se ofrece para nada nuevo ni sale en el filtro, y sus clientes pasan a la de por defecto (vuelven si la activas). Los documentos que ya tiene se conservan.</p>" +
      CONFIG.sociedades.map(function (s) {
        return '<div class="soc' + (s.activa ? "" : " soc--no") + '"><div class="soc__cab">' +
          '<label class="soc__activa" title="' + (s.id === 1 ? "La sociedad principal está siempre activa" : "Activar o desactivar esta sociedad") +
            '"><input type="checkbox" data-soc-activa="' + s.id + '"' + (s.activa ? " checked" : "") + (s.id === 1 ? " disabled" : "") + ">Activa</label>" +
          "<b>" + esc(s.nombre) + "</b>" +
          (s.id === 1 ? '<span class="tag">Por defecto</span>' : "") +
          '<button class="btn btn--fant btn--sm" data-soc="' + s.id + '">' + svg(ico.lapiz) + "Editar</button></div><dl>" +
          linea("NIF", s.nif ? esc(s.nif) : '<span style="color:var(--amber)">Falta: sin él no salen sus facturas</span>') +
          linea("IVA", s.opera_con_iva ? "Opera con IVA · pone el " + num(s.iva_defecto) + " %" : "Opera sin IVA" +
            (s.iva_defecto ? " · pone el " + num(s.iva_defecto) + " %" : "")) +
          linea("IRPF", s.irpf_activo && s.irpf_pct ? num(s.irpf_pct) + " % del margen" : "No se descuenta") +
          linea("Sus facturas", esc((s.prefijo ? s.prefijo + "-" : "") + "F-" + new Date().getFullYear() + "-…")) +
          "</dl></div>";
      }).join("") +
      '<button class="btn btn--amber btn--sm" id="cf-soc-nueva">' + svg(ico.mas) + "Nueva sociedad</button></div>" +
      '<div class="tarjeta" style="max-width:760px;margin-top:16px"><h3>Horario de los clientes en Google</h3>' +
      "<p>" + (hayGoogle ? "<b>Hay una clave guardada.</b> A las empresas se les busca el horario en Google al abrir su ficha y al ponerles una visita, una obra o una cita."
        : "Sin clave: el horario de cada cliente se escribe a mano en su ficha.") + "</p>" +
      '<div class="campo" style="max-width:460px"><label for="cf-google">' + (hayGoogle ? "Cambiar la clave (en blanco, quitarla)" : "Clave de Google") +
        '</label><input id="cf-google" type="password" autocomplete="off" placeholder="' + (hayGoogle ? "••••••••" : "Pégala aquí") + '"></div>' +
      '<button class="btn btn--amber btn--sm" id="cf-google-guardar">Guardar</button>' +
      '<p style="color:var(--muted-2);font-size:.83rem;margin-top:14px">Es una clave de Google Cloud con «Places API (New)» activada. ' +
      "Google cobra las consultas que pasen de su cupo gratuito: conviene ponerle un límite diario y restringir la clave a esa API.</p></div>";
    $("#cf-google-guardar").addEventListener("click", function () {
      var v = $("#cf-google").value.trim();
      if (!v && (!hayGoogle || !confirm("¿Quitar la clave de Google?"))) return;
      api("/api/admin/horarios/google", { metodo: "PUT", datos: { clave: v } }).then(function (x) {
        avisar(x.activo ? "Clave guardada" : "Clave quitada");
        verConfiguracion();
      }).catch(error);
    });
    $("#cf-soc-nueva").addEventListener("click", function () { editarSociedad(null); });
    $$("[data-soc-activa]").forEach(function (b) {
      b.addEventListener("change", function () {
        b.disabled = true;
        api("/api/admin/sociedades/" + b.dataset.socActiva, { metodo: "PUT", datos: { activa: b.checked } }).then(function (s) {
          invalidar();
          avisar(s.nombre + (s.activa ? ": activada" : ": desactivada") + (s.clientes_movidos
            ? ". " + plural(s.clientes_movidos, "cliente pasa", "clientes pasan") + " a " + (s.activa ? "ella" : nombreSociedad(1)) : ""));
          verConfiguracion();
        }).catch(function (e) { b.checked = !b.checked; b.disabled = false; avisar(e.message, "err"); });
      });
    });
    $$("[data-soc]").forEach(function (b) {
      b.addEventListener("click", function () { editarSociedad(sociedadDe(b.dataset.soc)); });
    });
  }).catch(error);
}

function editarSociedad(s) {
  var nueva = !s;
  s = s || Object.assign({}, SOC_BASE, { id: 0, nombre: "" });
  function txt(k, t, ayuda, max) {
    return '<div class="campo"><label for="so-' + k + '">' + t + '</label><input id="so-' + k + '" data-so="' + k + '" maxlength="' + (max || 160) +
      '" value="' + esc(s[k] || "") + '">' + (ayuda ? '<small style="color:var(--muted-2);font-size:.79rem">' + ayuda + "</small>" : "") + "</div>";
  }
  function si(k, t, ayuda) {
    return '<label class="check"><input type="checkbox" data-so="' + k + '"' + (s[k] ? " checked" : "") + "><span><b>" + t + "</b><br>" +
      '<small style="color:var(--muted)">' + ayuda + "</small></span></label>";
  }
  modal(nueva ? "Nueva sociedad" : "Editar " + s.nombre,
    '<div class="aviso aviso--err" id="so-err" hidden></div><div id="so-form">' +
    txt("nombre", "Razón social *") +
    '<div class="rejilla-2">' + txt("marca", "Nombre comercial", "El que encabeza sus documentos. Vacío = la razón social", 80) + txt("nif", "NIF", "", 20) + "</div>" +
    txt("direccion", "Dirección completa", "", 200) +
    '<div class="rejilla-2">' + txt("telefono", "Teléfono", "", 40) + txt("email", "Email") + "</div>" +
    '<div class="rejilla-2">' + txt("web", "Web") +
      txt("prefijo", "Prefijo de su numeración", "Por ejemplo B → B-F-" + new Date().getFullYear() + "-001. Solo afecta a los números nuevos", 6) + "</div>" +
    '<h4 class="soc__h">Impuestos</h4>' +
    si("opera_con_iva", "Opera con IVA", "Ingresos, gastos y márgenes se cuentan sin IVA, porque se liquida con Hacienda. Sin marcar, el IVA que paga no se recupera y todo se cuenta con él dentro.") +
    '<div class="campo" style="margin-top:12px"><label for="so-iva">IVA que pone en presupuestos y facturas</label><select id="so-iva" data-so="iva_defecto">' +
      opcionesIva(s.iva_defecto).replace(">0 %<", ">No lleva IVA (0 %)<") + "</select>" +
      '<small style="color:var(--muted-2);font-size:.79rem">Es el que sale en cada línea nueva; se puede cambiar línea a línea</small></div>' +
    txt("pie_factura", "Mención legal en sus facturas", "Si no lleva IVA, el motivo de la exención. Pregúntale el texto a tu gestoría", 300) +
    si("presupuestos_con_iva", "Presupuestos con el IVA desglosado", "En el editor. Sin marcar, cada línea lleva su precio final y el total es la suma.") +
    si("irpf_activo", "Descontar IRPF del margen", "Grava lo que se gana, no lo que se factura. Si una obra pierde dinero, no lleva IRPF.") +
    '<div class="campo" id="so-irpf-caja" style="max-width:220px;margin-top:12px"><label for="so-irpf">Porcentaje de IRPF</label><input id="so-irpf" data-so="irpf_pct" type="number" min="0" max="60" step="0.5" value="' + esc(s.irpf_pct || 0) + '"></div>' +
    (s.id > 1 ? si("activa", "Activa", "Desactivada no se ofrece para nada nuevo y sus clientes pasan a la de por defecto; los documentos que ya tiene se conservan.") : "") + "</div>",
    (s.id > 1 ? '<button class="btn btn--peligro" id="so-borrar" style="margin-right:auto">Borrar</button>' : "") +
    '<button class="btn btn--fant" id="so-cancelar">Cancelar</button><button class="btn btn--amber" id="so-guardar">Guardar</button>');
  function irpf() { $("#so-irpf-caja").hidden = !$('[data-so="irpf_activo"]').checked; }
  irpf();
  $('[data-so="irpf_activo"]').addEventListener("change", irpf);
  function fallo(e) { var c = $("#so-err"); c.textContent = e.message; c.hidden = false; c.scrollIntoView({ block: "center" }); }
  function hecho(t) { return function () { invalidar(); cerrarModal(); avisar(t); verConfiguracion(); }; }
  $("#so-cancelar").addEventListener("click", cerrarModal);
  if ($("#so-borrar")) $("#so-borrar").addEventListener("click", function () {
    if (!confirm("¿Borrar " + s.nombre + "? No se puede deshacer.")) return;
    api("/api/admin/sociedades/" + s.id, { metodo: "DELETE" }).then(hecho("Sociedad borrada")).catch(fallo);
  });
  $("#so-guardar").addEventListener("click", function () {
    var d = {}, btn = this;
    $$("#so-form [data-so]").forEach(function (el) {
      d[el.dataset.so] = el.type === "checkbox" ? el.checked
        : el.type === "number" || el.tagName === "SELECT" ? Number(el.value) || 0 : el.value.trim();
    });
    if (!d.nombre) return fallo(new Error("Pon la razón social de la sociedad."));
    if (!(d.irpf_pct >= 0 && d.irpf_pct <= 60)) return fallo(new Error("El IRPF tiene que estar entre 0 y 60 %."));
    btn.disabled = true;
    api("/api/admin/sociedades" + (nueva ? "" : "/" + s.id), { metodo: nueva ? "POST" : "PUT", datos: d })
      .then(hecho(nueva ? "Sociedad creada" : "Guardado")).catch(function (e) { btn.disabled = false; fallo(e); });
  });
}

/* ── Gastos fijos (los que cubre el financiador) ───────────────────────────────────────────── */
// Lo que hoy paga un financiador y habría que pagar sin él, y cómo quedarían
// las cuentas del periodo. Es un cálculo aparte (backend/app/cubiertos.py): no
// toca los gastos ni el margen del Panel.
var TIPOS_CUBIERTO = { mes: "€ al mes", anio: "€ al año", sueldos: "% de la mano de obra" };
function verCubiertos() {
  var periodo = pintarPeriodo(verCubiertos);
  api("/api/admin/costes-cubiertos?periodo=" + periodo).then(function (d) {
    if (vistaActual !== "gastos_cubiertos") return;
    var real = d.ingresos - d.gastos, sin = real - d.total;
    function rojo(n) { return n < 0 ? "metrica--rojo" : "metrica--verde"; }
    function cuanto(c) { return !c.importe ? '<span style="color:var(--amber)">Falta el importe</span>'
      : c.tipo === "sueldos" ? num(c.importe) + " % de la mano de obra" : eur(c.importe) + (c.tipo === "mes" ? " al mes" : " al año"); }
    var h = '<div class="metricas">' +
      metrica(eur(real), "Resultado con la ayuda", rojo(real)) +
      metrica(eur(d.total), "Lo que te cubren", "metrica--azul") +
      metrica(eur(sin), "Resultado sin la ayuda", rojo(sin)) +
      (sin < 0 && d.meses ? metrica(eur(-sin / d.meses), "Más margen al mes para no perder", "") : "") + "</div>" +
      '<p style="color:var(--muted);font-size:.88rem;margin:0 0 16px">' + esc(nombrePeriodo(periodo)) + " · " + esc(etiquetaIva()) +
      ", antes de IRPF" + (variasSociedades() ? ", todas las sociedades" : "") + ". Cuenta " + plural(d.meses, "mes", "meses") + (periodo.length === 4 ? ", desde el primero con movimientos en el panel" : "") +
      ", y " + eur(d.sueldos) + " de mano de obra. Nada de esto se suma a los gastos reales.</p>";
    h += d.items.length
      ? '<div class="tabla-caja"><div class="tabla-scroll"><table><thead><tr><th>Cuenta</th><th>Concepto</th><th>Cuánto</th>' +
          '<th class="num">En el periodo</th><th></th></tr></thead><tbody>' + d.items.map(function (c) {
          return "<tr" + (c.activo ? "" : ' style="opacity:.5"') + '><td><input type="checkbox" class="cub-check" data-cub-activo="' + c.id +
            '" aria-label="Contar ' + esc(c.concepto) + '"' + (c.activo ? " checked" : "") + "></td><td><b>" + esc(c.concepto) + "</b>" +
            (c.notas ? '<br><small style="color:var(--muted)">' + esc(c.notas) + "</small>" : "") + "</td><td>" + cuanto(c) +
            '</td><td class="num">' + eur(c.total) + '</td><td class="num"><button class="btn btn--fant btn--sm" data-cub="' + c.id + '">' +
            svg(ico.lapiz) + "Editar</button></td></tr>";
        }).join("") + "</tbody></table></div></div>"
      : '<div class="tabla-caja"><div class="vacia">Todavía no has puesto nada. Puedes empezar con los habituales (Seguridad Social, ' +
          "cuota de autónomo, gestoría, seguros…) y poner el importe de cada uno.<br><br>" +
          '<button class="btn btn--amber" id="cub-habituales">Poner los habituales</button></div></div>';
    $("#vista").innerHTML = h + '<button class="btn btn--' + (d.items.length ? "amber" : "fant") + '" id="cub-nuevo" style="margin-top:16px">' +
      svg(ico.mas) + "Añadir gasto fijo</button>";
    function deId(id) { return d.items.filter(function (c) { return String(c.id) === String(id); })[0]; }
    $("#cub-nuevo").addEventListener("click", function () { editarCubierto(null); });
    if ($("#cub-habituales")) $("#cub-habituales").addEventListener("click", function () {
      this.disabled = true;
      api("/api/admin/costes-cubiertos/habituales", { metodo: "POST" })
        .then(function () { avisar("Lista creada: pon el importe de cada uno"); verCubiertos(); }).catch(error);
    });
    $$("[data-cub]").forEach(function (b) { b.addEventListener("click", function () { editarCubierto(deId(b.dataset.cub)); }); });
    $$("[data-cub-activo]").forEach(function (b) {
      b.addEventListener("change", function () {
        var c = deId(b.dataset.cubActivo);
        b.disabled = true;
        api("/api/admin/costes-cubiertos/" + c.id, { metodo: "PUT",
          datos: { concepto: c.concepto, tipo: c.tipo, importe: c.importe, notas: c.notas, activo: b.checked } })
          .then(verCubiertos).catch(function (e) { b.checked = !b.checked; b.disabled = false; avisar(e.message, "err"); });
      });
    });
  }).catch(error);
}
function editarCubierto(c) {
  var nuevo = !c;
  c = c || { concepto: "", tipo: "mes", importe: "", activo: true };
  modal(nuevo ? "Añadir gasto fijo" : "Editar gasto fijo",
    '<div class="aviso aviso--err" id="cu-err" hidden></div>' +
    '<div class="campo"><label for="cu-concepto">Concepto *</label><input id="cu-concepto" maxlength="160" value="' + esc(c.concepto) + '"></div>' +
    '<div class="rejilla-2"><div class="campo"><label for="cu-importe">Cuánto</label><input id="cu-importe" type="number" min="0" step="0.01" inputmode="decimal" value="' +
      esc(c.importe || "") + '"></div>' +
    '<div class="campo"><label for="cu-tipo">Se paga como</label><select id="cu-tipo">' + Object.keys(TIPOS_CUBIERTO).map(function (k) {
      return '<option value="' + k + '"' + (k === c.tipo ? " selected" : "") + ">" + TIPOS_CUBIERTO[k] + "</option>"; }).join("") + "</select></div></div>" +
    '<p style="color:var(--muted-2);font-size:.79rem;margin-top:0">El porcentaje es para lo que sube con los sueldos, como la Seguridad Social.</p>' +
    '<div class="campo"><label for="cu-notas">Notas</label><textarea id="cu-notas" maxlength="500">' + esc(c.notas || "") + "</textarea></div>",
    (nuevo ? "" : '<button class="btn btn--peligro" id="cu-borrar" style="margin-right:auto">Borrar</button>') +
    '<button class="btn btn--fant" id="cu-cancelar">Cancelar</button><button class="btn btn--amber" id="cu-guardar">Guardar</button>');
  function fallo(e) { $("#cu-err").textContent = e.message; $("#cu-err").hidden = false; }
  function hecho(t) { return function () { cerrarModal(); avisar(t); verCubiertos(); }; }
  $("#cu-cancelar").addEventListener("click", cerrarModal);
  if ($("#cu-borrar")) $("#cu-borrar").addEventListener("click", function () {
    if (!confirm("¿Borrar «" + c.concepto + "» de la lista?")) return;
    api("/api/admin/costes-cubiertos/" + c.id, { metodo: "DELETE" }).then(hecho("Borrado")).catch(fallo);
  });
  $("#cu-guardar").addEventListener("click", function () {
    var btn = this, concepto = $("#cu-concepto").value.trim(), importe = Number($("#cu-importe").value || 0);
    if (!concepto) return fallo(new Error("Pon el concepto."));
    if (!$("#cu-importe").validity.valid) return fallo(new Error("Revisa el importe: tiene que ser un número de 0 en adelante."));
    btn.disabled = true;
    api("/api/admin/costes-cubiertos" + (nuevo ? "" : "/" + c.id), { metodo: nuevo ? "POST" : "PUT",
      datos: { concepto: concepto, tipo: $("#cu-tipo").value, importe: importe, notas: $("#cu-notas").value.trim() || null, activo: c.activo } })
      .then(hecho("Guardado")).catch(function (e) { btn.disabled = false; fallo(e); });
  });
}

/* ── Blog: visitas e impacto de cada post ─────────────────────────────── */
// Las cifras las lleva backend/app/blog.py; la lista de posts sale del feed
// de la web, que se rehace en cada despliegue. Así un post nuevo aparece solo,
// aunque todavía no lo haya leído nadie.
var BLOG_CONTACTOS = [["telefono", "Teléfono"], ["whatsapp", "WhatsApp"], ["presupuesto", "Formulario"]];
var BLOG_ORIGENES = { google: "Google", buscadores: "Otros buscadores", ia: "Asistentes de IA (ChatGPT…)",
  redes: "Redes sociales y WhatsApp", directo: "Directo o sin datos", web: "Otra página de vuestra web", otras: "Otras webs" };

function postsDelBlog() {
  return fetch("/feed.xml", { cache: "no-cache" }).then(function (r) {
    if (!r.ok) throw new Error("No se ha podido leer la lista de artículos.");
    return r.text();
  }).then(function (t) {
    var x = new DOMParser().parseFromString(t, "text/xml");
    return [].map.call(x.querySelectorAll("item"), function (i) {
      function v(k) { var e = i.querySelector(k); return e ? e.textContent.trim() : ""; }
      return { ruta: new URL(v("link")).pathname, titulo: v("title"), categoria: v("category"),
               fecha: new Date(v("pubDate")), relanzado: v("guid").indexOf("#novedad-") > 0 };
    });
  });
}

// Suma los apuntes de un post (o de varios): totales, por tramo y por origen.
function sumarBlog(filas) {
  var s = { visita: 0, leido: 0, telefono: 0, whatsapp: 0, presupuesto: 0, contactos: 0, cuando: {}, origen: {} };
  filas.forEach(function (f) {
    s[f.evento] += f.total;
    if (f.evento === "visita") {
      s.cuando[f.cuando] = (s.cuando[f.cuando] || 0) + f.total;
      s.origen[f.origen] = (s.origen[f.origen] || 0) + f.total;
    } else if (f.evento !== "leido") s.contactos += f.total;
  });
  return s;
}

function graficoBlog(s, periodo) {
  var anio = periodo.length === 4, tramos = [], i;
  if (anio) for (i = 1; i <= 12; i++) tramos.push(periodo + "-" + ("0" + i).slice(-2));
  else for (i = 1; i <= new Date(+periodo.slice(0, 4), +periodo.slice(5), 0).getDate(); i++) tramos.push(periodo + "-" + ("0" + i).slice(-2));
  var max = Math.max.apply(null, tramos.map(function (t) { return s.cuando[t] || 0; }).concat(1));
  var MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  return '<div class="blog-graf' + (anio ? "" : " blog-graf--dias") + '" role="img" aria-label="Visitas por ' + (anio ? "mes" : "día") + '">' +
    tramos.map(function (t, n) {
      var v = s.cuando[t] || 0, nombre = anio ? MESES[n] : String(n + 1);
      return '<div class="blog-graf__col" title="' + nombre + ": " + v + (v === 1 ? " visita" : " visitas") + '">' +
        "<b>" + (v && (anio || v === max) ? num(v) : "") + "</b>" +
        '<i style="height:' + (v ? Math.max(3, Math.round(v / max * 110)) : 0) + 'px"></i>' +
        "<small>" + (anio || n === 0 || (n + 1) % 5 === 0 ? nombre : "") + "</small></div>";
    }).join("") + "</div>";
}

function origenesBlog(s) {
  var o = Object.keys(s.origen).sort(function (a, b) { return s.origen[b] - s.origen[a]; });
  return o.map(function (k) {
    var pct = Math.round(s.origen[k] / s.visita * 100);
    return '<div class="blog-ori"><span>' + esc(BLOG_ORIGENES[k] || k) + "</span><b>" + num(s.origen[k]) + " · " + pct + " %</b>" +
      '<i style="width:' + Math.max(1, pct) + '%"></i></div>';
  }).join("");
}

function pctBlog(parte, total) { return total ? Math.round(parte / total * 100) + " %" : "—"; }

function verBlog() {
  var periodo = pintarPeriodo(verBlog);
  Promise.all([api("/api/admin/blog?periodo=" + periodo), postsDelBlog()]).then(function (res) {
    if (vistaActual !== "blog") return;
    var d = res[0], porRuta = {};
    d.items.forEach(function (f) { (porRuta[f.ruta] = porRuta[f.ruta] || []).push(f); });
    var posts = res[1].map(function (p) { p.filas = porRuta[p.ruta] || []; p.s = sumarBlog(p.filas); return p; });
    var cats = [];
    posts.forEach(function (p) {
      // «Albañilería › Humedades» se puede filtrar entera o solo la subcategoría.
      p.categoria.split(" › ").forEach(function (_, i, a) {
        var c = a.slice(0, i + 1).join(" › ");
        if (c && cats.indexOf(c) < 0) cats.push(c);
      });
    });
    cats.sort(function (a, b) { return a.localeCompare(b, "es"); });

    $("#vista").innerHTML =
      '<div class="herr"><input type="search" id="bl-buscar" placeholder="Buscar artículo…" aria-label="Buscar artículo">' +
      '<select id="bl-cat" aria-label="Categoría"><option value="">Todas las categorías</option>' +
        cats.map(function (c) { return "<option>" + esc(c) + "</option>"; }).join("") + "</select>" +
      '<select id="bl-orden" aria-label="Orden"><option value="visita">Más visitas</option><option value="contactos">Más contactos</option>' +
        '<option value="leido">Más leídos hasta el final</option><option value="fecha">Más recientes</option></select></div>' +
      '<div id="bl-cuerpo"></div>';

    function pintar() {
      var q = llano($("#bl-buscar").value), cat = $("#bl-cat").value, orden = $("#bl-orden").value;
      var vistos = posts.filter(function (p) {
        return (!q || llano(p.titulo).indexOf(q) >= 0) && (!cat || p.categoria === cat || p.categoria.indexOf(cat + " › ") === 0);
      }).sort(function (a, b) {
        return (orden === "fecha" ? 0 : b.s[orden] - a.s[orden]) || b.fecha - a.fecha;
      });
      var t = sumarBlog([].concat.apply([], vistos.map(function (p) { return p.filas; })));
      $("#bl-cuerpo").innerHTML =
        '<div class="metricas">' +
          metrica(num(t.visita), "Visitas a los artículos", "") +
          metrica(pctBlog(t.leido, t.visita), "Leen hasta el final", "") +
          metrica(num(t.contactos), "Clics para contactar", "metrica--verde") +
          metrica(num(vistos.length), "Artículos publicados", "") + "</div>" +
        (t.visita
          ? '<div class="blog-dos"><div class="tarjeta"><h3>Visitas <span>' + esc(nombrePeriodo(periodo)) + "</span></h3>" + graficoBlog(t, periodo) + "</div>" +
            '<div class="tarjeta"><h3>De dónde llegan</h3>' + origenesBlog(t) + "</div></div>"
          : '<div class="tarjeta" style="margin-top:16px"><div class="vacia">' +
            (d.desde ? "Sin visitas en este periodo." : "Todavía no hay visitas apuntadas. Se empiezan a contar desde hoy.") + "</div></div>") +
        (vistos.length
          ? '<div class="tabla-caja" style="margin-top:16px"><div class="tabla-scroll"><table><thead><tr><th>Artículo</th>' +
            '<th class="num">Visitas</th><th class="num">Hasta el final</th><th class="num">Contactos</th><th>Publicado</th><th class="num">Ver</th></tr></thead><tbody>' +
            vistos.map(function (p) {
              var como = BLOG_CONTACTOS.filter(function (c) { return p.s[c[0]]; })
                .map(function (c) { return c[1] + " " + p.s[c[0]]; }).join(" · ");
              return '<tr><td style="min-width:230px"><button type="button" class="blog-tit" data-post="' + esc(p.ruta) + '">' + esc(p.titulo) + "</button>" +
                '<div style="font-size:.78rem;color:var(--muted)">' + esc(p.categoria) + "</div></td>" +
                '<td class="num"><b>' + num(p.s.visita) + '</b></td><td class="num">' + pctBlog(p.s.leido, p.s.visita) + "</td>" +
                '<td class="num"><b>' + num(p.s.contactos) + "</b>" + (como ? '<div style="font-size:.76rem;color:var(--muted)">' + como + "</div>" : "") + "</td>" +
                "<td>" + p.fecha.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" }) +
                  (p.relanzado ? '<div style="font-size:.76rem;color:var(--muted)">relanzado</div>' : "") + "</td>" +
                '<td class="num"><a class="btn btn--fant btn--sm" href="' + esc(p.ruta) + '" target="_blank" rel="noopener" aria-label="Abrir ' + esc(p.titulo) + '">' + svg(ico.ojo) + "</a></td></tr>";
            }).join("") + "</tbody></table></div></div>"
          : '<div class="vacia">Ningún artículo con ese filtro.</div>') +
        '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55;margin-top:14px">' +
          (d.desde ? "Se cuenta desde el " + esc(fecha(d.desde)) + ". " : "") +
          "Una visita es cada vez que se abre un artículo, no una persona distinta. «Hasta el final» es llegar abajo tras al menos 20 segundos. " +
          "Los contactos son clics en el teléfono, WhatsApp o el formulario, no llamadas ni solicitudes hechas. " +
          "No se cuentan los navegadores que tienen este panel abierto. Puede no coincidir con Google Analytics, que solo ve a quien acepta las cookies.</p>";
      $$("#bl-cuerpo [data-post]").forEach(function (b) {
        b.addEventListener("click", function () {
          fichaPost(posts.filter(function (p) { return p.ruta === b.dataset.post; })[0], periodo);
        });
      });
    }
    pintar();
    $("#bl-buscar").addEventListener("input", pintar);
    $("#bl-cat").addEventListener("change", pintar);
    $("#bl-orden").addEventListener("change", pintar);
  }).catch(error);
}

function fichaPost(p, periodo) {
  var s = p.s;
  modal(p.titulo,
    '<p style="color:var(--muted);margin:0 0 14px">' + esc(p.categoria) + " · " + esc(nombrePeriodo(periodo)) + "</p>" +
    '<div class="metricas">' + metrica(num(s.visita), "Visitas", "") + metrica(pctBlog(s.leido, s.visita), "Leen hasta el final", "") +
      metrica(pctBlog(s.contactos, s.visita), "Contactos por visita", "metrica--verde") + "</div>" +
    (s.visita ? '<h4 class="soc__h">Visitas</h4>' + graficoBlog(s, periodo) + '<h4 class="soc__h">De dónde llegan</h4>' + origenesBlog(s)
              : '<div class="vacia">Sin visitas en este periodo.</div>') +
    '<h4 class="soc__h">Clics para contactar</h4>' + BLOG_CONTACTOS.map(function (c) {
      return '<div class="blog-ori"><span>' + c[1] + "</span><b>" + num(s[c[0]]) + "</b></div>";
    }).join(""),
    '<button class="btn btn--fant" id="bl-cerrar">Cerrar</button><a class="btn btn--amber" href="' + esc(p.ruta) + '" target="_blank" rel="noopener">Abrir el artículo</a>');
  $("#bl-cerrar").addEventListener("click", cerrarModal);
}

// Historial de accesos (accesos.py): inicios de sesión e intentos fallidos de
// los últimos 90 días. Solo el administrador.
function verAccesos() {
  if (!esAdmin()) { $("#vista").innerHTML = '<div class="vacia">Solo el administrador.</div>'; return; }
  var TIPOS = { ok: ["Inicio de sesión", "tag--verde"], clave: ["Contraseña nueva", "tag--azul"],
                fallo: ["Intento fallido", "tag--rojo"] };
  Promise.all([api("/api/admin/equipo/accesos"), api("/api/admin/equipo")]).then(function (res) {
    var d = res[0], gente = res[1];
    // El servidor guarda la hora en UTC: aquí se enseña la de este aparato.
    var cuando = function (s) {
      return new Date(s.replace(" ", "T") + "Z").toLocaleString("es-ES",
        { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    };
    $("#vista").innerHTML =
      '<div class="herr"><select id="ac-quien" aria-label="Persona"><option value="">Todas las personas</option>' +
        gente.map(function (p) { return '<option value="' + p.id + '">' + esc(p.nombre) + "</option>"; }).join("") +
        '<option value="otros">Sin cuenta en el panel</option></select>' +
      '<select id="ac-tipo" aria-label="Tipo"><option value="">Todos los accesos</option>' +
        Object.keys(TIPOS).map(function (k) { return '<option value="' + k + '">' + TIPOS[k][0] + "</option>"; }).join("") +
      '</select></div><div class="tabla-caja"><div class="tabla-scroll" id="ac-lista"></div></div>' +
      '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55;margin-top:14px">Se guardan ' + d.dias +
      " días y luego se borran solos." + (d.accesos.length >= d.tope ? " Se ven los últimos " + d.tope + "." : "") +
      " Con «Mantener la sesión iniciada» se entra una vez y la sesión dura semanas: para saber cuándo usó alguien " +
      "el panel por última vez, mira «Activo» en Equipo. Lo que abres con «Ver como» no se apunta.</p>";
    function pintar() {
      var quien = $("#ac-quien").value, tipo = $("#ac-tipo").value;
      var vistas = d.accesos.filter(function (a) {
        return (!tipo || a.resultado === tipo) &&
               (!quien || (quien === "otros" ? !a.usuario_id : String(a.usuario_id) === quien));
      });
      $("#ac-lista").innerHTML = !vistas.length
        ? '<div class="vacia">' + (d.accesos.length ? "No hay accesos con ese filtro." : "Todavía no hay accesos apuntados.") + "</div>"
        : "<table><thead><tr><th>Cuándo</th><th>Persona</th><th>Acceso</th></tr></thead><tbody>" +
          vistas.map(function (a) {
            var t = TIPOS[a.resultado] || [a.resultado, ""];
            return "<tr><td>" + esc(cuando(a.momento)) + "</td><td><b>" + esc(a.nombre || a.email || "Correo no válido") + "</b>" +
              (a.nombre && a.email ? '<div style="font-size:.8rem;color:var(--muted)">' + esc(a.email) + "</div>" : "") + "</td>" +
              '<td><span class="tag ' + t[1] + '">' + esc(t[0]) + "</span></td></tr>";
          }).join("") + "</tbody></table>";
    }
    pintar();
    $("#ac-quien").addEventListener("change", pintar);
    $("#ac-tipo").addEventListener("change", pintar);
  }).catch(error);
}

// Los correos que manda el panel (comunicaciones.py), para leerlos tal como
// salieron. Solo el administrador; el servidor también lo exige.
function verComunicaciones() {
  if (!esAdmin()) { $("#vista").innerHTML = '<div class="vacia">Solo el administrador.</div>'; return; }
  // El servidor guarda la hora en UTC: aquí se enseña la de este aparato.
  var cuando = function (s) {
    return new Date(s.replace(" ", "T") + "Z").toLocaleString("es-ES",
      { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  var estado = function (c) {
    return c.nota ? '<span class="tag tag--amber">De muestra</span>'
      : c.enviado ? '<span class="tag tag--verde">Enviado</span>' : '<span class="tag tag--rojo">No enviado</span>';
  };
  function abrir(id) {
    api("/api/admin/equipo/comunicaciones/" + id).then(function (c) {
      modal(c.asunto,
        (c.nota ? '<div class="aviso aviso--aviso">' + esc(c.nota) + "</div>" : "") +
        '<dl class="fc-dl" style="margin-bottom:14px">' +
          dt("Para", esc((c.nombre ? c.nombre + " · " : "") + c.para)) +
          dt("Cuándo", esc(cuando(c.momento))) + dt("Estado", estado(c)) + dt("Adjuntos", esc(c.adjuntos)) + "</dl>" +
        (c.html
          ? '<iframe id="com-html" title="Correo" sandbox="" style="width:100%;height:60vh;border:0;border-radius:10px;background:#F4F5F7"></iframe>'
          : '<div style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:.9rem;line-height:1.55">' + esc(c.texto) + "</div>"),
        '<button class="btn btn--fant" id="com-cerrar">Cerrar</button>', true);
      // Aislado (sandbox) y con los enlaces sin efecto: es una copia para leer.
      if (c.html) $("#com-html").srcdoc = c.html.replace("<head>", '<head><base target="_blank">');
      $("#com-cerrar").addEventListener("click", cerrarModal);
    }).catch(error);
  }
  api("/api/admin/equipo/comunicaciones").then(function (d) {
    $("#vista").innerHTML =
      '<div class="herr"><select id="com-estado" aria-label="Estado"><option value="">Todos los correos</option>' +
        '<option value="1">Enviados</option><option value="0">No enviados</option></select>' +
      '<input type="search" id="com-buscar" placeholder="Buscar persona, correo o asunto…"></div>' +
      '<div class="tabla-caja"><div class="tabla-scroll" id="com-lista"></div></div>' +
      '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55;margin-top:14px">Se guardan ' + d.dias +
      " días y luego se borran solos." + (d.correos.length >= d.tope ? " Se ven los últimos " + d.tope + "." : "") +
      " «Enviado» quiere decir que salió de nuestro servidor, no que se haya leído. Los enlaces para crear la " +
      "contraseña o firmar no se guardan, por seguridad.</p>";
    function pintar() {
      var est = $("#com-estado").value, q = llano($("#com-buscar").value);
      var vistos = d.correos.filter(function (c) {
        return (!est || (!c.nota && String(c.enviado) === est)) &&
               (!q || llano([c.nombre, c.para, c.asunto].join(" ")).indexOf(q) >= 0);
      });
      $("#com-lista").innerHTML = !vistos.length
        ? '<div class="vacia">' + (d.correos.length ? "No hay correos con ese filtro." : "Todavía no hay correos guardados. Aparecerán aquí según se envíen.") + "</div>"
        : '<table><thead><tr><th>Cuándo</th><th>Para</th><th>Asunto</th><th>Estado</th><th class="num">Acciones</th></tr></thead><tbody>' +
          vistos.map(function (c) {
            return "<tr><td>" + esc(cuando(c.momento)) + "</td><td><b>" + esc(c.nombre || c.para) + "</b>" +
              (c.nombre ? '<div style="font-size:.8rem;color:var(--muted)">' + esc(c.para) + "</div>" : "") + "</td>" +
              "<td>" + esc(c.asunto) + "</td><td>" + estado(c) + "</td>" +
              '<td class="acciones"><button data-correo="' + c.id + '" title="Ver el correo">' + svg(ico.ojo) + "</button></td></tr>";
          }).join("") + "</tbody></table>";
      $$("#com-lista [data-correo]").forEach(function (b) {
        b.addEventListener("click", function () { abrir(b.dataset.correo); });
      });
    }
    pintar();
    $("#com-estado").addEventListener("change", pintar);
    $("#com-buscar").addEventListener("input", pintar);
  }).catch(error);
}

function verMiembros() {
  $("#vista-acciones").innerHTML =
    '<button class="btn btn--amber" id="btn-nuevo">' + svg(ico.mas) + "Nuevo miembro</button>";
  $("#btn-nuevo").addEventListener("click", function () { formMiembro(null); });

  Promise.all([api("/api/admin/equipo"), cargarRef("profesionales"), cargarRef("proveedores")]).then(function (res) {
    var gente = res[0];
    var h = '<div class="tabla-caja"><div class="tabla-scroll"><table><thead><tr>' +
      "<th>Persona</th><th>Rol</th><th>Estado</th><th>Profesional</th><th>Puede entrar en</th>" +
      '<th>Último acceso</th><th class="num">Acciones</th></tr></thead><tbody>';
    gente.forEach(function (p) {
      var estado = p.estado === "activo" ? '<span class="tag tag--verde">Activo</span>'
        : p.estado === "invitado" ? '<span class="tag tag--amber">Invitación pendiente</span>'
        : '<span class="tag tag--rojo">De baja</span>';
      var accesos = p.rol === "admin" ? '<span style="color:var(--muted)">Todo</span>'
        : p.permisos.length ? p.permisos.map(function (k) {
            return '<span class="tag" style="margin:0 4px 4px 0">' + esc(MODULOS[k] ? MODULOS[k].titulo : k) + "</span>";
          }).join("")
        : '<span style="color:var(--muted-2)">Solo su panel</span>';
      h += "<tr><td><b>" + esc(p.nombre) + '</b><div style="font-size:.8rem;color:var(--muted)">' +
             esc(p.email) + "</div></td>" +
           '<td><span class="tag ' + (p.rol === "admin" ? "tag--azul" : "") + '">' +
             (p.rol === "admin" ? "Administrador" : "Miembro") + "</span></td>" +
           "<td>" + estado + "</td>" +
           "<td>" + (esc(p.profesional) || "—") + "</td>" +
           "<td>" + accesos + "</td>" +
           '<td style="font-size:.84rem;color:var(--muted)">' + (p.ultimo_acceso ? esc(hace(p.ultimo_acceso)) : "Nunca") +
             (p.ultima_actividad ? '<div style="font-size:.78rem;color:var(--muted-2)">Activo ' + esc(hace(p.ultima_actividad)) + "</div>" : "") + "</td>" +
           '<td class="acciones">' +
           (p.estado === "invitado"
             ? '<button data-invitar="' + p.id + '" title="Reenviar la invitación">' + svg(ico.buzon) + "</button>" : "") +
           (p.estado === "activo" && p.rol !== "admin"
             ? '<button data-vercomo="' + p.id + '" title="Ver el panel como ' + esc(p.nombre) + '">' + svg(ico.ojo) + "</button>" : "") +
           (p.estado === "activo"
             ? '<button data-restablecer="' + p.id + '" title="Restablecer la contraseña">' + svg(ico.llave) + "</button>" : "") +
           '<button data-editar="' + p.id + '" title="Editar">' + svg(ico.lapiz) + "</button>" +
           (p.id !== YO.id
             ? '<button class="borrar" data-borrar="' + p.id + '" title="Quitar del equipo">' + svg(ico.papelera) + "</button>" : "") +
           "</td></tr>";
    });
    $("#vista").innerHTML = h + "</tbody></table></div></div>" +
      '<p style="color:var(--muted-2);font-size:.84rem;line-height:1.55;margin-top:14px">Cada miembro entra solo en las ' +
      "pestañas que le marques y en ellas ve solo lo que lleva él: sus citas, clientes, obras, presupuestos, facturas, " +
      "gastos y las solicitudes que le repartas. Proveedores y profesionales son de la empresa: quien los " +
      "tenga los ve enteros. Tú, como administrador, lo ves todo.</p>";

    var buscar = function (id) { return gente.filter(function (x) { return String(x.id) === String(id); })[0]; };
    $$("[data-editar]").forEach(function (b) {
      b.addEventListener("click", function () { formMiembro(buscar(b.dataset.editar)); });
    });
    $$("[data-invitar]").forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        api("/api/admin/equipo/" + b.dataset.invitar + "/invitar", { metodo: "POST" })
          .then(function (r) { resultadoInvitacion(buscar(b.dataset.invitar), r); })
          .catch(function (e) { avisar(e.message, "err"); })
          .finally(function () { b.disabled = false; });
      });
    });
    $$("[data-vercomo]").forEach(function (b) {
      b.addEventListener("click", function () {
        // La pestaña se abre ya, en el clic: abierta después de esperar al
        // servidor, el navegador la bloquearía como ventana emergente.
        var w = window.open("", "_blank");
        b.disabled = true;
        api("/api/admin/equipo/" + b.dataset.vercomo + "/ver-como", { metodo: "POST" })
          .then(function (r) {
            var url = location.pathname + "#vercomo=" + encodeURIComponent(r.token);
            if (w && !w.closed) { w.opener = null; w.location.href = url; return; }
            // Ventanas emergentes bloqueadas: un enlace pulsado a mano sí abre.
            var p = buscar(b.dataset.vercomo);
            modal("Ver el panel como " + p.nombre,
              "<p style='color:var(--muted);line-height:1.55'>El navegador no ha dejado abrir la pestaña sola. " +
              "Ábrela con el botón: la sesión dura una hora.</p>",
              '<button class="btn btn--fant" id="vc-no">Cancelar</button>' +
              '<a class="btn btn--amber" id="vc-si" target="_blank" rel="noopener" href="' + esc(url) + '">Abrir pestaña</a>');
            $("#vc-no").addEventListener("click", cerrarModal);
            $("#vc-si").addEventListener("click", function () { setTimeout(cerrarModal, 0); });
          })
          .catch(function (e) { if (w) w.close(); avisar(e.message, "err"); })
          .finally(function () { b.disabled = false; });
      });
    });
    $$("[data-restablecer]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = buscar(b.dataset.restablecer);
        modal("Restablecer la contraseña",
          "<p style='color:var(--muted);line-height:1.55'>Se le enviará a <b>" + esc(p.nombre) + "</b> (" +
          esc(p.email) + ") un correo con un enlace para poner una contraseña nueva.</p>" +
          "<p style='color:var(--muted-2);font-size:.86rem'>Su contraseña actual sigue valiendo hasta que use el " +
          "enlace. Caduca en 24 horas y sirve una sola vez.</p>",
          '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
          '<button class="btn btn--amber" id="b-si">Enviar enlace</button>');
        $("#b-no").addEventListener("click", cerrarModal);
        $("#b-si").addEventListener("click", function () {
          $("#b-si").disabled = true;
          api("/api/admin/equipo/" + p.id + "/restablecer", { metodo: "POST" })
            .then(function (r) {
              cerrarModal();
              if (r.enviado) avisar("Enlace para cambiar la contraseña enviado a " + p.email);
              else resultadoInvitacion(p, r, "cambia su contraseña; sirve una sola vez y caduca en 24 horas");
            })
            .catch(function (e) { cerrarModal(); avisar(e.message, "err"); });
        });
      });
    });
    $$("[data-borrar]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = buscar(b.dataset.borrar);
        modal("Quitar del equipo",
          "<p style='color:var(--muted);line-height:1.55'>Se va a quitar a <b>" + esc(p.nombre) + "</b> del panel " +
          "y no podrá volver a entrar.<br>Lo que lleva (clientes, obras, facturas…) <b>no se borra</b>: pasa a ser " +
          "tuyo y desde ahí se lo puedes dar a otra persona.</p>" +
          "<p style='color:var(--muted-2);font-size:.86rem'>Si solo quieres cortarle el acceso un tiempo, " +
          "edítalo y ponlo de baja.</p>",
          '<button class="btn btn--fant" id="b-no">Cancelar</button>' +
          '<button class="btn btn--peligro" id="b-si">Quitar del equipo</button>');
        $("#b-no").addEventListener("click", cerrarModal);
        $("#b-si").addEventListener("click", function () {
          api("/api/admin/equipo/" + p.id, { metodo: "DELETE" })
            .then(function () { invalidar(); cerrarModal(); avisar(p.nombre + " ya no está en el equipo"); ir("equipo"); })
            .catch(function (e) { cerrarModal(); avisar(e.message, "err"); });
        });
      });
    });
  }).catch(error);
}

function resultadoInvitacion(p, r, uso) {
  if (r.enviado) { avisar("Invitación enviada a " + p.email); return; }
  // Si el correo no sale, el enlace se enseña para pasárselo por otra vía.
  modal("No se ha podido enviar el correo",
    '<p style="color:var(--muted);line-height:1.55">Pásale este enlace a <b>' + esc(p.nombre) +
    "</b> por WhatsApp o como prefieras. Con él " +
    (uso || "crea su contraseña; sirve una sola vez y caduca en 7 días") + ".</p>" +
    '<div class="ag-url"><input id="inv-url" readonly value="' + esc(r.enlace) + '">' +
    '<button class="btn btn--fant btn--sm" id="inv-copiar">Copiar</button></div>',
    '<button class="btn btn--amber" id="inv-ok">Hecho</button>');
  $("#inv-ok").addEventListener("click", cerrarModal);
  $("#inv-copiar").addEventListener("click", function () {
    var inp = $("#inv-url");
    inp.select();
    var hecho = function () { avisar("Enlace copiado"); };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(inp.value).then(hecho, function () { document.execCommand("copy"); hecho(); });
    } else { document.execCommand("copy"); hecho(); }
  });
}

function formMiembro(p) {
  var editando = !!p, esYo = editando && p.id === YO.id;
  p = p || { nombre: "", email: "", rol: "miembro", permisos: [], profesional_id: null, activo: true, proveedores: [] };
  var susProv = (p.proveedores || []).map(String);
  var pros = cache.profesionales || [];
  var ayuda = function (t) { return '<small style="color:var(--muted-2);font-size:.79rem">' + t + "</small>"; };
  var cuerpo = '<div class="aviso aviso--err" id="m-err" hidden></div>' +
    '<div class="rejilla-2">' +
      '<div class="campo"><label for="m-nombre">Nombre *</label><input id="m-nombre" value="' + esc(p.nombre) + '"></div>' +
      '<div class="campo"><label for="m-email">Correo *</label><input id="m-email" type="email" value="' + esc(p.email) + '">' +
        (esYo ? ayuda("Es tu usuario para entrar. Si lo cambias, tendrás que volver a entrar con el nuevo.")
              : editando ? "" : ayuda("Ahí le llegará la invitación para crear su contraseña.")) +
      "</div>" +
    "</div>" +
    '<div class="rejilla-2">' +
      '<div class="campo"><label for="m-rol">Rol</label><select id="m-rol"' + (esYo ? " disabled" : "") + ">" +
        '<option value="miembro"' + (p.rol !== "admin" ? " selected" : "") + ">Miembro: solo lo suyo</option>" +
        '<option value="admin"' + (p.rol === "admin" ? " selected" : "") + ">Administrador: lo ve todo</option>" +
      "</select></div>" +
      '<div class="campo"><label for="m-pro">Ficha de profesional</label><select id="m-pro">' +
        '<option value="">— ninguna —</option>' +
        pros.map(function (x) {
          return '<option value="' + x.id + '"' + (String(x.id) === String(p.profesional_id) ? " selected" : "") + ">" +
                 esc(x.nombre) + " — " + esc(x.categoria) + "</option>";
        }).join("") +
      "</select>" + ayuda("Su agenda incluirá las citas donde figure como profesional.") + "</div>" +
    "</div>" +
    '<div class="campo" id="m-permisos-caja"><label>Puede entrar en</label>' +
      '<div class="multi" id="m-permisos">' + MODULOS_EQUIPO.map(function (k) {
        return '<label><input type="checkbox" value="' + k + '"' + (p.permisos.indexOf(k) >= 0 ? " checked" : "") + ">" +
               esc(MODULOS[k].titulo) + "</label>";
      }).join("") + "</div>" +
      ayuda("El Panel lo tiene siempre, con sus propios números. En cada pestaña verá solo lo que lleva él. " +
            "Gastos y Tareas los tiene siempre. Sin «Clientes» no ve nada de ningún cliente en ninguna parte, y " +
            "Solicitudes, Visitas, Presupuestos, Facturas, Certificados, Contabilidad y Tareas " +
            "no se le abren aunque estén marcados.") +
    "</div>" +
    // Qué proveedores ve: en Proveedores, en el desplegable de los gastos y
    // en el almacén. Sin marcar ninguno, no ve ninguno.
    '<div class="campo" id="m-prov-caja"><label>Proveedores que ve</label>' +
      ((cache.proveedores || []).length
        ? '<div class="multi" id="m-proveedores">' + cache.proveedores.map(function (x) {
            return '<label><input type="checkbox" value="' + x.id + '"' +
                   (susProv.indexOf(String(x.id)) >= 0 ? " checked" : "") + ">" + esc(x.nombre) + "</label>";
          }).join("") + "</div>"
        : '<p style="color:var(--muted-2);font-size:.85rem;margin:0">Todavía no hay proveedores.</p>') +
      ayuda("Solo ve y puede elegir los marcados. Si no marcas ninguno, no ve ninguno.") +
    "</div>" +
    '<p id="m-admin-nota" style="color:var(--muted);font-size:.88rem;margin:4px 0 12px" hidden>' +
      "El administrador entra en todo y lo ve todo, también Equipo.</p>" +
    (editando && !esYo
      ? '<div class="campo"><label for="m-activo">Acceso</label><select id="m-activo">' +
        '<option value="1"' + (p.activo ? " selected" : "") + ">Activo</option>" +
        '<option value="0"' + (!p.activo ? " selected" : "") + ">De baja: no puede entrar</option></select></div>"
      : "");

  modal(editando ? "Editar a " + p.nombre : "Nuevo miembro del equipo", cuerpo,
    '<button class="btn btn--fant" id="m-cancelar">Cancelar</button>' +
    '<button class="btn btn--amber" id="m-guardar">' + (editando ? "Guardar" : "Invitar") + "</button>", true);

  function pintarRol() {
    var admin = $("#m-rol").value === "admin";
    // style y no hidden: .campo lleva display:grid y taparía el atributo.
    $("#m-permisos-caja").style.display = admin ? "none" : "";
    $("#m-prov-caja").style.display = admin ? "none" : "";
    $("#m-admin-nota").hidden = !admin;
  }
  pintarRol();
  $("#m-rol").addEventListener("change", pintarRol);
  $("#m-cancelar").addEventListener("click", cerrarModal);
  $("#m-guardar").addEventListener("click", function () {
    var err = $("#m-err"), btn = this;
    var datos = {
      nombre: $("#m-nombre").value.trim(),
      email: $("#m-email").value.trim(),
      rol: $("#m-rol").value,
      profesional_id: $("#m-pro").value ? Number($("#m-pro").value) : null,
      permisos: $$("#m-permisos input:checked").map(function (i) { return i.value; }),
      proveedores: $$("#m-proveedores input:checked").map(function (i) { return Number(i.value); }),
      activo: $("#m-activo") ? $("#m-activo").value === "1" : true
    };
    if (!datos.nombre || !datos.email) { err.textContent = "Falta el nombre o el correo."; err.hidden = false; return; }
    var cambiaMiCorreo = esYo && datos.email.toLowerCase() !== String(p.email).toLowerCase();
    btn.disabled = true; btn.textContent = editando ? "Guardando…" : "Invitando…";
    api("/api/admin/equipo" + (editando ? "/" + p.id : ""), { metodo: editando ? "PUT" : "POST", datos: datos })
      .then(function (r) {
        invalidar(); cerrarModal();
        // Cambiar el propio correo cierra la sesión en el servidor.
        if (cambiaMiCorreo) { salir(true); avisoAcceso("Correo cambiado. Entra con el nuevo.", "ok"); return; }
        if (editando) avisar("Guardado");
        else resultadoInvitacion(r.miembro, r);
        ir("equipo");
      })
      .catch(function (e) {
        err.textContent = e.message; err.hidden = false;
        btn.disabled = false; btn.textContent = editando ? "Guardar" : "Invitar";
      });
  });
}

/* ── Campanita de notificaciones ──────────────────────────────────────── */
var avisosPend = { total: 0, items: [] };

/* "hace 5 min", "hace 2 h", "ayer"... Las fechas de SQLite van en UTC y sin
   zona; sin la Z el navegador las leería como hora local y saldrían dos
   horas desplazadas. */
function hace(s) {
  if (!s) return "";
  s = String(s);
  if (s.length <= 10) return fecha(s);
  var min = Math.round((Date.now() - new Date(s.replace(" ", "T") + "Z").getTime()) / 60000);
  if (isNaN(min)) return fecha(s);
  if (min < 1) return "ahora mismo";
  if (min < 60) return "hace " + min + " min";
  var h = Math.round(min / 60);
  if (h < 24) return "hace " + h + " h";
  var d = Math.round(h / 24);
  if (d === 1) return "ayer";
  if (d < 7) return "hace " + d + " días";
  return fecha(s);
}

function actualizarCampana() {
  if (!token) return;
  api("/api/admin/notificaciones").then(function (n) {
    avisosPend = n;
    var num = $("#campana-num");
    num.textContent = n.total > 99 ? "99+" : String(n.total);
    num.hidden = !n.total;
    $("#campana-btn").setAttribute("aria-label", n.total
      ? n.total + (n.total === 1 ? " notificación pendiente" : " notificaciones pendientes")
      : "Sin notificaciones pendientes");
    // El número también en la pestaña del navegador, para verlo sin tener
    // el panel delante.
    document.title = (n.total ? "(" + n.total + ") " : "") + "Panel de gestión · Loureiro Soluciones";
    if (!$("#campana-panel").hidden) pintarCampana();
  }).catch(function () {});
}

function pintarCampana() {
  var n = avisosPend, p = $("#campana-panel");
  p.innerHTML =
    '<div class="campana__cab">Pendiente de atender' +
      (n.total ? " <span>" + n.total + "</span>" : "") + "</div>" +
    (n.items.length
      ? n.items.map(function (it) {
          return '<button type="button" class="campana__item" data-noti="' + it.id +
                 '" data-tipo="' + esc(it.tipo) + '">' +
                 "<b>" + esc(it.titulo) + "</b><span>" + esc(it.detalle) + " · " +
                 esc(hace(it.fecha)) + "</span></button>";
        }).join("")
      : '<div class="campana__vacio">Todo atendido. No hay nada pendiente.</div>') +
    ((n.total > n.items.length) && puedeVer("solicitudes")
      ? '<button type="button" class="campana__todas">Ver todas las solicitudes</button>'
      : "");

  // Pinchar un aviso lleva a lo que avisa y lo abre: la solicitud con su
  // mensaje, el presupuesto que lleva días sin respuesta, el parte que ha
  // apuntado un miembro (que, abierto, deja de avisar) o la tarea pendiente.
  $$("[data-noti]", p).forEach(function (b) {
    b.addEventListener("click", function () {
      var id = b.dataset.noti;
      cerrarCampana();
      if (b.dataset.tipo === "presupuesto") {
        ir("presupuestos");
        return editarDocumento("presupuestos", id);
      }
      if (b.dataset.tipo === "tarea") {
        ir("tareas");
        return abrirTarea(Number(id));
      }
      if (b.dataset.tipo === "parte") {
        ir("tiempos");
        api("/api/admin/tiempos/" + id + "/visto", { metodo: "POST" })
          .then(function () { actualizarCampana(); return api("/api/admin/tiempos"); })
          .then(function (lista) {
            var f = lista.filter(function (x) { return String(x.id) === id; })[0];
            if (f) abrirFormulario("tiempos", f);
          }).catch(error);
        return;
      }
      ir("solicitudes");
      api("/api/admin/solicitudes").then(function (lista) {
        var f = lista.filter(function (x) { return String(x.id) === id; })[0];
        if (f) abrirFormulario("solicitudes", f);
      }).catch(error);
    });
  });
  var todas = p.querySelector(".campana__todas");
  if (todas) todas.addEventListener("click", function () { cerrarCampana(); ir("solicitudes"); });
}

function abrirCampana() {
  pintarCampana();
  $("#campana-panel").hidden = false;
  $("#campana-btn").setAttribute("aria-expanded", "true");
  actualizarCampana();
}
function cerrarCampana() {
  $("#campana-panel").hidden = true;
  $("#campana-btn").setAttribute("aria-expanded", "false");
}

$("#campana-btn").addEventListener("click", function (e) {
  e.stopPropagation();
  if ($("#campana-panel").hidden) abrirCampana(); else cerrarCampana();
});
document.addEventListener("click", function (e) {
  if (!$("#campana-panel").hidden && !$("#campana").contains(e.target)) cerrarCampana();
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") cerrarCampana();
});
document.addEventListener("visibilitychange", function () {
  if (!document.hidden) actualizarCampana();
});

/* ── Arranque ─────────────────────────────────────────────────────────── */
var relojCampana = null;
function arrancar(desdeLogin) {
  $("#login").hidden = true;
  $("#app").hidden = false;
  pintarVerComo();
  $("#sesion-email").textContent = YO
    ? (YO.nombre || YO.email) + (esAdmin() ? " · administrador" : "")
    : guardado("loureiro_email");
  invalidar();
  cargarEnlaceResenas();
  // Al entrar con la contraseña se abre siempre el Panel, aunque la URL traiga
  // la vista de la sesión anterior. Al recargar con la sesión viva sí se
  // respeta la vista en la que estabas.
  var h = vistaDeHash(), inicial = h.k;
  if (!desdeLogin) aplicarFiltroUrl(h);
  // Las etiquetas de IVA dependen de la configuración: se carga antes de pintar.
  cargarConfiguracion().then(function () {
    ir(!desdeLogin && MODULOS[inicial] ? inicial : "dashboard");
  });
  // La campanita se refresca al cambiar de vista (lo hace ir()), cada minuto
  // y al volver a la pestaña.
  if (!relojCampana) relojCampana = setInterval(actualizarCampana, 60000);
  resincronizarPush();
}

// Franja fija arriba mientras se ve el panel como otra persona: que no se
// olvide de quién es la sesión antes de tocar nada.
function pintarVerComo() {
  var f = $("#ver-como");
  if (!(YO && YO.suplantado_por)) { if (f) f.remove(); document.body.classList.remove("con-ver-como"); return; }
  if (!f) {
    f = document.createElement("div");
    f.id = "ver-como";
    f.className = "ver-como";
    document.body.insertBefore(f, document.body.firstChild);
  }
  f.innerHTML = svg(ico.ojo) + "<span>Estás viendo el panel como <b>" + esc(YO.nombre) + "</b>. " +
    "Lo que hagas aquí queda a su nombre.</span>" +
    '<button class="btn btn--sm" id="ver-como-salir">Salir</button>';
  document.body.classList.add("con-ver-como");
  $("#ver-como-salir").addEventListener("click", function () { salir(false); });
}

$("#btn-menu").addEventListener("click", function () { $("#lat").classList.toggle("is-open"); });

pedirSesion().then(function () {
  if (abrirEnlaceClave()) {
    // Viene de un correo de invitación o de recuperación: primero eso.
  } else if (token) {
    api("/api/admin/yo").then(function (u) { YO = u; arrancar(false); }).catch(function () { salir(true); });
  } else {
    api("/api/admin/estado").then(function (e) {
      if (!e.configurado) {
        var a = $("#login-aviso");
        a.className = "aviso aviso--err";
        a.textContent = "El panel aún no tiene contraseña configurada. Ejecuta scripts/set-admin-password.py en el servidor.";
        a.hidden = false;
      }
    }).catch(function () {});
  }
});
})();

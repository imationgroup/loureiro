/* ═══════════════════════════════════════════════════════════════════════
   Google Tag Manager, solo con permiso del visitante.

   Analytics guarda cookies, así que hasta que alguien pulsa «Aceptar» no se
   pide nada a Google. La decisión se recuerda un año y se puede cambiar
   desde «Cookies», en el pie. Si cambia lo que se mide, hay que revisar
   también el apartado 8 de /privacidad.html.

   No va en /admin/ ni en /firmar/: ahí hay datos de clientes.

   Abajo del todo, aparte y sin cookies, las visitas del blog que se ven en
   el panel (backend/app/blog.py).
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var GTM = "GTM-KTM3N5VB";
  var CLAVE = "loureiro_cookies";
  var CADUCA = 365 * 24 * 60 * 60 * 1000;

  var leer = function () {
    try {
      var d = JSON.parse(localStorage.getItem(CLAVE));
      return d && Date.now() - d.fecha < CADUCA ? d.valor : "";
    } catch (e) { return ""; }
  };
  var guardar = function (valor) {
    try { localStorage.setItem(CLAVE, JSON.stringify({ valor: valor, fecha: Date.now() })); } catch (e) {}
  };

  var cargado = false;
  var cargar = function () {
    if (cargado) return;
    cargado = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // Se pide permiso para estadísticas, no para publicidad.
    window.gtag("consent", "default", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied"
    });
    window.gtag("js", new Date());
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtm.js?id=" + GTM;
    document.head.appendChild(s);
  };

  // Al retirar el permiso se borran las cookies que dejó Analytics.
  var borrarCookies = function () {
    var dominio = location.hostname.replace(/^www\./, "");
    document.cookie.split(";").forEach(function (c) {
      var nombre = c.split("=")[0].trim();
      if (!/^_g(a|id|at)/.test(nombre)) return;
      var fin = "=; Max-Age=0; path=/";
      document.cookie = nombre + fin;
      document.cookie = nombre + fin + "; domain=." + dominio;
    });
  };

  // Quien llama o escribe no pasa por el formulario: se cuenta el clic. Solo
  // el de nuestro número; los «Compartir por WhatsApp» de las ofertas no son
  // contactos.
  document.addEventListener("click", function (e) {
    if (!cargado || !e.target.closest) return;
    var a = e.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href");
    if (/^tel:/.test(href)) window.gtag("event", "clic_telefono");
    else if (/^https:\/\/wa\.me\/\d/.test(href)) window.gtag("event", "clic_whatsapp");
  });

  var aviso = null;
  var cerrar = function () {
    if (aviso) aviso.remove();
    aviso = null;
    document.documentElement.style.removeProperty("--alto-cookies");
  };
  var medir = function () {
    // En el móvil el aviso ocupa todo el ancho: el botón de WhatsApp sube
    // por encima para que no quede tapado.
    if (aviso) document.documentElement.style.setProperty("--alto-cookies", aviso.offsetHeight + "px");
  };
  var decidir = function (valor) {
    var recargar = valor === "no" && cargado;
    guardar(valor);
    cerrar();
    if (valor === "si") { cargar(); return; }
    borrarCookies();
    // Lo que ya está en marcha no se puede descargar: se recarga sin ello.
    if (recargar) location.reload();
  };
  var preguntar = function () {
    if (aviso) return;
    aviso = document.createElement("section");
    aviso.className = "cookies";
    aviso.setAttribute("aria-label", "Aviso de cookies");
    aviso.innerHTML =
      '<p>¿Nos dejas usar cookies de Google Analytics para saber qué páginas se visitan y si se pulsan los botones de contacto? ' +
      'Si dices que no, la web funciona igual. <a href="/privacidad.html#cookies">Más información</a></p>' +
      '<div class="cookies__bot">' +
      '<button type="button" class="btn btn--sm" data-cookies="no">Rechazar</button>' +
      '<button type="button" class="btn btn--sm" data-cookies="si">Aceptar</button></div>';
    aviso.addEventListener("click", function (e) {
      var b = e.target.closest("[data-cookies]");
      if (b) decidir(b.getAttribute("data-cookies"));
    });
    document.body.appendChild(aviso);
    medir();
  };
  window.addEventListener("resize", medir);

  var enlaces = document.querySelector(".foot__bar p:last-child");
  if (enlaces) {
    var boton = document.createElement("button");
    boton.type = "button";
    boton.className = "foot__cookies";
    boton.textContent = "Cookies";
    boton.addEventListener("click", function () {
      preguntar();
      aviso.querySelector("button").focus();
    });
    enlaces.appendChild(document.createTextNode(" · "));
    enlaces.appendChild(boton);
  }

  var decision = leer();
  if (decision === "si") cargar();
  else if (decision !== "no") preguntar();
})();

/* ═══════════════════════════════════════════════════════════════════════
   Visitas del blog, para el panel. Va a nuestro servidor y solo suma uno a
   un total: sin cookies y sin nada que identifique a quien lee.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var ruta = location.pathname;
  if (!/^\/blog\/([a-z0-9-]+\/){1,2}[a-z0-9-]+\.html$/.test(ruta) || !window.fetch || navigator.webdriver) return;
  // Quien tiene el panel abierto en este navegador es de la casa: no cuenta.
  try { if (localStorage.getItem("loureiro_token")) return; } catch (e) {}

  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = (local ? "http://127.0.0.1:8005" : "https://api.loureirosoluciones.es") + "/api/blog/visita";

  var origen = (function () {
    var r = document.referrer, h = "";
    if (!r) return "directo";
    try { h = new URL(r).hostname.replace(/^www\./, ""); } catch (e) { return "otras"; }
    if (h === location.hostname.replace(/^www\./, "")) return "web";
    if (/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/.test(h)) return "ia";
    if (/(^|\.)google\.[a-z.]+$/.test(h) || /^com\.google\./.test(h)) return "google";
    if (/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|qwant\.com|search\.brave\.com)$/.test(h)) return "buscadores";
    if (/(^|\.)(facebook\.com|instagram\.com|t\.co|x\.com|twitter\.com|linkedin\.com|tiktok\.com|youtube\.com|pinterest\.[a-z.]+|whatsapp\.com|threads\.net)$/.test(h)) return "redes";
    return "otras";
  })();

  var hecho = {};
  var apuntar = function (evento) {
    if (hecho[evento]) return;
    hecho[evento] = true;
    // Texto plano y keepalive: sale aunque el clic se lleve a otra página.
    fetch(API, { method: "POST", keepalive: true, credentials: "omit",
                 body: JSON.stringify({ ruta: ruta, evento: evento, origen: origen }) }).catch(function () {});
  };

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href");
    if (/^tel:/.test(href)) apuntar("telefono");
    else if (/^https:\/\/wa\.me\/\d/.test(href)) apuntar("whatsapp");
    else if (/^\/?#contacto$/.test(href)) apuntar("presupuesto");
  });

  // Recargar la página no es otra visita.
  var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
  if (nav && nav.type === "reload") return;

  // Una pestaña abierta detrás cuenta cuando se mira.
  var empezar = function () {
    if (document.visibilityState === "hidden") return;
    document.removeEventListener("visibilitychange", empezar);
    apuntar("visita");
    // Leído: ha llegado a la llamada del final y lleva al menos 20 segundos.
    var fin = document.querySelector(".artcta");
    if (!fin || !window.IntersectionObserver) return;
    var llego = false, tiempo = false;
    var mirar = function () { if (llego && tiempo) apuntar("leido"); };
    setTimeout(function () { tiempo = true; mirar(); }, 20000);
    var ojo = new IntersectionObserver(function (v) {
      if (!v.some(function (x) { return x.isIntersecting; })) return;
      ojo.disconnect(); llego = true; mirar();
    });
    ojo.observe(fin);
  };
  document.addEventListener("visibilitychange", empezar);
  empezar();
})();

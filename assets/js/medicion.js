/* ═══════════════════════════════════════════════════════════════════════
   Google Tag Manager, solo con permiso del visitante.

   Analytics guarda cookies, así que hasta que alguien pulsa «Aceptar» no se
   pide nada a Google. La decisión se recuerda un año y se puede cambiar
   desde «Cookies», en el pie. Si cambia lo que se mide, hay que revisar
   también el apartado 8 de /privacidad.html.

   No va en /admin/ ni en /firmar/: ahí hay datos de clientes.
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

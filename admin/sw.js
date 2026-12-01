/* Service worker del panel: solo para los recordatorios de la agenda.
   No guarda nada en caché (el panel siempre va contra el servidor): recibe la
   notificación push, la enseña y, al tocarla, abre la agenda. */

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { cuerpo: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Loureiro", {
    body: d.cuerpo || "",
    icon: "/admin/icono-192.png",
    badge: "/admin/insignia-96.png",
    lang: "es",
    // Un aviso nuevo de la misma cita sustituye al anterior, y vuelve a sonar.
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || "/admin/" }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || "/admin/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (ventanas) {
    for (var i = 0; i < ventanas.length; i++) {
      var v = ventanas[i];
      if (v.url.indexOf("/admin/") >= 0 && "focus" in v) {
        return v.focus().then(function (w) {
          return w && w.navigate ? w.navigate(url).catch(function () {}) : null;
        });
      }
    }
    return self.clients.openWindow(url);
  }));
});

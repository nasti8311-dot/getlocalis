const CACHE_NAME = "fiiviu-shell-v2";
const SHELL = ["/", "/manifest.json", "/icons/icon-192.svg", "/icons/icon-512.svg"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) {}
  const title = String(payload.title || "Neue Buchung bei FiiViu");
  event.waitUntil(self.registration.showNotification(title, {
    body: String(payload.body || "Du hast eine neue Buchung erhalten."),
    icon: "/icons/icon-192.svg",
    badge: "/icons/icon-192.svg",
    tag: "fiiviu-booking-" + String(payload.bookingId || Date.now()),
    data: { url: String(payload.url || "/provider.html") },
    renotify: true
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = String(event.notification.data && event.notification.data.url || "/provider.html");
  const safeTarget = target.startsWith("/") && !target.startsWith("//") ? target : "/provider.html";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(windowClients => {
    for (const client of windowClients) {
      if (new URL(client.url).origin === self.location.origin) return client.navigate(safeTarget).then(() => client.focus());
    }
    return clients.openWindow(safeTarget);
  }));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith(
    fetch(request).then(response => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      return response;
    }).catch(() => caches.match(request).then(cached => cached || caches.match("/")))
  );
});
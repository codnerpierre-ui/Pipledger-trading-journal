// PipLedger service worker: makes the site installable as an app, shows a friendly page
// when the phone is offline, and delivers price alerts and notices (prop rules, news on
// open trades). Pushes arrive empty; the details come from the server.
const OFFLINE = "/offline.html";
const CACHE = "pl-offline-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Pages always come from the network (journal data must be live); only when there is
// no connection at all does the app show the offline page instead of the browser's error.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(OFFLINE)) || Response.error()));
});

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let alerts = [];
    try {
      const res = await fetch("/api/alerts/feed?peek=1", { credentials: "same-origin", cache: "no-store" });
      if (res.ok) alerts = (await res.json()).alerts || [];
    } catch (e) {}
    if (alerts.length === 0) {
      await self.registration.showNotification("PipLedger", { body: "You have a new alert.", icon: "/icon-192.png", badge: "/icon-192.png", tag: "pl-alert" });
      return;
    }
    for (const a of alerts.slice(0, 3)) {
      await self.registration.showNotification(a.title, {
        body: a.note || (a.symbol ? "Price alert" : ""),
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: "pl-alert-" + a.id,
        data: { url: a.url || "/chart?symbol=" + encodeURIComponent(a.symbol) },
      });
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/watchlist";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if ("focus" in c) { await c.focus(); if ("navigate" in c) await c.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});

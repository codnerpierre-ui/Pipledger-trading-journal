// PipLedger service worker: price alerts and notices (prop rules, news on open trades).
// Pushes arrive empty; the details come from the server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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

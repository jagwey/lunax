/* Lunax Service Worker - push notifications and narrow offline shell fallback.
 *
 * Intentionally avoids caching application JS/CSS bundles in normal operation so
 * self-hosted updates always serve fresh assets. Only "/" and i18n JSON files are
 * stored as a narrow network-first fallback when the server is temporarily unreachable
 * (offline, 502, 503, 504, 520-530).
 */
const KHO = "lunax-shell-v1";
const SAN_SANG = [
  "/",
  "/static/i18n/tr.json",
  "/static/i18n/vi.json",
  "/static/i18n/en.json",
  "/brand-logo",
  "/static/mascot/portrait.png",
];
const tam = (s) => s === 502 || s === 503 || s === 504 || (s >= 520 && s <= 530);

function khoaKhung(req) {
  if (req.method !== "GET") return "";
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return "";
  if (req.mode === "navigate" && u.pathname === "/") return u.origin + "/";
  if (/^\/static\/i18n\/[a-z]{2,3}\.json$/.test(u.pathname)) return u.origin + u.pathname;
  if (u.pathname === "/brand-logo" || u.pathname === "/static/mascot/portrait.png") return u.origin + u.pathname;
  return "";
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    try {
      const kho = await caches.open(KHO);
      await Promise.allSettled(SAN_SANG.map(async (url) => {
        const r = await fetch(new Request(url, { cache: "no-cache" }));
        if (r && r.ok && !r.redirected) await kho.put(self.location.origin + url, r.clone());
      }));
    } catch (err) {}
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) {
    if ((k.indexOf("rei-khung-") === 0 || k.indexOf("lunax-shell-") === 0) && k !== KHO) {
      await caches.delete(k);
    }
  }
  await self.clients.claim();
})()));

self.addEventListener("fetch", (event) => {
  const khoa = khoaKhung(event.request);
  if (!khoa) return;
  event.respondWith((async () => {
    try {
      const r = await fetch(event.request);
      if (r.ok && !r.redirected) {
        const kho = await caches.open(KHO);
        await kho.put(khoa, r.clone()).catch(() => {});
        return r;
      }
      if (tam(r.status)) { const cu = await caches.match(khoa); if (cu) return cu; }
      return r;
    } catch (loi) {
      const cu = await caches.match(khoa);
      if (cu) return cu;
      throw loi;
    }
  })());
});

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: (event.data && event.data.text()) || "" }; }
  const title = d.title || "Lunax";
  const opts = {
    body: d.body || "",
    icon: "/static/icon-192.png",
    badge: "/static/icon-192.png",
    tag: d.tag || "lunax",
    data: { url: d.url || "/" },
    renotify: true,
  };
  event.waitUntil((async () => {
    if (d.quiet_if_visible) {
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (list.some((c) => c.visibilityState === "visible" && c.focused)) return;
    }
    await self.registration.showNotification(title, opts);
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of list) {
      if (c.url && new URL(c.url).origin === self.location.origin) {
        try { c.postMessage({ type: "lunax-open-inbox", url: url }); } catch (e) {}
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});

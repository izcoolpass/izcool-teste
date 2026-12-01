/*
 * izcool pass service worker (D92). Its jobs: when a page cannot load, show offline.html; show Web Push notices (D150, below).
 *
 * It NEVER stores a page that was loaded signed in, an API answer, a photo or a logo. The cache
 * holds only offline.html, offline.css, offline.js and the three brand images the page shows (static files with
 * no data, fetched without cookies). The member's carteirinha salva (D93) lives in the page's own storage, written by the
 * card screen and erased at sign-in; it never holds a photo or a CPF. Bump VERSION to replace the cache.
 */
const VERSION = "4";
const CACHE = `izcool-offline-v${VERSION}`;
const OFFLINE_FILES = ["/offline.html", "/offline.css", "/offline.js", "/brand/izcool-pass-logo.svg", "/brand/izcool-pass-logo-negativo.svg", "/brand/zeca.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(OFFLINE_FILES.map((url) => new Request(url, { credentials: "omit", cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const fromCache = (path) => caches.match(path).then((r) => r || Response.error());

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: always the network. Only when it fails, the stored offline page.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => fromCache("/offline.html")));
    return;
  }
  // The offline page's own files. Nothing else is ever answered from the cache.
  if (OFFLINE_FILES.includes(url.pathname) && url.pathname !== "/offline.html") {
    event.respondWith(fetch(request).catch(() => fromCache(url.pathname)));
  }
});

/*
 * D150 — Web Push. The payload is { title, body, url, sid, sig } written by the server: the store and offer title and an internal
 * link, never a member name or CPF. The worker stores nothing; it only shows the notice and opens the link.
 * D155: sid (send id) and sig (server signature) are echoed to /api/push/signal as "displayed" and "clicked": counted per send,
 * never tied to a person, no cookie. Failures are swallowed.
 */
const FALLBACK_URL = "/avisos";
// Same rule as the inbox deep link: an internal path only ("/x", never "//host").
const internalPath = (value) => (typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : FALLBACK_URL);

const signal = (sid, sig, kind) => {
  if (typeof sid !== "string" || typeof sig !== "string") return Promise.resolve();
  return fetch("/api/push/signal", {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sid, sig, signal: kind }),
    keepalive: true,
  }).catch(() => undefined);
};

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "izcool pass";
  const body = typeof data.body === "string" ? data.body : "";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/monochrome-512.png",
      data: { url: internalPath(data.url), sid: data.sid, sig: data.sig },
    }).then(() => signal(data.sid, data.sig, "displayed")).catch(() => undefined),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const info = event.notification.data || {};
  const counted = signal(info.sid, info.sig, "clicked");
  const target = new URL(internalPath(event.notification.data && event.notification.data.url), self.location.origin);
  event.waitUntil(
    counted.then(() => self.clients.matchAll({ type: "window", includeUncontrolled: true })).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) return open.focus().then(() => ("navigate" in open ? open.navigate(target.href) : undefined));
      return self.clients.openWindow(target.href);
    }),
  );
});

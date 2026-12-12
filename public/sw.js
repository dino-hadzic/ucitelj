// Učitelj service worker: lets Chrome install the app and shows a helpful page when the computer
// running Učitelj can't be reached. Pages and API calls always come from the network.
const CACHE = "ucitelj-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, "/icon-192.png"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  // 502/504: the launcher's phone gateway is up but the app behind it is not.
  const offline = (res) => caches.match(OFFLINE).then((page) => page || res || Response.error());
  e.respondWith(
    fetch(e.request)
      .then((res) => (res.status === 502 || res.status === 504 ? offline(res) : res))
      .catch(() => offline()),
  );
});

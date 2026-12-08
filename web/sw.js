// Minimal pass-through Service Worker so Android Chrome enables PWA installation
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {
  // Always use live network for camera inference and UI assets
});

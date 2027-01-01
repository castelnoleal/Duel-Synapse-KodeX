/* kodex.meiocg.org · retired service worker (Jan 2027).
   The site-wide worker used to keep copies of the card search page at "/". The search now lives at /web/ and the
   home page at "/", and neither needs an offline copy, so this version only cleans up: it deletes the caches the
   old worker made and unregisters itself. Pages are then loaded straight from the site again.
   The KodeX app (/app/) and the Duel Synapse Arena (/duel/) have their own workers; they are not touched. */
const OLD_CACHES = /^meiocg-kodex-v\d+$/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => OLD_CACHES.test(k)).map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});

// No fetch handler: every request goes to the network as if no worker were installed.

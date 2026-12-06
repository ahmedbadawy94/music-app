// Offline shell for the music app. The library itself lives in IndexedDB on the
// device, so it is already available offline; this caches the page, the script,
// the styles and the icons so the app opens with no network at all.
//
// Every deploy must change CACHE below. Assets are fetched network-first so a
// new build reaches phones that already installed the app, with the cache kept
// only as the offline fallback.
const CACHE = 'musiqa-shell-v4';
const SHELL = [
    './',
    './index.html',
    './app.js',
    './app.css',
    './lock.js',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/apple-touch-icon-180.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    const networkFirst = (fallbackKey) =>
        fetch(request, { cache: 'no-cache' })
            .then((response) => {
                const copy = response.clone();
                caches.open(CACHE).then((cache) => cache.put(fallbackKey || request, copy));
                return response;
            })
            .catch(() => caches.match(fallbackKey || request));

    if (request.mode === 'navigate') {
        event.respondWith(networkFirst('./index.html'));
        return;
    }

    event.respondWith(networkFirst(null));
});

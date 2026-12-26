/**
 * Service worker - makes the app installable and opens it without network
 *
 * - /api/* is never cached here: the app itself keeps the last state and unsent entries (see store.ts)
 * - Pages: network first, cached copy as fallback when offline
 * - Hashed assets and icons: cache first
 */
const CACHE = 'traxx-v2';
const SHELL = [
    '/manifest.webmanifest',
    '/favicon.svg',
    '/icons/icon-192.png',
    '/fonts/inter-latin.woff2',
    '/fonts/inter-latin-ext.woff2',
];

/**
 * Saves the page together with the hashed JS and CSS it links to,
 * so the app opens offline right after the first visit and after every update
 */
async function savePage(response) {
    const html = await response.clone().text();
    const assets = [...new Set(html.match(/\/assets\/[^"']+/g))];
    const cache = await caches.open(CACHE);
    const missing = [];
    for (const asset of assets) {
        if (!(await cache.match(asset))) missing.push(asset);
    }
    // The page comes last: a saved page always has its assets
    for (const asset of missing) {
        const file = await fetch(asset);
        if (!isAsset(file)) throw new Error(`Not available: ${asset}`);
        await cache.put(asset, file);
    }
    await cache.put('/', response);
}

/**
 * A file that is really there: during a deployment the server may answer a missing asset
 * with the page itself, and that must never be kept as a script or stylesheet
 */
function isAsset(response) {
    return response.ok && !(response.headers.get('content-type') ?? '').includes('text/html');
}

async function install() {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    const page = await fetch('/', { cache: 'no-cache' });
    if (!page.ok) throw new Error('Page not available');
    await savePage(page);
}

self.addEventListener('install', (event) => {
    event.waitUntil(install());
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== location.origin) return;
    if (url.pathname.startsWith('/api/')) return;

    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response.ok && !response.redirected && url.pathname === '/') {
                        event.waitUntil(savePage(response.clone()).catch(() => {}));
                    }
                    return response;
                })
                .catch(() => caches.match('/')),
        );
        return;
    }

    event.respondWith(
        caches.match(request).then(
            (cached) =>
                cached ||
                fetch(request).then((response) => {
                    if (isAsset(response)) {
                        const copy = response.clone();
                        caches.open(CACHE).then((cache) => cache.put(request, copy));
                    }
                    return response;
                }),
        ),
    );
});

/* Reminders: the worker in cron/ sends { title, body } */

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data?.json() ?? {};
    } catch {
        // Not ours: still has to show something, the system demands it
    }
    event.waitUntil(
        self.registration.showNotification(data.title || 'TRÄXX', {
            body: data.body || '',
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
        }),
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
            const open = windows.find((client) => 'focus' in client);
            return open ? open.focus() : self.clients.openWindow('/');
        }),
    );
});

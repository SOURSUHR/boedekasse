/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { build, files, version } from '$service-worker';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `bk-${version}`;
const SHELL = '/';
const ASSETS = [...build, ...files, SHELL];

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((c) => c.addAll(ASSETS))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== sw.location.origin) return;
	// API og PocketBase-dashboard går altid direkte til serveren
	if (url.pathname.startsWith('/api') || url.pathname.startsWith('/_/')) return;

	// Sidenavigation: prøv netværket, fald tilbage til den cachede app-skal (offline)
	if (req.mode === 'navigate') {
		event.respondWith(fetch(req).catch(async () => (await caches.match(SHELL)) ?? Response.error()));
		return;
	}

	// Byggede filer og ikoner: cache først
	if (ASSETS.includes(url.pathname)) {
		event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
	}
});

// ------------------------------------------------------------ push-notifikationer
type PushData = { title?: string; body?: string; url?: string; tag?: string };

sw.addEventListener('push', (event) => {
	let data: PushData = {};
	try {
		data = event.data?.json() ?? {};
	} catch {
		data = { body: event.data?.text() };
	}
	event.waitUntil(
		sw.registration.showNotification(data.title || 'Bødekassen', {
			body: data.body || '',
			icon: '/icon-192.png',
			badge: '/icon-192.png',
			tag: data.tag,
			data: { url: data.url || '/' },
			lang: 'da'
		})
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = new URL((event.notification.data?.url as string) || '/', sw.location.origin).href;
	event.waitUntil(
		sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (wins) => {
			for (const w of wins) {
				if (new URL(w.url).origin === sw.location.origin) {
					await w.focus();
					return 'navigate' in w ? (w as WindowClient).navigate(url) : undefined;
				}
			}
			return sw.clients.openWindow(url);
		})
	);
});

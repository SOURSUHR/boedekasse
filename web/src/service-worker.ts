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
	let parseError = '';
	try {
		data = event.data?.json() ?? {};
	} catch (err) {
		parseError = `json: ${String(err)}`;
		try {
			data = { body: event.data?.text() };
		} catch {
			/* ingen data */
		}
	}
	event.waitUntil(
		(async () => {
			let shown = false;
			let error = parseError;
			try {
				await sw.registration.showNotification(data.title || 'Bødekassen', {
					body: data.body || '',
					icon: '/icon-192.png',
					badge: '/icon-192.png',
					tag: data.tag,
					data: { url: data.url || '/' },
					lang: 'da'
				});
				shown = true;
			} catch (err) {
				error = [error, `show: ${String(err)}`].filter(Boolean).join(' | ');
				// prøv igen helt uden ekstra valgmuligheder
				try {
					await sw.registration.showNotification(data.title || 'Bødekassen', { body: data.body || '' });
					shown = true;
				} catch (err2) {
					error += ` | show2: ${String(err2)}`;
				}
			}
			// Kvittering til serveren, så vi kan se i loggen at push er nået frem
			let visible = -1;
			try {
				visible = (await sw.registration.getNotifications()).length;
			} catch {
				/* ikke understøttet */
			}
			try {
				await fetch('/api/bk/push/ack', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						tag: data.tag || '',
						shown,
						error,
						permission: typeof Notification !== 'undefined' ? Notification.permission : 'n/a',
						visible
					})
				});
			} catch {
				/* offline – ligegyldigt */
			}
		})()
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

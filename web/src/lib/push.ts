import { pb } from './pb';

// Web Push i browseren. Serveren (pocketbase/server/push.go) sender notifikationerne.

export type PushPref = 'fines' | 'payments' | 'monthly' | 'reminders' | 'comments' | 'suggestions';

export const pushPrefLabels: Record<PushPref, { label: string; hint: string }> = {
	fines: { label: 'Nye bøder', hint: 'Når du får en bøde' },
	payments: { label: 'Indbetalinger', hint: 'Når en indbetaling er registreret' },
	monthly: { label: 'Sæsonbidrag', hint: 'Når det månedlige sæsonbidrag tilføjes' },
	reminders: { label: 'Ugentlig påmindelse', hint: 'Søndag kl. 18, hvis du skylder penge' },
	comments: { label: 'Kommentarer', hint: 'Når nogen kommenterer en af dine bøder' },
	suggestions: { label: 'Bødeforslag', hint: 'Når dit forslag er behandlet (admin: når der kommer nye forslag)' }
};

export function isIOS() {
	const ua = navigator.userAgent;
	return /iphone|ipad|ipod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function isStandalone() {
	return (
		window.matchMedia('(display-mode: standalone)').matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

export function isSupported() {
	return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function getConfig() {
	return pb.send<{ enabled: boolean; publicKey: string }>('/api/bk/push/config', {});
}

export async function currentSubscription() {
	if (!isSupported()) return null;
	const reg = await navigator.serviceWorker.getRegistration();
	return (await reg?.pushManager.getSubscription()) ?? null;
}

function urlBase64ToUint8Array(base64: string) {
	const padding = '='.repeat((4 - (base64.length % 4)) % 4);
	const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// Skal kaldes direkte fra et tryk (iOS kræver en brugerhandling)
export async function enablePush(publicKey: string) {
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') {
		throw new Error(
			permission === 'denied'
				? 'Notifikationer er blokeret. Slå dem til for Bødekassen i telefonens indstillinger.'
				: 'Du skal tillade notifikationer for at få dem.'
		);
	}
	const reg = await navigator.serviceWorker.ready;
	let sub = await reg.pushManager.getSubscription();
	if (!sub) {
		try {
			sub = await reg.pushManager.subscribe({
				userVisibleOnly: true,
				applicationServerKey: urlBase64ToUint8Array(publicKey)
			});
		} catch (err) {
			throw new Error(`Telefonen kunne ikke slå notifikationer til (${err instanceof Error ? err.message : err}).`);
		}
	}
	await pb.send('/api/bk/push/subscribe', { method: 'POST', body: sub.toJSON() });
	return sub;
}

export async function disablePush() {
	const sub = await currentSubscription();
	if (!sub) return;
	await pb.send('/api/bk/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
	await sub.unsubscribe();
}

// Holder serveren opdateret, hvis browseren har fornyet abonnementet
export async function syncSubscription() {
	const sub = await currentSubscription();
	if (sub && Notification.permission === 'granted') {
		await pb.send('/api/bk/push/subscribe', { method: 'POST', body: sub.toJSON() }).catch(() => {});
	}
}

export async function sendTest() {
	return pb.send<{ sent: number }>('/api/bk/push/test', { method: 'POST' });
}

// Samlet status for denne enhed (bruges af Min profil og popuppen ved login)
// unsupported: browseren kan ikke push · ios-install: iPhone skal have appen på hjemmeskærmen
// off: serveren har ikke push sat op · ready: kan slås til · on: slået til på denne enhed
export type PushStatus = 'unsupported' | 'ios-install' | 'off' | 'ready' | 'on';

export async function detectPush(): Promise<{ status: PushStatus; publicKey: string; blocked: boolean }> {
	if (!isSupported()) {
		return { status: isIOS() && !isStandalone() ? 'ios-install' : 'unsupported', publicKey: '', blocked: false };
	}
	let publicKey = '';
	try {
		const cfg = await getConfig();
		if (!cfg.enabled) return { status: 'off', publicKey: '', blocked: false };
		publicKey = cfg.publicKey;
	} catch {
		return { status: 'off', publicKey: '', blocked: false };
	}
	const blocked = Notification.permission === 'denied';
	const sub = await currentSubscription();
	const status: PushStatus = sub && Notification.permission === 'granted' ? 'on' : 'ready';
	if (status === 'on') syncSubscription();
	return { status, publicKey, blocked };
}

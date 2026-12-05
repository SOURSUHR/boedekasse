<script lang="ts">
	import { onMount } from 'svelte';
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import { errorMessage } from '$lib/format';
	import {
		isSupported,
		isIOS,
		isStandalone,
		getConfig,
		currentSubscription,
		enablePush,
		disablePush,
		syncSubscription,
		sendTest,
		pushPrefLabels,
		type PushPref
	} from '$lib/push';

	// unsupported: browseren kan ikke push · ios-install: iPhone skal have appen på hjemmeskærmen
	// off: serveren har ikke push sat op · ready: kan slås til · on: slået til på denne enhed
	let status = $state<'loading' | 'unsupported' | 'ios-install' | 'off' | 'ready' | 'on'>('loading');
	let blocked = $state(false);
	let publicKey = '';
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	const prefKeys = Object.keys(pushPrefLabels) as PushPref[];
	let prefs = $state<Record<PushPref, boolean>>({ fines: true, payments: true, monthly: true, reminders: true });

	onMount(async () => {
		const saved = (auth.user?.push_prefs ?? {}) as Partial<Record<PushPref, boolean>>;
		for (const k of prefKeys) prefs[k] = saved[k] !== false;

		if (!isSupported()) {
			status = isIOS() && !isStandalone() ? 'ios-install' : 'unsupported';
			return;
		}
		try {
			const cfg = await getConfig();
			if (!cfg.enabled) return (status = 'off');
			publicKey = cfg.publicKey;
		} catch {
			return (status = 'off');
		}
		blocked = Notification.permission === 'denied';
		const sub = await currentSubscription();
		status = sub && Notification.permission === 'granted' ? 'on' : 'ready';
		if (status === 'on') syncSubscription();
	});

	async function turnOn() {
		msg = null;
		busy = true;
		try {
			await enablePush(publicKey);
			status = 'on';
			msg = { ok: true, text: 'Notifikationer er slået til på denne enhed.' };
		} catch (err) {
			blocked = Notification.permission === 'denied';
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function turnOff() {
		msg = null;
		busy = true;
		try {
			await disablePush();
			status = 'ready';
			msg = { ok: true, text: 'Notifikationer er slået fra på denne enhed.' };
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function test() {
		msg = null;
		busy = true;
		try {
			await sendTest();
			msg = { ok: true, text: 'Testnotifikation sendt – den dukker op om et øjeblik.' };
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function savePref(key: PushPref) {
		msg = null;
		try {
			await pb.collection('users').update(auth.user!.id, { push_prefs: { ...prefs } });
			await auth.refresh();
		} catch (err) {
			prefs[key] = !prefs[key];
			msg = { ok: false, text: errorMessage(err) };
		}
	}
</script>

<section class="card">
	<h2>Notifikationer</h2>

	{#if status === 'loading'}
		<p class="small muted">Henter…</p>
	{:else if status === 'ios-install'}
		<p class="small">
			På iPhone virker notifikationer kun, når Bødekassen er lagt på hjemmeskærmen: Åbn siden i <b>Safari</b>, tryk på
			<b>Del</b> og vælg <b>Føj til hjemmeskærm</b>. Åbn så appen fra ikonet og kom tilbage hertil.
		</p>
	{:else if status === 'unsupported'}
		<p class="small muted">Denne browser understøtter ikke notifikationer. Prøv Chrome på Android eller Safari på iPhone (iOS 16.4 eller nyere).</p>
	{:else if status === 'off'}
		<p class="small muted">Notifikationer er ikke sat op på serveren endnu.</p>
	{:else}
		<p class="small muted">
			{status === 'on' ? 'Slået til på denne enhed.' : 'Få besked på telefonen, når der sker noget i bødekassen.'}
		</p>
		{#if blocked && status !== 'on'}
			<div class="alert error">
				Notifikationer er blokeret for Bødekassen. Slå dem til i telefonens indstillinger (på iPhone: Indstillinger →
				Notifikationer → Bødekassen) og prøv igen.
			</div>
		{/if}
		<div class="actions">
			{#if status === 'on'}
				<button class="btn secondary" disabled={busy} onclick={test}>Send testnotifikation</button>
				<button class="btn secondary" disabled={busy} onclick={turnOff}>Slå fra</button>
			{:else}
				<button class="btn" disabled={busy} onclick={turnOn}>🔔 Slå notifikationer til</button>
			{/if}
		</div>
	{/if}

	{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}

	{#if status === 'on' || status === 'ready'}
		<h3 class="sub">Hvad vil du have besked om?</h3>
		<div class="prefs">
			{#each prefKeys as key (key)}
				<label class="pref">
					<input type="checkbox" bind:checked={prefs[key]} onchange={() => savePref(key)} />
					<span>
						<strong>{pushPrefLabels[key].label}</strong>
						<span class="small muted">{pushPrefLabels[key].hint}</span>
					</span>
				</label>
			{/each}
		</div>
		<p class="small muted">Valgene gælder alle dine enheder.</p>
	{/if}
</section>

<style>
	.actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin: 0.5rem 0;
	}
	.sub {
		margin-top: 1rem;
		font-size: 1rem;
	}
	.prefs {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin: 0.5rem 0;
	}
	.pref {
		display: flex;
		flex-direction: row;
		align-items: flex-start;
		font-weight: 400;
		gap: 0.6rem;
		cursor: pointer;
	}
	.pref input {
		margin-top: 0.2rem;
		width: auto;
	}
	.pref > span {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}
</style>

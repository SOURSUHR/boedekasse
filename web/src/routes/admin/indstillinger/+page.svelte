<script lang="ts">
	import { pb } from '$lib/pb';
	import { settings } from '$lib/settings.svelte';
	import { errorMessage } from '$lib/format';
	import PayMobilePay from '$lib/PayMobilePay.svelte';

	let url = $state('');
	let name = $state('');
	let code = $state('');
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	let reminderOn = $state(true);
	let reminderMin = $state(100);
	let pushMsg = $state<{ ok: boolean; text: string } | null>(null);

	$effect(() => {
		settings.load(true).then(() => {
			url = settings.value?.mobilepay_url ?? '';
			name = settings.value?.mobilepay_name ?? '';
			code = settings.value?.mobilepay_code ?? '';
			reminderOn = settings.value?.push_reminder_enabled ?? true;
			reminderMin = settings.value?.push_reminder_min ?? 100;
		});
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		if (!settings.value) return (msg = { ok: false, text: 'Indstillingerne findes ikke i databasen.' });
		try {
			await pb.collection('settings').update(settings.value.id, {
				mobilepay_url: url.trim(),
				mobilepay_name: name.trim(),
				mobilepay_code: code.trim()
			});
			await settings.load(true);
			msg = { ok: true, text: 'Gemt.' };
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		}
	}

	let sending = $state(false);
	async function sendRemindersNow() {
		if (!confirm(`Send en påmindelse nu til alle, der skylder mindst ${reminderMin} kr. og har notifikationer slået til?`)) return;
		pushMsg = null;
		sending = true;
		try {
			const r = await pb.send<{ players: number; devices: number }>('/api/bk/push/reminders', { method: 'POST' });
			pushMsg = { ok: true, text: `Sendt: ${r.players} spillere skylder mindst ${reminderMin} kr., ${r.devices} enheder fik besked.` };
		} catch (err) {
			pushMsg = { ok: false, text: errorMessage(err) };
		} finally {
			sending = false;
		}
	}

	async function savePush(e: SubmitEvent) {
		e.preventDefault();
		pushMsg = null;
		if (!settings.value) return (pushMsg = { ok: false, text: 'Indstillingerne findes ikke i databasen.' });
		try {
			await pb.collection('settings').update(settings.value.id, {
				push_reminder_enabled: reminderOn,
				push_reminder_min: Math.max(1, Math.round(reminderMin || 0))
			});
			await settings.load(true);
			pushMsg = { ok: true, text: 'Gemt.' };
		} catch (err) {
			pushMsg = { ok: false, text: errorMessage(err) };
		}
	}
</script>

<div class="grid cols-2">
	<section class="card">
		<h2>MobilePay Box</h2>
		<p class="small muted">
			Spillerne får en knap, der åbner MobilePay direkte på jeres Box. Linket er det, der ligger i Boxens QR-kode
			(fx <code>https://qr.mobilepay.dk/box/…/pay-in</code>).
		</p>
		<form class="stack" onsubmit={submit}>
			<label>Link til MobilePay Box <input type="url" bind:value={url} placeholder="https://qr.mobilepay.dk/box/…/pay-in" /></label>
			<div class="row two">
				<label>Navn på Box <input bind:value={name} /></label>
				<label>Box-kode <input bind:value={code} /></label>
			</div>
			{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
			<button class="btn">Gem</button>
		</form>
	</section>

	<section class="card">
		<h2>Forhåndsvisning</h2>
		<p class="small muted">Sådan ser betalingsknappen ud for en spiller, der skylder 150 kr.</p>
		<PayMobilePay amount={150} />
		<p class="small muted note">
			Indbetalinger i MobilePay Box skal stadig registreres under <a href="/admin/indbetalinger">Indbetalinger</a>,
			så saldoen opdateres.
		</p>
	</section>

	<section class="card">
		<h2>Påmindelser</h2>
		<p class="small muted">
			Hver søndag kl. 18 får spillere, der skylder mindst beløbet herunder, en push-notifikation om at betale. Det kræver,
			at spilleren har slået notifikationer til under <a href="/profil">Min profil</a> og ikke har fravalgt påmindelser.
		</p>
		<form class="stack" onsubmit={savePush}>
			<label class="check"><input type="checkbox" bind:checked={reminderOn} /> Send ugentlig påmindelse</label>
			<label>Når saldoen er mindst (kr.) <input type="number" min="1" step="1" bind:value={reminderMin} disabled={!reminderOn} /></label>
			{#if pushMsg}<div class="alert {pushMsg.ok ? 'success' : 'error'}">{pushMsg.text}</div>{/if}
			<div class="btnrow">
				<button class="btn">Gem</button>
				<button type="button" class="btn secondary" disabled={sending} onclick={sendRemindersNow}>Send påmindelse nu</button>
			</div>
		</form>
	</section>
</div>

<style>
	.two {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
	}
	.btnrow {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.check {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
	}
	.check input {
		width: auto;
	}
	.note {
		margin-top: 1rem;
	}
	code {
		font-size: 0.8rem;
		word-break: break-all;
	}
</style>

<script lang="ts">
	import { pb } from '$lib/pb';
	import { settings } from '$lib/settings.svelte';
	import { errorMessage } from '$lib/format';
	import PayMobilePay from '$lib/PayMobilePay.svelte';

	let url = $state('');
	let name = $state('');
	let code = $state('');
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	$effect(() => {
		settings.load(true).then(() => {
			url = settings.value?.mobilepay_url ?? '';
			name = settings.value?.mobilepay_name ?? '';
			code = settings.value?.mobilepay_code ?? '';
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
</div>

<style>
	.two {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
	}
	.note {
		margin-top: 1rem;
	}
	code {
		font-size: 0.8rem;
		word-break: break-all;
	}
</style>

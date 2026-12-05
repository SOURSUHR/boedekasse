<script lang="ts">
	import QRCode from 'qrcode';
	import { settings } from './settings.svelte';
	import { auth } from './auth.svelte';
	import { formatKr } from './format';

	// Knap/QR der åbner MobilePay direkte på holdets MobilePay Box.
	let { amount }: { amount: number } = $props();

	let qr = $state('');
	let copied = $state(false);

	$effect(() => {
		settings.load();
	});

	const s = $derived(settings.value);
	const message = $derived(`Bøder ${auth.user?.name ?? ''}`.trim());

	// MobilePay Box-links (qr.mobilepay.dk/box/…/pay-in) tager ?amount= i øre og
	// ?message=, som sendes videre til MobilePay-appen, så beløb og besked er udfyldt.
	const payUrl = $derived.by(() => {
		if (!s?.mobilepay_url) return '';
		try {
			const u = new URL(s.mobilepay_url);
			if (!/\/box\/[^/]+\/pay-in\/?$/.test(u.pathname)) return s.mobilepay_url;
			u.searchParams.set('amount', String(Math.round(amount * 100)));
			u.searchParams.set('message', message);
			return u.toString();
		} catch {
			return s.mobilepay_url;
		}
	});
	const prefilled = $derived(payUrl !== s?.mobilepay_url);

	$effect(() => {
		if (!payUrl) return;
		QRCode.toDataURL(payUrl, { margin: 1, width: 220, color: { dark: '#1b2333', light: '#ffffff' } }).then(
			(url) => (qr = url)
		);
	});

	async function copyAmount() {
		try {
			await navigator.clipboard.writeText(String(amount));
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			/* udklipsholder ikke tilgængelig */
		}
	}
</script>

{#if s?.mobilepay_url && amount > 0}
	<div class="pay">
		<a class="mp-btn" href={payUrl} rel="noopener">
			<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></svg>
			Betal {formatKr(amount)} med MobilePay
		</a>
		{#if prefilled}
			<p class="small muted how">
				Åbner MobilePay Box <strong>{s.mobilepay_name}</strong>{s.mobilepay_code ? ` (${s.mobilepay_code})` : ''} med
				<strong>{formatKr(amount)}</strong> og beskeden <em>“{message}”</em> udfyldt – tjek og swipe.
			</p>
		{:else}
			<p class="small muted how">
				Åbner MobilePay Box <strong>{s.mobilepay_name}</strong>{s.mobilepay_code ? ` (${s.mobilepay_code})` : ''}.
				Indtast <button type="button" class="copy" onclick={copyAmount}>{copied ? 'kopieret ✓' : formatKr(amount)}</button>
				og skriv <em>“{message}”</em> i beskeden.
			</p>
		{/if}
		{#if qr}
			<div class="qr only-desktop">
				<img src={qr} alt="QR-kode til MobilePay Box" width="160" height="160" />
				<span class="small muted">Scan med telefonen</span>
			</div>
		{/if}
	</div>
{/if}

<style>
	.pay {
		margin-top: 0.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.mp-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		background: #5a78ff;
		color: #fff;
		text-decoration: none;
		font-weight: 700;
		padding: 0.8rem 1rem;
		border-radius: 10px;
	}
	.mp-btn:hover {
		background: #4763ea;
	}
	.how {
		margin: 0;
	}
	.copy {
		border: 0;
		background: #eef1ff;
		color: #3a55d6;
		font: inherit;
		font-weight: 700;
		padding: 0 0.35rem;
		border-radius: 4px;
		cursor: pointer;
	}
	.qr {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		margin-top: 0.25rem;
	}
</style>

<script lang="ts">
	import { onMount } from 'svelte';
	import { errorMessage } from '$lib/format';
	import { detectPush, enablePush, type PushStatus } from '$lib/push';

	// Popup ved hvert besøg (én gang pr. åbning af appen), indtil notifikationer er slået til på enheden
	const KEY = 'bk-push-prompt-shown';

	let open = $state(false);
	let status = $state<PushStatus>('unsupported');
	let blocked = $state(false);
	let publicKey = '';
	let busy = $state(false);
	let error = $state('');
	let done = $state(false);

	onMount(async () => {
		if (sessionStorage.getItem(KEY)) return;
		const d = await detectPush();
		if (d.status !== 'ready' && d.status !== 'ios-install') return;
		status = d.status;
		blocked = d.blocked;
		publicKey = d.publicKey;
		sessionStorage.setItem(KEY, '1');
		open = true;
	});

	async function turnOn() {
		error = '';
		busy = true;
		try {
			await enablePush(publicKey);
			done = true;
			setTimeout(() => (open = false), 1500);
		} catch (err) {
			blocked = Notification.permission === 'denied';
			error = errorMessage(err);
		} finally {
			busy = false;
		}
	}

	function close() {
		open = false;
	}
</script>

{#if open}
	<div class="backdrop" role="presentation" onclick={close}>
		<div class="dialog card" role="dialog" aria-modal="true" aria-labelledby="push-title" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && close()}>
			<div class="bell">🔔</div>
			<h2 id="push-title">{done ? 'Notifikationer er slået til' : 'Slå notifikationer til'}</h2>

			{#if done}
				<p>Du får nu besked, når der sker noget i bødekassen.</p>
			{:else if status === 'ios-install'}
				<p>Få besked, når du får en bøde, når en indbetaling er registreret, og hvis du skylder penge.</p>
				<p class="small">
					På iPhone virker notifikationer kun, når Bødekassen ligger på hjemmeskærmen: Tryk på <b>Del</b>
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15V3M8 7l4-4 4 4" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
					i Safari, vælg <b>Føj til hjemmeskærm</b>, og åbn appen fra ikonet.
				</p>
				<div class="actions">
					<button class="btn" onclick={close}>OK</button>
				</div>
			{:else if blocked}
				<p>Notifikationer er blokeret for Bødekassen på denne enhed.</p>
				<p class="small">
					Slå dem til i telefonens indstillinger (iPhone: <b>Indstillinger → Notifikationer → Bødekassen</b>; Android: tryk
					på hængelåsen ved adressen eller <b>Indstillinger → Apps → Bødekassen/Chrome → Notifikationer</b>).
				</p>
				<div class="actions">
					<button class="btn" onclick={close}>OK</button>
				</div>
			{:else}
				<p>Få besked, når du får en bøde, når en indbetaling er registreret, og hvis du skylder penge.</p>
				<p class="small muted">Du kan altid vælge, hvad du vil have besked om, under Min profil.</p>
				{#if error}<div class="alert error">{error}</div>{/if}
				<div class="actions">
					<button class="btn" disabled={busy} onclick={turnOn}>{busy ? 'Slår til…' : 'Slå til'}</button>
					<button class="btn secondary" onclick={close}>Ikke nu</button>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 100;
		background: rgba(15, 23, 42, 0.55);
		display: grid;
		place-items: center;
		padding: 1rem;
	}
	.dialog {
		width: 100%;
		max-width: 380px;
		text-align: center;
		margin: 0;
	}
	.bell {
		font-size: 2.4rem;
		line-height: 1;
		margin-bottom: 0.4rem;
	}
	h2 {
		margin: 0 0 0.6rem;
	}
	p {
		margin: 0 0 0.75rem;
	}
	.actions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.actions .btn {
		width: 100%;
	}
</style>

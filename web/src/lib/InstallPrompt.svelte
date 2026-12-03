<script lang="ts">
	import { onMount } from 'svelte';

	// Viser en lille vejledning til at lægge appen på hjemmeskærmen.
	// Android/Chrome: rigtig "Installer"-knap. iPhone: forklaring med Del-knappen.
	type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

	let deferred = $state<BeforeInstallPromptEvent | null>(null);
	let ios = $state(false);
	let show = $state(false);

	const KEY = 'bk-install-dismissed';

	onMount(() => {
		const standalone =
			window.matchMedia('(display-mode: standalone)').matches ||
			(navigator as Navigator & { standalone?: boolean }).standalone === true;
		if (standalone || localStorage.getItem(KEY)) return;

		const ua = navigator.userAgent;
		ios = /iphone|ipad|ipod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
		const mobile = ios || /android/i.test(ua);
		if (ios) show = true;

		const onPrompt = (e: Event) => {
			e.preventDefault();
			deferred = e as BeforeInstallPromptEvent;
			show = mobile;
		};
		window.addEventListener('beforeinstallprompt', onPrompt);
		return () => window.removeEventListener('beforeinstallprompt', onPrompt);
	});

	async function install() {
		if (!deferred) return;
		await deferred.prompt();
		await deferred.userChoice;
		deferred = null;
		show = false;
	}

	function dismiss() {
		localStorage.setItem(KEY, '1');
		show = false;
	}
</script>

{#if show}
	<div class="install card">
		<img src="/icon-192.png" alt="" width="44" height="44" />
		<div class="text">
			<strong>Hent Bødekassen som app</strong>
			{#if ios}
				<span>Tryk på <b>Del</b> <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15V3M8 7l4-4 4 4" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg> og vælg <b>Føj til hjemmeskærm</b>.</span>
			{:else}
				<span>Læg den på hjemmeskærmen – så åbner den som en app.</span>
			{/if}
		</div>
		<div class="actions">
			{#if deferred}<button class="btn small" onclick={install}>Installer</button>{/if}
			<button class="close" aria-label="Luk" onclick={dismiss}>✕</button>
		</div>
	</div>
{/if}

<style>
	.install {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		border: 1px solid #dfe7ff;
	}
	.install img {
		border-radius: 10px;
		flex: none;
	}
	.text {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		font-size: 0.88rem;
		flex: 1;
	}
	.text svg {
		vertical-align: -2px;
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.close {
		border: 0;
		background: none;
		color: var(--muted);
		font-size: 1rem;
		cursor: pointer;
		padding: 0.3rem;
	}
</style>

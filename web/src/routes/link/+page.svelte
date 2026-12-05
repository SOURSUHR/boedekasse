<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import { safeNext } from '$lib/format';

	// Login-link fra en mail: /link?to=%2Fprofil#t=<token>
	// Tokenet står efter # og sendes kun til serveren i en POST.
	let error = $state('');
	let next = $state('/');

	onMount(async () => {
		const params = new URLSearchParams(location.hash.slice(1));
		const token = params.get('t') ?? '';
		// Siden monteres igen, når man er logget ind (layoutet skifter) – så er
		// #-delen væk, og målet huskes i sessionStorage
		next = safeNext(new URLSearchParams(location.search).get('to') ?? sessionStorage.getItem('bk-link-next'));
		sessionStorage.setItem('bk-link-next', next);
		// fjern tokenet fra adresselinjen og historikken
		history.replaceState(null, '', '/link');

		if (auth.user) return goto(next, { replaceState: true });
		if (!token) return goto(`/login?next=${encodeURIComponent(next)}`, { replaceState: true });
		try {
			const res = await pb.send<{ token: string; record: Record<string, unknown> }>('/api/bk/link-login', {
				method: 'POST',
				body: { token }
			});
			pb.authStore.save(res.token, res.record as never);
			goto(next, { replaceState: true });
		} catch {
			error = 'Linket er udløbet eller allerede brugt. Log ind som normalt.';
		}
	});
</script>

<div class="wrap">
	<div class="card box">
		<img class="logo" src="/icon-192.png" alt="" width="64" height="64" />
		{#if error}
			<div class="alert error">{error}</div>
			<a class="btn" href={`/login?next=${encodeURIComponent(next)}`}>Gå til login</a>
		{:else}
			<p class="muted">Logger ind…</p>
		{/if}
	</div>
</div>

<style>
	.wrap {
		min-height: 70vh;
		display: grid;
		place-items: center;
		padding: 1rem;
	}
	.box {
		max-width: 360px;
		width: 100%;
		text-align: center;
		display: flex;
		flex-direction: column;
		gap: 1rem;
		align-items: center;
	}
	.logo {
		border-radius: 14px;
	}
</style>

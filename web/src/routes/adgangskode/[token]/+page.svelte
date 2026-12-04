<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import { errorMessage } from '$lib/format';

	const token = $derived(page.params.token ?? '');

	// E-mailen ligger i tokenets payload, så vi kan logge spilleren ind bagefter
	const email = $derived.by(() => {
		try {
			const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
			return (JSON.parse(atob(part)).email as string) || '';
		} catch {
			return '';
		}
	});

	let password = $state('');
	let passwordConfirm = $state('');
	let error = $state('');
	let busy = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (password !== passwordConfirm) return (error = 'De to adgangskoder er ikke ens.');
		busy = true;
		try {
			await pb.collection('users').confirmPasswordReset(token, password, passwordConfirm);
			if (email) {
				await auth.login(email, password);
				goto('/');
			} else {
				goto('/login');
			}
		} catch (err) {
			const msg = errorMessage(err);
			error = msg.toLowerCase().includes('token')
				? 'Linket er udløbet eller allerede brugt. Brug "Glemt adgangskode?" på login-siden for at få et nyt.'
				: msg;
		} finally {
			busy = false;
		}
	}
</script>

<div class="wrap">
	<div class="card box">
		<div class="head">
			<img class="logo" src="/icon-192.png" alt="" width="64" height="64" />
			<h1>Vælg adgangskode</h1>
			{#if email}<p class="muted">{email}</p>{/if}
		</div>
		<form class="stack" onsubmit={submit}>
			<label>
				Ny adgangskode
				<input type="password" bind:value={password} minlength="8" autocomplete="new-password" required />
			</label>
			<label>
				Gentag adgangskode
				<input type="password" bind:value={passwordConfirm} minlength="8" autocomplete="new-password" required />
			</label>
			<p class="small muted hint">Mindst 8 tegn.</p>
			{#if error}<div class="alert error">{error}</div>{/if}
			<button class="btn" disabled={busy}>{busy ? 'Gemmer…' : 'Gem og log ind'}</button>
		</form>
		<p class="small center"><a href="/login">Til login</a></p>
	</div>
</div>

<style>
	.wrap {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		padding: 1rem;
		padding-top: calc(1rem + env(safe-area-inset-top));
		background: linear-gradient(160deg, var(--navy) 0%, var(--navy-2) 55%, var(--bg) 55%);
	}
	.box {
		width: 100%;
		max-width: 380px;
		padding: 1.75rem;
	}
	.head {
		text-align: center;
		margin-bottom: 1.25rem;
	}
	.head h1 {
		margin: 0.5rem 0 0.2rem;
	}
	.head p {
		margin: 0;
	}
	.logo {
		border-radius: 16px;
	}
	.hint {
		margin: -0.4rem 0 0;
	}
	.center {
		text-align: center;
		margin-bottom: 0;
	}
</style>

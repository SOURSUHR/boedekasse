<script lang="ts">
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import { errorMessage } from '$lib/format';

	let email = $state('');
	let password = $state('');
	let error = $state('');
	let busy = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			await auth.login(email.trim(), password);
			goto('/');
		} catch (err) {
			const msg = errorMessage(err);
			error = msg.includes('authenticate') ? 'Forkert e-mail eller adgangskode.' : msg;
		} finally {
			busy = false;
		}
	}
</script>

<div class="wrap">
	<div class="card box">
		<div class="head">
			<span class="logo">kr</span>
			<h1>Bødekassen</h1>
			<p class="muted">Køge Håndbold · Herresenior</p>
		</div>
		<form class="stack" onsubmit={submit}>
			<label>
				E-mail
				<input type="email" bind:value={email} autocomplete="username" required />
			</label>
			<label>
				Adgangskode
				<input type="password" bind:value={password} autocomplete="current-password" required />
			</label>
			{#if error}<div class="alert error">{error}</div>{/if}
			<button class="btn" disabled={busy}>{busy ? 'Logger ind…' : 'Log ind'}</button>
		</form>
		<p class="muted small center">Ingen konto? Kontakt bødekasse-administratoren.</p>
	</div>
</div>

<style>
	.wrap {
		min-height: 100vh;
		display: grid;
		place-items: center;
		padding: 1rem;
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
		display: inline-grid;
		place-items: center;
		width: 52px;
		height: 52px;
		border-radius: 14px;
		background: var(--navy);
		color: #fff;
		font-weight: 800;
		font-size: 1.3rem;
	}
	.center {
		text-align: center;
		margin-bottom: 0;
	}
</style>

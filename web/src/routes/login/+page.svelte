<script lang="ts">
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import { errorMessage } from '$lib/format';
	import { pb } from '$lib/pb';
	import { page } from '$app/state';
	import { safeNext } from '$lib/format';

	let email = $state('');
	let password = $state('');
	let error = $state('');
	let busy = $state(false);
	let forgot = $state(false);
	let resetSent = $state(false);

	async function requestReset(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			await pb.collection('users').requestPasswordReset(email.trim().toLowerCase());
			resetSent = true;
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = false;
		}
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			await auth.login(email, password);
			goto(safeNext(page.url.searchParams.get('next')));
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
			<img class="logo" src="/icon-192.png" alt="" width="64" height="64" />
			<h1>Bødekassen</h1>
			<p class="muted">Køge Håndbold · Herresenior</p>
		</div>
		{#if forgot}
			{#if resetSent}
				<div class="alert success">
					Hvis der findes en konto med <strong>{email}</strong>, er der sendt en mail med et link til at vælge en ny
					adgangskode. Tjek også spam.
				</div>
			{:else}
				<form class="stack" onsubmit={requestReset}>
					<p class="small muted intro">Skriv din e-mail, så sender vi et link til at vælge en ny adgangskode.</p>
					<label>
						E-mail
						<input type="email" bind:value={email} autocomplete="username" required />
					</label>
					{#if error}<div class="alert error">{error}</div>{/if}
					<button class="btn" disabled={busy}>{busy ? 'Sender…' : 'Send link'}</button>
				</form>
			{/if}
			<p class="small center">
				<button class="link" onclick={() => ((forgot = false), (resetSent = false), (error = ''))}>← Tilbage til login</button>
			</p>
		{:else}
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
			<p class="small center">
				<button class="link" onclick={() => ((forgot = true), (error = ''))}>Glemt adgangskode?</button>
			</p>
			<p class="muted small center">Ingen konto? Kontakt bødekasse-administratoren.</p>
		{/if}
	</div>
</div>

<style>
	.link {
		background: none;
		border: 0;
		color: var(--blue);
		font: inherit;
		cursor: pointer;
		text-decoration: underline;
		padding: 0;
	}
	.intro {
		margin: 0;
	}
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
	.center {
		text-align: center;
		margin-bottom: 0;
	}
</style>

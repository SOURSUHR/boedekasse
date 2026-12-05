<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import type { Payment, Balance } from '$lib/types';
	import { formatKr, formatDate, errorMessage } from '$lib/format';
	import { goto } from '$app/navigation';
	import PayMobilePay from '$lib/PayMobilePay.svelte';
	import PushSettings from '$lib/PushSettings.svelte';
	import MailPrefs from '$lib/MailPrefs.svelte';

	function logout() {
		auth.logout();
		goto('/login');
	}

	let name = $state(auth.user?.name ?? '');
	let number = $state<number | null>(auth.user?.number || null);
	let nameMsg = $state<{ ok: boolean; text: string } | null>(null);

	let oldPassword = $state('');
	let password = $state('');
	let passwordConfirm = $state('');
	let pwMsg = $state<{ ok: boolean; text: string } | null>(null);

	let payments = $state<Payment[]>([]);
	let balance = $state<Balance | null>(null);

	$effect(() => {
		const id = auth.user?.id;
		if (!id) return;
		pb.collection('payments')
			.getFullList<Payment>({ filter: pb.filter('player = {:id}', { id }), sort: '-date' })
			.then((p) => (payments = p));
		pb.collection('balances')
			.getOne<Balance>(id)
			.then((b) => (balance = b))
			.catch(() => {});
	});

	async function saveName(e: SubmitEvent) {
		e.preventDefault();
		nameMsg = null;
		try {
			await pb.collection('users').update(auth.user!.id, { name: name.trim(), number: number || 0 });
			await auth.refresh();
			nameMsg = { ok: true, text: 'Gemt.' };
		} catch (err) {
			nameMsg = { ok: false, text: errorMessage(err) };
		}
	}

	async function savePassword(e: SubmitEvent) {
		e.preventDefault();
		pwMsg = null;
		if (password !== passwordConfirm) {
			pwMsg = { ok: false, text: 'De to adgangskoder er ikke ens.' };
			return;
		}
		try {
			const email = auth.user!.email;
			await pb.collection('users').update(auth.user!.id, { oldPassword, password, passwordConfirm });
			// adgangskodeskift ugyldiggør tokenet – log ind igen med den nye
			await auth.login(email, password);
			oldPassword = password = passwordConfirm = '';
			pwMsg = { ok: true, text: 'Adgangskode ændret.' };
		} catch (err) {
			pwMsg = { ok: false, text: errorMessage(err) };
		}
	}
</script>

<h1 class="page-title">Min profil</h1>

<div class="card shortcuts">
	<a href="/statistik">📊 Min statistik og titler</a>
	<a href="/wrapped">🎁 Sæson-Wrapped</a>
</div>

<div class="grid cols-2">
	<div>
		<section class="card">
			<h2>Mine oplysninger</h2>
			<p class="small muted">
				{auth.user?.email}
				{#if auth.isAdmin}<span class="badge admin">Administrator</span>{/if}
			</p>
			<form class="stack" onsubmit={saveName}>
				<label>Navn <input bind:value={name} required /></label>
				<label>Trøjenummer <input type="number" inputmode="numeric" min="0" max="99" bind:value={number} /></label>
				{#if nameMsg}<div class="alert {nameMsg.ok ? 'success' : 'error'}">{nameMsg.text}</div>{/if}
				<button class="btn">Gem</button>
			</form>
		</section>

		<PushSettings />

		<MailPrefs />

		<section class="card">
			<h2>Skift adgangskode</h2>
			<form class="stack" onsubmit={savePassword}>
				<label>Nuværende adgangskode <input type="password" bind:value={oldPassword} autocomplete="current-password" required /></label>
				<label>Ny adgangskode <input type="password" bind:value={password} minlength="8" autocomplete="new-password" required /></label>
				<label>Gentag ny adgangskode <input type="password" bind:value={passwordConfirm} minlength="8" autocomplete="new-password" required /></label>
				{#if pwMsg}<div class="alert {pwMsg.ok ? 'success' : 'error'}">{pwMsg.text}</div>{/if}
				<button class="btn">Skift adgangskode</button>
			</form>
		</section>
	</div>

	<section class="card">
		<h2>Mit regnskab</h2>
		{#if balance}
			<table>
				<tbody>
					<tr><td>Bøder i alt ({balance.fines_count} stk.)</td><td class="right amount">{formatKr(balance.fines_total)}</td></tr>
					<tr><td>Indbetalt</td><td class="right green">− {formatKr(balance.paid_total)}</td></tr>
					<tr>
						<td><strong>{balance.balance < 0 ? 'Indbetalt på forskud' : 'Saldo'}</strong></td>
						<td class="right">
							<strong class:red={balance.balance > 0} class:green={balance.balance < 0}>{formatKr(Math.abs(balance.balance))}</strong>
						</td>
					</tr>
				</tbody>
			</table>
			{#if balance.balance < 0}
				<p class="small muted">Du har indbetalt på forskud. Beløbet bruges til dine kommende bøder og sæsonbidrag – det udbetales ikke.</p>
			{/if}
			<PayMobilePay amount={Math.max(0, balance.balance)} />
		{/if}
		<h3 class="sub">Mine indbetalinger</h3>
		{#if payments.length === 0}
			<p class="empty">Ingen indbetalinger registreret.</p>
		{:else}
			<table>
				<tbody>
					{#each payments as p (p.id)}
						<tr>
							<td>{formatDate(p.date)}<div class="small muted">{p.method}{p.note ? ` · ${p.note}` : ''}</div></td>
							<td class="right green">{formatKr(p.amount)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
</div>

<button class="btn secondary logout only-mobile" onclick={logout}>Log ud</button>

<style>
	.shortcuts {
		display: flex;
		gap: 1.25rem;
		flex-wrap: wrap;
		font-weight: 600;
	}
	.shortcuts a {
		text-decoration: none;
	}
	.logout {
		width: 100%;
		margin-top: 0.5rem;
		color: var(--red);
	}
	.sub {
		margin-top: 1.25rem;
		font-size: 1rem;
	}
</style>

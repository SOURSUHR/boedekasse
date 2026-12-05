<script lang="ts">
	import { pb } from '$lib/pb';
	import type { Balance, Payment } from '$lib/types';
	import { formatKr, formatBalance, formatDate, todayInput, inputToPbDate, errorMessage } from '$lib/format';

	let balances = $state<Balance[]>([]);
	let payments = $state<Payment[]>([]);

	let player = $state('');
	let amount = $state<number | null>(null);
	let date = $state(todayInput());
	let method = $state('MobilePay');
	let note = $state('');
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	async function load() {
		const [b, p] = await Promise.all([
			pb.collection('balances').getFullList<Balance>({ sort: 'name' }),
			pb.collection('payments').getList<Payment>(1, 50, { sort: '-date,-created', expand: 'player' })
		]);
		balances = b;
		payments = p.items;
	}

	$effect(() => {
		load();
	});

	const selectedBalance = $derived(balances.find((b) => b.id === player));
	const debtors = $derived(balances.filter((b) => b.balance > 0).sort((a, b) => b.balance - a.balance));
	const creditors = $derived(balances.filter((b) => b.balance < 0).sort((a, b) => a.balance - b.balance));

	// Hvad sker der med beløbet: dækker gæld og/eller er indbetalt på forskud
	const split = $derived.by(() => {
		if (!selectedBalance || !amount || amount < 1) return null;
		const debt = Math.max(0, selectedBalance.balance);
		const toDebt = Math.min(debt, amount);
		const prepaid = amount - toDebt;
		const after = selectedBalance.balance - amount;
		return { toDebt, prepaid, after };
	});

	function pick(b: Balance) {
		player = b.id;
		amount = b.balance;
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		if (!player || !amount || amount < 1) return (msg = { ok: false, text: 'Vælg spiller og beløb.' });
		busy = true;
		try {
			await pb.collection('payments').create({
				player,
				amount,
				date: inputToPbDate(date),
				method,
				note: note.trim()
			});
			const extra = split && split.prepaid > 0 ? ` ${formatKr(-split.after)} er nu indbetalt på forskud.` : '';
			msg = { ok: true, text: `${formatKr(amount)} registreret for ${selectedBalance?.name}.${extra}` };
			player = '';
			amount = null;
			note = '';
			load();
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function remove(p: Payment) {
		if (!confirm(`Slet indbetalingen på ${formatKr(p.amount)} fra ${p.expand?.player?.name}?`)) return;
		await pb.collection('payments').delete(p.id);
		load();
	}
</script>

<div class="grid cols-2">
	<div>
		<section class="card">
			<h2>Registrér indbetaling</h2>
			<form class="stack" onsubmit={submit}>
				<label>
					Spiller
					<select bind:value={player} required onchange={() => (amount = selectedBalance && selectedBalance.balance > 0 ? selectedBalance.balance : amount)}>
						<option value="" disabled>Vælg spiller…</option>
						{#each balances as b (b.id)}
							<option value={b.id}>{b.name} — {formatBalance(b.balance)}</option>
						{/each}
					</select>
				</label>
				<div class="row two">
					<label>Beløb (kr) <input type="number" min="1" step="1" bind:value={amount} required /></label>
					<label>Dato <input type="date" bind:value={date} required /></label>
				</div>
				{#if split}
					<div class="alert {split.prepaid > 0 ? 'info' : 'success'} small">
						{#if split.prepaid > 0 && split.toDebt > 0}
							{formatKr(split.toDebt)} dækker gælden, og {formatKr(split.prepaid)} er indbetalt på forskud.
						{:else if split.prepaid > 0}
							Hele beløbet er indbetalt på forskud.
						{:else}
							Beløbet går til gælden.
						{/if}
						Bagefter: <strong>{formatBalance(split.after)}</strong>.
					</div>
				{/if}
				<label>
					Betalingsmåde
					<select bind:value={method}>
						<option>MobilePay</option>
						<option>Kontant</option>
						<option>Bankoverførsel</option>
						<option>Andet</option>
					</select>
				</label>
				<label>Note (valgfri) <input bind:value={note} /></label>
				{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
				<button class="btn" disabled={busy}>Registrér</button>
			</form>
		</section>

		<section class="card">
			<h2>Skylder penge</h2>
			{#if debtors.length === 0}
				<p class="empty">Ingen skylder noget.</p>
			{:else}
				<table>
					<tbody>
						{#each debtors as d (d.id)}
							<tr>
								<td>{d.name}</td>
								<td class="right red"><strong>{formatKr(d.balance)}</strong></td>
								<td class="right"><button class="btn secondary small" onclick={() => pick(d)}>Betal</button></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</section>

		{#if creditors.length}
			<section class="card">
				<h2>Indbetalt på forskud</h2>
				<p class="small muted">Bruges til kommende bøder og sæsonbidrag – beløbet udbetales ikke.</p>
				<table>
					<tbody>
						{#each creditors as c (c.id)}
							<tr>
								<td>{c.name}</td>
								<td class="right green"><strong>{formatKr(-c.balance)}</strong></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/if}
	</div>

	<section class="card">
		<h2>Seneste indbetalinger</h2>
		{#if payments.length === 0}
			<p class="empty">Ingen indbetalinger endnu.</p>
		{:else}
			<table>
				<tbody>
					{#each payments as p (p.id)}
						<tr>
							<td>
								<strong>{p.expand?.player?.name}</strong>
								<div class="small muted">{formatDate(p.date)} · {p.method}{p.note ? ` · ${p.note}` : ''}</div>
							</td>
							<td class="right green">{formatKr(p.amount)}</td>
							<td class="right"><button class="btn danger small" onclick={() => remove(p)}>Slet</button></td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
</div>

<style>
	.two {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
	}
</style>

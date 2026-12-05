<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import type { Balance, Expense } from '$lib/types';
	import { formatKr, formatDate, todayInput, inputToPbDate, errorMessage } from '$lib/format';

	// Kassen: alle indbetalinger minus alle udgifter. Alle spillere kan se den;
	// kun administratorer kan registrere og slette udgifter.
	const categories = ['Øl og mad', 'Arrangement', 'Udstyr', 'Gebyr', 'Andet'];

	let balances = $state<Balance[]>([]);
	let expenses = $state<Expense[]>([]);
	let loading = $state(true);
	let fileToken = $state('');

	// formular
	let showForm = $state(false);
	let date = $state(todayInput());
	let amount = $state<number | null>(null);
	let description = $state('');
	let category = $state('Øl og mad');
	let paidTo = $state('');
	let receipt = $state<FileList | null>(null);
	let fileInput = $state<HTMLInputElement>();
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	async function load() {
		const [b, e] = await Promise.all([
			pb.collection('balances').getFullList<Balance>({ fields: 'id,paid_total,fines_total,balance' }),
			pb.collection('expenses').getFullList<Expense>({ sort: '-date,-created' })
		]);
		balances = b;
		expenses = e;
		if (e.some((x) => x.receipt)) fileToken = await pb.files.getToken().catch(() => '');
	}

	$effect(() => {
		load().finally(() => (loading = false));
	});

	const paidIn = $derived(balances.reduce((s, b) => s + b.paid_total, 0));
	const spent = $derived(expenses.reduce((s, x) => s + x.amount, 0));
	const saldo = $derived(paidIn - spent);
	const outstanding = $derived(balances.reduce((s, b) => s + Math.max(0, b.balance), 0));

	const byCategory = $derived.by(() => {
		const m = new Map<string, number>();
		for (const x of expenses) m.set(x.category || 'Andet', (m.get(x.category || 'Andet') ?? 0) + x.amount);
		return [...m.entries()].sort((a, b) => b[1] - a[1]);
	});

	function receiptUrl(x: Expense) {
		return pb.files.getURL(x, x.receipt, { token: fileToken });
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		if (!amount || amount < 1 || !description.trim()) return (msg = { ok: false, text: 'Angiv beløb og hvad pengene gik til.' });
		busy = true;
		try {
			const data = new FormData();
			data.set('date', inputToPbDate(date));
			data.set('amount', String(amount));
			data.set('description', description.trim());
			data.set('category', category);
			data.set('paid_to', paidTo.trim());
			if (auth.user) data.set('registered_by', auth.user.id);
			if (receipt?.[0]) data.set('receipt', receipt[0]);
			await pb.collection('expenses').create(data);
			msg = { ok: true, text: `Udgiften på ${formatKr(amount)} er registreret.` };
			amount = null;
			description = '';
			paidTo = '';
			receipt = null;
			if (fileInput) fileInput.value = '';
			await load();
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function remove(x: Expense) {
		if (!confirm(`Slet udgiften "${x.description}" på ${formatKr(x.amount)}?`)) return;
		try {
			await pb.collection('expenses').delete(x.id);
			await load();
		} catch (err) {
			alert(errorMessage(err));
		}
	}
</script>

<h1>Kassen</h1>

{#if loading}
	<p class="muted">Indlæser…</p>
{:else}
	<div class="grid cols-3 stats">
		<div class="card stat">
			<span class="label">Saldo i kassen</span>
			<span class="value" class:green={saldo >= 0} class:red={saldo < 0}>{formatKr(saldo)}</span>
			<span class="small muted">Indbetalt minus udgifter</span>
		</div>
		<div class="card stat">
			<span class="label">Indbetalt i alt</span>
			<span class="value">{formatKr(paidIn)}</span>
			<span class="small muted">Udestående bøder: {formatKr(outstanding)}</span>
		</div>
		<div class="card stat">
			<span class="label">Udgifter i alt</span>
			<span class="value">{formatKr(spent)}</span>
			<span class="small muted">{expenses.length} {expenses.length === 1 ? 'udgift' : 'udgifter'}</span>
		</div>
	</div>

	{#if auth.isAdmin}
		<section class="card">
			{#if !showForm}
				<button class="btn" onclick={() => (showForm = true)}>+ Registrér udgift</button>
			{:else}
				<h2>Registrér udgift</h2>
				<form class="stack" onsubmit={submit}>
					<div class="row two">
						<label>Beløb (kr) <input type="number" inputmode="numeric" min="1" bind:value={amount} required /></label>
						<label>Dato <input type="date" bind:value={date} required /></label>
					</div>
					<label>Hvad gik pengene til? <input bind:value={description} maxlength="200" placeholder="fx Øl efter kampen mod HIK" required /></label>
					<div class="row two">
						<label>
							Kategori
							<select bind:value={category}>
								{#each categories as c (c)}<option>{c}</option>{/each}
							</select>
						</label>
						<label>Udbetalt til <input bind:value={paidTo} maxlength="100" placeholder="fx Thomas (udlæg)" /></label>
					</div>
					<label>Kvittering (valgfri) <input type="file" accept="image/*,application/pdf" bind:files={receipt} bind:this={fileInput} /></label>
					{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
					<div class="row">
						<button class="btn" disabled={busy}>{busy ? 'Gemmer…' : 'Gem udgift'}</button>
						<button type="button" class="btn secondary" onclick={() => ((showForm = false), (msg = null))}>Luk</button>
					</div>
				</form>
			{/if}
		</section>
	{/if}

	{#if byCategory.length > 1}
		<section class="card">
			<h2>Fordelt på kategori</h2>
			<table>
				<tbody>
					{#each byCategory as [c, sum] (c)}
						<tr>
							<td>{c}</td>
							<td class="right">{formatKr(sum)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}

	<section class="card">
		<h2>Udgifter</h2>
		{#if expenses.length === 0}
			<p class="empty">Der er ikke registreret nogen udgifter endnu.</p>
		{:else}
			<table>
				<tbody>
					{#each expenses as x (x.id)}
						<tr>
							<td>
								<strong>{x.description}</strong>
								<div class="small muted">
									{[formatDate(x.date), x.category, x.paid_to].filter(Boolean).join(' · ')}
									{#if x.receipt}{' · '}<a href={receiptUrl(x)} target="_blank" rel="noopener">Kvittering</a>{/if}
								</div>
							</td>
							<td class="right nowrap">
								<strong>−{formatKr(x.amount)}</strong>
								{#if auth.isAdmin}
									<button class="btn danger small del" title="Slet udgift" onclick={() => remove(x)}>Slet</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
{/if}

<style>
	.two {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
		min-width: 0;
	}
	.nowrap {
		white-space: nowrap;
	}
	.del {
		margin-left: 0.5rem;
	}
</style>

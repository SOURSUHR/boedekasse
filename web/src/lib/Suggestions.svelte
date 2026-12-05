<script lang="ts">
	import { pb } from './pb';
	import { auth } from './auth.svelte';
	import type { FineSuggestion, FineType, User } from './types';
	import { errorMessage, formatDate, formatKr, inputToPbDate, todayInput } from './format';

	// Bødeforslag: alle kan foreslå en bøde, bødekasse-administratoren godkender
	// (så oprettes bøden) eller afviser. Alle kan se forslagene.
	let { onapproved }: { onapproved?: () => void } = $props();

	let types = $state<FineType[]>([]);
	let players = $state<User[]>([]);
	let pending = $state<FineSuggestion[]>([]);
	let decided = $state<FineSuggestion[]>([]);
	let formOpen = $state(false);

	let player = $state('');
	let typeId = $state('');
	let quantity = $state(1);
	let date = $state(todayInput());
	let comment = $state('');
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	const categories = ['Øl', 'Fest'] as const;
	const type = $derived(types.find((t) => t.id === typeId));
	const qty = $derived(type?.per_unit ? Math.max(1, quantity || 1) : 1);

	async function load() {
		const [p, d] = await Promise.all([
			pb.collection('fine_suggestions').getFullList<FineSuggestion>({
				filter: 'status = "pending"',
				sort: 'created',
				expand: 'player,fine_type,suggested_by'
			}),
			pb.collection('fine_suggestions').getList<FineSuggestion>(1, 5, {
				filter: 'status != "pending"',
				sort: '-decided_at,-updated',
				expand: 'player,fine_type,suggested_by,decided_by'
			})
		]);
		pending = p;
		decided = d.items;
	}

	$effect(() => {
		pb.collection('fine_types')
			.getFullList<FineType>({ filter: 'active = true && auto_monthly = false', sort: 'sort,code' })
			.then((t) => (types = t));
		pb.collection('users')
			.getFullList<User>({ filter: 'active = true', sort: 'name', fields: 'id,name' })
			.then((u) => (players = u));
		load();
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		if (!player || !type) return (msg = { ok: false, text: 'Vælg spiller og bøde.' });
		busy = true;
		try {
			await pb.collection('fine_suggestions').create({
				player,
				fine_type: type.id,
				quantity: qty,
				date: inputToPbDate(date),
				comment: comment.trim()
			});
			const name = players.find((p) => p.id === player)?.name;
			msg = { ok: true, text: `Forslaget om ${type.code} til ${name} er sendt til bødekassen. 🕵️` };
			player = '';
			typeId = '';
			quantity = 1;
			comment = '';
			formOpen = false;
			load();
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function decide(s: FineSuggestion, status: 'approved' | 'rejected') {
		let reject_reason = '';
		if (status === 'rejected') {
			const r = prompt('Hvorfor afvises forslaget? (valgfrit)');
			if (r === null) return;
			reject_reason = r.trim().slice(0, 200);
		}
		try {
			await pb.collection('fine_suggestions').update(s.id, { status, reject_reason });
			await load();
			if (status === 'approved') onapproved?.();
		} catch (err) {
			alert(errorMessage(err));
		}
	}

	async function withdraw(s: FineSuggestion) {
		if (!confirm('Træk forslaget tilbage?')) return;
		try {
			await pb.collection('fine_suggestions').delete(s.id);
			load();
		} catch (err) {
			alert(errorMessage(err));
		}
	}

	const label = (s: FineSuggestion) =>
		`${s.expand?.fine_type?.code ?? ''} ${s.expand?.fine_type?.description ?? ''}${s.quantity > 1 ? ` ×${s.quantity}` : ''}`;
	const price = (s: FineSuggestion) => (s.expand?.fine_type?.amount ?? 0) * (s.quantity || 1);
</script>

<section class="card" id="forslag">
	<div class="row">
		<h2>Bødeforslag {#if pending.length}<span class="count">{pending.length}</span>{/if}</h2>
		<span class="spacer"></span>
		{#if !formOpen}
			<button class="btn small" onclick={() => ((formOpen = true), (msg = null))}>🕵️ Foreslå en bøde</button>
		{/if}
	</div>
	<p class="small muted intro">Har du set noget, der fortjener en bøde? Foreslå den – bødekassen godkender eller afviser.</p>

	{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}

	{#if formOpen}
		<form class="stack form" onsubmit={submit}>
			<label>
				Hvem?
				<select bind:value={player} required>
					<option value="" disabled>Vælg spiller…</option>
					{#each players as p (p.id)}
						<option value={p.id}>{p.name}{p.id === auth.user?.id ? ' (mig selv – ærligt!)' : ''}</option>
					{/each}
				</select>
			</label>
			<label>
				Bøde
				<select bind:value={typeId} required>
					<option value="" disabled>Vælg bøde…</option>
					{#each categories as c (c)}
						<optgroup label={c}>
							{#each types.filter((t) => t.category === c) as t (t.id)}
								<option value={t.id}>{t.code} · {t.description} — {formatKr(t.amount)}</option>
							{/each}
						</optgroup>
					{/each}
				</select>
			</label>
			<div class="two">
				{#if type?.per_unit}
					<label>
						Antal {type.unit_label ? `(${type.unit_label})` : ''}
						<input type="number" min="1" max="100" bind:value={quantity} />
					</label>
				{/if}
				<label>
					Hvornår?
					<input type="date" bind:value={date} max={todayInput()} />
				</label>
			</div>
			<label>
				Hvad skete der? <span class="muted small">(valgfrit, men gør det sjovere)</span>
				<textarea bind:value={comment} maxlength="300" rows="2" placeholder="Fx: Bolden sad fast i loftet i 10 minutter"></textarea>
			</label>
			<div class="row">
				<button class="btn" disabled={busy}>Send forslag{type ? ` (${formatKr(type.amount * qty)})` : ''}</button>
				<button type="button" class="btn secondary" onclick={() => (formOpen = false)}>Annullér</button>
			</div>
		</form>
	{/if}

	{#if pending.length}
		<ul class="list">
			{#each pending as s (s.id)}
				<li>
					<div>
						<strong>{s.expand?.player?.name}</strong> · {label(s)}
						<div class="small muted">
							Foreslået af {s.expand?.suggested_by?.name ?? 'ukendt'} · {formatDate(s.date)}
						</div>
						{#if s.comment}<div class="small quote">»{s.comment}«</div>{/if}
					</div>
					<div class="end">
						<span class="amount">{formatKr(price(s))}</span>
						<div class="actions">
							{#if auth.isAdmin}
								<button class="btn small" onclick={() => decide(s, 'approved')}>Godkend</button>
								<button class="btn small secondary" onclick={() => decide(s, 'rejected')}>Afvis</button>
							{:else if s.suggested_by === auth.user?.id}
								<button class="btn small secondary" onclick={() => withdraw(s)}>Træk tilbage</button>
							{:else}
								<span class="badge">Venter</span>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{:else if !formOpen}
		<p class="empty">Ingen forslag venter.</p>
	{/if}

	{#if decided.length}
		<details>
			<summary class="small muted">Senest behandlede</summary>
			<ul class="list">
				{#each decided as s (s.id)}
					<li>
						<div class="small">
							{s.status === 'approved' ? '✅' : '❌'}
							<strong>{s.expand?.player?.name}</strong> · {label(s)}
							<span class="muted">– foreslået af {s.expand?.suggested_by?.name ?? 'ukendt'}</span>
							{#if s.status === 'rejected' && s.reject_reason}<div class="muted">Afvist: {s.reject_reason}</div>{/if}
						</div>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</section>

<style>
	h2 {
		margin: 0;
	}
	.count {
		display: inline-block;
		background: var(--red);
		color: #fff;
		border-radius: 999px;
		font-size: 0.75rem;
		padding: 0.05rem 0.45rem;
		vertical-align: middle;
	}
	.intro {
		margin: 0.35rem 0 0.75rem;
	}
	.form {
		margin-bottom: 1rem;
		padding: 0.75rem;
		background: #f7f8fb;
		border-radius: 10px;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}
	.quote {
		font-style: italic;
		margin-top: 0.15rem;
	}
	.actions {
		display: flex;
		gap: 0.3rem;
		margin-top: 0.3rem;
		justify-content: flex-end;
	}
	details {
		margin-top: 0.75rem;
	}
	summary {
		cursor: pointer;
	}
</style>

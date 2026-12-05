<script lang="ts">
	import { pb } from '$lib/pb';
	import type { Fine, FineType, User } from '$lib/types';
	import { formatKr, formatDate, formatMonth, todayInput, inputToPbDate, toPbDate, errorMessage } from '$lib/format';
	import { seasons } from '$lib/seasons.svelte';

	let types = $state<FineType[]>([]);
	let players = $state<User[]>([]);
	let recent = $state<Fine[]>([]);

	let typeId = $state('');
	let selected = $state<string[]>([]);
	let quantity = $state(1);
	let date = $state(todayInput());
	let comment = $state('');
	let search = $state('');
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	const categories = ['Øl', 'Fest', 'Sæson'] as const;

	async function loadRecent() {
		const r = await pb.collection('fines').getList<Fine>(1, 10, {
			sort: '-created',
			expand: 'player,fine_type'
		});
		recent = r.items;
	}

	$effect(() => {
		pb.collection('fine_types')
			.getFullList<FineType>({ filter: 'active = true', sort: 'sort,code' })
			.then((t) => (types = t));
		pb.collection('users')
			.getFullList<User>({ filter: 'active = true', sort: 'name' })
			.then((u) => (players = u));
		loadRecent();
		loadLastMonth();
	});

	const type = $derived(types.find((t) => t.id === typeId));
	const qty = $derived(type?.per_unit ? Math.max(1, quantity || 1) : 1);
	const perPlayer = $derived((type?.amount ?? 0) * qty);
	const filteredPlayers = $derived(
		players.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
	);

	function toggle(id: string) {
		selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		if (!type) return (msg = { ok: false, text: 'Vælg en bøde.' });
		if (selected.length === 0) return (msg = { ok: false, text: 'Vælg mindst én spiller.' });
		busy = true;
		try {
			await Promise.all(
				selected.map((player) =>
					pb.collection('fines').create({
						player,
						fine_type: type.id,
						quantity: qty,
						date: inputToPbDate(date),
						comment: comment.trim()
					})
				)
			);
			const names = players.filter((p) => selected.includes(p.id)).map((p) => p.name);
			msg = { ok: true, text: `${type.code} givet til ${names.join(', ')} (${formatKr(perPlayer * selected.length)}).` };
			selected = [];
			comment = '';
			quantity = 1;
			loadRecent();
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function remove(f: Fine) {
		if (!confirm(`Slet bøden til ${f.expand?.player?.name}?`)) return;
		await pb.collection('fines').delete(f.id);
		loadRecent();
	}

	// ---------------------------------------------------------- Månedens kåringer
	const lastMonth = (() => {
		const n = new Date();
		return new Date(Date.UTC(n.getFullYear(), n.getMonth() - 1, 1));
	})();
	let monthStats = $state<{ id: string; name: string; amount: number }[]>([]);

	async function loadLastMonth() {
		const end = new Date(Date.UTC(lastMonth.getUTCFullYear(), lastMonth.getUTCMonth() + 1, 1));
		const [fines, users] = await Promise.all([
			pb.collection('fines').getFullList<Fine>({
				filter: pb.filter('date >= {:s} && date < {:e} && fine_type.auto_monthly = false', {
					s: toPbDate(lastMonth),
					e: toPbDate(end)
				}),
				fields: 'player,amount'
			}),
			pb.collection('users').getFullList<User>({ filter: 'active = true', fields: 'id,name' })
		]);
		const sums = new Map(users.map((u) => [u.id, { id: u.id, name: u.name, amount: 0 }]));
		for (const f of fines) {
			const s = sums.get(f.player);
			if (s) s.amount += f.amount;
		}
		monthStats = [...sums.values()].sort((a, b) => a.amount - b.amount || a.name.localeCompare(b.name));
	}

	const duksCandidates = $derived(monthStats.filter((s) => s.amount === monthStats[0]?.amount));

	function prefill(code: string, ids: string[]) {
		const t = types.find((x) => x.code === code);
		if (!t) return;
		typeId = t.id;
		selected = ids;
		comment = `${t.description} – ${formatMonth(lastMonth)}`;
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	// ---------------------------------------------------------- Sæson
	let seasonOpen = $state(false);
	let newSeasonName = $state('');
	let seasonMsg = $state<{ ok: boolean; text: string } | null>(null);
	let seasonBusy = $state(false);

	function suggestName() {
		const n = new Date();
		const y = n.getMonth() >= 4 ? n.getFullYear() : n.getFullYear() - 1;
		const name = `${String(y).slice(2)}/${String(y + 1).slice(2)}`;
		return name === seasons.current?.name ? `${seasons.current.name} (2)` : name;
	}

	async function closeSeason(e: SubmitEvent) {
		e.preventDefault();
		const cur = seasons.current?.name ?? 'den nuværende';
		const name = newSeasonName.trim();
		if (!name) return;
		if (
			!confirm(
				`Afslut sæson ${cur} og start sæson ${name}?\n\nRanglisten, titlerne og statistikken starter forfra. Saldoen (gæld og forudbetaling) følger med. Sæson ${cur} kan ses i Hall of Fame.`
			)
		)
			return;
		seasonBusy = true;
		seasonMsg = null;
		try {
			await pb.send('/api/bk/seasons/close', { method: 'POST', body: { name } });
			await seasons.load();
			seasonMsg = { ok: true, text: `Sæson ${cur} er afsluttet, og sæson ${name} er i gang. 🎉` };
			seasonOpen = false;
		} catch (err) {
			seasonMsg = { ok: false, text: errorMessage(err) };
		} finally {
			seasonBusy = false;
		}
	}

	let monthlyMsg = $state('');
	async function runMonthly() {
		if (!confirm('Tildel månedlige automatiske bøder (fx S01 Sæsonbidrag) for denne måned til alle aktive spillere, der ikke allerede har fået dem?')) return;
		try {
			const res = await pb.send<{ created: number }>('/api/bk/monthly-fees', { method: 'POST', body: {} });
			monthlyMsg = res.created ? `${res.created} bøder oprettet.` : 'Alle har allerede fået denne måneds automatiske bøder.';
			loadRecent();
		} catch (err) {
			monthlyMsg = errorMessage(err);
		}
	}
</script>

<div class="grid cols-2">
	<section class="card">
		<h2>Giv bøde</h2>
		<form class="stack" onsubmit={submit}>
			<label>
				Bøde
				<select bind:value={typeId} required>
					<option value="" disabled>Vælg bøde…</option>
					{#each categories as c (c)}
						<optgroup label={c}>
							{#each types.filter((t) => t.category === c) as t (t.id)}
								<option value={t.id}>{t.code} · {t.description} — {formatKr(t.amount)} / {t.points} p</option>
							{/each}
						</optgroup>
					{/each}
				</select>
			</label>
			{#if type?.note}<p class="small muted note">ℹ️ {type.note}</p>{/if}

			<div class="row two">
				{#if type?.per_unit}
					<label>
						Antal ({type.unit_label || 'gange'})
						<input type="number" min="1" step="1" bind:value={quantity} />
					</label>
				{/if}
				<label>
					Dato
					<input type="date" bind:value={date} required />
				</label>
			</div>

			<div>
				<div class="row">
					<strong class="small">Spillere ({selected.length} valgt)</strong>
					<span class="spacer"></span>
					<button type="button" class="btn secondary small" onclick={() => (selected = players.map((p) => p.id))}>Alle</button>
					<button type="button" class="btn secondary small" onclick={() => (selected = [])}>Ingen</button>
				</div>
				<input class="search" placeholder="Søg spiller…" bind:value={search} />
				<div class="chips">
					{#each filteredPlayers as p (p.id)}
						<button type="button" class="chip" class:on={selected.includes(p.id)} onclick={() => toggle(p.id)}>
							{#if p.number}<span class="num">{p.number}</span>{/if}{p.name}
						</button>
					{/each}
				</div>
			</div>

			<label>
				Kommentar (valgfri)
				<input bind:value={comment} placeholder="Fx 'mod Ajax' eller '12 min for sent'" />
			</label>

			{#if type}
				<div class="summary">
					{selected.length || 0} × {formatKr(perPlayer)} = <strong>{formatKr(perPlayer * selected.length)}</strong>
					· {(type.points ?? 0) * qty} point pr. spiller
				</div>
			{/if}
			{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
			<button class="btn" disabled={busy}>{busy ? 'Gemmer…' : 'Giv bøde'}</button>
		</form>
	</section>

	<div>
		<section class="card">
			<h2>Månedens kåringer · {formatMonth(lastMonth)}</h2>
			{#if monthStats.length}
				<p class="small">
					<strong>Månedens duks</strong> (færrest bøder i beløb, ekskl. automatiske):
					{duksCandidates.map((c) => c.name).join(', ')} med {formatKr(duksCandidates[0]?.amount ?? 0)}
				</p>
				<div class="row">
					<button class="btn secondary small" onclick={() => prefill('F03', duksCandidates.map((c) => c.id))}>Giv F03 Månedens duks</button>
					<button class="btn secondary small" onclick={() => prefill('F02', [])}>Giv F02 Månedens Legende…</button>
				</div>
			{:else}
				<p class="muted small">Ingen data.</p>
			{/if}
		</section>

		<section class="card">
			<h2>Sæson {seasons.current?.name ?? ''}</h2>
			<p class="small muted">
				{#if seasons.current}Startede {formatDate(seasons.current.start_date)}.{/if}
				Når sæsonen afsluttes, starter rangliste, titler og statistik forfra. Saldoen følger med over i den nye sæson, og
				den gamle sæson gemmes i <a href="/saesoner">Hall of Fame</a>.
			</p>
			{#if seasonMsg}<div class="alert {seasonMsg.ok ? 'success' : 'error'}">{seasonMsg.text}</div>{/if}
			{#if seasonOpen}
				<form class="stack" onsubmit={closeSeason}>
					<label>
						Navn på den nye sæson
						<input bind:value={newSeasonName} maxlength="40" required />
					</label>
					<div class="row">
						<button class="btn danger" disabled={seasonBusy}>Afslut {seasons.current?.name ?? 'sæsonen'} og start ny</button>
						<button type="button" class="btn secondary" onclick={() => (seasonOpen = false)}>Annullér</button>
					</div>
				</form>
			{:else}
				<button
					class="btn secondary"
					onclick={() => {
						newSeasonName = suggestName();
						seasonMsg = null;
						seasonOpen = true;
					}}>Afslut sæson…</button
				>
			{/if}
		</section>

		<section class="card">
			<h2>Automatiske bøder</h2>
			<p class="small muted">
				S01 Sæsonbidrag tildeles automatisk alle aktive spillere den 1. i hver måned. Du kan også køre det manuelt
				for indeværende måned – ingen får det to gange.
			</p>
			<button class="btn secondary" onclick={runMonthly}>Kør månedlige bøder nu</button>
			{#if monthlyMsg}<p class="small">{monthlyMsg}</p>{/if}
		</section>

		<section class="card">
			<h2>Senest givet</h2>
			{#if recent.length === 0}
				<p class="empty">Ingen bøder endnu.</p>
			{:else}
				<table>
					<tbody>
						{#each recent as f (f.id)}
							<tr>
								<td>
									<strong>{f.expand?.player?.name}</strong>
									<div class="small muted">
										{f.expand?.fine_type?.code} {f.expand?.fine_type?.description}{f.quantity > 1 ? ` ×${f.quantity}` : ''} · {formatDate(f.date)}
									</div>
								</td>
								<td class="right amount">{formatKr(f.amount)}</td>
								<td class="right"><button class="btn danger small" onclick={() => remove(f)}>Slet</button></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</section>
	</div>
</div>

<style>
	.note {
		margin: -0.4rem 0 0;
	}
	.two {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
	}
	.search {
		margin: 0.5rem 0;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		max-height: 260px;
		overflow-y: auto;
	}
	.chip {
		border: 1px solid #cfd5e1;
		background: #fff;
		border-radius: 999px;
		padding: 0.4rem 0.8rem;
		cursor: pointer;
		font-size: 0.9rem;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: #fff;
	}
	.num {
		font-size: 0.75rem;
		font-weight: 700;
		opacity: 0.7;
	}
	.summary {
		background: #f3f6fc;
		border-radius: 8px;
		padding: 0.6rem 0.8rem;
		font-size: 0.9rem;
	}
</style>

<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import { page as appPage } from '$app/state';
	import type { Fine, User } from '$lib/types';
	import { formatKr, formatDate, periodLabels, periodStart, toPbDate, errorMessage, type Period } from '$lib/format';
	import Suggestions from '$lib/Suggestions.svelte';
	import FineSocial from '$lib/FineSocial.svelte';
	import { SocialState } from '$lib/social.svelte';
	import { seasons, seasonRange } from '$lib/seasons.svelte';

	const social = new SocialState();
	// Link fra en notifikation: /boeder?bode=<id> viser bøden øverst med kommentarerne åbne
	let focus = $state<Fine | null>(null);
	$effect(() => {
		const id = appPage.url.searchParams.get('bode');
		if (!id) return void (focus = null);
		pb.collection('fines')
			.getOne<Fine>(id, { expand: 'player,fine_type,issued_by' })
			.then((f) => {
				focus = f;
				social.load([f.id]);
			})
			.catch(() => (focus = null));
	});

	const PER_PAGE = 50;

	let players = $state<User[]>([]);
	let fines = $state<Fine[]>([]);
	let page = $state(1);
	let totalItems = $state(0);
	let loading = $state(false);
	let error = $state('');

	let player = $state('');
	// 'month' | 'season' | 'all' eller 's:<id>' for en tidligere sæson
	let period = $state<Period | `s:${string}`>('season');

	$effect(() => {
		pb.collection('users')
			.getFullList<User>({ sort: 'name', fields: 'id,name,active' })
			.then((u) => (players = u));
	});

	function buildFilter() {
		const parts: string[] = [];
		const params: Record<string, string> = {};
		if (player) {
			parts.push('player = {:player}');
			params.player = player;
		}
		const past = period.startsWith('s:') ? seasons.list.find((x) => x.id === period.slice(2)) : null;
		if (past) {
			const r = seasonRange(past);
			parts.push('date >= {:start}');
			params.start = toPbDate(r.from);
			if (r.to) {
				parts.push('date < {:end}');
				params.end = toPbDate(r.to);
			}
		} else {
			const start = periodStart(period as Period);
			if (start) {
				parts.push('date >= {:start}');
				params.start = toPbDate(start);
			}
		}
		return parts.length ? pb.filter(parts.join(' && '), params) : '';
	}

	async function load(reset = true) {
		loading = true;
		error = '';
		try {
			const p = reset ? 1 : page + 1;
			const res = await pb.collection('fines').getList<Fine>(p, PER_PAGE, {
				filter: buildFilter(),
				sort: '-date,-created',
				expand: 'player,fine_type,issued_by'
			});
			fines = reset ? res.items : [...fines, ...res.items];
			social.load(res.items.map((f) => f.id));
			page = p;
			totalItems = res.totalItems;
		} catch (err) {
			error = errorMessage(err);
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		// genindlæs når filtrene ændres
		player;
		period;
		load(true);
	});

	async function remove(f: Fine) {
		if (!confirm(`Slet bøden "${f.expand?.fine_type?.description}" til ${f.expand?.player?.name}?`)) return;
		try {
			await pb.collection('fines').delete(f.id);
			fines = fines.filter((x) => x.id !== f.id);
			totalItems -= 1;
		} catch (err) {
			alert(errorMessage(err));
		}
	}

	const shownSum = $derived(fines.reduce((s, f) => s + f.amount, 0));
</script>

<div class="row">
	<h1 class="page-title">Bøder</h1>
	<span class="spacer"></span>
	{#if auth.isAdmin}<a class="btn" href="/admin">+ Giv bøde</a>{/if}
</div>

{#if focus}
	<div class="card focus">
		<div class="row">
			<strong>{focus.expand?.player?.name}</strong>
			<span class="spacer"></span>
			<a class="small" href="/boeder">Luk</a>
		</div>
		<div>
			<span class="code">{focus.expand?.fine_type?.code}</span>
			{focus.expand?.fine_type?.description}{focus.quantity > 1 ? ` ×${focus.quantity}` : ''} ·
			<span class="amount">{formatKr(focus.amount)}</span>
		</div>
		<div class="small muted">{formatDate(focus.date)}{focus.comment ? ` · ${focus.comment}` : ''}</div>
		<FineSocial fineId={focus.id} {social} open />
	</div>
{/if}

<Suggestions onapproved={() => load(true)} />

<div class="card filters">
	<label>
		Spiller
		<select bind:value={player}>
			<option value="">Alle spillere</option>
			{#if auth.user}<option value={auth.user.id}>Mig selv</option>{/if}
			{#each players as p (p.id)}
				<option value={p.id}>{p.name}{p.active ? '' : ' (inaktiv)'}</option>
			{/each}
		</select>
	</label>
	<label>
		Periode
		<select bind:value={period}>
			{#each Object.entries(periodLabels) as [k, l] (k)}
				<option value={k}>{k === 'season' && seasons.current ? `Sæson ${seasons.current.name}` : l}</option>
			{/each}
			{#each seasons.list.filter((x) => x.end_date) as x (x.id)}
				<option value="s:{x.id}">Sæson {x.name}</option>
			{/each}
		</select>
	</label>
</div>

<div class="card">
	{#if error}<div class="alert error">{error}</div>{/if}
	<p class="small muted">
		{totalItems} bøder{fines.length < totalItems ? ` (viser ${fines.length})` : ''} · {formatKr(shownSum)}
	</p>
	{#if !loading && fines.length === 0}
		<p class="empty">Ingen bøder fundet.</p>
	{:else}
		<ul class="list only-mobile">
			{#each fines as f (f.id)}
				<li>
					<div>
						<strong>{f.expand?.player?.name}</strong>
						<div>
							<span class="code">{f.expand?.fine_type?.code}</span>
							{f.expand?.fine_type?.description}{f.quantity > 1 ? ` ×${f.quantity}` : ''}
						</div>
						<div class="small muted">{formatDate(f.date)} · {f.points} p{f.comment ? ` · ${f.comment}` : ''}</div>
						{#if !f.expand?.fine_type?.auto_monthly}<FineSocial fineId={f.id} {social} />{/if}
					</div>
					<div class="end">
						<span class="amount">{formatKr(f.amount)}</span>
						{#if auth.isAdmin}<button class="btn danger small" onclick={() => remove(f)}>Slet</button>{/if}
					</div>
				</li>
			{/each}
		</ul>
		<div class="table-wrap only-desktop">
			<table>
				<thead>
					<tr>
						<th>Dato</th>
						<th>Spiller</th>
						<th>Bøde</th>
						<th class="right">Point</th>
						<th class="right">Beløb</th>
						{#if auth.isAdmin}<th></th>{/if}
					</tr>
				</thead>
				<tbody>
					{#each fines as f (f.id)}
						<tr>
							<td class="nowrap">{formatDate(f.date)}</td>
							<td>{f.expand?.player?.name}</td>
							<td>
								<span class="code">{f.expand?.fine_type?.code}</span>
								{f.expand?.fine_type?.description}
								{#if f.quantity > 1}<span class="badge">×{f.quantity}</span>{/if}
								{#if f.comment}<div class="small muted">{f.comment}</div>{/if}
								{#if !f.expand?.fine_type?.auto_monthly}<FineSocial fineId={f.id} {social} />{/if}
							</td>
							<td class="right">{f.points}</td>
							<td class="right amount">{formatKr(f.amount)}</td>
							{#if auth.isAdmin}
								<td class="right"><button class="btn danger small" onclick={() => remove(f)}>Slet</button></td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if fines.length < totalItems}
			<div class="more">
				<button class="btn secondary" disabled={loading} onclick={() => load(false)}>Vis flere</button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.focus {
		border-left: 4px solid var(--navy);
	}
	.filters {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}
	.nowrap {
		white-space: nowrap;
	}
	.more {
		text-align: center;
		margin-top: 1rem;
	}
</style>

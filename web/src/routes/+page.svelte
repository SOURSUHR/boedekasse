<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import type { Balance, Fine } from '$lib/types';
	import PayMobilePay from '$lib/PayMobilePay.svelte';
	import FineSocial from '$lib/FineSocial.svelte';
	import { SocialState } from '$lib/social.svelte';
	import { computeBadges, loadStatData, type Badge } from '$lib/stats';
	import {
		formatKr,
		formatDate,
		periodLabels,
		periodStart,
		toPbDate,
		seasonLabel,
		type Period
	} from '$lib/format';

	let balances = $state<Balance[]>([]);
	let periodFines = $state<Fine[]>([]);
	let recent = $state<Fine[]>([]);
	let loading = $state(true);
	let badges = $state<Map<string, Badge[]>>(new Map());
	let pendingSuggestions = $state(0);
	const social = new SocialState();

	let period = $state<Period>('season');
	let metric = $state<'points' | 'amount'>('points');

	async function loadBase() {
		const [b, r] = await Promise.all([
			pb.collection('balances').getFullList<Balance>({ sort: 'name' }),
			pb.collection('fines').getList<Fine>(1, 8, { sort: '-date,-created', expand: 'player,fine_type' })
		]);
		balances = b;
		recent = r.items;
		social.load(r.items.map((f) => f.id));
		loadStatData()
			.then((d) => (badges = computeBadges(d)))
			.catch(() => {});
		pb.collection('fine_suggestions')
			.getList(1, 1, { filter: 'status = "pending"', fields: 'id' })
			.then((x) => (pendingSuggestions = x.totalItems))
			.catch(() => {});
	}

	async function loadPeriod(p: Period) {
		const start = periodStart(p);
		if (!start) {
			periodFines = [];
			return;
		}
		periodFines = await pb.collection('fines').getFullList<Fine>({
			filter: pb.filter('date >= {:start}', { start: toPbDate(start) }),
			fields: 'player,amount,points'
		});
	}

	$effect(() => {
		loadBase().finally(() => (loading = false));
	});

	$effect(() => {
		loadPeriod(period);
	});

	const me = $derived(balances.find((b) => b.id === auth.user?.id));

	const totals = $derived({
		fines: balances.reduce((s, b) => s + b.fines_total, 0),
		paid: balances.reduce((s, b) => s + b.paid_total, 0),
		outstanding: balances.reduce((s, b) => s + Math.max(0, b.balance), 0)
	});

	const leaderboard = $derived.by(() => {
		const rows = new Map<string, { id: string; name: string; points: number; amount: number; count: number }>();
		for (const b of balances) {
			if (!b.active) continue;
			rows.set(b.id, { id: b.id, name: b.name, points: 0, amount: 0, count: 0 });
		}
		if (period === 'all') {
			for (const b of balances) {
				const r = rows.get(b.id);
				if (r) Object.assign(r, { points: b.points_total, amount: b.fines_total, count: b.fines_count });
			}
		} else {
			for (const f of periodFines) {
				const r = rows.get(f.player);
				if (!r) continue;
				r.points += f.points;
				r.amount += f.amount;
				r.count += 1;
			}
		}
		const key = metric;
		return [...rows.values()].sort((a, b) => b[key] - a[key] || b.count - a.count || a.name.localeCompare(b.name));
	});

	const debtors = $derived(balances.filter((b) => b.balance > 0).sort((a, b) => b.balance - a.balance));
</script>

<h1>Hej {auth.user?.name?.split(' ')[0] || 'spiller'} 👋</h1>

{#if pendingSuggestions > 0}
	<a class="alert info notice" href="/boeder#forslag">
		🕵️ {pendingSuggestions === 1 ? 'Der er 1 bødeforslag' : `Der er ${pendingSuggestions} bødeforslag`}, der venter{auth.isAdmin
			? ' på din godkendelse'
			: ''} →
	</a>
{/if}

{#if loading}
	<p class="muted">Indlæser…</p>
{:else}
	<div class="grid cols-3 stats">
		<div class="card stat mine">
			<span class="label">{(me?.balance ?? 0) < 0 ? 'Indbetalt på forskud' : 'Du skylder'}</span>
			<span class="value" class:red={(me?.balance ?? 0) > 0} class:green={(me?.balance ?? 0) <= 0}>
				{formatKr(Math.abs(me?.balance ?? 0))}
			</span>
			{#if (me?.balance ?? 0) < 0}
				<span class="small green">Bruges til dine kommende bøder – udbetales ikke.</span>
			{/if}
			<span class="small muted">
				{me?.fines_count ?? 0} bøder · {me?.points_total ?? 0} point · betalt {formatKr(me?.paid_total ?? 0)}
			</span>
			<PayMobilePay amount={Math.max(0, me?.balance ?? 0)} />
			{#if auth.user && (badges.get(auth.user.id)?.length ?? 0) > 0}
				<div class="my-badges">
					{#each badges.get(auth.user.id) ?? [] as b (b.id)}
						<span class="pill" title={b.desc}>{b.emoji} {b.title}</span>
					{/each}
				</div>
			{/if}
			<div class="links small">
				<a href="/statistik">📊 Min statistik</a>
				<a href="/wrapped">🎁 Sæson-Wrapped</a>
				<a href="/saesoner">🏅 Hall of Fame</a>
			</div>
		</div>
		<div class="card stat">
			<span class="label">Bødekassen i alt</span>
			<span class="value">{formatKr(totals.fines)}</span>
			<span class="small muted">Indbetalt: {formatKr(totals.paid)} · <a href="/kasse">Se kassen og udgifter</a></span>
		</div>
		<div class="card stat">
			<span class="label">Udestående</span>
			<span class="value red">{formatKr(totals.outstanding)}</span>
			<span class="small muted">{debtors.length} spillere skylder penge</span>
		</div>
	</div>

	<div class="grid cols-2">
		<section class="card">
			<div class="row head">
				<h2>Rangliste</h2>
				<span class="spacer"></span>
				<div class="tabs">
					<button class:active={metric === 'points'} onclick={() => (metric = 'points')}>Point</button>
					<button class:active={metric === 'amount'} onclick={() => (metric = 'amount')}>Beløb</button>
				</div>
			</div>
			<div class="tabs period">
				{#each Object.entries(periodLabels) as [key, label] (key)}
					<button class:active={period === key} onclick={() => (period = key as Period)}>
						{key === 'season' ? `${label} ${seasonLabel()}` : label}
					</button>
				{/each}
			</div>
			{#if leaderboard.length === 0}
				<p class="empty">Ingen spillere endnu.</p>
			{:else}
				<table>
					<tbody>
						{#each leaderboard as r, i (r.id)}
							<tr class:me={r.id === auth.user?.id}>
								<td class="rank" class:top={i < 3 && r[metric] > 0}>
									{i === 0 && r[metric] > 0 ? '🏆' : i + 1}
								</td>
								<td>
									<a class="plain" href="/statistik?spiller={r.id}">{r.name}</a>
									{#each badges.get(r.id) ?? [] as b (b.id)}
										<span class="bdg" title="{b.title}: {b.desc}">{b.emoji}</span>
									{/each}
								</td>
								<td class="right muted small nowrap">{r.count} stk.</td>
								<td class="right nowrap"><strong>{metric === 'points' ? `${r.points} p` : formatKr(r.amount)}</strong></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</section>

		<div>
			<section class="card">
				<h2>Seneste bøder</h2>
				{#if recent.length === 0}
					<p class="empty">Ingen bøder endnu – endnu…</p>
				{:else}
					<ul class="feed">
						{#each recent as f (f.id)}
							<li>
								<div>
									<strong>{f.expand?.player?.name}</strong>
									<span class="muted">· {f.expand?.fine_type?.description}{f.quantity > 1 ? ` ×${f.quantity}` : ''}</span>
									<div class="small muted">
										{formatDate(f.date)}{f.comment ? ` · ${f.comment}` : ''}
									</div>
									{#if !f.expand?.fine_type?.auto_monthly}<FineSocial fineId={f.id} {social} />{/if}
								</div>
								<span class="amount">{formatKr(f.amount)}</span>
							</li>
						{/each}
					</ul>
					<a href="/boeder" class="small">Se alle bøder →</a>
				{/if}
			</section>

			<section class="card">
				<h2>Skyldnerlisten</h2>
				{#if debtors.length === 0}
					<p class="empty">Alle har betalt. Imponerende! 🍺</p>
				{:else}
					<table>
						<tbody>
							{#each debtors as d (d.id)}
								<tr class:me={d.id === auth.user?.id}>
									<td>{d.name}</td>
									<td class="right red"><strong>{formatKr(d.balance)}</strong></td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</section>
		</div>
	</div>
{/if}

<style>
	.nowrap {
		white-space: nowrap;
	}
	.notice {
		display: block;
		text-decoration: none;
		font-weight: 600;
		margin-bottom: 1rem;
	}
	.my-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: 0.5rem;
	}
	.pill {
		background: #fff7e0;
		border: 1px solid #f1d58a;
		border-radius: 999px;
		padding: 0.1rem 0.55rem;
		font-size: 0.8rem;
		font-weight: 600;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1rem;
		margin-top: 0.6rem;
	}
	.links a {
		font-weight: 600;
		text-decoration: none;
	}
	a.plain {
		color: inherit;
		text-decoration: none;
	}
	a.plain:hover {
		text-decoration: underline;
	}
	.bdg {
		font-size: 0.85rem;
		margin-left: 0.15rem;
		cursor: help;
	}
	@media (max-width: 759px) {
		.stats {
			grid-template-columns: 1fr 1fr;
			gap: 0.75rem;
		}
		.stats .mine {
			grid-column: 1 / -1;
		}
		.stats .card:not(.mine) .value {
			font-size: 1.2rem;
		}
	}
	.mine {
		border-left: 4px solid var(--navy);
	}
	.head {
		margin-bottom: 0.5rem;
	}
	.head h2 {
		margin: 0;
	}
	.period {
		margin-bottom: 0.75rem;
	}
	tr.me td {
		background: #eef3ff;
	}
	.feed {
		list-style: none;
		margin: 0 0 0.75rem;
		padding: 0;
	}
	.feed li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.55rem 0;
		border-bottom: 1px solid var(--line);
	}
	.feed li:last-child {
		border-bottom: 0;
	}
</style>

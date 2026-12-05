<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import { formatKr, formatDate, seasonLabel, errorMessage } from '$lib/format';
	import { computeBadges, loadStatData, playerStats, SEASON_MONTHS, type Badge, type StatData } from '$lib/stats';

	let data = $state<StatData | null>(null);
	let error = $state('');

	$effect(() => {
		loadStatData()
			.then((d) => (data = d))
			.catch((e) => (error = errorMessage(e)));
	});

	const playerId = $derived(page.url.searchParams.get('spiller') || auth.user?.id || '');
	const stats = $derived(data && playerId ? playerStats(data, playerId) : null);
	const badges = $derived(data ? computeBadges(data) : new Map<string, Badge[]>());
	const myBadges = $derived(badges.get(playerId) ?? []);
	const isMe = $derived(playerId === auth.user?.id);
	const maxMonth = $derived(Math.max(1, ...(stats?.months ?? [0])));
	const players = $derived((data?.balances ?? []).filter((b) => b.active || b.id === playerId));

	// Holdets titler: hvem har hvilket badge
	const titles = $derived.by(() => {
		const m = new Map<string, { badge: Badge; names: string[] }>();
		const names = new Map((data?.balances ?? []).map((b) => [b.id, b.name]));
		for (const [id, list] of badges) {
			for (const b of list) {
				const t = m.get(b.id) ?? { badge: b, names: [] };
				t.names.push(names.get(id) ?? '?');
				m.set(b.id, t);
			}
		}
		return [...m.values()];
	});

	function pick(e: Event) {
		const id = (e.target as HTMLSelectElement).value;
		goto(id === auth.user?.id ? '/statistik' : `/statistik?spiller=${id}`, { replaceState: true, noScroll: true });
	}

	const diff = $derived(stats ? stats.amount - stats.teamAvgAmount : 0);
</script>

<div class="row">
	<h1 class="page-title">Statistik {seasonLabel()}</h1>
	<span class="spacer"></span>
	<a class="btn secondary small" href="/wrapped">🎁 Sæson-Wrapped</a>
</div>

{#if error}
	<div class="alert error">{error}</div>
{:else if !data}
	<p class="muted">Indlæser…</p>
{:else}
	<div class="card">
		<label>
			Spiller
			<select value={playerId} onchange={pick}>
				{#each players as p (p.id)}
					<option value={p.id}>{p.name}{p.id === auth.user?.id ? ' (mig)' : ''}</option>
				{/each}
			</select>
		</label>
	</div>

	{#if !stats}
		<p class="empty">Spilleren findes ikke.</p>
	{:else}
		{#if myBadges.length}
			<div class="card badges">
				{#each myBadges as b (b.id)}
					<div class="badge-card">
						<span class="emoji">{b.emoji}</span>
						<div>
							<strong>{b.title}</strong>
							<div class="small muted">{b.desc}</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}

		<div class="grid cols-3 tiles">
			<div class="card stat">
				<span class="label">Placering</span>
				<span class="value">{stats.points > 0 ? `nr. ${stats.rank}` : '–'}</span>
				<span class="small muted">af {stats.of} · {stats.points} point</span>
			</div>
			<div class="card stat">
				<span class="label">Bøder</span>
				<span class="value">{stats.count}</span>
				<span class="small muted">for {formatKr(stats.amount)}</span>
			</div>
			<div class="card stat">
				<span class="label">I forhold til holdet</span>
				<span class="value" class:red={diff > 0} class:green={diff <= 0}>{diff > 0 ? '+' : ''}{formatKr(diff)}</span>
				<span class="small muted">gennemsnit {formatKr(stats.teamAvgAmount)}</span>
			</div>
		</div>

		<div class="grid cols-2">
			<section class="card">
				<h2>Bøder pr. måned</h2>
				<div class="chart" role="img" aria-label="Bøder i kroner pr. måned i sæsonen">
					{#each stats.months as v, i (i)}
						<div class="col" title="{SEASON_MONTHS[i]}: {formatKr(v)}">
							<span class="v">{v ? v : ''}</span>
							<div class="bar" style="height: {(v / maxMonth) * 100}%"></div>
							<span class="m">{SEASON_MONTHS[i]}</span>
						</div>
					{/each}
				</div>
				{#if stats.categories.length}
					<div class="cats small">
						{#each stats.categories as c (c.name)}
							<span><span class="badge {c.name}">{c.name}</span> {formatKr(c.amount)}</span>
						{/each}
					</div>
				{/if}
			</section>

			<section class="card">
				<h2>Fun facts</h2>
				{#if stats.count === 0}
					<p class="empty">{isMe ? 'Du har' : `${stats.name.split(' ')[0]} har`} ingen bøder i sæsonen. Mistænkeligt. 😇</p>
				{:else}
					<ul class="facts">
						{#if stats.favorite}
							<li>❤️ <span>Yndlingsbøde</span><strong>{stats.favorite.description} ×{stats.favorite.n}</strong></li>
						{/if}
						{#if stats.biggest}
							<li>💥 <span>Dyreste bøde</span><strong>{stats.biggest.description} ({formatKr(stats.biggest.amount)})</strong></li>
						{/if}
						{#if stats.worstMonth}
							<li>📅 <span>Værste måned</span><strong>{stats.worstMonth.label} ({formatKr(stats.worstMonth.amount)})</strong></li>
						{/if}
						{#if stats.busiestDay}
							<li>🎩 <span>Vildeste dag</span><strong>{formatDate(stats.busiestDay.date.toISOString())} ({stats.busiestDay.n} bøder)</strong></li>
						{/if}
						{#if stats.daysSinceLast !== null}
							<li>⏳ <span>Siden sidste bøde</span><strong>{stats.daysSinceLast === 0 ? 'i dag' : `${stats.daysSinceLast} dage`}</strong></li>
						{/if}
					</ul>
				{/if}
				<ul class="facts money">
					<li>🗓️ <span>Sæsonbidrag</span><strong>{formatKr(stats.seasonFees)}</strong></li>
					<li>💰 <span>Betalt i sæsonen</span><strong>{formatKr(stats.paid)}</strong></li>
					<li>
						🧾 <span>Saldo</span>
						<strong class:red={stats.balance > 0} class:green={stats.balance <= 0}>
							{stats.balance > 0 ? `skylder ${formatKr(stats.balance)}` : 'gældfri'}
						</strong>
					</li>
				</ul>
			</section>
		</div>

		{#if titles.length}
			<section class="card">
				<h2>Holdets titler</h2>
				<ul class="facts">
					{#each titles as t (t.badge.id)}
						<li>
							{t.badge.emoji} <span>{t.badge.title} <small class="muted">· {t.badge.desc}</small></span>
							<strong>{t.names.length > 4 ? `${t.names.length} spillere` : t.names.join(', ')}</strong>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
{/if}

<style>
	.badges {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 0.6rem;
		background: linear-gradient(135deg, #fffaf0, #fff);
	}
	.badge-card {
		display: flex;
		gap: 0.6rem;
		align-items: center;
	}
	.badge-card .emoji {
		font-size: 1.8rem;
	}
	@media (max-width: 759px) {
		.tiles {
			grid-template-columns: 1fr 1fr 1fr;
			gap: 0.5rem;
		}
		.tiles .value {
			font-size: 1.1rem;
		}
	}
	.chart {
		display: grid;
		grid-template-columns: repeat(12, 1fr);
		gap: 0.25rem;
		height: 160px;
		align-items: end;
	}
	.col {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		height: 100%;
		min-width: 0;
	}
	.bar {
		width: 100%;
		max-width: 26px;
		background: var(--navy);
		border-radius: 4px 4px 0 0;
		min-height: 2px;
	}
	.v {
		font-size: 0.6rem;
		color: var(--muted);
		margin-bottom: 2px;
	}
	.m {
		font-size: 0.65rem;
		color: var(--muted);
		margin-top: 3px;
	}
	.cats {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 0.75rem;
	}
	.facts {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.facts li {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		padding: 0.45rem 0;
		border-bottom: 1px solid var(--line);
	}
	.facts li span {
		flex: 1;
		color: var(--muted);
	}
	.facts li strong {
		text-align: right;
	}
	.money {
		margin-top: 0.75rem;
	}
</style>

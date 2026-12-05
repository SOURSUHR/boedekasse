<script lang="ts">
	import { formatKr, formatDate, errorMessage } from '$lib/format';
	import { computeBadges, loadStatData, sliceData, teamStats, type Badge, type StatData } from '$lib/stats';
	import { seasons, seasonRange, type Season } from '$lib/seasons.svelte';

	// Hall of Fame: hver sæsons vindere, titler og tal
	let all = $state<StatData | null>(null);
	let error = $state('');

	$effect(() => {
		const oldest = seasons.list[seasons.list.length - 1];
		const from = oldest ? seasonRange(oldest).from : new Date(Date.UTC(2000, 0, 1));
		loadStatData(from, null)
			.then((d) => (all = d))
			.catch((e) => (error = errorMessage(e)));
	});

	function summary(s: Season) {
		if (!all) return null;
		const r = seasonRange(s);
		const d = sliceData(all, r.from, r.to);
		const team = teamStats(d);
		const names = new Map(d.balances.map((b) => [b.id, b.name]));
		const titles = new Map<string, { badge: Badge; names: string[] }>();
		for (const [id, list] of computeBadges(d)) {
			for (const b of list) {
				if (b.id === 'king') continue;
				const t = titles.get(b.id) ?? { badge: b, names: [] };
				t.names.push(names.get(id) ?? '?');
				titles.set(b.id, t);
			}
		}
		return { team, titles: [...titles.values()], range: r };
	}

	const cards = $derived(seasons.list.map((s) => ({ season: s, sum: summary(s) })));
	const q = (s: Season) => (s.end_date ? `?saeson=${s.id}` : '');
</script>

<div class="row">
	<h1 class="page-title">🏅 Hall of Fame</h1>
</div>
<p class="muted small intro">Hver sæsons bødekonge, titler og tal. En ny sæson starter, når bødekassen afslutter den gamle – gæld følger med.</p>

{#if error}
	<div class="alert error">{error}</div>
{:else if !all}
	<p class="muted">Indlæser…</p>
{:else}
	{#each cards as { season: s, sum } (s.id)}
		{#if sum}
			<section class="card season" class:now={!s.end_date}>
				<div class="row">
					<h2>Sæson {s.name}</h2>
					{#if !s.end_date}<span class="badge live">I gang</span>{/if}
					<span class="spacer"></span>
					<span class="small muted">
						{formatDate(s.start_date)} – {s.end_date ? formatDate(s.end_date) : 'nu'}
					</span>
				</div>

				{#if sum.team.count === 0}
					<p class="empty">Ingen bøder i denne sæson.</p>
				{:else}
					<div class="podium">
						{#each sum.team.top as t, i (t.id)}
							<a class="place p{i + 1}" href="/statistik?spiller={t.id}{s.end_date ? `&saeson=${s.id}` : ''}">
								<span class="medal">{['🏆', '🥈', '🥉'][i]}</span>
								<strong>{t.name}</strong>
								<span class="small muted">{t.points} point</span>
							</a>
						{/each}
					</div>
					{#if !s.end_date}<p class="small muted center">Fører lige nu – sæsonen er ikke slut endnu.</p>{/if}

					<ul class="facts">
						<li>💰 <span>Bøder i alt</span><strong>{sum.team.count} stk. · {formatKr(sum.team.amount)}</strong></li>
						{#if sum.team.topTypes[0]}
							<li>🔁 <span>Mest givne bøde</span><strong>{sum.team.topTypes[0].description} ({sum.team.topTypes[0].n}×)</strong></li>
						{/if}
						{#if sum.team.wildestDay}
							<li>📅 <span>Vildeste dag</span><strong>{formatDate(sum.team.wildestDay.date.toISOString())} ({formatKr(sum.team.wildestDay.amount)})</strong></li>
						{/if}
						{#each sum.titles as t (t.badge.id)}
							<li>
								{t.badge.emoji} <span>{t.badge.title}</span>
								<strong>{t.names.length > 3 ? `${t.names.length} spillere` : t.names.join(', ')}</strong>
							</li>
						{/each}
					</ul>
				{/if}
				<div class="links small">
					<a href="/statistik{q(s)}">📊 Statistik</a>
					<a href="/wrapped{q(s)}">🎁 Wrapped</a>
				</div>
			</section>
		{/if}
	{/each}
{/if}

<style>
	.intro {
		margin-top: -0.25rem;
	}
	h2 {
		margin: 0;
	}
	.season.now {
		border-left: 4px solid var(--navy);
	}
	.live {
		background: #e6f4ea;
		color: var(--green);
		margin-left: 0.5rem;
	}
	.podium {
		display: grid;
		grid-template-columns: 1fr 1.2fr 1fr;
		align-items: end;
		gap: 0.5rem;
		margin: 1rem 0 0.5rem;
	}
	.place {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 0.15rem;
		padding: 0.75rem 0.4rem;
		border-radius: 12px;
		background: #f3f5f9;
		color: inherit;
		text-decoration: none;
	}
	.place strong {
		font-size: 0.9rem;
		line-height: 1.2;
	}
	.p1 {
		order: 2;
		background: linear-gradient(160deg, #fff4cc, #ffe08a);
		padding-top: 1.25rem;
		padding-bottom: 1.25rem;
	}
	.p2 {
		order: 1;
	}
	.p3 {
		order: 3;
	}
	.medal {
		font-size: 1.8rem;
	}
	.p1 .medal {
		font-size: 2.4rem;
	}
	.center {
		text-align: center;
		margin: 0;
	}
	.facts {
		list-style: none;
		margin: 0.75rem 0 0;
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
	.links {
		display: flex;
		gap: 1rem;
		margin-top: 0.75rem;
		font-weight: 600;
	}
	.links a {
		text-decoration: none;
	}
</style>

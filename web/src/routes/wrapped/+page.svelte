<script lang="ts">
	import { page } from '$app/state';
	import { auth } from '$lib/auth.svelte';
	import { formatKr, formatDate, errorMessage } from '$lib/format';
	import { computeBadges, loadStatData, playerStats, teamStats, type StatData } from '$lib/stats';
	import { seasons, seasonRange } from '$lib/seasons.svelte';

	let data = $state<StatData | null>(null);
	let error = $state('');
	let step = $state(0);
	let shareMsg = $state('');

	const season = $derived(seasons.byId(page.url.searchParams.get('saeson')));
	const seasonLabel = () => season?.name ?? '';
	$effect(() => {
		const s = season;
		data = null;
		step = 0;
		const r = s ? seasonRange(s) : { from: undefined, to: null };
		loadStatData(r.from, r.to)
			.then((d) => (data = d))
			.catch((e) => (error = errorMessage(e)));
	});

	const playerId = $derived(page.url.searchParams.get('spiller') || auth.user?.id || '');
	const me = $derived(data ? playerStats(data, playerId) : null);
	const team = $derived(data ? teamStats(data) : null);
	const badges = $derived(data ? (computeBadges(data).get(playerId) ?? []) : []);
	const first = $derived(me?.name.split(' ')[0] ?? '');

	type Slide = { bg: string; kicker: string; big: string; text: string; list?: string[] };

	const slides = $derived.by<Slide[]>(() => {
		if (!me || !team) return [];
		const s: Slide[] = [
			{
				bg: 'navy',
				kicker: `Sæson ${seasonLabel()}`,
				big: `${first}s Bødekasse Wrapped`,
				text: data?.past ? 'Tryk for at mindes, hvordan sæsonen gik. 🍺' : 'Tryk for at se, hvordan din sæson er gået indtil nu. 🍺'
			}
		];
		if (me.count === 0) {
			s.push({ bg: 'green', kicker: 'Din sæson', big: '0 bøder', text: 'Ingen bøder i hele sæsonen. Enten er du en engel – eller også er du god til at gemme dig. 😇' });
		} else {
			const vs = me.amount - me.teamAvgAmount;
			s.push({
				bg: 'red',
				kicker: 'Din sæson',
				big: `${me.count} bøder`,
				text: `Det blev til ${formatKr(me.amount)} og ${me.points} point. Det er ${formatKr(Math.abs(vs))} ${vs >= 0 ? 'mere' : 'mindre'} end holdets gennemsnit.`
			});
			if (me.favorite)
				s.push({
					bg: 'purple',
					kicker: 'Din yndlingsbøde',
					big: me.favorite.description,
					text: `${me.favorite.n} gange. Den sidder i blodet.`
				});
			if (me.worstMonth)
				s.push({
					bg: 'amber',
					kicker: 'Din værste måned',
					big: me.worstMonth.label,
					text:
						`${formatKr(me.worstMonth.amount)} i bøder.` +
						(me.busiestDay ? ` Og ${formatDate(me.busiestDay.date.toISOString())} fik du hele ${me.busiestDay.n} bøder på én dag.` : '')
				});
			s.push({
				bg: 'navy',
				kicker: 'Ranglisten',
				big: `Nr. ${me.rank} af ${me.of}`,
				text: me.rank === 1 ? 'Du er sæsonens bødekonge. Tillykke(?) 🏆' : me.rank <= 3 ? 'Lige i toppen. Hold fast! 🔥' : me.rank > me.of / 2 ? 'Pænt og ordentligt. Næsten for pænt.' : 'Solidt midterfelt.'
			});
		}
		if (badges.length)
			s.push({
				bg: 'gold',
				kicker: 'Dine titler',
				big: badges.map((b) => b.emoji).join(' '),
				text: '',
				list: badges.map((b) => `${b.emoji} ${b.title} – ${b.desc}`)
			});
		s.push({
			bg: 'teal',
			kicker: 'Holdet',
			big: formatKr(team.amount),
			text: `${team.count} bøder i sæsonen (plus ${formatKr(team.seasonFees)} i sæsonbidrag). Holdet har betalt ${formatKr(team.paid)} ind.`,
			list: [
				...team.top.map((t, i) => `${['🥇', '🥈', '🥉'][i]} ${t.name} – ${t.points} p`),
				...(team.topTypes[0] ? [`🔁 Mest givne bøde: ${team.topTypes[0].description} (${team.topTypes[0].n}×)`] : []),
				...(team.wildestDay ? [`📅 Vildeste dag: ${formatDate(team.wildestDay.date.toISOString())} (${formatKr(team.wildestDay.amount)})`] : [])
			]
		});
		s.push({
			bg: 'navy',
			kicker: 'Det var det',
			big: 'Skål! 🍻',
			text: data?.past
				? 'Tak for en god sæson – og for bidraget til kassen.'
				: me.balance > 0
					? `PS: Du skylder stadig ${formatKr(me.balance)}. Bødekassen glemmer intet.`
					: 'Og du skylder ikke en krone. Respekt.'
		});
		return s;
	});

	const slide = $derived(slides[step]);

	function next() {
		if (step < slides.length - 1) step++;
	}
	function prev() {
		if (step > 0) step--;
	}
	function tap(e: MouseEvent) {
		const el = e.currentTarget as HTMLElement;
		const x = e.clientX - el.getBoundingClientRect().left;
		if (x < el.clientWidth / 3) prev();
		else next();
	}
	function key(e: KeyboardEvent) {
		if (e.key === 'ArrowRight' || e.key === ' ') next();
		if (e.key === 'ArrowLeft') prev();
	}

	async function share() {
		if (!me || !team) return;
		const lines = [
			`🎁 Min Bødekasse Wrapped ${seasonLabel()}`,
			me.count ? `${me.count} bøder for ${formatKr(me.amount)} – nr. ${me.rank} af ${me.of}` : '0 bøder – ren engel 😇',
			me.favorite ? `Yndlingsbøde: ${me.favorite.description} (${me.favorite.n}×)` : '',
			badges.length ? `Titler: ${badges.map((b) => `${b.emoji} ${b.title}`).join(', ')}` : '',
			`Holdet: ${formatKr(team.amount)} i bøder`
		].filter(Boolean);
		const text = lines.join('\n');
		shareMsg = '';
		try {
			if (navigator.share) await navigator.share({ title: 'Bødekasse Wrapped', text });
			else {
				await navigator.clipboard.writeText(text);
				shareMsg = 'Kopieret – sæt den ind i holdets chat!';
			}
		} catch {
			/* brugeren lukkede delingen */
		}
	}
</script>

<svelte:window onkeydown={key} />

{#if error}
	<div class="alert error">{error}</div>
{:else if !slide}
	<p class="muted">Pakker din sæson ind… 🎁</p>
{:else}
	<div class="progress">
		{#each slides as _, i (i)}
			<span class:done={i <= step}></span>
		{/each}
	</div>
	<button class="story {slide.bg}" onclick={tap} aria-label="Næste">
		{#key step}
			<div class="content">
				<span class="kicker">{slide.kicker}</span>
				<span class="big">{slide.big}</span>
				{#if slide.text}<p>{slide.text}</p>{/if}
				{#if slide.list}
					<ul>
						{#each slide.list as l (l)}<li>{l}</li>{/each}
					</ul>
				{/if}
			</div>
		{/key}
		<span class="hint">{step < slides.length - 1 ? 'Tryk for næste →' : ''}</span>
	</button>
	<div class="row controls">
		<button class="btn secondary small" onclick={prev} disabled={step === 0}>← Tilbage</button>
		<span class="spacer"></span>
		{#if step === slides.length - 1}
			<button class="btn small" onclick={() => (step = 0)}>Se igen</button>
		{/if}
		<button class="btn small" onclick={share}>Del</button>
	</div>
	{#if shareMsg}<div class="alert success small">{shareMsg}</div>{/if}
	<p class="small muted center">
		<a href="/statistik?{new URLSearchParams({ spiller: playerId, ...(season ? { saeson: season.id } : {}) })}">Se al statistikken →</a>
		· <a href="/saesoner">🏅 Hall of Fame</a>
	</p>
{/if}

<style>
	.progress {
		display: flex;
		gap: 4px;
		margin-bottom: 0.5rem;
	}
	.progress span {
		flex: 1;
		height: 4px;
		border-radius: 2px;
		background: var(--line);
	}
	.progress span.done {
		background: var(--navy);
	}
	.story {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		width: 100%;
		min-height: min(70vh, 560px);
		border: 0;
		border-radius: 20px;
		padding: 2rem 1.5rem 1rem;
		color: #fff;
		text-align: left;
		cursor: pointer;
		font: inherit;
		box-shadow: var(--shadow);
		-webkit-tap-highlight-color: transparent;
	}
	.navy {
		background: linear-gradient(160deg, #1f3864, #2348c2);
	}
	.red {
		background: linear-gradient(160deg, #8e1b1b, #e0483e);
	}
	.purple {
		background: linear-gradient(160deg, #4a1f80, #a53bd6);
	}
	.amber {
		background: linear-gradient(160deg, #a35400, #f2a516);
	}
	.gold {
		background: linear-gradient(160deg, #7a5b00, #e8b923);
	}
	.teal {
		background: linear-gradient(160deg, #0b5d5a, #1fb39e);
	}
	.green {
		background: linear-gradient(160deg, #135e33, #2fbf68);
	}
	.content {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin: auto 0;
		animation: pop 0.45s ease-out;
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(14px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
	.kicker {
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.8rem;
		font-weight: 700;
		opacity: 0.85;
	}
	.big {
		font-size: clamp(2rem, 9vw, 3.2rem);
		font-weight: 800;
		line-height: 1.05;
		word-break: break-word;
	}
	.content p {
		font-size: 1.1rem;
		margin: 0;
		opacity: 0.95;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.4rem;
		font-size: 1rem;
	}
	.hint {
		font-size: 0.8rem;
		opacity: 0.7;
		align-self: flex-end;
	}
	.controls {
		margin-top: 0.75rem;
		gap: 0.5rem;
	}
	.center {
		text-align: center;
		margin-top: 1rem;
	}
</style>

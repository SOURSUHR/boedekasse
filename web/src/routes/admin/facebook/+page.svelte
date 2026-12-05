<script lang="ts">
	import { pb } from '$lib/pb';
	import { settings } from '$lib/settings.svelte';
	import type { Balance, Fine } from '$lib/types';
	import { formatKr, toPbDate, monthStart, seasonStart, seasonLabel, errorMessage } from '$lib/format';

	// Laver et opslag til holdets Facebook-gruppe ud fra de aktuelle tal.
	// Teksten kan rettes, før den kopieres.

	type Range = 'week' | 'month' | 'season';
	const rangeLabels: Record<Range, string> = { week: 'Sidste 7 dage', month: 'Denne måned', season: 'Sæson' };

	let balances = $state<Balance[]>([]);
	let fines = $state<Fine[]>([]);
	let loading = $state(true);
	let loadError = $state('');

	let intro = $state('');
	let range = $state<Range>('month');
	let withTotals = $state(true);
	let withLeaderboard = $state(true);
	let topN = $state(5);
	let withFines = $state(true);
	let withDebtors = $state(true);
	let withPay = $state(true);
	let withApp = $state(true);

	let text = $state('');
	let edited = $state(false);
	let copied = $state(false);
	let groupUrl = $state('');
	let urlMsg = $state<{ ok: boolean; text: string } | null>(null);

	function rangeStart(r: Range) {
		if (r === 'week') return new Date(Date.now() - 7 * 24 * 3600 * 1000);
		if (r === 'month') return monthStart();
		return seasonStart();
	}

	function rangeTitle(r: Range) {
		if (r === 'week') return 'ugen';
		if (r === 'month') return new Intl.DateTimeFormat('da-DK', { month: 'long' }).format(new Date());
		return `sæson ${seasonLabel()}`;
	}

	async function load(r: Range) {
		loading = true;
		loadError = '';
		try {
			const [b, f] = await Promise.all([
				pb.collection('balances').getFullList<Balance>({ sort: 'name' }),
				pb.collection('fines').getFullList<Fine>({
					filter: pb.filter('date >= {:start}', { start: toPbDate(rangeStart(r)) }),
					sort: '-date,-created',
					expand: 'player,fine_type'
				})
			]);
			balances = b;
			fines = f;
		} catch (err) {
			loadError = errorMessage(err);
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		load(range);
	});

	$effect(() => {
		settings.load().then(() => (groupUrl = settings.value?.facebook_group_url ?? ''));
	});

	const firstName = (n: string) => n.split(' ')[0] || n;

	function build() {
		const s = settings.value;
		const today = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
		const out: string[] = [];
		out.push(`🍺 BØDEKASSEN – status ${today}`);
		if (intro.trim()) out.push('', intro.trim());

		if (withTotals) {
			const total = balances.reduce((a, b) => a + b.fines_total, 0);
			const paid = balances.reduce((a, b) => a + b.paid_total, 0);
			const outstanding = balances.reduce((a, b) => a + Math.max(0, b.balance), 0);
			const periodSum = fines.reduce((a, f) => a + f.amount, 0);
			out.push('', `💰 Bøder i alt: ${formatKr(total)} (indbetalt ${formatKr(paid)})`);
			out.push(`🔴 Udestående: ${formatKr(outstanding)}`);
			const credit = balances.reduce((a, b) => a + Math.max(0, -b.balance), 0);
			if (credit > 0) out.push(`💚 Forudbetalt (til gode): ${formatKr(credit)}`);
			out.push(`🧾 Bøder i ${rangeTitle(range)}: ${fines.length} stk. for ${formatKr(periodSum)}`);
		}

		if (withLeaderboard) {
			const rows = new Map<string, { name: string; points: number; amount: number }>();
			for (const f of fines) {
				const name = f.expand?.player?.name ?? '?';
				const r = rows.get(f.player) ?? { name, points: 0, amount: 0 };
				r.points += f.points;
				r.amount += f.amount;
				rows.set(f.player, r);
			}
			const list = [...rows.values()]
				.filter((r) => r.points > 0 || r.amount > 0)
				.sort((a, b) => b.points - a.points || b.amount - a.amount)
				.slice(0, topN);
			if (list.length) {
				out.push('', `🏆 Ranglisten – ${rangeTitle(range)}`);
				const medals = ['🥇', '🥈', '🥉'];
				list.forEach((r, i) => out.push(`${medals[i] ?? `${i + 1}.`} ${r.name} – ${r.points} point (${formatKr(r.amount)})`));
			}
		}

		if (withFines) {
			const list = fines.filter((f) => !f.expand?.fine_type?.auto_monthly);
			if (list.length) {
				out.push('', `📋 Bøder – ${rangeTitle(range)}`);
				for (const f of list.slice(0, 15)) {
					const t = f.expand?.fine_type;
					const qty = f.quantity > 1 ? ` (${f.quantity}×)` : '';
					const c = f.comment?.trim() ? ` – “${f.comment.trim()}”` : '';
					out.push(`• ${firstName(f.expand?.player?.name ?? '?')}: ${t?.description ?? 'Bøde'}${qty} – ${formatKr(f.amount)}${c}`);
				}
				if (list.length > 15) out.push(`… og ${list.length - 15} mere`);
			}
		}

		if (withDebtors) {
			const debtors = balances.filter((b) => b.balance > 0).sort((a, b) => b.balance - a.balance);
			if (debtors.length) {
				out.push('', '💸 Skyldnerlisten');
				for (const d of debtors) out.push(`• ${d.name} – ${formatKr(d.balance)}`);
			} else {
				out.push('', '✅ Alle har betalt – godt gået!');
			}
		}

		if (withPay && s?.mobilepay_url) {
			const box = [s.mobilepay_name, s.mobilepay_code ? `kode ${s.mobilepay_code}` : ''].filter(Boolean).join(', ');
			out.push('', `📲 Betal med MobilePay${box ? ` (${box})` : ''}: ${s.mobilepay_url}`);
		}
		if (withApp) {
			// vis domænet med ø i stedet for punycode
			const origin = location.hostname === 'xn--bdekasse-54a.com' ? 'https://bødekasse.com' : location.origin;
			out.push('', `👉 Se bøder, rangliste og din saldo i appen: ${origin}`);
		}
		return out.join('\n');
	}

	// Teksten bygges automatisk, indtil man selv retter i den
	$effect(() => {
		// afhængigheder
		void [balances, fines, intro, range, withTotals, withLeaderboard, topN, withFines, withDebtors, withPay, withApp, settings.value];
		if (!edited && !loading) text = build();
	});

	function regenerate() {
		edited = false;
		text = build();
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			const ta = document.getElementById('fb-text') as HTMLTextAreaElement | null;
			ta?.select();
			document.execCommand('copy');
		}
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	async function saveUrl(e: SubmitEvent) {
		e.preventDefault();
		urlMsg = null;
		if (!settings.value) return;
		try {
			await pb.collection('settings').update(settings.value.id, { facebook_group_url: groupUrl.trim() });
			await settings.load(true);
			urlMsg = { ok: true, text: 'Gemt.' };
		} catch (err) {
			urlMsg = { ok: false, text: errorMessage(err) };
		}
	}
</script>

<div class="grid cols-2">
	<section class="card">
		<h2>Facebook-opslag</h2>
		<p class="small muted">Vælg hvad opslaget skal indeholde, ret evt. teksten, og kopiér den ind i gruppen.</p>

		<div class="stack">
			<label>Indledning (valgfri)
				<textarea rows="2" bind:value={intro} placeholder="Fx: Så er det tid til at få betalt, drenge! 🍻"></textarea>
			</label>

			<div class="tabs">
				{#each Object.entries(rangeLabels) as [key, label] (key)}
					<button class:active={range === key} onclick={() => (range = key as Range)}>{label}</button>
				{/each}
			</div>

			<div class="checks">
				<label class="check"><input type="checkbox" bind:checked={withTotals} /> Tal for bødekassen</label>
				<label class="check">
					<input type="checkbox" bind:checked={withLeaderboard} /> Rangliste, top
					<input class="num" type="number" min="1" max="20" bind:value={topN} disabled={!withLeaderboard} />
				</label>
				<label class="check"><input type="checkbox" bind:checked={withFines} /> Bøder i perioden</label>
				<label class="check"><input type="checkbox" bind:checked={withDebtors} /> Skyldnerliste</label>
				<label class="check"><input type="checkbox" bind:checked={withPay} /> MobilePay-link</label>
				<label class="check"><input type="checkbox" bind:checked={withApp} /> Link til appen</label>
			</div>
		</div>

		<h3 class="sub">Facebook-gruppe</h3>
		<form class="row url" onsubmit={saveUrl}>
			<input type="url" bind:value={groupUrl} placeholder="https://www.facebook.com/groups/…" />
			<button class="btn secondary">Gem</button>
		</form>
		{#if urlMsg}<div class="alert {urlMsg.ok ? 'success' : 'error'}">{urlMsg.text}</div>{/if}
	</section>

	<section class="card">
		<div class="row head">
			<h2>Tekst</h2>
			<span class="spacer"></span>
			{#if edited}<button class="link small" onclick={regenerate}>↺ Lav teksten forfra</button>{/if}
		</div>
		{#if loadError}
			<div class="alert error">{loadError}</div>
		{:else if loading && !text}
			<p class="muted">Henter tal…</p>
		{:else}
			<textarea id="fb-text" class="post" rows="18" bind:value={text} oninput={() => (edited = true)}></textarea>
			<div class="actions">
				<button class="btn" onclick={copy}>{copied ? '✓ Kopieret' : '📋 Kopiér tekst'}</button>
				{#if settings.value?.facebook_group_url}
					<a class="btn secondary" href={settings.value.facebook_group_url} target="_blank" rel="noopener">Åbn Facebook-gruppen ↗</a>
				{/if}
			</div>
			<p class="small muted">{text.length} tegn. Facebook viser ikke fed skrift, så opslaget bruger emojis i stedet.</p>
		{/if}
	</section>
</div>

<style>
	.checks {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}
	.check {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
		font-weight: 400;
	}
	.check input[type='checkbox'] {
		width: auto;
	}
	.num {
		width: 4rem;
		padding: 0.25rem 0.4rem;
	}
	.sub {
		margin-top: 1.25rem;
		font-size: 1rem;
	}
	.url {
		flex-wrap: nowrap;
		gap: 0.5rem;
	}
	.url input {
		flex: 1;
	}
	.head {
		align-items: center;
	}
	.post {
		width: 100%;
		font-family: inherit;
		font-size: 0.9rem;
		line-height: 1.45;
		white-space: pre-wrap;
	}
	.actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin: 0.6rem 0 0.4rem;
	}
	.link {
		background: none;
		border: none;
		color: var(--navy);
		cursor: pointer;
		padding: 0;
	}
</style>

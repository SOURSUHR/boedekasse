import { pb } from './pb';
import type { Balance, Fine, Payment } from './types';
import { seasonStart, toPbDate } from './format';

// Statistik, badges og sæson-Wrapped. Alt beregnes i browseren ud fra bøder,
// indbetalinger og saldi, så der ikke skal gemmes noget ekstra.

export interface StatFine {
	id: string;
	player: string;
	amount: number;
	points: number;
	quantity: number;
	date: Date;
	code: string;
	description: string;
	category: string;
	auto: boolean;
}

export interface StatData {
	fines: StatFine[]; // alle bøder i perioden
	payments: { player: string; amount: number; date: Date }[];
	balances: Balance[];
	from: Date;
	to: Date;
}

const parse = (s: string) => new Date(s.replace(' ', 'T'));

/** Henter alt til statistik for sæsonen (eller fra en given dato) */
export async function loadStatData(from = seasonStart()): Promise<StatData> {
	const filter = pb.filter('date >= {:from}', { from: toPbDate(from) });
	const [fines, payments, balances] = await Promise.all([
		pb.collection('fines').getFullList<Fine>({
			filter,
			expand: 'fine_type',
			fields:
				'id,player,amount,points,quantity,date,expand.fine_type.code,expand.fine_type.description,expand.fine_type.category,expand.fine_type.auto_monthly'
		}),
		pb.collection('payments').getFullList<Payment>({ filter, fields: 'player,amount,date' }),
		pb.collection('balances').getFullList<Balance>({ sort: 'name' })
	]);
	return {
		fines: fines.map((f) => ({
			id: f.id,
			player: f.player,
			amount: f.amount,
			points: f.points,
			quantity: f.quantity || 1,
			date: parse(f.date),
			code: f.expand?.fine_type?.code ?? '',
			description: f.expand?.fine_type?.description ?? 'Ukendt bøde',
			category: f.expand?.fine_type?.category ?? '',
			auto: !!f.expand?.fine_type?.auto_monthly
		})),
		payments: payments.map((p) => ({ player: p.player, amount: p.amount, date: parse(p.date) })),
		balances,
		from,
		to: new Date()
	};
}

// ------------------------------------------------------------------ badges

export interface Badge {
	id: string;
	emoji: string;
	title: string;
	desc: string;
}

const has = (f: StatFine, ...words: string[]) => words.some((w) => f.description.toLowerCase().includes(w));
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Den/de spillere med højest værdi (mindst `min`) – uafgjort deler titlen */
function leaders(values: Map<string, number>, min = 1) {
	let best = 0;
	for (const v of values.values()) best = Math.max(best, v);
	if (best < min) return [];
	return [...values].filter(([, v]) => v === best).map(([id]) => id);
}

function sumBy(fines: StatFine[], pick: (f: StatFine) => number, where: (f: StatFine) => boolean = () => true) {
	const m = new Map<string, number>();
	for (const f of fines) if (where(f)) m.set(f.player, (m.get(f.player) ?? 0) + pick(f));
	return m;
}

/** Badges pr. spiller (kun aktive spillere). Sæsonbidraget tæller ikke med. */
export function computeBadges(data: StatData, now = new Date()): Map<string, Badge[]> {
	const active = new Set(data.balances.filter((b) => b.active).map((b) => b.id));
	const fun = data.fines.filter((f) => !f.auto && active.has(f.player));
	const out = new Map<string, Badge[]>([...active].map((id) => [id, []]));
	const give = (ids: string[], b: Badge) => ids.forEach((id) => out.get(id)?.push(b));

	const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
	const thirty = new Date(now.getTime() - 30 * 86400_000);

	give(leaders(sumBy(fun, (f) => f.points)), {
		id: 'king',
		emoji: '🏆',
		title: 'Bødekongen',
		desc: 'Flest point i sæsonen'
	});
	give(leaders(sumBy(fun, (f) => f.points, (f) => f.date >= monthStart)), {
		id: 'month-king',
		emoji: '👑',
		title: 'Månedens bødekonge',
		desc: 'Flest point denne måned'
	});
	give(leaders(sumBy(fun, (f) => f.quantity, (f) => has(f, 'for sent')), 2), {
		id: 'late',
		emoji: '⏰',
		title: 'Altid for sent',
		desc: 'Flest "for sent"-bøder i sæsonen'
	});
	give(leaders(sumBy(fun, (f) => f.quantity, (f) => has(f, 'rødt kort', 'udvisning', 'brok'))), {
		id: 'red',
		emoji: '🟥',
		title: 'Brokkehovedet',
		desc: 'Flest røde kort og udvisninger for brok'
	});
	give(leaders(sumBy(fun, (f) => f.quantity, (f) => has(f, 'øl'))), {
		id: 'beer',
		emoji: '🍺',
		title: 'Ølsjuskeren',
		desc: 'Flest øl-relaterede bøder'
	});
	give(leaders(sumBy(fun, (f) => f.quantity, (f) => has(f, 'loft'))), {
		id: 'roof',
		emoji: '🏐',
		title: 'Loftsjægeren',
		desc: 'Flest bolde i loftet'
	});

	// Hattrick: 3+ bøder samme dag
	const perDay = new Map<string, number>();
	for (const f of fun) {
		const k = `${f.player}|${dayKey(f.date)}`;
		perDay.set(k, (perDay.get(k) ?? 0) + 1);
	}
	const hattrick = new Set([...perDay].filter(([, n]) => n >= 3).map(([k]) => k.split('|')[0]));
	give([...hattrick], { id: 'hattrick', emoji: '🎩', title: 'Hattrick', desc: '3 bøder eller flere på én dag' });

	// Englen: ingen bøder de sidste 30 dage (men har været med i sæsonen)
	const seen = new Set(data.fines.map((f) => f.player));
	const recent = new Set(fun.filter((f) => f.date >= thirty).map((f) => f.player));
	give(
		[...active].filter((id) => seen.has(id) && !recent.has(id)),
		{ id: 'angel', emoji: '😇', title: 'Englen', desc: 'Ingen bøder de sidste 30 dage' }
	);

	// Penge
	const paid = new Map<string, number>();
	for (const p of data.payments) if (active.has(p.player)) paid.set(p.player, (paid.get(p.player) ?? 0) + p.amount);
	give(leaders(paid), { id: 'sponsor', emoji: '💸', title: 'Storsponsoren', desc: 'Har betalt mest ind i sæsonen' });
	give(
		data.balances.filter((b) => b.active && b.balance <= 0 && b.paid_total > 0).map((b) => b.id),
		{ id: 'debtfree', emoji: '✅', title: 'Gældfri', desc: 'Skylder ikke noget' }
	);
	const debt = new Map(data.balances.filter((b) => b.active && b.balance >= 100).map((b) => [b.id, b.balance]));
	give(leaders(debt, 100), { id: 'debt', emoji: '🧾', title: 'Gældskongen', desc: 'Skylder mest til kassen' });

	return out;
}

// ------------------------------------------------------------- spillerstatistik

export const SEASON_MONTHS = ['aug', 'sep', 'okt', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul'];
const MONTH_NAMES = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];

export interface PlayerStats {
	id: string;
	name: string;
	count: number; // bøder (uden sæsonbidrag)
	amount: number;
	points: number;
	seasonFees: number; // sæsonbidrag i kr
	paid: number;
	balance: number;
	rank: number; // placering på point
	of: number;
	teamAvgAmount: number;
	favorite: { description: string; code: string; n: number } | null;
	biggest: StatFine | null;
	worstMonth: { label: string; amount: number } | null;
	months: number[]; // beløb pr. sæsonmåned (aug..jul)
	categories: { name: string; amount: number }[];
	daysSinceLast: number | null;
	busiestDay: { date: Date; n: number } | null;
}

export function playerStats(data: StatData, id: string): PlayerStats | null {
	const b = data.balances.find((x) => x.id === id);
	if (!b) return null;
	const mine = data.fines.filter((f) => f.player === id);
	const fun = mine.filter((f) => !f.auto);
	const activeIds = data.balances.filter((x) => x.active).map((x) => x.id);

	const pts = sumBy(data.fines.filter((f) => !f.auto), (f) => f.points);
	const ranked = [...new Set([...activeIds, id])].map((p) => ({ id: p, pts: pts.get(p) ?? 0 })).sort((a, c) => c.pts - a.pts);
	const myPts = pts.get(id) ?? 0;
	const rank = ranked.findIndex((r) => r.pts === myPts) + 1;

	const funAll = data.fines.filter((f) => !f.auto && activeIds.includes(f.player));
	const teamAvgAmount = activeIds.length ? Math.round(funAll.reduce((s, f) => s + f.amount, 0) / activeIds.length) : 0;

	const byType = new Map<string, { description: string; code: string; n: number }>();
	for (const f of fun) {
		const t = byType.get(f.code) ?? { description: f.description, code: f.code, n: 0 };
		t.n += f.quantity;
		byType.set(f.code, t);
	}
	const favorite = [...byType.values()].sort((a, c) => c.n - a.n)[0] ?? null;
	const biggest = [...fun].sort((a, c) => c.amount - a.amount)[0] ?? null;

	const months = Array(12).fill(0);
	const start = data.from;
	for (const f of fun) {
		const idx = (f.date.getFullYear() - start.getUTCFullYear()) * 12 + f.date.getMonth() - 7;
		if (idx >= 0 && idx < 12) months[idx] += f.amount;
	}
	const wm = months.indexOf(Math.max(...months));
	const worstMonth = months[wm] > 0 ? { label: MONTH_NAMES[(wm + 7) % 12], amount: months[wm] } : null;

	const cats = new Map<string, number>();
	for (const f of fun) cats.set(f.category, (cats.get(f.category) ?? 0) + f.amount);

	const last = fun.reduce<Date | null>((m, f) => (!m || f.date > m ? f.date : m), null);
	const perDay = new Map<string, { date: Date; n: number }>();
	for (const f of fun) {
		const k = dayKey(f.date);
		const d = perDay.get(k) ?? { date: f.date, n: 0 };
		d.n++;
		perDay.set(k, d);
	}
	const busiest = [...perDay.values()].sort((a, c) => c.n - a.n)[0];

	return {
		id,
		name: b.name,
		count: fun.length,
		amount: fun.reduce((s, f) => s + f.amount, 0),
		points: myPts,
		seasonFees: mine.filter((f) => f.auto).reduce((s, f) => s + f.amount, 0),
		paid: data.payments.filter((p) => p.player === id).reduce((s, p) => s + p.amount, 0),
		balance: b.balance,
		rank,
		of: ranked.length,
		teamAvgAmount,
		favorite,
		biggest,
		worstMonth,
		months,
		categories: [...cats].map(([name, amount]) => ({ name, amount })).sort((a, c) => c.amount - a.amount),
		daysSinceLast: last ? Math.floor((data.to.getTime() - last.getTime()) / 86400_000) : null,
		busiestDay: busiest && busiest.n > 1 ? busiest : null
	};
}

// ------------------------------------------------------------------ holdet

export function teamStats(data: StatData) {
	const fun = data.fines.filter((f) => !f.auto);
	const byType = new Map<string, { description: string; code: string; n: number; amount: number }>();
	for (const f of fun) {
		const t = byType.get(f.code) ?? { description: f.description, code: f.code, n: 0, amount: 0 };
		t.n += f.quantity;
		t.amount += f.amount;
		byType.set(f.code, t);
	}
	const pts = sumBy(fun, (f) => f.points);
	const names = new Map(data.balances.map((b) => [b.id, b.name]));
	const top = [...pts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, p]) => ({ id, name: names.get(id) ?? '?', points: p }));
	const perDay = new Map<string, { date: Date; n: number; amount: number }>();
	for (const f of fun) {
		const k = dayKey(f.date);
		const d = perDay.get(k) ?? { date: f.date, n: 0, amount: 0 };
		d.n++;
		d.amount += f.amount;
		perDay.set(k, d);
	}
	return {
		count: fun.length,
		amount: fun.reduce((s, f) => s + f.amount, 0),
		seasonFees: data.fines.filter((f) => f.auto).reduce((s, f) => s + f.amount, 0),
		paid: data.payments.reduce((s, p) => s + p.amount, 0),
		topTypes: [...byType.values()].sort((a, b) => b.n - a.n).slice(0, 3),
		top,
		wildestDay: [...perDay.values()].sort((a, b) => b.amount - a.amount)[0] ?? null
	};
}

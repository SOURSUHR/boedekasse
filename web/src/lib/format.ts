import { seasons, seasonRange } from './seasons.svelte';

const kr = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 });
const dateFmt = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('da-DK', { month: 'long', year: 'numeric' });

/** Kun stier i appen (ikke //andet-domæne) må bruges som mål efter login */
export function safeNext(s: string | null | undefined) {
	return s && s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : '/';
}

export const formatKr = (n: number) => `${kr.format(n ?? 0)} kr`;

/** Saldo som tekst: positiv = skylder, negativ = indbetalt på forskud (udbetales ikke) */
export function formatBalance(balance: number) {
	if (balance > 0) return `skylder ${formatKr(balance)}`;
	if (balance < 0) return `${formatKr(-balance)} indbetalt på forskud`;
	return 'intet udestående';
}

export const formatDate = (s: string) => (s ? dateFmt.format(new Date(s.replace(' ', 'T'))) : '');

export const formatMonth = (d: Date) => monthFmt.format(d);

/** Dato (YYYY-MM-DD) for <input type="date"> i lokal tid */
export function todayInput() {
	const d = new Date();
	const off = d.getTimezoneOffset();
	return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** Lokal dato fra <input type="date"> til PocketBase-format (middag UTC for at undgå tidszone-skift) */
export const inputToPbDate = (s: string) => `${s} 12:00:00.000Z`;

/** PocketBase-dato til filter-streng */
export const toPbDate = (d: Date) => d.toISOString().replace('T', ' ');

export type Period = 'month' | 'season' | 'all';

export const periodLabels: Record<Period, string> = {
	month: 'Denne måned',
	season: 'Sæson',
	all: 'Alle tider'
};

/** Start på den aktuelle sæson (fra "seasons"; ellers 1. august som standard) */
export function seasonStart(now = new Date()) {
	const cur = seasons.current;
	if (cur) return seasonRange(cur).from;
	const y = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
	return new Date(Date.UTC(y, 7, 1));
}

export function seasonLabel(now = new Date()) {
	if (seasons.current) return seasons.current.name;
	const s = seasonStart(now).getUTCFullYear();
	return `${String(s).slice(2)}/${String(s + 1).slice(2)}`;
}

export function monthStart(now = new Date()) {
	return new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
}

export function periodStart(p: Period): Date | null {
	if (p === 'month') return monthStart();
	if (p === 'season') return seasonStart();
	return null;
}

export function errorMessage(err: unknown): string {
	const e = err as { response?: { message?: string; data?: Record<string, { message: string }> }; message?: string };
	const fields = e?.response?.data;
	if (fields && Object.keys(fields).length) {
		return Object.entries(fields)
			.map(([k, v]) => `${k}: ${v.message}`)
			.join(', ');
	}
	return e?.response?.message || e?.message || 'Noget gik galt';
}

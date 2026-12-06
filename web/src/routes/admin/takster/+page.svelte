<script lang="ts">
	import { pb } from '$lib/pb';
	import type { FineType, FineTypeData } from '$lib/types';
	import { formatKr, errorMessage } from '$lib/format';

	let types = $state<FineType[]>([]);

	type Form = FineTypeData;
	const empty = (): Form => ({
		code: '',
		category: 'Øl',
		description: '',
		amount: 0,
		points: 0,
		note: '',
		per_unit: false,
		unit_label: '',
		auto_monthly: false,
		active: true,
		sort: (types.at(-1)?.sort ?? 0) + 10
	});

	let editingId = $state<string | null>(null);
	let form = $state<Form>(empty());
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	async function load() {
		types = await pb.collection('fine_types').getFullList<FineType>({ sort: 'sort,code' });
	}

	$effect(() => {
		load();
	});

	function edit(t: FineType) {
		editingId = t.id;
		const { code, category, description, amount, points, note, per_unit, unit_label, auto_monthly, active, sort } = t;
		form = { code, category, description, amount, points, note, per_unit, unit_label, auto_monthly, active, sort };
		msg = null;
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	function reset() {
		editingId = null;
		form = empty();
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		try {
			if (editingId) await pb.collection('fine_types').update(editingId, form);
			else await pb.collection('fine_types').create(form);
			msg = { ok: true, text: `${form.code} gemt. Allerede givne bøder beholder deres oprindelige beløb.` };
			reset();
			load();
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		}
	}

	async function remove(t: FineType) {
		if (!confirm(`Slet ${t.code} ${t.description}?`)) return;
		try {
			await pb.collection('fine_types').delete(t.id);
			load();
		} catch {
			alert('Taksten er brugt i givne bøder og kan ikke slettes. Fjern fluebenet "Aktiv" i stedet.');
		}
	}
</script>

<div class="grid cols-2">
	<section class="card">
		<h2>{editingId ? `Rediger ${form.code}` : 'Ny bødetakst'}</h2>
		<form class="stack" onsubmit={submit}>
			<div class="row two">
				<label>Kode <input bind:value={form.code} required maxlength="10" /></label>
				<label>
					Kategori
					<select bind:value={form.category}>
						<option>Øl</option>
						<option>Fest</option>
						<option>Sæson</option>
					</select>
				</label>
			</div>
			<label>Beskrivelse <input bind:value={form.description} required /></label>
			<div class="row two">
				<label>Beløb (kr) <input type="number" min="0" step="1" bind:value={form.amount} /></label>
				<label>Point <input type="number" min="-1000" max="1000" step="1" bind:value={form.points} title="Negativt tal giver minuspoint, fx -1 for at stikke en bøde" /></label>
				<label>Sortering <input type="number" step="1" bind:value={form.sort} /></label>
			</div>
			<p class="small muted">Point kan være negative (fx -1 for "Stikker en bøde"). Så trækker bøden point fra spillerens samlede antal.</p>
			<label>Bemærkning <input bind:value={form.note} /></label>
			<label class="check"><input type="checkbox" bind:checked={form.per_unit} /> Beløb ganges med antal (pr. gang / pr. påbegyndt 5 min …)</label>
			{#if form.per_unit}
				<label>Enhed (vises ved antal) <input bind:value={form.unit_label} placeholder="fx gang, påbegyndt 5 min" /></label>
			{/if}
			<label class="check"><input type="checkbox" bind:checked={form.auto_monthly} /> Tildeles automatisk alle aktive spillere hver måned</label>
			<label class="check"><input type="checkbox" bind:checked={form.active} /> Aktiv (kan gives)</label>
			{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
			<div class="row">
				<button class="btn">{editingId ? 'Gem' : 'Opret'}</button>
				{#if editingId}<button type="button" class="btn secondary" onclick={reset}>Annullér</button>{/if}
			</div>
		</form>
	</section>

	<section class="card">
		<h2>Takster</h2>
		<table>
			<tbody>
				{#each types as t (t.id)}
					<tr class:inactive={!t.active}>
						<td class="code">{t.code}</td>
						<td>
							{t.description}
							<div class="small muted">
								{formatKr(t.amount)} · {t.points} p{t.per_unit ? ' · pr. enhed' : ''}{t.auto_monthly ? ' · månedlig auto' : ''}{t.active ? '' : ' · inaktiv'}
							</div>
						</td>
						<td class="right actions">
							<button class="btn secondary small" onclick={() => edit(t)}>Rediger</button>
							<button class="btn danger small" onclick={() => remove(t)}>Slet</button>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
</div>

<style>
	.two {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
	}
	.inactive {
		opacity: 0.55;
	}
	.actions {
		white-space: nowrap;
	}
</style>

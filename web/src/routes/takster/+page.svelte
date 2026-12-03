<script lang="ts">
	import { pb } from '$lib/pb';
	import type { FineType } from '$lib/types';
	import { formatKr } from '$lib/format';

	let types = $state<FineType[]>([]);
	let loading = $state(true);

	$effect(() => {
		pb.collection('fine_types')
			.getFullList<FineType>({ filter: 'active = true', sort: 'sort,code' })
			.then((t) => (types = t))
			.finally(() => (loading = false));
	});
</script>

<div class="card sheet">
	<div class="title">📋 BØDETAKSTER – OFFICIEL PRISLISTE</div>
	{#if loading}
		<p class="muted pad">Indlæser…</p>
	{:else}
		<div class="table-wrap">
			<table>
				<thead>
					<tr>
						<th>Kode</th>
						<th>Kategori</th>
						<th>Bødebeskrivelse</th>
						<th class="right">Beløb</th>
						<th class="right">Point</th>
						<th>Bemærkning</th>
					</tr>
				</thead>
				<tbody>
					{#each types as t (t.id)}
						<tr>
							<td class="code">{t.code}</td>
							<td><span class="badge {t.category}">{t.category}</span></td>
							<td>{t.description}</td>
							<td class="right amount">{formatKr(t.amount)}</td>
							<td class="right">{t.points}</td>
							<td class="muted">{t.note}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.sheet {
		padding: 0;
		overflow: hidden;
	}
	.title {
		background: var(--navy);
		color: #fff;
		text-align: center;
		font-weight: 800;
		letter-spacing: 0.02em;
		padding: 1rem;
		font-size: 1.1rem;
	}
	.pad {
		padding: 1rem;
	}
	th {
		background: #f6f8fc;
	}
</style>

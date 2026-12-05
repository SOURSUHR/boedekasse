<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import { errorMessage } from '$lib/format';

	// Spørger om trøjenummer, når en spiller ikke har et. "Spring over" huskes
	// på enheden, så man ikke bliver spurgt igen.
	let { ondone }: { ondone: () => void } = $props();

	let value = $state<number | null>(null);
	let busy = $state(false);
	let error = $state('');

	const skipKey = () => `bk-number-skip-${auth.user?.id}`;

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const n = Number(value);
		if (!Number.isInteger(n) || n < 1 || n > 99) {
			error = 'Skriv et nummer mellem 1 og 99.';
			return;
		}
		busy = true;
		try {
			const taken = await pb
				.collection('users')
				.getList(1, 1, { filter: pb.filter('number = {:n} && active = true && id != {:id}', { n, id: auth.user!.id }) });
			if (taken.items.length && !confirm(`${taken.items[0].name} har allerede nummer ${n}. Vil du bruge det alligevel?`)) return;
			await pb.collection('users').update(auth.user!.id, { number: n });
			await auth.refresh();
			ondone();
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = false;
		}
	}

	function skip() {
		localStorage.setItem(skipKey(), '1');
		ondone();
	}
</script>

<div class="backdrop" role="presentation">
	<div class="dialog card" role="dialog" aria-modal="true" aria-labelledby="number-title">
		<div class="icon">👕</div>
		<h2 id="number-title">Hvad er dit trøjenummer?</h2>
		<p class="small muted">Det vises ved dit navn i bødekassen. Du kan altid ændre det under Min profil.</p>
		<form class="stack" onsubmit={save}>
			<!-- svelte-ignore a11y_autofocus -->
			<input type="number" inputmode="numeric" min="1" max="99" placeholder="fx 7" bind:value autofocus />
			{#if error}<div class="alert error">{error}</div>{/if}
			<button class="btn" disabled={busy || !value}>{busy ? 'Gemmer…' : 'Gem'}</button>
			<button type="button" class="btn secondary" onclick={skip}>Jeg har ikke noget nummer</button>
		</form>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 100;
		background: rgba(15, 23, 42, 0.55);
		display: grid;
		place-items: center;
		padding: 1rem;
	}
	.dialog {
		width: 100%;
		max-width: 380px;
		text-align: center;
		margin: 0;
	}
	.icon {
		font-size: 2.4rem;
		line-height: 1;
		margin-bottom: 0.4rem;
	}
	h2 {
		margin: 0 0 0.6rem;
	}
	p {
		margin: 0 0 0.75rem;
	}
	input {
		text-align: center;
		font-size: 1.4rem;
	}
	form .btn {
		width: 100%;
	}
</style>

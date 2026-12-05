<script lang="ts">
	import { untrack } from 'svelte';
	import { auth } from './auth.svelte';
	import { REACTIONS, type FineComment } from './types';
	import type { SocialState } from './social.svelte';
	import { errorMessage } from './format';

	let { fineId, social, open = false }: { fineId: string; social: SocialState; open?: boolean } = $props();

	let picking = $state(false);
	let showComments = $state(untrack(() => open));
	let text = $state('');
	let busy = $state(false);
	let error = $state('');

	const counts = $derived(social.counts(fineId));
	const comments = $derived(social.comments[fineId] ?? []);

	async function send(e: SubmitEvent) {
		e.preventDefault();
		const t = text.trim();
		if (!t) return;
		busy = true;
		error = '';
		try {
			await social.addComment(fineId, t);
			text = '';
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = false;
		}
	}

	async function remove(c: FineComment) {
		if (!confirm('Slet kommentaren?')) return;
		try {
			await social.removeComment(c);
		} catch (err) {
			alert(errorMessage(err));
		}
	}

	const ago = (s: string) => {
		const d = (Date.now() - new Date(s.replace(' ', 'T')).getTime()) / 1000;
		if (d < 60) return 'lige nu';
		if (d < 3600) return `${Math.floor(d / 60)} min`;
		if (d < 86400) return `${Math.floor(d / 3600)} t`;
		return `${Math.floor(d / 86400)} d`;
	};
</script>

<div class="social">
	<div class="bar">
		{#each [...counts] as [emoji, c] (emoji)}
			<button class="chip" class:mine={c.mine} onclick={() => social.toggle(fineId, emoji)} title={c.mine ? 'Fjern din reaktion' : 'Reagér'}>
				{emoji} <span>{c.n}</span>
			</button>
		{/each}
		{#if picking}
			<span class="picker">
				{#each REACTIONS as emoji (emoji)}
					<button
						class="pick"
						class:mine={counts.get(emoji)?.mine}
						onclick={() => {
							social.toggle(fineId, emoji);
							picking = false;
						}}>{emoji}</button
					>
				{/each}
			</span>
		{:else}
			<button class="chip ghost" onclick={() => (picking = true)} aria-label="Tilføj reaktion">＋🙂</button>
		{/if}
		<button class="chip ghost" class:active={showComments} onclick={() => (showComments = !showComments)}>
			💬 {comments.length || ''}
		</button>
	</div>

	{#if showComments}
		<div class="comments">
			{#each comments as c (c.id)}
				<div class="comment">
					<strong>{c.expand?.user?.name?.split(' ')[0] ?? 'Ukendt'}</strong>
					<span class="text">{c.text}</span>
					<span class="muted small">{ago(c.created)}</span>
					{#if c.user === auth.user?.id || auth.isAdmin}
						<button class="del" onclick={() => remove(c)} aria-label="Slet kommentar">×</button>
					{/if}
				</div>
			{:else}
				<p class="muted small none">Ingen kommentarer endnu. Vær den første!</p>
			{/each}
			<form onsubmit={send}>
				<input bind:value={text} maxlength="300" placeholder="Skriv en kommentar…" disabled={busy} />
				<button class="btn small" disabled={busy || !text.trim()}>Send</button>
			</form>
			{#if error}<div class="alert error small">{error}</div>{/if}
		</div>
	{/if}
</div>

<style>
	.social {
		margin-top: 0.35rem;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		align-items: center;
	}
	.chip,
	.pick {
		border: 1px solid var(--line);
		background: #fff;
		border-radius: 999px;
		padding: 0.12rem 0.5rem;
		font-size: 0.85rem;
		line-height: 1.5;
		cursor: pointer;
		color: var(--text);
	}
	.chip span {
		font-weight: 700;
		font-size: 0.78rem;
	}
	.chip.mine,
	.pick.mine {
		background: #eef3ff;
		border-color: #9db3ee;
	}
	.chip.ghost {
		color: var(--muted);
		font-size: 0.8rem;
	}
	.chip.active {
		background: #f3f5f9;
	}
	.picker {
		display: inline-flex;
		gap: 0.2rem;
		background: #f3f5f9;
		border-radius: 999px;
		padding: 0.1rem 0.25rem;
	}
	.pick {
		border: 0;
		background: transparent;
		font-size: 1.1rem;
		padding: 0.05rem 0.25rem;
	}
	.comments {
		margin-top: 0.5rem;
		padding: 0.5rem 0.6rem;
		background: #f7f8fb;
		border-radius: 10px;
	}
	.comment {
		display: flex;
		gap: 0.4rem;
		align-items: baseline;
		padding: 0.2rem 0;
		font-size: 0.9rem;
	}
	.comment .text {
		flex: 1;
		word-break: break-word;
	}
	.del {
		border: 0;
		background: none;
		color: var(--muted);
		cursor: pointer;
		font-size: 1rem;
		padding: 0 0.2rem;
	}
	.none {
		margin: 0.2rem 0;
	}
	form {
		display: flex;
		gap: 0.4rem;
		margin-top: 0.4rem;
	}
	form input {
		flex: 1;
		min-width: 0;
	}
</style>

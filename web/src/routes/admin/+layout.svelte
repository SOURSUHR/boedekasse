<script lang="ts">
	import { page } from '$app/state';
	import { auth } from '$lib/auth.svelte';

	let { children } = $props();

	const tabs = [
		{ href: '/admin', label: 'Giv bøde' },
		{ href: '/admin/indbetalinger', label: 'Indbetalinger' },
		{ href: '/admin/spillere', label: 'Spillere' },
		{ href: '/admin/takster', label: 'Takster' },
		{ href: '/admin/facebook', label: 'Facebook-opslag' },
		{ href: '/admin/indstillinger', label: 'Indstillinger' }
	];
</script>

{#if auth.isAdmin}
	<nav class="subnav">
		{#each tabs as t (t.href)}
			<a href={t.href} class:active={page.url.pathname === t.href}>{t.label}</a>
		{/each}
	</nav>
	{@render children()}
{/if}

<style>
	.subnav {
		display: flex;
		gap: 0.25rem;
		margin-bottom: 1rem;
		overflow-x: auto;
		border-bottom: 1px solid var(--line);
	}
	.subnav a {
		padding: 0.6rem 0.9rem;
		text-decoration: none;
		color: var(--muted);
		font-weight: 600;
		border-bottom: 3px solid transparent;
		white-space: nowrap;
	}
	.subnav a.active {
		color: var(--navy);
		border-bottom-color: var(--navy);
	}
</style>

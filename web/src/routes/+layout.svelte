<script lang="ts">
	import '$lib/styles.css';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { auth } from '$lib/auth.svelte';
	import { onMount } from 'svelte';

	let { children } = $props();
	let ready = $state(false);
	let menuOpen = $state(false);

	onMount(async () => {
		await auth.refresh();
		ready = true;
	});

	const publicRoutes = ['/login'];

	$effect(() => {
		if (!ready) return;
		const path = page.url.pathname;
		if (!auth.user && !publicRoutes.includes(path)) goto('/login');
		else if (auth.user && path === '/login') goto('/');
		else if (auth.user && path.startsWith('/admin') && !auth.isAdmin) goto('/');
	});

	$effect(() => {
		// luk mobilmenuen ved navigation
		page.url.pathname;
		menuOpen = false;
	});

	const links = [
		{ href: '/', label: 'Oversigt' },
		{ href: '/boeder', label: 'Bøder' },
		{ href: '/takster', label: 'Bødetakster' },
		{ href: '/profil', label: 'Min profil' }
	];

	function isActive(href: string) {
		const p = page.url.pathname;
		return href === '/' ? p === '/' : p.startsWith(href);
	}

	function logout() {
		auth.logout();
		goto('/login');
	}
</script>

{#if !ready}
	<div class="loading">Indlæser…</div>
{:else if !auth.user}
	{@render children()}
{:else}
	<header>
		<div class="bar">
			<a href="/" class="brand">
				<span class="logo">kr</span>
				<span>
					<strong>Bødekassen</strong>
					<small>Køge Håndbold · Herresenior</small>
				</span>
			</a>
			<button class="burger" aria-label="Menu" onclick={() => (menuOpen = !menuOpen)}>☰</button>
			<nav class:open={menuOpen}>
				{#each links as l (l.href)}
					<a href={l.href} class:active={isActive(l.href)}>{l.label}</a>
				{/each}
				{#if auth.isAdmin}
					<a href="/admin" class="admin" class:active={isActive('/admin')}>Administration</a>
				{/if}
				<button class="logout" onclick={logout}>Log ud</button>
			</nav>
		</div>
	</header>
	<main>
		{@render children()}
	</main>
{/if}

<style>
	.loading {
		display: grid;
		place-items: center;
		min-height: 100vh;
		color: var(--muted);
	}
	header {
		background: var(--navy);
		color: #fff;
		position: sticky;
		top: 0;
		z-index: 10;
	}
	.bar {
		max-width: 1000px;
		margin: 0 auto;
		padding: 0.6rem 1rem;
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		color: #fff;
		text-decoration: none;
		margin-right: auto;
	}
	.brand span:last-child {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
	}
	.brand small {
		opacity: 0.75;
		font-size: 0.75rem;
	}
	.logo {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: 9px;
		background: #fff;
		color: var(--navy);
		font-weight: 800;
	}
	nav {
		display: flex;
		gap: 0.25rem;
		align-items: center;
	}
	nav a,
	.logout {
		color: #dfe6f5;
		text-decoration: none;
		padding: 0.45rem 0.7rem;
		border-radius: 8px;
		font-weight: 600;
		font-size: 0.92rem;
		background: none;
		border: 0;
		cursor: pointer;
	}
	nav a:hover,
	.logout:hover {
		background: rgba(255, 255, 255, 0.1);
		color: #fff;
	}
	nav a.active {
		background: rgba(255, 255, 255, 0.16);
		color: #fff;
	}
	nav a.admin {
		color: #ffd27a;
	}
	.burger {
		display: none;
		background: none;
		border: 0;
		color: #fff;
		font-size: 1.5rem;
		cursor: pointer;
	}
	@media (max-width: 759px) {
		.burger {
			display: block;
		}
		nav {
			display: none;
			width: 100%;
			flex-direction: column;
			align-items: stretch;
			padding-bottom: 0.5rem;
		}
		nav.open {
			display: flex;
		}
		.logout {
			text-align: left;
		}
	}
</style>

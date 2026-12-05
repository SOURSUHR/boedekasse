<script lang="ts">
	import '$lib/styles.css';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { auth } from '$lib/auth.svelte';
	import { onMount } from 'svelte';
	import Icon from '$lib/Icon.svelte';
	import InstallPrompt from '$lib/InstallPrompt.svelte';
	import PushPrompt from '$lib/PushPrompt.svelte';
	import NumberPrompt from '$lib/NumberPrompt.svelte';
	import { pb } from '$lib/pb';
	import { isIOS, isStandalone } from '$lib/push';
	import { safeNext } from '$lib/format';
	import { seasons } from '$lib/seasons.svelte';

	let { children } = $props();
	let ready = $state(false);
	// Når appen har ligget i baggrunden, gen-monteres siden så data hentes på ny
	let refreshKey = $state(0);
	// Spørg om trøjenummer, hvis spilleren ikke har et (før notifikations-popuppen)
	let numberDone = $state(false);
	const askNumber = $derived(
		ready && !numberDone && !!auth.user && !auth.user.number && typeof localStorage !== 'undefined' && !localStorage.getItem(`bk-number-skip-${auth.user.id}`)
	);

	onMount(() => {
		auth.refresh().then(async () => {
			if (auth.user) await seasons.load();
			ready = true;
			reportAppSeen();
		});

		// Hent ny service worker med det samme – en app på iPhonens hjemmeskærm
		// kan ellers køre videre med en gammel version i lang tid
		const updateSW = () => navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
		updateSW();

		let hiddenAt = 0;
		const onVisibility = () => {
			if (document.visibilityState === 'hidden') hiddenAt = Date.now();
			else if (hiddenAt && Date.now() - hiddenAt > 30_000) {
				auth.refresh();
				updateSW();
				refreshKey++;
			}
		};
		document.addEventListener('visibilitychange', onVisibility);
		return () => document.removeEventListener('visibilitychange', onVisibility);
	});

	// Fortæl serveren at appen er installeret (åbnet fra hjemmeskærmen) – højst én gang i døgnet
	function reportAppSeen() {
		if (!auth.user || !isStandalone()) return;
		const key = `bk-app-seen-${auth.user.id}`;
		if (Date.now() - Number(localStorage.getItem(key) ?? 0) < 20 * 3600 * 1000) return;
		const ua = navigator.userAgent;
		const platform = isIOS() ? 'ios' : /android/i.test(ua) ? 'android' : 'desktop';
		pb.send('/api/bk/app/seen', { method: 'POST', body: { platform } })
			.then(() => localStorage.setItem(key, String(Date.now())))
			.catch(() => {});
	}

	// Efter login: hent sæsonerne, før siderne vises
	$effect(() => {
		if (ready && auth.user && !seasons.loaded) seasons.load();
	});

	const publicRoutes = ['/login', '/link'];
	const isPublic = (p: string) => publicRoutes.includes(p) || p.startsWith('/adgangskode/');

	$effect(() => {
		if (!ready) return;
		const path = page.url.pathname;
		if (!auth.user && !isPublic(path)) goto(path === '/' ? '/login' : `/login?next=${encodeURIComponent(path)}`);
		else if (auth.user && path === '/login') goto(safeNext(page.url.searchParams.get('next')));
		else if (auth.user && path.startsWith('/admin') && !auth.isAdmin) goto('/');
	});

	type Tab = { href: string; label: string; icon: 'home' | 'list' | 'tag' | 'shield' | 'user' | 'wallet' };
	const tabs = $derived<Tab[]>([
		{ href: '/', label: 'Oversigt', icon: 'home' },
		{ href: '/boeder', label: 'Bøder', icon: 'list' },
		{ href: '/kasse', label: 'Kassen', icon: 'wallet' },
		{ href: '/takster', label: 'Takster', icon: 'tag' },
		...(auth.isAdmin ? [{ href: '/admin', label: 'Admin', icon: 'shield' } as Tab] : []),
		{ href: '/profil', label: 'Profil', icon: 'user' }
	]);

	const titles: [string, string][] = [
		['/admin/indbetalinger', 'Indbetalinger'],
		['/admin/spillere', 'Spillere'],
		['/admin/takster', 'Rediger takster'],
		['/admin/indstillinger', 'Indstillinger'],
		['/admin', 'Administration'],
		['/boeder', 'Bøder'],
		['/takster', 'Bødetakster'],
		['/kasse', 'Kassen'],
		['/profil', 'Min profil'],
		['/statistik', 'Statistik'],
		['/wrapped', 'Sæson-Wrapped'],
		['/saesoner', 'Hall of Fame']
	];
	const title = $derived(titles.find(([p]) => page.url.pathname.startsWith(p))?.[1] ?? 'Bødekassen');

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
	<div class="splash">
		<img src="/icon-192.png" alt="" width="72" height="72" />
	</div>
{:else if !auth.user || page.url.pathname.startsWith('/adgangskode/')}
	{@render children()}
{:else if !seasons.loaded}
	<div class="splash">
		<img src="/icon-192.png" alt="" width="72" height="72" />
	</div>
{:else}
	<header>
		<div class="bar">
			<a href="/" class="brand">
				<img class="logo" src="/icon-192.png" alt="" width="34" height="34" />
				<span class="brand-text">
					<strong>Bødekassen</strong>
					<small>Køge Håndbold · Herresenior</small>
				</span>
				<strong class="mobile-title">{title}</strong>
			</a>
			<nav class="desktop">
				{#each tabs as t (t.href)}
					<a href={t.href} class:active={isActive(t.href)} class:admin={t.icon === 'shield'}>{t.label}</a>
				{/each}
				<button class="logout" onclick={logout}>Log ud</button>
			</nav>
		</div>
	</header>

	<main>
		{#if askNumber}
			<NumberPrompt ondone={() => (numberDone = true)} />
		{:else}
			<InstallPrompt />
			<PushPrompt />
		{/if}
		{#key refreshKey}
			{@render children()}
		{/key}
	</main>

	<nav class="tabbar" style="--tabs: {tabs.length}">
		{#each tabs as t (t.href)}
			<a href={t.href} class:active={isActive(t.href)}>
				<Icon name={t.icon} />
				<span>{t.label}</span>
			</a>
		{/each}
	</nav>
{/if}

<style>
	.splash {
		display: grid;
		place-items: center;
		min-height: 100dvh;
		background: var(--navy);
	}
	.splash img {
		border-radius: 18px;
	}
	header {
		background: var(--navy);
		color: #fff;
		position: sticky;
		top: 0;
		z-index: 10;
		padding-top: env(safe-area-inset-top);
	}
	.bar {
		max-width: 1000px;
		margin: 0 auto;
		padding: 0.6rem max(1rem, env(safe-area-inset-right)) 0.6rem max(1rem, env(safe-area-inset-left));
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		color: #fff;
		text-decoration: none;
		margin-right: auto;
	}
	.brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
	}
	.brand small {
		opacity: 0.75;
		font-size: 0.75rem;
	}
	.logo {
		border-radius: 9px;
	}
	.mobile-title {
		display: none;
		font-size: 1.05rem;
	}
	nav.desktop {
		display: flex;
		gap: 0.25rem;
		align-items: center;
	}
	nav.desktop a,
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
	nav.desktop a:hover,
	.logout:hover {
		background: rgba(255, 255, 255, 0.1);
		color: #fff;
	}
	nav.desktop a.active {
		background: rgba(255, 255, 255, 0.16);
		color: #fff;
	}
	nav.desktop a.admin {
		color: #ffd27a;
	}

	.tabbar {
		display: none;
	}

	@media (max-width: 759px) {
		nav.desktop,
		.brand-text {
			display: none;
		}
		.mobile-title {
			display: block;
		}
		.bar {
			padding-top: 0.5rem;
			padding-bottom: 0.5rem;
		}
		.logo {
			width: 30px;
			height: 30px;
			border-radius: 8px;
		}
		main {
			padding-bottom: calc(76px + env(safe-area-inset-bottom));
		}
		.tabbar {
			display: grid;
			grid-template-columns: repeat(var(--tabs), 1fr);
			position: fixed;
			left: 0;
			right: 0;
			bottom: 0;
			z-index: 20;
			background: rgba(255, 255, 255, 0.96);
			backdrop-filter: blur(10px);
			-webkit-backdrop-filter: blur(10px);
			border-top: 1px solid var(--line);
			padding: 0.35rem env(safe-area-inset-right) calc(0.35rem + env(safe-area-inset-bottom))
				env(safe-area-inset-left);
		}
		.tabbar a {
			display: flex;
			flex-direction: column;
			align-items: center;
			gap: 0.15rem;
			padding: 0.3rem 0;
			color: #8a94a6;
			text-decoration: none;
			font-size: 0.7rem;
			font-weight: 600;
			-webkit-tap-highlight-color: transparent;
		}
		.tabbar a.active {
			color: var(--navy);
		}
	}
</style>

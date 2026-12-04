<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import type { User, Role } from '$lib/types';
	import { errorMessage } from '$lib/format';

	let users = $state<User[]>([]);
	let showInactive = $state(false);

	// formular (opret / rediger)
	let editing = $state<User | null>(null);
	let name = $state('');
	let email = $state('');
	let number = $state<number | null>(null);
	let role = $state<Role>('player');
	let active = $state(true);
	let password = $state('');
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	async function load() {
		users = await pb.collection('users').getFullList<User>({ sort: 'name' });
	}

	$effect(() => {
		load();
	});

	const visible = $derived(users.filter((u) => showInactive || u.active));

	function reset() {
		editing = null;
		name = email = password = '';
		number = null;
		role = 'player';
		active = true;
	}

	function edit(u: User) {
		editing = u;
		name = u.name;
		email = u.email;
		number = u.number || null;
		role = u.role || 'player';
		active = u.active;
		password = '';
		msg = null;
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		busy = true;
		const data: Record<string, unknown> = {
			name: name.trim(),
			email: email.trim().toLowerCase(),
			number: number || 0,
			role,
			active
		};
		if (password) {
			data.password = password;
			data.passwordConfirm = password;
		}
		try {
			if (editing) {
				await pb.collection('users').update(editing.id, data);
				msg = { ok: true, text: `${name} er opdateret.` };
				if (editing.id === auth.user?.id) await auth.refresh();
			} else {
				if (!password) throw new Error('Angiv en startadgangskode.');
				await pb.collection('users').create({ ...data, emailVisibility: false, verified: true });
				msg = { ok: true, text: `${name} er oprettet. Giv spilleren e-mail og adgangskode.` };
			}
			reset();
			load();
		} catch (err) {
			msg = { ok: false, text: errorMessage(err) };
		} finally {
			busy = false;
		}
	}

	async function remove(u: User) {
		if (
			!confirm(
				`Slet ${u.name} permanent?\n\nALLE spillerens bøder og indbetalinger slettes også. Overvej i stedet at markere spilleren som inaktiv.`
			)
		)
			return;
		try {
			await pb.collection('users').delete(u.id);
			load();
		} catch (err) {
			alert(errorMessage(err));
		}
	}

	function generatePassword() {
		const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
		const arr = crypto.getRandomValues(new Uint32Array(10));
		password = Array.from(arr, (n) => chars[n % chars.length]).join('');
	}
</script>

<div class="grid cols-2">
	<section class="card">
		<h2>{editing ? `Rediger ${editing.name}` : 'Opret spiller'}</h2>
		<form class="stack" onsubmit={submit}>
			<label>Navn <input bind:value={name} required /></label>
			<label>E-mail (bruges til login) <input type="email" bind:value={email} required /></label>
			<div class="row two">
				<label>Trøjenummer <input type="number" min="0" max="99" bind:value={number} /></label>
				<label>
					Rolle
					<select bind:value={role}>
						<option value="player">Spiller</option>
						<option value="admin">Bødekasse-administrator</option>
					</select>
				</label>
			</div>
			<label>
				{editing ? 'Ny adgangskode (lad stå tom for at beholde)' : 'Startadgangskode'}
				<div class="row nowrap">
					<input type="text" bind:value={password} minlength="8" autocomplete="off" />
					<button type="button" class="btn secondary small" onclick={generatePassword}>Generér</button>
				</div>
			</label>
			<label class="check"><input type="checkbox" bind:checked={active} /> Aktiv spiller (får bøder og sæsonbidrag)</label>
			{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
			<div class="row">
				<button class="btn" disabled={busy}>{editing ? 'Gem ændringer' : 'Opret spiller'}</button>
				{#if editing}<button type="button" class="btn secondary" onclick={reset}>Annullér</button>{/if}
			</div>
		</form>
	</section>

	<section class="card">
		<div class="row">
			<h2>Spillere ({visible.length})</h2>
			<span class="spacer"></span>
			<label class="check small"><input type="checkbox" bind:checked={showInactive} /> Vis inaktive</label>
		</div>
		<table>
			<tbody>
				{#each visible as u (u.id)}
					<tr class:inactive={!u.active}>
						<td class="num">{u.number || ''}</td>
						<td>
							<strong>{u.name}</strong>
							{#if u.role === 'admin'}<span class="badge admin">Admin</span>{/if}
							{#if !u.active}<span class="badge">Inaktiv</span>{/if}
							<div class="small muted">{u.email}</div>
						</td>
						<td class="right actions">
							<button class="btn secondary small" onclick={() => edit(u)}>Rediger</button>
							{#if u.id !== auth.user?.id}
								<button class="btn danger small" onclick={() => remove(u)}>Slet</button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
</div>

<style>
	.two,
	.nowrap {
		flex-wrap: nowrap;
	}
	.two label {
		flex: 1;
	}
	.num {
		width: 2rem;
		font-weight: 700;
		color: var(--muted);
	}
	.inactive {
		opacity: 0.6;
	}
	.actions {
		white-space: nowrap;
	}
</style>

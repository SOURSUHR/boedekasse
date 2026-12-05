<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import type { User, Role } from '$lib/types';
	import { errorMessage } from '$lib/format';

	const appLabels: Record<string, string> = { ios: 'iPhone', android: 'Android', desktop: 'Computer' };

	let users = $state<User[]>([]);
	let showInactive = $state(false);

	// formular (opret / rediger)
	let editing = $state<User | null>(null);
	let name = $state('');
	let email = $state('');
	let number = $state<number | null>(null);
	let phone = $state('');
	// Mobilnumre ligger i player_phones (kun synlige for administratorer)
	let phones = $state<Record<string, { id: string; phone: string }>>({});
	let role = $state<Role>('player');
	let active = $state(true);
	let password = $state('');
	let busy = $state(false);
	let msg = $state<{ ok: boolean; text: string } | null>(null);
	// Husk valget, så man kan oprette mange spillere uden invitation i træk
	let sendInviteMail = $state(typeof localStorage === 'undefined' || localStorage.getItem('bk-invite-mail') !== '0');
	$effect(() => {
		localStorage.setItem('bk-invite-mail', sendInviteMail ? '1' : '0');
	});
	let bulk = $state<{ done: number; total: number } | null>(null);
	let mailEnabled = $state<boolean | null>(null);
	let inviting = $state<string | null>(null);

	$effect(() => {
		pb.send<{ enabled: boolean }>('/api/bk/mail-status', {})
			.then((r) => (mailEnabled = r.enabled))
			.catch(() => (mailEnabled = false));
	});

	async function invite(u: { id: string; name: string }) {
		inviting = u.id;
		try {
			const r = await pb.send<{ email: string }>(`/api/bk/invite/${u.id}`, { method: 'POST' });
			return { ok: true, text: `Velkomstmail sendt til ${u.name} (${r.email}).` };
		} catch (err) {
			return { ok: false, text: errorMessage(err) };
		} finally {
			inviting = null;
		}
	}

	async function resendInvite(u: User) {
		const what = u.invited ? 'en ny velkomstmail' : 'velkomstmail';
		if (!confirm(`Send ${what} til ${u.name} (${u.email})?`)) return;
		msg = await invite(u);
		load();
	}

	// Spillere uden rigtig e-mail oprettes med en pladsholder på .invalid
	const noEmail = (u: User) => u.email.endsWith('.invalid');
	// Spillere oprettet uden invitation (de får ingen mails endnu)
	const pending = $derived(users.filter((u) => u.active && !u.invited && !noEmail(u)));

	async function inviteAll() {
		const list = [...pending];
		if (!confirm(`Send velkomstmail til ${list.length} spillere, der ikke er inviteret endnu?`)) return;
		bulk = { done: 0, total: list.length };
		const failed: string[] = [];
		for (const u of list) {
			const r = await invite(u);
			if (!r.ok) failed.push(`${u.name}: ${r.text}`);
			bulk = { done: bulk.done + 1, total: list.length };
			await new Promise((res) => setTimeout(res, 700)); // Resend tillader få mails i sekundet
		}
		bulk = null;
		msg = failed.length
			? { ok: false, text: `${list.length - failed.length} af ${list.length} er inviteret. Fejlede: ${failed.join('; ')}` }
			: { ok: true, text: `Velkomstmail sendt til ${list.length} spillere.` };
		load();
	}

	async function load() {
		const [u, p] = await Promise.all([
			pb.collection('users').getFullList<User>({ sort: 'name' }),
			pb.collection('player_phones').getFullList<{ id: string; player: string; phone: string }>()
		]);
		users = u;
		phones = Object.fromEntries(p.map((r) => [r.player, { id: r.id, phone: r.phone }]));
	}

	function normPhone(v: string) {
		let d = v.replace(/\D/g, '');
		if (d.length === 12 && d.startsWith('0045')) d = d.slice(4);
		if (d.length === 10 && d.startsWith('45')) d = d.slice(2);
		return d;
	}

	function fmtPhone(p: string) {
		return p.replace(/(\d{2})(?=\d)/g, '$1 ');
	}

	async function savePhone(playerId: string, value: string) {
		const existing = phones[playerId];
		if (!value) {
			if (existing) await pb.collection('player_phones').delete(existing.id);
		} else if (!existing) {
			await pb.collection('player_phones').create({ player: playerId, phone: value });
		} else if (existing.phone !== value) {
			await pb.collection('player_phones').update(existing.id, { phone: value });
		}
	}

	$effect(() => {
		load();
	});

	const visible = $derived(users.filter((u) => showInactive || u.active));

	function reset() {
		editing = null;
		name = email = password = phone = '';
		number = null;
		role = 'player';
		active = true;
	}

	function edit(u: User) {
		editing = u;
		name = u.name;
		email = u.email;
		number = u.number || null;
		phone = phones[u.id]?.phone ?? '';
		role = u.role || 'player';
		active = u.active;
		password = '';
		msg = null;
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		msg = null;
		const phoneValue = normPhone(phone);
		if (phoneValue && phoneValue.length !== 8) {
			msg = { ok: false, text: 'Mobilnummeret skal være 8 cifre.' };
			return;
		}
		const owner = Object.entries(phones).find(([pid, p]) => p.phone === phoneValue && pid !== editing?.id);
		if (phoneValue && owner) {
			const other = users.find((u) => u.id === owner[0]);
			msg = { ok: false, text: `Nummeret tilhører allerede ${other?.name ?? 'en anden spiller'}.` };
			return;
		}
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
				await savePhone(editing.id, phoneValue);
				msg = { ok: true, text: `${name} er opdateret.` };
				if (editing.id === auth.user?.id) await auth.refresh();
			} else {
				const willMail = sendInviteMail && mailEnabled;
				if (!password) {
					// Spilleren vælger selv adgangskode via linket i mailen
					const pw = randomPassword(24);
					data.password = pw;
					data.passwordConfirm = pw;
				}
				const created = await pb.collection('users').create({ ...data, emailVisibility: false, verified: true });
				if (phoneValue) await savePhone(created.id, phoneValue);
				if (willMail) {
					const r = await invite({ id: created.id, name: created.name });
					msg = r.ok ? { ok: true, text: `${name} er oprettet, og der er sendt en velkomstmail.` } : { ok: false, text: `${name} er oprettet, men mailen fejlede: ${r.text}` };
				} else {
					msg = password
						? { ok: true, text: `${name} er oprettet. Giv spilleren e-mail og adgangskode.` }
						: { ok: true, text: `${name} er oprettet uden invitation. Spilleren får ingen mails, før du inviterer.` };
				}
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

	function randomPassword(len = 10) {
		const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
		const arr = crypto.getRandomValues(new Uint32Array(len));
		return Array.from(arr, (n) => chars[n % chars.length]).join('');
	}

	function generatePassword() {
		password = randomPassword(10);
	}
</script>

<div class="grid cols-2">
	<section class="card">
		<h2>{editing ? `Rediger ${editing.name}` : 'Opret spiller'}</h2>
		<form class="stack" onsubmit={submit}>
			<label>Navn <input bind:value={name} required /></label>
			<label>E-mail (bruges til login) <input type="email" bind:value={email} required /></label>
			<label>
				Mobilnummer (bruges til at matche MobilePay-indbetalinger)
				<input type="tel" inputmode="tel" autocomplete="off" placeholder="12 34 56 78" bind:value={phone} />
			</label>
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
				{editing ? 'Ny adgangskode (lad stå tom for at beholde)' : sendInviteMail && mailEnabled ? 'Startadgangskode (valgfri – spilleren vælger selv via mailen)' : 'Startadgangskode'}
				<div class="row nowrap">
					<input type="text" bind:value={password} minlength="8" autocomplete="off" />
					<button type="button" class="btn secondary small" onclick={generatePassword}>Generér</button>
				</div>
			</label>
			<label class="check"><input type="checkbox" bind:checked={active} /> Aktiv spiller (får bøder og sæsonbidrag)</label>
			{#if !editing}
				<label class="check">
					<input type="checkbox" bind:checked={sendInviteMail} disabled={!mailEnabled} />
					Send velkomstmail med link til at vælge adgangskode
				</label>
				{#if !sendInviteMail}
					<p class="small muted nomail">Spilleren oprettes uden invitation og får ingen mails om bøder eller sæsonbidrag, før du inviterer (fx alle på én gang nedenfor).</p>
				{/if}
				{#if mailEnabled === false}
					<p class="small muted nomail">Der er ikke sat mail op endnu (Resend-API eller SMTP), så der kan ikke sendes mails.</p>
				{/if}
			{/if}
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
		{#if pending.length && mailEnabled}
			<div class="alert info row">
				<span>{pending.length} {pending.length === 1 ? 'spiller er' : 'spillere er'} ikke inviteret endnu og får ingen mails.</span>
				<span class="spacer"></span>
				<button class="btn small" disabled={!!bulk} onclick={inviteAll}>
					{bulk ? `Sender ${bulk.done}/${bulk.total} …` : `Invitér alle (${pending.length})`}
				</button>
			</div>
		{/if}
		<table>
			<tbody>
				{#each visible as u (u.id)}
					<tr class:inactive={!u.active}>
						<td class="num">{u.number || ''}</td>
						<td>
							<strong>{u.name}</strong>
							{#if u.role === 'admin'}<span class="badge admin">Admin</span>{/if}
							{#if !u.active}<span class="badge">Inaktiv</span>{/if}
							{#if noEmail(u)}<span class="badge" title="Ret e-mailen under Rediger, så spilleren kan inviteres">Mangler e-mail</span>
							{:else if !u.invited}<span class="badge" title="Får ingen mails, før spilleren er inviteret">Ikke inviteret</span>{/if}
							{#if u.app_platform}
								<span class="badge app" title="Har åbnet den installerede app">📱 {appLabels[u.app_platform] ?? u.app_platform}</span>
							{/if}
							<div class="small muted">{noEmail(u) ? 'Ingen e-mail' : u.email}{#if phones[u.id]} · {fmtPhone(phones[u.id].phone)}{/if}</div>
						</td>
						<td class="right actions">
							{#if mailEnabled && !noEmail(u)}
								<button class="btn secondary small" title={u.invited ? 'Send velkomstmail igen' : 'Send velkomstmail'} disabled={inviting === u.id} onclick={() => resendInvite(u)}>✉️</button>
							{/if}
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
	.nomail {
		margin: -0.4rem 0 0;
	}
	.actions {
		white-space: nowrap;
	}
</style>

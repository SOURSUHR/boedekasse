<script lang="ts">
	import { pb } from '$lib/pb';
	import { auth } from '$lib/auth.svelte';
	import { errorMessage } from '$lib/format';

	// E-mails gemmes i samme felt som push-valgene (users.push_prefs); mangler en nøgle, er den slået til
	type MailPref = 'mail_fines' | 'mail_monthly';
	const labels: Record<MailPref, { label: string; hint: string }> = {
		mail_fines: { label: 'Nye bøder', hint: 'Mail med bøden, kommentar og din saldo' },
		mail_monthly: { label: 'Sæsonbidrag', hint: 'Mail når det månedlige sæsonbidrag skal betales' }
	};
	const keys = Object.keys(labels) as MailPref[];

	const saved = (auth.user?.push_prefs ?? {}) as Record<string, boolean>;
	let prefs = $state<Record<MailPref, boolean>>({
		mail_fines: saved.mail_fines !== false,
		mail_monthly: saved.mail_monthly !== false
	});
	let msg = $state<{ ok: boolean; text: string } | null>(null);

	async function save(key: MailPref) {
		msg = null;
		try {
			const current = (auth.user?.push_prefs ?? {}) as Record<string, boolean>;
			await pb.collection('users').update(auth.user!.id, { push_prefs: { ...current, [key]: prefs[key] } });
			await auth.refresh();
		} catch (err) {
			prefs[key] = !prefs[key];
			msg = { ok: false, text: errorMessage(err) };
		}
	}
</script>

<section class="card">
	<h2>E-mails</h2>
	<p class="small muted">Sendes til {auth.user?.email}.</p>
	<div class="prefs">
		{#each keys as key (key)}
			<label class="pref">
				<input type="checkbox" bind:checked={prefs[key]} onchange={() => save(key)} />
				<span>
					<strong>{labels[key].label}</strong>
					<span class="small muted">{labels[key].hint}</span>
				</span>
			</label>
		{/each}
	</div>
	{#if msg}<div class="alert {msg.ok ? 'success' : 'error'}">{msg.text}</div>{/if}
</section>

<style>
	.prefs {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin: 0.5rem 0;
	}
	.pref {
		display: flex;
		flex-direction: row;
		align-items: flex-start;
		gap: 0.6rem;
		cursor: pointer;
		font-weight: 400;
	}
	.pref input {
		margin-top: 0.2rem;
		width: auto;
	}
	.pref > span {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}
</style>

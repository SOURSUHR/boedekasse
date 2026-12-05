import { pb } from './pb';
import { auth } from './auth.svelte';
import type { FineComment, FineReaction, Reaction } from './types';

// Reaktioner og kommentarer på bøder. Én instans pr. side; load() henter for de
// bøder, der vises, så hver bøde ikke laver sine egne kald.
export class SocialState {
	reactions = $state<Record<string, FineReaction[]>>({});
	comments = $state<Record<string, FineComment[]>>({});

	async load(fineIds: string[]) {
		const ids = [...new Set(fineIds)].filter((id) => !(id in this.reactions));
		for (const id of ids) {
			this.reactions[id] = [];
			this.comments[id] = [];
		}
		for (let i = 0; i < ids.length; i += 40) {
			const chunk = ids.slice(i, i + 40);
			const params = Object.fromEntries(chunk.map((id, n) => [`f${n}`, id]));
			const filter = pb.filter(chunk.map((_, n) => `fine = {:f${n}}`).join(' || '), params);
			const [r, c] = await Promise.all([
				pb.collection('fine_reactions').getFullList<FineReaction>({ filter, fields: 'id,fine,user,emoji' }),
				pb.collection('fine_comments').getFullList<FineComment>({ filter, sort: 'created', expand: 'user', fields: 'id,fine,user,text,created,expand.user.id,expand.user.name' })
			]);
			for (const x of r) (this.reactions[x.fine] ??= []).push(x);
			for (const x of c) (this.comments[x.fine] ??= []).push(x);
		}
	}

	counts(fineId: string) {
		const out = new Map<Reaction, { n: number; mine: boolean }>();
		for (const r of this.reactions[fineId] ?? []) {
			const c = out.get(r.emoji) ?? { n: 0, mine: false };
			c.n++;
			if (r.user === auth.user?.id) c.mine = true;
			out.set(r.emoji, c);
		}
		return out;
	}

	async toggle(fineId: string, emoji: Reaction) {
		const me = auth.user?.id;
		if (!me) return;
		const list = this.reactions[fineId] ?? [];
		const mine = list.find((r) => r.user === me && r.emoji === emoji);
		if (mine) {
			this.reactions[fineId] = list.filter((r) => r !== mine);
			try {
				await pb.collection('fine_reactions').delete(mine.id);
			} catch {
				this.reactions[fineId] = [...(this.reactions[fineId] ?? []), mine];
			}
		} else {
			const tmp = { id: `tmp-${emoji}`, fine: fineId, user: me, emoji } as FineReaction;
			this.reactions[fineId] = [...list, tmp];
			try {
				const rec = await pb.collection('fine_reactions').create<FineReaction>({ fine: fineId, emoji });
				this.reactions[fineId] = (this.reactions[fineId] ?? []).map((r) => (r === tmp || r.id === tmp.id ? rec : r));
			} catch {
				this.reactions[fineId] = (this.reactions[fineId] ?? []).filter((r) => r.id !== tmp.id);
			}
		}
	}

	async addComment(fineId: string, text: string) {
		const rec = await pb.collection('fine_comments').create<FineComment>({ fine: fineId, text }, { expand: 'user' });
		this.comments[fineId] = [...(this.comments[fineId] ?? []), rec];
	}

	async removeComment(c: FineComment) {
		await pb.collection('fine_comments').delete(c.id);
		this.comments[c.fine] = (this.comments[c.fine] ?? []).filter((x) => x.id !== c.id);
	}
}

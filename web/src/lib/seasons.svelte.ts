import { pb } from './pb';
import type { RecordModel } from 'pocketbase';

// Holdets sæsoner (collection "seasons"). Den aktuelle sæson er den uden end_date.
// Indlæses af layoutet, før siderne vises, så seasonStart() i format.ts kender den.

export interface Season extends RecordModel {
	name: string;
	start_date: string;
	end_date: string;
	closed_by: string;
}

const parse = (s: string) => new Date(s.replace(' ', 'T'));

class SeasonState {
	list = $state<Season[]>([]); // nyeste først
	loaded = $state(false);
	current = $derived(this.list.find((s) => !s.end_date) ?? null);

	async load() {
		try {
			this.list = await pb.collection('seasons').getFullList<Season>({ sort: '-start_date' });
		} catch {
			this.list = [];
		} finally {
			this.loaded = true;
		}
	}

	byId(id: string | null | undefined) {
		return (id && this.list.find((s) => s.id === id)) || this.current;
	}
}

export const seasons = new SeasonState();

/** Sæsonens periode; to = null for den aktuelle sæson */
export function seasonRange(s: Season) {
	return { from: parse(s.start_date), to: s.end_date ? parse(s.end_date) : null };
}

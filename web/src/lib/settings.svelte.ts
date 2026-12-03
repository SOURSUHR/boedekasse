import { pb } from './pb';
import type { Settings } from './types';

class SettingsState {
	value = $state<Settings | null>(null);
	#loading: Promise<void> | null = null;

	load(force = false) {
		if (this.#loading && !force) return this.#loading;
		this.#loading = pb
			.collection('settings')
			.getFirstListItem<Settings>('')
			.then((s) => {
				this.value = s;
			})
			.catch(() => {
				this.value = null;
			});
		return this.#loading;
	}
}

export const settings = new SettingsState();

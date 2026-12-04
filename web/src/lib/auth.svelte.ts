import { pb } from './pb';
import type { User } from './types';

class AuthState {
	user = $state<User | null>(pb.authStore.record as User | null);
	isAdmin = $derived(this.user?.role === 'admin');

	constructor() {
		pb.authStore.onChange((_token, record) => {
			this.user = record as User | null;
		});
	}

	async login(email: string, password: string) {
		// E-mails gemmes altid med små bogstaver, så login ikke afhænger af store/små bogstaver
		await pb.collection('users').authWithPassword(email.trim().toLowerCase(), password);
	}

	async refresh() {
		if (!pb.authStore.isValid) return;
		try {
			await pb.collection('users').authRefresh();
		} catch {
			pb.authStore.clear();
		}
	}

	logout() {
		pb.authStore.clear();
	}
}

export const auth = new AuthState();

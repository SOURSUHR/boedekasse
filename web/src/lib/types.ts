import type { RecordModel } from 'pocketbase';

export type Role = 'player' | 'admin';

export interface User extends RecordModel {
	email: string;
	name: string;
	role: Role;
	active: boolean;
	number: number;
	avatar: string;
	app_platform?: '' | 'ios' | 'android' | 'desktop';
	app_seen?: string;
	invited?: string;
	push_prefs?: Partial<
		Record<'fines' | 'payments' | 'monthly' | 'reminders' | 'mail_fines' | 'mail_monthly', boolean>
	> | null;
}

export interface FineTypeData {
	code: string;
	category: 'Øl' | 'Fest' | 'Sæson';
	description: string;
	amount: number;
	points: number;
	note: string;
	per_unit: boolean;
	unit_label: string;
	auto_monthly: boolean;
	active: boolean;
	sort: number;
}

export interface FineType extends RecordModel, FineTypeData {}

export interface Fine extends RecordModel {
	player: string;
	fine_type: string;
	quantity: number;
	amount: number;
	points: number;
	date: string;
	comment: string;
	issued_by: string;
	expand?: { player?: User; fine_type?: FineType; issued_by?: User };
}

export interface Payment extends RecordModel {
	player: string;
	amount: number;
	date: string;
	method: string;
	note: string;
	registered_by: string;
	expand?: { player?: User; registered_by?: User };
}

export interface Expense extends RecordModel {
	date: string;
	amount: number;
	description: string;
	category: string;
	paid_to: string;
	receipt: string;
	registered_by: string;
}

export interface Balance extends RecordModel {
	name: string;
	number: number;
	active: boolean;
	fines_total: number;
	points_total: number;
	fines_count: number;
	paid_total: number;
	balance: number;
}

export interface Settings extends RecordModel {
	mobilepay_url: string;
	mobilepay_name: string;
	mobilepay_code: string;
	push_reminder_enabled: boolean;
	push_reminder_min: number;
	facebook_group_url: string;
}

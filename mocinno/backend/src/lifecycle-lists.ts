import { buildShipIndex } from '@/unified-airbridge';

const DAY = 24 * 60 * 60 * 1000;
const INACTIVE_DAYS = 90;
const WARN_DAYS = 60;

export const AGED_OUT_RESULT = 'verified_but_over_18';

export const LIFECYCLE_EMAIL_KINDS = ['aged_out', 'never_shipped'] as const;
export type LifecycleEmailKind = (typeof LIFECYCLE_EMAIL_KINDS)[number];

const SUSPEND_AFTER_DAYS = 30;

export const suspendAfter = (sentAt: Date) => new Date(sentAt.getTime() + SUSPEND_AFTER_DAYS * DAY);

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const NEVER_SHIPPED_REASON = 'never_shipped';

export function parseEmails(text: string) {
	const matches = text.match(/[^\s,;:<>()[\]"']+@[^\s,;:<>()[\]"']+\.[^\s,;:<>()[\]"']+/g) ?? [];
	return [...new Set(matches.map(normalizeEmail))];
}

export type LifecycleMember = {
	containerId: number;
	username: string;
	email: string | null;
	node: string | null;
	joinedAt: Date | null;
	lastSshAt: Date | null;
	hcaResult: string | null;
	agedOutAt: Date | null;
};

export type LifecycleRow = LifecycleMember & { lastShippedAt: Date | null };

export type LifecycleLists = {
	agedOut: LifecycleRow[];
	neverShipped: LifecycleRow[];
	toWarn: LifecycleRow[];
	stale: LifecycleRow[];
};

const time = (date: Date | null) => date?.getTime() ?? 0;

export function buildLifecycleLists(
	members: LifecycleMember[],
	ships: { email: string; approvedAt: string | null }[],
	now: Date
): LifecycleLists {
	const { latestByEmail } = buildShipIndex(ships);
	const cutoff = now.getTime() - INACTIVE_DAYS * DAY;
	const warnCutoff = now.getTime() - WARN_DAYS * DAY;
	const lists: LifecycleLists = { agedOut: [], neverShipped: [], toWarn: [], stale: [] };

	for (const member of members) {
		const latest = member.email ? latestByEmail.get(normalizeEmail(member.email)) : undefined;
		const row = {
			...member,
			lastShippedAt: latest !== undefined && Number.isFinite(latest) ? new Date(latest) : null
		};

		if (member.hcaResult === AGED_OUT_RESULT) {
			lists.agedOut.push(row);
			continue;
		}

		if (!member.email) continue;

		if (latest === undefined) {
			if (time(member.joinedAt) <= cutoff) lists.neverShipped.push(row);
			if (time(member.joinedAt) <= warnCutoff) lists.toWarn.push(row);
		} else if (latest < cutoff) {
			lists.stale.push(row);
		}
	}

	lists.agedOut.sort((a, b) => time(a.agedOutAt) - time(b.agedOutAt));
	lists.neverShipped.sort((a, b) => time(a.joinedAt) - time(b.joinedAt));
	lists.toWarn.sort((a, b) => time(a.joinedAt) - time(b.joinedAt));
	lists.stale.sort((a, b) => time(a.lastShippedAt) - time(b.lastShippedAt));

	return lists;
}

export type SuspensionStatus = 'due' | 'waiting' | 'unconfirmed' | 'exempt' | 'suspended';

export type WarningRecord = { status: string; sentAt: Date | null };

export type SuspensionRow = LifecycleRow & {
	warnedAt: Date | null;
	suspendAfter: Date | null;
	suspension: SuspensionStatus;
};

export function buildSuspensionList(
	toWarn: LifecycleRow[],
	warnings: Map<string, WarningRecord>,
	exempt: Set<string>,
	suspended: Set<number>,
	now: Date
): SuspensionRow[] {
	const rows: SuspensionRow[] = [];

	for (const row of toWarn) {
		if (!row.email) continue;

		const email = normalizeEmail(row.email);
		const warning = warnings.get(email);
		if (!warning || warning.status === 'failed') continue;

		const warnedAt = warning.status === 'sent' ? warning.sentAt : null;
		const deadline = warnedAt ? suspendAfter(warnedAt) : null;

		let suspension: SuspensionStatus;
		if (suspended.has(row.containerId)) suspension = 'suspended';
		else if (exempt.has(email)) suspension = 'exempt';
		else if (!deadline) suspension = 'unconfirmed';
		else if (deadline > now) suspension = 'waiting';
		else suspension = 'due';

		rows.push({ ...row, warnedAt, suspendAfter: deadline, suspension });
	}

	return rows.sort((a, b) => time(a.suspendAfter) - time(b.suspendAfter));
}

export type ActiveSuspension = {
	containerId: number;
	email: string;
	suspendedAt: Date;
};

export function findResolvedSuspensions<T extends ActiveSuspension>(
	active: T[],
	ships: { email: string; approvedAt: string | null }[],
	exempt: Set<string>
) {
	const { latestByEmail } = buildShipIndex(ships);

	return active.flatMap((suspension): (T & { resolution: 'shipped' | 'exempt' })[] => {
		const email = normalizeEmail(suspension.email);
		if (latestByEmail.has(email)) return [{ ...suspension, resolution: 'shipped' }];
		if (exempt.has(email)) return [{ ...suspension, resolution: 'exempt' }];
		return [];
	});
}

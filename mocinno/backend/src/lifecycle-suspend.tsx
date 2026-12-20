import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { render } from 'react-email';

import { db, schema } from '@/db';
import { findContainerById } from '@/db-helpers';
import { SMTP_FROM } from '@/env';
import { getBackfillStatus, getSyncError, syncShips } from '@/unified-sync';
import { getSuspensionState, pendingSuspensionEmails } from '@/lifecycle';
import {
	NEVER_SHIPPED_REASON,
	normalizeEmail,
	parseEmails,
	type SuspensionRow
} from '@/lifecycle-lists';
import transporter from '@/mail';
import {
	fetchContainerConfig,
	NEVER_SHIPPED_SUSPENSION,
	PveUnreachableError,
	suspendContainer,
	unsuspendContainer
} from '@/pve-utils';
import SuspendedEmail, { subject as suspendedSubject } from '@email/suspended';

const SUSPEND_DELAY_MS = 1000;
const NEVER_SHIPPED_DESCRIPTION = `suspend: ${NEVER_SHIPPED_SUSPENSION}`;

const suspensions = schema.lifecycleSuspensionsTable;
const emails = schema.lifecycleEmailsTable;

type SuspensionJob = {
	running: boolean;
	phase: 'syncing' | 'suspending' | 'done';
	total: number;
	suspended: number;
	skipped: { username: string; reason: string }[];
	failed: { username: string; error: string }[];
	emailFailed: { email: string; error: string }[];
	cancelRequested: boolean;
	current: string | null;
	error: string | null;
	startedBy: string;
	startedAt: Date;
	finishedAt: Date | null;
};

let job: SuspensionJob | null = null;

export const getSuspensionJob = () => job;

let queue: Promise<unknown> = Promise.resolve();

const containerLocks = new Map<number, Promise<unknown>>();

export function withContainerLock<T>(containerId: number, fn: () => Promise<T>): Promise<T> {
	const run = (containerLocks.get(containerId) ?? Promise.resolve()).then(fn, fn);
	const tail = run.catch(() => {});
	containerLocks.set(containerId, tail);
	tail.then(() => {
		if (containerLocks.get(containerId) === tail) containerLocks.delete(containerId);
	});
	return run;
}

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
	const run = queue.then(fn, fn);
	queue = run.catch(() => {});
	return run;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function sendSuspensionTestEmail(to: string) {
	const html = await render(<SuspendedEmail email={to} username="orpheus" ctid={100} />);
	await transporter.sendMail({ from: SMTP_FROM, to, subject: `[TEST] ${suspendedSubject}`, html });
}

type SuspensionEmailTarget = {
	containerId: number;
	vmid: number;
	email: string;
	username: string;
};

async function sendSuspensionEmail(target: SuspensionEmailTarget, sentBy: string) {
	const email = normalizeEmail(target.email);
	const where = and(eq(emails.email, email), eq(emails.kind, 'suspended'));
	const values = {
		container_id: target.containerId,
		username: target.username,
		status: 'sending',
		error: null,
		sent_by: sentBy,
		sent_at: null,
		updated_at: new Date()
	};

	await db
		.insert(emails)
		.values({ email, kind: 'suspended', ...values })
		.onConflictDoUpdate({ target: [emails.email, emails.kind], set: values });

	let delivered = false;
	try {
		const html = await render(
			<SuspendedEmail email={email} username={target.username} ctid={target.vmid} />
		);
		await transporter.sendMail({ from: SMTP_FROM, to: email, subject: suspendedSubject, html });
		delivered = true;

		await db
			.update(emails)
			.set({ status: 'sent', sent_at: new Date(), updated_at: new Date() })
			.where(where);
	} catch (err) {
		if (!delivered) {
			await db
				.update(emails)
				.set({ status: 'failed', error: errorMessage(err), updated_at: new Date() })
				.where(where);
		}
		throw err;
	}
}

async function sendPendingSuspensionEmails(sentBy: string) {
	const [{ confirmed }, emailRows] = await Promise.all([
		getSuspensionState(),
		db.select().from(emails)
	]);

	const failed: { email: string; error: string }[] = [];
	let sent = 0;
	for (const target of pendingSuspensionEmails(confirmed, emailRows)) {
		try {
			await sendSuspensionEmail(target, sentBy);
			sent++;
		} catch (err) {
			failed.push({ email: target.email, error: errorMessage(err) });
		}
	}
	return { sent, failed };
}

export async function retrySuspensionEmails(sentBy: string) {
	if (job?.running) return { success: false, message: 'Suspensions are running' };

	const { sent, failed } = await exclusive(() => sendPendingSuspensionEmails(sentBy));
	return {
		success: failed.length === 0,
		message: `${sent} sent, ${failed.length} failed`
	};
}

export async function hasUnfinishedPurge(containerId: number) {
	const [purge] = await db
		.select({ id: schema.containerPurgesTable.id })
		.from(schema.containerPurgesTable)
		.where(
			and(
				eq(schema.containerPurgesTable.container_id, containerId),
				isNull(schema.containerPurgesTable.finished_at)
			)
		)
		.limit(1);
	return !!purge;
}

async function suspendOne(
	row: SuspensionRow & { email: string },
	suspendedBy: string
): Promise<{ skipped: string } | { vmid: number }> {
	const container = await findContainerById(row.containerId);
	if (!container?.vmid || !container.node) throw new Error('Container has no vmid or node');

	const [exempt] = await db
		.select({ email: schema.lifecycleExemptionsTable.email })
		.from(schema.lifecycleExemptionsTable)
		.where(eq(schema.lifecycleExemptionsTable.email, normalizeEmail(row.email)));
	if (exempt) return { skipped: 'exempt' };

	const config = await fetchContainerConfig({ node: container.node, vmid: container.vmid });
	const description = config.description?.trim() ?? '';
	if (description.toLowerCase().includes('suspend') && description !== NEVER_SHIPPED_DESCRIPTION) {
		return { skipped: 'already suspended' };
	}

	const values = {
		vmid: container.vmid,
		node: container.node,
		email: normalizeEmail(row.email),
		username: container.username,
		reason: NEVER_SHIPPED_REASON,
		suspended_by: suspendedBy,
		suspended_at: new Date(),
		confirmed_at: null,
		restored_at: null,
		restored_by: null,
		restore_reason: null
	};

	const claimed = await db
		.insert(suspensions)
		.values({ container_id: container.id, ...values })
		.onConflictDoUpdate({
			target: suspensions.container_id,
			set: values,
			setWhere: or(isNotNull(suspensions.restored_at), isNull(suspensions.confirmed_at))
		})
		.returning({ id: suspensions.container_id });

	if (claimed.length === 0) return { skipped: 'already recorded as suspended' };

	await suspendContainer(container, NEVER_SHIPPED_SUSPENSION);

	await db
		.update(suspensions)
		.set({ confirmed_at: new Date() })
		.where(eq(suspensions.container_id, container.id));

	return { vmid: container.vmid };
}

async function runSuspensions(current: SuspensionJob) {
	await syncShips({ force: true });
	const syncError = getSyncError();
	if (syncError) throw new Error(syncError);

	current.phase = 'suspending';

	const { toSuspend } = await getSuspensionState();
	const due = toSuspend.filter(
		(row): row is SuspensionRow & { email: string } => row.suspension === 'due' && !!row.email
	);
	current.total = due.length;

	const unreachable = new Set<string>();
	const emailed = new Set<string>();

	for (const row of due) {
		if (current.cancelRequested) break;
		current.current = row.username;
		let vmid: number;

		if (row.node && unreachable.has(row.node)) {
			current.skipped.push({ username: row.username, reason: `${row.node} unreachable` });
			continue;
		}

		try {
			const result = await withContainerLock(row.containerId, () =>
				suspendOne(row, current.startedBy)
			);
			if ('skipped' in result) {
				current.skipped.push({ username: row.username, reason: result.skipped });
				continue;
			}
			vmid = result.vmid;
			current.suspended++;
		} catch (err) {
			const error = errorMessage(err);
			console.error(`Lifecycle suspension failed for ${row.username}:`, error);
			current.failed.push({ username: row.username, error });
			if (err instanceof PveUnreachableError && row.node) unreachable.add(row.node);
			continue;
		} finally {
			if (!current.cancelRequested) await Bun.sleep(SUSPEND_DELAY_MS);
		}

		const email = normalizeEmail(row.email);
		if (emailed.has(email)) continue;
		emailed.add(email);

		try {
			await sendSuspensionEmail(
				{ containerId: row.containerId, vmid, email, username: row.username },
				current.startedBy
			);
		} catch (err) {
			current.emailFailed.push({ email, error: errorMessage(err) });
		}
	}

	current.current = null;
}

export function cancelLifecycleSuspensions() {
	if (!job?.running) return { success: false, message: 'No suspensions are running' };
	job.cancelRequested = true;
	return { success: true, message: 'Stopping after the current container' };
}

export async function startLifecycleSuspensions(startedBy: string) {
	if (!(await getBackfillStatus())?.startsWith('finished')) {
		return {
			success: false,
			message: 'Unified backfill not finished'
		};
	}

	if (job?.running) return { success: false, message: 'Suspensions are already running' };

	const current: SuspensionJob = {
		running: true,
		phase: 'syncing',
		total: 0,
		suspended: 0,
		skipped: [],
		failed: [],
		emailFailed: [],
		cancelRequested: false,
		current: null,
		error: null,
		startedBy,
		startedAt: new Date(),
		finishedAt: null
	};
	job = current;

	exclusive(() => runSuspensions(current))
		.catch((err) => {
			current.error = errorMessage(err);
			console.error('Lifecycle suspensions crashed:', err);
		})
		.finally(() => {
			current.running = false;
			current.phase = 'done';
			current.current = null;
			current.finishedAt = new Date();
		});

	return { success: true, message: 'Suspensions started' };
}

async function restore(
	row: { containerId: number; email: string; resolution: string },
	restoredBy: string
) {
	if (await hasUnfinishedPurge(row.containerId)) return false;

	if (row.resolution === 'exempt') {
		const [exempt] = await db
			.select({ email: schema.lifecycleExemptionsTable.email })
			.from(schema.lifecycleExemptionsTable)
			.where(eq(schema.lifecycleExemptionsTable.email, normalizeEmail(row.email)));
		if (!exempt) return false;
	}

	const container = await findContainerById(row.containerId);

	if (container) {
		if (!container.vmid || !container.node) throw new Error('Container has no vmid or node');
		const config = await fetchContainerConfig({ node: container.node, vmid: container.vmid });
		if (config.description?.trim() === NEVER_SHIPPED_DESCRIPTION)
			await unsuspendContainer(container);
	}

	await db
		.update(suspensions)
		.set({ restored_at: new Date(), restored_by: restoredBy, restore_reason: row.resolution })
		.where(and(eq(suspensions.container_id, row.containerId), isNull(suspensions.restored_at)));
	return true;
}

export function restoreResolvedSuspensions(restoredBy: string) {
	return exclusive(async () => {
		const { resolved } = await getSuspensionState();
		let restored = 0;
		const unreachable = new Set<string>();

		for (const row of resolved) {
			if (unreachable.has(row.node)) continue;

			try {
				const done = await withContainerLock(row.containerId, () => restore(row, restoredBy));
				if (done) restored++;
			} catch (err) {
				console.error(`Failed to restore container ${row.containerId}:`, errorMessage(err));
				if (err instanceof PveUnreachableError) unreachable.add(row.node);
			}

			await Bun.sleep(SUSPEND_DELAY_MS);
		}

		if (resolved.length > 0) {
			console.log(`Lifecycle restore: ${restored} of ${resolved.length} restored`);
		}
		return restored;
	});
}

export async function markRestoredByAdmin(containerId: number, restoredBy: string) {
	await db
		.update(suspensions)
		.set({ restored_at: new Date(), restored_by: restoredBy, restore_reason: 'admin' })
		.where(and(eq(suspensions.container_id, containerId), isNull(suspensions.restored_at)));
}

export async function addExemptions(text: string, note: string | null, addedBy: string) {
	const parsed = parseEmails(text);
	if (parsed.length === 0) return { found: 0, added: 0 };

	const added = await db
		.insert(schema.lifecycleExemptionsTable)
		.values(parsed.map((email) => ({ email, note, added_by: addedBy })))
		.onConflictDoNothing()
		.returning({ email: schema.lifecycleExemptionsTable.email });

	restoreResolvedSuspensions(addedBy).catch((err) =>
		console.error('Lifecycle restore after exemption failed:', errorMessage(err))
	);

	return { found: parsed.length, added: added.length };
}

export async function removeExemptions(list: string[]) {
	const normalized = list.map(normalizeEmail);
	if (normalized.length === 0) return 0;

	const removed = await db
		.delete(schema.lifecycleExemptionsTable)
		.where(inArray(schema.lifecycleExemptionsTable.email, normalized))
		.returning({ email: schema.lifecycleExemptionsTable.email });

	return removed.length;
}

Bun.cron('0 5 * * *', () =>
	restoreResolvedSuspensions('system').catch((err) =>
		console.error('Lifecycle restore failed:', errorMessage(err))
	)
);

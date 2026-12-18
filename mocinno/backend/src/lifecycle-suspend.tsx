import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { render } from 'react-email';

import { db, schema } from '@/db';
import { findContainerById } from '@/db-helpers';
import { SMTP_FROM } from '@/env';
import { getBackfillStatus, getSyncError, syncShips } from '@/unified-sync';
import { getSuspensionState } from '@/lifecycle';
import {
	NEVER_SHIPPED_REASON,
	normalizeEmail,
	parseEmails,
	type SuspensionRow
} from '@/lifecycle-lists';
import transporter from '@/mail';
import {
	getContainerConfig,
	isContainerSuspended,
	suspendContainer,
	unsuspendContainer
} from '@/pve-utils';
import SuspendedEmail, { subject as suspendedSubject } from '@email/suspended';

const SUSPEND_DELAY_MS = 1000;
const DESCRIPTION_REASON = 'never shipped';
const DESCRIPTION = `suspend: ${DESCRIPTION_REASON}`;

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
	current: string | null;
	error: string | null;
	startedBy: string;
	startedAt: Date;
	finishedAt: Date | null;
};

let job: SuspensionJob | null = null;

export const getSuspensionJob = () => job;

let queue: Promise<unknown> = Promise.resolve();

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
	const run = queue.then(fn, fn);
	queue = run.catch(() => {});
	return run;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

function assertEmailReady() {
	if (!suspendedSubject) throw new Error('The suspension email has no copy yet');
}

export async function sendSuspensionTestEmail(to: string) {
	assertEmailReady();

	const html = await render(<SuspendedEmail email={to} />);
	await transporter.sendMail({ from: SMTP_FROM, to, subject: `[TEST] ${suspendedSubject}`, html });
}

async function sendSuspensionEmail(row: SuspensionRow & { email: string }, sentBy: string) {
	const email = normalizeEmail(row.email);
	const where = and(eq(emails.email, email), eq(emails.kind, 'suspended'));
	const values = {
		container_id: row.containerId,
		username: row.username,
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
		const html = await render(<SuspendedEmail email={email} />);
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

async function suspendOne(
	row: SuspensionRow & { email: string },
	suspendedBy: string
): Promise<string | null> {
	const container = await findContainerById(row.containerId);
	if (!container?.vmid || !container.node) throw new Error('Container has no vmid or node');

	if (await isContainerSuspended(container)) return 'already suspended';

	const values = {
		vmid: container.vmid,
		node: container.node,
		email: normalizeEmail(row.email),
		username: container.username,
		reason: NEVER_SHIPPED_REASON,
		suspended_by: suspendedBy,
		suspended_at: new Date(),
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
			setWhere: isNotNull(suspensions.restored_at)
		})
		.returning({ id: suspensions.container_id });

	if (claimed.length === 0) return 'already recorded as suspended';

	try {
		await suspendContainer(container, DESCRIPTION_REASON);
	} catch (err) {
		if (!(await isContainerSuspended(container))) {
			await db
				.update(suspensions)
				.set({
					restored_at: new Date(),
					restored_by: 'system',
					restore_reason: `suspend failed: ${errorMessage(err)}`
				})
				.where(eq(suspensions.container_id, container.id));
		}
		throw err;
	}

	return null;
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

	const emailed = new Set<string>();

	for (const row of due) {
		current.current = row.username;

		try {
			const skipped = await suspendOne(row, current.startedBy);
			if (skipped) {
				current.skipped.push({ username: row.username, reason: skipped });
				continue;
			}
			current.suspended++;
		} catch (err) {
			const error = errorMessage(err);
			console.error(`Lifecycle suspension failed for ${row.username}:`, error);
			current.failed.push({ username: row.username, error });
			continue;
		}

		const email = normalizeEmail(row.email);
		if (!emailed.has(email)) {
			emailed.add(email);
			try {
				await sendSuspensionEmail(row, current.startedBy);
			} catch (err) {
				current.emailFailed.push({ email, error: errorMessage(err) });
			}
		}

		await Bun.sleep(SUSPEND_DELAY_MS);
	}
}

export async function startLifecycleSuspensions(startedBy: string) {
	if (job?.running) return { success: false, message: 'Suspensions are already running' };

	try {
		assertEmailReady();
	} catch (err) {
		return { success: false, message: errorMessage(err) };
	}

	if (!(await getBackfillStatus())?.startsWith('finished')) {
		return {
			success: false,
			message: 'The Unified backfill has not finished, so the never shipped list is wrong'
		};
	}

	const current: SuspensionJob = {
		running: true,
		phase: 'syncing',
		total: 0,
		suspended: 0,
		skipped: [],
		failed: [],
		emailFailed: [],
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

	return { success: true, message: 'Syncing ships from Unified, then suspending' };
}

async function restore(containerId: number, restoredBy: string, reason: string) {
	const container = await findContainerById(containerId);

	if (container) {
		const config = await getContainerConfig(container);
		if (!config) throw new Error('Could not read the container config');
		if (config.description?.trim() === DESCRIPTION) await unsuspendContainer(container);
	}

	await db
		.update(suspensions)
		.set({ restored_at: new Date(), restored_by: restoredBy, restore_reason: reason })
		.where(and(eq(suspensions.container_id, containerId), isNull(suspensions.restored_at)));
}

export function restoreResolvedSuspensions(restoredBy: string) {
	return exclusive(async () => {
		const { resolved } = await getSuspensionState();
		let restored = 0;

		for (const row of resolved) {
			try {
				await restore(row.containerId, restoredBy, row.resolution);
				restored++;
			} catch (err) {
				console.error(`Failed to restore container ${row.containerId}:`, errorMessage(err));
			}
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

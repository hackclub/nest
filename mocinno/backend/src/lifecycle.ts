import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';

import { db, schema } from '@/db';
import { getSetting, setSetting } from '@/db-helpers';
import { checkHcaStatus } from '@/hca';
import {
	AGED_OUT_RESULT,
	buildLifecycleLists,
	buildSuspensionList,
	findResolvedSuspensions,
	NEVER_SHIPPED_REASON,
	normalizeEmail,
	suspendAfter,
	type LifecycleEmailKind,
	type LifecycleMember,
	type LifecycleRow,
	type WarningRecord
} from '@/lifecycle-lists';
import { EXPECTED_RESTORE_RATE } from '@/pve-utils';
import { getBackfillStatus } from '@/unified-sync';

const DAY = 24 * 60 * 60 * 1000;
const CHECK_DELAY_MS = 200;

const CHECKED_KEY = 'hca_status_checked_at';

async function loadMembers(): Promise<LifecycleMember[]> {
	const [containerRows, applicationRows] = await Promise.all([
		db
			.select({
				containerId: schema.containersTable.id,
				username: schema.containersTable.username,
				sub: schema.containersTable.sub,
				node: schema.containersTable.node,
				createdAt: schema.containersTable.created_at,
				lastSshAt: schema.containersTable.last_ssh_at,
				email: schema.user.email,
				userCreatedAt: schema.user.createdAt,
				hcaResult: schema.hcaStatusTable.result,
				agedOutAt: schema.hcaStatusTable.aged_out_at
			})
			.from(schema.containersTable)
			.leftJoin(schema.user, eq(schema.containersTable.user_id, schema.user.id))
			.leftJoin(
				schema.hcaStatusTable,
				eq(schema.hcaStatusTable.container_id, schema.containersTable.id)
			),
		db
			.select({
				sub: schema.applicationsTable.sub,
				email: schema.applicationsTable.email,
				createdAt: schema.applicationsTable.created_at
			})
			.from(schema.applicationsTable)
	]);

	// look up application for email
	const emailBySub = new Map<string, { email: string; createdAt: number }>();

	for (const application of applicationRows) {
		if (!application.sub || !application.email) continue;

		const createdAt = application.createdAt?.getTime() ?? 0;
		const existing = emailBySub.get(application.sub);

		if (!existing || createdAt > existing.createdAt) {
			emailBySub.set(application.sub, { email: application.email, createdAt });
		}
	}

	return containerRows.map(({ sub, createdAt, userCreatedAt, email, ...row }) => ({
		...row,
		email: email ?? (sub ? emailBySub.get(sub)?.email : null) ?? null,
		joinedAt: createdAt ?? userCreatedAt
	}));
}

async function saveStatus(containerId: number, result: string) {
	const now = new Date();
	const agedOut = result === AGED_OUT_RESULT;

	await db
		.insert(schema.hcaStatusTable)
		.values({
			container_id: containerId,
			result,
			aged_out_at: agedOut ? now : null,
			checked_at: now
		})
		.onConflictDoUpdate({
			target: schema.hcaStatusTable.container_id,
			set: {
				result,
				checked_at: now,
				aged_out_at: agedOut ? sql`coalesce(${schema.hcaStatusTable.aged_out_at}, ${now})` : null
			}
		});
}

let lastError: string | null = null;
let running: Promise<void> | null = null;

async function doCheck(force: boolean) {
	try {
		if (!force) {
			const checked = await getSetting(CHECKED_KEY);
			if (checked && Date.now() - Date.parse(checked) < DAY) return;
		}

		const members = (await loadMembers()).filter((member) => member.email);
		let failed = 0;

		for (const member of members) {
			try {
				await saveStatus(member.containerId, await checkHcaStatus(member.email!));
			} catch (err) {
				failed++;
				console.error(`Failed to check HCA status for container ${member.containerId}:`, err);
			}

			await Bun.sleep(CHECK_DELAY_MS);
		}

		lastError = failed > 0 ? `${failed} of ${members.length} HCA checks failed` : null;

		if (failed < members.length) await setSetting(CHECKED_KEY, new Date().toISOString());
		console.log(`HCA status check: ${members.length} containers, ${failed} failed`);
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		console.error('Failed to check HCA statuses:', reason);

		lastError = `Could not check HCA statuses: ${reason}`;
	}
}

export function checkHcaStatuses({ force = false } = {}): Promise<void> {
	running ??= doCheck(force).finally(() => {
		running = null;
	});

	return running;
}

type EmailRecord = typeof schema.lifecycleEmailsTable.$inferSelect;

function withEmailRecords(
	rows: LifecycleRow[],
	kind: LifecycleEmailKind | null,
	records: Map<string, EmailRecord>
) {
	return rows.map((row) => {
		const record =
			kind && row.email ? records.get(`${kind}:${normalizeEmail(row.email)}`) : undefined;

		return {
			...row,
			emailed: record
				? {
						status: record.status,
						error: record.error,
						sentAt: record.sent_at,
						suspendAfter:
							kind === 'never_shipped' && record.sent_at ? suspendAfter(record.sent_at) : null
					}
				: null
		};
	});
}

export const loadShips = () =>
	db
		.select({
			email: schema.unifiedShipsTable.email,
			approvedAt: schema.unifiedShipsTable.approved_at
		})
		.from(schema.unifiedShipsTable);

export async function loadExemptions() {
	return db
		.select()
		.from(schema.lifecycleExemptionsTable)
		.orderBy(desc(schema.lifecycleExemptionsTable.added_at));
}

export async function loadActiveSuspensions() {
	return db
		.select({
			containerId: schema.lifecycleSuspensionsTable.container_id,
			vmid: schema.lifecycleSuspensionsTable.vmid,
			node: schema.lifecycleSuspensionsTable.node,
			email: schema.lifecycleSuspensionsTable.email,
			username: schema.lifecycleSuspensionsTable.username,
			reason: schema.lifecycleSuspensionsTable.reason,
			suspendedBy: schema.lifecycleSuspensionsTable.suspended_by,
			suspendedAt: schema.lifecycleSuspensionsTable.suspended_at,
			confirmedAt: schema.lifecycleSuspensionsTable.confirmed_at
		})
		.from(schema.lifecycleSuspensionsTable)
		.where(isNull(schema.lifecycleSuspensionsTable.restored_at));
}

export async function getSuspensionState(now = new Date()) {
	const [members, shipRows, emailRows, exemptionRows, active] = await Promise.all([
		loadMembers(),
		loadShips(),
		db.select().from(schema.lifecycleEmailsTable),
		loadExemptions(),
		loadActiveSuspensions()
	]);

	const lists = buildLifecycleLists(members, shipRows, now);
	const exempt = new Set(exemptionRows.map((row) => row.email));
	const warnings = new Map<string, WarningRecord>(
		emailRows
			.filter((row) => row.kind === 'never_shipped')
			.map((row) => [row.email, { status: row.status, sentAt: row.sent_at }])
	);

	const confirmed = active.filter((row) => row.confirmedAt);

	return {
		members,
		shipRows,
		emailRows,
		exemptionRows,
		active,
		confirmed,
		lists,
		toSuspend: buildSuspensionList(
			lists.toWarn,
			warnings,
			exempt,
			new Set(confirmed.map((row) => row.containerId)),
			now
		),
		resolved: findResolvedSuspensions(active, shipRows, exempt)
	};
}

type ActiveSuspensionRow = Awaited<ReturnType<typeof loadActiveSuspensions>>[number];

const currentEmailStatus = (record: EmailRecord | undefined, since: Date) =>
	record && record.updated_at >= since ? record.status : null;

export function pendingSuspensionEmails(
	confirmed: ActiveSuspensionRow[],
	emailRows: EmailRecord[]
) {
	const records = new Map(
		emailRows.filter((row) => row.kind === 'suspended').map((row) => [row.email, row])
	);
	const pending = new Map<
		string,
		{ containerId: number; vmid: number; email: string; username: string }
	>();

	for (const row of confirmed) {
		if (row.reason !== NEVER_SHIPPED_REASON) continue;
		const email = normalizeEmail(row.email);
		if (pending.has(email)) continue;
		const status = currentEmailStatus(records.get(email), row.suspendedAt);
		if (status === 'sent' || status === 'sending') continue;
		pending.set(email, {
			containerId: row.containerId,
			vmid: row.vmid,
			email,
			username: row.username
		});
	}

	return [...pending.values()];
}

async function loadSuspensionStats() {
	const rows = await db
		.select({
			reason: schema.lifecycleSuspensionsTable.restore_reason,
			ended: sql<boolean>`${schema.lifecycleSuspensionsTable.restored_at} is not null`,
			count: sql<number>`count(*)::int`
		})
		.from(schema.lifecycleSuspensionsTable)
		.where(
			and(
				eq(schema.lifecycleSuspensionsTable.reason, NEVER_SHIPPED_REASON),
				isNotNull(schema.lifecycleSuspensionsTable.confirmed_at)
			)
		)
		.groupBy(
			schema.lifecycleSuspensionsTable.restore_reason,
			sql`${schema.lifecycleSuspensionsTable.restored_at} is not null`
		);

	const count = (reason: string) =>
		rows.filter((row) => row.ended && row.reason === reason).reduce((n, row) => n + row.count, 0);
	const total = rows.reduce((n, row) => n + row.count, 0);
	const restored = { shipped: count('shipped'), exempt: count('exempt'), admin: count('admin') };
	const restoredTotal = restored.shipped + restored.exempt + restored.admin;

	return {
		total,
		active: rows.filter((row) => !row.ended).reduce((n, row) => n + row.count, 0),
		restored,
		purged: count('purged'),
		restoreRate: total > 0 ? restoredTotal / total : null,
		assumedRate: EXPECTED_RESTORE_RATE
	};
}

export async function getLifecycleLists() {
	const [state, lastChecked, backfill, suspensionStats] = await Promise.all([
		getSuspensionState(),
		getSetting(CHECKED_KEY),
		getBackfillStatus(),
		loadSuspensionStats()
	]);

	const { members, lists, emailRows, exemptionRows, confirmed, toSuspend, resolved } = state;
	const records = new Map(emailRows.map((row) => [`${row.kind}:${row.email}`, row]));
	const resolution = new Map(resolved.map((row) => [row.containerId, row.resolution]));

	return {
		agedOut: withEmailRecords(lists.agedOut, 'aged_out', records),
		neverShipped: withEmailRecords(lists.neverShipped, 'never_shipped', records),
		toWarn: withEmailRecords(lists.toWarn, 'never_shipped', records),
		stale: withEmailRecords(lists.stale, null, records),
		toSuspend,
		suspended: confirmed.map((row) => ({
			...row,
			resolution: resolution.get(row.containerId) ?? null,
			emailed: currentEmailStatus(
				records.get(`suspended:${normalizeEmail(row.email)}`),
				row.suspendedAt
			)
		})),
		pendingEmails: pendingSuspensionEmails(confirmed, emailRows).length,
		exemptions: exemptionRows,
		suspensionStats,
		notChecked: members.filter((m) => m.email && !m.hcaResult).length,
		notFound: members.filter((m) => m.hcaResult === 'not_found').length,
		noEmail: members.filter((m) => !m.email).length,
		lastChecked,
		backfill,
		checkError: lastError
	};
}

checkHcaStatuses();

Bun.cron('30 4 * * *', () => checkHcaStatuses({ force: true }));

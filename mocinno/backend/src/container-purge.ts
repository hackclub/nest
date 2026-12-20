import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';

import { db, schema } from '@/db';
import { normalizeEmail } from '@/lifecycle-lists';
import { withContainerLock } from '@/lifecycle-suspend';
import { containerExists, destroyContainer, isContainerSuspended } from '@/pve-utils';
import { scheduleSatelliteSync } from '@/satellite-sync';
import { deleteEmailAccount } from '@/stalwart';

const purges = schema.containerPurgesTable;

type PurgeResult = { success: boolean; message: string };

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function deleteAccountData(container: schema.Container, purgeId: number, purgedBy: string) {
	const [user] = container.user_id
		? await db.select().from(schema.user).where(eq(schema.user.id, container.user_id))
		: [];

	const ownApplications = or(
		container.user_id ? eq(schema.applicationsTable.user_id, container.user_id) : undefined,
		container.sub ? eq(schema.applicationsTable.sub, container.sub) : undefined
	);
	const applications = ownApplications
		? await db
				.select({ email: schema.applicationsTable.email })
				.from(schema.applicationsTable)
				.where(ownApplications)
		: [];

	const emails = [
		...new Set(
			[user?.email, ...applications.map((application) => application.email)]
				.filter((email): email is string => !!email)
				.map(normalizeEmail)
		)
	];

	const domains = (
		await db
			.select({ domain: schema.domainsTable.domain })
			.from(schema.domainsTable)
			.where(eq(schema.domainsTable.container_id, container.id))
	).map((row) => row.domain);

	await db.transaction(async (tx) => {
		if (domains.length) {
			await tx
				.delete(schema.certificatesTable)
				.where(inArray(schema.certificatesTable.domain, domains));
		}

		await tx
			.delete(schema.lifecycleEmailsTable)
			.where(
				or(
					eq(schema.lifecycleEmailsTable.container_id, container.id),
					emails.length ? inArray(schema.lifecycleEmailsTable.email, emails) : undefined
				)
			);
		if (emails.length) {
			await tx
				.delete(schema.lifecycleExemptionsTable)
				.where(inArray(schema.lifecycleExemptionsTable.email, emails));
		}

		if (ownApplications) await tx.delete(schema.applicationsTable).where(ownApplications);
		await tx.delete(schema.containersTable).where(eq(schema.containersTable.id, container.id));
		if (user) await tx.delete(schema.user).where(eq(schema.user.id, user.id));

		await tx
			.update(schema.lifecycleSuspensionsTable)
			.set({ restored_at: new Date(), restored_by: purgedBy, restore_reason: 'purged' })
			.where(
				and(
					eq(schema.lifecycleSuspensionsTable.container_id, container.id),
					isNull(schema.lifecycleSuspensionsTable.restored_at)
				)
			);

		await tx
			.update(purges)
			.set({ finished_at: new Date(), error: null })
			.where(eq(purges.id, purgeId));
	});
}

export async function purgeContainer(input: {
	id: number;
	confirm: string;
	reason: string;
	by: string;
}): Promise<PurgeResult> {
	return withContainerLock(input.id, async () => {
		const [container] = await db
			.select()
			.from(schema.containersTable)
			.where(eq(schema.containersTable.id, input.id));

		if (!container) return { success: false, message: 'Container not found' };
		if (input.confirm.trim() !== container.username) {
			return { success: false, message: 'Username does not match' };
		}
		if (!container.vmid || !container.node) {
			return { success: false, message: 'Container has no node or VMID' };
		}

		const ct = { node: container.node, vmid: container.vmid };

		const [pending] = await db
			.select()
			.from(purges)
			.where(and(eq(purges.container_id, container.id), isNull(purges.finished_at)))
			.orderBy(desc(purges.started_at))
			.limit(1);

		let exists: boolean;
		try {
			exists = await containerExists(ct);
		} catch (err) {
			return { success: false, message: `Could not reach Proxmox: ${errorMessage(err)}` };
		}

		if (exists && !(await isContainerSuspended(ct))) {
			return { success: false, message: 'Suspend the container before purging it' };
		}
		if (!exists && !pending) {
			return {
				success: false,
				message: `Container ${ct.vmid} not found on ${ct.node}`
			};
		}

		const purgeId =
			pending?.id ??
			(
				await db
					.insert(purges)
					.values({
						container_id: container.id,
						vmid: ct.vmid,
						node: ct.node,
						username: container.username,
						reason: input.reason,
						purged_by: input.by
					})
					.returning({ id: purges.id })
			)[0]!.id;

		try {
			if (exists) await destroyContainer({ ...ct, username: container.username });
			await deleteEmailAccount(container.username);
			await deleteAccountData(container, purgeId, input.by);
		} catch (err) {
			const message = errorMessage(err);
			await db.update(purges).set({ error: message }).where(eq(purges.id, purgeId));
			return {
				success: false,
				message: `Purge failed, retry to finish: ${message}`
			};
		}

		scheduleSatelliteSync();

		return { success: true, message: `Purged ${container.username}` };
	});
}

export function getUnfinishedPurges() {
	return db
		.select({ containerId: purges.container_id, error: purges.error })
		.from(purges)
		.where(isNull(purges.finished_at));
}

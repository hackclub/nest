import ApprovedEmail from '@email/approved';
import ApprovedShardEmail from '@email/approved-shard';
import RejectedEmail from '@email/rejected';
import { count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { render } from 'react-email';
import { z } from 'zod';
import { applicationReviewSchema } from '@/application-review';
import { getUnfinishedPurges, purgeContainer } from '@/container-purge';
import { getContainerUsage } from '@/container-usage';
import { db, schema } from '@/db';
import * as dbHelpers from '@/db-helpers';
import { getEngagementStats } from '@/engagement';
import { APP_DOMAIN, OS_TEMPLATE, ROOTFS, SMTP_FROM } from '@/env';
import { BASTION_PROXY_PUB_KEY, CONFIG } from '@/files';
import { getLifecycleLists } from '@/lifecycle';
import { LIFECYCLE_EMAIL_KINDS } from '@/lifecycle-lists';
import {
	getLifecycleEmailJob,
	sendLifecycleTestEmail,
	startLifecycleEmails
} from '@/lifecycle-mail';
import {
	addExemptions,
	cancelLifecycleSuspensions,
	getSuspensionJob,
	hasUnfinishedPurge,
	markRestoredByAdmin,
	removeExemptions,
	retrySuspensionEmails,
	sendSuspensionTestEmail,
	startLifecycleSuspensions,
	withContainerLock
} from '@/lifecycle-suspend';
import transporter from '@/mail';
import {
	adminProcedure,
	reviewerProcedure,
	router,
	superadminProcedure,
	viewerProcedure
} from '@/modules/trpc';
import { buildNet0, ipv6ForVmid, syncContainerNetwork } from '@/network';
import {
	getContainerStatus,
	getNextNode,
	getNextVmid,
	getNodeStats,
	getSuspendedCountsByNode,
	isContainerSuspended,
	pveFetch,
	suspendContainer,
	unsuspendContainer,
	waitForTask
} from '@/pve-utils';
import { scheduleSatelliteSync } from '@/satellite-sync';
import type { NodeLXCDelete, NodeLXCPost } from '@/types';
import { getUnifiedStats } from '@/unified';

const { randomBytes } = await import('node:crypto');

let nodeStats:
	| {
			name: string;
			stats: Awaited<ReturnType<typeof getNodeStats>>;
			suspended: number;
	  }[]
	| null = null;

async function requestNodeStats() {
	try {
		const nodes = CONFIG.servers.map((s) => s.node);

		const suspended = await getSuspendedCountsByNode();
		const stats = await Promise.all(
			nodes.map(async (node) => {
				const stats = await getNodeStats(node);
				return { name: node, stats, suspended: suspended.get(node) ?? 0 };
			})
		);

		nodeStats = stats;
	} catch (err) {
		if (err instanceof Error) {
			console.error('Failed to update admin node stats:', err.message);
			return;
		}
		console.error('Failed to update admin node stats:', err);
	}
}

// Every min
Bun.cron('* * * * *', requestNodeStats);

type MigrationJob = {
	from: string;
	to: string;
	total: number;
	done: number;
	failed: { vmid: number; error: string }[];
	current: number | null;
	running: boolean;
	startedAt: Date;
	finishedAt: Date | null;
};

let migrationJob: MigrationJob | null = null;

async function runMassMigration(
	job: MigrationJob,
	containers: { id: number; vmid: number | null; ip: string | null; ipv6: string | null }[]
) {
	const targetConfig = CONFIG.servers.find((s) => s.node === job.to)!;

	for (const container of containers) {
		const vmid = container.vmid!;
		job.current = vmid;

		try {
			const status = await getContainerStatus({ node: job.from, vmid });
			const running = status?.status === 'running';

			// LXC can't live migrate, running containers get a restart migration
			const upid = await pveFetch<{ data: string }>(
				`/nodes/${job.from}/lxc/${vmid}/migrate`,
				'POST',
				running ? { target: job.to, restart: 1, timeout: 60 } : { target: job.to }
			);
			await waitForTask(job.from, upid.data, 30 * 60 * 1000);

			await db
				.update(schema.containersTable)
				.set({ node: job.to })
				.where(eq(schema.containersTable.id, container.id));
			scheduleSatelliteSync();

			// Gateways and ipv6 prefix differ per node
			await syncContainerNetwork({ ...container, vmid, node: job.to });

			const ndp = await fetch(`http://${targetConfig.hostIP}:9191/add/${vmid}`, {
				headers: { Authorization: `Bearer ${process.env.NDP_API_KEY}` }
			});
			if (!ndp.ok) {
				throw new Error(`Migrated, but NDP add failed: ${ndp.status} ${await ndp.text()}`);
			}
		} catch (err) {
			console.error(`Failed to migrate container ${vmid}:`, err);
			job.failed.push({ vmid, error: err instanceof Error ? err.message : String(err) });
		}

		job.done++;
	}

	job.current = null;
	job.running = false;
	job.finishedAt = new Date();
	setTimeout(requestNodeStats, 0);
}

const adminRouter = router({
	getStats: viewerProcedure.query(async () => {
		if (!nodeStats) {
			await requestNodeStats();
		}

		return nodeStats;
	}),
	getNodes: adminProcedure.query(() => CONFIG.servers.map((s) => s.node)),
	getMigrationStatus: adminProcedure.query(() => migrationJob),
	startMassMigration: adminProcedure
		.input(z.object({ from: z.string(), to: z.string(), count: z.int().min(1) }))
		.mutation(async ({ input }) => {
			if (migrationJob?.running) {
				return { success: false, message: 'A migration is already running' };
			}

			if (input.from === input.to) {
				return { success: false, message: 'Source and target node must differ' };
			}

			const from = CONFIG.servers.find((s) => s.node === input.from);
			const to = CONFIG.servers.find((s) => s.node === input.to);
			if (!from || !to) {
				return { success: false, message: 'Unknown node' };
			}

			if (from.pve?.url !== to.pve?.url) {
				return { success: false, message: 'Nodes are in different PVE clusters' };
			}

			const containers = await db.query.containersTable.findMany({
				where: {
					AND: [{ node: input.from }, { vmid: { isNotNull: true } }]
				}
			});

			if (containers.length === 0) {
				return { success: false, message: `No containers on ${input.from}` };
			}

			const job: MigrationJob = {
				from: input.from,
				to: input.to,
				total: containers.length,
				done: 0,
				failed: [],
				current: null,
				running: true,
				startedAt: new Date(),
				finishedAt: null
			};
			migrationJob = job;

			runMassMigration(job, containers).catch((err) => {
				console.error('Mass migration crashed:', err);
				job.running = false;
				job.finishedAt = new Date();
			});

			return {
				success: true,
				message: `Migrating ${containers.length} containers from ${input.from} to ${input.to}`
			};
		}),
	getContainers: adminProcedure
		.input(
			z.object({
				query: z.string().optional(),
				page: z.number().min(1).optional().default(1),
				limit: z.number().optional().default(10)
			})
		)
		.query(async ({ input }) => {
			const offset = (input.page - 1) * input.limit;

			const queryLike = `%${input.query || ''}%`;

			const containers = await db.query.containersTable.findMany({
				limit: input.limit,
				offset,
				where: {
					OR: [
						{
							username: { ilike: queryLike }
						},
						{
							ip: { ilike: queryLike }
						},
						{
							RAW: (table) => sql`CAST(${table.vmid} AS TEXT) ILIKE ${queryLike}`
						},
						{
							user: {
								id: {
									ilike: queryLike
								}
							}
						}
					]
				},
				orderBy: {
					created_at: 'desc'
				}
			});

			const usersWithStatus: Array<
				(typeof containers)[number] & {
					status: Awaited<ReturnType<typeof getContainerStatus>>;
					suspended: boolean;
					purgePending: boolean;
				}
			> = [];

			const pendingPurges = new Set(
				(await getUnfinishedPurges()).map((purge) => purge.containerId)
			);

			for (const container of containers) {
				let status = null;
				let suspended = false;
				if (container.vmid) {
					status = await getContainerStatus(container);
					suspended = await isContainerSuspended(container);
				}
				usersWithStatus.push({
					...container,
					status,
					suspended,
					purgePending: pendingPurges.has(container.id)
				});
			}

			const rowQuery = await db
				.select({ value: count() })
				.from(schema.containersTable)
				.where(
					or(
						ilike(schema.containersTable.username, queryLike),
						ilike(schema.containersTable.ip, queryLike),
						ilike(sql`CAST(${schema.containersTable.vmid} AS TEXT)`, queryLike),
						inArray(
							schema.containersTable.user_id,
							db
								.select({ id: schema.user.id })
								.from(schema.user)
								.where(ilike(schema.user.email, queryLike))
						)
					)
				);

			let totalContainers = 0;

			if (rowQuery[0]) {
				totalContainers = Number(rowQuery[0].value);
			}

			const pageCount = Math.max(1, Math.ceil(totalContainers / input.limit));

			if (input.page > pageCount) {
				input.page = pageCount;
			}

			return { data: usersWithStatus, count: totalContainers, pageCount };
		}),
	getApplications: reviewerProcedure
		.input(
			z.object({
				query: z.string().optional(),
				page: z.number().min(1).optional().default(1),
				limit: z.number().optional().default(10)
			})
		)
		.query(async ({ input }) => {
			const queryLike = `%${input.query || ''}%`;

			const rowQuery = await db
				.select({ value: count() })
				.from(schema.applicationsTable)
				.where(
					or(
						ilike(schema.applicationsTable.username, queryLike),
						inArray(
							schema.applicationsTable.user_id,
							db
								.select({ id: schema.user.id })
								.from(schema.user)
								.where(ilike(schema.user.email, queryLike))
						)
					)
				);

			let totalApplications = 0;

			if (rowQuery[0]) {
				totalApplications = Number(rowQuery[0].value);
			}

			const pageCount = Math.max(1, Math.ceil(totalApplications / input.limit));

			if (input.page > pageCount) {
				input.page = pageCount;
			}

			const applications = await db.query.applicationsTable.findMany({
				limit: input.limit,
				offset: (input.page - 1) * input.limit,
				where: {
					OR: [
						{
							username: { ilike: queryLike }
						},
						{
							user: {
								email: {
									ilike: queryLike
								}
							}
						}
					]
				},
				orderBy: {
					created_at: 'desc'
				},
				with: {
					user: true,
					reviewer: true
				}
			});

			const pendingApplications = await db.query.applicationsTable.findMany({
				where: {
					status: 'pending'
				},
				orderBy: {
					created_at: 'asc'
				},
				with: {
					user: true,
					reviewer: true
				}
			});

			return {
				all: applications,
				pending: pendingApplications,
				pageCount,
				count: totalApplications
			};
		}),
	getInvites: adminProcedure
		.input(
			z.object({
				query: z.string().optional(),
				page: z.number().min(1).optional().default(1),
				limit: z.number().optional().default(10)
			})
		)
		.query(async ({ input }) => {
			const offset = (input.page - 1) * input.limit;
			const queryLike = `%${input.query || ''}%`;

			const invites = await db.query.invitesTable.findMany({
				limit: input.limit,
				offset,
				where: {
					OR: [
						{
							code: { ilike: queryLike }
						},
						{
							admin_email: { ilike: queryLike }
						}
					]
				},
				orderBy: {
					created_at: 'desc'
				}
			});

			const rowQuery = await db
				.select({ value: count() })
				.from(schema.invitesTable)
				.where(
					or(
						ilike(schema.invitesTable.code, queryLike),
						ilike(schema.invitesTable.admin_email, queryLike)
					)
				);

			let totalInvites = 0;

			if (rowQuery[0]) {
				totalInvites = Number(rowQuery[0].value);
			}

			const pageCount = Math.max(1, Math.ceil(totalInvites / input.limit));

			if (input.page > pageCount) {
				input.page = pageCount;
			}

			return { data: invites, count: totalInvites, pageCount };
		}),
	getUnifiedStats: viewerProcedure.query(async () => {
		return getUnifiedStats();
	}),
	getEngagementStats: viewerProcedure.query(async () => {
		return getEngagementStats();
	}),
	getContainerUsage: adminProcedure.query(async () => {
		return getContainerUsage();
	}),
	getLifecycleLists: adminProcedure.query(async () => {
		return getLifecycleLists();
	}),
	getLifecycleEmailStatus: adminProcedure.query(() => getLifecycleEmailJob()),
	sendLifecycleEmails: adminProcedure
		.input(z.object({ kind: z.enum(LIFECYCLE_EMAIL_KINDS) }))
		.mutation(async ({ ctx, input }) => {
			return startLifecycleEmails(input.kind, ctx.user.email);
		}),
	sendLifecycleTestEmail: adminProcedure
		.input(z.object({ kind: z.enum(LIFECYCLE_EMAIL_KINDS) }))
		.mutation(async ({ ctx, input }) => {
			try {
				await sendLifecycleTestEmail(input.kind, ctx.user.email);
				return { success: true, message: `Test email sent to ${ctx.user.email}` };
			} catch (err) {
				return {
					success: false,
					message: `Failed to send test email: ${err instanceof Error ? err.message : String(err)}`
				};
			}
		}),
	cancelLifecycleSuspensions: adminProcedure.mutation(() => cancelLifecycleSuspensions()),
	retrySuspensionEmails: adminProcedure.mutation(({ ctx }) =>
		retrySuspensionEmails(ctx.user.email)
	),
	getLifecycleSuspensionStatus: adminProcedure.query(() => getSuspensionJob()),
	startLifecycleSuspensions: adminProcedure.mutation(async ({ ctx }) => {
		return startLifecycleSuspensions(ctx.user.email);
	}),
	sendSuspensionTestEmail: adminProcedure.mutation(async ({ ctx }) => {
		try {
			await sendSuspensionTestEmail(ctx.user.email);
			return { success: true, message: `Test email sent to ${ctx.user.email}` };
		} catch (err) {
			return {
				success: false,
				message: `Failed to send test email: ${err instanceof Error ? err.message : String(err)}`
			};
		}
	}),
	addLifecycleExemptions: adminProcedure
		.input(
			z.object({ text: z.string().max(1_000_000), note: z.string().trim().max(500).optional() })
		)
		.mutation(async ({ ctx, input }) => {
			const { found, added } = await addExemptions(input.text, input.note || null, ctx.user.email);
			return {
				success: found > 0,
				message:
					found === 0 ? 'No emails found' : `${added} exempted, ${found - added} already exempt`
			};
		}),
	removeLifecycleExemptions: adminProcedure
		.input(z.object({ emails: z.array(z.string()).min(1) }))
		.mutation(async ({ input }) => {
			const removed = await removeExemptions(input.emails);
			return { success: true, message: `${removed} exemptions removed` };
		}),
	getProjectStats: viewerProcedure.query(async () => {
		const [projectRows, containerRows] = await Promise.all([
			db
				.select({
					container_id: schema.projectsTable.container_id,
					repo: schema.projectsTable.repo,
					created_at: schema.projectsTable.created_at
				})
				.from(schema.projectsTable),
			db.select({ value: count() }).from(schema.containersTable)
		]);

		const containersTotal = Number(containerRows[0]?.value ?? 0);
		const containersWithProjects = new Set(projectRows.map((p) => p.container_id)).size;

		const hostCounts = new Map<string, number>();
		for (const project of projectRows) {
			let host = 'unknown';
			try {
				host = new URL(project.repo).hostname.replace(/^www\./, '');
			} catch {
				// Leave as unknown, the repo url was not parseable
			}
			hostCounts.set(host, (hostCounts.get(host) ?? 0) + 1);
		}

		const topHosts = [...hostCounts.entries()]
			.map(([host, total]) => ({ host, total }))
			.sort((a, b) => b.total - a.total)
			.slice(0, 6);

		const now = Date.now();
		const DAY = 24 * 60 * 60 * 1000;
		const addedSince = (days: number) =>
			projectRows.filter((p) => p.created_at && p.created_at.getTime() >= now - days * DAY).length;

		return {
			totalProjects: projectRows.length,
			containersTotal,
			containersWithProjects,
			containersWithoutProjects: Math.max(0, containersTotal - containersWithProjects),
			addedLast7Days: addedSince(7),
			addedLast30Days: addedSince(30),
			topHosts
		};
	}),
	getProjects: adminProcedure
		.input(
			z.object({
				query: z.string().optional(),
				page: z.number().min(1).optional().default(1),
				limit: z.number().optional().default(10)
			})
		)
		.query(async ({ input }) => {
			const offset = (input.page - 1) * input.limit;

			const queryLike = `%${input.query || ''}%`;

			const projects = await db.query.projectsTable.findMany({
				limit: input.limit,
				offset,
				where: {
					OR: [
						{
							name: { ilike: queryLike }
						},
						{
							demo: { ilike: queryLike }
						},
						{
							repo: { ilike: queryLike }
						},
						{
							container: {
								username: { ilike: queryLike }
							}
						},
						{
							container: {
								user_id: queryLike
							}
						},
						{ container: { user: { email: { ilike: queryLike } } } }
					]
				},
				orderBy: {
					created_at: 'desc'
				},
				with: {
					container: true
				}
			});

			const rowQuery = await db
				.select({ value: count() })
				.from(schema.projectsTable)
				.where(
					or(
						ilike(schema.projectsTable.name, queryLike),
						ilike(schema.projectsTable.demo, queryLike),
						ilike(schema.projectsTable.repo, queryLike),
						inArray(
							schema.projectsTable.container_id,
							db
								.select({ id: schema.containersTable.id })
								.from(schema.containersTable)
								.where(ilike(schema.containersTable.username, queryLike))
						)
					)
				);

			let totalProjects = 0;

			if (rowQuery[0]) {
				totalProjects = Number(rowQuery[0].value);
			}

			const pageCount = Math.max(1, Math.ceil(totalProjects / input.limit));

			if (input.page > pageCount) {
				input.page = pageCount;
			}

			return { data: projects, count: totalProjects, pageCount };
		}),
	deleteProject: adminProcedure.input(z.object({ id: z.int() })).mutation(async ({ input }) => {
		const [row] = await db
			.delete(schema.projectsTable)
			.where(eq(schema.projectsTable.id, input.id))
			.returning();

		if (!row) {
			return { success: false, message: 'Project not found' };
		}

		return { success: true, message: `${row.name} deleted` };
	}),
	toggleSuspend: adminProcedure
		.input(z.object({ id: z.int(), reason: z.string().optional().default('Suspended by admin') }))
		.mutation(({ ctx, input }) =>
			withContainerLock(input.id, async () => {
				const container = await db.query.containersTable.findFirst({
					where: {
						id: input.id
					}
				});

				if (!container?.vmid) {
					return { success: false, message: 'Container not found' };
				}

				const suspended = await isContainerSuspended(container);

				setTimeout(requestNodeStats, 0);
				if (!suspended) {
					try {
						await suspendContainer(container, input.reason);
					} catch (err) {
						return {
							success: false,
							message: `Could not suspend container ${container.vmid}: ${err instanceof Error ? err.message : String(err)}`
						};
					}

					return { success: true, message: `Container ${container.vmid} suspended` };
				} else {
					if (await hasUnfinishedPurge(container.id)) {
						return { success: false, message: 'Purge unfinished, retry the purge' };
					}
					await unsuspendContainer(container);
					await markRestoredByAdmin(container.id, ctx.user.email);

					return { success: true, message: `Container ${container.vmid} unsuspended` };
				}
			})
		),
	purgeContainer: superadminProcedure
		.input(z.object({ id: z.int(), confirm: z.string(), reason: z.string().trim().min(1) }))
		.mutation(async ({ ctx, input }) => {
			const result = await purgeContainer({ ...input, by: ctx.user.email });
			setTimeout(requestNodeStats, 0);
			return result;
		}),
	processApplication: reviewerProcedure
		.input(applicationReviewSchema)
		.mutation(async ({ ctx, input }) => {
			const application = await db.query.applicationsTable.findFirst({
				where: {
					id: input.id
				},
				with: {
					user: true
				}
			});

			if (!application) {
				return { success: false, message: 'Application not found' };
			}

			if (application.status !== 'pending') {
				return { success: false, message: 'Application has already been processed' };
			}

			switch (input.action) {
				case 'approve': {
					const node = await getNextNode();

					const serverConfig = CONFIG.servers.find((s) => s.node === node);

					if (!node || !serverConfig) {
						return {
							success: false,
							message: "Something has gone terribly wrong, the server configuration can't be found"
						};
					}

					const vmid = await getNextVmid(node);

					setTimeout(requestNodeStats, 0);

					const templateConfig = Array.isArray(serverConfig.templates)
						? serverConfig.templates.find((t) => t.name === application.template) ||
							serverConfig.templates[0]
						: serverConfig.templates;

					const password = randomBytes(12).toString('hex');
					const allocated = await dbHelpers.allocateIP(
						serverConfig.ipv4.cidr,
						serverConfig.ipv4.gateway
					);

					const net0 = buildNet0(serverConfig, vmid, allocated.ip);

					const container = await dbHelpers.createContainer({
						user_id: application.user_id,
						sub: application.sub,
						username: application.username,
						sshKeys: [application.ssh_key],
						ip: allocated.ip,
						ipv6: ipv6ForVmid(serverConfig, vmid),
						node
					});

					if (!container) {
						return { success: false, message: 'Failed to create database entry' };
					}

					await db
						.update(schema.applicationsTable)
						.set({ status: 'approved', reviewed_by: ctx.user.id, reviewed_at: new Date() })
						.where(eq(schema.applicationsTable.id, application.id));

					pveFetch<{ data: NodeLXCPost }>(`/nodes/${node}/lxc`, 'POST', {
						vmid,
						ostemplate: templateConfig?.template || OS_TEMPLATE,
						rootfs: serverConfig.rootfs || ROOTFS,
						unprivileged: 1,
						features: 'nesting=1',
						cores: 2,
						cpulimit: 2,
						memory: 2048,
						swap: 512,
						net0,
						hostname: application.username,
						'ssh-public-keys': `${BASTION_PROXY_PUB_KEY}\n${application.ssh_key}`,
						password,
						start: 1,
						onboot: 1
					})
						.then(async (result) => {
							await waitForTask(node, result.data);
							await fetch(`http://${serverConfig.hostIP}:9191/add/${vmid}`, {
								headers: { Authorization: `Bearer ${process.env.NDP_API_KEY}` }
							});

							await db
								.update(schema.containersTable)
								.set({ vmid })
								.where(eq(schema.containersTable.id, container.id));
							scheduleSatelliteSync();

							await transporter.sendMail({
								from: SMTP_FROM,
								to: application.user?.email ?? application.email!, // This situation might happen in-between migrations but not in the near future
								subject: 'Nest account approved!',
								html: await render(
									serverConfig.shard ? (
										<ApprovedShardEmail
											username={application.username}
											shard={serverConfig.shard}
											region={serverConfig.location}
											domain={APP_DOMAIN || 'hackclub.app'}
											url={APP_DOMAIN || 'https://dashboard.hackclub.app'}
										/>
									) : (
										<ApprovedEmail
											username={application.username}
											domain={APP_DOMAIN || 'hackclub.app'}
											url={APP_DOMAIN || 'https://dashboard.hackclub.app'}
										/>
									)
								)
							});
						})
						.catch(async (err) => {
							console.error('Failed to create container:', err);
							await db
								.update(schema.applicationsTable)
								.set({ status: 'pending', reviewed_by: null, reviewed_at: null })
								.where(eq(schema.applicationsTable.id, application.id));

							await db
								.delete(schema.containersTable)
								.where(eq(schema.containersTable.id, container.id));

							const deleteResult = await pveFetch<{ data: NodeLXCDelete }>(
								`/nodes/${node}/lxc/${vmid}`,
								'DELETE',
								{
									force: true
								}
							);

							await waitForTask(container.node, deleteResult.data);
						});

					return {
						success: true,
						message: `Application approved and container ${vmid} created with password ${password}`
					};
				}
				case 'reject': {
					await db
						.update(schema.applicationsTable)
						.set({
							status: 'rejected',
							reviewed_by: ctx.user.id,
							reviewed_at: new Date(),
							rejection_reason: input.reason
						})
						.where(eq(schema.applicationsTable.id, application.id));

					await transporter.sendMail({
						from: SMTP_FROM,
						to: application.user?.email ?? application.email!,
						subject: 'Nest account rejected',
						html: await render(
							<RejectedEmail username={application.username} reason={input.reason} />
						)
					});

					return { success: true, message: 'Application rejected' };
				}
				default: {
					return { success: false, message: 'Invalid action' };
				}
			}
		}),
	createInvite: adminProcedure
		.input(z.object({ uses: z.int().optional(), expires: z.date().optional() }))
		.mutation(async ({ ctx, input }) => {
			const code = randomBytes(8).toString('hex');

			await dbHelpers.createInvite({
				code,
				adminEmail: ctx.user.email,
				maxUses: input.uses || null,
				expiresAt: input.expires || null
			});

			return { success: true, message: 'Invite created' };
		}),
	deleteInvite: adminProcedure.input(z.object({ code: z.string() })).mutation(async ({ input }) => {
		await db.delete(schema.invitesTable).where(eq(schema.invitesTable.code, input.code));

		return { success: true, message: 'Invite deleted' };
	}),
	getOAuthClients: adminProcedure
		.input(
			z.object({
				query: z.string().optional(),
				page: z.number().min(1).optional().default(1),
				limit: z.number().optional().default(10)
			})
		)
		.query(async ({ input }) => {
			const { oauthClient, oauthConsent, user } = schema;
			const queryLike = `%${input.query || ''}%`;
			const matches = or(
				ilike(oauthClient.name, queryLike),
				ilike(oauthClient.clientId, queryLike),
				ilike(user.email, queryLike),
				ilike(sql`array_to_string(${oauthClient.redirectUris}, ' ')`, queryLike)
			);

			const [clients, [total]] = await Promise.all([
				// Lists its columns so the client secret's hash is never sent
				db
					.select({
						clientId: oauthClient.clientId,
						name: oauthClient.name,
						uri: oauthClient.uri,
						redirectUris: oauthClient.redirectUris,
						scopes: oauthClient.scopes,
						disabled: oauthClient.disabled,
						public: sql<boolean>`${oauthClient.tokenEndpointAuthMethod} is not distinct from 'none'`,
						// Registered by a client id metadata document, comes back on its next login if deleted
						selfRegistered: sql<boolean>`${oauthClient.clientDiscoveryId} is not null`,
						createdAt: oauthClient.createdAt,
						ownerEmail: user.email,
						users: db.$count(oauthConsent, eq(oauthConsent.clientId, oauthClient.clientId))
					})
					.from(oauthClient)
					.leftJoin(user, eq(user.id, oauthClient.userId))
					.where(matches)
					.orderBy(desc(oauthClient.createdAt), oauthClient.clientId)
					.limit(input.limit)
					.offset((input.page - 1) * input.limit),
				db
					.select({ value: count() })
					.from(oauthClient)
					.leftJoin(user, eq(user.id, oauthClient.userId))
					.where(matches)
			]);

			const totalClients = Number(total?.value ?? 0);

			return {
				data: clients,
				count: totalClients,
				pageCount: Math.max(1, Math.ceil(totalClients / input.limit))
			};
		}),
	setOAuthClientDisabled: adminProcedure
		.input(z.object({ clientId: z.string(), disabled: z.boolean() }))
		.mutation(async ({ input }) => {
			const [client] = await db
				.update(schema.oauthClient)
				.set({ disabled: input.disabled, updatedAt: new Date() })
				.where(eq(schema.oauthClient.clientId, input.clientId))
				.returning({ name: schema.oauthClient.name });

			if (!client) return { success: false, message: 'OAuth client not found' };

			return {
				success: true,
				message: `${client.name ?? input.clientId} ${input.disabled ? 'disabled' : 'enabled'}`
			};
		}),
	// Its tokens and consents are deleted along with it
	deleteOAuthClient: adminProcedure
		.input(z.object({ clientId: z.string() }))
		.mutation(async ({ input }) => {
			const [client] = await db
				.delete(schema.oauthClient)
				.where(eq(schema.oauthClient.clientId, input.clientId))
				.returning({ name: schema.oauthClient.name });

			if (!client) return { success: false, message: 'OAuth client not found' };

			return { success: true, message: `${client.name ?? input.clientId} deleted` };
		})
});

export default adminRouter;

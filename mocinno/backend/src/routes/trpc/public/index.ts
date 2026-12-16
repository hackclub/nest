import { publicProcedure, router } from '@/modules/trpc';
import { openapi } from '@orpc/openapi';
import { toTRPCMeta } from '@orpc/trpc';
import * as files from '@/files';
import { getNodeStats } from '@/pve-utils';
import { db, schema } from '@/db';
import { count } from 'drizzle-orm';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';

type NodeStats = Awaited<ReturnType<typeof getNodeStats>>;

interface StatStructure {
	users: number;
	nodes: Record<string, NodeStats>;
}

// I'm not requesting stats on startup, while I could I feel that's not a good idea - Laura
export let nodeStats: StatStructure | null = null;

// requests every 3 minutes, clarification because cron expressions can be confusing
Bun.cron('*/3 * * * *', async () => {
	try {
		const config = files.CONFIG;

		const nodes = config.servers.map((s) => s.node);

		const stats = await Promise.all(
			nodes.map(async (node) => {
				const stats = await getNodeStats(node);
				return { name: node, stats };
			})
		);

		const rowCount = await db.select({ count: count() }).from(schema.containersTable);

		nodeStats = {
			users: rowCount[0]?.count ?? 271, // user count captured on 27/04/2026 at 23:33 EEST
			nodes: Object.fromEntries(stats.map(({ name, stats }) => [name, stats]))
		};
	} catch (err) {
		if (err instanceof Error) {
			console.error('Failed to update node stats:', err.message);
			return;
		}
		console.error('Failed to update node stats:', err);
	}
});

const publicRouter = router({
	getStats: publicProcedure
		.meta(
			toTRPCMeta(
				openapi({
					path: '/stats',
					summary: 'Get stats about users and nodes',
					method: 'GET',
					outputStructure: 'detailed'
				})
			)
		)
		.output(
			z.object({
				users: z.number(),
				nodes: z.record(
					z.string(),
					z
						.object({
							cpu_percent: z.string(),
							ram_used_gb: z.string(),
							ram_total_gb: z.string(),
							ram_percent: z.string(),
							rootfs_used_gb: z.string(),
							rootfs_total_gb: z.string(),
							rootfs_percent: z.string(),
							container_count: z.number(),
							load_avg: z.string(),
							core_count: z.number(),
							uptime: z.string()
						})
						.optional()
				)
			})
		)
		.query(async () => {
			if (!nodeStats) {
				throw new TRPCError({
					code: 'NOT_FOUND',
					message: 'Stats not available yet. Please try again later.'
				});
			}

			return nodeStats;
		})
});

export default publicRouter;

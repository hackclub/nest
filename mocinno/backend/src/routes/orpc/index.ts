import { os } from '@orpc/server';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';
import { nodeStats } from '@/routes/trpc/public';

const router = os.router({
	stats: os
		.meta(
			openapi({
				path: '/stats',
				summary: 'Get stats about users and nodes',
				method: 'GET'
			})
		)
		.output(
			z.union([
				z.object({
					status: z.literal(200),
					body: z.object({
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
				})
			])
		)
		.errors({
			NOT_FOUND: {
				message: 'Stats not available yet. Please try again later.'
			}
		})
		.handler(async ({ errors }) => {
			if (nodeStats === null) {
				throw errors.NOT_FOUND();
			}

			return {
				status: 200,
				body: nodeStats
			};
		})
});

export default router;

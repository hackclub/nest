import type { PageServerLoad } from './$types';

import trpc from '#lib/server/trpc.js';

export const load = (async () => {
	const [stats, engagement] = await Promise.all([
		trpc.admin.getStats.query(),
		trpc.admin.getEngagementStats.query()
	]);

	return { stats, failures: engagement.failures };
}) satisfies PageServerLoad;

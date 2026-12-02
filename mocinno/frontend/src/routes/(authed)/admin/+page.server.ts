import type { PageServerLoad } from './$types';

import trpc from '#lib/server/trpc.js';

export const load = (async () => {
	const [unified, engagement, projectStats] = await Promise.all([
		trpc.admin.getUnifiedStats.query(),
		trpc.admin.getEngagementStats.query(),
		trpc.admin.getProjectStats.query()
	]);

	return { unified, engagement, projectStats };
}) satisfies PageServerLoad;

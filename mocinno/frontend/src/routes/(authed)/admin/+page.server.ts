import type { PageServerLoad } from './$types';

import trpc from '#lib/server/trpc.js';

export const load = (async () => {
	const [unified, engagement] = await Promise.all([
		trpc.admin.getUnifiedStats.query(),
		trpc.admin.getEngagementStats.query()
	]);

	return { unified, engagement };
}) satisfies PageServerLoad;

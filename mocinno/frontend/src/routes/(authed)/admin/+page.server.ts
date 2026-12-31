import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	const [unified, engagement] = await Promise.all([
		trpc.admin.getUnifiedStats.query(),
		trpc.admin.getEngagementStats.query()
	]);

	return { unified, engagement };
}) satisfies PageServerLoad;

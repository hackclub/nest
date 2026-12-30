import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	const stats = await trpc.admin.getEngagementStats.query();

	return {
		stats
	};
}) satisfies PageServerLoad;

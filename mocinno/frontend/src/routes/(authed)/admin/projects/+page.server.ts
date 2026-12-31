import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	const [projects, stats] = await Promise.all([
		trpc.admin.getProjects.query({
			query: '',
			page: 1
		}),
		trpc.admin.getProjectStats.query()
	]);

	return {
		projects,
		stats
	};
}) satisfies PageServerLoad;

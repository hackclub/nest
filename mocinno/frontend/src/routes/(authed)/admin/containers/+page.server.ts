import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	const containers = await trpc.admin.getContainers.query({
		query: '',
		page: 1
	});

	return {
		containers
	};
}) satisfies PageServerLoad;

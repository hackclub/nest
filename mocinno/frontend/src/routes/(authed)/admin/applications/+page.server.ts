import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	const applications = await trpc.admin.getApplications.query({
		query: '',
		page: 1
	});

	return {
		applications
	};
}) satisfies PageServerLoad;

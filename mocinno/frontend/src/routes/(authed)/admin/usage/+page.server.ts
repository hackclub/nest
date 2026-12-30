import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	return {
		usage: await trpc.admin.getContainerUsage.query()
	};
}) satisfies PageServerLoad;

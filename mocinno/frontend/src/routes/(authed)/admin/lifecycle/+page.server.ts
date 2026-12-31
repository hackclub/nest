import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	return {
		lists: await trpc.admin.getLifecycleLists.query()
	};
}) satisfies PageServerLoad;

import trpc from '#lib/server/trpc.js';
import type { PageServerLoad } from './$types';

export const load = (async () => {
	return {
		clients: await trpc.admin.getOAuthClients.query({ query: '', page: 1 })
	};
}) satisfies PageServerLoad;

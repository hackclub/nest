import type { LayoutServerLoad } from './$types';
import trpc from '#lib/server/trpc.js';

export const load = (async ({ locals }) => {
	const stats = await trpc.public.getStats.query();

	return {
		user: locals.user,
		stats
	};
}) satisfies LayoutServerLoad;

import type { LayoutServerLoad } from './$types';
import { safe } from '@trpc/client';
import trpc from '#lib/server/trpc.js';
import { setFlash } from 'sveltekit-flash-message/server';

export const load = (async ({ locals, cookies }) => {
	const [stats, error] = await safe(trpc.public.getStats.query());

	if (error) {
		setFlash({ type: 'error', message: error.message }, cookies);
	}

	return {
		user: locals.user,
		stats
	};
}) satisfies LayoutServerLoad;

import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import trpc from '#lib/server/trpc.js';
import { Theme } from './themes';

export const load = (async ({ locals }) => {
	return {
		user: locals.user!
	};
}) satisfies PageServerLoad;

export const actions = {
	default: async ({ request, locals }) => {
		const theme = z.enum(Theme).safeParse((await request.formData()).get('theme'));

		if (!theme.success) {
			return fail(400, { message: 'Unknown theme.' });
		}

		try {
			await trpc.auth.updateUser.mutate({ theme: theme.data });
		} catch (err) {
			console.error('Error updating theme:', err);
			return fail(500, { message: 'Failed to save your theme, please try again.' });
		}

		// Without js the page renders in this same request, after locals were already filled in
		if (locals.user) locals.user = { ...locals.user, theme: theme.data };
	}
} satisfies Actions;

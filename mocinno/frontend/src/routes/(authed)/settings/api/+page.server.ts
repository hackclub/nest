import { fail } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import trpc from '#lib/server/trpc.js';
import type { Actions, PageServerLoad } from './$types.js';
import { formSchema } from './schema';

export const load = (async () => {
	return {
		apiKeys: await trpc.auth.apiKeys.list.query(),
		form: await superValidate(zod4(formSchema))
	};
}) satisfies PageServerLoad;

export const actions: Actions = {
	default: async (event) => {
		const form = await superValidate(event, zod4(formSchema));
		if (!form.valid) {
			return fail(400, {
				form
			});
		}

		try {
			const createResult = await trpc.auth.apiKeys.create.mutate({
				name: form.data.name,
				expiresInDays: form.data.expiresInDays ?? undefined,
				permissions: form.data.permissions
			});

			if (!createResult) {
				return setError(form, 'Failed to create the api key.');
			}
			return message(
				form,
				`API Key created, copy it now as it'll only be shown once: ${createResult.key}`
			);
		} catch (err) {
			console.error('Error creating the api key:', err);
			return fail(500, {
				form,
				message: 'An error occurred while creating the api key.'
			});
		}
	}
};

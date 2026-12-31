import { fail } from '@sveltejs/kit';
import { TRPCClientError } from '@trpc/client';
import { type Infer, message, setError, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import trpc from '#lib/server/trpc.js';
import type { Actions, PageServerLoad } from './$types.js';
import { type FormMessage, type FormSchema, formSchema, splitUris } from './schema';

export const load = (async () => {
	return {
		clients: await trpc.auth.oauthClients.list.query(),
		form: await superValidate<Infer<FormSchema>, FormMessage>(zod4(formSchema))
	};
}) satisfies PageServerLoad;

export const actions: Actions = {
	default: async (event) => {
		const form = await superValidate<Infer<FormSchema>, FormMessage>(event, zod4(formSchema));
		if (!form.valid) return fail(400, { form });

		const { clientId, name, uri } = form.data;
		const input = {
			name,
			redirectUris: splitUris(form.data.redirectUris),
			scopes: [...form.data.accountScopes, ...form.data.permissions]
		};

		try {
			if (clientId) {
				await trpc.auth.oauthClients.update.mutate({ ...input, clientId, uri });
				return message(form, { text: 'OAuth client updated' });
			}

			const client = await trpc.auth.oauthClients.create.mutate({
				...input,
				uri: uri || undefined,
				public: form.data.public,
				applicationType: form.data.native ? 'native' : 'web'
			});
			return message(form, {
				text: 'OAuth client created',
				credentials: { name, clientId: client.client_id, clientSecret: client.client_secret }
			});
		} catch (err) {
			// These are about the input, like a redirect URI that isn't allowed
			if (err instanceof TRPCClientError && err.data?.code === 'BAD_REQUEST') {
				return setError(form, '', err.message);
			}
			console.error('Error saving the oauth client:', err);
			return setError(form, '', 'An error occurred while saving the OAuth client.', {
				status: 500
			});
		}
	}
};

import { fail, redirect as kitRedirect } from '@sveltejs/kit';
import { TRPCClientError } from '@trpc/client';
import { redirect } from 'sveltekit-flash-message/server';
import { describeScopes } from '#lib/oauth-scopes.js';
import trpc from '#lib/server/trpc.js';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ url, cookies }) => {
	const oauthClient = await trpc.auth.oauthClient
		.query({
			clientId: url.searchParams.get('client_id') ?? '',
			oauthQuery: url.searchParams.toString()
		})
		.catch((err: unknown) => {
			redirect(
				302,
				'/dashboard',
				{
					message: (err instanceof TRPCClientError && err.message) || 'Invalid OAuth client',
					type: 'error'
				},
				cookies
			);
		});

	if (!oauthClient) {
		redirect(
			302,
			'/dashboard',
			{
				message: 'Invalid OAuth client',
				type: 'error'
			},
			cookies
		);
	}

	const parseHost = (value: string | null) => {
		try {
			return new URL(value!).host || undefined;
		} catch {
			return null;
		}
	};

	let redirectHost = parseHost(url.searchParams.get('redirect_uri'));
	if (redirectHost === null) {
		redirectHost = parseHost(url.searchParams.get('client_id'));
	}

	return {
		oauthClient,
		redirectHost: redirectHost ?? undefined,
		// better-auth rejects the query if its signature doesn't match, so these can be trusted
		scopes: describeScopes(url.searchParams.get('scope'))
	};
}) satisfies PageServerLoad;

export const actions = {
	default: async ({ request, url }) => {
		const accept = (await request.formData()).get('accept');

		if (accept !== 'true' && accept !== 'false') {
			return fail(400, { message: 'Choose whether to authorize this app.' });
		}

		let location: string;

		try {
			const result = await trpc.auth.consent.mutate({
				accept: accept === 'true',
				oauthQuery: url.searchParams.toString()
			});
			location = result.url;
		} catch (err) {
			console.error('Error submitting consent:', err);
			return fail(500, { message: 'Something went wrong, please try again.' });
		}

		// better-auth only returns redirect uris that are registered to the client
		kitRedirect(303, location, { external: true });
	}
} satisfies Actions;

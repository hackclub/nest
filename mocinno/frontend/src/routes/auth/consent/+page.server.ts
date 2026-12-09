import type { PageServerLoad } from './$types';
import { redirect } from 'sveltekit-flash-message/server';
import authServer from '#lib/server/auth.js';

export const load = (async ({ url, cookies }) => {
	const oauthClient = await authServer.oauth2.publicClientPrelogin({
		client_id: url.searchParams.get('client_id')!,
		oauth_query: url.searchParams.toString()
	});

	if (oauthClient.error) {
		redirect(
			302,
			'/dashboard',
			{
				message: oauthClient.error.message || 'Invalid OAuth client',
				type: 'error'
			},
			cookies
		);
	}

	if (!oauthClient.data) {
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

	return {
		oauthClient: oauthClient.data
	};
}) satisfies PageServerLoad;

import { error, redirect } from '@sveltejs/kit';
import { redirect as flashRedirect } from 'sveltekit-flash-message/server';
import trpc from '#lib/server/trpc.js';
import type { RequestHandler } from './$types';

// Goes straight to Hack Club auth, there's no page to see here
export const GET: RequestHandler = async ({ locals, url, cookies }) => {
	const sudo = url.searchParams.get('sudo') === 'true';
	const inviteCode = url.searchParams.get('invite') || undefined;
	// Another app is using us to sign in, continue to the consent page afterwards
	const isOAuth = url.searchParams.has('redirect_uri');

	if (locals.user && !sudo && !inviteCode && !isOAuth) {
		redirect(303, '/dashboard');
	}

	let location: string;

	try {
		const result = await trpc.auth.signIn.mutate({
			callbackURL: isOAuth
				? `/auth/consent?${url.searchParams}`
				: url.searchParams.get('return_to') || '/dashboard',
			errorCallbackURL: sudo ? '/dashboard' : undefined,
			sudo,
			inviteCode,
			// Every parameter is covered by the signature, so this has to be passed along untouched
			oauthQuery: url.searchParams.has('sig') ? url.searchParams.toString() : undefined
		});
		location = result.url;
	} catch (err) {
		console.error('Error signing in:', err);
		const message = 'Failed to sign in, please try again.';
		if (locals.user && !isOAuth) {
			flashRedirect(303, '/dashboard', { type: 'error', message }, cookies);
		}
		error(500, message);
	}

	redirect(303, location, { external: ['https://auth.hackclub.com'] });
};

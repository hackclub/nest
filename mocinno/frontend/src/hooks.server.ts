import trpc from '#lib/server/trpc.js';
import { sequence, type Handle } from '@sveltejs/kit/hooks';
import * as Sentry from '@sentry/sveltekit';

// Required for browser profiling: the JS Self-Profiling API needs this header
const documentPolicyHandle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	response.headers.set('Document-Policy', 'js-profiling');
	return response;
};

const themeHandle: Handle = async ({ event, resolve }) => {
	return resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%theme%', event.locals.user?.theme || 'system')
	});
};

export const handleAuth: Handle = async ({ event, resolve }) => {
	event.locals.session = null;
	event.locals.user = null;

	try {
		const session = await trpc.auth.getSession.query();

		if (session) {
			event.locals.session = session.session;
			event.locals.user = session.user;
		}
	} catch (err) {
		console.error('Error fetching session:', err);
	}

	return resolve(event);
};

export const handleError = Sentry.handleErrorWithSentry();

export const sentryHandle = Sentry.sentryHandle();

export const handle = sequence(sentryHandle, documentPolicyHandle, handleAuth, themeHandle);

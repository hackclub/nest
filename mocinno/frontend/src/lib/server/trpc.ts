import type { AppRouter } from '@mocinno/backend/trpc';
import { createTRPCClient, httpLink, routerType } from '@trpc/client';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import superjson from 'superjson';
import { getRequestEvent } from '$app/server';

import { APP_DOMAIN, APP_SECURE } from '$app/env/public';

const protocol = APP_SECURE ? 'https' : 'http';
const defaultOrigin = `${protocol}://${APP_DOMAIN}`;

// Keep in sync with appHosts in the backend's modules/auth
const appHosts = ['dashboard.hackclub.app', 'nest.hackclub.com', APP_DOMAIN];

// better-auth builds oauth callback urls from the host it's called on, which has to be the one the
// user is on or the callback won't have the cookies set during sign in. The host comes from a
// header and we send cookies to it, so only allow known ones
const requestOrigin = () => {
	const { host } = getRequestEvent().url;
	return appHosts.includes(host) ? `${protocol}://${host}` : defaultOrigin;
};

const forwardCookies = (response: Response) => {
	const { cookies } = getRequestEvent();

	for (const header of response.headers.getSetCookie()) {
		for (const [name, attributes] of parseSetCookieHeader(header)) {
			try {
				cookies.set(name, attributes.value, {
					...toCookieOptions(attributes),
					path: attributes.path ?? '/'
				});
			} catch (err) {
				// SvelteKit doesn't allow setting cookies once the response has been generated
				console.error('Failed to forward cookie:', err);
			}
		}
	}
};

const trpc = createTRPCClient({
	router: routerType<AppRouter>(),
	links: [
		// Don't batch here. This client is shared by every request, so a batch could contain
		// calls from different users that would all be sent with the first one's cookies
		httpLink({
			url: `${defaultOrigin}/api/trpc`,
			transformer: superjson,
			headers: () => ({
				cookie: getRequestEvent().request.headers.get('cookie') ?? '',
				// better-auth requires a trusted origin on requests with cookies
				origin: requestOrigin()
			}),
			fetch: async (input, init) => {
				const response = await fetch(
					input.toString().replace(defaultOrigin, requestOrigin()),
					init as RequestInit
				);
				forwardCookies(response);
				return response;
			}
		})
	]
});

export default trpc;

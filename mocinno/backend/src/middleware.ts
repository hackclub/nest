import { getConnInfo } from '@hono/bun';
import { createFactory, createMiddleware } from 'hono/factory';
import { ipRestriction } from 'hono/ip-restriction';
import type { auth } from '@/modules/auth';

export type userVariables = {
	user: typeof auth.$Infer.Session.user | null;
	sessionNew: typeof auth.$Infer.Session.session | null;
	// Set-Cookie headers from resolving the session, e.g. when its expiry got extended
	sessionCookies: string[];
};

export const localOnly = ipRestriction(
	getConnInfo,
	{
		denyList: [],
		allowList: [
			'127.0.0.1',
			'::1',
			'::ffff:127.0.0.1',
			'172.16.0.0/12',
			'192.168.0.0/16',
			'fc00::/7',
			'fe80::/10'
		]
	},
	async (_remote, c) => {
		return c.json({ error: 'Forbidden.', success: false }, 403);
	}
);

export const denyForward = createMiddleware(async (c, next) => {
	if (
		c.req.header('X-Forwarded-For') ||
		c.req.header('X-Forwarded-Proto') ||
		c.req.header('X-Forwarded-Host')
	)
		return c.json({ error: 'Forbidden.', success: false }, 403);
	return next();
});

export const route = createFactory<{
	Variables: userVariables;
}>();

export const authMiddleware = createMiddleware<{
	Variables: userVariables;
}>(async (c, next) => {
	try {
		const { auth } = await import('@/modules/auth');
		const { response: session, headers } = await auth.api.getSession({
			headers: c.req.raw.headers,
			returnHeaders: true
		});
		c.set('sessionCookies', headers.getSetCookie());
		if (!session) {
			c.set('user', null);
			c.set('sessionNew', null);
			await next();
			return;
		}
		c.set('user', session.user);
		c.set('sessionNew', session.session);
		await next();
	} catch (error) {
		console.error(error);
		await next();
	}
});

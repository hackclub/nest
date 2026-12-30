import { route, authMiddleware } from '@/middleware';
import { auth } from '@/modules/auth';
import { trpcServer } from '@hono/trpc-server';

import publicRoutes from './public';
import mcpRoutes from './mcp';
import termRoutes from './term';

import { appRouter } from './trpc';
import router from './orpc';
import { serveRouter } from '@/modules/orpc/handler';

const app = route.createApp().basePath('/api');

app.use('/trpc/*', authMiddleware);
app.use('/auth/*', authMiddleware);
app.use('/term/*', authMiddleware);
app.use('/mcp', authMiddleware);

app.on(['POST', 'GET'], '/auth/*', (c) => {
	const url = new URL(c.req.url);

	// hca redirects to /oauth2/callback/:id, better-auth handles it at /callback/:id
	if (url.pathname.startsWith('/api/auth/oauth2/callback/')) {
		url.pathname = url.pathname.replace('/oauth2/callback/', '/callback/');
		return auth.handler(
			new Request(url.toString(), {
				method: c.req.method,
				headers: c.req.raw.headers,
				body: c.req.raw.body
			})
		);
	}

	return auth.handler(c.req.raw);
});

app.use(
	'/trpc/*',
	trpcServer({
		endpoint: '/api/trpc',
		router: appRouter,
		createContext: ({ resHeaders }, c) => {
			for (const cookie of c.get('sessionCookies') ?? []) {
				resHeaders.append('set-cookie', cookie);
			}

			return {
				session: c.get('sessionNew'),
				user: c.get('user'),
				headers: c.req.raw.headers,
				resHeaders,
				url: c.req.url
			};
		}
	})
);

app.route('/public', publicRoutes);
app.route('/mcp', mcpRoutes);
app.route('/term', termRoutes);

// Everything not defined above
app.use('/*', serveRouter(router));

export default app;

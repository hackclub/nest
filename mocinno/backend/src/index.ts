import * as env from './env';
import { route } from './middleware';

import '@/proxy/index.ts';
import { mount } from 'hono/mount';
import { websocket } from '@hono/bun';
import { logger } from 'hono/logger';
import { syncAllContainerNetworks } from '@/network';
import { scheduleSatelliteSync } from '@/satellite-sync';
import { serverClient } from '@/modules/auth/client';
import { appOriginForRequest, auth } from '@/modules/auth';
import { mcpPerms, perms } from '@/modules/auth/permissions';
import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { DPOP_SIGNING_ALGORITHMS } from 'better-auth/oauth2';

const app = route.createApp();

app.use(logger());

if (env.NEST_ROLE === 'main') {
	app.route('', (await import('@/routes')).default);

	app.get(
		'/.well-known/oauth-authorization-server/*',
		mount(oauthProviderAuthServerMetadata(auth))
	);
	app.get('/.well-known/oauth-protected-resource/api/mcp', async (c) => {
		const origin = appOriginForRequest(c.req.raw);
		if (!origin) return c.notFound();
		return c.json(
			await serverClient.getProtectedResourceMetadata({
				resource: `${origin}/api/mcp`,
				authorization_servers: [`${origin}/api/auth`],
				scopes_supported: mcpPerms,
				bearer_methods_supported: ['header'],
				dpop_signing_alg_values_supported: [...DPOP_SIGNING_ALGORITHMS]
			})
		);
	});
	app.get('/.well-known/oauth-protected-resource/api/public', async (c) => {
		const origin = appOriginForRequest(c.req.raw);
		if (!origin) return c.notFound();
		return c.json(
			await serverClient.getProtectedResourceMetadata({
				resource: `${origin}/api/public`,
				authorization_servers: [`${origin}/api/auth`],
				scopes_supported: [...perms.options],
				bearer_methods_supported: ['header'],
				dpop_signing_alg_values_supported: [...DPOP_SIGNING_ALGORITHMS]
			})
		);
	});

	// Bring container networking in line with the node config (gateways, ipv6 prefix)
	syncAllContainerNetworks().catch((err) => console.error('[network] Startup sync crashed:', err));

	scheduleSatelliteSync();
	Bun.cron('*/5 * * * *', scheduleSatelliteSync);
} else {
	// Not @/routes, it needs better-auth, which only main is configured for
	const { serveRouter } = await import('@/modules/orpc/handler');
	app.use('/api/*', serveRouter((await import('@/routes/orpc/internal')).default));
}

process.on('uncaughtException', (error) => {
	console.error(error);
});

process.on('unhandledRejection', (error) => {
	console.error(error);
});

export default {
	...app,
	/* fetch: (req: Request, server: Bun.Server<unknown>) => {
		const url = new URL(req.url);
		url.protocol = req.headers.get('x-forwarded-proto') ?? url.protocol;
		// @ts-expect-error I don't even know why there's a constructor issue
		return app.fetch(new Request(url, req), server);
	}, */
	websocket,
	port: env.MOCINNO_PORT,
	maxRequestBodySize: env.MOCINNO_MAX_BODY_REQUEST_SIZE,
	hostname: env.MOCINNO_HOSTNAME,
	idleTimeout: 30
};

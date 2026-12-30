import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { onError, ORPCError, type Router } from '@orpc/server';
import {
	CORSHandlerPlugin,
	RequestHeadersHandlerPlugin,
	ResponseHeadersHandlerPlugin,
	type RequestHeadersHandlerPluginContext,
	type ResponseHeadersHandlerPluginContext
} from '@orpc/server/plugins';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';

interface HandlerContext
	extends RequestHeadersHandlerPluginContext, ResponseHeadersHandlerPluginContext {
	request: Request;
	hono: Context;
}

/**
 * Serves a router under /api, and passes on requests that match none of its procedures.
 * Satellites use this too, so it can't import anything that loads better-auth
 */
export function serveRouter(router: Router<HandlerContext>) {
	const handler = new OpenAPIHandler(router, {
		plugins: [
			new RequestHeadersHandlerPlugin(),
			new ResponseHeadersHandlerPlugin(),
			new CORSHandlerPlugin({
				// Other sites must not be able to read internal responses, /internal/config has a private key
				origin: (_origin, { request }) => (request.url.startsWith('/api/public/') ? '*' : null)
			})
		],
		clientInterceptors: [
			// Unexpected errors reach the client as a plain 500, so log them here
			onError((error) => {
				if (!(error instanceof ORPCError)) console.error('Error in api:', error);
			})
		]
	});

	return createMiddleware(async (c, next) => {
		const { matched, response } = await handler.handle(c.req.raw, {
			prefix: '/api',
			context: { request: c.req.raw, hono: c }
		});

		if (matched) return c.newResponse(response.body, response);
		await next();
	});
}

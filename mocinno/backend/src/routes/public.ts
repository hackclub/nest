import { route } from '@/middleware';
import * as env from '@/env';
import router from '@/routes/orpc';
import { OpenAPIGenerator } from '@orpc/openapi';
import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { onError, ORPCError } from '@orpc/server';
import {
	CORSHandlerPlugin,
	RequestHeadersHandlerPlugin,
	ResponseHeadersHandlerPlugin
} from '@orpc/server/plugins';
import { ZodToJsonSchemaConverter } from '@orpc/zod';

const openAPIHandler = new OpenAPIHandler(router, {
	plugins: [
		new RequestHeadersHandlerPlugin(),
		new ResponseHeadersHandlerPlugin(),
		new CORSHandlerPlugin()
	],
	clientInterceptors: [
		// Unexpected errors reach the client as a plain 500, so log them here
		onError((error) => {
			if (!(error instanceof ORPCError)) console.error('Error in public api:', error);
		})
	]
});

const openAPIGenerator = new OpenAPIGenerator({
	converters: [new ZodToJsonSchemaConverter()]
});

const app = route.createApp();

app.use('/*', async (c, next) => {
	const { matched, response } = await openAPIHandler.handle(c.req.raw, {
		prefix: '/api/public',
		context: { request: c.req.raw }
	});

	if (matched) {
		return c.newResponse(response.body, response);
	}

	await next();
});

app.get('/spec.json', async (c) => {
	return c.json(
		await openAPIGenerator.generate(router, {
			base: {
				info: {
					title: 'Nest',
					version: '1.0.0'
				},
				servers: [{ url: `${env.APP_SECURE ? 'https' : 'http'}://${env.APP_DOMAIN}/api/public` }],
				security: [],
				components: {
					securitySchemes: {
						apiKeyAuth: {
							type: 'apiKey',
							in: 'header',
							name: 'x-api-key'
						},
						oauth: {
							type: 'http',
							scheme: 'bearer',
							bearerFormat: 'JWT'
						}
					}
				}
			}
		})
	);
});

app.get('/', async (c) => {
	return c.html(`
		<!doctype html>
    <html>
      <head>
        <title>Nest</title>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" type="image/svg+xml" href="https://orpc.dev/icon.svg" />
      </head>
      <body>
        <div id="app"></div>

        <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
        <script>
          Scalar.createApiReference('#app', {
            url: '/api/public/spec.json',
            authentication: {
              securitySchemes: {
              },
            },
          })
        </script>
      </body>
    </html>`);
});

export default app;

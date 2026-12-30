import { route } from '@/middleware';
import * as env from '@/env';
import { publicRouter } from '@/routes/orpc';
import { OpenAPIGenerator } from '@orpc/openapi';
import { ZodToJsonSchemaConverter } from '@orpc/zod';

const openAPIGenerator = new OpenAPIGenerator({
	converters: [new ZodToJsonSchemaConverter()]
});

// Only the docs, the api itself is served by the default handler in routes/index.ts
const app = route.createApp();

app.get('/spec.json', async (c) => {
	return c.json(
		await openAPIGenerator.generate(publicRouter, {
			base: {
				info: {
					title: 'Nest',
					version: '1.0.0'
				},
				servers: [{ url: `${env.APP_SECURE ? 'https' : 'http'}://${env.APP_DOMAIN}/api` }],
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

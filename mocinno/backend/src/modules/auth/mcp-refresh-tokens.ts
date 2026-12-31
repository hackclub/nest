import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

const toList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);

const includesMcp = (resources: unknown) =>
	toList(resources).some((r) => typeof r === 'string' && r.endsWith('/api/mcp'));

// Only for tokens we just issued, this doesn't verify anything
function jwtAudience(token: string): unknown {
	const payload = token.split('.')[1];
	// Tokens without a resource are opaque, and don't work on the mcp server
	if (!payload) return undefined;
	return JSON.parse(Buffer.from(payload, 'base64url').toString()).aud;
}

// Authorization requests can be a GET or a form POST
const authorizeParams = (ctx: { method?: string; query?: unknown; body?: unknown }) =>
	((ctx.method === 'POST' ? ctx.body : ctx.query) ?? {}) as Record<string, unknown>;

/**
 * Stops the oauth provider from issuing refresh tokens for the mcp resource, clients have to
 * go through authorization again once their access token expires. Setting allowedScopes on the
 * resource isn't enough, better-auth decides on refresh tokens from the originally requested scopes.
 */
export const noMcpRefreshTokens = (providerScopes: readonly string[]): BetterAuthPlugin => ({
	id: 'no-mcp-refresh-tokens',
	hooks: {
		// Drop offline_access before consent, so users aren't asked to approve it
		before: [
			{
				matcher: (ctx) =>
					ctx.path === '/oauth2/authorize' && includesMcp(authorizeParams(ctx).resource),
				handler: createAuthMiddleware(async (ctx) => {
					const params = authorizeParams(ctx);
					// Repeated scope params are invalid, better-auth rejects those itself
					if (params.scope !== undefined && typeof params.scope !== 'string') return;

					let scopes = params.scope?.split(' ').filter(Boolean);

					// Without a scope param better-auth falls back to everything the client can request
					if (!scopes) {
						const client = await ctx.context.adapter.findOne<{ scopes?: string[] | null }>({
							model: 'oauthClient',
							where: [{ field: 'clientId', value: String(params.client_id) }]
						});
						scopes = client?.scopes ?? [...providerScopes];
					}

					const scope = scopes.filter((s) => s !== 'offline_access').join(' ');
					return { context: { [ctx.method === 'POST' ? 'body' : 'query']: { scope } } };
				})
			}
		],
		// Covers clients that only name the resource when redeeming the code, and refresh tokens
		// from before this existed. The stored token is never sent, so it just expires unused
		after: [
			{
				matcher: (ctx) => ctx.path === '/oauth2/token',
				handler: createAuthMiddleware(async (ctx) => {
					const returned = ctx.context.returned as
						| { access_token?: string; refresh_token?: string }
						| undefined;
					if (!returned?.refresh_token || !returned.access_token) return;
					if (!includesMcp(jwtAudience(returned.access_token))) return;

					const response = { access_token: returned.access_token };
					return ctx.json(response);
				})
			}
		]
	}
});

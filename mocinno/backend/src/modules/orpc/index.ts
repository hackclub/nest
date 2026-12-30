import { openapi } from '@orpc/openapi';
import { defineMeta, ORPCError, os } from '@orpc/server';
import type {
	RequestHeadersHandlerPluginContext,
	ResponseHeadersHandlerPluginContext
} from '@orpc/server/plugins';
import { isAPIError } from 'better-auth/api';
import { createDpopReplayStore, verifyAccessTokenRequest } from 'better-auth/oauth2';
import { z } from 'zod';
import { appOriginForRequest, auth as authServer } from '@/modules/auth';
import { isOAuthClientActive } from '@/modules/auth/clients';
import { flattenPerms, type Perms, perms } from '@/modules/auth/permissions';

export type { Perms };

interface ServerContext
	extends RequestHeadersHandlerPluginContext,
		ResponseHeadersHandlerPluginContext {
	// Dpop proofs are bound to these, headers come from the plugins
	request?: Pick<Request, 'method' | 'url'>;
	// Set by routes/mcp.ts, which verifies the token itself. Never set this from unverified input
	principal?: Principal;
}

export const base = os.$context<ServerContext>();

export type AuthMeta = {
	requiredPerm: Perms[];
};

export const [auth, getAuth] = defineMeta('auth', (input: AuthMeta) => input);

export interface Principal {
	user: typeof authServer.$Infer.Session.user;
	perms: Set<string>;
	credential: { type: 'api-key'; id: string } | { type: 'oauth'; clientId: string };
}

async function findUser(id: string) {
	const { internalAdapter } = await authServer.$context;
	const user = (await internalAdapter.findUserById(id)) as Principal['user'] | null;
	if (!user) throw new ORPCError('UNAUTHORIZED', { message: 'User not found' });
	return user;
}

async function resolveApiKey(key: string, resHeaders?: Headers): Promise<Principal> {
	// Permissions are checked by the middleware, better-auth reports missing ones as KEY_NOT_FOUND
	const result = await authServer.api.verifyApiKey({ body: { key } });

	if (!result.valid || !result.key) {
		const error = result.error as { code?: string; details?: { tryAgainIn?: number } } | null;
		if (error?.code === 'RATE_LIMITED' || error?.code === 'USAGE_EXCEEDED') {
			const tryAgainIn = error.details?.tryAgainIn; // milliseconds
			if (tryAgainIn) resHeaders?.set('Retry-After', String(Math.ceil(tryAgainIn / 1000)));
			throw new ORPCError('TOO_MANY_REQUESTS', { message: 'Api key usage limit exceeded' });
		}
		throw new ORPCError('UNAUTHORIZED', { message: 'Invalid api key' });
	}

	return {
		user: await findUser(result.key.referenceId),
		perms: new Set(flattenPerms(result.key.permissions)),
		credential: { type: 'api-key', id: result.key.id }
	};
}

async function resolveAccessToken(
	headers: Headers,
	request: Pick<Request, 'method' | 'url'>
): Promise<Principal> {
	const origin = appOriginForRequest({ headers, url: request.url });
	if (!origin) throw new ORPCError('BAD_REQUEST', { message: 'Invalid host' });

	const { internalAdapter } = await authServer.$context;
	const { pathname, search } = new URL(request.url);

	let claims: Awaited<ReturnType<typeof verifyAccessTokenRequest>>;
	try {
		claims = await verifyAccessTokenRequest(
			{
				authorizationHeader: headers.get('authorization'),
				dpopProofJwt: headers.get('dpop'),
				method: request.method,
				// dpop proofs sign the public url, which isn't request.url behind the proxy
				url: `${origin}${pathname}${search}`
			},
			{
				verifyOptions: {
					requiredClaims: ['azp', 'sub'],
					issuer: `${origin}/api/auth`,
					audience: `${origin}/api/public`
				},
				jwksUrl: `${origin}/api/auth/jwks`,
				dpop: { replayStore: createDpopReplayStore(internalAdapter) }
			}
		);
	} catch (error) {
		// Anything else (e.g. jwks being unreachable) is our fault, not the token's
		if (isAPIError(error) && error.statusCode === 401) {
			throw new ORPCError('UNAUTHORIZED', { message: 'Invalid access token' });
		}
		throw error;
	}

	if (!(await isOAuthClientActive(claims.azp as string))) {
		throw new ORPCError('UNAUTHORIZED', { message: 'This OAuth client was disabled or removed' });
	}

	return {
		user: await findUser(claims.sub as string),
		perms: new Set(typeof claims.scope === 'string' ? claims.scope.split(' ') : []),
		credential: { type: 'oauth', clientId: claims.azp as string }
	};
}

// Points oauth clients at the resource metadata served in src/index.ts
function bearerChallenge(origin: string | null, params: Record<string, string> = {}) {
	const all = {
		...params,
		...(origin && {
			resource_metadata: `${origin}/.well-known/oauth-protected-resource/api/public`
		})
	};
	const formatted = Object.entries(all).map(([name, value]) => `${name}="${value}"`);
	return ['Bearer', formatted.join(', ')].filter(Boolean).join(' ');
}

// Resolves the api key or access token of a public api request
async function authenticate({ reqHeaders, resHeaders, request }: ServerContext) {
	if (!reqHeaders || !request) {
		throw new Error('requireAuth needs a request and the RequestHeadersHandlerPlugin');
	}

	const origin = appOriginForRequest({ headers: reqHeaders, url: request.url });
	const apiKey = reqHeaders.get('x-api-key');
	const hasAuthorization = reqHeaders.has('authorization');

	if (apiKey && hasAuthorization) throw new ORPCError('BAD_REQUEST', { message: BOTH_CREDENTIALS });
	if (!apiKey && !hasAuthorization) {
		resHeaders?.set('WWW-Authenticate', bearerChallenge(origin));
		throw new ORPCError('UNAUTHORIZED', { message: NO_CREDENTIALS });
	}

	try {
		return apiKey
			? await resolveApiKey(apiKey, resHeaders)
			: await resolveAccessToken(reqHeaders, request);
	} catch (error) {
		if (error instanceof ORPCError && error.code === 'UNAUTHORIZED') {
			resHeaders?.set(
				'WWW-Authenticate',
				bearerChallenge(origin, apiKey ? {} : { error: 'invalid_token' })
			);
		}
		throw error;
	}
}

const BOTH_CREDENTIALS = 'Send either an api key or an access token, not both';
const NO_CREDENTIALS = 'Missing api key or access token';

// Either one is enough
const security: Record<string, string[]>[] = [{ apiKeyAuth: [] }, { oauth: [] }];

export const requireAuth = base
	.meta(
		openapi({
			spec: (current) => ({ ...current, security })
		})
	)
	.errors({
		BAD_REQUEST: {
			message: BOTH_CREDENTIALS
		},
		UNAUTHORIZED: {
			message: NO_CREDENTIALS
		},
		FORBIDDEN: {
			message: 'Missing required permissions',
			data: z
				.object({
					requiredPerm: z.array(perms).describe('The required permissions for this endpoint.')
				})
				.optional()
		},
		TOO_MANY_REQUESTS: {
			message: 'Api key usage limit exceeded'
		}
	})
	.middleware(async ({ procedure, errors, context, next }) => {
		const requiredPerm = getAuth(procedure)?.requiredPerm;
		// Forgetting the meta shouldn't leave a route open to every credential
		if (!requiredPerm) throw new Error('requireAuth needs auth({ requiredPerm }) meta');

		const principal = context.principal ?? (await authenticate(context));

		const missing = requiredPerm.filter((perm) => !principal.perms.has(perm));
		if (missing.length) {
			const { reqHeaders, resHeaders, request } = context;
			if (principal.credential.type === 'oauth' && reqHeaders && request) {
				const origin = appOriginForRequest({ headers: reqHeaders, url: request.url });
				resHeaders?.set(
					'WWW-Authenticate',
					bearerChallenge(origin, { error: 'insufficient_scope', scope: requiredPerm.join(' ') })
				);
			}
			throw errors.FORBIDDEN({
				message: `Missing required permissions: ${missing.join(', ')}`,
				data: { requiredPerm }
			});
		}

		return next({ context: { principal } });
	});

import { createResourceServerChallenge } from '@better-auth/oauth-provider';
import { createMcpHonoApp } from '@modelcontextprotocol/hono';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { getMcpToolMeta, McpRegistrar } from '@orpc/mcp';
import { ORPCError, onError } from '@orpc/server';
import type { JWTPayload } from 'better-auth';
import { APIError } from 'better-auth/api';
import {
	createDpopReplayStore,
	isInsufficientScopeError,
	requestToResourceInput,
	type VerifyAccessTokenRequestOptions,
	verifyAccessTokenRequest
} from 'better-auth/oauth2';
import type { HeadersInit } from 'bun';
import type { Context } from 'hono';
import { appOriginForRequest, appOrigins, auth } from '@/modules/auth';
import { isOAuthClientActive } from '@/modules/auth/clients';
import type { Principal } from '@/modules/orpc';
import { publicRouter } from '@/routes/orpc';

function toChallengeResponse(
	error: unknown,
	resource: string,
	opts?: Parameters<typeof createResourceServerChallenge>[2]
): Response {
	const challenge = createResourceServerChallenge(error, resource, opts);
	if (!challenge) throw error;
	const headers = new Headers(challenge.headers as HeadersInit);
	headers.set('Content-Type', 'application/json');
	return new Response(
		JSON.stringify({
			jsonrpc: '2.0',
			error: { code: -32000, message: challenge.message },
			id: null
		}),
		{ status: challenge.statusCode, headers }
	);
}

const registrar = new McpRegistrar(publicRouter, {
	// The router is shared with the public api, only procedures that opt in become tools
	filter: (procedure) => getMcpToolMeta(procedure) !== undefined,
	clientInterceptors: [
		// Unexpected errors reach the client without their message, so log them here
		onError((error) => {
			if (!(error instanceof ORPCError)) console.error('Error in mcp tool:', error);
		})
	]
});

const handler = createMcpHandler(async () => {
	const server = new McpServer({
		name: 'nest',
		version: '1.0.0'
	});
	await registrar.register(server, {
		context: (ctx) => ({ principal: ctx.http!.authInfo!.extra!.principal as Principal })
	});
	return server;
});

const app = createMcpHonoApp({
	allowedHosts: appOrigins.map((origin) => new URL(origin).hostname)
});

app.all('/', async (c: Context) => {
	try {
		const { internalAdapter } = await auth.$context;

		const origin = appOriginForRequest(c.req.raw);
		if (!origin) {
			return c.json(
				{ jsonrpc: '2.0', error: { code: -32600, message: 'Invalid host' }, id: null },
				400
			);
		}

		const resource = `${origin}/api/mcp`;

		const accessTokenVerificationOptions: VerifyAccessTokenRequestOptions = {
			verifyOptions: {
				requiredClaims: ['azp'],
				issuer: `${origin}/api/auth`,
				audience: resource
			},
			jwksUrl: `${origin}/api/auth/jwks`,
			dpop: {
				replayStore: createDpopReplayStore(internalAdapter)
			}
		};

		let accessTokenClaims: JWTPayload;
		try {
			accessTokenClaims = await verifyAccessTokenRequest(
				requestToResourceInput(c.req.raw),
				accessTokenVerificationOptions
			);
		} catch (error) {
			console.error('Error verifying access token:', error);
			return toChallengeResponse(error, resource);
		}

		if (!(await isOAuthClientActive(accessTokenClaims.azp as string))) {
			return toChallengeResponse(
				new APIError('UNAUTHORIZED', { message: 'This OAuth client was disabled or removed' }),
				resource
			);
		}

		let user: typeof auth.$Infer.Session.user | null;

		try {
			user = (await internalAdapter.findUserById(accessTokenClaims.sub as string)) as
				| typeof auth.$Infer.Session.user
				| null;
		} catch (error) {
			console.error('Error fetching user:', error);
			return toChallengeResponse(error, resource);
		}

		if (!user) {
			return toChallengeResponse(new Error('User not found'), resource);
		}

		const scopes = (accessTokenClaims.scope as string).split(' ');
		const principal: Principal = {
			user,
			perms: new Set(scopes),
			credential: { type: 'oauth', clientId: accessTokenClaims.azp as string }
		};

		try {
			return await handler.fetch(c.req.raw, {
				parsedBody: c.get('parsedBody'),
				authInfo: {
					token: accessTokenClaims.jti as string,
					clientId: accessTokenClaims.client_id as string,
					scopes,
					extra: {
						principal
					}
				}
			});
		} catch (error) {
			console.error('Error in resourceHandler:', error);
			if (isInsufficientScopeError(error)) {
				return toChallengeResponse(error, resource);
			}
			throw error;
		}
	} catch (err) {
		console.error(err);
		return new Response(
			JSON.stringify({
				jsonrpc: '2.0',
				error: { code: -32603, message: 'Internal error' },
				id: null
			}),
			{ status: 500, headers: { 'Content-Type': 'application/json' } }
		);
	}
});

export default app;

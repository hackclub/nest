import { apiKey } from '@better-auth/api-key';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2';
import { type OAuthOptions, oauthProvider, type Scope } from '@better-auth/oauth-provider';
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware, getOAuthState } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { genericOAuth, jwt } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';

import {
	APP_DOMAIN,
	APP_SECURE,
	ENCRYPTION_KEY,
	OAUTH_CLIENT_ID,
	OAUTH_CLIENT_SECRET
} from '@/env';
import { isContainerSuspended } from '@/pve-utils'; // if you need to regenerate auth schema you'll have to comment this out - Laura
import { recordWebVisit } from '@/web-activity';
import { noMcpRefreshTokens } from './mcp-refresh-tokens';
import { oauthScopes } from './permissions';
import { additionalUserFields } from './profile-policy';

// better-auth 1.7 moved generic oauth callbacks to /callback/:id, keep the
// /oauth2/callback/:id url that's registered with hca (see routes/index.ts)
const legacyOAuthCallback = (): BetterAuthPlugin => {
	const setCallbackPath = (providers: { id: string; callbackPath?: string }[]) => {
		for (const provider of providers) {
			if (provider.id === 'hackclub') provider.callbackPath = '/oauth2/callback/hackclub';
		}
	};

	return {
		id: 'legacy-oauth-callback',
		init: (ctx) => {
			setCallbackPath(ctx.socialProviders);
		},
		hooks: {
			// generic-oauth re-adds the provider if discovery failed at startup
			before: [
				{
					matcher: () => true,
					handler: createAuthMiddleware(async (ctx) => {
						setCallbackPath(ctx.context.socialProviders);
					})
				}
			]
		}
	};
};

const appProtocol = APP_SECURE ? 'https' : 'http';
const appHosts = ['dashboard.hackclub.app', 'nest.hackclub.com', APP_DOMAIN || ''];

export const appOrigins: string[] = appHosts.flatMap((host) => {
	if (!host) return [];
	try {
		return [new URL(`${appProtocol}://${host}`).origin];
	} catch {
		return [];
	}
});

export function appOriginForRequest(req: Pick<Request, 'headers' | 'url'>): string | null {
	const host = req.headers.get('host') ?? new URL(req.url).host;
	try {
		const origin = new URL(`${appProtocol}://${host}`).origin;
		return appOrigins.includes(origin) ? origin : null;
	} catch {
		return null;
	}
}

export const oauthOptions: OAuthOptions<Scope[]> = {
	loginPage: '/auth/login',
	consentPage: '/auth/consent',
	resources: [
		...appOrigins.map((origin) => `${origin}/api/mcp`),
		...appOrigins.map((origin) => `${origin}/api/public`)
	],
	clientRegistrationDefaultResources: appOrigins.map((origin) => `${origin}/api/mcp`),
	clientRegistrationAllowedResources: [
		...appOrigins.map((origin) => `${origin}/api/mcp`),
		...appOrigins.map((origin) => `${origin}/api/public`)
	],
	scopes: [...oauthScopes.options],
	advertisedMetadata: {
		// Also limits what the claims parameter can request. Leaves out the profile and email claims,
		// clients could get those without the scopes for them, or the consent page showing it
		claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'sid', 'scope', 'azp']
	},
	allowPublicClientPrelogin: true
};

export const auth = betterAuth({
	secret: ENCRYPTION_KEY,
	disabledPaths: ['/token'],
	baseURL: {
		allowedHosts: appHosts,
		protocol: appProtocol,
		// auth.api calls without headers (api key create, update and verify) throw without this
		fallback: `${appProtocol}://${APP_DOMAIN || appHosts[0]}`
	},
	database: drizzleAdapter(db, {
		provider: 'pg',
		schema
	}),
	user: {
		additionalFields: additionalUserFields
	},
	session: {
		additionalFields: {
			invite_code: {
				type: 'string',
				required: false,
				input: true
			},
			sudo: {
				type: 'boolean',
				defaultValue: false,
				required: true,
				input: false
			}
		}
	},
	plugins: [
		apiKey({
			defaultPrefix: 'nest',
			rateLimit: {
				enabled: true,
				maxRequests: 600
			},
			keyExpiration: {
				defaultExpiresIn: null,
				minExpiresIn: 7,
				maxExpiresIn: 365
			}
		}),
		genericOAuth({
			config: [
				{
					providerId: 'hackclub',
					clientId: OAUTH_CLIENT_ID,
					clientSecret: OAUTH_CLIENT_SECRET,
					discoveryUrl: 'https://auth.hackclub.com/.well-known/openid-configuration',
					scopes: ['openid', 'profile', 'email', 'verification_status', 'slack_id'],
					prompt: 'consent',
					overrideUserInfo: true,
					mapProfileToUser: (profile) => ({
						slack_id: profile.slack_id as string,
						verification_status: profile.verification_status as string
					})
				}
			]
		}),
		jwt({ disableSettingJwtHeader: true }),
		oauthProvider(oauthOptions),
		noMcpRefreshTokens(oauthOptions.scopes!),
		cimd({
			fetchClientMetadataResource,
			metadataProfile: 'mcp-2026-07-28'
		}),
		legacyOAuthCallback()
	],
	advanced: {
		cookiePrefix: 'mocinno',
		useSecureCookies: APP_SECURE,
		trustedProxyHeaders: true
	},
	databaseHooks: {
		session: {
			create: {
				before: async (session, ctx) => {
					if (!ctx) {
						return;
					}

					const additionalData = await getOAuthState();

					if (ctx.path.startsWith('/callback/')) {
						let canSudo = true;

						const container = await db.query.containersTable.findFirst({
							where: {
								user_id: session.userId
							}
						});

						if (additionalData?.sudo && container) {
							const suspended = await isContainerSuspended(container);

							canSudo = !suspended;
						}

						return {
							data: {
								invite_code: additionalData?.invite_code,
								sudo: (canSudo && additionalData?.sudo) || false
							}
						};
					}
				}
			}
		}
	},
	hooks: {
		after: createAuthMiddleware(async (ctx) => {
			switch (true) {
				// every dashboard page load resolves the session here, so it doubles as web DAU
				case ctx.path === '/get-session': {
					const userId = (ctx.context.session ?? ctx.context.newSession)?.user?.id;
					if (userId) recordWebVisit(userId);
					break;
				}
				case ctx.path.startsWith('/callback/'): {
					if (!ctx.context.newSession) {
						break;
					}

					if (!ctx.request) {
						break;
					}

					const accounts = await ctx.context.internalAdapter.findAccountByUserId(
						ctx.context.newSession.user.id
					);

					const hca = accounts.find((account) => account.providerId === 'hackclub');

					if (!hca) {
						break;
					}

					const fetchUserInfoResponse = await fetch('https://auth.hackclub.com/oauth/userinfo', {
						headers: {
							Authorization: `Bearer ${hca.accessToken}`
						}
					});

					if (!fetchUserInfoResponse.ok) {
						console.error('Failed to fetch user info from Hack Club OAuth provider.');
						break;
					}

					const userInfo = (await fetchUserInfoResponse.json()) as {
						slack_id: string;
						verification_status: 'verified' | 'pending' | 'ineligible' | 'needs_submission';
					};

					await ctx.context.internalAdapter.updateUser(ctx.context.newSession.user.id, {
						slack_id: userInfo.slack_id,
						verification_status: userInfo.verification_status
					});

					const container = await db.query.containersTable.findFirst({
						where: {
							sub: hca.accountId
						}
					});

					if (container) {
						await db
							.update(schema.containersTable)
							.set({
								user_id: ctx.context.newSession.user.id,
								sub: null
							})
							.where(eq(schema.containersTable.id, container.id));
					}

					const applications = await db.query.applicationsTable.findMany({
						where: {
							sub: hca.accountId
						}
					});

					for (const application of applications) {
						await db
							.update(schema.applicationsTable)
							.set({
								user_id: ctx.context.newSession.user.id,
								sub: null,
								email: null
							})
							.where(eq(schema.applicationsTable.id, application.id));
					}

					const reviewerApplications = await db.query.applicationsTable.findMany({
						where: {
							reviewed_by: ctx.context.newSession.user.email
						}
					});

					for (const application of reviewerApplications) {
						await db
							.update(schema.applicationsTable)
							.set({
								reviewed_by: ctx.context.newSession.user.id
							})
							.where(eq(schema.applicationsTable.id, application.id));
					}

					break;
				}
			}
		})
	}
});

export type Auth = typeof auth;

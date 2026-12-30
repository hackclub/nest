import { z } from 'zod';
import { appOrigins, auth } from '@/modules/auth';
import { callAuthApi, dispatchAuth } from '@/modules/auth/dispatch';
import { flattenPerms, groupPerms, oauthScopes, perms } from '@/modules/auth/permissions';
import { authedProcedure, publicProcedure, router } from '@/modules/trpc';

type OAuthClient = Awaited<ReturnType<typeof auth.api.getOAuthClientPublicPrelogin>>;

const keyName = z.string().trim().min(1).max(32);

const oauthClientInput = z.object({
	name: z.string().trim().min(1).max(100),
	redirectUris: z.array(z.string()).min(1),
	scopes: z.array(oauthScopes).min(1),
	uri: z.url({ protocol: /^https?$/ }).optional()
});

// Refresh tokens need both the offline_access scope and the grant
const grantTypes = (scopes: z.infer<typeof oauthScopes>[]) =>
	scopes.includes('offline_access')
		? (['authorization_code', 'refresh_token'] as const)
		: (['authorization_code'] as const);

const apiKeysRouter = router({
	list: authedProcedure.query(async ({ ctx }) => {
		const { apiKeys } = await callAuthApi(() => auth.api.listApiKeys({ headers: ctx.headers }));
		return apiKeys.map((key) => ({ ...key, permissions: flattenPerms(key.permissions) }));
	}),
	// Permissions are server-only in better-auth: it rejects them if we pass the request's headers,
	// so create and update pass the already authenticated user's id instead
	create: authedProcedure
		.input(
			z.object({
				name: keyName,
				permissions: z.array(perms).min(1),
				expiresInDays: z.int().min(1).max(365).optional()
			})
		)
		// The only time the full key is returned
		.mutation(async ({ ctx, input }) => {
			const key = await callAuthApi(() =>
				auth.api.createApiKey({
					body: {
						userId: ctx.user.id,
						name: input.name,
						permissions: groupPerms(input.permissions),
						expiresIn: input.expiresInDays && input.expiresInDays * 24 * 60 * 60
					}
				})
			);
			return { ...key, permissions: flattenPerms(key.permissions) };
		}),
	update: authedProcedure
		.input(
			z.object({
				keyId: z.string(),
				name: keyName.optional(),
				enabled: z.boolean().optional(),
				permissions: z.array(perms).min(1).optional()
			})
		)
		.mutation(async ({ ctx, input }) => {
			const key = await callAuthApi(() =>
				auth.api.updateApiKey({
					body: {
						userId: ctx.user.id,
						keyId: input.keyId,
						name: input.name,
						enabled: input.enabled,
						permissions: input.permissions && groupPerms(input.permissions)
					}
				})
			);
			return { ...key, permissions: flattenPerms(key.permissions) };
		}),
	delete: authedProcedure
		.input(z.object({ keyId: z.string() }))
		.mutation(({ ctx, input }) =>
			dispatchAuth<{ success: boolean }>(ctx, '/api-key/delete', { keyId: input.keyId })
		)
});

const oauthClientsRouter = router({
	list: authedProcedure.query(
		async ({ ctx }) =>
			(await callAuthApi(() => auth.api.getOAuthClients({ headers: ctx.headers }))) ?? []
	),
	// The secret is only returned here and by rotateSecret
	create: authedProcedure
		.input(
			oauthClientInput.extend({
				// Public clients (SPAs, native apps) can't keep a secret, so they don't get one
				public: z.boolean().default(false),
				applicationType: z.enum(['web', 'native']).default('web')
			})
		)
		.mutation(({ ctx, input }) =>
			// /oauth2/create-client only links the default resource (mcp), and tokens for the public
			// api need a link too. Setting resources is only possible through the server-only endpoint
			callAuthApi(() =>
				auth.api.adminCreateOAuthClient({
					headers: ctx.headers,
					body: {
						client_name: input.name,
						client_uri: input.uri,
						redirect_uris: input.redirectUris,
						scope: input.scopes.join(' '),
						grant_types: [...grantTypes(input.scopes)],
						application_type: input.applicationType,
						token_endpoint_auth_method: input.public ? 'none' : 'client_secret_basic',
						resources: appOrigins.map((origin) => `${origin}/api/public`)
					}
				})
			)
		),
	update: authedProcedure
		.input(
			oauthClientInput.partial().extend({
				clientId: z.string(),
				// Empty removes it
				uri: oauthClientInput.shape.uri.or(z.literal(''))
			})
		)
		.mutation(({ ctx, input }) =>
			dispatchAuth<OAuthClient>(ctx, '/oauth2/update-client', {
				client_id: input.clientId,
				update: {
					client_name: input.name,
					client_uri: input.uri,
					redirect_uris: input.redirectUris,
					scope: input.scopes?.join(' '),
					grant_types: input.scopes && grantTypes(input.scopes)
				}
			})
		),
	rotateSecret: authedProcedure
		.input(z.object({ clientId: z.string() }))
		.mutation(({ ctx, input }) =>
			dispatchAuth<OAuthClient>(ctx, '/oauth2/client/rotate-secret', { client_id: input.clientId })
		),
	delete: authedProcedure
		.input(z.object({ clientId: z.string() }))
		.mutation(async ({ ctx, input }) => {
			await dispatchAuth<null>(ctx, '/oauth2/delete-client', { client_id: input.clientId });
		})
});

const authRouter = router({
	apiKeys: apiKeysRouter,
	oauthClients: oauthClientsRouter,
	// Already resolved by authMiddleware
	getSession: publicProcedure.query(({ ctx }) => {
		if (!ctx.session || !ctx.user) return null;
		return { session: ctx.session, user: ctx.user };
	}),
	signIn: publicProcedure
		.input(
			z.object({
				callbackURL: z.string(),
				errorCallbackURL: z.string().optional(),
				sudo: z.boolean().optional(),
				inviteCode: z.string().nullish(),
				oauthQuery: z.string().optional()
			})
		)
		.mutation(async ({ ctx, input }) => {
			const { url } = await dispatchAuth<{ url: string }>(ctx, '/sign-in/social', {
				provider: 'hackclub',
				callbackURL: input.callbackURL,
				errorCallbackURL: input.errorCallbackURL,
				additionalData: { sudo: input.sudo, invite_code: input.inviteCode },
				oauth_query: input.oauthQuery,
				disableRedirect: true
			});
			return { url };
		}),
	updateUser: authedProcedure
		.input(z.object({ theme: z.string() }))
		.mutation(({ ctx, input }) => dispatchAuth<{ status: boolean }>(ctx, '/update-user', input)),
	oauthClient: publicProcedure
		.input(z.object({ clientId: z.string(), oauthQuery: z.string() }))
		.query(({ ctx, input }) =>
			dispatchAuth<OAuthClient | null>(ctx, '/oauth2/public-client-prelogin', {
				client_id: input.clientId,
				oauth_query: input.oauthQuery
			})
		),
	consent: authedProcedure
		.input(z.object({ accept: z.boolean(), oauthQuery: z.string() }))
		.mutation(async ({ ctx, input }) => {
			const { url } = await dispatchAuth<{ url: string }>(ctx, '/oauth2/consent', {
				accept: input.accept,
				oauth_query: input.oauthQuery
			});
			return { url };
		})
});

export default authRouter;

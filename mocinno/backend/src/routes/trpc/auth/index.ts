import { z } from 'zod';
import type { auth } from '@/modules/auth';
import { dispatchAuth } from '@/modules/auth/dispatch';
import { authedProcedure, publicProcedure, router } from '@/modules/trpc';

type OAuthClient = Awaited<ReturnType<typeof auth.api.getOAuthClientPublicPrelogin>>;

const authRouter = router({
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

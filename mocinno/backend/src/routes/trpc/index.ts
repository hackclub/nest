import * as dbHelpers from '@/db-helpers';
import { authedProcedure, router } from '@/modules/trpc';
import adminRouter from './admin';
import applicationRouter from './application';
import authRouter from './auth';
import publicRouter from './public';
import userRouter from './user';

export const appRouter = router({
	isAdmin: authedProcedure.query(async ({ ctx }) => {
		return dbHelpers.isAdmin(ctx.user.email);
	}),
	isViewer: authedProcedure.query(async ({ ctx }) => {
		return dbHelpers.isViewer(ctx.user.email);
	}),
	isReviewer: authedProcedure.query(async ({ ctx }) => {
		return dbHelpers.isReviewer(ctx.user.email);
	}),
	isSuperadmin: authedProcedure.query(async ({ ctx }) => {
		return dbHelpers.isSuperadmin(ctx.user.email);
	}),
	auth: authRouter,
	user: userRouter,
	admin: adminRouter,
	application: applicationRouter,
	public: publicRouter
});

export type AppRouter = typeof appRouter;

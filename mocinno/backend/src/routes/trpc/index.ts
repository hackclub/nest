import { router } from '@/modules/trpc';
import { authedProcedure } from '@/modules/trpc';
import * as dbHelpers from '@/db-helpers';

import authRouter from './auth';
import userRouter from './user';
import adminRouter from './admin';
import applicationRouter from './application';
import publicRouter from './public';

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

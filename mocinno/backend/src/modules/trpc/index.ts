import { initTRPC, TRPCError } from '@trpc/server';
import superjson from 'superjson';
import * as dbHelpers from '@/db-helpers';
import type { Auth } from '@/modules/auth';

interface TRPCContext {
	session: Auth['$Infer']['Session']['session'] | null;
	user: Auth['$Infer']['Session']['user'] | null;
	headers: Headers;
	resHeaders: Headers;
	url: string;
}

/**
 * Initialization of tRPC backend
 * Should be done only once per backend!
 */
const t = initTRPC.context<TRPCContext>().create({
	transformer: superjson,
	errorFormatter(opts) {
		const { shape, error } = opts;
		return {
			...shape,
			data: {
				...shape.data,
				stack: error.cause
			}
		};
	}
});

/**
 * Export reusable router and procedure helpers
 * that can be used throughout the router
 */
export const router = t.router;
export const publicProcedure = t.procedure;

export const authedProcedure = publicProcedure.use(async (opts) => {
	const { ctx } = opts;

	if (!ctx.session || !ctx.user) {
		throw new TRPCError({
			code: 'UNAUTHORIZED',
			message: 'You must be logged in to access this resource.'
		});
	}

	return opts.next({
		ctx: {
			...ctx,
			user: ctx.user,
			session: ctx.session
		}
	});
});

export const viewerProcedure = authedProcedure.use(async (opts) => {
	const { ctx } = opts;

	if (!dbHelpers.isViewer(ctx.user.email)) {
		throw new TRPCError({
			code: 'FORBIDDEN',
			message: 'You must be a viewer to access this resource.'
		});
	}

	return opts.next({
		ctx
	});
});

export const reviewerProcedure = authedProcedure.use(async (opts) => {
	const { ctx } = opts;

	if (!dbHelpers.isReviewer(ctx.user.email)) {
		throw new TRPCError({
			code: 'FORBIDDEN',
			message: 'You must be a reviewer to access this resource.'
		});
	}

	return opts.next({
		ctx
	});
});

export const superadminProcedure = authedProcedure.use(async (opts) => {
	const { ctx } = opts;

	if (!dbHelpers.isSuperadmin(ctx.user.email)) {
		throw new TRPCError({
			code: 'FORBIDDEN',
			message: 'You must be a superadmin to access this resource.'
		});
	}

	return opts.next({
		ctx
	});
});

export const adminProcedure = authedProcedure.use(async (opts) => {
	const { ctx } = opts;

	if (!dbHelpers.isAdmin(ctx.user.email)) {
		throw new TRPCError({
			code: 'FORBIDDEN',
			message: 'You must be an admin to access this resource.'
		});
	}

	return opts.next({
		ctx
	});
});

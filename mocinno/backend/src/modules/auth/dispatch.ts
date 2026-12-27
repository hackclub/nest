import { TRPCError } from '@trpc/server';
import { auth } from '@/modules/auth';

interface DispatchContext {
	headers: Headers;
	resHeaders: Headers;
	url: string;
}

const statusToCode: Record<number, TRPCError['code']> = {
	400: 'BAD_REQUEST',
	401: 'UNAUTHORIZED',
	403: 'FORBIDDEN',
	404: 'NOT_FOUND',
	409: 'CONFLICT',
	422: 'UNPROCESSABLE_CONTENT',
	429: 'TOO_MANY_REQUESTS'
};

/**
 * POSTs to a better-auth endpoint from inside a tRPC procedure.
 *
 * This goes through auth.handler rather than auth.api on purpose: the origin, callback url and
 * rate limit checks live in better-auth's router, so calling auth.api directly skips them.
 */
export async function dispatchAuth<T>(
	ctx: DispatchContext,
	path: `/${string}`,
	body: Record<string, unknown>
): Promise<T> {
	const headers = new Headers(ctx.headers);
	// These describe the tRPC request's body, not the one we're sending
	headers.delete('content-length');
	headers.delete('content-encoding');
	headers.delete('transfer-encoding');
	headers.set('content-type', 'application/json');
	headers.set('accept', 'application/json');

	const response = await auth.handler(
		new Request(new URL(`/api/auth${path}`, ctx.url).toString(), {
			method: 'POST',
			headers,
			body: JSON.stringify(body)
		})
	);

	for (const cookie of response.headers.getSetCookie()) {
		ctx.resHeaders.append('set-cookie', cookie);
	}

	const data = await response.json().catch(() => null);

	if (!response.ok) {
		const error = data as { message?: string; error_description?: string } | null;
		throw new TRPCError({
			code: statusToCode[response.status] ?? 'INTERNAL_SERVER_ERROR',
			message: error?.message ?? error?.error_description ?? 'Authentication request failed'
		});
	}

	return data as T;
}

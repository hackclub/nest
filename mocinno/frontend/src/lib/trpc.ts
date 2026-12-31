import type { AppRouter } from '@mocinno/backend/trpc';
import {
	createTRPCClient,
	httpBatchLink,
	httpSubscriptionLink,
	routerType,
	splitLink
} from '@trpc/client';
import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server';
import superjson from 'superjson';

export type RouterInput = inferRouterInputs<AppRouter>;
export type RouterOutput = inferRouterOutputs<AppRouter>;

const trpc = createTRPCClient({
	router: routerType<AppRouter>(),
	links: [
		splitLink({
			condition: (op) => op.type === 'subscription',
			true: httpSubscriptionLink({
				url: `/api/trpc`,
				transformer: superjson
			}),
			false: httpBatchLink({
				url: `/api/trpc`,
				transformer: superjson
			})
		})
	]
});

export default trpc;

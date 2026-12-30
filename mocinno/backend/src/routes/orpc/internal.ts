import type { Context } from 'hono';
import { openapi } from '@orpc/openapi';
import { os } from '@orpc/server';
import { z } from 'zod';
import { denyForward, localOnly } from '@/middleware';
import {
	getContainerIP,
	getContainerStatus,
	isContainerSuspended,
	pveFetch,
	waitForTask
} from '@/pve-utils';
import * as db from '@/db-helpers';
import * as files from '@/files';
import { SHARDS, userHostnames } from '@/utils';
import { NEST_ROLE, SATELLITE_SYNC_TOKEN } from '@/env';
import {
	applySatelliteSync,
	bearerMatches,
	satelliteNodesForAuth,
	syncPayloadSchema,
	UnconfirmedEmptySyncError
} from '@/satellite-sync';
import { recordSshFailure, recordSshLogin, sshEventSchema } from '@/ssh-activity';
import type { NodeLXCStatusStart } from '@/types/pve';

// Satellites serve these too, so don't use the base from @/modules/orpc: it loads better-auth,
// which only main is configured for
const base = os.$context<{ hono: Context }>().errors({
	FORBIDDEN: { message: 'Forbidden.' },
	NOT_FOUND: { message: 'Not found' }
});

// Checked in the procedure instead of by path in hono, so a difference in how hono and orpc
// match paths can't skip it
const requireLocal = base.middleware(async ({ context, errors, next }) => {
	let allowed = false;
	await localOnly(context.hono, async () => {
		await denyForward(context.hono, async () => {
			allowed = true;
		});
	});
	if (!allowed) throw errors.FORBIDDEN();
	return next();
});

const requireMain = base.middleware(async ({ context, errors, next }) => {
	if (NEST_ROLE !== 'main') throw errors.NOT_FOUND();

	const nodes = satelliteNodesForAuth(context.hono.req.header('Authorization'));
	if (!nodes) throw errors.FORBIDDEN();
	return next({ context: { nodes } });
});

const requireSatellite = base.middleware(async ({ context, errors, next }) => {
	if (NEST_ROLE !== 'satellite') throw errors.NOT_FOUND();

	if (!bearerMatches(context.hono.req.header('Authorization'), SATELLITE_SYNC_TOKEN)) {
		throw errors.FORBIDDEN();
	}
	return next();
});

const successOutput = z.object({ success: z.literal(true) });

const router = base
	.meta(openapi.prefix('/internal'))
	.meta(
		openapi({
			tags: ['Internal Use'],
			spec: (current) => ({
				...current
			})
		})
	)
	.router({
		config: base
			.use(requireLocal)
			.meta(openapi({ method: 'POST', path: '/config' }))
			.input(z.object({ username: z.string().nullish() }))
			.output(
				z.object({
					// Empty when there's nothing to connect to
					config: z
						.object({
							backend: z.literal('sshproxy'),
							sshproxy: z.object({
								server: z.string(),
								port: z.number(),
								usernamePassThrough: z.boolean(),
								username: z.string(),
								privateKey: z.string()
							})
						})
						.partial()
				})
			)
			.handler(async ({ input: { username } }) => {
				if (!username) return { config: {} };

				const user = await db.findContainerByUsername(username);
				if (!user || !user.vmid) return { config: {} };

				if (await isContainerSuspended(user)) return { config: {} };

				let ip = await getContainerIP(user, user.ip);
				const statusRes = await getContainerStatus(user);

				if (statusRes?.status !== 'running') {
					try {
						const result = await pveFetch<{ data: NodeLXCStatusStart }>(
							`/nodes/${user.node}/lxc/${user.vmid}/status/start`,
							'POST'
						);

						await waitForTask(user.node, result.data);
						await new Promise((r) => setTimeout(r, 3000));

						ip = await getContainerIP(user, null);
					} catch {
						return { config: {} };
					}
				}

				if (!ip) return { config: {} };

				return {
					config: {
						backend: 'sshproxy' as const,
						sshproxy: {
							server: ip,
							port: 22,
							usernamePassThrough: false,
							username: 'root',
							privateKey: files.BASTION_PROXY_PRIV_KEY
						}
					}
				};
			}),

		// Whoever terminates tls only looks at the status
		tlsAsk: base
			.meta(openapi({ method: 'GET', path: '/tls-ask' }))
			.errors({ BAD_REQUEST: { message: 'Invalid domain' } })
			.input(z.object({ domain: z.string().min(1) }))
			.output(z.string())
			.handler(async ({ input: { domain }, errors }) => {
				if (domain === 'dashboard.hackclub.app') return 'OK';

				if (domain.endsWith('.hackclub.app')) {
					const parts = domain.replace('.hackclub.app', '').split('.');
					if (parts.length > 1 && SHARDS.includes(parts[parts.length - 1]!)) parts.pop();
					const username = parts[parts.length - 1];

					if (!username) throw errors.BAD_REQUEST();
					if (!(await db.findContainerByUsername(username))) throw errors.NOT_FOUND();
					if (userHostnames(username).includes(domain)) return 'OK';
				} else if (process.env.APP_DOMAIN && domain === process.env.APP_DOMAIN) {
					return 'OK';
				}

				if (!(await db.getDomainByName(domain))) throw errors.NOT_FOUND();
				return 'OK';
			}),

		sync: base
			.use(requireSatellite)
			.meta(openapi({ method: 'POST', path: '/sync' }))
			.errors({ CONFLICT: {} })
			.input(syncPayloadSchema)
			.output(successOutput)
			.handler(async ({ input, errors }) => {
				try {
					await applySatelliteSync(input);
				} catch (err) {
					if (!(err instanceof UnconfirmedEmptySyncError)) throw err;
					console.error('[satellite-sync]', err.message);
					throw errors.CONFLICT({ message: err.message });
				}
				return { success: true as const };
			}),

		sshEvent: base
			.use(requireMain)
			.meta(openapi({ method: 'POST', path: '/ssh-event' }))
			.input(sshEventSchema)
			.output(successOutput)
			.handler(async ({ input: event, context: { nodes }, errors }) => {
				if (event.kind === 'failure') {
					await recordSshFailure(event.reason, event.at);
					return { success: true as const };
				}

				const container = await db.findContainerById(event.containerId);
				if (!container?.node || !nodes.includes(container.node)) throw errors.FORBIDDEN();

				await recordSshLogin(container.id, event.at);
				return { success: true as const };
			})
	});

export default router;

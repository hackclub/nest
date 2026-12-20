import { createMcpHonoApp } from '@modelcontextprotocol/hono';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { appOriginForRequest, appOrigins, auth } from '@/modules/auth';
import { db } from '@/db';
import * as dbHelpers from '@/db-helpers';
import { z } from 'zod';
import type { Context } from 'hono';
import {
	createDpopReplayStore,
	isInsufficientScopeError,
	requestToResourceInput,
	verifyAccessTokenRequest,
	type VerifyAccessTokenRequestOptions
} from 'better-auth/oauth2';
import type { JWTPayload } from 'better-auth';
import { createResourceServerChallenge } from '@better-auth/oauth-provider';
import type { HeadersInit } from 'bun';
import {
	getContainerBackups,
	getContainerIP,
	getContainerStatus,
	isContainerSuspended,
	getSuspensionMessage,
	pveFetch,
	waitForTask
} from '@/pve-utils';
import type { NodeLXCStatusReboot, NodeLXCStatusStart, NodeLXCStatusStop } from '@/types/pve';
import { checkDNSVerification, isWhitelisted } from '@/utils';
import { scheduleSatelliteSync } from '@/satellite-sync';

const domainString = z.stringFormat('domain', z.regexes.domain);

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

const handler = createMcpHandler(() => {
	const server = new McpServer({
		name: 'nest',
		version: '1.0.0'
	});
	server.registerTool(
		'container-info',
		{
			title: 'Container Info',
			description: 'Get container information for the authenticated user'
		},
		async (ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id }
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			const status = await getContainerStatus(container);

			const suspended = await isContainerSuspended(container);

			return {
				content: [
					{
						type: 'text',
						text: JSON.stringify({ ...container, status, suspended })
					}
				]
			};
		}
	);
	server.registerTool(
		'domains-info',
		{
			title: 'Domains Info',
			description: 'Get domains for the associated container of the authenticated user'
		},
		async (ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id },
				with: {
					domains: true
				}
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			return {
				content: [
					{
						type: 'text',
						text: JSON.stringify(container.domains)
					}
				]
			};
		}
	);
	server.registerTool(
		'backup-info',
		{
			title: 'Backup Info',
			description: 'Get backup information for the associated container of the authenticated user'
		},
		async (ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id }
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			return {
				content: [
					{
						type: 'text',
						text: JSON.stringify(await getContainerBackups(container))
					}
				]
			};
		}
	);
	server.registerTool(
		'container-start',
		{
			title: 'Container Start',
			description: 'Start the container for the authenticated user'
		},
		async (ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id }
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			const suspension = await getSuspensionMessage(container);
			if (suspension) {
				return {
					content: [
						{
							type: 'text',
							text: suspension
						}
					]
				};
			}

			const result = await pveFetch<{ data: NodeLXCStatusStart }>(
				`/nodes/${container.node}/lxc/${container.vmid}/status/start`,
				'POST'
			);
			await waitForTask(container.node, result.data);

			return {
				content: [
					{
						type: 'text',
						text: 'Container started'
					}
				]
			};
		}
	);
	server.registerTool(
		'container-stop',
		{
			title: 'Container Stop',
			description: 'Stop the container for the authenticated user'
		},
		async (ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id }
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			const suspension = await getSuspensionMessage(container);
			if (suspension) {
				return {
					content: [
						{
							type: 'text',
							text: suspension
						}
					]
				};
			}

			const result = await pveFetch<{ data: NodeLXCStatusStop }>(
				`/nodes/${container.node}/lxc/${container.vmid}/status/stop`,
				'POST'
			);
			await waitForTask(container.node, result.data);

			return {
				content: [
					{
						type: 'text',
						text: 'Container stopped'
					}
				]
			};
		}
	);
	server.registerTool(
		'container-reboot',
		{
			title: 'Container Reboot',
			description: 'Reboot the container for the authenticated user'
		},
		async (ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id }
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			const suspension = await getSuspensionMessage(container);
			if (suspension) {
				return {
					content: [
						{
							type: 'text',
							text: suspension
						}
					]
				};
			}

			const result = await pveFetch<{ data: NodeLXCStatusReboot }>(
				`/nodes/${container.node}/lxc/${container.vmid}/status/reboot`,
				'POST'
			);
			await waitForTask(container.node, result.data);

			return {
				content: [
					{
						type: 'text',
						text: 'Container rebooted'
					}
				]
			};
		}
	);
	server.registerTool(
		'domains-add',
		{
			title: 'Domains Add',
			description: 'Add a domain to the associated container of the authenticated user',
			inputSchema: z.object({
				domain: domainString.trim().toLowerCase(),
				proxy: z.uint32().max(65535).optional().default(80)
			})
		},
		async ({ domain, proxy }, ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id }
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			const suspension = await getSuspensionMessage(container);
			if (suspension) {
				return {
					content: [
						{
							type: 'text',
							text: suspension
						}
					]
				};
			}

			if (await dbHelpers.domainExists(domain)) {
				return {
					content: [
						{
							type: 'text',
							text: 'Domain already exists.'
						}
					]
				};
			}

			const ip = await getContainerIP(container, container.ip);

			if (!ip) {
				return {
					content: [
						{
							type: 'text',
							text: 'Could not get container IP'
						}
					]
				};
			}

			const whitelisted = isWhitelisted(domain, container.username);

			if (!whitelisted) {
				const userDomains = await dbHelpers.getDomainsForUser(container.id);
				const isSubOfOwned = userDomains.some((d) => domain.endsWith('.' + d.domain));

				if (!isSubOfOwned) {
					const verified = await checkDNSVerification(domain, container.username);
					if (!verified) {
						return {
							content: [
								{
									type: 'text',
									text: `Domain not verified. Either add a TXT record "${domain}" → "domain-verification=${container.username}" or set a CNAME to "${container.username}.hackclub.app". Then try again.`
								}
							]
						};
					}
				}
			}

			await dbHelpers.addDomain({
				containerId: container.id,
				domain: domain,
				proxy: proxy
			});
			scheduleSatelliteSync();

			return {
				content: [
					{
						type: 'text',
						text: `Domain added: ${domain}, proxy: ${proxy}`
					}
				]
			};
		}
	);
	server.registerTool(
		'domains-remove',
		{
			title: 'Domains Remove',
			description: 'Remove a domain from the associated container of the authenticated user',
			inputSchema: z.object({
				domain: domainString.trim().toLowerCase()
			})
		},
		async ({ domain }, ctx) => {
			const user = (ctx.http!.authInfo as
				| {
						extra: Record<string, unknown> & { user: typeof auth.$Infer.Session.user };
				  }
				| undefined)!.extra.user!;

			const container = await db.query.containersTable.findFirst({
				where: { user_id: user.id },
				with: {
					domains: true
				}
			});

			if (!container) {
				return {
					content: [
						{
							type: 'text',
							text: 'No container found for the user.'
						}
					]
				};
			}

			const suspension = await getSuspensionMessage(container);
			if (suspension) {
				return {
					content: [
						{
							type: 'text',
							text: suspension
						}
					]
				};
			}

			if (!container.domains.some((d) => d.domain === domain)) {
				return {
					content: [
						{
							type: 'text',
							text: 'Domain not found for this container.'
						}
					]
				};
			}

			await dbHelpers.removeDomain(container.id, domain);
			scheduleSatelliteSync();

			return {
				content: [
					{
						type: 'text',
						text: `Domain removed: ${domain}`
					}
				]
			};
		}
	);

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

		let user: typeof auth.$Infer.Session.user | null = null;

		try {
			user = (await internalAdapter.findUserById(accessTokenClaims.sub as string)) as
				typeof auth.$Infer.Session.user | null;
		} catch (error) {
			console.error('Error fetching user:', error);
			return toChallengeResponse(error, resource);
		}

		if (!user) {
			return toChallengeResponse(new Error('User not found'), resource);
		}

		try {
			return await handler.fetch(c.req.raw, {
				parsedBody: c.get('parsedBody'),
				authInfo: {
					token: accessTokenClaims.jti!,
					clientId: accessTokenClaims.client_id as string,
					scopes: (accessTokenClaims.scope as string).split(' '),
					extra: {
						user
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

import { mcp } from '@orpc/mcp';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';
import * as dbHelpers from '@/db-helpers';
import { auth } from '@/modules/orpc';
import { messageOutput, withActiveContainer, withContainer } from '@/modules/orpc/container';
import { getContainerIP } from '@/pve-utils';
import { scheduleSatelliteSync } from '@/satellite-sync';
import { checkDNSVerification, isWhitelisted } from '@/utils';
import { domainSelectSchema } from '@/db/schema';

const tags = ['Domains'];

const domainInput = z.stringFormat('domain', z.regexes.domain).trim().toLowerCase();

export default {
	list: withContainer
		.meta(
			auth({ requiredPerm: ['domains:read'] }),
			openapi({ method: 'GET', path: '/domains', summary: 'List your domains', tags }),
			mcp.tool({
				name: 'domains-info',
				title: 'Domains Info',
				description: 'Get domains for the associated container of the authenticated user'
			})
		)
		.output(domainSelectSchema.array())
		.handler(({ context }) => context.domains),
	add: withActiveContainer
		.meta(
			auth({ requiredPerm: ['domains:write'] }),
			openapi({
				method: 'POST',
				path: '/domains',
				summary: 'Add a domain',
				successStatus: 201,
				tags
			}),
			mcp.tool({
				name: 'domains-add',
				title: 'Domains Add',
				description:
					'Add a domain to the associated container of the authenticated user. <username>.hackclub.app and any subdomain of it are free and need no DNS setup, where <username> is the username from container-info. Other domains must first be verified with a DNS record, unless they are a subdomain of a domain already added to the container.'
			})
		)
		.errors({
			CONFLICT: { message: 'Domain already exists.' },
			SERVICE_UNAVAILABLE: { message: 'Could not get container IP' },
			PRECONDITION_FAILED: { message: 'Domain not verified.' }
		})
		.input(
			z.object({
				domain: domainInput,
				proxy: z.uint32().max(65535).optional().default(80)
			})
		)
		.output(messageOutput)
		.handler(async ({ input: { domain, proxy }, context: { container, domains }, errors }) => {
			if (await dbHelpers.domainExists(domain)) throw errors.CONFLICT();

			const ip = await getContainerIP(container, container.ip);
			if (!ip) throw errors.SERVICE_UNAVAILABLE();

			const trusted =
				isWhitelisted(domain, container.username) ||
				domains.some((d) => domain.endsWith('.' + d.domain));

			if (!trusted && !(await checkDNSVerification(domain, container.username))) {
				throw errors.PRECONDITION_FAILED({
					message: `Domain not verified. Either add a TXT record "${domain}" → "domain-verification=${container.username}" or set a CNAME to "${container.username}.hackclub.app". Then try again.`
				});
			}

			await dbHelpers.addDomain({ containerId: container.id, domain, proxy });
			scheduleSatelliteSync();

			return { message: `Domain added: ${domain}, proxy: ${proxy}` };
		}),
	remove: withActiveContainer
		.meta(
			auth({ requiredPerm: ['domains:write'] }),
			openapi({ method: 'DELETE', path: '/domains/{domain}', summary: 'Remove a domain', tags }),
			mcp.tool({
				name: 'domains-remove',
				title: 'Domains Remove',
				description: 'Remove a domain from the associated container of the authenticated user'
			})
		)
		.input(z.object({ domain: domainInput }))
		.output(messageOutput)
		.handler(async ({ input: { domain }, context: { container, domains }, errors }) => {
			if (!domains.some((d) => d.domain === domain)) {
				throw errors.NOT_FOUND({ message: 'Domain not found for this container.' });
			}

			await dbHelpers.removeDomain(container.id, domain);
			scheduleSatelliteSync();

			return { message: `Domain removed: ${domain}` };
		})
};

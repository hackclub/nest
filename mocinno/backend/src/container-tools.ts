import { z } from 'zod';
import type { Container } from './db/schema';
import * as db from './db-helpers';
import { getContainerBackups, getContainerIP, isContainerSuspended } from './pve-utils';
import { checkDNSVerification, isWhitelisted } from './utils';
import { scheduleSatelliteSync } from './satellite-sync';

const domain = z.stringFormat('domain', z.regexes.domain).trim().toLowerCase();
export const addArgs = z.strictObject({ domain, proxy: z.uint32().max(65535).optional().default(80) });
export const removeArgs = z.strictObject({ domain });
export const toolRequest = z.discriminatedUnion('name', [
	z.strictObject({ name: z.literal('domains-add'), args: addArgs }),
	z.strictObject({ name: z.literal('domains-remove'), args: removeArgs }),
	z.strictObject({ name: z.literal('domains-info'), args: z.strictObject({}) }),
	z.strictObject({ name: z.literal('backup-info'), args: z.strictObject({}) })
]);

export async function runTool(container: Container, request: z.infer<typeof toolRequest>) {
	if (await isContainerSuspended(container)) return { error: 'Your container is suspended. Contact an admin.' };
	if (request.name === 'backup-info') return { data: await getContainerBackups(container) };
	if (request.name === 'domains-info') return { data: await db.getDomainsForUser(container.id) };

	const { domain } = request.args;
	if (request.name === 'domains-remove') {
		const domains = await db.getDomainsForUser(container.id);
		if (!domains.some((d) => d.domain === domain)) return { error: 'Domain not found for this container.' };
		await db.removeDomain(container.id, domain);
		scheduleSatelliteSync();
		return { data: `Domain removed: ${domain}` };
	}

	const { proxy } = request.args;
	if (await db.domainExists(domain)) return { error: 'Domain already exists.' };
	if (!(await getContainerIP(container, container.ip))) return { error: 'Could not get container IP' };
	if (!isWhitelisted(domain, container.username)) {
		const domains = await db.getDomainsForUser(container.id);
		if (!domains.some((d) => domain.endsWith('.' + d.domain)) &&
			!(await checkDNSVerification(domain, container.username))) {
			return {
				error: `Domain not verified. Either add a TXT record "${domain}" → "domain-verification=${container.username}" or set a CNAME to "${container.username}.hackclub.app". Then try again.`
			};
		}
	}
	await db.addDomain({ containerId: container.id, domain, proxy });
	scheduleSatelliteSync();
	return { data: `Domain added: ${domain}, proxy: ${proxy}` };
}

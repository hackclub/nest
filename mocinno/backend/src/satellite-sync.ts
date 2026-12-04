import { inArray, notInArray, sql } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { db, schema } from '@/db';
import { CONFIG } from '@/files';
import { pveFetch } from '@/pve-utils';
import type { NodeLXC } from '@/types/pve';

const SYNC_TIMEOUT_MS = 10_000;

const { containersTable: containers, domainsTable: domains } = schema;

export const syncPayloadSchema = z.object({
	containers: z.array(
		z.object({
			id: z.int(),
			username: z.string(),
			ssh_keys: z.array(z.string()),
			vmid: z.int().nullable(),
			ip: z.string().nullable(),
			ipv6: z.string().nullable(),
			node: z.string().nullable()
		})
	),
	domains: z.array(
		z.object({
			id: z.int(),
			container_id: z.int(),
			domain: z.string(),
			proxy: z.int()
		})
	),
	confirmed_empty: z.boolean().optional()
});

type SyncPayload = z.infer<typeof syncPayloadSchema>;

export function bearerMatches(header: string | undefined, token: string) {
	const given = Buffer.from(header ?? '');
	const expected = Buffer.from(`Bearer ${token}`);
	return given.length === expected.length && timingSafeEqual(given, expected);
}

export function satelliteNodesForAuth(header: string | undefined) {
	const nodesByToken = new Map<string, string[]>();
	for (const server of CONFIG.servers) {
		if (!server.satellite) continue;
		const nodes = nodesByToken.get(server.satellite.token) ?? [];
		nodes.push(server.node);
		nodesByToken.set(server.satellite.token, nodes);
	}

	for (const [token, nodes] of nodesByToken) {
		if (bearerMatches(header, token)) return nodes;
	}
	return null;
}

async function buildPayload(nodes: string[]): Promise<SyncPayload> {
	const containerRows = await db
		.select({
			id: containers.id,
			username: containers.username,
			ssh_keys: containers.ssh_keys,
			vmid: containers.vmid,
			ip: containers.ip,
			ipv6: containers.ipv6,
			node: containers.node
		})
		.from(containers)
		.where(inArray(containers.node, nodes));

	const domainRows =
		containerRows.length === 0
			? []
			: await db
					.select({
						id: domains.id,
						container_id: domains.container_id,
						domain: domains.domain,
						proxy: domains.proxy
					})
					.from(domains)
					.where(
						inArray(
							domains.container_id,
							containerRows.map((c) => c.id)
						)
					);

	if (containerRows.length > 0) return { containers: containerRows, domains: domainRows };

	const lxcs = await Promise.all(
		nodes.map((node) => pveFetch<{ data: NodeLXC }>(`/nodes/${node}/lxc`))
	);
	return {
		containers: [],
		domains: [],
		confirmed_empty: lxcs.every(({ data }) => data.length === 0)
	};
}

async function syncSatellites() {
	const targets = new Map<string, { token: string; nodes: string[] }>();
	for (const server of CONFIG.servers) {
		if (!server.satellite) continue;
		const target = targets.get(server.satellite.url) ?? {
			token: server.satellite.token,
			nodes: []
		};
		target.nodes.push(server.node);
		targets.set(server.satellite.url, target);
	}

	await Promise.all(
		[...targets].map(async ([url, { token, nodes }]) => {
			try {
				const res = await fetch(`${url}/api/internal/sync`, {
					method: 'POST',
					headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
					body: JSON.stringify(await buildPayload(nodes)),
					signal: AbortSignal.timeout(SYNC_TIMEOUT_MS)
				});
				if (!res.ok) throw new Error(`${res.status} - ${await res.text()}`);
			} catch (err) {
				console.error(`[satellite-sync] Failed to sync ${url}:`, err);
			}
		})
	);
}

let running: Promise<void> | null = null;
let dirty = false;

// payloads are full snapshots, so runs are serialized to keep an older one from landing last
export function scheduleSatelliteSync() {
	dirty = true;
	if (running) return;
	running = (async () => {
		while (dirty) {
			dirty = false;
			await syncSatellites();
		}
	})().finally(() => {
		running = null;
	});
}

export class UnconfirmedEmptySyncError extends Error {}

export async function applySatelliteSync(payload: SyncPayload) {
	const containerIds = payload.containers.map((c) => c.id);
	const domainIds = payload.domains.map((d) => d.id);

	await db.transaction(async (tx) => {
		if (containerIds.length === 0 && !payload.confirmed_empty) {
			const [existing] = await tx.select({ id: containers.id }).from(containers).limit(1);
			if (existing) {
				throw new UnconfirmedEmptySyncError(
					'Refusing an empty snapshot that main did not confirm against PVE'
				);
			}
		}

		await tx
			.delete(domains)
			.where(domainIds.length > 0 ? notInArray(domains.id, domainIds) : undefined);
		await tx
			.delete(containers)
			.where(containerIds.length > 0 ? notInArray(containers.id, containerIds) : undefined);

		if (payload.containers.length > 0) {
			await tx
				.insert(containers)
				.values(payload.containers)
				.onConflictDoUpdate({
					target: containers.id,
					set: {
						username: sql`excluded.username`,
						ssh_keys: sql`excluded.ssh_keys`,
						vmid: sql`excluded.vmid`,
						ip: sql`excluded.ip`,
						ipv6: sql`excluded.ipv6`,
						node: sql`excluded.node`
					}
				});
		}

		if (payload.domains.length > 0) {
			await tx
				.insert(domains)
				.values(payload.domains)
				.onConflictDoUpdate({
					target: domains.id,
					set: {
						container_id: sql`excluded.container_id`,
						domain: sql`excluded.domain`,
						proxy: sql`excluded.proxy`
					}
				});
		}
	});
}

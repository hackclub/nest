import {
	type Backup,
	type ClusterResources,
	type BackupAttrs,
	type NodeLXCConfig,
	type NodeLXCInterfaces,
	type NodeLXCStatusCurrent,
	type NodeStatus,
	type NodeStorageStatus,
	type NodeTaskStatus,
	type NodeLXCPending,
	type NodeLXCStatusStop,
	type NodeLXCDelete
} from './types/pve';
import { and, count, eq, isNotNull, isNull } from 'drizzle-orm';
import { db as database, schema } from './db';

import * as env from './env';
import * as files from './files';
import { formatUptime } from './utils';

const PVE_TIMEOUT_MS = 60_000;

function pveEndpoint(node: string | null | undefined) {
	const server = files.CONFIG.servers.find((s) => s.node === node);
	return server?.pve ?? { url: process.env.PVE_URL, token: process.env.PVE_TOKEN };
}

export async function pveFetch<T>(
	path: string,
	method = 'GET',
	body: Record<string, string | number | boolean> | null = null,
	node = /^\/nodes\/([^/?]+)/.exec(path)?.[1]
): Promise<T> {
	const endpoint = pveEndpoint(node);
	const url = `${endpoint.url}${path}`;
	const options: RequestInit & { tls: { rejectUnauthorized: boolean } } = {
		method,
		headers: {
			Authorization: `PVEAPIToken=${endpoint.token}`,
			'Content-Type': 'application/x-www-form-urlencoded',
			Accept: 'application/json'
		},
		tls: {
			rejectUnauthorized: false
		},
		signal: AbortSignal.timeout(PVE_TIMEOUT_MS)
	};

	if (body) {
		const params = new URLSearchParams();
		Object.entries(body).forEach(([k, v]) => params.append(k, v.toString()));
		options.body = params;
	}

	let res: Response;
	try {
		res = await fetch(url, options);
	} catch (err) {
		throw new PveUnreachableError(node ?? endpoint.url ?? 'Proxmox', err);
	}
	if (!res.ok) {
		const err = await res.text();
		throw new PveApiError(res.status, err);
	}

	return res.json() as Promise<T>;
}

export class PveApiError extends Error {
	constructor(
		readonly status: number,
		body: string
	) {
		super(`PVE API Error: ${status} - ${body}`);
	}
}

export class PveTaskFailedError extends Error {}

export class PveUnreachableError extends Error {
	constructor(
		readonly target: string,
		cause: unknown
	) {
		super(`Could not reach ${target}: ${cause instanceof Error ? cause.message : String(cause)}`);
	}
}

export async function fetchContainerConfig(ct: { node: string; vmid: number }) {
	const config = await pveFetch<{ data: NodeLXCConfig }>(`/nodes/${ct.node}/lxc/${ct.vmid}/config`);
	return config.data;
}

export async function getContainerConfig(ct: { node: string | null; vmid: number | null }) {
	if (!ct.node || !ct.vmid) return null;
	try {
		const config: { data: NodeLXCConfig } = await pveFetch(
			`/nodes/${ct.node}/lxc/${ct.vmid}/config`
		);
		return config.data;
	} catch {
		return null;
	}
}

export async function isContainerSuspended(ct: { node: string | null; vmid: number | null }) {
	const config = await getContainerConfig(ct);
	return config?.description?.toLowerCase().includes('suspend') ?? false;
}

export const NEVER_SHIPPED_SUSPENSION = 'never shipped';

export const NEVER_SHIPPED_MESSAGE =
	"Your container has been suspended since you haven't shipped a project to Hack Club. Ship a project to any program to get it back; your email has more details, and you can contact nest@hackclub.com with any questions.";

export async function getSuspensionMessage(
	ct: { node: string | null; vmid: number | null },
	fallback = 'Your container is suspended. Contact an admin.'
) {
	const description = (await getContainerConfig(ct))?.description?.trim();
	if (!description?.toLowerCase().includes('suspend')) return null;
	return description === `suspend: ${NEVER_SHIPPED_SUSPENSION}` ? NEVER_SHIPPED_MESSAGE : fallback;
}

export async function setContainerDescription(
	ct: { node: string | null; vmid: number | null },
	description: string
) {
	if (!ct.node || !ct.vmid) return;
	await pveFetch(`/nodes/${ct.node}/lxc/${ct.vmid}/config`, 'PUT', {
		description
	});
}

export async function getContainerIP(
	ct: { node: string | null; vmid: number | null },
	userIp: string | null
) {
	if (!ct.node || !ct.vmid) return null;
	if (userIp) return userIp;
	try {
		const ifaces: { data: NodeLXCInterfaces } = await pveFetch(
			`/nodes/${ct.node}/lxc/${ct.vmid}/interfaces`
		);
		const eth0 = ifaces.data?.find((i) => i.name === 'eth0');
		return eth0?.inet?.split('/')[0] ?? null;
	} catch {
		return null;
	}
}

export async function getContainerStatus(ct: { node: string | null; vmid: number | null }) {
	if (!ct.node || !ct.vmid) return null;
	try {
		const status: { data: NodeLXCStatusCurrent } = await pveFetch(
			`/nodes/${ct.node}/lxc/${ct.vmid}/status/current`
		);
		return status.data;
	} catch {
		return null;
	}
}

export async function getContainerPending(ct: { node: string | null; vmid: number | null }) {
	if (!ct.node || !ct.vmid) return null;
	try {
		const status: { data: NodeLXCPending } = await pveFetch(
			`/nodes/${ct.node}/lxc/${ct.vmid}/pending`
		);
		return status.data;
	} catch {
		return null;
	}
}

// usedVmids covers other clusters and containers whose creation hasn't reached PVE yet
export async function getNextVmid(node: string, usedVmids: Set<number>) {
	const next = await pveFetch<{ data: number | string }>('/cluster/nextid', 'GET', null, node);

	for (let vmid = Number(next.data), tries = 0; tries < 1000; vmid++, tries++) {
		if (usedVmids.has(vmid)) continue;
		if (tries === 0) return vmid;
		try {
			await pveFetch(`/cluster/nextid?vmid=${vmid}`, 'GET', null, node);
			return vmid;
		} catch (err) {
			// PVE answers 400 when the vmid is taken
			if (!(err instanceof PveApiError && err.status === 400)) throw err;
		}
	}
	throw new Error(`No free vmid found for ${node}`);
}

export async function getAllClusterResources() {
	const nodePerEndpoint = new Map<string | undefined, string>();
	for (const s of files.CONFIG.servers) {
		if (!nodePerEndpoint.has(s.pve?.url)) nodePerEndpoint.set(s.pve?.url, s.node);
	}

	const results = await Promise.allSettled(
		[...nodePerEndpoint.values()].map((node) =>
			pveFetch<{ data: ClusterResources }>('/cluster/resources?type=vm', 'GET', null, node)
		)
	);

	return results.flatMap((r) => {
		if (r.status === 'fulfilled') return r.value.data;
		console.error('Failed to fetch cluster resources:', r.reason);
		return [];
	});
}

export const EXPECTED_RESTORE_RATE = 0.5;

function countNodeContainers(
	resources: ClusterResources,
	node: string,
	freed: Set<number> = new Set()
) {
	return resources
		.filter((r) => r.type === 'lxc' && r.node === node)
		.reduce((total, r) => total + (freed.has(r.vmid) ? EXPECTED_RESTORE_RATE : 1), 0);
}

export async function getFreedVmids() {
	const rows = await database
		.select({ vmid: schema.lifecycleSuspensionsTable.vmid })
		.from(schema.lifecycleSuspensionsTable)
		.where(
			and(
				isNull(schema.lifecycleSuspensionsTable.restored_at),
				isNotNull(schema.lifecycleSuspensionsTable.confirmed_at)
			)
		);

	return new Set(rows.map((row) => row.vmid));
}

export async function getSuspendedCountsByNode() {
	const rows = await database
		.select({ node: schema.containersTable.node, count: count() })
		.from(schema.lifecycleSuspensionsTable)
		.innerJoin(
			schema.containersTable,
			eq(schema.containersTable.id, schema.lifecycleSuspensionsTable.container_id)
		)
		.where(
			and(
				isNull(schema.lifecycleSuspensionsTable.restored_at),
				isNotNull(schema.lifecycleSuspensionsTable.confirmed_at)
			)
		)
		.groupBy(schema.containersTable.node);

	return new Map(rows.map((row) => [row.node, row.count]));
}

export async function suspendContainer(
	ct: { node: string | null; vmid: number | null },
	reason: string
) {
	if (!ct.node || !ct.vmid) throw new Error('Container has no node or vmid');

	await pveFetch(`/nodes/${ct.node}/lxc/${ct.vmid}/config`, 'PUT', {
		description: `suspend: ${reason}`,
		onboot: 0
	});
	await stopContainer({ node: ct.node, vmid: ct.vmid });
}

async function currentStatus(ct: { node: string; vmid: number }) {
	const current = await pveFetch<{ data: NodeLXCStatusCurrent }>(
		`/nodes/${ct.node}/lxc/${ct.vmid}/status/current`
	);
	return current.data.status;
}

export async function stopContainer(ct: { node: string; vmid: number }) {
	if ((await currentStatus(ct)) === 'stopped') return;

	const stop = await pveFetch<{ data: NodeLXCStatusStop }>(
		`/nodes/${ct.node}/lxc/${ct.vmid}/status/stop`,
		'POST'
	);
	await waitForTask(ct.node, stop.data);

	const status = await currentStatus(ct);
	if (status !== 'stopped') throw new Error(`Container is still ${status} after stopping`);
}

export async function unsuspendContainer(ct: { node: string | null; vmid: number | null }) {
	if (!ct.node || !ct.vmid) throw new Error('Container has no node or vmid');
	await pveFetch(`/nodes/${ct.node}/lxc/${ct.vmid}/config`, 'PUT', { description: '', onboot: 1 });
}

export async function containerExists(ct: { node: string; vmid: number }) {
	const resources = await pveFetch<{ data: ClusterResources }>(
		'/cluster/resources?type=vm',
		'GET',
		null,
		ct.node
	);
	return resources.data.some((resource) => resource.vmid === ct.vmid);
}

export async function destroyContainer(ct: { node: string; vmid: number; username: string }) {
	await stopContainer(ct);

	const backups = await pveFetch<{ data: Backup[] }>(
		`/nodes/${ct.node}/storage/pbs/content?vmid=${ct.vmid}&content=backup`
	);
	for (const backup of backups.data.filter((b) => b.notes === ct.username)) {
		await pveFetch(
			`/nodes/${ct.node}/storage/pbs/content/${encodeURIComponent(backup.volid)}`,
			'DELETE'
		);
	}

	const destroy = await pveFetch<{ data: NodeLXCDelete }>(
		`/nodes/${ct.node}/lxc/${ct.vmid}?purge=1&destroy-unreferenced-disks=1`,
		'DELETE'
	);
	await waitForTask(ct.node, destroy.data, 120000);
}

export async function waitForTask(node: string | null, upid: string, timeoutMs = 30000) {
	if (!node) return;
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		const status: { data: NodeTaskStatus } = await pveFetch(
			`/nodes/${node}/tasks/${encodeURIComponent(upid)}/status`
		);
		if (status.data.status === 'stopped') {
			if (status.data.exitstatus !== 'OK') {
				throw new PveTaskFailedError(`Task failed: ${status.data.exitstatus}`);
			}
			return status.data;
		}
		await new Promise((r) => setTimeout(r, 1000));
	}
	throw new Error('Task timed out');
}

export async function getNodeStats(node: string) {
	try {
		const [status, resources, rootfs] = await Promise.all([
			pveFetch<{ data: NodeStatus }>(`/nodes/${node}/status`),
			pveFetch<{ data: ClusterResources }>('/cluster/resources?type=vm', 'GET', null, node),
			pveFetch<{ data: NodeStorageStatus }>(
				`/nodes/${node}/storage/${env.ROOTFS.split(':')[0]}/status`
			)
		]);

		return {
			cpu_percent: (status.data.cpu * 100).toFixed(2),
			ram_used_gb: (status.data.memory.used / 1024 ** 3).toFixed(2),
			ram_total_gb: (status.data.memory.total / 1024 ** 3).toFixed(2),
			ram_percent: ((status.data.memory.used / status.data.memory.total) * 100).toFixed(2),
			rootfs_used_gb: (rootfs.data.used / 1024 ** 3).toFixed(2),
			rootfs_total_gb: (rootfs.data.total / 1024 ** 3).toFixed(2),
			rootfs_percent: ((rootfs.data.used / rootfs.data.total) * 100).toFixed(2),
			container_count: countNodeContainers(resources.data, node),
			load_avg: status.data.loadavg.join(' / '),
			core_count: status.data.cpuinfo.cpus,
			uptime: formatUptime(status.data.uptime)
		};
	} catch (err) {
		if (err instanceof Error) {
			console.error('Failed to fetch node stats:', err.message);
			return;
		}
		console.error('Failed to fetch node stats:', err);
	}
}

export async function getNextNode() {
	const config = files.CONFIG;

	const resourcesPerEndpoint = new Map<string | undefined, Promise<ClusterResources>>();
	const resourcesFor = (server: (typeof config.servers)[number]) => {
		let resources = resourcesPerEndpoint.get(server.pve?.url);
		if (!resources) {
			resources = pveFetch<{ data: ClusterResources }>(
				'/cluster/resources?type=vm',
				'GET',
				null,
				server.node
			).then((r) => r.data);
			resourcesPerEndpoint.set(server.pve?.url, resources);
		}
		return resources;
	};

	const freed = await getFreedVmids();

	const results = await Promise.allSettled(
		config.servers.map(async (server) => {
			const [, resources] = await Promise.all([
				pveFetch<{ data: NodeStatus }>(`/nodes/${server.node}/status`),
				resourcesFor(server)
			]);
			return {
				node: server.node,
				percent: countNodeContainers(resources, server.node, freed) / server.maxServers
			};
		})
	);

	const percentsAllocated = results.flatMap((r) => {
		if (r.status === 'fulfilled') return [r.value];
		console.error('Skipping unreachable node for placement:', r.reason);
		return [];
	});

	if (percentsAllocated.length === 0) return null;

	percentsAllocated.sort((a, b) => a.percent - b.percent);
	const best = percentsAllocated[0];

	if (!best) {
		return null;
	}

	return best.node;
}

export async function getContainerBackups(ct: {
	node: string | null;
	vmid: number | null;
	username: string | null;
}) {
	if (!ct.node || !ct.vmid) return [];

	try {
		const backups: { data: Backup[] } = await pveFetch(
			`/nodes/${ct.node}/storage/pbs/content?vmid=${ct.vmid}&content=backup`
		);

		// incase old backups meant for another oser
		return backups.data.filter((b) => b.notes === ct.username);
	} catch (err) {
		console.error(`Failed to fetch backups for container ${ct.vmid} on node ${ct.node}:`, err);
		return [];
	}
}

export async function getBackupAttrs(node: string | null, volid: string) {
	if (!node) return null;
	try {
		const backup: { data: BackupAttrs } = await pveFetch(
			`/nodes/${node}/storage/pbs/content/${volid}`
		);
		return backup.data;
	} catch (err) {
		console.error(`Failed to fetch backup attrs for volid ${volid} on node ${node}:`, err);
		return null;
	}
}

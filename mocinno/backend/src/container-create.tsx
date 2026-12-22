import { eq } from 'drizzle-orm';
import { render } from 'react-email';

import { db, schema } from '@/db';
import { APP_DOMAIN, SMTP_FROM } from '@/env';
import type { CONFIG } from '@/files';
import transporter from '@/mail';
import {
	containerExists,
	fetchContainerConfig,
	getContainerStatus,
	PveApiError,
	pveFetch,
	PveTaskFailedError,
	waitForTask
} from '@/pve-utils';
import { scheduleSatelliteSync } from '@/satellite-sync';
import type { NodeLXCDelete, NodeLXCPost } from '@/types';
import ApprovedEmail from '@email/approved';
import ApprovedShardEmail from '@email/approved-shard';

const CREATE_TIMEOUT_MS = 10 * 60 * 1000;
const NDP_TIMEOUT_MS = 10_000;
const NDP_ATTEMPTS = 3;

type ServerConfig = (typeof CONFIG.servers)[number];
type Application = { id: number; username: string; email: string | null };
type Target = { id: number; node: string; vmid: number };

// A vmid can be reused by something else, so check it's the container made for this user
async function ownContainerExists(ct: Target, username: string) {
	if (!(await containerExists(ct))) return false;
	const { hostname } = await fetchContainerConfig(ct);
	return hostname?.toLowerCase() === username.toLowerCase();
}

async function registerNdp(serverConfig: ServerConfig, vmid: number) {
	for (let attempt = 1; ; attempt++) {
		try {
			const res = await fetch(`http://${serverConfig.hostIP}:9191/add/${vmid}`, {
				headers: { Authorization: `Bearer ${process.env.NDP_API_KEY}` },
				signal: AbortSignal.timeout(NDP_TIMEOUT_MS)
			});
			if (!res.ok) throw new Error(`NDP add failed: ${res.status} ${await res.text()}`);
			return;
		} catch (err) {
			if (attempt >= NDP_ATTEMPTS) throw err;
			await new Promise((r) => setTimeout(r, 2000 * attempt));
		}
	}
}

async function sendApprovedEmail(application: Application, to: string, serverConfig: ServerConfig) {
	const props = {
		username: application.username,
		domain: APP_DOMAIN || 'hackclub.app',
		url: APP_DOMAIN || 'https://dashboard.hackclub.app'
	};
	await transporter.sendMail({
		from: SMTP_FROM,
		to,
		subject: 'Nest account approved!',
		html: await render(
			serverConfig.shard ? (
				<ApprovedShardEmail {...props} shard={serverConfig.shard} region={serverConfig.location} />
			) : (
				<ApprovedEmail {...props} />
			)
		)
	});
}

/** Runs once the container exists. Neither step may undo the approval or block the other. */
export async function finishContainerSetup(
	application: Application,
	email: string,
	vmid: number,
	serverConfig: ServerConfig
) {
	scheduleSatelliteSync();

	const results = await Promise.allSettled([
		registerNdp(serverConfig, vmid),
		sendApprovedEmail(application, email, serverConfig)
	]);
	for (const [i, result] of results.entries()) {
		if (result.status === 'rejected') {
			const step = i === 0 ? 'NDP registration' : 'Approval email';
			console.error(`${step} failed for container ${vmid}:`, result.reason);
		}
	}
}

/**
 * Creates the container for an approved application. The database row, and with it the IP and
 * vmid, is only released when we know nothing is left on PVE. Otherwise the application is
 * marked as failed, and approving it again goes through recoverFailedCreation.
 */
export async function createApprovedContainer(input: {
	application: Application;
	email: string;
	container: Target;
	serverConfig: ServerConfig;
	params: Record<string, string | number | boolean>;
}) {
	const { application, container, serverConfig } = input;
	const { node, vmid } = container;

	try {
		const result = await pveFetch<{ data: NodeLXCPost }>(`/nodes/${node}/lxc`, 'POST', {
			...input.params,
			vmid
		});
		await waitForTask(node, result.data, CREATE_TIMEOUT_MS);
	} catch (err) {
		console.error(`Failed to create container ${vmid} on ${node}:`, err);

		try {
			// 502 and up come from proxies that lost the node, so the create may still be running
			const rejected = err instanceof PveApiError && err.status < 502;
			if (err instanceof PveTaskFailedError) {
				if (await ownContainerExists(container, application.username)) {
					// PVE rejects DELETE requests with a body
					const destroy = await pveFetch<{ data: NodeLXCDelete }>(
						`/nodes/${node}/lxc/${vmid}?force=1&purge=1`,
						'DELETE'
					);
					await waitForTask(node, destroy.data, 2 * 60 * 1000);
				}
			} else if (!rejected) {
				throw new Error('Creation may still be running', { cause: err });
			}

			await db.transaction(async (tx) => {
				await tx.delete(schema.containersTable).where(eq(schema.containersTable.id, container.id));
				await tx
					.update(schema.applicationsTable)
					.set({ status: 'pending', reviewed_by: null, reviewed_at: null })
					.where(eq(schema.applicationsTable.id, application.id));
			});
		} catch (cleanupErr) {
			console.error(
				`Container ${vmid} on ${node} may still exist, keeping its database row:`,
				cleanupErr
			);
			await db
				.update(schema.applicationsTable)
				.set({ status: 'failed' })
				.where(eq(schema.applicationsTable.id, application.id));
		}
		return;
	}

	await finishContainerSetup(application, input.email, vmid, serverConfig);
}

/**
 * Sorts out what a failed creation left behind. Never deletes a container, since it may have
 * finished late and already be in use.
 */
export async function recoverFailedCreation(
	username: string
): Promise<
	| { state: 'clear' }
	| { state: 'blocked'; message: string }
	| { state: 'running'; vmid: number; node: string }
> {
	const [row] = await db
		.select()
		.from(schema.containersTable)
		.where(eq(schema.containersTable.username, username));
	if (!row) return { state: 'clear' };

	const { id, node, vmid } = row;
	if (!node || !vmid) {
		return { state: 'blocked', message: `Container entry for ${username} has no node or VMID` };
	}

	if (!(await ownContainerExists({ id, node, vmid }, username))) {
		await db.delete(schema.containersTable).where(eq(schema.containersTable.id, id));
		return { state: 'clear' };
	}

	const status = await getContainerStatus({ node, vmid });
	if (status?.status === 'running' && !status.lock) return { state: 'running', vmid, node };

	return {
		state: 'blocked',
		message: status?.lock
			? `Container ${vmid} on ${node} is locked (${status.lock}), try again later`
			: `Container ${vmid} on ${node} exists but isn't running. Start or delete it in Proxmox, then retry`
	};
}

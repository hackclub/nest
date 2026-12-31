import { mcp } from '@orpc/mcp';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';
import { auth } from '@/modules/orpc';
import { messageOutput, withActiveContainer, withContainer } from '@/modules/orpc/container';
import { getContainerBackups, getContainerStatus, pveFetch, waitForTask } from '@/pve-utils';
import { backupSchema } from '@/types';

const tags = ['Backups'];

const RESTORE_TIMEOUT_MS = 15 * 60 * 1000;

export default {
	list: withContainer
		.meta(
			auth({ requiredPerm: ['backup:read'] }),
			openapi({ method: 'GET', path: '/backups', summary: 'List your backups', tags }),
			mcp.tool({
				name: 'backup-info',
				title: 'Backup Info',
				description: 'Get backup information for the associated container of the authenticated user'
			})
		)
		.output(backupSchema.array())
		.handler(({ context }) => getContainerBackups(context.container)),
	// Replaces everything in the container, so it's deliberately not an mcp tool
	restore: withActiveContainer
		.meta(
			auth({ requiredPerm: ['backup:write'] }),
			openapi({
				method: 'POST',
				path: '/backups/restore',
				summary: 'Restore a backup',
				description:
					'Stops your container and replaces all of its data with the backup. Responds once the restore has started, which can take several minutes to finish. The container is left stopped afterwards.',
				successStatus: 202,
				tags
			})
		)
		.errors({
			CONFLICT: { message: 'Your container is busy with another task. Try again later.' },
			SERVICE_UNAVAILABLE: { message: 'Could not get the status of your container.' }
		})
		.input(
			z.object({
				volid: z
					.string()
					.min(1)
					.describe('The `volid` of one of your backups, from `GET /backups`.')
			})
		)
		.output(messageOutput)
		.handler(async ({ input, context: { container }, errors }) => {
			// Only accept listed backups, volid is user input and ends up in proxmox requests
			const backups = await getContainerBackups(container);
			const backup = backups.find((b) => b.volid === input.volid);
			if (!backup || !container.vmid) throw errors.NOT_FOUND({ message: 'Backup not found.' });

			const status = await getContainerStatus(container);
			if (!status) throw errors.SERVICE_UNAVAILABLE();
			if (status.lock) throw errors.CONFLICT();

			if (status.status === 'running') {
				const stop = await pveFetch<{ data: string }>(
					`/nodes/${container.node}/lxc/${container.vmid}/status/stop`,
					'POST'
				);
				await waitForTask(container.node, stop.data);
			}

			const restore = await pveFetch<{ data: string }>(`/nodes/${container.node}/lxc`, 'POST', {
				ostemplate: backup.volid,
				vmid: container.vmid,
				force: 1,
				restore: 1,
				storage: 'local-zfs'
			});

			// Takes longer than a request can stay open, so only log how it went
			waitForTask(container.node, restore.data, RESTORE_TIMEOUT_MS).catch((error) =>
				console.error(`Failed to restore ${backup.volid} for ${container.username}:`, error)
			);

			return { message: 'Backup restore started' };
		})
};

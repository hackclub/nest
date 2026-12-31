import { mcp } from '@orpc/mcp';
import { openapi } from '@orpc/openapi';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { type Container, containerSelectSchema } from '@/db/schema';
import { auth } from '@/modules/orpc';
import { messageOutput, withActiveContainer, withContainer } from '@/modules/orpc/container';
import { getContainerStatus, isContainerSuspended, pveFetch, waitForTask } from '@/pve-utils';
import { nodeLXCStatusCurrentSchema } from '@/types';

const tags = ['Container'];

async function changePower(container: Container, action: 'start' | 'stop' | 'reboot') {
	const status = await getContainerStatus(container);

	if (!status) {
		throw new ORPCError('INTERNAL_SERVER_ERROR', {
			message: 'Failed to retrieve container status'
		});
	}

	switch (true) {
		case action === 'start' && status.status === 'running':
			throw new ORPCError('BAD_REQUEST', {
				message: 'Container is already running'
			});
		case action === 'stop' && status.status === 'stopped':
			throw new ORPCError('BAD_REQUEST', {
				message: 'Container is already stopped'
			});
		case action === 'reboot' && status.status !== 'running':
			throw new ORPCError('BAD_REQUEST', {
				message: 'Container must be running to reboot'
			});
	}

	const result = await pveFetch<{ data: string }>(
		`/nodes/${container.node}/lxc/${container.vmid}/status/${action}`,
		'POST'
	);
	await waitForTask(container.node, result.data);
}

export default {
	info: withContainer
		.meta(
			auth({ requiredPerm: ['containers:read'] }),
			openapi({
				method: 'GET',
				path: '/container',
				summary: 'Get your container',
				tags
			}),
			mcp.tool({
				name: 'container-info',
				title: 'Container Info',
				description: 'Get container information for the authenticated user'
			})
		)
		.output(
			z.object({
				...containerSelectSchema.omit({ ssh_keys: true }).shape,
				status: nodeLXCStatusCurrentSchema.nullable(),
				suspended: z.boolean()
			})
		)
		.handler(async ({ context }) => {
			// Reading these needs ssh-keys:read, see ./ssh-keys.ts
			const container = { ...context.container, ssh_keys: undefined };
			const status = await getContainerStatus(container);
			const suspended = await isContainerSuspended(container);
			return { ...container, status, suspended };
		}),
	start: withActiveContainer
		.meta(
			auth({ requiredPerm: ['containers:write'] }),
			openapi({
				method: 'POST',
				path: '/container/start',
				summary: 'Start your container',
				tags
			}),
			mcp.tool({
				name: 'container-start',
				title: 'Container Start',
				description: 'Start the container for the authenticated user'
			})
		)
		.output(messageOutput)
		.handler(async ({ context }) => {
			await changePower(context.container, 'start');
			return { message: 'Container started' };
		}),
	stop: withActiveContainer
		.meta(
			auth({ requiredPerm: ['containers:write'] }),
			openapi({
				method: 'POST',
				path: '/container/stop',
				summary: 'Stop your container',
				tags
			}),
			mcp.tool({
				name: 'container-stop',
				title: 'Container Stop',
				description: 'Stop the container for the authenticated user'
			})
		)
		.output(messageOutput)
		.handler(async ({ context }) => {
			await changePower(context.container, 'stop');
			return { message: 'Container stopped' };
		}),
	reboot: withActiveContainer
		.meta(
			auth({ requiredPerm: ['containers:write'] }),
			openapi({
				method: 'POST',
				path: '/container/reboot',
				summary: 'Reboot your container',
				tags
			}),
			mcp.tool({
				name: 'container-reboot',
				title: 'Container Reboot',
				description: 'Reboot the container for the authenticated user'
			})
		)
		.output(messageOutput)
		.handler(async ({ context }) => {
			await changePower(context.container, 'reboot');
			return { message: 'Container rebooted' };
		})
};

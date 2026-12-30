import { mcp } from '@orpc/mcp';
import { openapi } from '@orpc/openapi';
import { auth } from '@/modules/orpc';
import { type Container, containerSelectSchema } from '@/db/schema';
import { messageOutput, withActiveContainer, withContainer } from '@/modules/orpc/container';
import { getContainerStatus, isContainerSuspended, pveFetch, waitForTask } from '@/pve-utils';

const tags = ['Container'];

async function changePower(container: Container, action: 'start' | 'stop' | 'reboot') {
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
			openapi({ method: 'GET', path: '/container', summary: 'Get your container', tags }),
			mcp.tool({
				name: 'container-info',
				title: 'Container Info',
				description: 'Get container information for the authenticated user'
			})
		)
		.output(containerSelectSchema.omit({ ssh_keys: true }))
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
			openapi({ method: 'POST', path: '/container/stop', summary: 'Stop your container', tags }),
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

import { route, type userVariables } from '@/middleware';
import { upgradeWebSocket } from '@hono/bun';
import type { Context } from 'hono';
import { z } from 'zod';
import { db } from '@/db';
import * as env from '@/env';
import { pveFetch } from '@/pve-utils';
import type { NodeTermProxy } from '@/types/pve';

const states = {
	start: 1,
	connecting: 2,
	connected: 3,
	disconnecting: 4,
	disconnected: 5,
	reconnecting: 6
} as const;

const app = route.createApp();

app.get(
	'/:id',
	upgradeWebSocket(async (c: Context<{ Variables: userVariables }>) => {
		let proxmoxSocket: WebSocket | null = null;
		let keepAliveInterval: NodeJS.Timeout | null = null;
		let state: number = states.start;

		const { id: idString } = c.req.param();

		let id: number;

		if (!idString) {
			throw new Error('Container ID is required.');
		}

		if (!c.var.user) {
			throw new Error('User is not authenticated.');
		}

		if (z.number().safeParse(Number(idString)).success) {
			id = Number(idString);
		} else {
			throw new Error('Invalid container ID.');
		}

		const container = await db.query.containersTable.findFirst({
			where: { id, user_id: c.var.user.id }
		});

		if (!container) {
			throw new Error('Container not found or does not belong to the user.');
		}

		const termStart = await pveFetch<{ data: NodeTermProxy }>(
			`/nodes/${container.node}/lxc/${container.vmid}/termproxy`
		);

		return {
			onOpen: (event, ws) => {
				proxmoxSocket = new WebSocket(
					`${env.PVE_URL}/nodes/${container.node}/lxc/${container.vmid}/vncwebsocket?port=${termStart.data.port}&vncticket=${termStart.data.ticket}`,
					{
						headers: {
							Authorization: `PVEAPIToken=${env.PVE_TOKEN}`
						}
					}
				);

				if (!proxmoxSocket) {
					ws.send(JSON.stringify({ error: 'Failed to connect to Proxmox WebSocket.' }));
					ws.close();
					return;
				}

				keepAliveInterval = setInterval(() => {
					proxmoxSocket!.send('2');
				}, 30 * 1000);

				proxmoxSocket.onmessage = (event) => {
					const answer = new Uint8Array(event.data);
					if (state === states.connected) {
						ws.send(answer);
					} else if (state === states.connecting) {
						if (answer[0] === 79 && answer[1] === 75) {
							// "OK"
							state = states.connected;
							ws.send(
								JSON.stringify({ message: 'Connected to Proxmox WebSocket.', status: 'connected' })
							);
						} else {
							state = states.disconnected;
							ws.send(
								JSON.stringify({
									error: 'Failed to connect to Proxmox WebSocket.',
									status: 'error'
								})
							);
							proxmoxSocket!.close();
						}
					}
				};

				proxmoxSocket.send(`${termStart.data.user}:${termStart.data.ticket}`);
			},
			onMessage: (event) => {
				if (state !== states.connected && !proxmoxSocket) {
					return;
				}
				const data = event.data;
				if (typeof data === 'string') {
					proxmoxSocket!.send(`0:${data.length.toString()}:${data}`);
				}
			},
			onClose: () => {
				state = states.disconnected;
				if (proxmoxSocket) {
					proxmoxSocket.close();
					clearInterval(keepAliveInterval!);
				}
			}
		};
	})
);

export default app;

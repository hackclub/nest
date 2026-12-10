import { route, type userVariables } from '@/middleware';
import { upgradeWebSocket } from '@hono/bun';
import type { Context } from 'hono';
import { z } from 'zod';
import { db, schema } from '@/db';
import * as files from '@/files';
import { Client as SSHClient, type ClientChannel } from 'ssh2';
import { recordSshLogin } from '@/ssh-activity';
import { appOrigins } from '@/modules/auth';

const app = route.createApp();

const isAllowedOrigin = (origin: string | undefined): boolean => {
	if (!origin) return false;
	try {
		return appOrigins.includes(new URL(origin).origin);
	} catch {
		return false;
	}
};

app.get(
	'/:id',
	async (c, next) => {
		if (!isAllowedOrigin(c.req.header('origin'))) {
			return c.text('Forbidden origin', 403);
		}
		await next();
	},
	upgradeWebSocket(async (c: Context<{ Variables: userVariables }>) => {
		const sshClient: SSHClient = new SSHClient();
		let shellStream: ClientChannel | null = null;
		let container: schema.Container | undefined | null = null;

		const { id: idString } = c.req.param();

		let id: number;

		return {
			onOpen: async (event, ws) => {
				if (!idString) {
					ws.close(1008, 'Container ID is required.');
					return;
				}

				const user = c.get('user');

				if (!user) {
					ws.close(1008, 'User not authenticated.\n');
					return;
				}

				if (z.number().safeParse(Number(idString)).success) {
					id = Number(idString);
				} else {
					ws.close(1008, 'Invalid container ID.\n');
					return;
				}

				container = await db.query.containersTable.findFirst({
					where: { id, user_id: user.id }
				});

				if (!container) {
					ws.close(1008, 'Container not found or does not belong to the user.\n');
					return;
				}

				if (!container.vmid) {
					ws.close(1008, 'Container not yet provisioned.\n');
					return;
				}

				sshClient
					.on('ready', () => {
						recordSshLogin(container!.id).catch((err) => {
							console.error('Failed to record SSH login:', err);
						});
						sshClient.shell((err, stream) => {
							if (err) ws.send(`Shell error: ${err.message}`);
							shellStream = stream;
							stream
								.on('exit', (code: number | null, signalName: string) => {
									if (typeof code === 'number') {
										ws.send(`SSH stream exited with code: ${code}\n`);
										ws.close(code, 'SSH stream exited with code');
										sshClient.end();
										return;
									} else if (signalName) {
										ws.send(`SSH stream exited with signal: ${signalName}\n`);
										ws.close(0, `SSH stream exited with signal: ${signalName}\n`);
										sshClient.end();
										return;
									} else {
										ws.send('SSH stream exited without code or signal\n');
										ws.close(0, 'SSH stream exited without code or signal');
										sshClient.end();
										return;
									}
								})
								.on('data', (data: Buffer) => {
									ws.send(Uint8Array.from(data));
								});
						});
					})
					.connect({
						host: container.ip!,
						port: 22,
						username: 'root',
						privateKey: files.BASTION_PROXY_PRIV_KEY
					});
			},
			onMessage: (event) => {
				if (typeof event.data === 'string') {
					try {
						const message = JSON.parse(event.data);

						if (message.type === 'resize' && shellStream) {
							const { cols, rows } = message;
							shellStream.setWindow(rows, cols, 0, 0);
							return;
						}
					} catch {
						// Ignore
					}
				}
				if (shellStream) {
					shellStream.write(event.data);
				}
			},
			onClose: () => {
				sshClient.end();
			}
		};
	})
);

export default app;

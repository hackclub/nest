import { forwardCli } from '../cli-session';
import { route, type userVariables } from '@/middleware';
import { upgradeWebSocket } from '@hono/bun';
import type { Context } from 'hono';
import { z } from 'zod';
import { db, schema } from '@/db';
import * as files from '@/files';
import { Client as SSHClient, type ClientChannel } from 'ssh2';
import { recordSshFailure, recordSshLogin } from '@/ssh-activity';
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
		let closed = false;

		const { id: idString } = c.req.param();

		let id: number;

		return {
			onOpen: async (event, ws) => {
				if (!idString) {
					ws.close(1008, 'Container ID is required.\n');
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

				if (closed) return;

				const send = (data: string | Uint8Array<ArrayBuffer>) => {
					if (ws.readyState === 1) ws.send(data);
				};
				const closeWs = (code: number, reason: string) => {
					if (ws.readyState === 1) ws.close(code, reason);
				};
				let failureRecorded = false;
				const recordFailure = () => {
					if (closed || failureRecorded) return;
					failureRecorded = true;
					recordSshFailure('terminal_failed').catch((err) => {
						console.error('Failed to record SSH failure:', err);
					});
				};

				sshClient
					.on('ready', () => {
						if (closed) {
							sshClient.end();
							return;
						}
						recordSshLogin(container!.id).catch((err) => {
							console.error('Failed to record SSH login:', err);
						});
						forwardCli(sshClient, container!.id, () => sshClient.shell((err, stream) => {
							if (err) {
								recordFailure();
								send(`Shell error: ${err.message}\n`);
								closeWs(1011, 'Shell error');
								sshClient.end();
								return;
							}
							if (closed) {
								stream.close();
								sshClient.end();
								return;
							}
							shellStream = stream;
							stream
								.on('exit', (code: number | null, signalName: string) => {
									if (typeof code === 'number') {
										send(`SSH stream exited with code: ${code}\n`);
										closeWs(
											code === 0 ? 1000 : 4000 + Math.min(code, 999),
											'SSH stream exited with code'
										);
									} else if (signalName) {
										send(`SSH stream exited with signal: ${signalName}\n`);
										closeWs(1000, `SSH stream exited with signal: ${signalName}\n`);
									} else {
										send('SSH stream exited without code or signal\n');
										closeWs(1000, 'SSH stream exited without code or signal');
									}
									sshClient.end();
								})
								.on('data', (data: Buffer) => {
									send(Uint8Array.from(data));
								});
						}));
					})
					.on('error', (err) => {
						console.error('SSH connection error:', err);
						recordFailure();
						send('Failed to connect to container.\n');
						closeWs(1011, 'SSH connection error');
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
				closed = true;
				sshClient.end();
			}
		};
	})
);

export default app;

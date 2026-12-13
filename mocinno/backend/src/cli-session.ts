import { installCli } from './cli-install';
import type { Client } from 'ssh2';
import { findContainerById } from './db-helpers';
import { runTool, toolRequest } from './container-tools';

// The upstream SSH connection supplies the identity. Never accept an account
// or container selector from the guest. Each concurrent session gets its own socket.
export async function forwardCli(conn: Client, id: number, ready: () => void) {
	const path = `/run/nest-cli-${crypto.randomUUID()}.sock`;
	conn.on('unix connection', (info, accept, reject) => {
		if (info.socketPath !== path) return reject();
		const stream = accept();
		const timeout = setTimeout(() => stream.close(), 30000);
		stream.on('close', () => clearTimeout(timeout));
		stream.on('error', () => stream.close());
		let input = '';
		const receive = async (chunk: Buffer) => {
			input += chunk.toString();
			if (input.length > 4096) return stream.close();
			if (!input.includes('\n')) return;
			stream.off('data', receive);
			try {
				const request = toolRequest.parse(JSON.parse(input));
				const container = await findContainerById(id);
				if (!container?.vmid) throw new Error('Container unavailable');
				stream.end(JSON.stringify(await runTool(container, request)) + '\n');
			} catch {
				stream.end('{"error":"Nest could not process the request."}\n');
			}
		};
		stream.on('data', receive);
	});
	await new Promise<void>((resolve) => {
		conn.openssh_forwardInStreamLocal(path, (err) => {
			if (err) console.warn('[nest] CLI socket unavailable');
			resolve();
		});
	});
	ready();
	await installCli(conn);
}

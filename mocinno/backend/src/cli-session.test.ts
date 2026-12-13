import { expect, mock, test } from 'bun:test';
import { statSync } from 'node:fs';
import { installCli } from './cli-install';
import { Client } from 'ssh2';

mock.module('./db-helpers', () => ({
	findContainerById: async (id: number) => id === 42 ? { id, vmid: 123 } : null,
	getDomainsForUser: async (id: number) => [{ domain: `app${id}.example.org` }]
}));
mock.module('./pve-utils', () => ({
	isContainerSuspended: async () => false,
	getContainerBackups: async () => ['snapshot'],
	getContainerIP: async () => '127.0.0.1'
}));
mock.module('./utils', () => ({ isWhitelisted: () => false, checkDNSVerification: () => false }));
mock.module('./satellite-sync', () => ({ scheduleSatelliteSync: () => {} }));

const { forwardCli } = await import('./cli-session');
const { toolRequest } = await import('./container-tools');

test('guest cannot select another container or run admin operations', () => {
	expect(toolRequest.safeParse({ name: 'backup-info', args: { id: 9 } }).success).toBe(false);
	expect(toolRequest.safeParse({ name: 'container-stop', args: {} }).success).toBe(false);
});

test.skipIf(!process.env.CLI_TEST_KEY)('shell starts before the installer opens its channel', async () => {
	const events: string[] = [];
	const conn = {
		on() {},
		openssh_forwardInStreamLocal(_path: string, callback: () => void) {
			callback();
		},
		exec(_script: string, callback: (error: Error) => void) {
			events.push('install');
			callback(new Error('installation unavailable'));
		}
	} as unknown as Client;
	await forwardCli(conn, 42, () => events.push('shell'));
	expect(events).toEqual(['shell', 'install']);
});

test.skipIf(!process.env.CLI_TEST_KEY)('CLI over OpenSSH', async () => {
	const conn = new Client();
	try {
		const privateKey = await Bun.file(process.env.CLI_TEST_KEY!).text();
		await new Promise<void>((resolve, reject) => {
			conn.on('error', reject).on('ready', () => {
				void forwardCli(conn, 42, () => {}).then(resolve, reject);
			});
			conn.connect({ host: '127.0.0.1', port: 22222, username: 'root', privateKey });
		});
		const path = '/usr/local/bin/nest';
		const original = statSync(path);
		await installCli(conn);
		expect(statSync(path).ino).toBe(original.ino);
		await new Promise<void>((resolve, reject) => {
			conn.exec('echo outdated > /usr/local/lib/nest/cli', (err, stream) => {
				if (err) return reject(err);
				stream.on('close', () => resolve());
				stream.resume();
				stream.end();
			});
		});
		await installCli(conn);
		expect(statSync(path).ino).not.toBe(original.ino);
		for (const [args, expected] of [['caddy list', 'app42.example.org'], ['backups', 'snapshot']] as const) {
			const proc = Bun.spawn(['/usr/local/bin/nest', ...args.split(' ')], { stderr: 'inherit' });
			expect(await new Response(proc.stdout).text()).toContain(expected);
			expect(await proc.exited).toBe(0);
		}
	} finally {
		conn.end();
	}
}, 15000);

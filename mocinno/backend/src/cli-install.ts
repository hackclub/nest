import type { Client, ClientChannel } from 'ssh2';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadBinary() {
	try {
		const bytes = readFileSync(process.env.NEST_CLI_PATH ?? resolve(import.meta.dir, '../dist/nest'));
		const digest = createHash('sha256').update(bytes).digest('hex');
		return { bytes, digest };
	} catch {
		console.warn('[nest] CLI binary unavailable, skipping automatic installation');
	}
}

const binary = loadBinary();

// Only update our own symlink. A user-installed command takes precedence.
export async function installCli(conn: Client): Promise<void> {
	if (!binary) return;
	const { bytes, digest } = binary;
	const script = `set -eu
bin=/usr/local/bin/nest
target=/usr/local/lib/nest/cli
if [ -e "$bin" ] || [ -L "$bin" ]; then
	[ "$(readlink "$bin")" = "$target" ] || exit 0
fi
mkdir -p /usr/local/bin /usr/local/lib/nest
if ! [ -x "$target" ] || ! echo "${digest}  $target" | sha256sum -c - >/dev/null 2>&1; then
	tmp=$(mktemp /usr/local/lib/nest/.cli.XXXXXXXX)
	trap 'unlink "$tmp" 2>/dev/null || true' EXIT
	echo send
	cat > "$tmp"
	echo "${digest}  $tmp" | sha256sum -c - >/dev/null
	chmod 755 "$tmp"
	mv -fT "$tmp" "$target"
fi
[ -L "$bin" ] || ln -sT "$target" "$bin"`;

	await new Promise<void>((resolve) => {
		let channel: ClientChannel | undefined;
		let done = false;
		const finish = (success: boolean) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			if (!success) console.warn('[nest] CLI installation failed, continuing login');
			resolve();
		};
		const timer = setTimeout(() => {
			finish(false);
			channel?.close();
		}, 3000);
		conn.exec(script, (err, stream) => {
			if (err) return finish(false);
			if (done) return stream.close();
			channel = stream;
			stream.stderr.resume();
			let response = '';
			stream.on('data', (chunk: Buffer) => {
				if (response.length >= 5) return;
				response += chunk.toString();
				if (response === 'send\n') stream.end(bytes);
			});
			stream.on('error', () => finish(false));
			stream.on('close', (code: number) => finish(code === 0));
		});
	}).catch(() => console.warn('[nest] CLI transfer unavailable'));
}

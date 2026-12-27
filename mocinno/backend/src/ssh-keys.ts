import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { utils as sshutils } from 'ssh2';
import { db, schema } from '@/db';
import { BASTION_PROXY_PUB_KEY } from '@/files';
import { pveFetch } from '@/pve-utils';
import { scheduleSatelliteSync } from '@/satellite-sync';

export const MAX_SSH_KEYS = 10;

/** Same format as `ssh-keygen -lf`. Ignores the comment, so it identifies the key itself */
export function sshKeyFingerprint(key: string) {
	const parts = key.trim().split(/\s+/);
	const blob = Buffer.from(parts[1] ?? key, 'base64');
	return `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`;
}

/** Only accepts a single line, which also rules out every private key format */
export function isSshPublicKey(key: string) {
	if (/[\r\n]/.test(key)) return false;
	try {
		return !(sshutils.parseKey(key) instanceof Error);
	} catch {
		return false;
	}
}

/**
 * Replaces a container's keys with the result of `change`, which can throw to cancel.
 * The row is locked meanwhile, so simultaneous changes can't undo each other.
 */
export async function changeSshKeys(
	container: Pick<typeof schema.containersTable.$inferSelect, 'id' | 'node' | 'vmid' | 'username'>,
	change: (current: string[]) => string[]
) {
	const { containersTable } = schema;

	const keys = await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ ssh_keys: containersTable.ssh_keys })
			.from(containersTable)
			.where(eq(containersTable.id, container.id))
			.for('update');
		if (!row) throw new Error(`Container ${container.id} no longer exists`);

		const changed = change(row.ssh_keys);
		await tx
			.update(containersTable)
			.set({ ssh_keys: changed })
			.where(eq(containersTable.id, container.id));
		return changed;
	});
	scheduleSatelliteSync();

	if (container.vmid) {
		try {
			await pveFetch(`/nodes/${container.node}/lxc/${container.vmid}/config`, 'PUT', {
				'ssh-public-keys': `${BASTION_PROXY_PUB_KEY}\n${keys.join('\n')}`
			});
		} catch (error) {
			// The bastion checks keys against the database, so the change still applies
			console.error(`Failed to update container SSH keys for ${container.username}:`, error);
		}
	}
}

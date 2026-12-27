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

type Container = Pick<
	typeof schema.containersTable.$inferSelect,
	'id' | 'node' | 'vmid' | 'username'
>;

/** A change that isn't allowed, with a message that can be shown to the user */
export class SshKeyError extends Error {
	constructor(
		readonly code: 'CONFLICT' | 'NOT_FOUND',
		message: string
	) {
		super(message);
	}
}

/**
 * Replaces a container's keys with the result of `change`, which can throw to cancel.
 * The row is locked meanwhile, so simultaneous changes can't undo each other.
 */
async function changeSshKeys(container: Container, change: (current: string[]) => string[]) {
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

	return keys;
}

/** Adds a key that already passed `isSshPublicKey`. Throws an `SshKeyError` if it can't be added */
export function addSshKey(container: Container, key: string) {
	const fingerprint = sshKeyFingerprint(key);
	return changeSshKeys(container, (current) => {
		if (current.some((k) => sshKeyFingerprint(k) === fingerprint)) {
			throw new SshKeyError('CONFLICT', 'This key is already added');
		}
		if (current.length >= MAX_SSH_KEYS) {
			throw new SshKeyError('CONFLICT', `Maximum of ${MAX_SSH_KEYS} SSH keys allowed`);
		}
		return [...current, key];
	});
}

/** Throws an `SshKeyError` if the key can't be removed */
export function removeSshKey(container: Container, fingerprint: string) {
	return changeSshKeys(container, (current) => {
		const remaining = current.filter((key) => sshKeyFingerprint(key) !== fingerprint);
		if (remaining.length === current.length) throw new SshKeyError('NOT_FOUND', 'Key not found');
		if (!remaining.length) {
			throw new SshKeyError('CONFLICT', 'You must have at least one SSH key');
		}
		return remaining;
	});
}

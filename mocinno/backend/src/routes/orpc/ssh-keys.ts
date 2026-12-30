import { mcp } from '@orpc/mcp';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';
import { auth } from '@/modules/orpc';
import { messageOutput, withActiveContainer, withContainer } from '@/modules/orpc/container';
import {
	addSshKey,
	isSshPublicKey,
	MAX_SSH_KEYS,
	removeSshKey,
	SshKeyError,
	sshKeyFingerprint
} from '@/ssh-keys';

const tags = ['SSH Keys'];

const sshKeyOutput = z.object({
	key: z.string(),
	fingerprint: z.string().describe('SHA256 fingerprint, as shown by `ssh-keygen -lf`.')
});

// Changing keys controls who can log in to the container, so only listing them is an mcp tool
export default {
	list: withContainer
		.meta(
			auth({ requiredPerm: ['ssh-keys:read'] }),
			openapi({ method: 'GET', path: '/ssh-keys', summary: 'List your SSH keys', tags }),
			mcp.tool({
				name: 'ssh-keys-info',
				title: 'SSH Keys Info',
				description:
					'Get the SSH public keys that can log in to the container of the authenticated user'
			})
		)
		.output(z.array(sshKeyOutput))
		.handler(({ context: { container } }) =>
			container.ssh_keys.map((key) => ({ key, fingerprint: sshKeyFingerprint(key) }))
		),
	add: withActiveContainer
		.meta(
			auth({ requiredPerm: ['ssh-keys:write'] }),
			openapi({
				method: 'POST',
				path: '/ssh-keys',
				summary: 'Add an SSH key',
				description: `Lets the key log in to your container. You can have up to ${MAX_SSH_KEYS} keys.`,
				successStatus: 201,
				tags
			})
		)
		.errors({
			CONFLICT: { message: 'This key is already added.' }
		})
		.input(
			z.object({
				key: z
					.string()
					.trim()
					.max(16384)
					.refine(isSshPublicKey, 'Must be a valid SSH public key, on a single line')
					.describe('The public key, like `ssh-ed25519 AAAA... comment`.')
			})
		)
		.output(sshKeyOutput)
		.handler(async ({ input: { key }, context: { container }, errors }) => {
			try {
				await addSshKey(container, key);
			} catch (error) {
				if (error instanceof SshKeyError) throw errors.CONFLICT({ message: error.message });
				throw error;
			}
			return { key, fingerprint: sshKeyFingerprint(key) };
		}),
	remove: withActiveContainer
		.meta(
			auth({ requiredPerm: ['ssh-keys:write'] }),
			openapi({
				method: 'DELETE',
				// The + allows slashes, which fingerprints can contain
				path: '/ssh-keys/{+fingerprint}',
				summary: 'Remove an SSH key',
				description: "You can't remove your last key.",
				tags
			})
		)
		.errors({
			CONFLICT: { message: 'You must have at least one SSH key.' }
		})
		.input(
			z.object({
				fingerprint: z
					.string()
					.describe('The `fingerprint` of one of your keys, from `GET /ssh-keys`.')
			})
		)
		.output(messageOutput)
		.handler(async ({ input: { fingerprint }, context: { container }, errors }) => {
			try {
				await removeSshKey(container, fingerprint);
			} catch (error) {
				if (error instanceof SshKeyError) throw errors[error.code]({ message: error.message });
				throw error;
			}
			return { message: `SSH key removed: ${fingerprint}` };
		})
};

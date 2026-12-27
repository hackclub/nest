import { openapi } from '@orpc/openapi';
import { z } from 'zod';
import { auth } from '@/modules/orpc';
import { messageOutput, withActiveContainer, withContainer } from '@/modules/orpc/container';
import { changeSshKeys, isSshPublicKey, MAX_SSH_KEYS, sshKeyFingerprint } from '@/ssh-keys';

const tags = ['SSH Keys'];

const sshKeyOutput = z.object({
	key: z.string(),
	fingerprint: z.string().describe('SHA256 fingerprint, as shown by `ssh-keygen -lf`.')
});

// These control who can log in to the container, so they're deliberately not mcp tools
export default {
	list: withContainer
		.meta(
			auth({ requiredPerm: ['ssh-keys:read'] }),
			openapi({ method: 'GET', path: '/ssh-keys', summary: 'List your SSH keys', tags })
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
			const fingerprint = sshKeyFingerprint(key);

			await changeSshKeys(container, (current) => {
				if (current.some((k) => sshKeyFingerprint(k) === fingerprint)) throw errors.CONFLICT();
				if (current.length >= MAX_SSH_KEYS) {
					throw errors.CONFLICT({ message: `Maximum of ${MAX_SSH_KEYS} SSH keys allowed.` });
				}
				return [...current, key];
			});

			return { key, fingerprint };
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
			await changeSshKeys(container, (current) => {
				const remaining = current.filter((key) => sshKeyFingerprint(key) !== fingerprint);
				if (remaining.length === current.length) {
					throw errors.NOT_FOUND({ message: 'SSH key not found for this container.' });
				}
				if (!remaining.length) throw errors.CONFLICT();
				return remaining;
			});

			return { message: `SSH key removed: ${fingerprint}` };
		})
};

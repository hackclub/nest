import type { Perms } from '@mocinno/backend/permissions';

type StandardScope = 'openid' | 'profile' | 'email' | 'offline_access';

// Typed against the backend's permissions so a new one can't be added without a description
export const descriptions: Record<StandardScope | Perms, string> = {
	openid: 'Confirm your identity',
	profile: 'View your name and profile picture',
	email: 'View your email address',
	offline_access: "Keep its access while you're away",
	'containers:read': 'View your container and its status',
	'containers:write': 'Manage your container',
	'backup:read': 'View your backups',
	'backup:write': 'Replace your container with one of its backups',
	'domains:read': 'View your domains',
	'domains:write': 'Add and remove your domains',
	'projects:read': 'View your projects',
	'ssh-keys:read': 'View your SSH keys',
	'ssh-keys:write': 'Add and remove SSH keys that can log in to your container'
};

export function describeScopes(scope: string | null) {
	const scopes = new Set(scope?.split(' ').filter(Boolean));
	return [...scopes].map((name) => ({
		name,
		// Unknown scopes are still shown, by their raw name
		description: Object.hasOwn(descriptions, name)
			? descriptions[name as keyof typeof descriptions]
			: name
	}));
}

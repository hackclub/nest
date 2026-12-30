import { z } from 'zod';

// Used as-is for oauth scopes. Api keys store them grouped by resource,
// 'containers:read' is { containers: ['read'] }
export const perms = z.enum([
	'containers:read',
	'containers:write',
	'backup:read',
	'backup:write',
	'domains:read',
	'domains:write',
	'projects:read',
	'ssh-keys:read',
	'ssh-keys:write'
]);

export type Perms = z.infer<typeof perms>;

export const oauthScopes = z.enum([
	'openid',
	'profile',
	'email',
	'offline_access',
	...perms.options
]);

/** ['containers:read'] to { containers: ['read'] } */
export function groupPerms(list: Perms[]): Record<string, string[]> {
	const grouped: Record<string, string[]> = {};
	for (const perm of new Set(list)) {
		const [resource, action] = perm.split(':') as [string, string];
		grouped[resource] = [...(grouped[resource] ?? []), action];
	}
	return grouped;
}

/** { containers: ['read'] } to ['containers:read'] */
export function flattenPerms(grouped: Record<string, string[]> | null | undefined): string[] {
	return Object.entries(grouped ?? {}).flatMap(([resource, actions]) =>
		actions.map((action) => `${resource}:${action}`)
	);
}

// The ones used by procedures with mcp.tool meta in routes/orpc, advertised to mcp clients
export const mcpPerms: Perms[] = [
	'containers:read',
	'containers:write',
	'backup:read',
	'domains:read',
	'domains:write',
	'ssh-keys:read'
];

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

// The ones used by procedures with mcp.tool meta in routes/orpc, advertised to mcp clients
export const mcpPerms: Perms[] = [
	'containers:read',
	'containers:write',
	'backup:read',
	'domains:read',
	'domains:write',
	'ssh-keys:read'
];

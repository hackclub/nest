import type { Perms } from '@mocinno/backend/permissions';
import { z } from 'zod';

export const perms = z.toZod<Perms>()(
	z.enum([
		'containers:read',
		'containers:write',
		'backup:read',
		'backup:write',
		'domains:read',
		'domains:write',
		'projects:read',
		'ssh-keys:read',
		'ssh-keys:write'
	])
);

export const formSchema = z.object({
	name: z.string().trim().min(1, 'Name is required'),
	permissions: z.array(perms).min(1, 'Select at least one permission'),
	expiresInDays: z.number().int().min(1).max(365).nullable()
});

export type FormSchema = typeof formSchema;

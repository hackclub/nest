import { z } from 'zod';
import { perms } from '../api/schema';

export const accountScopes = z.enum(['openid', 'profile', 'email', 'offline_access']);

/** The form has one redirect URI per line */
export const splitUris = (value: string) =>
	value
		.split('\n')
		.map((uri) => uri.trim())
		.filter(Boolean);

export const formSchema = z
	.object({
		// Set when editing an existing client
		clientId: z.string(),
		name: z.string().trim().min(1, 'Name is required').max(100),
		uri: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'Enter a valid URL' })]),
		redirectUris: z
			.string()
			.refine((value) => splitUris(value).length > 0, 'Enter at least one redirect URI')
			.refine((value) => splitUris(value).every((uri) => URL.canParse(uri)), {
				error: 'Every line has to be a full URI, like https://example.com/callback'
			}),
		accountScopes: z.array(accountScopes),
		permissions: z.array(perms),
		public: z.boolean(),
		native: z.boolean()
	})
	.refine((data) => data.accountScopes.length + data.permissions.length > 0, {
		error: 'Select at least one scope or permission',
		path: ['permissions']
	});

export type FormSchema = typeof formSchema;

export type Credentials = { name: string; clientId: string; clientSecret?: string };

export type FormMessage = { text: string; credentials?: Credentials };

import { z } from 'zod';

export const formSchema = z.object({
	key: z.string().trim().min(1, 'SSH key is required.').max(16384, 'SSH key is too long.')
});

export type FormSchema = typeof formSchema;

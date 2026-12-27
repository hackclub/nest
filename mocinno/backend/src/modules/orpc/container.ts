import { z } from 'zod';
import { db } from '@/db';
import { getSuspensionMessage } from '@/pve-utils';
import { base, requireAuth } from '.';

export const messageOutput = z.object({ message: z.string() });

/** Needs a credential with the procedure's `auth` permissions, and loads its user's container */
export const withContainer = base
	.use(requireAuth)
	.errors({
		NOT_FOUND: { message: 'No container found for the user.' }
	})
	.use(async ({ context, errors, next }) => {
		const found = await db.query.containersTable.findFirst({
			where: { user_id: context.principal.user.id },
			with: { domains: true }
		});
		if (!found) throw errors.NOT_FOUND();

		const { domains, ...container } = found;
		return next({ context: { container, domains } });
	});

/** Like `withContainer`, but refuses suspended containers. Use it for anything that changes state */
export const withActiveContainer = withContainer.use(async ({ context, errors, next }) => {
	const suspension = await getSuspensionMessage(context.container);
	if (suspension) throw errors.FORBIDDEN({ message: suspension });
	return next();
});

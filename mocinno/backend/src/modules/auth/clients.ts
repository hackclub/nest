import { db } from '@/db';

/**
 * Access tokens are jwts, so they stay valid until they expire even if their client gets disabled
 * or deleted. Anything accepting them has to check this for revoking a client to work right away.
 */
export async function isOAuthClientActive(clientId: string): Promise<boolean> {
	const client = await db.query.oauthClient.findFirst({
		columns: { disabled: true },
		where: { clientId }
	});
	return !!client && !client.disabled;
}

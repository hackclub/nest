import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { db, schema } from '@/db';
import { MAIN_URL, NEST_ROLE, SATELLITE_SYNC_TOKEN } from '@/env';

const SSH_FAILURE_REASONS = [
	'no_keys',
	'key_rejected',
	'lookup_error',
	'suspended',
	'start_failed',
	'no_ip',
	'config_error',
	'terminal_failed'
] as const;

export type SshFailureReason = (typeof SSH_FAILURE_REASONS)[number];

export const sshEventSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('login'), containerId: z.int(), at: z.coerce.date() }),
	z.object({ kind: z.literal('failure'), reason: z.enum(SSH_FAILURE_REASONS), at: z.coerce.date() })
]);

async function reportToMain(event: z.input<typeof sshEventSchema>) {
	const res = await fetch(`${MAIN_URL}/api/internal/ssh-event`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${SATELLITE_SYNC_TOKEN}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(event),
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new Error(`Main rejected ssh event: ${res.status} - ${await res.text()}`);
}

// yyyy-mm-dd in server time, matching how unified stats bucket days
export const localDay = (d: Date) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function recordSshLogin(containerId: number, at = new Date()) {
	if (NEST_ROLE === 'satellite') return reportToMain({ kind: 'login', containerId, at });

	await Promise.all([
		db
			.insert(schema.sshActivityTable)
			.values({ container_id: containerId, day: localDay(at), first_at: at, last_at: at })
			.onConflictDoUpdate({
				target: [schema.sshActivityTable.container_id, schema.sshActivityTable.day],
				set: {
					connections: sql`${schema.sshActivityTable.connections} + 1`,
					last_at: at
				}
			}),
		db
			.update(schema.containersTable)
			.set({ last_ssh_at: at })
			.where(eq(schema.containersTable.id, containerId))
	]);
}

export async function recordSshFailure(reason: SshFailureReason, at = new Date()) {
	if (NEST_ROLE === 'satellite') return reportToMain({ kind: 'failure', reason, at });

	await db
		.insert(schema.sshFailuresTable)
		.values({ day: localDay(at), reason })
		.onConflictDoUpdate({
			target: [schema.sshFailuresTable.day, schema.sshFailuresTable.reason],
			set: { count: sql`${schema.sshFailuresTable.count} + 1` }
		});
}

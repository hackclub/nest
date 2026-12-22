import { gte, sql, sum, type SQL } from 'drizzle-orm';

import { db, schema } from '@/db';
import { localDay } from '@/ssh-activity';
import {
	type Bucket,
	dailyBuckets,
	localDate,
	monthlyBuckets,
	type UnifiedHistoryRange,
	weeklyBuckets
} from '@/unified';

const DAY = 24 * 60 * 60 * 1000;
const CACHE_MS = 5 * 60 * 1000;
const DAU_DAYS = 30;
const FAILURE_DAYS = 7;

export type FunnelRange = '30d' | '90d' | 'all';

export type Funnel = {
	signedUp: number;
	eligible: number;
	applied: number;
	appliedWithoutSignup: number;
	approved: number;
	legacy: number;
	containerOwners: number;
	pending: number;
	sshed: number;
	returned: number;
	shipped: number;
};

// `either` counts a person once if they SSHed in, used the dashboard, or both
export type ActiveCounts = { either: number; ssh: number; web: number };

// per bucket (30d by day, 6m by week, 1y by month): applications submitted, and applications
// approved (by review time, so an approval lands in the bucket it happened)
export type ApplicationsPoint = {
	start: string;
	end: string;
	applications: number;
	approved: number;
};

export type EngagementStats = {
	active: { today: ActiveCounts; week: ActiveCounts; month: ActiveCounts };
	daily: ({ day: string } & ActiveCounts)[];
	failures: { reason: string; count: number }[];
	funnel: Record<FunnelRange, Funnel>;
	medianReviewHours: number | null;
	applications: Record<UnifiedHistoryRange, ApplicationsPoint[]>;
	generatedAt: string;
};

const daysAgo = (now: Date, days: number) =>
	localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));

// ssh and web activity keyed by the same person: the container's user, or the container
// itself for older containers that were never linked to a user
const activity = (sinceDay: string) => sql`
	with act as (
		select coalesce('u:' || c.user_id, 'c:' || c.id::text) as who, s.day, s.last_at as seen_at,
			'ssh' as kind
		from ssh_activity s
		join containers c on c.id = s.container_id
		where s.day >= ${sinceDay}
		union all
		select 'u:' || w.user_id, w.day, w.first_at, 'web'
		from web_activity w
		where w.day >= ${sinceDay}
	)
`;

// either/ssh/web distinct-person counts under one filter; `prefix` is a fixed alias, never input
const counts = (prefix: string, where: SQL) => sql`
	count(distinct who) filter (where ${where})::int as ${sql.raw(`"${prefix}_either"`)},
	count(distinct who) filter (where ${where} and kind = 'ssh')::int as ${sql.raw(`"${prefix}_ssh"`)},
	count(distinct who) filter (where ${where} and kind = 'web')::int as ${sql.raw(`"${prefix}_web"`)}
`;

const pick = (row: Record<string, number>, prefix: string): ActiveCounts => ({
	either: row[`${prefix}_either`] ?? 0,
	ssh: row[`${prefix}_ssh`] ?? 0,
	web: row[`${prefix}_web`] ?? 0
});

async function getActive(now: Date) {
	const since = (days: number) => sql`day >= ${daysAgo(now, days)}`;
	const last24h = sql`seen_at >= ${new Date(now.getTime() - DAY)}`;

	const [row] = (await db.execute(sql`
		${activity(daysAgo(now, DAU_DAYS - 1))}
		select
			${counts('today', last24h)},
			${counts('week', since(6))},
			${counts('month', since(DAU_DAYS - 1))}
		from act
	`)) as Record<string, number>[];

	return { today: pick(row!, 'today'), week: pick(row!, 'week'), month: pick(row!, 'month') };
}

async function getDaily(now: Date) {
	// day::text so the date isn't turned into a utc-midnight Date and shifted
	const rows = (await db.execute(sql`
		${activity(daysAgo(now, DAU_DAYS - 1))}
		select day::text as day, ${counts('n', sql`true`)}
		from act
		group by day
	`)) as ({ day: string } & Record<string, number>)[];

	// fill in days with no activity so the chart has a continuous axis
	const byDay = new Map(rows.map((r) => [r.day, pick(r, 'n')]));
	return Array.from({ length: DAU_DAYS }, (_, i) => {
		const day = daysAgo(now, DAU_DAYS - 1 - i);
		return { day, ...(byDay.get(day) ?? { either: 0, ssh: 0, web: 0 }) };
	});
}

async function getFunnel(since: Date | null): Promise<Funnel> {
	const inWindow = (date: SQL) => (since ? sql`${date} >= ${since}` : sql`true`);

	const rows = (await db.execute(sql`
		with identity_links as (
			select account_id as sub, user_id from account where provider_id = 'hackclub'
			union all select sub, user_id from containers
			union all select sub, user_id from applications
		), known_users as (
			select sub, min(user_id) as user_id from identity_links
			where sub <> '' and user_id is not null
			group by sub having count(distinct user_id) = 1
		), application_records as (
			select a.*, coalesce('u:' || a.user_id, 'u:' || k.user_id, 'sub:' || nullif(a.sub, '')) as who
			from applications a left join known_users k on k.sub = a.sub
		), applicants as (
			select who, min(created_at) as first_application, bool_or(status in ('pending', 'failed')) as pending
			from application_records where who is not null group by who
		), owners as (
			select c.*, coalesce('u:' || c.user_id, 'u:' || k.user_id, 'sub:' || nullif(c.sub, ''),
				'c:' || c.id::text) as who
			from containers c left join known_users k on k.sub = c.sub
		), people as (
			select who, u.id is not null and ${inWindow(sql`u.created_at`)} as signed_up,
				u.verification_status = 'verified' as verified,
				a.who is not null and ${inWindow(sql`coalesce(u.created_at, a.first_application, c.created_at)`)} as applied,
				a.pending, c.id as container_id,
				c.id is not null and case when a.who is null then ${inWindow(sql`c.created_at`)}
					else ${inWindow(sql`coalesce(u.created_at, a.first_application, c.created_at)`)} end as has_container,
				coalesce(u.email, (
					select r.email from application_records r where r.who = c.who and r.email <> ''
					order by r.created_at desc nulls last, r.id desc limit 1
				)) as email
			from (select *, 'u:' || id as who from "user") u
			full join applicants a using (who)
			full join owners c using (who)
		)
		select
			count(*) filter (where signed_up)::int as "signedUp",
			count(*) filter (where (signed_up and verified) or applied)::int as eligible,
			count(*) filter (where applied)::int as applied,
			count(*) filter (where applied and not signed_up)::int as "appliedWithoutSignup",
			count(*) filter (where has_container and applied)::int as approved,
			count(*) filter (where has_container and not applied)::int as legacy,
			count(*) filter (where has_container)::int as "containerOwners",
			count(*) filter (where applied and pending and container_id is null)::int as pending,
			count(*) filter (where has_container and ssh_days > 0)::int as sshed,
			count(*) filter (where has_container and ssh_days > 1)::int as returned,
			count(*) filter (where has_container and exists (
				select 1 from unified_ships us where us.email = lower(trim(people.email))
			))::int as shipped
		from people
		left join (
			select container_id, count(*) as ssh_days from ssh_activity group by container_id
		) ssh using (container_id)
	`)) as Funnel[];

	return rows[0]!;
}

async function getApplicationsOverTime(
	now: Date
): Promise<Record<UnifiedHistoryRange, ApplicationsPoint[]>> {
	const ranges: Record<UnifiedHistoryRange, Bucket[]> = {
		'30d': dailyBuckets(now, 30),
		'6m': weeklyBuckets(now, 26),
		'1y': monthlyBuckets(now, 12)
	};
	const earliest = new Date(
		Math.min(...Object.values(ranges).map((buckets) => buckets[0]!.start.getTime()))
	);

	const rows = (await db.execute(sql`
		select created_at, case when status = 'approved' then reviewed_at end as approved_at
		from applications
		where created_at >= ${earliest} or (status = 'approved' and reviewed_at >= ${earliest})
	`)) as { created_at: Date | string | null; approved_at: Date | string | null }[];
	const ms = (d: Date | string | null) => (d == null ? null : new Date(d).getTime());
	const applied = rows.map((r) => ms(r.created_at)).filter((t): t is number => t !== null);
	const approved = rows.map((r) => ms(r.approved_at)).filter((t): t is number => t !== null);
	const between = (list: number[], from: number, to: number) =>
		list.filter((t) => t >= from && t < to).length;

	const build = (buckets: Bucket[]) =>
		buckets.map(({ start, end }) => ({
			start: localDate(start),
			end: localDate(end),
			applications: between(applied, start.getTime(), end.getTime()),
			approved: between(approved, start.getTime(), end.getTime())
		}));

	return { '30d': build(ranges['30d']), '6m': build(ranges['6m']), '1y': build(ranges['1y']) };
}

async function getMedianReviewHours(since: Date) {
	const rows = (await db.execute(sql`
		select percentile_cont(0.5) within group (
			order by extract(epoch from (reviewed_at - created_at)) / 3600
		) as hours
		from applications
		where reviewed_at is not null and reviewed_at >= ${since}
	`)) as { hours: number | null }[];
	const hours = rows[0]?.hours;
	return hours == null ? null : Math.round(Number(hours) * 10) / 10;
}

export async function computeEngagementStats(now = new Date()): Promise<EngagementStats> {
	const [
		active,
		daily,
		failureRows,
		funnelAll,
		funnel90,
		funnel30,
		medianReviewHours,
		applications
	] = await Promise.all([
		getActive(now),
		getDaily(now),
		db
			.select({
				reason: schema.sshFailuresTable.reason,
				count: sql<number>`${sum(schema.sshFailuresTable.count)}::int`
			})
			.from(schema.sshFailuresTable)
			.where(gte(schema.sshFailuresTable.day, daysAgo(now, FAILURE_DAYS - 1)))
			.groupBy(schema.sshFailuresTable.reason),
		getFunnel(null),
		getFunnel(new Date(now.getTime() - 90 * DAY)),
		getFunnel(new Date(now.getTime() - 30 * DAY)),
		getMedianReviewHours(new Date(now.getTime() - 30 * DAY)),
		getApplicationsOverTime(now)
	]);

	return {
		active,
		daily,
		failures: failureRows.sort((a, b) => b.count - a.count),
		funnel: { all: funnelAll, '90d': funnel90, '30d': funnel30 },
		medianReviewHours,
		applications,
		generatedAt: now.toISOString()
	};
}

let cached: { stats: EngagementStats; at: number } | null = null;

export async function getEngagementStats(): Promise<EngagementStats> {
	if (cached && Date.now() - cached.at < CACHE_MS) return cached.stats;
	const stats = await computeEngagementStats();
	cached = { stats, at: Date.now() };
	return stats;
}

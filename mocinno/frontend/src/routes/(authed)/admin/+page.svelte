<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import ShippersHero from '#lib/components/shippers-hero.svelte';
	import ActivityChart from '#lib/components/activity-chart.svelte';
	import EngagementFunnel from '#lib/components/engagement-funnel.svelte';
	import UnifiedBreakdownChart from '#lib/components/unified-breakdown-chart.svelte';
	import UnifiedHistoryChart from '#lib/components/unified-history-chart.svelte';
	import UnifiedLastShippedChart from '#lib/components/unified-last-shipped-chart.svelte';
	import ParticipationChart from '#lib/components/project-participation-chart.svelte';

	let { data } = $props();

	const unified = $derived(data.unified);
	const engagement = $derived(data.engagement);
	const projectStats = $derived(data.projectStats);

	const usersStale = $derived(unified.usersWithProjects - unified.usersRecent);
	const usersNone = $derived(unified.totalUsers - unified.usersWithProjects);

	const ACTIVE_TILES = [
		{ key: 'today', label: 'Active today' },
		{ key: 'week', label: 'Active, last 7 days' },
		{ key: 'month', label: 'Active, last 30 days' }
	] as const;

	const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
	function ago(iso: string | null) {
		if (!iso) return 'never';
		const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
		const units: [Intl.RelativeTimeFormatUnit, number][] = [
			['day', 86400],
			['hour', 3600],
			['minute', 60]
		];
		for (const [unit, size] of units) {
			if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
		}
		return 'just now';
	}
</script>

<Head title="Stats" />

<div class="flex flex-1 flex-col gap-4">
	<div>
		<h2 class="text-2xl font-bold tracking-tight">Stats</h2>
		<p class="mt-1 text-sm text-muted-foreground">
			Ships last synced from Unified {ago(unified.lastSync)} · activity updated {ago(
				engagement.generatedAt
			)}
		</p>
	</div>

	{#if !unified.backfill?.startsWith('finished')}
		<p class="rounded-md border border-border bg-muted p-4 text-sm text-muted-foreground">
			{unified.backfill
				? `The one-time Unified backfill ${unified.backfill}, but hasn't finished.`
				: 'The one-time Unified backfill has not been run.'} Only projects approved in the last 90 days
			are counted until it does (<code>bun run unified:backfill</code>).
		</p>
	{/if}

	{#if unified.sourceError}
		<p
			class="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
		>
			{unified.sourceError}
		</p>
	{/if}

	<ShippersHero
		value={unified.usersRecent}
		totalUsers={unified.totalUsers}
		trend={unified.history['6m']}
		baseline={unified.history['30d'][0]}
	/>

	<div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
		{#each ACTIVE_TILES as tile (tile.key)}
			{@const counts = engagement.active[tile.key]}
			<div class="rounded-md border border-border p-4">
				<h4 class="text-sm font-medium text-muted-foreground">{tile.label}</h4>
				<p class="text-2xl font-semibold">{counts.either.toLocaleString()}</p>
				<p class="text-xs text-muted-foreground tabular-nums">
					{counts.ssh.toLocaleString()} SSH · {counts.web.toLocaleString()} dashboard
				</p>
			</div>
		{/each}
		<div class="rounded-md border border-border p-4">
			<h4 class="text-sm font-medium text-muted-foreground">New Nest users, last 30 days</h4>
			<p class="text-2xl font-semibold">
				{engagement.funnel['30d'].containerOwners.toLocaleString()}
			</p>
			<p class="text-xs text-muted-foreground">
				{#if engagement.medianReviewHours !== null}
					Median review time {engagement.medianReviewHours}h
				{:else}
					Got a container
				{/if}
			</p>
		</div>
	</div>

	<Separator class="my-2" />
	<h3 class="text-lg font-semibold tracking-tight">Shipping</h3>

	<div class="rounded-md border border-border p-4">
		<UnifiedHistoryChart history={unified.history} />
	</div>

	<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
		<div class="rounded-md border border-border p-4 md:col-span-2">
			<UnifiedLastShippedChart points={unified.lastShipped} />
		</div>
		<div class="rounded-md border border-border p-4">
			<h4 class="mb-4 text-sm font-medium text-muted-foreground">Nest users in Unified</h4>
			<UnifiedBreakdownChart recent={unified.usersRecent} stale={usersStale} none={usersNone} />
		</div>
	</div>

	<Separator class="my-2" />
	<h3 class="text-lg font-semibold tracking-tight">Activity</h3>

	<div class="rounded-md border border-border p-4">
		<ActivityChart daily={engagement.daily} />
	</div>

	<div class="rounded-md border border-border p-4">
		<EngagementFunnel funnel={engagement.funnel} />
	</div>

	<Separator class="my-2" />
	<h3 class="text-lg font-semibold tracking-tight">Projects</h3>
	<p class="-mt-3 text-sm text-muted-foreground">
		What people are running in their containers
	</p>

	<div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
		<div class="rounded-md border border-border p-4">
			<h4 class="text-sm font-medium text-muted-foreground">Total projects</h4>
			<p class="text-2xl font-semibold">{projectStats.totalProjects.toLocaleString()}</p>
		</div>
		<div class="rounded-md border border-border p-4">
			<h4 class="text-sm font-medium text-muted-foreground">Containers with a project</h4>
			<p class="text-2xl font-semibold">
				{projectStats.containersWithProjects.toLocaleString()}
				<span class="text-sm font-normal text-muted-foreground"
					>/ {projectStats.containersTotal.toLocaleString()}</span
				>
			</p>
		</div>
		<div class="rounded-md border border-border p-4">
			<h4 class="text-sm font-medium text-muted-foreground">Avg. per user</h4>
			<p class="text-2xl font-semibold">
				{projectStats.containersWithProjects > 0
					? (projectStats.totalProjects / projectStats.containersWithProjects).toFixed(1)
					: '0'}
			</p>
		</div>
		<div class="rounded-md border border-border p-4">
			<h4 class="text-sm font-medium text-muted-foreground">Added last 7 days</h4>
			<p class="text-2xl font-semibold">
				{projectStats.addedLast7Days}
				<span class="text-sm font-normal text-muted-foreground"
					>/ {projectStats.addedLast30Days} in 30d</span
				>
			</p>
		</div>
	</div>

	<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
		<div class="rounded-md border border-border p-4">
			<h4 class="mb-4 text-sm font-medium text-muted-foreground">Participation</h4>
			<ParticipationChart
				withProjects={projectStats.containersWithProjects}
				withoutProjects={projectStats.containersWithoutProjects}
			/>
		</div>

		<div class="rounded-md border border-border p-4">
			<h4 class="mb-4 text-sm font-medium text-muted-foreground">Repository hosts</h4>
			{#if projectStats.topHosts.length > 0}
				{@const max = Math.max(...projectStats.topHosts.map((h) => h.total))}
				<ul class="flex flex-col gap-2">
					{#each projectStats.topHosts as host (host.host)}
						<li class="flex items-center gap-3 text-sm">
							<span class="w-32 shrink-0 truncate text-muted-foreground" title={host.host}>
								{host.host}
							</span>
							<span class="h-2 flex-1 overflow-hidden rounded-sm bg-muted">
								<span
									class="block h-full rounded-sm"
									style="width: {(host.total / max) * 100}%; background: var(--chart-2)"
								></span>
							</span>
							<span class="w-8 shrink-0 text-end font-medium tabular-nums">{host.total}</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-muted-foreground">No projects yet.</p>
			{/if}
		</div>
	</div>
</div>

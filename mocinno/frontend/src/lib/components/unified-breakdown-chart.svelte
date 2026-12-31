<script lang="ts">
	import { BarChart } from 'layerchart';

	import * as Chart from '#lib/components/ui/chart/index.js';
	import { unifiedThemes } from './unified-chart-colors.js';

	type Counts = { recent: number; stale: number; none: number; suspended: number };

	let { recent, stale, none, suspended }: Counts = $props();

	const chartConfig = {
		recent: { label: 'Projects in last 90d', theme: unifiedThemes.recent },
		stale: { label: 'Projects, older than 90d', theme: unifiedThemes.stale },
		none: { label: 'No projects', theme: unifiedThemes.none },
		suspended: { label: 'No projects, suspended', theme: unifiedThemes.suspended }
	} satisfies Chart.ChartConfig;

	const KEYS = ['recent', 'stale', 'none', 'suspended'] as const;
	const series = KEYS.map((key) => ({
		key,
		label: chartConfig[key].label,
		color: `var(--color-${key})`
	}));

	const counts = $derived<Counts>({ recent, stale, none, suspended });
	const total = $derived(recent + stale + none + suspended);
	const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
</script>

<Chart.Container config={chartConfig} class="aspect-auto w-full flex-col gap-4">
	<div>
		<span class="text-3xl font-bold text-foreground">{pct(recent)}%</span>
		<span class="text-sm text-muted-foreground">active in 90d</span>
	</div>

	{#if total > 0}
		<div
			class="h-10 w-full"
			role="img"
			aria-label="Nest users split by whether they have a project in Unified, and how recent it is"
		>
			<BarChart
				data={[counts]}
				orientation="horizontal"
				y={() => 'users'}
				xDomain={[0, total]}
				xNice={false}
				{series}
				seriesLayout="stack"
				bandPadding={0}
				axis={false}
				grid={false}
				rule={false}
				highlight={false}
				padding={0}
				props={{ bars: { stroke: 'var(--background)', strokeWidth: 1 } }}
			>
				{#snippet tooltip()}
					<Chart.Tooltip hideLabel class="min-w-56" />
				{/snippet}
			</BarChart>
		</div>
	{:else}
		<div class="h-10 w-full rounded-sm bg-muted"></div>
	{/if}

	<ul class="flex w-full flex-col gap-2">
		{#each series as s (s.key)}
			<li class="flex items-start gap-2 text-sm">
				<span
					class="mt-1 inline-block size-3 shrink-0 rounded-sm"
					style="background: {s.color}"
					aria-hidden="true"
				></span>
				<span class="min-w-0 text-muted-foreground">{s.label}</span>
				<span class="ms-auto shrink-0 font-medium whitespace-nowrap text-foreground tabular-nums">
					{counts[s.key].toLocaleString()}
					<span class="text-muted-foreground">({pct(counts[s.key])}%)</span>
				</span>
			</li>
		{/each}
		<li class="mt-1 flex items-center gap-2 border-t border-border pt-2 text-sm">
			<span class="text-muted-foreground">Total nest users</span>
			<span class="ms-auto shrink-0 font-medium text-foreground tabular-nums">
				{total.toLocaleString()}
			</span>
		</li>
	</ul>
</Chart.Container>

<script lang="ts">
	import { BarChart } from 'layerchart';

	import * as Chart from '#lib/components/ui/chart/index.js';
	import { unifiedThemes } from './unified-chart-colors.js';

	type Point = { start: string; end: string; users: number };
	let { points }: { points: Point[] } = $props();
	let showTable = $state(false);
	const total = $derived(points.reduce((sum, point) => sum + point.users, 0));
	const label = (day: string) => {
		const [year, month, date] = day.split('-').map(Number);
		return new Date(year, month - 1, date).toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric'
		});
	};
	const period = (point: Point) => `${label(point.start)} – ${label(point.end)}`;
	const tooltipLabel = (start: string) => {
		const point = points.find((p) => p.start === start);
		return point ? period(point) : label(start);
	};

	const chartConfig = {
		users: { label: 'Users last shipped', theme: unifiedThemes.recent }
	} satisfies Chart.ChartConfig;
	const series = [{ key: 'users', label: chartConfig.users.label, color: 'var(--color-users)' }];
</script>

<Chart.Container config={chartConfig} class="aspect-auto w-full flex-col gap-4">
	<h4 class="text-sm font-medium text-muted-foreground">Last shipped at</h4>
	{#if total === 0}
		<p class="flex h-60 items-center justify-center text-sm text-muted-foreground">
			No users shipped in the past 3 months
		</p>
	{:else}
		<div
			class="h-60 w-full"
			role="img"
			aria-label="Users by the week of their most recent ship in the past three months"
		>
			<BarChart
				data={points}
				x="start"
				{series}
				bandPadding={0.35}
				yNice
				padding={{ top: 8, bottom: 20, left: 40 }}
				props={{
					bars: { stroke: 'var(--background)', strokeWidth: 1 },
					xAxis: { format: label, tickOcclusion: true },
					yAxis: { format: (n: number) => n.toLocaleString() }
				}}
			>
				{#snippet tooltip()}
					<Chart.Tooltip labelFormatter={tooltipLabel} />
				{/snippet}
			</BarChart>
		</div>
	{/if}
	{#if points.length > 0}
		<div>
			<button
				type="button"
				class="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
				aria-expanded={showTable}
				onclick={() => (showTable = !showTable)}
			>
				{showTable ? 'Hide table' : 'Show as table'}
			</button>
			{#if showTable}
				<table class="mt-2 w-full text-sm">
					<thead>
						<tr class="border-b border-border text-left text-muted-foreground">
							<th class="pb-2 font-medium">Latest ship</th>
							<th class="pb-2 text-end font-medium">Users</th>
						</tr>
					</thead>
					<tbody>
						{#each [...points].reverse() as point (point.start)}
							<tr class="border-b border-border last:border-0">
								<td class="py-1.5">{period(point)}</td>
								<td class="py-1.5 text-end tabular-nums">
									{point.users.toLocaleString()}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>
	{/if}
</Chart.Container>

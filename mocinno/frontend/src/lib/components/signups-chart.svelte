<script lang="ts">
	import { BarChart, Tooltip } from 'layerchart';

	type Point = { start: string; end: string; signups: number; total: number };
	type Range = '30d' | '6m' | '1y';

	let { signups }: { signups: Record<Range, Point[]> } = $props();

	// labelEvery: one x-axis label per this many bars, counted back from the latest
	const RANGES: { key: Range; label: string; unit: string; labelEvery: number }[] = [
		{ key: '30d', label: '30 days', unit: 'day', labelEvery: 5 },
		{ key: '6m', label: '6 months', unit: 'week', labelEvery: 4 },
		{ key: '1y', label: '1 year', unit: 'month', labelEvery: 1 }
	];

	let range = $state<Range>('30d');
	let showTable = $state(false);

	const points = $derived(signups[range]);
	const current = $derived(RANGES.find((r) => r.key === range)!);
	const inRange = $derived(points.reduce((n, p) => n + p.signups, 0));
	const totalNow = $derived(points.at(-1)?.total ?? 0);
	const xTicks = $derived(
		points.filter((_, i) => (points.length - 1 - i) % current.labelEvery === 0).map((p) => p.start)
	);

	const parseDay = (value: string) => {
		const [y, m, d] = value.split('-').map(Number);
		return new Date(y, m - 1, d);
	};

	const axisLabel = (start: string) =>
		parseDay(start).toLocaleDateString(
			undefined,
			range === '1y' ? { month: 'short' } : { month: 'short', day: 'numeric' }
		);

	const fullLabel = (p: Point) => {
		const date = parseDay(p.start);
		if (range === '1y')
			return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
		const day = date.toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
		return range === '6m' ? `Week of ${day}` : day;
	};
</script>

<div class="signups-chart flex flex-col gap-4">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<h4 class="text-sm font-medium text-muted-foreground">New accounts per {current.unit}</h4>
			<p class="mt-1 text-2xl font-semibold tabular-nums">
				{inRange.toLocaleString()}
				<span class="text-sm font-normal text-muted-foreground">
					in the last {current.label} · {totalNow.toLocaleString()} total
				</span>
			</p>
		</div>
		<div class="inline-flex rounded-md border border-border p-0.5" role="group" aria-label="Range">
			{#each RANGES as r (r.key)}
				<button
					type="button"
					class="rounded-sm px-2.5 py-1 text-xs font-medium transition-colors {range === r.key
						? 'bg-accent text-accent-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
					aria-pressed={range === r.key}
					onclick={() => (range = r.key)}
				>
					{r.label}
				</button>
			{/each}
		</div>
	</div>

	<div
		class="h-50"
		role="img"
		aria-label="New accounts per {current.unit} over the last {current.label}"
	>
		{#if points.length === 0}
			<p class="flex h-full items-center justify-center text-sm text-muted-foreground">
				No data yet
			</p>
		{:else}
			<BarChart
				data={points}
				x="start"
				y="signups"
				series={[
					{ key: 'signups', value: 'signups', label: 'New accounts', color: 'var(--signups-bar)' }
				]}
				bandPadding={0.3}
				padding={{ top: 8, right: 4, bottom: 24, left: 40 }}
				props={{
					xAxis: { format: axisLabel, ticks: xTicks, tickLength: 0, tickLabelProps: { dy: 6 } },
					bars: { strokeWidth: 0 },
					yAxis: { format: (v: number) => v.toLocaleString(), tickLength: 0 },
					grid: { x: false, y: { dashArray: '2 3' } }
				}}
			>
				{#snippet tooltip()}
					<Tooltip.Root variant="none">
						{#snippet children({ data }: { data: Point })}
							<div
								class="w-44 rounded-md border border-border bg-popover p-2.5 text-xs text-popover-foreground shadow-md"
							>
								<p class="mb-1 font-medium">{fullLabel(data)}</p>
								<ul class="flex flex-col gap-0.5">
									<li class="flex gap-2">
										<span class="font-semibold tabular-nums">{data.signups.toLocaleString()}</span>
										<span class="ms-auto">New accounts</span>
									</li>
									<li class="flex gap-2 text-muted-foreground">
										<span class="tabular-nums">{data.total.toLocaleString()}</span>
										<span class="ms-auto">Total by end</span>
									</li>
								</ul>
							</div>
						{/snippet}
					</Tooltip.Root>
				{/snippet}
			</BarChart>
		{/if}
	</div>

	<div>
		<button
			type="button"
			class="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
			onclick={() => (showTable = !showTable)}
		>
			{showTable ? 'Hide table' : 'Show as table'}
		</button>

		{#if showTable}
			<div class="mt-2 max-h-72 overflow-auto">
				<table class="w-full text-sm">
					<thead class="sticky top-0 bg-background">
						<tr class="border-b border-border text-left text-muted-foreground">
							<th class="pb-2 font-medium"
								>{range === '1y' ? 'Month' : range === '6m' ? 'Week' : 'Day'}</th
							>
							<th class="pb-2 text-end font-medium">New accounts</th>
							<th class="pb-2 text-end font-medium">Total</th>
						</tr>
					</thead>
					<tbody>
						{#each [...points].reverse() as p (p.start)}
							<tr class="border-b border-border last:border-0">
								<td class="py-1.5">{fullLabel(p)}</td>
								<td class="py-1.5 text-end tabular-nums">{p.signups.toLocaleString()}</td>
								<td class="py-1.5 text-end tabular-nums">{p.total.toLocaleString()}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

<style>
	/* same per-theme step as the primary series in the other admin charts */
	.signups-chart {
		--signups-bar: var(--chart-2);
		/* layerchart's own colour slots, mapped onto the app theme */
		--color-surface-100: var(--background);
		--color-surface-200: var(--muted);
		--color-surface-content: var(--muted-foreground);
	}

	:global(.dark) .signups-chart {
		--signups-bar: var(--chart-1);
	}
</style>

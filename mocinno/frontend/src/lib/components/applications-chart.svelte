<script lang="ts">
	import { LineChart, Tooltip } from 'layerchart';

	type Point = { start: string; end: string; applications: number; approved: number };
	type Range = '30d' | '6m' | '1y';
	type Key = 'applications' | 'approved';

	let { applications }: { applications: Record<Range, Point[]> } = $props();

	// labelEvery: one x-axis label per this many points, counted back from the latest
	const RANGES: { key: Range; label: string; unit: string; labelEvery: number }[] = [
		{ key: '30d', label: '30 days', unit: 'day', labelEvery: 5 },
		{ key: '6m', label: '6 months', unit: 'week', labelEvery: 4 },
		{ key: '1y', label: '1 year', unit: 'month', labelEvery: 1 }
	];

	const SERIES: { key: Key; label: string; color: string }[] = [
		{ key: 'applications', label: 'Applications', color: 'var(--applications-line)' },
		{ key: 'approved', label: 'Approved', color: 'var(--approved-line)' }
	];

	let range = $state<Range>('30d');
	let showTable = $state(false);

	const parseDay = (value: string) => {
		const [y, m, d] = value.split('-').map(Number);
		return new Date(y, m - 1, d);
	};

	const current = $derived(RANGES.find((r) => r.key === range)!);
	// dates rather than strings so the x-axis is a time scale and the lines run edge to edge
	const points = $derived(applications[range].map((p) => ({ ...p, date: parseDay(p.start) })));
	const total = (key: Key) => points.reduce((n, p) => n + p[key], 0);
	const appliedInRange = $derived(total('applications'));
	const approvedInRange = $derived(total('approved'));
	const xTicks = $derived(
		points.filter((_, i) => (points.length - 1 - i) % current.labelEvery === 0).map((p) => p.date)
	);

	const axisLabel = (date: Date) =>
		date.toLocaleDateString(
			undefined,
			range === '1y' ? { month: 'short' } : { month: 'short', day: 'numeric' }
		);

	const fullLabel = (date: Date) => {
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

<div class="applications-chart flex flex-col gap-4">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<h4 class="text-sm font-medium text-muted-foreground">
				Applications and approvals per {current.unit}
			</h4>
			<p class="mt-1 text-2xl font-semibold tabular-nums">
				{appliedInRange.toLocaleString()}
				<span class="text-sm font-normal text-muted-foreground">
					applications · {approvedInRange.toLocaleString()} approved in the last {current.label}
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

	<ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
		{#each SERIES as s (s.key)}
			<li class="flex items-center gap-1.5">
				<span class="h-0.5 w-4 rounded-full" style="background: {s.color}"></span>
				{s.label}
			</li>
		{/each}
	</ul>

	<div
		class="h-50"
		role="img"
		aria-label="Applications and approvals per {current.unit} over the last {current.label}"
	>
		{#if points.length === 0}
			<p class="flex h-full items-center justify-center text-sm text-muted-foreground">
				No data yet
			</p>
		{:else}
			<LineChart
				data={points}
				x="date"
				series={SERIES.map((s) => ({ key: s.key, value: s.key, label: s.label, color: s.color }))}
				yDomain={[0, null]}
				yNice
				padding={{ top: 8, right: 8, bottom: 24, left: 40 }}
				props={{
					xAxis: { format: axisLabel, ticks: xTicks, tickLength: 0, tickLabelProps: { dy: 6 } },
					yAxis: { format: (v: number) => v.toLocaleString(), tickLength: 0 },
					grid: { x: false, y: { dashArray: '2 3' } },
					spline: { strokeWidth: 2 }
				}}
			>
				{#snippet tooltip()}
					<Tooltip.Root variant="none">
						{#snippet children({ data }: { data: Point & { date: Date } })}
							<div
								class="w-44 rounded-md border border-border bg-popover p-2.5 text-xs text-popover-foreground shadow-md"
							>
								<p class="mb-1 font-medium">{fullLabel(data.date)}</p>
								<ul class="flex flex-col gap-0.5">
									{#each SERIES as s (s.key)}
										<li class="flex items-center gap-2">
											<span class="size-2 rounded-full" style="background: {s.color}"></span>
											<span class="font-semibold tabular-nums">{data[s.key].toLocaleString()}</span>
											<span class="ms-auto">{s.label}</span>
										</li>
									{/each}
								</ul>
							</div>
						{/snippet}
					</Tooltip.Root>
				{/snippet}
			</LineChart>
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
							{#each SERIES as s (s.key)}
								<th class="pb-2 text-end font-medium">{s.label}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each [...points].reverse() as p (p.start)}
							<tr class="border-b border-border last:border-0">
								<td class="py-1.5">{fullLabel(p.date)}</td>
								{#each SERIES as s (s.key)}
									<td class="py-1.5 text-end tabular-nums">{p[s.key].toLocaleString()}</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

<style>
	/* same validated per-theme pairing as the two-series unified charts */
	.applications-chart {
		--applications-line: var(--chart-2);
		--approved-line: var(--chart-5);
		/* layerchart's own colour slots, mapped onto the app theme */
		--color-surface-100: var(--background);
		--color-surface-200: var(--muted);
		--color-surface-content: var(--muted-foreground);
	}

	:global(.dark) .applications-chart {
		--applications-line: var(--chart-1);
		--approved-line: var(--chart-2);
	}
</style>

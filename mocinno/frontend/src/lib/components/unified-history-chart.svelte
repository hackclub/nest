<script lang="ts">
	import { BarChart } from 'layerchart';

	import * as Chart from '#lib/components/ui/chart/index.js';
	import { unifiedThemes } from './unified-chart-colors.js';

	type Point = {
		start: string;
		end: string;
		recent: number;
		stale: number;
		none: number;
		suspended: number;
	};
	type Range = '30d' | '6m' | '1y';

	let { history }: { history: Record<Range, Point[]> } = $props();

	const RANGES: { key: Range; label: string }[] = [
		{ key: '30d', label: '30 days' },
		{ key: '6m', label: '6 months' },
		{ key: '1y', label: '1 year' }
	];

	const chartConfig = {
		recent: { label: 'Shipped in last 90d', theme: unifiedThemes.recent },
		stale: { label: 'Shipped, older than 90d', theme: unifiedThemes.stale },
		none: { label: 'Never shipped', theme: unifiedThemes.none },
		suspended: { label: 'Never shipped, suspended', theme: unifiedThemes.suspended }
	} satisfies Chart.ChartConfig;

	// stacked bottom to top, so the group we care about sits on the baseline
	const KEYS = ['recent', 'stale', 'none', 'suspended'] as const;
	const series = KEYS.map((key) => ({
		key,
		label: chartConfig[key].label,
		color: `var(--color-${key})`
	}));

	let range = $state<Range>('30d');
	let showTable = $state(false);

	const points = $derived(history[range]);

	const parseDay = (value: string) => {
		const [y, m, d] = value.split('-').map(Number);
		return new Date(y, m - 1, d);
	};

	const axisLabel = (start: string) => {
		const date = parseDay(start);
		return range === '1y'
			? date.toLocaleDateString(undefined, { month: 'short' })
			: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	};

	const fullLabel = (start: string) => {
		const date = parseDay(start);
		if (range === '1y')
			return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
		const day = date.toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
		return range === '6m' ? `Week of ${day}` : day;
	};

	const total = (p: Point) => p.recent + p.stale + p.none + p.suspended;
	const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

	const tooltipLabel = (start: string) => {
		const point = points.find((p) => p.start === start);
		return point
			? `${fullLabel(start)} · ${total(point).toLocaleString()} users`
			: fullLabel(start);
	};
</script>

<Chart.Container config={chartConfig} class="aspect-auto w-full flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h4 class="text-sm font-medium text-muted-foreground">Nest users over time</h4>
		<div class="inline-flex rounded-md border border-border p-0.5">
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

	<ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
		{#each series as s (s.key)}
			<li class="flex items-center gap-2 text-muted-foreground">
				<span
					class="inline-block size-3 rounded-sm"
					style="background: {s.color}"
					aria-hidden="true"
				></span>
				{s.label}
			</li>
		{/each}
	</ul>

	{#if points.length === 0}
		<p class="flex h-60 items-center justify-center text-sm text-muted-foreground">No data yet</p>
	{:else}
		<div
			class="h-60 w-full"
			role="img"
			aria-label="Nest users per period, split by whether and how recently they shipped a project"
		>
			<BarChart
				data={points}
				x="start"
				{series}
				seriesLayout="stack"
				bandPadding={0.3}
				yNice
				padding={{ top: 8, bottom: 20, left: 40 }}
				props={{
					bars: { stroke: 'var(--background)', strokeWidth: 1 },
					xAxis: { format: axisLabel, tickOcclusion: true },
					yAxis: { format: (n: number) => n.toLocaleString() }
				}}
			>
				{#snippet tooltip()}
					<Chart.Tooltip labelFormatter={tooltipLabel} class="min-w-56">
						{#snippet formatter({ value, name, item, payload })}
							{@const sum = payload.reduce((acc, s) => acc + Number(s.value), 0)}
							<span
								class="size-2.5 shrink-0 rounded-[2px]"
								style="background: {item.color}"
								aria-hidden="true"
							></span>
							<span class="text-muted-foreground">{name}</span>
							<span class="ms-auto font-medium text-foreground tabular-nums">
								{Number(value).toLocaleString()}
								<span class="text-muted-foreground">({pct(Number(value), sum)}%)</span>
							</span>
						{/snippet}
					</Chart.Tooltip>
				{/snippet}
			</BarChart>
		</div>
	{/if}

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
							<th class="pb-2 font-medium">Period</th>
							{#each series as s (s.key)}
								<th class="pb-2 text-end font-medium">{s.label}</th>
							{/each}
							<th class="pb-2 text-end font-medium">Total</th>
						</tr>
					</thead>
					<tbody>
						{#each [...points].reverse() as p (p.start)}
							<tr class="border-b border-border last:border-0">
								<td class="py-1.5">{fullLabel(p.start)}</td>
								{#each series as s (s.key)}
									<td class="py-1.5 text-end tabular-nums">{p[s.key].toLocaleString()}</td>
								{/each}
								<td class="py-1.5 text-end tabular-nums">{total(p).toLocaleString()}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</Chart.Container>

<script lang="ts">
	import TrendingDownIcon from '@lucide/svelte/icons/trending-down';
	import TrendingUpIcon from '@lucide/svelte/icons/trending-up';

	type Point = { start: string; end: string; recent: number; stale: number; none: number };

	let {
		value,
		totalUsers,
		trend,
		baseline
	}: {
		value: number;
		totalUsers: number;
		// weekly snapshots, oldest first; the last one is now
		trend: Point[];
		// snapshot to compare against for the delta
		baseline: Point | undefined;
	} = $props();

	const share = $derived(totalUsers > 0 ? Math.round((value / totalUsers) * 100) : 0);
	const delta = $derived(baseline ? value - baseline.recent : null);

	const parseDay = (s: string) => {
		const [y, m, d] = s.split('-').map(Number);
		return new Date(y, m - 1, d);
	};
	const shortDate = (d: Date) =>
		d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	const baselineLabel = $derived(baseline ? shortDate(new Date(baseline.end)) : '');

	let WIDTH = $state(280);
	const HEIGHT = 72;
	const PAD = 6;

	const max = $derived(Math.max(1, ...trend.map((p) => p.recent)));
	const min = $derived(Math.min(...trend.map((p) => p.recent), max));
	const x = (i: number) => PAD + (i / Math.max(1, trend.length - 1)) * (WIDTH - PAD * 2);
	const y = (v: number) => PAD + (1 - (v - min) / Math.max(1, max - min)) * (HEIGHT - PAD * 2);

	const line = $derived(
		trend.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.recent)}`).join('')
	);

	let hovered = $state<number | null>(null);
	const focus = $derived(hovered ?? trend.length - 1);
	const focusPoint = $derived(trend[focus]);

	function onMove(event: PointerEvent) {
		const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
		const ratio = (event.clientX - rect.left) / rect.width;
		hovered = Math.max(0, Math.min(trend.length - 1, Math.round(ratio * (trend.length - 1))));
	}
</script>

<div
	class="shippers-hero flex flex-col gap-6 rounded-md border border-border p-6 md:flex-row md:items-end"
>
	<div class="flex flex-1 flex-col gap-1">
		<h3 class="text-sm font-medium text-muted-foreground">
			Nest users who shipped in the last 90 days
		</h3>
		<p class="text-6xl font-semibold tracking-tight">{value.toLocaleString()}</p>
		<p class="text-sm text-muted-foreground">
			{share}% of {totalUsers.toLocaleString()} Nest users
		</p>
		{#if delta !== null}
			<p
				class={[
					'flex items-center gap-1 text-sm font-medium',
					delta > 0 && 'text-emerald-600 dark:text-emerald-400',
					delta < 0 && 'text-destructive',
					delta === 0 && 'text-muted-foreground'
				]}
			>
				{#if delta > 0}
					<TrendingUpIcon class="size-4" />
				{:else if delta < 0}
					<TrendingDownIcon class="size-4" />
				{/if}
				{delta > 0 ? '+' : ''}{delta.toLocaleString()}
				<span class="font-normal text-muted-foreground">since {baselineLabel}</span>
			</p>
		{/if}
	</div>

	{#if trend.length > 1}
		<div class="flex w-full flex-col gap-1 md:w-72">
			<p class="flex justify-between text-xs text-muted-foreground">
				<span>Weekly, last 6 months</span>
				{#if focusPoint}
					<span class="tabular-nums">
						{hovered === null ? 'Now' : `Week of ${shortDate(parseDay(focusPoint.start))}`}:
						<span class="font-medium text-foreground">{focusPoint.recent.toLocaleString()}</span>
					</span>
				{/if}
			</p>
			<div bind:clientWidth={WIDTH} class="w-full">
				<svg
					width={WIDTH}
					height={HEIGHT}
					class="block touch-none overflow-visible"
					role="img"
					aria-label="90-day shippers each week over the last 6 months, from {trend[0]
						.recent} to {value}"
					onpointermove={onMove}
					onpointerleave={() => (hovered = null)}
				>
					{#if hovered !== null}
						<line x1={x(focus)} x2={x(focus)} y1="0" y2={HEIGHT} stroke="var(--border)" />
					{/if}
					<path
						d={line}
						fill="none"
						stroke="var(--hero-trend)"
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
					/>
					<circle
						cx={x(focus)}
						cy={y(focusPoint.recent)}
						r="4"
						fill="var(--hero-accent)"
						stroke="var(--background)"
						stroke-width="2"
					/>
				</svg>
			</div>
		</div>
	{/if}
</div>

<style>
	/* accent matches the "shipped in last 90d" series in the unified charts */
	.shippers-hero {
		--hero-accent: var(--chart-2);
		--hero-trend: var(--chart-1);
	}

	:global(.dark) .shippers-hero {
		--hero-accent: var(--chart-1);
		--hero-trend: var(--chart-3);
	}
</style>

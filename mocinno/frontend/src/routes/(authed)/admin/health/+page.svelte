<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import { Separator } from '#lib/components/ui/separator/index.js';

	let { data } = $props();

	const FAILURE_LABELS: Record<string, string> = {
		key_rejected: 'SSH key not recognised',
		no_keys: 'No SSH keys on account',
		suspended: 'Container suspended',
		start_failed: 'Container failed to start',
		no_ip: 'Container has no IP',
		lookup_error: 'Lookup error',
		config_error: 'Container misconfigured',
		terminal_failed: 'Web terminal failed'
	};

	const failureTotal = $derived(data.failures.reduce((n, f) => n + f.count, 0));
</script>

<Head title="Health" />

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">Health</h2>
	<p class="mt-1 text-muted-foreground">
		Statistics for each node in the cluster.<br />Place to check if shit's fucked
	</p>
	<Separator class="my-4" />
	{#if data.stats}
		{#each data.stats as node (node.name)}
			<div>
				<h4 class="mb-4 text-xl font-medium">{node.name}</h4>

				{#if node.stats}
					<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
						<div class="rounded-md border border-border p-4">
							<h4 class="text-sm font-medium text-muted-foreground">Total containers</h4>
							<p class="text-xl font-bold">
								{node.stats.container_count - node.suspended}
								<span class="text-destructive">(+{node.suspended})</span>
							</p>
						</div>
						<div class="rounded-md border border-border p-4">
							<h4 class="text-sm font-medium text-muted-foreground">CPU Usage</h4>
							<p class="text-xl font-bold">{node.stats.cpu_percent}%</p>
						</div>
						<div class="rounded-md border border-border p-4">
							<h4 class="text-sm font-medium text-muted-foreground">Ram Usage</h4>
							<p class="text-xl font-bold">
								{node.stats.ram_used_gb} GB / {node.stats.ram_total_gb} GB (
								{node.stats.ram_percent}% )
							</p>
						</div>
						<div class="rounded-md border border-border p-4">
							<h4 class="text-sm font-medium text-muted-foreground">Storage Usage</h4>
							<p class="text-xl font-bold">
								{node.stats.rootfs_used_gb} GB / {node.stats.rootfs_total_gb} GB (
								{node.stats.rootfs_percent}% )
							</p>
						</div>
						<div class="rounded-md border border-border p-4">
							<h4 class="text-sm font-medium text-muted-foreground">
								Load Avg. (&gt; {node.stats.core_count} is bad)
							</h4>
							<p class="text-xl font-bold">{node.stats.load_avg}</p>
						</div>
						<div class="rounded-md border border-border p-4">
							<h4 class="text-sm font-medium text-muted-foreground">Uptime</h4>
							<p class="text-xl font-bold">{node.stats.uptime}</p>
						</div>
					</div>
				{:else}
					<p>No stats found for this node.</p>
				{/if}
			</div>
		{/each}
	{:else}
		<p>No nodes found.</p>
	{/if}

	<Separator class="my-4" />
	<div>
		<h4 class="text-xl font-medium">Failed SSH, last 7 days</h4>
		<p class="mb-4 text-sm text-muted-foreground">
			Only for real Nest usernames, counted once per connection
		</p>
		{#if data.failures.length === 0}
			<p class="text-sm text-muted-foreground">No failures recorded.</p>
		{:else}
			<table class="w-full max-w-md text-sm">
				<thead>
					<tr class="border-b border-border text-left text-muted-foreground">
						<th class="pb-2 font-medium">Reason</th>
						<th class="pb-2 text-end font-medium">Connections</th>
					</tr>
				</thead>
				<tbody>
					{#each data.failures as failure (failure.reason)}
						<tr class="border-b border-border">
							<td class="py-2">{FAILURE_LABELS[failure.reason] ?? failure.reason}</td>
							<td class="py-2 text-end tabular-nums">{failure.count.toLocaleString()}</td>
						</tr>
					{/each}
					<tr>
						<td class="py-2 font-medium">Total</td>
						<td class="py-2 text-end font-medium tabular-nums">{failureTotal.toLocaleString()}</td>
					</tr>
				</tbody>
			</table>
		{/if}
	</div>
</div>

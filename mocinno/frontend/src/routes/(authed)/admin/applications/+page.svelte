<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import trpc from '#lib/trpc.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import AdminTable from '#lib/components/tables/admin-table.svelte';
	import { columns } from '#lib/components/tables/applications-table.js';
	import type { PaginationState } from '@tanstack/table-core';

	let { data } = $props();

	let applicationsList = $derived(data.applications);
	let page = $state(0);
	let pageSize = $state(10);
	let searchQuery = $state('');
	let pendingOnly = $state(false);
	let requestId = 0;

	$effect(() => {
		const id = ++requestId;
		trpc.admin.getApplications
			.query({
				query: searchQuery,
				page: page + 1,
				limit: pageSize
			})
			.then((applications) => {
				if (id === requestId) {
					applicationsList = applications;
				}
			});
	});

	let pendingFiltered = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return applicationsList.pending;
		return applicationsList.pending.filter((app) =>
			[app.username, app.email, app.user?.email].some((v) => v?.toLowerCase().includes(q))
		);
	});

	const onPageChange = (pagination: PaginationState) => {
		page = pagination.pageIndex;
		pageSize = pagination.pageSize;
	};
</script>

<Head title="Applications" />

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">Applications</h2>
	<p class="mt-1 text-muted-foreground">Manage users, applications, and invites.</p>
	<Separator class="my-4" />
	<div class="flex items-center gap-2">
		<Checkbox
			id="pending-only"
			bind:checked={
				() => pendingOnly,
				(v) => {
					pendingOnly = v;
					page = 0;
				}
			}
		/>
		<Label for="pending-only">
			Only show pending ({applicationsList.pending.length})
		</Label>
	</div>
	{#if pendingOnly}
		<AdminTable data={pendingFiltered} {columns} bind:searchQuery isManualPagination={false} />
	{:else}
		<AdminTable
			data={applicationsList.all}
			{columns}
			{onPageChange}
			bind:searchQuery
			pageCount={applicationsList.pageCount}
			rowCount={applicationsList.count}
			isManualPagination={true}
		/>
	{/if}
</div>

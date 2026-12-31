<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import AdminTable from '#lib/components/tables/admin-table.svelte';
	import { columns } from '#lib/components/tables/oauth-clients-table.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import trpc from '#lib/trpc.js';

	let { data } = $props();

	let clients = $derived(data.clients);
	let page = $state(1);
	let limit = $state(10);
	let searchQuery = $state('');

	$effect(() => {
		// The actions reload the page's data, which is only ever the unfiltered first page
		void data.clients;

		let stale = false;
		trpc.admin.getOAuthClients
			.query({ query: searchQuery, page, limit })
			.then((result) => {
				if (!stale) clients = result;
			})
			.catch((err) => console.error('Failed to load oauth clients:', err));
		return () => {
			stale = true;
		};
	});
</script>

<Head title="OAuth Clients" />

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">OAuth Clients</h2>
	<p class="mt-1 text-muted-foreground">
		Apps that can sign people in with Nest. Disabling or deleting one cuts off its access right
		away.
	</p>
	<Separator class="my-4" />
	<AdminTable
		data={clients.data}
		{columns}
		onPageChange={(pagination) => {
			page = pagination.pageIndex + 1;
			limit = pagination.pageSize;
		}}
		bind:searchQuery
		pageCount={clients.pageCount}
		rowCount={clients.count}
		isManualPagination={true}
	/>
</div>

<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import DomainsView from './domains-view.svelte';

	let { data } = $props();
</script>

<Head title="Domains" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<DomainsView {...data} />
</div>

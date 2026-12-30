<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import APIKeysView from './api-view.svelte';

	let { data } = $props();
</script>

<Head title="API Keys" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<APIKeysView {...data} />
</div>

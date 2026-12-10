<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import ApplyView from './apply-view.svelte';

	let { data } = $props();
</script>

<Head title="Apply" />

<div class="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center md:px-0">
	<ApplyView {...data} />
</div>

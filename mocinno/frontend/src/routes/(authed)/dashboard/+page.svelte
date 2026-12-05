<script lang="ts">
	import type { PageProps } from './$types';
	import Head from '#lib/components/head.svelte';
	import ContainerView from './container-view.svelte';

	let { data }: PageProps = $props();
</script>

<Head title="Dashboard" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<ContainerView container={data.container} />
</div>

<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import BackupsView from './backups-view.svelte';

	let { data } = $props();
</script>

<Head title="Backups" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<BackupsView {...data} />
</div>

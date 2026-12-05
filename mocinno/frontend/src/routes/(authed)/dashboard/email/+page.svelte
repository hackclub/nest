<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import EmailView from './email-view.svelte';

	let { data } = $props();
</script>

<Head title="Email" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<EmailView {...data} />
</div>

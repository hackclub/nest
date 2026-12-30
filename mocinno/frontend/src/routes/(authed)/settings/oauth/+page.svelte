<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import type { PageProps } from './$types';
	import OAuthView from './oauth-view.svelte';

	let { data }: PageProps = $props();
</script>

<Head title="OAuth Clients" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<OAuthView clients={data.clients} form={data.form} />
</div>

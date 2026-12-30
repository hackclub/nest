<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import type { PageProps } from './$types';
	import ThemeView from './theme-view.svelte';

	let { data, form }: PageProps = $props();
</script>

<Head title="Themes" />

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	<ThemeView user={data.user} message={form?.message} />
</div>

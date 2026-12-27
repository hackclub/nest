<script lang="ts">
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';
	import Head from '#lib/components/head.svelte';

	let { data, form }: PageProps = $props();
</script>

{#snippet clientLabel()}
	{data.oauthClient.client_name}
	{#if data.redirectHost}
		(<span class="font-mono">{data.redirectHost}</span>)
	{/if}
{/snippet}

<Head title="Authorize {data.oauthClient.client_name} ({data.redirectHost})" />

<div class="flex flex-col items-center gap-1 text-center">
	<h1 class="text-2xl font-bold">Continue to {@render clientLabel()}?</h1>
	<p class="text-sm text-balance text-muted-foreground">
		Authorize {@render clientLabel()} to access your account?
	</p>
	{#if form?.message}
		<p class="pt-6 text-sm text-destructive">{form.message}</p>
	{/if}
	<!-- Posts to the current url, the action needs its signed query -->
	<form method="POST" class="flex flex-row gap-2 pt-6">
		<Button type="submit" name="accept" value="false">Deny</Button>
		<Button type="submit" name="accept" value="true">Authorize</Button>
	</form>
</div>

<div class="flex flex-col items-center gap-6 text-center"></div>

<script lang="ts">
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';
	import authClient from '#lib/auth.js';
	import Head from '#lib/components/head.svelte';

	let { data }: PageProps = $props();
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
	<span class="flex flex-row gap-2 pt-6">
		<Button onclick={async () => await authClient.oauth2.consent({ accept: false })}>Deny</Button>
		<Button onclick={async () => await authClient.oauth2.consent({ accept: true })}>
			Authorize
		</Button>
	</span>
</div>

<div class="flex flex-col items-center gap-6 text-center"></div>

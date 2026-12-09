<script lang="ts">
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';
	import authClient from '#lib/auth.js';
	import Head from '#lib/components/head.svelte';

	let { data }: PageProps = $props();
</script>

<Head title="Authorize" />

<div class="flex flex-col items-center gap-1 text-center">
	<h1 class="text-2xl font-bold">Continue to {data.oauthClient.client_name}?</h1>
	<p class="text-sm text-balance text-muted-foreground">
		Authorize {data.oauthClient.client_name} to access your account?
	</p>
	<span class="flex flex-row gap-2 pt-6">
		<Button onclick={async () => await authClient.oauth2.consent({ accept: false })}>Deny</Button>
		<Button onclick={async () => await authClient.oauth2.consent({ accept: true })}>
			Authorize
		</Button>
	</span>
</div>

<div class="flex flex-col items-center gap-6 text-center"></div>

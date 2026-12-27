<script lang="ts">
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';
	import { fade } from 'svelte/transition';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import Head from '#lib/components/head.svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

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
	{#if data.scopes.length}
		<!-- Open by default so nobody approves scopes they haven't seen -->
		<Collapsible.Root open class="mt-6 w-full rounded-md border text-left text-sm">
			<Collapsible.Trigger
				class="group flex w-full items-center justify-between gap-2 rounded-md px-4 py-3 font-medium outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
			>
				This will allow it to:
				<ChevronDown
					class="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
				/>
			</Collapsible.Trigger>
			<Collapsible.Content forceMount>
				{#snippet child({ props, open })}
					{#if open}
						<div {...props} transition:fade={{ duration: 350 }}>
							<ul class="flex list-disc flex-col gap-1 pr-4 pb-3 pl-9">
								{#each data.scopes as scope (scope.name)}
									<li>{scope.description}</li>
								{/each}
							</ul>
						</div>
					{/if}
				{/snippet}
			</Collapsible.Content>
		</Collapsible.Root>
	{/if}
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

<script lang="ts">
	import { TRPCClientError } from '@trpc/client';
	import { getFlash } from 'sveltekit-flash-message';
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { describeScopes } from '#lib/oauth-scopes.js';
	import trpc from '#lib/trpc.js';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import type { OAuthClientRow } from './oauth-clients-table.js';

	const flash = getFlash(page);

	let { client }: { client: OAuthClientRow } = $props();

	let detailsOpen = $state(false);
	let disableConfirm = $state(false);
	let deleteConfirm = $state(false);
	let working = $state(false);

	const name = $derived(client.name ?? client.clientId);

	const run = async (action: () => Promise<{ success: boolean; message: string }>) => {
		working = true;
		disableConfirm = false;
		deleteConfirm = false;
		try {
			const result = await action();
			await refreshAll();
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
		} catch (err) {
			$flash = {
				message: err instanceof TRPCClientError ? err.message : 'Something went wrong',
				type: 'error'
			};
		} finally {
			working = false;
		}
	};

	const setDisabled = (disabled: boolean) =>
		run(() => trpc.admin.setOAuthClientDisabled.mutate({ clientId: client.clientId, disabled }));

	const deleteClient = () =>
		run(() => trpc.admin.deleteOAuthClient.mutate({ clientId: client.clientId }));
</script>

<Dialog.Root bind:open={detailsOpen}>
	<Dialog.Content class="max-h-[85vh] overflow-y-auto">
		<Dialog.Header>
			<Dialog.Title class="break-all">{name}</Dialog.Title>
			<Dialog.Description>
				{client.public ? 'Public client, has no secret' : 'Confidential client'}
			</Dialog.Description>
		</Dialog.Header>
		<dl class="grid gap-3 text-sm [&_dd]:break-all [&_dd]:text-muted-foreground [&_dt]:font-medium">
			<div>
				<dt>Client ID</dt>
				<dd class="font-mono">{client.clientId}</dd>
			</div>
			{#if client.uri}
				<div>
					<dt>Website</dt>
					<!-- Not a link, anyone can set this to anything -->
					<dd>{client.uri}</dd>
				</div>
			{/if}
			<div>
				<dt>Redirect URIs</dt>
				{#each client.redirectUris as uri (uri)}
					<dd>{uri}</dd>
				{/each}
			</div>
			<div>
				<dt>Can ask for</dt>
				{#each describeScopes(client.scopes?.join(' ') ?? null) as scope (scope.name)}
					<dd>{scope.description}</dd>
				{:else}
					<dd>Anything, it isn't limited to specific scopes</dd>
				{/each}
			</div>
		</dl>
	</Dialog.Content>
</Dialog.Root>

<ConfirmDialog
	bind:open={disableConfirm}
	title="Disable OAuth client?"
	description={`"${name}" loses access to every account right away, and nobody can sign in with it until it's enabled again.`}
	onConfirm={() => setDisabled(true)}
/>

<ConfirmDialog
	bind:open={deleteConfirm}
	title="Delete OAuth client?"
	description={client.selfRegistered
		? `"${name}" loses access to every account right away, but it registers itself, so it comes back the next time someone signs in with it. Disable it instead to block it.`
		: `"${name}" loses access to every account right away. This can't be undone.`}
	onConfirm={deleteClient}
/>

<div class="flex items-center gap-2">
	<Button variant="outline" size="sm" onclick={() => (detailsOpen = true)}>Details</Button>
	{#if client.disabled}
		<Button variant="outline" size="sm" disabled={working} onclick={() => setDisabled(false)}>
			Enable
		</Button>
	{:else}
		<Button variant="outline" size="sm" disabled={working} onclick={() => (disableConfirm = true)}>
			Disable
		</Button>
	{/if}
	<Button variant="destructive" size="sm" disabled={working} onclick={() => (deleteConfirm = true)}>
		{#if working}
			<Spinner />
		{/if}
		Delete
	</Button>
</div>

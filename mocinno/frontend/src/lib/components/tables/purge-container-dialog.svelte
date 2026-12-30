<script lang="ts">
	import { getFlash } from 'sveltekit-flash-message';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import trpc from '#lib/trpc.js';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';

	const flash = getFlash(page);

	let { id, username, pending }: { id: number; username: string; pending: boolean } = $props();

	let open = $state(false);
	let working = $state(false);
	let reason = $state('');
	let confirm = $state('');

	const purge = async () => {
		working = true;
		try {
			const result = await trpc.admin.purgeContainer.mutate({ id, confirm, reason });
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
			if (result.success) open = false;
		} catch (err) {
			$flash = { message: err instanceof Error ? err.message : String(err), type: 'error' };
		} finally {
			working = false;
		}
		await refreshAll();
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-106.25">
		<form
			onsubmit={(e) => {
				e.preventDefault();
				purge();
			}}
		>
			<Dialog.Header>
				<Dialog.Title>{pending ? 'Retry purging' : 'Purge'} {username}</Dialog.Title>
				<Dialog.Description>
					Deletes the container, backups, mail account and login. Can't be undone.
				</Dialog.Description>
			</Dialog.Header>
			<div class="my-4 grid gap-4">
				<div class="grid gap-2">
					<Label for="purge-reason">Reason</Label>
					<Input id="purge-reason" bind:value={reason} placeholder="Requested deletion" />
				</div>
				<div class="grid gap-2">
					<Label for="purge-confirm">Type <code>{username}</code> to confirm</Label>
					<Input id="purge-confirm" bind:value={confirm} autocomplete="off" />
				</div>
			</div>
			<Dialog.Footer>
				<Dialog.Close type="button" class={buttonVariants({ variant: 'outline' })}>
					Cancel
				</Dialog.Close>
				<Button
					type="submit"
					variant="destructive"
					disabled={working || confirm !== username || !reason.trim()}
				>
					{#if working}
						<Spinner />
					{/if}
					Purge
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Button
	variant="destructive"
	onclick={() => {
		reason = '';
		confirm = '';
		open = true;
	}}
	disabled={working}
>
	{pending ? 'Retry purge' : 'Purge'}
</Button>

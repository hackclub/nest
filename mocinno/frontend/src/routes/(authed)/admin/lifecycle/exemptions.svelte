<script lang="ts">
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { getFlash } from 'sveltekit-flash-message';
	import { page } from '$app/state';
	import trpc, { type RouterOutput } from '#lib/trpc.js';

	type Exemption = RouterOutput['admin']['getLifecycleLists']['exemptions'][number];

	let { exemptions, onChanged }: { exemptions: Exemption[]; onChanged?: () => void } = $props();

	const flash = getFlash(page);

	let text = $state('');
	let note = $state('');
	let filter = $state('');
	let saving = $state(false);

	const shown = $derived.by(() => {
		const query = filter.trim().toLowerCase();
		if (!query) return exemptions;
		return exemptions.filter(
			(row) => row.email.includes(query) || row.note?.toLowerCase().includes(query)
		);
	});

	const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

	const add = async () => {
		saving = true;
		try {
			const result = await trpc.admin.addLifecycleExemptions.mutate({ text, note });
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
			if (result.success) {
				text = '';
				onChanged?.();
			}
		} catch (err) {
			$flash = { message: errorMessage(err), type: 'error' };
		} finally {
			saving = false;
		}
	};

	const remove = async (email: string) => {
		try {
			const result = await trpc.admin.removeLifecycleExemptions.mutate({ emails: [email] });
			$flash = { message: result.message, type: 'success' };
			onChanged?.();
		} catch (err) {
			$flash = { message: errorMessage(err), type: 'error' };
		}
	};
</script>

<Dialog.Root>
	<Dialog.Trigger class={buttonVariants({ variant: 'outline' })}>
		Exemptions ({exemptions.length.toLocaleString()})
	</Dialog.Trigger>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Suspension exemptions</Dialog.Title>
			<Dialog.Description>
				Paste anything containing emails, like a column from a sheet. Exempt containers are never
				suspended, and already suspended ones are restored.
			</Dialog.Description>
		</Dialog.Header>

		<Textarea bind:value={text} rows={6} placeholder="one@example.com&#10;two@example.com" />
		<div class="flex gap-2">
			<Input bind:value={note} placeholder="Note (optional)" />
			<Button disabled={saving || !text.trim()} onclick={add}>
				{#if saving}<Spinner />{/if}
				Exempt
			</Button>
		</div>

		<Input bind:value={filter} placeholder="Search exemptions" />
		<ul class="max-h-64 overflow-y-auto text-sm">
			{#each shown as row (row.email)}
				<li class="flex items-center justify-between gap-2 border-b py-1">
					<span class="truncate">
						{row.email}
						<span class="text-muted-foreground">
							{row.note ? `· ${row.note} ` : ''}· {row.added_by}, {row.added_at.toDateString()}
						</span>
					</span>
					<Button variant="ghost" size="sm" onclick={() => remove(row.email)}>Remove</Button>
				</li>
			{:else}
				<li class="py-1 text-muted-foreground">No exemptions</li>
			{/each}
		</ul>
	</Dialog.Content>
</Dialog.Root>

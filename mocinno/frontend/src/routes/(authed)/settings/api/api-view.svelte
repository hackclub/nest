<script lang="ts">
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';
	import CheckCircle2Icon from '@lucide/svelte/icons/check-circle-2';
	import { untrack } from 'svelte';
	import { getFlash } from 'sveltekit-flash-message';
	import { type Infer, type SuperValidated, superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import PermissionSelect from '#lib/components/permission-select.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import type { RouterOutput } from '#lib/trpc.js';
	import trpc from '#lib/trpc.js';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { type FormSchema, formSchema, perms } from './schema';

	const flash = getFlash(page);

	type APIKeys = RouterOutput['auth']['apiKeys']['list'];

	let {
		apiKeys,
		form: initialForm
	}: { apiKeys: APIKeys; form: SuperValidated<Infer<FormSchema>> } = $props();

	const deleteKey = async (keyId: string) => {
		const result = await trpc.auth.apiKeys.delete.mutate({ keyId });
		await refreshAll();
		$flash = {
			message: 'API Key has been deleted',
			type: result.success ? 'success' : 'error'
		};
	};

	const form = superForm(
		untrack(() => initialForm),
		{
			dataType: 'json',
			validators: zod4Client(formSchema)
		}
	);

	const { form: formData, enhance, message, errors, submitting } = form;
</script>

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">API Keys</h2>
	<p class="mt-1 text-muted-foreground">
		Manage the API keys that allow access to your account. You can create new keys and revoke
		existing ones as needed.
	</p>
	<Separator class="my-4" />
	<Table.Root class="overflow-hidden rounded-lg border border-border bg-muted/25 shadow-sm">
		<Table.Header>
			<Table.Row>
				<Table.Head>Name</Table.Head>
				<Table.Head>Permissions</Table.Head>
				<Table.Head>Expiration</Table.Head>
				<Table.Head class="text-end">Actions</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each apiKeys as key (key.id)}
				<Table.Row>
					<Table.Cell class="break-all whitespace-normal">{key.name}</Table.Cell>
					<Table.Cell class="break-all whitespace-normal">{key.permissions.join(', ')}</Table.Cell>
					<Table.Cell class="wrap-break-word whitespace-normal">
						{key.expiresAt ? new Date(key.expiresAt).toLocaleString() : 'Never'}
					</Table.Cell>
					<Table.Cell class="text-end">
						<Button variant="outline" size="sm" onclick={() => deleteKey(key.id)}>Remove</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={4} class="text-center text-muted-foreground">
						No API Keys found.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>

	<Card.Root class="container my-4 w-full flex-1 flex-col">
		<form use:enhance method="POST">
			<Card.Content>
				{#if $errors._errors || $message}
					<Alert.Root variant={$errors._errors ? 'destructive' : 'default'} class="mb-4">
						{#if $errors._errors}
							<AlertCircleIcon />
						{:else}
							<CheckCircle2Icon />
						{/if}
						<Alert.Description>
							<ul class="list-inside list-disc text-sm">
								{#each $errors._errors as error (error)}
									<li>{error}</li>
								{/each}
								{#if $message}
									<li>{$message}</li>
								{/if}
							</ul>
						</Alert.Description>
					</Alert.Root>
				{/if}
				<div class="flex flex-col items-start gap-x-4 md:flex-row">
					<div class="mb-2 grid w-full gap-3 space-y-1 md:w-64">
						<Form.Field {form} name="name">
							<Form.Control>
								{#snippet children({ props })}
									<Form.Label>Name</Form.Label>
									<Input {...props} bind:value={$formData.name} />
								{/snippet}
							</Form.Control>
							<Form.FieldErrors />
						</Form.Field>
					</div>
					<div class="mb-2 grid w-full flex-1 gap-3 space-y-1 md:w-auto">
						<Form.Field {form} name="expiresInDays">
							<Form.Control>
								{#snippet children({ props })}
									<Form.Label>Expiration in days (leave blank for no expiration)</Form.Label>
									<Input type="number" {...props} bind:value={$formData.expiresInDays} />
								{/snippet}
							</Form.Control>
							<Form.FieldErrors />
						</Form.Field>
					</div>
				</div>
				<Form.Fieldset {form} name="permissions">
					<Form.Legend>Permissions</Form.Legend>
					<PermissionSelect bind:value={$formData.permissions} options={perms.options} />
					<Form.FieldErrors />
				</Form.Fieldset>
			</Card.Content>
			<Card.Footer class="flex w-full items-center gap-2">
				<Form.Button class="w-full sm:ms-auto sm:w-auto" disabled={$submitting}>
					{#if $submitting}
						<Spinner />
					{/if}
					Create API Key
				</Form.Button>
			</Card.Footer>
		</form>
	</Card.Root>
</div>

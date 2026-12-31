<script lang="ts">
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';
	import CheckCircle2Icon from '@lucide/svelte/icons/check-circle-2';
	import { untrack } from 'svelte';
	import { getFlash } from 'sveltekit-flash-message';
	import { type Infer, type SuperValidated, superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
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
	import { type FormSchema, formSchema } from './schema';

	const flash = getFlash(page);

	type Domains = RouterOutput['user']['domains'];
	type Container = RouterOutput['user']['container'];

	let {
		domains,
		container,
		form: initialForm
	}: { domains: Domains; container: Container; form: SuperValidated<Infer<FormSchema>> } = $props();

	const removeDomain = async (domain: string) => {
		const result = await trpc.user.removeDomain.mutate({ domain });
		await refreshAll();
		$flash = {
			message: result.message,
			type: result.success ? 'success' : 'error'
		};
	};

	const form = superForm(
		untrack(() => initialForm),
		{
			validators: zod4Client(formSchema)
		}
	);

	const { form: formData, enhance, message, errors, submitting } = form;
</script>

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">Domains</h2>
	<p class="mt-1 text-muted-foreground">
		From here you may configure custom domains to point towards your container.
	</p>
	<Separator class="my-4" />
	<Table.Root class="overflow-hidden rounded-lg border border-border bg-muted/25 shadow-sm">
		<Table.Header>
			<Table.Row>
				<Table.Head>Domain</Table.Head>
				<Table.Head class="text-end">Target Port</Table.Head>
				<Table.Head class="text-end">Actions</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each domains as domain (domain.id)}
				<Table.Row>
					<Table.Cell class="font-medium">{domain.domain}</Table.Cell>
					<Table.Cell class="text-right">{domain.proxy}</Table.Cell>
					<Table.Cell class="text-end">
						<Button variant="outline" size="sm" onclick={() => removeDomain(domain.domain)}>
							Remove
						</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={3} class="text-center text-muted-foreground">
						No domains found.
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
						<Form.Field {form} name="domain">
							<Form.Control>
								{#snippet children({ props })}
									<Form.Label>Domain</Form.Label>
									<Input {...props} bind:value={$formData.domain} />
								{/snippet}
							</Form.Control>
							<Form.FieldErrors />
						</Form.Field>
					</div>
					<div class="mb-2 grid w-full flex-1 gap-3 space-y-1 md:w-auto">
						<Form.Field {form} name="proxy">
							<Form.Control>
								{#snippet children({ props })}
									<Form.Label>Target Port</Form.Label>
									<Input type="number" {...props} bind:value={$formData.proxy} />
								{/snippet}
							</Form.Control>
							<Form.FieldErrors />
						</Form.Field>
					</div>
				</div>
			</Card.Content>
			<Card.Footer class="flex w-full flex-col items-center gap-2 md:flex-row">
				<span>
					Bring your own domain or use the free subdomains {container?.username}.hackclub.app and
					<code class="bg-accent font-mono"> anything you want </code
					>.{container?.username}.hackclub.app.
					<br>
					<div class="block h-2 md:hidden"></div>
					You'll need to point your custom domain to {container?.username}.hackclub.app to use your
					own!
				</span>
				<Form.Button class="w-full sm:ms-auto sm:w-auto" disabled={$submitting}>
					{#if $submitting}
						<Spinner />
					{/if}
					Add Domain
				</Form.Button>
			</Card.Footer>
		</form>
	</Card.Root>
</div>

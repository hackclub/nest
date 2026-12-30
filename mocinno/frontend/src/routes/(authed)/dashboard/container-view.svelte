<script lang="ts">
	import { createQuery } from '@tanstack/svelte-query';
	import { getFlash } from 'sveltekit-flash-message';
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import type { RouterOutput } from '#lib/trpc.js';
	import trpc from '#lib/trpc.js';
	import { getUserContext } from '#lib/user.js';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	const flash = getFlash(page);
	const cpuUsageFormatter = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
	const formatCpuUsage = (cpu: number | undefined) =>
		cpu === undefined || !Number.isFinite(cpu) ? '–' : `${cpuUsageFormatter.format(cpu * 100)}%`;

	type Container = RouterOutput['user']['container'];

	let { container: containerInitial }: { container: Container } = $props();

	const containerQuery = createQuery(() => ({
		queryKey: ['container'],
		queryFn: async () => {
			const data = await trpc.user.container.query();
			return data;
		},
		initialData: containerInitial,
		refetchInterval: 10000
	}));

	const buttonState = $state<{
		stop: boolean;
		start: boolean;
		reboot: boolean;
		delete: boolean;
	}>({
		stop: false,
		start: false,
		reboot: false,
		delete: false
	});

	let deleteConfirmOpen = $state(false);

	const session = getUserContext();

	const deleteContainer = async () => {
		buttonState.delete = true;
		deleteConfirmOpen = false;
		await trpc.user.delete.mutate();
		await refreshAll();
		buttonState.delete = false;
	};

	const exitSudo = async () => {
		await trpc.user.exitSudo.mutate();
		await refreshAll();
		$flash = undefined;
	};

	const stopContainer = async () => {
		buttonState.stop = true;
		await trpc.user.stop.mutate();
		await refreshAll();
		containerQuery.refetch();
		buttonState.stop = false;
	};

	const startContainer = async () => {
		buttonState.start = true;
		await trpc.user.start.mutate();
		await refreshAll();
		containerQuery.refetch();
		buttonState.start = false;
	};

	const rebootContainer = async () => {
		buttonState.reboot = true;
		await trpc.user.reboot.mutate();
		await refreshAll();
		containerQuery.refetch();
		buttonState.reboot = false;
	};
</script>

<ConfirmDialog
	title="Delete Container"
	onConfirm={deleteContainer}
	onCancel={exitSudo}
	bind:open={deleteConfirmOpen}
	description="Are you sure you want to delete your container? This action cannot be undone."
/>

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">Your Nest container</h2>
	<p class="mt-1 text-muted-foreground">From here you may check on the status of your container.</p>
	<Separator class="my-4" />
	{#if containerQuery.isPending}
		<p>Loading...</p>
	{:else if containerQuery.isError}
		<p>Error: {containerQuery.error.message}</p>
	{:else if containerQuery.isSuccess}
		{#if containerQuery.data?.vmid}
			<Table.Root class="rounded-lg bg-muted/25">
				<Table.Body>
					<Table.Row>
						<Table.Cell class="font-medium">Username</Table.Cell>
						<Table.Cell>{containerQuery.data?.username}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">Node</Table.Cell>
						<Table.Cell>{containerQuery.data?.node}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">VMID</Table.Cell>
						<Table.Cell>{containerQuery.data?.vmid}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">Private IPv4</Table.Cell>
						<Table.Cell>{containerQuery.data?.ip}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">IPv6</Table.Cell>
						<Table.Cell>{containerQuery.data?.ipv6}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">Status</Table.Cell>
						<Table.Cell>{containerQuery.data?.status?.status}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">Hostname</Table.Cell>
						<Table.Cell>{containerQuery.data?.status?.name}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">CPU Cores</Table.Cell>
						<Table.Cell>{containerQuery.data?.status?.cpus}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">CPU Usage</Table.Cell>
						<Table.Cell>{formatCpuUsage(containerQuery.data?.status?.cpu)}</Table.Cell>
					</Table.Row>
					<Table.Row>
						<Table.Cell class="font-medium">Memory</Table.Cell>
						<Table.Cell>
							{Math.floor((containerQuery.data?.status?.mem || 0) / 1048576)} /
							{(containerQuery.data?.status?.maxmem || 0) / 1048576} MB
						</Table.Cell>
					</Table.Row>
				</Table.Body>
			</Table.Root>

			<div class="flex items-center justify-between rounded-xl border bg-muted/25 p-5 shadow-sm">
				<div>
					<span class="font-medium">SSH Access:</span>
					<code
						class="mt-2 block rounded-md border border-border px-2.5 py-1.5 font-mono text-sm wrap-anywhere md:mt-0 md:inline"
					>
						ssh {containerQuery.data?.username}@hackclub.app
					</code>
				</div>
			</div>
			<div class="flex items-center justify-between rounded-xl border bg-muted/25 p-5 shadow-sm">
				<div>
					<span class="font-medium">MCP Server:</span>
					<code
						class="mt-2 block rounded-md border border-border px-2.5 py-1.5 font-mono text-sm wrap-anywhere md:mt-0 md:inline"
					>
						https://hackclub.app/api/mcp
					</code>
				</div>
			</div>
			<div class="mt-4 flex flex-col gap-3 border-t border-border pt-6 md:flex-row">
				{#if containerQuery.data?.status?.status === 'running'}
					<Button
						size="lg"
						variant="secondary"
						class="cursor-pointer"
						disabled={buttonState.stop || containerQuery.data?.suspended}
						onclick={() => stopContainer()}
					>
						{#if buttonState.stop}
							<Spinner />
						{/if}Stop Container
					</Button>
					<Button
						size="lg"
						class="cursor-pointer"
						disabled={buttonState.reboot || containerQuery.data?.suspended}
						onclick={() => rebootContainer()}
					>
						{#if buttonState.reboot}
							<Spinner />
						{/if}Restart Container
					</Button>
				{:else}
					<Button
						size="lg"
						class="cursor-pointer"
						disabled={buttonState.start || containerQuery.data?.suspended}
						onclick={() => startContainer()}
					>
						{#if buttonState.start}
							<Spinner />
						{/if}Start Container
					</Button>
				{/if}
				<div class="flex flex-col gap-3 md:ms-auto md:flex-row">
					{#if session().session.sudo && !containerQuery.data?.suspended}
						<Button size="lg" class="cursor-pointer" onclick={() => exitSudo()}>Exit sudo</Button>
					{/if}
					{#if session().session.sudo}
						<Button
							size="lg"
							variant="destructive"
							class="cursor-pointer"
							disabled={buttonState.delete || containerQuery.data?.suspended}
							onclick={() => (deleteConfirmOpen = true)}
						>
							{#if buttonState.delete}
								<Spinner />
							{/if}Delete Container
						</Button>
					{:else}
						<Button
							href="{resolve('/auth/login')}?sudo=true"
							data-sveltekit-reload
							size="lg"
							variant="destructive"
							class="cursor-pointer"
							disabled={buttonState.delete || containerQuery.data?.suspended}
						>
							{#if buttonState.delete}
								<Spinner />
							{/if}Delete Container
						</Button>
					{/if}
				</div>
			</div>
		{:else}
			<Alert.Root
				class="mb-4 self-start rounded-xl border border-primary/40 bg-primary/10 shadow-sm"
			>
				<Alert.Description class="flex flex-row items-center gap-2 font-medium">
					Your container is currently being provisioned, check back in a bit
				</Alert.Description>
			</Alert.Root>
		{/if}
	{/if}
</div>

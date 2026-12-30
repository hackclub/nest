<script lang="ts" module>
	let lastFinishedAt: number | null | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { getFlash } from 'sveltekit-flash-message';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import trpc, { type RouterOutput } from '#lib/trpc.js';
	import { page } from '$app/state';

	let {
		due,
		blocked,
		onFinished
	}: {
		due: number;
		blocked?: string;
		onFinished?: () => void;
	} = $props();

	const flash = getFlash(page);

	let open = $state(false);
	let starting = $state(false);
	let testing = $state(false);
	let stopping = $state(false);
	let job = $state<RouterOutput['admin']['getLifecycleSuspensionStatus']>(null);

	const done = $derived(job ? job.suspended + job.skipped.length + job.failed.length : 0);
	const percent = $derived(job?.total ? Math.round((done / job.total) * 100) : 0);

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let destroyed = false;

	const poll = async () => {
		const status = await trpc.admin.getLifecycleSuspensionStatus.query();
		if (destroyed) return;

		job = status;
		if (!job?.running) {
			clearInterval(pollTimer);
			pollTimer = undefined;
		}

		const finishedAt = job && !job.running ? (job.finishedAt?.getTime() ?? null) : null;
		if (lastFinishedAt === undefined) {
			lastFinishedAt = finishedAt;
		} else if (finishedAt !== null && finishedAt !== lastFinishedAt) {
			lastFinishedAt = finishedAt;
			onFinished?.();
		}
	};

	const startPolling = () => {
		if (!destroyed && !pollTimer) pollTimer = setInterval(poll, 2000);
	};

	onMount(() => {
		poll().then(() => {
			if (job?.running) startPolling();
		});
		return () => {
			destroyed = true;
			clearInterval(pollTimer);
			pollTimer = undefined;
		};
	});

	const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

	const sendTest = async () => {
		testing = true;
		try {
			const result = await trpc.admin.sendSuspensionTestEmail.mutate();
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
		} catch (err) {
			$flash = { message: `Failed to send test email: ${errorMessage(err)}`, type: 'error' };
		} finally {
			testing = false;
		}
	};

	const stop = async () => {
		stopping = true;
		try {
			const result = await trpc.admin.cancelLifecycleSuspensions.mutate();
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
			await poll();
		} catch (err) {
			$flash = { message: errorMessage(err), type: 'error' };
		} finally {
			stopping = false;
		}
	};

	const start = async () => {
		starting = true;
		let result: RouterOutput['admin']['startLifecycleSuspensions'];
		try {
			result = await trpc.admin.startLifecycleSuspensions.mutate();
		} catch (err) {
			$flash = { message: `Failed to start: ${errorMessage(err)}`, type: 'error' };
			return;
		} finally {
			starting = false;
		}

		$flash = { message: result.message, type: result.success ? 'success' : 'error' };
		if (result.success) {
			await poll();
			startPolling();
		}
	};
</script>

<Button variant="outline" disabled={testing} onclick={sendTest}>
	{#if testing}
		<Spinner />
	{/if}
	Send test to me
</Button>

<Dialog.Root bind:open>
	<Dialog.Trigger
		class={buttonVariants({ variant: 'destructive' })}
		disabled={!job?.running && (due === 0 || !!blocked)}
	>
		{#if job?.running}
			<Spinner />
			{job.phase === 'syncing' ? 'Syncing ships' : `Suspending ${done}/${job.total}`}
		{:else}
			Suspend {due.toLocaleString()} due
		{/if}
	</Dialog.Trigger>
	<Dialog.Content class="sm:max-w-106.25">
		<Dialog.Header class="mb-4">
			<Dialog.Title>Suspend non-shippers</Dialog.Title>
			<Dialog.Description>Syncs from Unified, then suspends non-shippers.</Dialog.Description>
		</Dialog.Header>

		{#if job}
			<div class="mb-4 flex flex-col gap-2">
				<div class="flex justify-between text-sm">
					<span>
						Started by {job.startedBy}
						{#if job.current}
							, on {job.current}
						{/if}
					</span>
					<span>{done}/{job.total}</span>
				</div>
				<div class="h-2 w-full overflow-hidden rounded-full bg-secondary">
					<div class="h-full bg-primary transition-all" style="width: {percent}%"></div>
				</div>
				{#if !job.running}
					<p class="text-sm text-muted-foreground">
						{job.cancelRequested ? 'Stopped' : 'Finished'}: {job.suspended} suspended,
						{job.failed.length} failed, {job.skipped.length} skipped
					</p>
				{/if}
				{#if job.error}
					<p class="text-sm text-destructive">{job.error}</p>
				{/if}
				{#if job.failed.length > 0 || job.emailFailed.length > 0 || job.skipped.length > 0}
					<ul class="max-h-32 overflow-y-auto text-sm">
						{#each job.failed as failure (failure.username)}
							<li class="text-destructive">{failure.username}: {failure.error}</li>
						{/each}
						{#each job.emailFailed as failure (failure.email)}
							<li class="text-destructive">email to {failure.email}: {failure.error}</li>
						{/each}
						{#each job.skipped as skip (skip.username)}
							<li class="text-muted-foreground">{skip.username}: {skip.reason}</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}

		{#if !job?.running}
			<Dialog.Footer>
				<Dialog.Close type="button" class={buttonVariants({ variant: 'outline' })}>
					Cancel
				</Dialog.Close>
				<Button variant="destructive" disabled={starting || due === 0 || !!blocked} onclick={start}>
					{#if starting}
						<Spinner />
					{/if}
					Suspend
				</Button>
			</Dialog.Footer>
		{:else}
			<Dialog.Footer>
				<Button variant="destructive" disabled={stopping || job.cancelRequested} onclick={stop}>
					{#if stopping || job.cancelRequested}
						<Spinner />
					{/if}
					{job.cancelRequested ? 'Stopping' : 'Stop'}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

{#if blocked}
	<p class="text-sm text-muted-foreground">{blocked}</p>
{/if}

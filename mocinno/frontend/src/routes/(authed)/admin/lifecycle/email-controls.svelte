<script lang="ts" module>
	// finishedAt of the last send the page has data for; undefined until the first status check
	let lastFinishedAt: number | null | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { getFlash } from 'sveltekit-flash-message';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import trpc, { type RouterInput, type RouterOutput } from '#lib/trpc.js';
	import { page } from '$app/state';

	type Kind = RouterInput['admin']['sendLifecycleEmails']['kind'];

	let {
		kind,
		label,
		pending,
		blocked,
		onFinished
	}: {
		kind: Kind;
		label: string;
		pending: number;
		blocked?: string;
		onFinished?: () => void;
	} = $props();

	const flash = getFlash(page);

	let open = $state(false);
	let starting = $state(false);
	let testing = $state(false);
	let job = $state<RouterOutput['admin']['getLifecycleEmailStatus']>(null);

	const ownJob = $derived(job?.kind === kind ? job : null);
	const otherRunning = $derived(!!job?.running && job.kind !== kind);
	const done = $derived(ownJob ? ownJob.sent + ownJob.skipped + ownJob.failed.length : 0);
	const percent = $derived(ownJob?.total ? Math.round((done / ownJob.total) * 100) : 0);

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let destroyed = false;

	const poll = async () => {
		const status = await trpc.admin.getLifecycleEmailStatus.query();
		if (destroyed) return;

		job = status;
		if (!job?.running) {
			clearInterval(pollTimer);
			pollTimer = undefined;
		}

		// the controls remount on every tab switch, so this has to outlive them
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
			const result = await trpc.admin.sendLifecycleTestEmail.mutate({ kind });
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
		} catch (err) {
			$flash = { message: `Failed to send test email: ${errorMessage(err)}`, type: 'error' };
		} finally {
			testing = false;
		}
	};

	const start = async () => {
		starting = true;
		let result: RouterOutput['admin']['sendLifecycleEmails'];
		try {
			result = await trpc.admin.sendLifecycleEmails.mutate({ kind });
		} catch (err) {
			$flash = { message: `Failed to start sending: ${errorMessage(err)}`, type: 'error' };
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
		class={buttonVariants()}
		disabled={!ownJob?.running && (pending === 0 || !!blocked || otherRunning)}
	>
		{#if ownJob?.running}
			<Spinner /> Sending {done}/{ownJob.total}
		{:else}
			Email {pending.toLocaleString()} not yet emailed
		{/if}
	</Dialog.Trigger>
	<Dialog.Content class="sm:max-w-106.25">
		<Dialog.Header class="mb-4">
			<Dialog.Title>Send {label} email</Dialog.Title>
			<Dialog.Description> Are you sure you want to send the {label} email? </Dialog.Description>
		</Dialog.Header>

		{#if ownJob}
			<div class="mb-4 flex flex-col gap-2">
				<div class="flex justify-between text-sm">
					<span>
						Started by {ownJob.startedBy}
						{#if ownJob.current}
							, sending to {ownJob.current}
						{/if}
					</span>
					<span>{done}/{ownJob.total}</span>
				</div>
				<div class="h-2 w-full overflow-hidden rounded-full bg-secondary">
					<div class="h-full bg-primary transition-all" style="width: {percent}%"></div>
				</div>
				{#if !ownJob.running}
					<p class="text-sm text-muted-foreground">
						Finished: {ownJob.sent} sent, {ownJob.failed.length} failed, {ownJob.skipped} already
						emailed
					</p>
				{/if}
				{#if ownJob.failed.length > 0}
					<ul class="max-h-32 overflow-y-auto text-sm text-destructive">
						{#each ownJob.failed as failure (failure.email)}
							<li>{failure.email}: {failure.error}</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}

		{#if !ownJob?.running}
			<Dialog.Footer>
				<Dialog.Close type="button" class={buttonVariants({ variant: 'outline' })}>
					Cancel
				</Dialog.Close>
				<Button disabled={starting || pending === 0 || !!blocked || otherRunning} onclick={start}>
					{#if starting}
						<Spinner />
					{/if}
					Send {pending.toLocaleString()} emails
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

{#if blocked}
	<p class="text-sm text-muted-foreground">{blocked}</p>
{:else if otherRunning}
	<p class="text-sm text-muted-foreground">Another lifecycle email send is running.</p>
{/if}

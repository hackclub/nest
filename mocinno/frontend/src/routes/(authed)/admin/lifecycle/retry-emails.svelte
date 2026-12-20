<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { getFlash } from 'sveltekit-flash-message';
	import { page } from '$app/state';
	import trpc from '#lib/trpc.js';

	let { pending, onFinished }: { pending: number; onFinished: () => void } = $props();

	const flash = getFlash(page);
	let working = $state(false);

	const retry = async () => {
		working = true;
		try {
			const result = await trpc.admin.retrySuspensionEmails.mutate();
			$flash = { message: result.message, type: result.success ? 'success' : 'error' };
		} catch (err) {
			$flash = { message: err instanceof Error ? err.message : String(err), type: 'error' };
		} finally {
			working = false;
		}
		onFinished();
	};
</script>

<Button variant="outline" disabled={working} onclick={retry}>
	{#if working}<Spinner />{/if}
	Retry {pending.toLocaleString()} emails
</Button>

<script lang="ts">
	import { getFlash } from 'sveltekit-flash-message';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import trpc from '#lib/trpc.js';
	import { APP_DOMAIN, APP_SECURE } from '$app/env/public';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';

	const flash = getFlash(page);

	let { code }: { code: string } = $props();

	let deleteWorking = $state(false);

	const deleteInvite = async () => {
		deleteWorking = true;
		const result = await trpc.admin.deleteInvite.mutate({
			code
		});
		await refreshAll();
		$flash = {
			message: result.message,
			type: result.success ? 'success' : 'error'
		};
		deleteWorking = false;
	};

	const copyInviteCode = async () => {
		await navigator.clipboard.writeText(
			`${APP_SECURE ? 'https' : 'http'}://${APP_DOMAIN}?invite=${code}`
		);
	};
</script>

<Button onclick={deleteInvite} variant="destructive" disabled={deleteWorking}>
	{#if deleteWorking}
		<Spinner />
	{/if}
	Revoke
</Button>
<Button onclick={copyInviteCode} variant="outline">Copy Code</Button>

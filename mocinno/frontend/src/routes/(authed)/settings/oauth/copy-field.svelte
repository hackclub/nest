<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import { Button } from '#lib/components/ui/button/index.js';

	let { label, value }: { label: string; value: string } = $props();

	let copied = $state(false);

	const copy = async () => {
		await navigator.clipboard.writeText(value);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	};
</script>

<div class="flex items-center gap-2">
	<span class="w-28 shrink-0 text-sm font-medium">{label}</span>
	<code class="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 text-sm break-all">{value}</code>
	<Button variant="outline" size="icon-sm" onclick={copy} aria-label="Copy {label}">
		{#if copied}
			<CheckIcon />
		{:else}
			<CopyIcon />
		{/if}
	</Button>
</div>

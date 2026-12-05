<script lang="ts">
	let { children } = $props();
</script>

<div class="mx-auto flex w-full max-w-4xl flex-1 flex-col py-4 md:px-0">
	{@render children?.()}
</div>

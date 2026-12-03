<script lang="ts">
	let { href }: { href: string } = $props();
</script>

<a
	{href}
	rel="external noreferrer"
	target="_blank"
	class="block max-w-56 truncate hover:underline"
	title={href}
>
	{href}
</a>

<script lang="ts">
	import NestLogo from '#lib/components/nestlogo.svelte';
	import { resolve } from '$app/paths';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<div class="grid min-h-svh lg:grid-cols-2">
	<div class="flex flex-col gap-4 p-6 md:p-10">
		<div class="flex justify-center gap-2 md:justify-start">
			<a href={resolve('/(overview)')}>
				<NestLogo width={70} height={70} class="text-foreground" />
			</a>
		</div>
		<div class="flex flex-1 items-center justify-center">
			<div class="w-full max-w-xs">
				{@render children()}
			</div>
		</div>
		<div class="flex w-full items-center justify-between">
			<span>gimme ui ideas this is a placeholder</span>
			<span class="hidden lg:block">
				Photo taken at
				<a
					class="text-primary underline transition-all hover:opacity-80"
					href="https://midnight.hackclub.com"
				>
					Midnight 2026
				</a>
			</span>
		</div>
	</div>
	<div class="relative hidden bg-muted lg:block">
		<img
			src="https://photos.hackclub.com/share/sKl4NEZ_4szo/raw"
			alt="Midnight 2026"
			class="absolute inset-0 h-full w-full object-cover"
		>
	</div>
</div>

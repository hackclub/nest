<script lang="ts">
	import MenuIcon from '@lucide/svelte/icons/menu';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as NavigationMenu from '#lib/components/ui/navigation-menu/index.js';
	import { navigationMenuTriggerStyle } from '#lib/components/ui/navigation-menu/navigation-menu-trigger.svelte';
	import { getContainerContext } from '#lib/user.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';

	let { admin, viewer, reviewer }: { admin: boolean; viewer: boolean; reviewer: boolean } =
		$props();
	let isMobileNavOpen = $state(false);

	const container = getContainerContext();

	type NavigationItem = { label: string; href: ResolvedPathname };

	const navigationItems = $derived.by((): NavigationItem[] => {
		if (
			container() &&
			!page.url.pathname.startsWith('/admin') &&
			!page.url.pathname.startsWith('/settings')
		) {
			return [
				{ label: 'Dashboard', href: resolve('/(authed)/dashboard') },
				{ label: 'Terminal', href: resolve('/(authed)/dashboard/terminal') },
				{ label: 'Domains', href: resolve('/(authed)/dashboard/domains') },
				{ label: 'Keys', href: resolve('/(authed)/dashboard/keys') },
				{ label: 'Email', href: resolve('/(authed)/dashboard/email') },
				{ label: 'Projects', href: resolve('/(authed)/dashboard/projects') },
				{ label: 'Backups', href: resolve('/(authed)/dashboard/backups') }
			];
		}

		if (page.url.pathname.startsWith('/admin')) {
			if (!admin && !viewer) {
				return [{ label: 'Applications', href: resolve('/(authed)/admin/applications') }];
			}

			return [
				{ label: 'Stats', href: resolve('/(authed)/admin') },
				...(admin || reviewer
					? [{ label: 'Applications', href: resolve('/(authed)/admin/applications') }]
					: []),
				...(admin
					? [
							{ label: 'Invites', href: resolve('/(authed)/admin/invites') },
							{ label: 'Containers', href: resolve('/(authed)/admin/containers') },
							{ label: 'Lifecycle', href: resolve('/(authed)/admin/lifecycle') },
							{ label: 'Usage', href: resolve('/(authed)/admin/usage') },
							{ label: 'Projects', href: resolve('/(authed)/admin/projects') },
							{ label: 'OAuth', href: resolve('/(authed)/admin/oauth') },
							{ label: 'Health', href: resolve('/(authed)/admin/health') }
						]
					: []),
				{ label: 'Unified', href: resolve('/(authed)/admin/unified') },
				{ label: 'Engagement', href: resolve('/(authed)/admin/engagement') }
			];
		}

		if (page.url.pathname.startsWith('/settings')) {
			return [
				{ label: 'Themes', href: resolve('/(authed)/settings') },
				{ label: 'API', href: resolve('/(authed)/settings/api') },
				{ label: 'OAuth', href: resolve('/(authed)/settings/oauth') }
			];
		}

		return [{ label: 'Apply', href: resolve('/(authed)/application') }];
	});
</script>

<header class="sticky top-0 z-50 flex w-full items-center border-b bg-background">
	<div class="flex h-(--header-height) w-full items-center gap-2 px-4">
		<span class="font-bold">
			{page.url.pathname.startsWith('/admin')
				? admin
					? 'Nest Admin'
					: viewer
						? 'Nest Stats'
						: 'Nest Review'
				: 'Nest'}
		</span>
		<div class="ms-auto flex w-auto md:hidden">
			<button
				type="button"
				class="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
				aria-label="Toggle navigation menu"
				aria-expanded={isMobileNavOpen}
				aria-controls="dashboard-mobile-navigation"
				onclick={() => (isMobileNavOpen = !isMobileNavOpen)}
			>
				<MenuIcon aria-hidden="true" />
				Menu
			</button>
		</div>
		<NavigationMenu.Root class="hidden md:flex">
			<NavigationMenu.List>
				{#each navigationItems as item (item.href)}
					<NavigationMenu.Item>
						<NavigationMenu.Link>
							{#snippet child()}
								<a href={item.href} class={navigationMenuTriggerStyle()}>{item.label}</a>
							{/snippet}
						</NavigationMenu.Link>
					</NavigationMenu.Item>
				{/each}
			</NavigationMenu.List>
		</NavigationMenu.Root>
		<div class="hidden w-full md:ms-auto md:flex md:w-auto">
			{#if !page.url.pathname.startsWith('/admin') && !page.url.pathname.startsWith('/settings')}
				<Button href={resolve('/(authed)/settings')} class="cursor-pointer">Settings</Button>
				{#if admin}
					<Button href={resolve('/(authed)/admin')}>
						<span class="rainbow-text">Admin Panel</span>
					</Button>
				{:else if viewer}
					<Button href={resolve('/(authed)/admin')}>
						<span class="rainbow-text">Stats Panel</span>
					</Button>
				{/if}
				{#if reviewer && !admin}
					<Button href={resolve('/(authed)/admin/applications')}>
						<span class="rainbow-text">Review Panel</span>
					</Button>
				{/if}
			{:else}
				<Button href={resolve('/(authed)/dashboard')}>Back to Dashboard</Button>
			{/if}
		</div>
	</div>
	{#if isMobileNavOpen}
		<nav
			id="dashboard-mobile-navigation"
			aria-label="Mobile navigation"
			class="absolute inset-x-0 top-full z-50 border-b bg-background p-4 shadow-lg md:hidden"
		>
			<ul class="flex flex-col gap-1">
				{#each navigationItems as item (item.href)}
					<li>
						<a
							href={item.href}
							class="block rounded-md px-3 py-2 text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
							onclick={() => (isMobileNavOpen = false)}
						>
							{item.label}
						</a>
					</li>
				{/each}
			</ul>
			<div class="mt-3 flex flex-col gap-2 border-t pt-3">
				{#if !page.url.pathname.startsWith('/admin') && !page.url.pathname.startsWith('/settings')}
					<Button
						href={resolve('/(authed)/settings')}
						onclick={() => (isMobileNavOpen = false)}
						class="w-full justify-start"
					>
						Settings
					</Button>
					{#if admin}
						<Button
							href={resolve('/(authed)/admin')}
							onclick={() => (isMobileNavOpen = false)}
							class="w-full justify-start"
						>
							<span class="rainbow-text">Admin Panel</span>
						</Button>
					{:else if viewer}
						<Button
							href={resolve('/(authed)/admin')}
							onclick={() => (isMobileNavOpen = false)}
							class="w-full justify-start"
						>
							<span class="rainbow-text">Stats Panel</span>
						</Button>
					{/if}
					{#if reviewer && !admin}
						<Button
							href={resolve('/(authed)/admin/applications')}
							onclick={() => (isMobileNavOpen = false)}
							class="w-full justify-start"
						>
							<span class="rainbow-text">Review Panel</span>
						</Button>
					{/if}
				{:else}
					<Button
						href={resolve('/(authed)/dashboard')}
						onclick={() => (isMobileNavOpen = false)}
						class="w-full justify-start"
					>
						Back to Dashboard
					</Button>
				{/if}
			</div>
		</nav>
	{/if}
</header>

<style>
	@keyframes rainbow {
		0% {
			color: red;
		}
		42% {
			color: lime;
		}
		57% {
			color: blue;
		}
		71% {
			color: indigo;
		}
		85% {
			color: violet;
		}
		100% {
			color: red;
		}
	}

	.rainbow-text {
		animation: rainbow 3s linear infinite;
	}
</style>

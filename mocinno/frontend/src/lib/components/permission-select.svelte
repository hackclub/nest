<script lang="ts">
	import type { Perms } from '@mocinno/backend/permissions';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { descriptions } from '#lib/oauth-scopes.js';

	// Has to be inside a Form.Fieldset, each checkbox is one of its controls
	let { value = $bindable(), options }: { value: Perms[]; options: readonly Perms[] } = $props();

	const uid = $props.id();

	const labels: Record<string, string> = {
		containers: 'Container',
		backup: 'Backups',
		domains: 'Domains',
		projects: 'Projects',
		'ssh-keys': 'SSH keys'
	};

	const groups = $derived(
		Object.entries(Object.groupBy(options, (perm) => perm.split(':')[0] ?? perm))
	);
	const allSelected = $derived(options.every((perm) => value.includes(perm)));

	// Filters options rather than appending, so the order stays the same however they're picked
	const toggle = (perm: Perms, checked: boolean) => {
		value = options.filter((option) => (option === perm ? checked : value.includes(option)));
	};
</script>

<div class="rounded-lg border border-border">
	<div class="flex items-center gap-2 border-b border-border bg-muted/25 px-4 py-3">
		<Checkbox
			id="{uid}-all"
			bind:checked={() => allSelected, (checked) => (value = checked ? [...options] : [])}
			indeterminate={value.length > 0 && !allSelected}
		/>
		<Label for="{uid}-all">Select all</Label>
		<span class="ms-auto text-sm text-muted-foreground">
			{value.length} of {options.length} selected
		</span>
	</div>
	<div class="divide-y divide-border">
		{#each groups as [resource, perms] (resource)}
			<div
				role="group"
				aria-labelledby="{uid}-{resource}"
				class="grid gap-3 px-4 py-3 sm:grid-cols-[8rem_1fr_1fr]"
			>
				<span id="{uid}-{resource}" class="text-sm font-medium">
					{labels[resource] ?? resource}
				</span>
				{#each perms ?? [] as perm (perm)}
					<div class="flex items-start gap-2">
						<Form.Control>
							{#snippet children({ props })}
								<Checkbox
									{...props}
									value={perm}
									bind:checked={() => value.includes(perm), (checked) => toggle(perm, checked)}
								/>
								<Form.Label class="flex-col items-start gap-1 font-normal">
									<span class="font-medium capitalize">{perm.split(':')[1]}</span>
									<span class="text-muted-foreground">{descriptions[perm]}</span>
								</Form.Label>
							{/snippet}
						</Form.Control>
					</div>
				{/each}
			</div>
		{/each}
	</div>
</div>

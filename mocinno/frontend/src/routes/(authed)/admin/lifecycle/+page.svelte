<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import AdminTable from '#lib/components/tables/admin-table.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import {
		agedOutColumns,
		agedOutCsv,
		neverShippedColumns,
		neverShippedCsv,
		staleColumns,
		staleCsv,
		asLifecycleTab,
		suspendedColumns,
		suspendedCsv,
		suspensionColumns,
		suspensionCsv,
		toWarnColumns,
		toWarnCsv,
		type LifecycleRow
	} from '#lib/components/tables/lifecycle-table.js';
	import { downloadCsv } from '#lib/components/tables/csv.js';
	import type { PaginationState } from '@tanstack/table-core';
	import { invalidateAll } from '$app/navigation';
	import EmailControls from './email-controls.svelte';
	import SuspendControls from './suspend-controls.svelte';
	import Exemptions from './exemptions.svelte';
	import RetryEmails from './retry-emails.svelte';

	let { data } = $props();

	const lists = $derived(data.lists);

	const tabs = $derived([
		{
			id: 'agedOut',
			title: 'Aged out',
			detail: 'Verified, but now over 18 on Hack Club Auth',
			rows: lists.agedOut,
			columns: agedOutColumns,
			csv: agedOutCsv,
			fileName: 'aged-out',
			email: { kind: 'aged_out', label: 'alum' }
		},
		{
			id: 'neverShipped',
			title: 'Never shipped',
			detail: 'No approved projects, on Nest for over 3 months',
			rows: lists.neverShipped,
			columns: neverShippedColumns,
			csv: neverShippedCsv,
			fileName: 'never-shipped'
		},
		{
			id: 'toWarn',
			title: 'Suspension warning',
			detail: 'No approved projects, on Nest for over 2 months',
			rows: lists.toWarn,
			columns: toWarnColumns,
			csv: toWarnCsv,
			fileName: 'suspension-warning',
			email: { kind: 'never_shipped', label: 'suspension warning' }
		},
		{
			id: 'toSuspend',
			title: 'Suspension',
			detail: 'Warned 30+ days ago, still no ships',
			...asLifecycleTab(lists.toSuspend, suspensionColumns, suspensionCsv),
			fileName: 'suspension'
		},
		{
			id: 'suspended',
			title: 'Suspended',
			detail: 'Restored once they ship or are exempted',
			...asLifecycleTab(lists.suspended, suspendedColumns, suspendedCsv),
			fileName: 'suspended'
		},
		{
			id: 'stale',
			title: 'No ships in 3 months',
			detail: 'Has shipped, but not in the last 90 days',
			rows: lists.stale,
			columns: staleColumns,
			csv: staleCsv,
			fileName: 'no-ships-3-months'
		}
	] as const);

	let activeId = $state<(typeof tabs)[number]['id']>('agedOut');
	let searchQuery = $state('');
	let pagination = $state<PaginationState>({ pageIndex: 0, pageSize: 10 });

	const active = $derived(tabs.find((tab) => tab.id === activeId)!);

	const backfillDone = $derived(!!lists.backfill?.startsWith('finished'));

	const dueCount = $derived(lists.toSuspend.filter((row) => row.suspension === 'due').length);

	const pendingCount = (rows: LifecycleRow[]) =>
		new Set(
			rows
				.filter((row) => row.email && (!row.emailed || row.emailed.status === 'failed'))
				.map((row) => row.email!.trim().toLowerCase())
		).size;

	const filteredRows = $derived.by(() => {
		const query = searchQuery.trim().toLowerCase();
		if (!query) return active.rows;
		return active.rows.filter(
			(row) =>
				row.username.toLowerCase().includes(query) || row.email?.toLowerCase().includes(query)
		);
	});

	const pageRows = $derived(
		filteredRows.slice(
			pagination.pageIndex * pagination.pageSize,
			(pagination.pageIndex + 1) * pagination.pageSize
		)
	);

	const authGaps = $derived(
		[
			{ count: lists.notChecked, label: 'not checked on Hack Club Auth yet' },
			{ count: lists.notFound, label: 'not found on Hack Club Auth' },
			{ count: lists.noEmail, label: 'with no email on file' }
		]
			.filter((gap) => gap.count > 0)
			.map((gap) => `${gap.count.toLocaleString()} ${gap.label}`)
	);

	function selectTab(id: typeof activeId) {
		activeId = id;
		searchQuery = '';
		pagination = { ...pagination, pageIndex: 0 };
	}
</script>

<Head title="Lifecycle" />

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">Lifecycle</h2>
	<p class="mt-1 text-muted-foreground">
		Who has aged out or stopped shipping<br />Last checked on Hack Club Auth: {lists.lastChecked
			? new Date(lists.lastChecked).toLocaleString()
			: 'not yet'}
	</p>
	<Separator class="my-4" />

	{#if !lists.backfill?.startsWith('finished')}
		<p class="rounded-md border border-border bg-muted p-4 text-sm text-muted-foreground">
			{lists.backfill
				? `The one-time Unified backfill ${lists.backfill}, but hasn't finished.`
				: 'The one-time Unified backfill has not been run.'} Only projects approved in the last 90 days
			are known until it does, so the shipping lists will be wrong (<code>
				bun run unified:backfill
			</code>).
		</p>
	{/if}

	{#if lists.checkError}
		<p
			class="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
		>
			{lists.checkError}
		</p>
	{/if}

	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
		{#each tabs as tab (tab.id)}
			<button
				type="button"
				class={[
					'rounded-md border p-4 text-start',
					activeId === tab.id ? 'border-primary bg-muted' : 'border-border'
				]}
				aria-pressed={activeId === tab.id}
				onclick={() => selectTab(tab.id)}
			>
				<h4 class="text-sm font-medium text-muted-foreground">{tab.title}</h4>
				<p class="text-xl font-bold">
					{(tab.id === 'toSuspend' ? dueCount : tab.rows.length).toLocaleString()}
				</p>
				<p class="text-sm text-muted-foreground">{tab.detail}</p>
			</button>
		{/each}
	</div>

	{#if active.id === 'suspended' || active.id === 'toSuspend'}
		{@const stats = lists.suspensionStats}
		{@const restored = stats.restored.shipped + stats.restored.exempt + stats.restored.admin}
		<p class="text-sm text-muted-foreground">
			{stats.total.toLocaleString()} suspended so far: {stats.active.toLocaleString()} still suspended,
			{restored.toLocaleString()} restored ({stats.restored.shipped} shipped, {stats.restored
				.exempt}
			exempt, {stats.restored.admin} by admin), {stats.purged} purged. Restore rate {stats.restoreRate ===
			null
				? 'unknown'
				: `${Math.round(stats.restoreRate * 100)}%`}, assumed {Math.round(
				stats.assumedRate * 100
			)}%.
		</p>
	{/if}

	{#if authGaps.length > 0}
		<p class="text-sm text-muted-foreground">
			The aged-out list may be missing containers: {authGaps.join(', ')}.
		</p>
	{/if}

	<div class="flex flex-wrap items-center justify-end gap-2">
		<Exemptions exemptions={lists.exemptions} onChanged={invalidateAll} />
		{#if active.id === 'suspended' && lists.pendingEmails > 0}
			<RetryEmails pending={lists.pendingEmails} onFinished={invalidateAll} />
		{/if}
		{#if active.id === 'toSuspend'}
			<SuspendControls
				due={dueCount}
				blocked={backfillDone ? undefined : 'Waiting on the Unified backfill'}
				onFinished={invalidateAll}
			/>
		{/if}
		{#if 'email' in active && active.email}
			{#key active.id}
				<EmailControls
					kind={active.email.kind}
					label={active.email.label}
					pending={pendingCount(active.rows)}
					blocked={active.email.kind === 'never_shipped' && !backfillDone
						? 'Sending is disabled until the Unified backfill finishes.'
						: undefined}
					onFinished={invalidateAll}
				/>
			{/key}
		{/if}
		<Button
			variant="outline"
			disabled={filteredRows.length === 0}
			onclick={() => downloadCsv(`nest-${active.fileName}`, active.csv, filteredRows)}
		>
			Download CSV
		</Button>
	</div>

	{#key activeId}
		<AdminTable
			data={pageRows}
			columns={active.columns}
			onPageChange={(next) => (pagination = next)}
			bind:searchQuery
			pageCount={Math.max(1, Math.ceil(filteredRows.length / pagination.pageSize))}
			rowCount={filteredRows.length}
			isManualPagination={true}
		/>
	{/key}
</div>

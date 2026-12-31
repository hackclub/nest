import { createColumnHelper, renderComponent } from '@tanstack/svelte-table';
import type { RouterOutput } from '#lib/trpc.js';
import type { DataTableFeatures } from './admin-table-features.js';
import ApplicationsTableActions from './applications-table-actions.svelte';
import ReasonSnippet from './reason-snippet.svelte';

const columnHelper = createColumnHelper<
	DataTableFeatures,
	RouterOutput['admin']['getApplications']['all'][number]
>();

export const columns = columnHelper.columns([
	columnHelper.accessor((row) => row.email || row.user?.email, {
		id: 'email',
		header: 'Email'
	}),
	columnHelper.accessor('username', {
		header: 'Username'
	}),
	columnHelper.accessor('reason', {
		cell: ({ row }) => {
			return renderComponent(ReasonSnippet, {
				reason: row.original.reason
			});
		},
		header: 'Reason'
	}),
	columnHelper.accessor('created_at', {
		cell: (info) => info.getValue()?.toDateString(),
		header: 'Submitted'
	}),
	columnHelper.display({
		id: 'actions',
		cell: ({ row }) => {
			return renderComponent(ApplicationsTableActions, {
				id: row.original.id,
				reviewer: row.original.reviewer ?? row.original.reviewed_by,
				rejectionReason: row.original.rejection_reason,
				status: row.original.status as 'pending' | 'approved' | 'rejected'
			});
		},
		header: 'Actions'
	})
]);

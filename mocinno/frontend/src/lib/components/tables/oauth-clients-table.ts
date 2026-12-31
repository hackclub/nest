import { createColumnHelper, renderComponent } from '@tanstack/svelte-table';
import type { RouterOutput } from '#lib/trpc.js';
import type { DataTableFeatures } from './admin-table-features.js';
import OAuthClientsTableActions from './oauth-clients-table-actions.svelte';

export type OAuthClientRow = RouterOutput['admin']['getOAuthClients']['data'][number];

const columnHelper = createColumnHelper<DataTableFeatures, OAuthClientRow>();

export const columns = columnHelper.columns([
	columnHelper.accessor((row) => row.name ?? 'Unnamed', {
		id: 'name',
		header: 'Name'
	}),
	columnHelper.accessor(
		(row) => row.ownerEmail ?? (row.selfRegistered ? 'Self-registered' : 'None'),
		{
			id: 'owner',
			header: 'Owner'
		}
	),
	columnHelper.accessor((row) => (row.disabled ? 'Disabled' : 'Active'), {
		id: 'status',
		header: 'Status'
	}),
	columnHelper.accessor('users', {
		header: 'Users'
	}),
	columnHelper.accessor('createdAt', {
		cell: (info) => info.getValue()?.toDateString(),
		header: 'Created'
	}),
	columnHelper.display({
		id: 'actions',
		cell: ({ row }) => renderComponent(OAuthClientsTableActions, { client: row.original }),
		header: 'Actions'
	})
]);

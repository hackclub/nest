import { createColumnHelper, type ColumnDef } from '@tanstack/svelte-table';
import type { DataTableFeatures } from './admin-table-features.js';
import type { CsvColumn } from './csv.js';
import { type RouterOutput } from '#lib/trpc.js';

export type LifecycleRow = RouterOutput['admin']['getLifecycleLists']['agedOut'][number];

const columnHelper = createColumnHelper<DataTableFeatures, LifecycleRow>();

const day = (date: Date | null | undefined) => date?.toDateString() ?? 'Never';

const person = columnHelper.columns([
	columnHelper.accessor('username', {
		header: 'Username'
	}),
	columnHelper.accessor((row) => row.email ?? 'Unknown', {
		id: 'email',
		header: 'Email'
	}),
	columnHelper.accessor((row) => row.node ?? 'Unknown', {
		id: 'node',
		header: 'Node'
	}),
	columnHelper.accessor('joinedAt', {
		cell: (info) => info.getValue()?.toDateString() ?? 'Unknown',
		header: 'Joined'
	})
]);

const lastSsh = columnHelper.accessor('lastSshAt', {
	cell: (info) => day(info.getValue()),
	header: 'Last SSH'
});

const lastShipped = columnHelper.accessor('lastShippedAt', {
	cell: (info) => info.getValue()?.toDateString() ?? 'Unknown date',
	header: 'Last shipped'
});

const emailedLabel = (emailed: LifecycleRow['emailed']) => {
	if (!emailed) return 'No';
	if (emailed.status === 'sent') return emailed.sentAt?.toDateString() ?? 'Yes';
	if (emailed.status === 'failed') return 'Failed';
	// claimed but never confirmed, so it may or may not have gone out
	return 'Unconfirmed';
};

const emailed = columnHelper.accessor('emailed', {
	cell: (info) => emailedLabel(info.getValue()),
	header: 'Emailed'
});

const suspendAfter = columnHelper.accessor((row) => row.emailed?.suspendAfter ?? null, {
	id: 'suspendAfter',
	cell: (info) => info.getValue()?.toDateString() ?? '',
	header: 'Suspend after'
});

export const agedOutColumns = columnHelper.columns([
	...person,
	columnHelper.accessor('agedOutAt', {
		cell: (info) => info.getValue()?.toDateString() ?? 'Unknown',
		header: 'First seen aged out'
	}),
	lastSsh,
	emailed
]);

export const neverShippedColumns = columnHelper.columns([...person, lastSsh]);

export const toWarnColumns = columnHelper.columns([...person, lastSsh, emailed, suspendAfter]);

export const staleColumns = columnHelper.columns([...person, lastShipped, lastSsh]);

type LifecycleCsvColumn = CsvColumn<LifecycleRow>;

// yyyy-mm-dd in the viewer's timezone, matching the dates in the table
const isoDay = (date: Date | null | undefined) => date?.toLocaleDateString('en-CA');

const personCsv: LifecycleCsvColumn[] = [
	{ header: 'Username', value: (row) => row.username },
	{ header: 'Email', value: (row) => row.email },
	{ header: 'Node', value: (row) => row.node },
	{ header: 'Joined', value: (row) => isoDay(row.joinedAt) }
];

const lastSshCsv: LifecycleCsvColumn = {
	header: 'Last SSH',
	value: (row) => isoDay(row.lastSshAt)
};

const emailedCsv: LifecycleCsvColumn[] = [
	{ header: 'Email status', value: (row) => row.emailed?.status },
	{ header: 'Emailed', value: (row) => isoDay(row.emailed?.sentAt) }
];

export const agedOutCsv: LifecycleCsvColumn[] = [
	...personCsv,
	{ header: 'First seen aged out', value: (row) => isoDay(row.agedOutAt) },
	lastSshCsv,
	...emailedCsv
];

export const neverShippedCsv: LifecycleCsvColumn[] = [...personCsv, lastSshCsv];

export const toWarnCsv: LifecycleCsvColumn[] = [
	...personCsv,
	lastSshCsv,
	...emailedCsv,
	{ header: 'Suspend after', value: (row) => isoDay(row.emailed?.suspendAfter) }
];

export const staleCsv: LifecycleCsvColumn[] = [
	...personCsv,
	{ header: 'Last shipped', value: (row) => isoDay(row.lastShippedAt) },
	lastSshCsv
];

export type SuspensionRow = RouterOutput['admin']['getLifecycleLists']['toSuspend'][number];
export type SuspendedRow = RouterOutput['admin']['getLifecycleLists']['suspended'][number];

const suspensionHelper = createColumnHelper<DataTableFeatures, SuspensionRow>();
const suspendedHelper = createColumnHelper<DataTableFeatures, SuspendedRow>();

const suspensionLabels: Record<SuspensionRow['suspension'], string> = {
	due: 'Due',
	waiting: 'Waiting',
	unconfirmed: 'Warning unconfirmed',
	exempt: 'Exempt',
	suspended: 'Suspended'
};

export const suspensionColumns = suspensionHelper.columns([
	suspensionHelper.accessor('username', { header: 'Username' }),
	suspensionHelper.accessor((row) => row.email ?? 'Unknown', { id: 'email', header: 'Email' }),
	suspensionHelper.accessor((row) => row.node ?? 'Unknown', { id: 'node', header: 'Node' }),
	suspensionHelper.accessor('lastSshAt', {
		cell: (info) => day(info.getValue()),
		header: 'Last SSH'
	}),
	suspensionHelper.accessor('warnedAt', {
		cell: (info) => info.getValue()?.toDateString() ?? 'Unconfirmed',
		header: 'Warned'
	}),
	suspensionHelper.accessor('suspendAfter', {
		cell: (info) => info.getValue()?.toDateString() ?? '',
		header: 'Suspend after'
	}),
	suspensionHelper.accessor('suspension', {
		cell: (info) => suspensionLabels[info.getValue()],
		header: 'Status'
	})
]);

const resolutionLabel = (row: SuspendedRow) => {
	if (row.resolution === 'shipped') return 'Shipped, restores at next check';
	if (row.resolution === 'exempt') return 'Exempt, restores at next check';
	return '';
};

export const suspendedColumns = suspendedHelper.columns([
	suspendedHelper.accessor('username', { header: 'Username' }),
	suspendedHelper.accessor('email', { header: 'Email' }),
	suspendedHelper.accessor('node', { header: 'Node' }),
	suspendedHelper.accessor('suspendedAt', {
		cell: (info) => info.getValue().toDateString(),
		header: 'Suspended'
	}),
	suspendedHelper.accessor('suspendedBy', { header: 'By' }),
	suspendedHelper.accessor((row) => row.emailed ?? 'No', { id: 'emailed', header: 'Emailed' }),
	suspendedHelper.accessor(resolutionLabel, { id: 'resolution', header: 'Restore' })
]);

export const suspensionCsv: CsvColumn<SuspensionRow>[] = [
	{ header: 'Username', value: (row) => row.username },
	{ header: 'Email', value: (row) => row.email },
	{ header: 'Node', value: (row) => row.node },
	{ header: 'Joined', value: (row) => isoDay(row.joinedAt) },
	{ header: 'Last SSH', value: (row) => isoDay(row.lastSshAt) },
	{ header: 'Warned', value: (row) => isoDay(row.warnedAt) },
	{ header: 'Suspend after', value: (row) => isoDay(row.suspendAfter) },
	{ header: 'Status', value: (row) => row.suspension }
];

export const suspendedCsv: CsvColumn<SuspendedRow>[] = [
	{ header: 'Username', value: (row) => row.username },
	{ header: 'Email', value: (row) => row.email },
	{ header: 'Node', value: (row) => row.node },
	{ header: 'Suspended', value: (row) => isoDay(row.suspendedAt) },
	{ header: 'Suspended by', value: (row) => row.suspendedBy },
	{ header: 'Emailed', value: (row) => row.emailed },
	{ header: 'Resolution', value: (row) => row.resolution }
];

export const asLifecycleTab = <T extends { username: string; email: string | null }>(
	rows: T[],
	columns: ColumnDef<DataTableFeatures, T>[],
	csv: CsvColumn<T>[]
) =>
	({ rows, columns, csv }) as unknown as {
		rows: LifecycleRow[];
		columns: ColumnDef<DataTableFeatures, LifecycleRow>[];
		csv: LifecycleCsvColumn[];
	};

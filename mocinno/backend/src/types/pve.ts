import { z } from 'zod';

// Proxmox sends booleans as 0 and 1
const pveBoolean = z.union([z.boolean(), z.literal([0, 1]).transform((value) => value === 1)]);

const runningStatus = z.enum(['stopped', 'running']);

const archType = z.enum(['amd64', 'arm64', 'armhf', 'i386', 'riscv32', 'riscv64']);

const cMode = z.enum(['shell', 'console', 'tty']);

const lock = z.enum([
	'backup',
	'create',
	'destroyed',
	'disk',
	'fstrim',
	'migrate',
	'mounted',
	'rollback',
	'snapshot',
	'snapshot-delete'
]);

const osType = z.enum([
	'debian',
	'devuan',
	'ubuntu',
	'centos',
	'fedora',
	'opensuse',
	'archlinux',
	'alpine',
	'gentoo',
	'nixos',
	'unmanaged'
]);

export const nodeLXCConfigSchema = z
	.object({
		arch: archType,
		cmode: cMode,
		console: pveBoolean,
		cores: z.number(),
		cpulimit: z.number(),
		cpuunits: z.number(),
		debug: pveBoolean,
		description: z.string(),
		//device list is not an array and it's string entries, handle manually lmao
		entrypoint: z.string(),
		env: z.string(),
		features: z.string(),
		hookscript: z.string(),
		hostname: z.string(),
		lock,
		//lxc: z.array(z.unknown()),
		memory: z.number(),
		//mp is also not an array
		net0: z.string(),
		nameserver: z.string(),
		onboot: pveBoolean,
		ostype: osType,
		protection: pveBoolean,
		rootfs: z.string(),
		searchdomain: z.string(),
		startup: z.string(),
		swap: z.number(),
		tags: z.string(),
		template: pveBoolean,
		timezone: z.string(),
		tty: z.number(),
		unprivileged: pveBoolean
		//unused is also not an array
	})
	.partial();

export type NodeLXCConfig = z.infer<typeof nodeLXCConfigSchema>;

export const nodeLXCInterfacesSchema = z.array(
	z
		.object({
			'hardware-address': z.string(),
			hwaddr: z.string(),
			'ip-addresses': z.array(
				z.object({
					'ip-address': z.string(),
					'ip-address-type': z.string(),
					prefix: z.number()
				})
			),
			name: z.string(),
			inet: z.string(),
			inet6: z.string()
		})
		.partial()
);

export type NodeLXCInterfaces = z.infer<typeof nodeLXCInterfacesSchema>;

export const nodeLXCStatusCurrentSchema = z
	.object({
		cpu: z.number(),
		cpus: z.number(),
		disk: z.number(),
		diskread: z.number(),
		diskwrite: z.number(),
		lock: z.string(),
		maxdisk: z.number(),
		maxmem: z.number(),
		maxswap: z.number(),
		mem: z.number(),
		name: z.string(),
		netin: z.number(),
		netout: z.number(),
		pressurecpusome: z.coerce.number(),
		pressureiofull: z.coerce.number(),
		pressureiosome: z.coerce.number(),
		pressurememoryfull: z.coerce.number(),
		pressurememorysome: z.coerce.number(),
		tags: z.string(),
		template: pveBoolean,
		uptime: z.number(),
		status: runningStatus
	})
	.partial();

export type NodeLXCStatusCurrent = z.infer<typeof nodeLXCStatusCurrentSchema>;

export const nodeLXCPendingSchema = z.array(
	z
		.object({
			key: z.string(),
			delete: z.number(),
			pending: z.string(),
			value: z.string()
		})
		.partial()
);

export type NodeLXCPending = z.infer<typeof nodeLXCPendingSchema>;

export const nodeTaskStatusSchema = z
	.object({
		id: z.string(),
		node: z.string(),
		pid: z.number(),
		pstart: z.number(),
		starttime: z.number(),
		status: runningStatus,
		type: z.string(),
		upid: z.string(),
		user: z.string(),
		exitstatus: z.string()
	})
	.partial();

export type NodeTaskStatus = z.infer<typeof nodeTaskStatusSchema>;

// All types in node status are obligatory, there's other types that are all obligatory but i just blanket gave them all partial because lazy
export const nodeStatusSchema = z.object({
	'boot-info': z.object({
		mode: z.enum(['efi', 'legacy-bios']),
		secureboot: pveBoolean
	}),
	cpu: z.number(),
	cpuinfo: z.object({
		cores: z.number(),
		cpus: z.number(),
		model: z.string(),
		sockets: z.number()
	}),
	'current-kernel': z.object({
		machine: z.string(),
		release: z.string(),
		sysname: z.string(),
		version: z.string()
	}),
	loadavg: z.tuple([z.string(), z.string(), z.string()]),
	memory: z.object({
		available: z.number(),
		free: z.number(),
		total: z.number(),
		used: z.number()
	}),
	pveversion: z.string(),
	rootfs: z.object({
		avail: z.number(),
		free: z.number(),
		total: z.number(),
		used: z.number()
	}),
	uptime: z.number() // Proxmox API Docs don't have any uptime property but it works so it apparently exists?
});

export type NodeStatus = z.infer<typeof nodeStatusSchema>;

export const nodeLXCSchema = z.array(
	nodeLXCStatusCurrentSchema.extend({ vmid: z.number().optional() })
);

export type NodeLXC = z.infer<typeof nodeLXCSchema>;

export const nodeStorageStatusSchema = z.object({
	content: z.string(),
	type: z.string(),
	active: pveBoolean,
	avail: z.number(),
	enabled: pveBoolean,
	shared: pveBoolean,
	total: z.number(),
	used: z.number()
});

export type NodeStorageStatus = z.infer<typeof nodeStorageStatusSchema>;

export const nodeTermProxySchema = z.object({
	port: z.number(),
	ticket: z.string(),
	upid: z.string(),
	user: z.string()
});

export type NodeTermProxy = z.infer<typeof nodeTermProxySchema>;

export const nodeLXCStatusStartSchema = z.string();
export const nodeLXCStatusStopSchema = z.string();
export const nodeLXCStatusRebootSchema = z.string();
export const nodeLXCDeleteSchema = z.string();
export const nodeLXCPostSchema = z.string();

export type NodeLXCStatusStart = z.infer<typeof nodeLXCStatusStartSchema>;
export type NodeLXCStatusStop = z.infer<typeof nodeLXCStatusStopSchema>;
export type NodeLXCStatusReboot = z.infer<typeof nodeLXCStatusRebootSchema>;
export type NodeLXCDelete = z.infer<typeof nodeLXCDeleteSchema>;
export type NodeLXCPost = z.infer<typeof nodeLXCPostSchema>;

// types are not 1:1 but i'm lazy rn
export const nodeLXCIndexSchema = z.array(
	nodeLXCConfigSchema.extend({
		vmid: z.number(),
		status: runningStatus,
		name: z.string(),
		cpu: z.number(),
		cpus: z.number()
	})
);

export type NodeLXCIndex = z.infer<typeof nodeLXCIndexSchema>;

export const backupSchema = z.object({
	format: z.string(),
	size: z.number(),
	volid: z.string(),
	ctime: z.number().optional(),
	encrypted: pveBoolean.optional(),
	notes: z.string().optional(),
	parent: z.string().optional(),
	protected: pveBoolean.optional(),
	content: z.string(),
	used: z.number().optional(),
	verification: z
		.object({
			state: z.string(),
			upid: z.string()
		})
		.optional(),
	vmid: z.number().optional()
});

export type Backup = z.infer<typeof backupSchema>;

export const backupAttrsSchema = z.object({
	format: z.string(),
	path: z.string(),
	size: z.number(),
	used: z.number(),
	notes: z.string(),
	protected: pveBoolean
});

export type BackupAttrs = z.infer<typeof backupAttrsSchema>;

export const clusterResourcesSchema = z.array(
	z.object({
		type: z.string(),
		vmid: z.number(),
		node: z.string(),
		status: z.string(),
		cpu: z.number().optional(),
		maxcpu: z.number().optional(),
		mem: z.number().optional(),
		maxmem: z.number().optional(),
		disk: z.number().optional(),
		maxdisk: z.number().optional(),
		netin: z.number().optional(),
		netout: z.number().optional()
	})
);

export type ClusterResources = z.infer<typeof clusterResourcesSchema>;

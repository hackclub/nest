<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import { Xterm, XtermAddon } from '@battlefieldduck/xterm-svelte';
	import type {
		ITerminalOptions,
		ITerminalInitOnlyOptions,
		Terminal
	} from '@battlefieldduck/xterm-svelte';

	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let terminal = $state<Terminal>();
	let shellSocket = $state<WebSocket>();

	const options: ITerminalOptions & ITerminalInitOnlyOptions = {
		fontFamily: 'JetBrains Mono'
	};

	async function onLoad() {
		shellSocket = new WebSocket(`/api/term/${data.container!.id}`);

		// FitAddon Usage
		const fitAddon = new (await XtermAddon.FitAddon()).FitAddon();
		const webglAddon = new (await XtermAddon.WebglAddon()).WebglAddon();
		const attachAddon = new (await XtermAddon.AttachAddon()).AttachAddon(shellSocket);
		terminal?.loadAddon(fitAddon);
		terminal?.loadAddon(webglAddon);
		terminal?.loadAddon(attachAddon);
		fitAddon.fit();

		setInterval(() => {
			fitAddon.fit();
		}, 250);
	}

	async function onResize({ cols, rows }: { cols: number; rows: number }) {
		if (shellSocket && shellSocket.readyState === WebSocket.OPEN) {
			shellSocket.send(JSON.stringify({ type: 'resize', cols, rows }));
		}
	}
</script>

<Head title="Terminal" />

<Xterm
	class="-mx-4 -mb-4 h-[calc(100dvh-var(--header-height))] w-[calc(100%+2rem)] md:mx-0 md:w-full"
	bind:terminal
	{options}
	{onLoad}
	{onResize}
/>

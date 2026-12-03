<script lang="ts">
	import Head from '#lib/components/head.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Xterm, XtermAddon } from '@battlefieldduck/xterm-svelte';
	import type {
		ITerminalOptions,
		ITerminalInitOnlyOptions,
		Terminal
	} from '@battlefieldduck/xterm-svelte';

	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let terminal = $state<Terminal>();

	const options: ITerminalOptions & ITerminalInitOnlyOptions = {
		fontFamily: 'Consolas'
	};

	async function onLoad() {
		console.log('Child component has loaded');

		// FitAddon Usage
		const fitAddon = new (await XtermAddon.FitAddon()).FitAddon();
		const webglAddon = new (await XtermAddon.WebglAddon()).WebglAddon();
		terminal?.loadAddon(fitAddon);
		terminal?.loadAddon(webglAddon);
		fitAddon.fit();

		terminal?.write('Hello World');
	}

	function onData(data: string) {
		console.log('onData()', data);
	}

	function onKey(data: { key: string; domEvent: KeyboardEvent }) {
		console.log('onKey()', data);
	}
</script>

<Head title="Terminal" />

<div class="flex flex-1 flex-col gap-4">
	<h2 class="text-2xl font-bold tracking-tight">Terminal</h2>
	<p class="mt-1 text-muted-foreground">Quick access to your container for troubleshooting.</p>
	<Card.Root class="container w-full flex-1 flex-col">
		<Card.Content class="text-center">
			<p class="text-sm text-muted-foreground">Unavailable, this feature is not yet implemented.</p>
			<Xterm bind:terminal {options} {onLoad} {onData} {onKey} />
		</Card.Content>
	</Card.Root>
</div>

import * as env from './env';
import { route } from './middleware';

import '@/proxy/index.ts';
import { syncAllContainerNetworks } from '@/network';
import { scheduleSatelliteSync } from '@/satellite-sync';

const app = route.createApp();

if (env.NEST_ROLE === 'main') {
	app.route('', (await import('@/routes')).default);

	// Bring container networking in line with the node config (gateways, ipv6 prefix)
	syncAllContainerNetworks().catch((err) => console.error('[network] Startup sync crashed:', err));

	scheduleSatelliteSync();
	Bun.cron('*/5 * * * *', scheduleSatelliteSync);
} else {
	app.route('/api/internal', (await import('@/routes/internal')).default);
}

process.on('uncaughtException', (error) => {
	console.error(error);
});

process.on('unhandledRejection', (error) => {
	console.error(error);
});

export default {
	...app,
	port: env.MOCINNO_PORT,
	maxRequestBodySize: env.MOCINNO_MAX_BODY_REQUEST_SIZE,
	hostname: env.MOCINNO_HOSTNAME,
	idleTimeout: 30
};

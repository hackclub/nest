import * as db from '@/db-helpers';
import * as env from '@/env';
import { isWebSocketUpgrade, proxyRequest, proxyWebSocket, type WSData, wsHandlers } from './utils';

Bun.serve<WSData>({
	port: process.env.PORT || 80,
	hostname: '0.0.0.0',
	// longer than proxyRequest's 30s upstream timeout, bun's default of 10s drops slow pages
	idleTimeout: 35,
	websocket: wsHandlers,

	async fetch(req, server) {
		const host = req.headers.get('host')?.split(':')[0] || '';

		try {
			let target: string;
			const appDomain = env.APP_DOMAIN;

			if (appDomain && host === appDomain) {
				target = `127.0.0.1:${env.MOCINNO_PORT}`;
			} else {
				const domainRow = await db.getDomainByName(host);
				if (!domainRow) return new Response('Not found', { status: 404 });
				target = `${domainRow.ip}:${domainRow.proxy}`;
			}

			if (isWebSocketUpgrade(req)) {
				return (
					proxyWebSocket(req, target, server) ??
					new Response('WebSocket upgrade failed', { status: 500 })
				);
			}

			return proxyRequest(req, target);
		} catch (err) {
			if (err instanceof Error) {
				console.error('HTTP proxy error:', err.message);
			} else {
				console.error('HTTP proxy error:', err);
			}
			return new Response('Bad Gateway', { status: 502 });
		}
	}
});

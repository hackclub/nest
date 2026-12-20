import * as env from '@/env';
import * as db from '@/db-helpers';
import { SHARDS } from '@/utils';
import { forwardedScheme, type ProxyScheme } from './forwarded-scheme';

const shardZones = new Set(SHARDS.map((s) => `${s}.hackclub.app`));
const lastCookieWarning = new Map<string, number>();

export function scopeSetCookies(headers: Headers, host: string) {
	const cookies = headers.getSetCookie();
	if (cookies.length === 0) return;

	headers.delete('set-cookie');
	for (const cookie of cookies) {
		const domainAttrs = [...cookie.matchAll(/;\s*domain\s*=\s*\.?([^;]*)/gi)];
		const zone = domainAttrs
			.map((m) => m[1]?.trim().toLowerCase())
			.find((z) => z && shardZones.has(z));

		if (!zone) {
			headers.append('set-cookie', cookie);
			continue;
		}

		headers.append('set-cookie', cookie.replace(/;\s*domain\s*=[^;]*/gi, ''));

		const now = Date.now();
		if (now - (lastCookieWarning.get(host) ?? 0) > 60 * 60 * 1000) {
			lastCookieWarning.set(host, now);
			console.warn(`[cookie-scope] ${host} tried to set a cookie on ${zone}, stripped Domain`);
		}
	}
}

export async function buildServerNames() {
	const certs = await db.getAllCertificates();
	const serverNames: { [key: string]: { cert: string; key: string } } = {};
	for (const cert of certs) {
		serverNames[cert.domain] = { cert: cert.cert, key: cert.key };
	}
	return serverNames;
}

export function requestScheme(
	req: Request,
	server: Bun.Server<WSData>,
	listenerScheme: ProxyScheme
) {
	return forwardedScheme(
		listenerScheme,
		req.headers.get('x-forwarded-proto'),
		server.requestIP(req)?.address,
		env.TRUSTED_PROXY_IPS
	);
}

export async function proxyRequest(req: Request, target: string, scheme: ProxyScheme) {
	const url = new URL(req.url);
	const targetUrl = new URL(req.url);
	targetUrl.protocol = 'http:';
	targetUrl.host = target;

	const reqHeaders = new Headers(req.headers);

	reqHeaders.delete('accept-encoding');

	reqHeaders.delete('connection');
	reqHeaders.delete('keep-alive');
	reqHeaders.delete('transfer-encoding');
	reqHeaders.delete('upgrade');
	reqHeaders.delete('proxy-connection');
	reqHeaders.delete('te');
	reqHeaders.delete('trailer');

	const xff = req.headers.get('x-forwarded-for');
	reqHeaders.set('x-forwarded-for', xff || '');
	reqHeaders.set('x-forwarded-proto', scheme);
	reqHeaders.set('x-forwarded-host', url.hostname);

	try {
		const proxyRes = await fetch(targetUrl.toString(), {
			method: req.method,
			headers: reqHeaders,
			body: req.method !== 'GET' && req.method !== 'HEAD' ? req.body : undefined,
			redirect: 'manual',
			signal: AbortSignal.timeout(30 * 1000)
		});

		const resHeaders = new Headers(proxyRes.headers);
		resHeaders.delete('content-encoding');
		resHeaders.delete('content-length');
		resHeaders.delete('transfer-encoding');
		resHeaders.delete('connection');
		resHeaders.delete('keep-alive');
		scopeSetCookies(resHeaders, url.hostname);

		return new Response(proxyRes.body, {
			status: proxyRes.status,
			statusText: proxyRes.statusText,
			headers: resHeaders
		});
	} catch (err) {
		// commented out cause too much spam
		//console.error(`Proxy error while proxying ${url.host} to ${target}:\n`, err);
		return new Response('Bad Gateway', { status: 502 });
	}
}

export type WSData = {
	backendWs: WebSocket;
	queue: (string | Buffer)[] | null;
};

const isClientCloseCode = (code: number) => code === 1000 || (code >= 3000 && code <= 4999);
const isServerCloseCode = (code: number) =>
	isClientCloseCode(code) ||
	(code >= 1001 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006);

export const wsHandlers: Bun.WebSocketHandler<WSData> = {
	open(ws) {
		const { backendWs } = ws.data;

		backendWs.addEventListener('message', (e) => {
			if (ws.readyState === 1) ws.send(e.data as string | Buffer);
		});
		backendWs.addEventListener('close', (e) => {
			try {
				if (isServerCloseCode(e.code)) ws.close(e.code, e.reason);
				else ws.close();
			} catch {
				// Ignore
			}
		});
		backendWs.addEventListener('error', () => {
			try {
				ws.close(1011, 'Backend error');
			} catch {
				// Ignore
			}
		});

		const flush = () => {
			for (const m of ws.data.queue ?? []) backendWs.send(m);
			ws.data.queue = null;
		};
		if (backendWs.readyState === 1) flush();
		else if (backendWs.readyState === 0) backendWs.addEventListener('open', flush, { once: true });
	},

	message(ws, message) {
		const { backendWs } = ws.data;
		if (backendWs.readyState === 1) {
			backendWs.send(message);
		} else if (backendWs.readyState === 0) {
			(ws.data.queue ??= []).push(message);
		}
	},

	close(ws, code, reason) {
		try {
			if (isClientCloseCode(code)) ws.data.backendWs.close(code, reason);
			else ws.data.backendWs.close();
		} catch {
			// Ignore
		}
	}
};

export function isWebSocketUpgrade(req: Request) {
	return (
		req.headers.get('upgrade')?.toLowerCase() === 'websocket' &&
		(req.headers.get('connection')?.toLowerCase().includes('upgrade') ?? false)
	);
}

export function proxyWebSocket(
	req: Request,
	target: string,
	server: Bun.Server<WSData>,
	scheme: ProxyScheme
): Response | undefined {
	const url = new URL(req.url);
	const wsTargetUrl = `ws://${target}${url.pathname}${url.search}`;

	const skip = new Set([
		'connection',
		'upgrade',
		'host',
		'sec-websocket-key',
		'sec-websocket-version',
		'sec-websocket-extensions',
		'sec-websocket-accept',
		'content-length'
	]);
	const headers: Record<string, string> = {};
	for (const [k, v] of req.headers.entries()) {
		if (!skip.has(k.toLowerCase())) headers[k] = v;
	}
	headers['x-forwarded-for'] = req.headers.get('x-forwarded-for') ?? '';
	headers['x-forwarded-proto'] = scheme;
	headers['x-forwarded-host'] = url.hostname;

	const protoHeader = req.headers.get('sec-websocket-protocol');
	const protocols = protoHeader
		? protoHeader
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		: undefined;

	let backendWs: WebSocket;
	try {
		backendWs = new WebSocket(wsTargetUrl, { headers, protocols });
	} catch (err) {
		console.error('WS proxy connect error:', err);
		return new Response('Bad Gateway', { status: 502 });
	}

	const ok = server.upgrade(req, {
		data: { backendWs, queue: null }
	});
	if (!ok) {
		backendWs.close();
		return new Response('WebSocket upgrade failed', { status: 500 });
	}
	return undefined;
}

let proxyServer: Bun.Server<WSData> | null = null;

export async function reloadProxy() {
	const serverNames = await buildServerNames();
	if (Object.keys(serverNames).length === 0) return;

	const appPort = env.MOCINNO_PORT;
	const appDomain = env.APP_DOMAIN;

	const proxyFetch = async (
		req: Request,
		server: Bun.Server<WSData>
	): Promise<Response | undefined> => {
		try {
			const host = new URL(req.url).hostname;

			let target: string;
			if (appDomain && host === appDomain) {
				target = `127.0.0.1:${appPort}`;
			} else {
				const domainRow = await db.getDomainByName(host);
				if (!domainRow) return new Response('Not found', { status: 404 });
				target = domainRow.proxy.toString();
			}

			const scheme = requestScheme(req, server, 'https');
			if (isWebSocketUpgrade(req)) {
				return proxyWebSocket(req, target, server, scheme);
			}
			return proxyRequest(req, target, scheme);
		} catch (err) {
			if (err instanceof Error) {
				console.error('Proxy error:', err.message);
			} else {
				console.error('Proxy error:', err);
			}
			return new Response('Bad Gateway', { status: 502 });
		}
	};

	if (proxyServer) proxyServer.stop(true);

	if (!env.DISABLE_SSL) {
		proxyServer = Bun.serve<WSData>({
			port: 443,
			hostname: '0.0.0.0',
			// longer than proxyRequest's 30s upstream timeout, bun's default of 10s drops slow pages
			idleTimeout: 35,
			tls: [
				...Object.entries(serverNames).map(([domain, { cert, key }]) => ({
					domain,
					cert,
					key
				}))
			],
			fetch: proxyFetch,
			websocket: wsHandlers
		});
	}
}

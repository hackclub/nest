import { isIP } from 'node:net';

export type ProxyScheme = 'http' | 'https';

function proxyIpKey(address: string | undefined) {
	if (!address || address.includes('%')) return undefined;
	const family = isIP(address);
	if (!family) return undefined;
	// Bun can report an IPv4 peer as an IPv4-mapped IPv6 address.
	const ipv6 = family === 4 ? `::ffff:${address}` : address;
	return new URL(`http://[${ipv6}]`).hostname;
}

export function parseTrustedProxyIps(input: string) {
	const trusted = new Set<string>();
	for (const entry of input
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean)) {
		const key = proxyIpKey(entry);
		if (!key) throw new Error('TRUSTED_PROXY_IPS must list plain IPv4 or IPv6 addresses.');
		trusted.add(key);
	}
	return trusted;
}

export function forwardedScheme(
	listenerScheme: ProxyScheme,
	forwarded: string | null,
	peerAddress: string | undefined,
	trustedProxyIps: ReadonlySet<string>
): ProxyScheme {
	const scheme = forwarded?.trim().toLowerCase();
	if (scheme !== 'http' && scheme !== 'https') return listenerScheme;

	const peer = proxyIpKey(peerAddress);
	return peer && trustedProxyIps.has(peer) ? scheme : listenerScheme;
}

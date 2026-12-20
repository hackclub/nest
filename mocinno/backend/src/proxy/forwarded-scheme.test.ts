import { expect, test } from 'bun:test';
import { forwardedScheme, parseTrustedProxyIps } from './forwarded-scheme';

const trusted = parseTrustedProxyIps('192.0.2.10, 2001:db8::1');

test('preserves HTTPS from a trusted TLS ingress on the HTTP listener', () => {
	expect(forwardedScheme('http', 'https', '192.0.2.10', trusted)).toBe('https');
	expect(forwardedScheme('http', 'https', '::ffff:192.0.2.10', trusted)).toBe('https');
	expect(forwardedScheme('http', 'https', '2001:0db8:0:0:0:0:0:1', trusted)).toBe('https');
	expect(forwardedScheme('https', 'http', '192.0.2.10', trusted)).toBe('http');
});

test('gets the direct scheme from the listener when forwarding is untrusted', () => {
	expect(forwardedScheme('http', 'https', '192.0.2.11', trusted)).toBe('http');
	expect(forwardedScheme('http', 'https', undefined, trusted)).toBe('http');
	expect(forwardedScheme('http', 'https', '192.0.2.10', parseTrustedProxyIps(''))).toBe('http');
	expect(forwardedScheme('https', 'http', '192.0.2.11', trusted)).toBe('https');
});

test('requires a single forwarded scheme from a trusted ingress', () => {
	expect(forwardedScheme('http', null, '192.0.2.10', trusted)).toBe('http');
	expect(forwardedScheme('http', 'https, http', '192.0.2.10', trusted)).toBe('http');
	expect(forwardedScheme('http', 'http', '192.0.2.10', trusted)).toBe('http');
});

test('rejects configuration other than plain IP addresses', () => {
	for (const entry of ['*', '192.0.2.0/24', 'proxy.example', '192.0.2.10:80']) {
		expect(() => parseTrustedProxyIps(entry)).toThrow('TRUSTED_PROXY_IPS');
	}
});

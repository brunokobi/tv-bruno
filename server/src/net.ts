import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const DEFAULT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_PRIVATE: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
];

/** True for loopback, private, link-local, CGNAT and multicast addresses. */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const n = ipv4ToInt(ip);
    return V4_PRIVATE.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return lower === '::1' || lower === '::' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
  }
  return true;
}

/** True when `ip` falls inside `cidr` ("192.168.0.0/16") or equals it ("192.168.0.10"). IPv4 only. */
export function ipInCidr(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split('/');
  if (isIP(ip) !== 4 || isIP(base) !== 4) return false;
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

/**
 * Local sources the owner explicitly allows (LAN_SOURCES), e.g. a Tvheadend box with an
 * antenna tuner: IPv4 addresses/CIDRs or exact hostnames. Everything else private stays blocked.
 */
let lanAllow: string[] = [];
export function setLanAllowlist(entries: string[]): void {
  lanAllow = entries.map((e) => e.trim().toLowerCase()).filter(Boolean);
  cache.clear();
}

function lanAllowed(host: string, addresses: string[]): boolean {
  if (!lanAllow.length) return false;
  if (lanAllow.includes(host.toLowerCase())) return true;
  return addresses.length > 0 && addresses.every((a) => lanAllow.some((c) => ipInCidr(a.replace(/^::ffff:/, ''), c)));
}

const cache = new Map<string, { ok: boolean; at: number }>();
const TTL = 10 * 60 * 1000;

/** Resolves the host and rejects anything that lands on an internal address (SSRF guard), except LAN_SOURCES. */
export async function isPublicHost(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false;
  if (isIP(host)) return !isPrivateIp(host) || lanAllowed(host, [host]);

  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < TTL) return hit.ok;
  let ok = false;
  try {
    const addrs = await lookup(host, { all: true });
    const ips = addrs.map((a) => a.address);
    ok = ips.length > 0 && (ips.every((ip) => !isPrivateIp(ip)) || lanAllowed(host, ips));
  } catch {
    ok = false;
  }
  cache.set(host, { ok, at: Date.now() });
  return ok;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * fetch() that only talks to public hosts and follows redirects manually,
 * re-checking every hop. `onRedirect` lets callers allow the new host.
 */
export async function safeFetch(
  start: URL,
  init: { headers?: Record<string, string>; signal?: AbortSignal },
  onRedirect?: (next: URL) => void,
  maxRedirects = 5,
): Promise<{ res: Response; finalUrl: string }> {
  let url = start;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new HttpError(400, 'protocolo não suportado');
    if (!(await isPublicHost(url.hostname))) throw new HttpError(403, 'host não permitido');
    const res = await fetch(url, { ...init, redirect: 'manual' });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      url = new URL(location, url);
      onRedirect?.(url);
      continue;
    }
    return { res, finalUrl: url.href };
  }
  throw new HttpError(502, 'redirects demais');
}

export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  });
  await Promise.all(workers);
}

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

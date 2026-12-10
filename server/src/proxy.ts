import { Readable } from 'node:stream';
import type { RequestHandler } from 'express';
import { DEFAULT_UA, HttpError, safeFetch } from './net.js';
import type { Store } from './store.js';

export function proxyPath(absUrl: string): string {
  return `/api/hls?u=${encodeURIComponent(absUrl)}`;
}

/** Rewrites every URI in an HLS playlist (lines and URI="..." attributes) through `toProxy`. */
export function rewritePlaylist(text: string, baseUrl: string, toProxy: (abs: string) => string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_, uri: string) => `URI="${toProxy(new URL(uri, baseUrl).href)}"`);
      }
      return toProxy(new URL(t, baseUrl).href);
    })
    .join('\n');
}

const PASS_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control'];

/**
 * HLS proxy: lets the browser play http-only streams from an https page, bypasses missing CORS
 * and injects the User-Agent/Referer some channels require. Only hosts from the catalog
 * (and hosts those playlists point to) are reachable, never internal addresses.
 */
export function createHlsHandler(store: Store): RequestHandler {
  return async (req, res) => {
    const raw = typeof req.query.u === 'string' ? req.query.u : '';
    let target: URL;
    try {
      target = new URL(raw);
    } catch {
      res.status(400).json({ error: 'url inválida' });
      return;
    }
    if (!/^https?:$/.test(target.protocol) || !store.isHostAllowed(target.host)) {
      res.status(403).json({ error: 'host não permitido' });
      return;
    }

    const ac = new AbortController();
    res.on('close', () => ac.abort());
    const timer = setTimeout(() => ac.abort(), 20_000);
    const upstreamHeaders: Record<string, string> = { 'User-Agent': DEFAULT_UA, ...store.headersFor(target.host) };
    if (typeof req.headers.range === 'string') upstreamHeaders.Range = req.headers.range;

    try {
      const startHeaders = store.headersFor(target.host);
      const { res: up, finalUrl } = await safeFetch(target, { headers: upstreamHeaders, signal: ac.signal }, (next) =>
        store.allowHost(next.host, startHeaders),
      );
      clearTimeout(timer);
      const ct = up.headers.get('content-type') ?? '';
      const path = new URL(finalUrl).pathname;
      const maybePlaylist = /mpegurl|^text\//i.test(ct) || /\.m3u8?$/i.test(path);

      if (maybePlaylist && up.ok) {
        const text = await up.text();
        if (text.trimStart().startsWith('#EXTM3U')) {
          const headers = store.headersFor(target.host);
          const body = rewritePlaylist(text, finalUrl, (abs) => {
            store.allowHost(new URL(abs).host, headers);
            return proxyPath(abs);
          });
          res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
          res.status(200).send(body);
          return;
        }
        res.status(up.status).type(ct || 'text/plain').send(text);
        return;
      }

      res.status(up.status);
      for (const h of PASS_HEADERS) {
        const v = up.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      if (!up.body) {
        res.end();
        return;
      }
      Readable.fromWeb(up.body as import('node:stream/web').ReadableStream)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch (err) {
      clearTimeout(timer);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status = err instanceof HttpError ? err.status : 502;
      res.status(status).json({ error: err instanceof HttpError ? err.message : 'falha no upstream' });
    }
  };
}

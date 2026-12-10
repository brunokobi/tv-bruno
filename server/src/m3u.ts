import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export interface M3UEntry {
  name: string;
  attrs: Record<string, string>;
  url: string;
  headers: Record<string, string>;
}

const KEEP_ATTRS = new Set(['tvg-id', 'tvg-logo', 'group-title', 'tvg-chno', 'tvg-epg']);
const NO_HEADERS: Record<string, string> = Object.freeze({}) as Record<string, string>;

/**
 * Line-by-line M3U state machine, so huge playlists can be parsed as a stream.
 * Only the attributes the catalog uses are kept (memory).
 */
export class M3UParser {
  private pending: { name: string; attrs: Record<string, string> } | null = null;
  private headers: Record<string, string> = NO_HEADERS;

  constructor(private readonly onEntry: (entry: M3UEntry) => void) {}

  push(raw: string): void {
    const line = raw.trim();
    if (!line) return;

    if (line.startsWith('#EXTINF')) {
      this.pending = parseExtinf(line, KEEP_ATTRS);
      this.headers = NO_HEADERS;
      return;
    }
    if (line.startsWith('#EXTVLCOPT:')) {
      const [key, ...rest] = line.slice('#EXTVLCOPT:'.length).split('=');
      const value = rest.join('=');
      if (this.headers === NO_HEADERS) this.headers = {};
      if (key === 'http-user-agent') this.headers['User-Agent'] = value;
      if (key === 'http-referrer') this.headers['Referer'] = value;
      return;
    }
    if (line.startsWith('#')) return;

    if (this.pending && /^https?:\/\//i.test(line)) {
      this.onEntry({ ...this.pending, url: line, headers: this.headers });
    }
    this.pending = null;
    this.headers = NO_HEADERS;
  }
}

export function parseM3U(text: string): M3UEntry[] {
  const out: M3UEntry[] = [];
  const parser = new M3UParser((e) => out.push(e));
  for (const line of text.split(/\r?\n/)) parser.push(line);
  return out;
}

/** Streams a playlist file; returns how many entries were found. */
export async function parseM3UFile(file: string, onEntry: (entry: M3UEntry) => void): Promise<number> {
  let count = 0;
  const parser = new M3UParser((e) => {
    count++;
    onEntry(e);
  });
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) parser.push(line);
  return count;
}

/** Splits `#EXTINF:-1 key="v, with comma",Title` into attributes and title. */
export function parseExtinf(line: string, keep?: Set<string>): { name: string; attrs: Record<string, string> } {
  const body = line.slice(line.indexOf(':') + 1);
  let inQuote = false;
  let i = 0;
  for (; i < body.length; i++) {
    const c = body[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ',' && !inQuote) break;
  }
  const head = body.slice(0, i);
  const name = body.slice(i + 1).trim();
  const attrs: Record<string, string> = {};
  for (const m of head.matchAll(/([\w-]+)="([^"]*)"/g)) if (!keep || keep.has(m[1])) attrs[m[1]] = m[2];
  return { name, attrs };
}

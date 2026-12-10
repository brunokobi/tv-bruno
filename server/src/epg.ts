import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { DEFAULT_UA, normalize, safeFetch } from './net.js';

/** Pass-through stream that fails once more than `max` bytes went through. */
function byteLimit(max: number): Transform {
  let size = 0;
  return new Transform({
    transform(chunk: Buffer, _e, cb) {
      size += chunk.length;
      if (size > max) cb(new Error('guia maior que o limite'));
      else cb(null, chunk);
    },
  });
}

export interface Programme {
  start: number;
  stop: number;
  title: string;
  sub?: string;
  desc?: string;
}

export interface EpgSource {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
}

interface EpgState {
  channels: number;
  programmes: number;
  error: string | null;
  loadedAt: string | null;
  loading: boolean;
}

const KEEP_BEFORE_MS = 2 * 60 * 60 * 1000;
const KEEP_AFTER_MS = 48 * 60 * 60 * 1000;

/**
 * Key used to match guide channels with playlist channels by name:
 * "São Paulo/SP  Globo HD" / "Rede Globo (1080p)" / "TV Globo" -> "globo".
 */
export function epgKey(name: string): string {
  return normalize(name)
    .replace(/^[^/]+\/[a-z]{2}\s+/, '') // "São Paulo/SP  " prefix (operator guides)
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[³²¹]/g, ' ')
    .replace(/\b(hd|fhd|uhd|sd|4k|h\.?265|hevc)\b/g, ' ')
    .replace(/^\s*(the|tv|rede|canal)\s+/, '')
    .replace(/\s+(tv|channel|brasil|brazil)\s*$/, '')
    .replace(/[^a-z0-9]+/g, '');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** "20261208153800 -0300" -> epoch ms */
export function parseXmltvTime(s: string): number {
  const m = s.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se = '00', tz = '+0000'] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se);
  const sign = tz[0] === '-' ? -1 : 1;
  const offset = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))) * 60_000;
  return utc - offset;
}

const tagText = (xml: string, tag: string) => {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`));
  return m ? decodeXml(m[1].trim()) : undefined;
};
const attr = (head: string, name: string) => head.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

/**
 * Streams an XMLTV document, calling back for each <channel> and <programme> element.
 * Only the window [now-2h, now+48h] of programmes is kept.
 */
export async function parseXmltvFile(
  file: string,
  onChannel: (id: string, names: string[]) => void,
  onProgramme: (channel: string, p: Programme) => void,
  now = Date.now(),
): Promise<void> {
  let buf = '';
  const flush = (final: boolean) => {
    for (;;) {
      const c = buf.indexOf('<channel ');
      const p = buf.indexOf('<programme ');
      const start = c < 0 ? p : p < 0 ? c : Math.min(c, p);
      if (start < 0) {
        if (!final) buf = buf.slice(Math.max(0, buf.length - 16));
        return;
      }
      const isProg = start === p;
      const close = isProg ? '</programme>' : '</channel>';
      const end = buf.indexOf(close, start);
      if (end < 0) {
        buf = buf.slice(start);
        return;
      }
      const el = buf.slice(start, end + close.length);
      buf = buf.slice(end + close.length);
      const head = el.slice(0, el.indexOf('>') + 1);
      if (isProg) {
        const channel = attr(head, 'channel');
        const startMs = parseXmltvTime(attr(head, 'start') ?? '');
        const stopMs = parseXmltvTime(attr(head, 'stop') ?? '') || startMs + 30 * 60_000;
        if (!channel || !Number.isFinite(startMs)) continue;
        if (stopMs < now - KEEP_BEFORE_MS || startMs > now + KEEP_AFTER_MS) continue;
        const title = tagText(el, 'title');
        if (!title) continue;
        const desc = tagText(el, 'desc');
        onProgramme(decodeXml(channel), {
          start: startMs,
          stop: stopMs,
          title,
          sub: tagText(el, 'sub-title'),
          desc: desc && desc.length > 400 ? `${desc.slice(0, 397)}…` : desc,
        });
      } else {
        const id = attr(head, 'id');
        if (!id) continue;
        const names = [...el.matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/g)].map((m) => decodeXml(m[1].trim()));
        onChannel(decodeXml(id), names);
      }
    }
  };
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) {
    buf += chunk as string;
    flush(false);
  }
  flush(true);
}

/** Guide store: sources in DATA_DIR/epg.json, downloaded guides in DATA_DIR/epg/. */
export class EpgStore {
  private sources: EpgSource[] = [];
  private state = new Map<string, EpgState>();
  /** lowercase xmltv id -> programmes (sorted) */
  private byId = new Map<string, Programme[]>();
  /** epgKey(display-name) -> lowercase xmltv id */
  private byName = new Map<string, string>();

  constructor(
    private readonly dataDir: string,
    private readonly maxBytes: number,
  ) {}

  private get file() {
    return path.join(this.dataDir, 'epg.json');
  }
  private guidePath(id: string) {
    return path.join(this.dataDir, 'epg', `${id}.xml`);
  }

  async init(seed: { name: string; url: string }[]): Promise<void> {
    await mkdir(path.join(this.dataDir, 'epg'), { recursive: true });
    if (existsSync(this.file)) {
      this.sources = JSON.parse(await readFile(this.file, 'utf8')) as EpgSource[];
    } else {
      this.sources = seed.map((s) => ({ id: randomUUID().slice(0, 8), enabled: true, ...s }));
      await this.save();
    }
  }

  private async save() {
    await writeFile(this.file, JSON.stringify(this.sources, null, 2), 'utf8');
  }

  list() {
    return this.sources.map((s) => ({
      ...s,
      ...(this.state.get(s.id) ?? { channels: 0, programmes: 0, error: null, loadedAt: null, loading: false }),
    }));
  }

  async add(name: string, url: string): Promise<EpgSource> {
    const src = { id: randomUUID().slice(0, 8), name, url, enabled: true };
    this.sources.push(src);
    await this.save();
    return src;
  }

  async remove(id: string): Promise<boolean> {
    const before = this.sources.length;
    this.sources = this.sources.filter((s) => s.id !== id);
    if (before === this.sources.length) return false;
    this.state.delete(id);
    await rm(this.guidePath(id), { force: true });
    await this.save();
    await this.reindex();
    return true;
  }

  async setEnabled(id: string, enabled: boolean): Promise<boolean> {
    const src = this.sources.find((s) => s.id === id);
    if (!src) return false;
    src.enabled = enabled;
    await this.save();
    await this.reindex();
    return true;
  }

  /** Downloads one guide (gzip or plain), keeping the last good copy on failure. */
  async download(src: EpgSource): Promise<void> {
    const st: EpgState = { ...(this.state.get(src.id) ?? { channels: 0, programmes: 0, error: null, loadedAt: null }), loading: true };
    this.state.set(src.id, st);
    const tmp = path.join(this.dataDir, 'epg', `.tmp-${randomUUID()}`);
    try {
      const { res } = await safeFetch(new URL(src.url), {
        headers: { 'User-Agent': DEFAULT_UA, 'Accept-Encoding': 'identity' },
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const raw = `${tmp}.raw`;
      try {
        await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), byteLimit(this.maxBytes), createWriteStream(raw));
        // Servers often send .gz as octet-stream: sniff the gzip magic bytes.
        const fh = await open(raw, 'r');
        const magic = Buffer.alloc(2);
        await fh.read(magic, 0, 2, 0);
        await fh.close();
        if (magic[0] === 0x1f && magic[1] === 0x8b) {
          await pipeline(createReadStream(raw), createGunzip(), byteLimit(this.maxBytes * 10), createWriteStream(tmp));
        } else {
          await rename(raw, tmp);
        }
      } finally {
        await rm(raw, { force: true });
      }
      await rename(tmp, this.guidePath(src.id));
      st.error = null;
    } catch (err) {
      st.error = (err as Error).message || 'falha ao baixar';
      console.warn(`[epg] ${src.name}: ${st.error}`);
    } finally {
      await rm(tmp, { force: true });
      st.loading = false;
    }
  }

  async refreshAll(): Promise<void> {
    for (const src of this.sources) if (src.enabled) await this.download(src);
    await this.reindex();
  }

  async refresh(id: string): Promise<void> {
    const src = this.sources.find((s) => s.id === id);
    if (src) await this.download(src);
    await this.reindex();
  }

  /** Re-reads every enabled guide file into memory (only the programme window). */
  async reindex(): Promise<void> {
    const byId = new Map<string, Programme[]>();
    const byName = new Map<string, string>();
    for (const src of this.sources) {
      const st = this.state.get(src.id) ?? { channels: 0, programmes: 0, error: null, loadedAt: null, loading: false };
      this.state.set(src.id, st);
      const file = this.guidePath(src.id);
      if (!src.enabled || !existsSync(file)) continue;
      let channels = 0;
      let programmes = 0;
      try {
        await parseXmltvFile(
          file,
          (id, names) => {
            channels++;
            const key = id.toLowerCase();
            for (const n of [...names, id.replace(/\./g, ' ')]) {
              const k = epgKey(n);
              if (k && !byName.has(k)) byName.set(k, key);
            }
          },
          (channel, p) => {
            programmes++;
            const key = channel.toLowerCase();
            const list = byId.get(key);
            if (list) list.push(p);
            else byId.set(key, [p]);
          },
        );
        Object.assign(st, { channels, programmes, loadedAt: new Date().toISOString() });
      } catch (err) {
        st.error = `guia inválido: ${(err as Error).message}`;
      }
    }
    for (const list of byId.values()) list.sort((a, b) => a.start - b.start);
    this.byId = byId;
    this.byName = byName;
    console.log(`[epg] ${byId.size} canais com programação`);
  }

  /** Programmes for a playlist channel, matched by tvg-id first, then by name. */
  forChannel(tvgId: string | null, name: string): Programme[] {
    if (tvgId) {
      const hit = this.byId.get(tvgId.toLowerCase());
      if (hit) return hit;
    }
    const key = this.byName.get(epgKey(name));
    return key ? (this.byId.get(key) ?? []) : [];
  }

  /** Current programme plus the next ones (n in total). */
  upcoming(tvgId: string | null, name: string, n: number, now = Date.now()): Programme[] {
    const list = this.forChannel(tvgId, name);
    const i = list.findIndex((p) => p.stop > now);
    return i < 0 ? [] : list.slice(i, i + n);
  }
}

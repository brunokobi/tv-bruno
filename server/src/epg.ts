import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { DEFAULT_UA, safeFetch } from './net.js';
import { epgKey, xmltvScanner, type Programme } from './epg-core.js';

export * from './epg-core.js';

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

/** Streams an XMLTV file through xmltvScanner. */
export async function parseXmltvFile(
  file: string,
  onChannel: (id: string, names: string[]) => void,
  onProgramme: (channel: string, p: Programme) => void,
  now = Date.now(),
): Promise<void> {
  const scan = xmltvScanner(onChannel, onProgramme, now);
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) scan.push(chunk as string);
  scan.end();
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

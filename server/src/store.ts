import { resolveYouTube } from './youtube.js';
import { existsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ChannelBuilder, channelStatus, sortChannels, type Channel, type SortMode, type Source } from './catalog.js';
import { config } from './config.js';
import { rankCategories } from './sections.js';
import type { ListRepository, PlaylistConfig } from './lists.js';
import { parseM3UFile } from './m3u.js';
import { DEFAULT_UA, normalize, pool, safeFetch } from './net.js';

const MAX_DYNAMIC_HOSTS = 5000;

export interface ListState {
  count: number;
  error: string | null;
  loadedAt: string | null;
  loading: boolean;
  probed: boolean;
}

export interface ChannelQuery {
  /** Show one card per series instead of every episode. */
  collapse?: boolean;
  section?: string;
  cat?: string;
  q?: string;
  list?: string;
  offline?: boolean;
  ids?: string[];
  /** Result order (default: list order). */
  sort?: SortMode;
}

/** Pass-through stream that fails once more than `max` bytes went through. */
export function byteLimit(max: number): Transform {
  let size = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > max) cb(new Error(`lista maior que o limite (${Math.round(max / 1024 / 1024)} MB)`));
      else cb(null, chunk);
    },
  });
}

/**
 * Catalog store. Playlists live on disk (uploads/ and cache/); the catalog is rebuilt by
 * streaming those files line by line, so only the merged channels are kept in memory.
 */
export class Store {
  channels: Channel[] = [];
  updatedAt: string | null = null;
  checking = false;
  private byId = new Map<string, Channel>();
  /** series key -> episodes sorted by season/episode */
  private seriesIndex = new Map<string, Channel[]>();
  private state = new Map<string, ListState>();
  private catalogHosts = new Map<string, Record<string, string>>();
  private dynamicHosts = new Map<string, Record<string, string>>();
  private categoryCache = new Map<string, { name: string; count: number }[]>();
  private sectionCache = new Map<string, Record<string, number>>();
  /** Probe results by stream URL — survives catalog rebuilds (even one happening mid-check). */
  private health = new Map<string, Pick<Source, 'status' | 'kind' | 'checkedAt'>>();
  private rebuildChain: Promise<void> = Promise.resolve();

  constructor(readonly lists: ListRepository) {}

  // ---------- loading ----------

  listState(id: string): ListState {
    return this.state.get(id) ?? { count: 0, error: null, loadedAt: null, loading: false, probed: false };
  }

  /** Downloads a URL list to its cache file (streamed, size-limited). */
  private async download(list: PlaylistConfig): Promise<void> {
    const { res } = await safeFetch(new URL(list.url ?? ''), {
      headers: { 'User-Agent': DEFAULT_UA },
      signal: AbortSignal.timeout(300_000),
    });
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status}`);
    }
    const tmp = this.lists.tempPath();
    try {
      await pipeline(
        Readable.fromWeb(res.body as import('node:stream/web').ReadableStream),
        byteLimit(config.maxListBytes),
        createWriteStream(tmp),
      );
      await rename(tmp, this.lists.cachePath(list.id));
    } finally {
      await rm(tmp, { force: true });
    }
  }

  /** Refreshes one list's file (URL lists) and counts its entries. Keeps the last good copy on failure. */
  async loadList(list: PlaylistConfig): Promise<void> {
    const st = { ...this.listState(list.id), loading: true };
    this.state.set(list.id, st);
    let error: string | null = null;
    try {
      if (list.type === 'url') await this.download(list);
    } catch (err) {
      error = (err as Error).message || 'falha ao baixar';
    }
    try {
      const file = this.lists.filePath(list);
      if (!existsSync(file)) throw new Error(error ?? 'arquivo da lista não encontrado');
      const count = await parseM3UFile(file, () => {});
      if (!count) throw new Error('nenhum canal encontrado (o arquivo é um M3U válido?)');
      Object.assign(st, { count, loadedAt: new Date().toISOString() });
      st.error = error ? `${error} · usando a última cópia baixada` : null;
    } catch (err) {
      Object.assign(st, { count: 0, error: (err as Error).message || 'falha ao carregar' });
    } finally {
      st.loading = false;
      if (st.error) console.warn(`[lists] ${list.name}: ${st.error}`);
    }
  }

  async refreshAll(): Promise<void> {
    for (const list of this.lists.all()) if (list.enabled) await this.loadList(list);
    await this.rebuild();
  }

  forget(id: string): void {
    this.state.delete(id);
  }

  /** Recomputes the merged catalog from enabled lists. Calls are serialized. */
  rebuild(): Promise<void> {
    this.rebuildChain = this.rebuildChain
      .then(() => this.doRebuild())
      .catch((err) => console.error('[catalog] falha ao reconstruir:', err));
    return this.rebuildChain;
  }

  private async doRebuild(): Promise<void> {
    const builder = new ChannelBuilder();
    let used = 0;
    for (const list of this.lists.all()) {
      const file = this.lists.filePath(list);
      if (!list.enabled || !this.listState(list.id).count || !existsSync(file)) continue;
      await parseM3UFile(file, (entry) => builder.add(entry, list.id));
      used++;
    }
    const channels = builder.finish();

    this.catalogHosts.clear();
    for (const ch of channels) {
      for (const s of ch.sources) {
        const known = this.health.get(s.url);
        if (known) Object.assign(s, known);
        try {
          this.catalogHosts.set(new URL(s.url).host, s.headers);
        } catch {
          /* malformed URL: ignored */
        }
      }
    }
    this.channels = channels;
    this.byId = new Map(channels.map((c) => [c.id, c]));
    const series = new Map<string, Channel[]>();
    for (const c of channels) {
      if (!c.series) continue;
      const eps = series.get(c.series.key);
      if (eps) eps.push(c);
      else series.set(c.series.key, [c]);
    }
    for (const [k, eps] of series) {
      // A lone "episode" is just a title with a number in it: treat it as a normal item.
      if (eps.length < 2) series.delete(k);
      else eps.sort((a, b) => a.series!.season - b.series!.season || a.series!.episode - b.series!.episode);
    }
    this.seriesIndex = series;
    this.categoryCache.clear();
    this.sectionCache.clear();
    this.updatedAt = new Date().toISOString();
    const heap = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
    console.log(`[catalog] ${channels.length} canais de ${used} lista(s) · heap ${heap} MB`);
  }

  // ---------- health ----------

  private recheckPending = false;

  /**
   * Probes every source of lists small enough (PROBE_MAX); huge lists stay "unknown".
   * A call while a check is running queues one follow-up pass for sources not probed yet
   * (e.g. a list added mid-check).
   */
  /**
   * Quick pass over YouTube sources only (channels that go live at set times, e.g. a local show),
   * so they show up minutes after going live instead of at the next full check.
   */
  /** Last time a YouTube channel went live/offline (lets the web refresh the grid). */
  liveChangedAt: string | null = null;

  async checkYouTube(): Promise<void> {
    const sources = this.channels.flatMap((c) => c.sources).filter((s) => s.kind === 'youtube');
    if (!sources.length) return;
    let changed = false;
    await pool(sources, 4, async (s) => {
      const result = { ...(await probeSource(s)), checkedAt: new Date().toISOString() };
      if (result.status !== s.status) changed = true;
      this.health.set(s.url, result);
      Object.assign(s, result);
    });
    if (changed) {
      this.liveChangedAt = new Date().toISOString();
      this.categoryCache.clear();
      this.sectionCache.clear();
    }
  }

  async checkAll(onlyUnchecked = false): Promise<void> {
    if (this.checking) {
      this.recheckPending = true;
      return;
    }
    this.checking = true;
    try {
      const probeLists = new Set(
        this.lists
          .all()
          .filter((l) => l.enabled && this.listState(l.id).count <= config.probeMax)
          .map((l) => l.id),
      );
      for (const id of probeLists) {
        const st = this.state.get(id);
        if (st) st.probed = true;
      }
      const sources = this.channels
        .flatMap((c) => c.sources)
        .filter((s) => probeLists.has(s.listId) && (!onlyUnchecked || !this.health.has(s.url)));
      await pool(sources, config.probeConcurrency, async (s) => {
        const result = { ...(await probeSource(s)), checkedAt: new Date().toISOString() };
        this.health.set(s.url, result);
        Object.assign(s, result);
      });
      // The catalog may have been rebuilt while probing: re-apply results to the live objects.
      const live = new Set<string>();
      for (const c of this.channels) {
        for (const s of c.sources) {
          live.add(s.url);
          const known = this.health.get(s.url);
          if (known) Object.assign(s, known);
        }
      }
      for (const url of this.health.keys()) if (!live.has(url)) this.health.delete(url);
      this.categoryCache.clear();
      this.sectionCache.clear();
      const online = this.channels.filter((c) => channelStatus(c) === 'online').length;
      console.log(`[health] ${online}/${this.channels.length} canais online`);
    } finally {
      this.checking = false;
    }
    if (this.recheckPending) {
      this.recheckPending = false;
      await this.checkAll(true);
    }
  }

  // ---------- queries ----------

  /** Episodes of a series (sorted), or undefined. */
  episodes(key: string): Channel[] | undefined {
    return this.seriesIndex.get(key);
  }

  /** Episode count when the channel belongs to a real (2+ episodes) series. */
  seriesSize(ch: Channel): number {
    return ch.series ? (this.seriesIndex.get(ch.series.key)?.length ?? 0) : 0;
  }

  /** Keeps the first match of each series (as its card), dropping the other episodes. */
  private collapseSeries(list: Channel[]): Channel[] {
    const seen = new Set<string>();
    return list.filter((c) => {
      if (!c.series || !this.seriesIndex.has(c.series.key)) return true;
      if (seen.has(c.series.key)) return false;
      seen.add(c.series.key);
      return true;
    });
  }

  get(id: string): Channel | undefined {
    return this.byId.get(id);
  }

  /** "4.1" / "4-1" matches the playlist channel number (tvg-chno); plain digits the global position. */
  byNumber(input: string): Channel | undefined {
    const v = input.trim().replace(/[-,]/g, '.');
    if (v.includes('.')) return this.channels.find((c) => c.chno === v);
    return this.channels[Number(v) - 1] ?? this.channels.find((c) => c.chno === v);
  }

  private base(list?: string, offline?: boolean, section?: string): Channel[] {
    let out = this.channels;
    if (list) out = out.filter((c) => c.lists.includes(list));
    if (section) out = out.filter((c) => (c.sections as string[]).includes(section));
    if (!offline && section !== 'youtube') out = out.filter((c) => channelStatus(c) !== 'offline');
    return out;
  }

  query({ section, cat, q, list, offline, ids, collapse, sort }: ChannelQuery): Channel[] {
    if (ids) return ids.map((id) => this.byId.get(id)).filter((c): c is Channel => !!c);
    let out = this.base(list, offline, section);
    // YouTube: whoever is live right now comes first.
    if (section === 'youtube') {
      const rank = { online: 0, unknown: 1, offline: 2 } as const;
      out = [...out].sort((a, b) => rank[channelStatus(a)] - rank[channelStatus(b)]);
    }
    if (cat) out = out.filter((c) => c.categories.includes(cat));
    const term = normalize(q?.trim() ?? '');
    if (term) {
      if (/^\d+([.-]\d*)?$/.test(term)) {
        const dotted = /[.-]/.test(term);
        const chno = term.replace('-', '.');
        out = out.filter((c) => c.chno?.startsWith(chno) || (!dotted && String(c.number).startsWith(term)));
      }
      else out = out.filter((c) => c.search.includes(term) || c.categories.some((x) => normalize(x).includes(term)));
    }
    return sortChannels(collapse ? this.collapseSeries(out) : out, sort);
  }

  neighbor(id: string, step: 1 | -1, ctx: ChannelQuery): Channel | undefined {
    let list = this.query(ctx);
    let idx = list.findIndex((c) => c.id === id);
    if (idx < 0) {
      list = this.base(undefined, ctx.offline);
      idx = list.findIndex((c) => c.id === id);
    }
    if (!list.length) return undefined;
    return list[(idx + step + list.length) % list.length];
  }

  /** Channel count per menu section (cached per list/offline like categories). */
  sectionCounts(list?: string, offline?: boolean): Record<string, number> {
    const key = `s|${list ?? ''}|${offline ? 1 : 0}`;
    const hit = this.sectionCache.get(key);
    if (hit) return hit;
    const counts: Record<string, number> = {};
    for (const c of this.base(list, offline)) for (const s of c.sections) counts[s] = (counts[s] ?? 0) + 1;
    counts.youtube = this.base(list, offline, 'youtube').length;
    this.sectionCache.set(key, counts);
    return counts;
  }

  categories(list?: string, offline?: boolean, section?: string): { name: string; count: number }[] {
    const key = `${list ?? ''}|${offline ? 1 : 0}|${section ?? ''}`;
    const hit = this.categoryCache.get(key);
    if (hit) return hit;
    const counts = new Map<string, number>();
    for (const c of this.base(list, offline, section)) for (const cat of c.categories) counts.set(cat, (counts.get(cat) ?? 0) + 1);
    const result = rankCategories([...counts.entries()].map(([name, count]) => ({ name, count })), section);
    this.categoryCache.set(key, result);
    return result;
  }

  summary() {
    return {
      loading: !this.updatedAt,
      checking: this.checking,
      updatedAt: this.updatedAt,
      total: this.channels.length,
      online: this.channels.filter((c) => channelStatus(c) === 'online').length,
      liveChangedAt: this.liveChangedAt,
      adminRequired: !!config.adminToken,
      lists: this.lists.all().map((l) => ({ ...l, ...this.listState(l.id) })),
    };
  }

  // ---------- proxy allowlist ----------

  isHostAllowed(host: string): boolean {
    return this.catalogHosts.has(host) || this.dynamicHosts.has(host);
  }

  headersFor(host: string): Record<string, string> {
    return this.catalogHosts.get(host) ?? this.dynamicHosts.get(host) ?? {};
  }

  /** Hosts referenced inside an allowed playlist (CDN segments, redirects) become allowed too. */
  allowHost(host: string, headers: Record<string, string>): void {
    if (this.isHostAllowed(host)) return;
    if (this.dynamicHosts.size >= MAX_DYNAMIC_HOSTS) {
      const oldest = this.dynamicHosts.keys().next().value;
      if (oldest) this.dynamicHosts.delete(oldest);
    }
    this.dynamicHosts.set(host, headers);
  }
}

/** Fetches the first bytes of a stream to decide whether it is alive and what kind it is. */
export async function probeSource(src: Source, timeoutMs = 8000): Promise<Pick<Source, 'status' | 'kind'>> {
  if (src.kind === 'youtube') return { status: (await resolveYouTube(src.url)) ? 'online' : 'offline', kind: 'youtube' };
  try {
    const { res } = await safeFetch(new URL(src.url), {
      headers: { 'User-Agent': DEFAULT_UA, Range: 'bytes=0-4095', ...src.headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      return { status: 'offline', kind: src.kind };
    }
    const reader = res.body.getReader();
    const { value } = await reader.read();
    reader.cancel().catch(() => {});
    const head = value ? new TextDecoder().decode(value.slice(0, 64)) : '';
    if (head.trimStart().startsWith('#EXTM3U')) return { status: 'online', kind: 'hls' };
    const ct = res.headers.get('content-type') ?? '';
    if (value?.length && /video|mp2t|octet-stream|matroska/i.test(ct)) {
      return { status: 'online', kind: src.kind === 'file' || /mp4|webm|matroska/i.test(ct) ? 'file' : 'other' };
    }
    return { status: 'offline', kind: src.kind };
  } catch {
    return { status: 'offline', kind: src.kind };
  }
}

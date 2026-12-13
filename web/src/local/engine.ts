/**
 * Standalone mode (static hosting, e.g. Netlify): the "server" runs inside the browser.
 * Lists live in this browser only (IndexedDB); the catalog, sections, series and guide
 * logic are the same modules the Node server uses. It answers the same /api/... calls,
 * so the UI does not know the difference.
 */
import { ChannelBuilder, channelStatus, sortChannels, toDetail, toLite, type Channel, type SortMode } from '../../../server/src/catalog';
import { epgKey, xmltvScanner, type Programme } from '../../../server/src/epg-core';
import { parseM3U } from '../../../server/src/m3u-core';
import { rankCategories, SECTIONS } from '../../../server/src/sections';
import { normalize } from '../../../server/src/text';
import { parseYouTube } from '../../../server/src/youtube-core';
import { kv } from './db';

interface ListCfg {
  id: string;
  name: string;
  type: 'url' | 'file';
  url: string | null;
  enabled: boolean;
  createdAt: string;
  role?: 'links';
}

interface ListState {
  count: number;
  error: string | null;
  loadedAt: string | null;
  loading: boolean;
}

interface EpgCfg {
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

interface EpgCache {
  loadedAt: string;
  channels: [string, string[]][];
  programmes: [string, Programme[]][];
}

interface Query {
  collapse?: boolean;
  section?: string;
  cat?: string;
  q?: string;
  list?: string;
  offline?: boolean;
  ids?: string[];
  sort?: SortMode;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const LS_LISTS = 'tvbk-local:lists';
const LS_EPG = 'tvbk-local:epg';
const LIST_TTL = 6 * 60 * 60 * 1000;
const EPG_TTL = 12 * 60 * 60 * 1000;

/** epgshare01 has no CORS: netlify.toml proxies /xmltv/* to it. */
const DEFAULT_EPG: EpgCfg[] = [
  { id: 'br2', name: 'Guia Brasil 2 (epgshare01)', url: '/xmltv/epg_ripper_BR2.xml.gz', enabled: true },
  { id: 'br1', name: 'Guia Brasil 1 (epgshare01)', url: '/xmltv/epg_ripper_BR1.xml.gz', enabled: true },
];

/** Netlify Function that finds the live video of a YouTube channel (netlify/functions/yt-live.mts). */
const YT_LIVE = '/api/yt-live';

/** "UC…" channel id or "@handle" of a YouTube live link (null for plain videos). */
function ytKey(url: string): string | null {
  const ref = parseYouTube(url);
  if (!ref || ref.type !== 'live') return null;
  return ref.url.match(/\/channel\/(UC[\w-]{22})\//)?.[1] ?? ref.url.match(/youtube\.com\/(@[\w.-]+)\//)?.[1] ?? null;
}

async function ytLive(keys: string[]): Promise<Record<string, string | null> | null> {
  try {
    const res = await fetch(`${YT_LIVE}?c=${keys.map(encodeURIComponent).join(',')}`);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    return (await res.json()) as Record<string, string | null>;
  } catch {
    return null;
  }
}

const uid = () => Math.random().toString(36).slice(2, 10);
const loadJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

function friendlyFetchError(err: unknown, what: string): string {
  if (err instanceof TypeError) {
    return `o servidor ${what} não permite acesso pelo navegador (CORS). Baixe o arquivo e use a aba Arquivo.`;
  }
  return (err as Error).message;
}

const validUrl = (v: unknown): string | null => {
  try {
    const u = new URL(String(v));
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
};
const validName = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= 80 ? s : null;
};

class Engine {
  private lists: ListCfg[] = loadJson<ListCfg[]>(LS_LISTS, []);
  private state = new Map<string, ListState>();
  private texts = new Map<string, string>();
  private channels: Channel[] = [];
  private byId = new Map<string, Channel>();
  private seriesIndex = new Map<string, Channel[]>();
  private health = new Map<string, 'online' | 'offline'>();
  private updatedAt: string | null = null;
  private liveChangedAt: string | null = null;
  private cache = new Map<string, unknown>();

  private epgSources: EpgCfg[] = loadJson<EpgCfg[]>(LS_EPG, DEFAULT_EPG);
  private epgState = new Map<string, EpgState>();
  private epgById = new Map<string, Programme[]>();
  private epgByName = new Map<string, string>();

  readonly ready: Promise<void>;

  constructor() {
    this.ready = this.init();
  }

  // ---------- lists ----------

  private saveLists() {
    localStorage.setItem(LS_LISTS, JSON.stringify(this.lists));
  }

  private st(id: string): ListState {
    let s = this.state.get(id);
    if (!s) this.state.set(id, (s = { count: 0, error: null, loadedAt: null, loading: false }));
    return s;
  }

  private async init() {
    for (const l of this.lists) {
      const text = await kv.get<string>(`list:${l.id}`).catch(() => undefined);
      const meta = await kv.get<string>(`list-at:${l.id}`).catch(() => undefined);
      if (text !== undefined) {
        this.texts.set(l.id, text);
        Object.assign(this.st(l.id), { count: parseM3U(text).length, loadedAt: meta ?? null });
      }
    }
    this.rebuild();
    // URL lists: refresh in the background when the saved copy is old.
    for (const l of this.lists) {
      const at = this.st(l.id).loadedAt;
      if (l.type === 'url' && l.enabled && (!at || Date.now() - Date.parse(at) > LIST_TTL)) void this.refresh(l.id).catch(() => {});
    }
    void this.loadEpg();
    window.setInterval(() => void this.checkYouTube(), 3 * 60_000);
  }

  /** Which YouTube channels are live now (no server: asks the Netlify Function). */
  private async checkYouTube() {
    const byKey = new Map<string, string[]>();
    for (const ch of this.channels)
      for (const s of ch.sources) {
        if (s.kind !== 'youtube') continue;
        const k = ytKey(s.url);
        if (k) byKey.set(k, [...(byKey.get(k) ?? []), s.url]);
      }
    const keys = [...byKey.keys()];
    let changed = false;
    for (let i = 0; i < keys.length; i += 40) {
      const res = await ytLive(keys.slice(i, i + 40));
      if (!res) return; // function not available (e.g. local preview): leave as "não verificado"
      for (const [k, id] of Object.entries(res)) {
        for (const url of byKey.get(k) ?? []) {
          const st = id ? 'online' : 'offline';
          if (this.health.get(url) !== st) changed = true;
          this.report(url, st);
        }
      }
    }
    if (changed) this.liveChangedAt = new Date().toISOString();
  }

  private async storeText(id: string, text: string) {
    const entries = parseM3U(text);
    if (!entries.length) throw new HttpError(400, 'nenhum canal encontrado (o arquivo é uma lista M3U?)');
    const at = new Date().toISOString();
    await kv.set(`list:${id}`, text);
    await kv.set(`list-at:${id}`, at);
    this.texts.set(id, text);
    Object.assign(this.st(id), { count: entries.length, loadedAt: at, error: null });
  }

  private async download(url: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(url);
    } catch (err) {
      throw new HttpError(502, friendlyFetchError(err, 'da lista'));
    }
    if (!res.ok) throw new HttpError(502, `a lista respondeu HTTP ${res.status}`);
    return res.text();
  }

  async refresh(id: string) {
    const l = this.lists.find((x) => x.id === id);
    if (!l) throw new HttpError(404, 'lista não encontrada');
    if (l.type !== 'url' || !l.url) return;
    const s = this.st(id);
    s.loading = true;
    try {
      await this.storeText(id, await this.download(l.url));
      this.rebuild();
    } catch (err) {
      s.error = (err as Error).message;
      throw err;
    } finally {
      s.loading = false;
    }
  }

  private rebuild() {
    const builder = new ChannelBuilder();
    for (const l of this.lists) {
      const text = this.texts.get(l.id);
      if (!l.enabled || !text) continue;
      for (const e of parseM3U(text)) builder.add(e, l.id);
    }
    const channels = builder.finish();
    for (const ch of channels) for (const s of ch.sources) s.status = this.health.get(s.url) ?? 'unknown';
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
      if (eps.length < 2) series.delete(k);
      else eps.sort((a, b) => a.series!.season - b.series!.season || a.series!.episode - b.series!.episode);
    }
    this.seriesIndex = series;
    this.cache.clear();
    this.updatedAt = new Date().toISOString();
    // New or changed lists: find out right away which YouTube channels are live.
    window.clearTimeout(this.ytTimer);
    this.ytTimer = window.setTimeout(() => void this.checkYouTube(), 500);
  }

  private ytTimer: number | undefined;

  // ---------- catalog queries (same rules as server/src/store.ts) ----------

  private seriesSize(ch: Channel) {
    return ch.series ? (this.seriesIndex.get(ch.series.key)?.length ?? 0) : 0;
  }

  private base(list?: string, offline?: boolean, section?: string): Channel[] {
    let out = this.channels;
    if (list) out = out.filter((c) => c.lists.includes(list));
    if (section) out = out.filter((c) => (c.sections as string[]).includes(section));
    if (!offline && section !== 'youtube') out = out.filter((c) => channelStatus(c) !== 'offline');
    return out;
  }

  private query({ section, cat, q, list, offline, ids, collapse, sort }: Query): Channel[] {
    if (ids) return ids.map((id) => this.byId.get(id)).filter((c): c is Channel => !!c);
    let out = this.base(list, offline, section);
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
      } else out = out.filter((c) => c.search.includes(term) || c.categories.some((x) => normalize(x).includes(term)));
    }
    if (collapse) {
      const seen = new Set<string>();
      out = out.filter((c) => {
        if (!c.series || !this.seriesIndex.has(c.series.key)) return true;
        if (seen.has(c.series.key)) return false;
        seen.add(c.series.key);
        return true;
      });
    }
    return sortChannels(out, sort);
  }

  private cached<T>(key: string, fn: () => T): T {
    if (!this.cache.has(key)) this.cache.set(key, fn());
    return this.cache.get(key) as T;
  }

  private sectionCounts(list?: string, offline?: boolean) {
    return this.cached(`s|${list}|${offline}`, () => {
      const counts: Record<string, number> = {};
      for (const c of this.base(list, offline)) for (const s of c.sections) counts[s] = (counts[s] ?? 0) + 1;
      counts.youtube = this.base(list, offline, 'youtube').length;
      return counts;
    });
  }

  private categories(list?: string, offline?: boolean, section?: string) {
    return this.cached(`c|${list}|${offline}|${section}`, () => {
      const counts = new Map<string, number>();
      for (const c of this.base(list, offline, section)) for (const cat of c.categories) counts.set(cat, (counts.get(cat) ?? 0) + 1);
      return rankCategories([...counts.entries()].map(([name, count]) => ({ name, count })), section);
    });
  }

  private summary() {
    return {
      loading: !this.updatedAt,
      checking: false,
      updatedAt: this.updatedAt,
      total: this.channels.length,
      online: this.channels.filter((c) => channelStatus(c) === 'online').length,
      liveChangedAt: this.liveChangedAt,
      adminRequired: false,
      standalone: true,
      lists: this.lists.map((l) => ({ ...l, ...this.st(l.id), probed: false })),
    };
  }

  /** The player tells whether a stream played: there is no server to probe streams. */
  private report(url: string, status: 'online' | 'offline') {
    if (this.health.get(url) === status) return;
    this.health.set(url, status);
    for (const ch of this.channels) for (const s of ch.sources) if (s.url === url) s.status = status;
    this.cache.clear();
  }

  // ---------- "Meus links" ----------

  private linksList() {
    return this.lists.find((l) => l.role === 'links');
  }

  private linkEntries() {
    const l = this.linksList();
    const text = l ? this.texts.get(l.id) : undefined;
    return text
      ? parseM3U(text).map((e) => ({ name: e.name, url: e.url, group: e.attrs['group-title'] ?? '', logo: e.attrs['tvg-logo'] ?? '' }))
      : [];
  }

  private async writeLinks(entries: { name: string; url: string; group: string; logo: string }[]) {
    let l = this.linksList();
    if (!l) {
      l = { id: uid(), name: 'Meus links', type: 'file', url: null, enabled: true, createdAt: new Date().toISOString(), role: 'links' };
      this.lists.push(l);
      this.saveLists();
    }
    const clean = (s: string) => s.replace(/[\r\n"]/g, ' ').replace(/\s+/g, ' ').trim();
    const lines = ['#EXTM3U'];
    for (const e of entries) {
      lines.push(`#EXTINF:-1 tvg-logo="${clean(e.logo)}" group-title="${clean(e.group) || 'Meus links'}",${clean(e.name)}`, e.url);
    }
    const text = lines.join('\n') + '\n';
    await kv.set(`list:${l.id}`, text);
    this.texts.set(l.id, text);
    Object.assign(this.st(l.id), { count: entries.length, loadedAt: new Date().toISOString(), error: null });
    this.rebuild();
  }

  // ---------- program guide ----------

  private saveEpg() {
    localStorage.setItem(LS_EPG, JSON.stringify(this.epgSources));
  }

  private es(id: string): EpgState {
    let s = this.epgState.get(id);
    if (!s) this.epgState.set(id, (s = { channels: 0, programmes: 0, error: null, loadedAt: null, loading: false }));
    return s;
  }

  private async fetchGuide(src: EpgCfg): Promise<EpgCache> {
    let res: Response;
    try {
      res = await fetch(src.url);
    } catch (err) {
      throw new Error(friendlyFetchError(err, 'do guia'));
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const gz = buf[0] === 0x1f && buf[1] === 0x8b;
    const text = gz ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(buf);
    const channels: [string, string[]][] = [];
    const progs = new Map<string, Programme[]>();
    const scan = xmltvScanner(
      (id, names) => channels.push([id, names]),
      (channel, p) => {
        const list = progs.get(channel);
        if (list) list.push(p);
        else progs.set(channel, [p]);
      },
    );
    scan.push(text);
    scan.end();
    return { loadedAt: new Date().toISOString(), channels, programmes: [...progs.entries()] };
  }

  async loadEpg(force?: string) {
    const byId = new Map<string, Programme[]>();
    const byName = new Map<string, string>();
    for (const src of this.epgSources) {
      if (!src.enabled) continue;
      const st = this.es(src.id);
      let data = await kv.get<EpgCache>(`epg:${src.id}`).catch(() => undefined);
      if (!data || force === src.id || Date.now() - Date.parse(data.loadedAt) > EPG_TTL) {
        st.loading = true;
        try {
          data = await this.fetchGuide(src);
          await kv.set(`epg:${src.id}`, data);
          st.error = null;
        } catch (err) {
          st.error = (err as Error).message;
        } finally {
          st.loading = false;
        }
      }
      if (!data) continue;
      let programmes = 0;
      for (const [id, names] of data.channels) {
        const key = id.toLowerCase();
        for (const n of [...names, id.replace(/\./g, ' ')]) {
          const k = epgKey(n);
          if (k && !byName.has(k)) byName.set(k, key);
        }
      }
      for (const [channel, list] of data.programmes) {
        programmes += list.length;
        const key = channel.toLowerCase();
        const cur = byId.get(key);
        if (cur) cur.push(...list);
        else byId.set(key, [...list]);
      }
      Object.assign(st, { channels: data.channels.length, programmes, loadedAt: data.loadedAt });
    }
    for (const list of byId.values()) list.sort((a, b) => a.start - b.start);
    this.epgById = byId;
    this.epgByName = byName;
  }

  private guideFor(ch: Channel): Programme[] {
    if (ch.tvgId) {
      const hit = this.epgById.get(ch.tvgId.toLowerCase());
      if (hit) return hit;
    }
    const key = this.epgByName.get(epgKey(ch.name));
    return key ? (this.epgById.get(key) ?? []) : [];
  }

  private upcoming(ch: Channel, n: number): Programme[] {
    const now = Date.now();
    const list = this.guideFor(ch);
    const i = list.findIndex((p) => p.stop > now);
    return i < 0 ? [] : list.slice(i, i + n);
  }

  // ---------- router ----------

  async handle(method: string, rawUrl: string, body: unknown): Promise<unknown> {
    await this.ready;
    const u = new URL(rawUrl, location.origin);
    const p = u.pathname;
    const q = u.searchParams;
    const str = (k: string) => q.get(k) || undefined;
    const filter = (): Query => ({
      section: str('section'),
      collapse: q.get('collapse') === '1',
      cat: str('cat'),
      q: str('q'),
      list: str('list'),
      offline: q.get('offline') === '1',
      ids: q.get('ids') ? q.get('ids')!.split(',').filter(Boolean) : undefined,
      sort: q.get('sort') === 'release' || q.get('sort') === 'az' ? (q.get('sort') as SortMode) : undefined,
    });
    const json = (body ?? {}) as Record<string, unknown>;
    const chOr404 = (id: string) => {
      const ch = this.byId.get(decodeURIComponent(id));
      if (!ch) throw new HttpError(404, 'canal não encontrado');
      return ch;
    };
    let m: RegExpMatchArray | null;

    if (method === 'GET') {
      if (p === '/api/summary') return this.summary();
      if (p === '/api/sections') {
        const counts = this.sectionCounts(str('list'), q.get('offline') === '1');
        return SECTIONS.map((s) => ({ ...s, count: counts[s.id] ?? 0 }));
      }
      if (p === '/api/categories') return this.categories(str('list'), q.get('offline') === '1', str('section'));
      if (p === '/api/channels') {
        const all = this.query(filter());
        const offset = Math.max(0, Number(q.get('offset')) || 0);
        const limit = Math.min(500, Math.max(1, Number(q.get('limit')) || 120));
        return { total: all.length, offset, items: all.slice(offset, offset + limit).map((c) => ({ ...toLite(c), episodes: this.seriesSize(c) || undefined })) };
      }
      if (p === '/api/series') {
        const eps = this.seriesIndex.get(str('key') ?? '');
        if (!eps) throw new HttpError(404, 'série não encontrada');
        return { title: eps[0].series!.title, items: eps.map(toLite) };
      }
      if ((m = p.match(/^\/api\/channels\/([^/]+)\/neighbor$/))) {
        const step = (Number(q.get('dir')) === -1 ? -1 : 1) as 1 | -1;
        let list = this.query(filter());
        let idx = list.findIndex((c) => c.id === decodeURIComponent(m![1]));
        if (idx < 0) {
          list = this.base(undefined, filter().offline);
          idx = list.findIndex((c) => c.id === decodeURIComponent(m![1]));
        }
        if (!list.length) throw new HttpError(404, 'nenhum canal');
        return toDetail(list[(idx + step + list.length) % list.length]);
      }
      if ((m = p.match(/^\/api\/channels\/([^/]+)$/))) {
        const ch = chOr404(m[1]);
        return { ...toDetail(ch), episodes: this.seriesSize(ch) || undefined };
      }
      if ((m = p.match(/^\/api\/number\/([^/]+)$/))) {
        const v = decodeURIComponent(m[1]).trim().replace(/[-,]/g, '.');
        const ch = v.includes('.') ? this.channels.find((c) => c.chno === v) : (this.channels[Number(v) - 1] ?? this.channels.find((c) => c.chno === v));
        if (!ch) throw new HttpError(404, 'canal não encontrado');
        return toDetail(ch);
      }
      if (p === '/api/youtube') {
        const ref = parseYouTube(q.get('u') ?? '');
        if (!ref) throw new HttpError(400, 'link do YouTube inválido');
        if (ref.type === 'video') return { id: ref.id };
        const key = ytKey(ref.url);
        const res = key ? await ytLive([key]) : null;
        if (res && key) {
          const id = res[key];
          this.report(q.get('u') ?? '', id ? 'online' : 'offline');
          if (id) return { id };
          throw new HttpError(404, 'este canal do YouTube não está ao vivo agora');
        }
        // Function unavailable: fall back to YouTube's "live of this channel" embed (less reliable).
        const channelId = ref.url.match(/\/channel\/(UC[\w-]{22})\//)?.[1];
        if (channelId) return { id: `live:${channelId}` };
        throw new HttpError(404, 'não foi possível achar o ao vivo deste canal agora');
      }
      if (p === '/api/epg/now') {
        const n = Math.min(8, Math.max(1, Number(q.get('n')) || 2));
        const out: Record<string, Programme[]> = {};
        for (const id of (q.get('ids') ?? '').split(',').filter(Boolean).slice(0, 500)) {
          const ch = this.byId.get(id);
          if (!ch) continue;
          const progs = this.upcoming(ch, n);
          if (progs.length) out[id] = progs.map(({ desc: _d, ...rest }) => rest);
        }
        return out;
      }
      if ((m = p.match(/^\/api\/epg\/channel\/([^/]+)$/))) return this.upcoming(chOr404(m[1]), 24);
      if (p === '/api/epg/sources') return this.epgSources.map((s) => ({ ...s, ...this.es(s.id) }));
      if (p === '/api/links') return { listId: this.linksList()?.id ?? null, items: this.linkEntries() };
    }

    if (method === 'POST' && p === '/api/report') {
      const url = String(json.url ?? '');
      if (url && (json.status === 'online' || json.status === 'offline')) this.report(url, json.status);
      return { ok: true };
    }

    // ----- lists -----
    if (method === 'POST' && p === '/api/lists') {
      const name = validName(json.name);
      const url = validUrl(json.url);
      if (!name || !url) throw new HttpError(400, 'informe um nome e uma URL http(s) válida');
      const text = await this.download(url);
      const list: ListCfg = { id: uid(), name, type: 'url', url, enabled: true, createdAt: new Date().toISOString() };
      await this.storeText(list.id, text);
      this.lists.push(list);
      this.saveLists();
      this.rebuild();
      return { ...list, ...this.st(list.id) };
    }
    if (method === 'POST' && p === '/api/lists/upload') {
      const name = validName(q.get('name')) ?? 'Minha lista';
      const text = body instanceof Blob ? await body.text() : String(body ?? '');
      const list: ListCfg = { id: uid(), name, type: 'file', url: null, enabled: true, createdAt: new Date().toISOString() };
      await this.storeText(list.id, text);
      this.lists.push(list);
      this.saveLists();
      this.rebuild();
      return { ...list, ...this.st(list.id) };
    }
    if ((m = p.match(/^\/api\/lists\/([^/]+)(\/(move|refresh))?$/))) {
      const id = m[1];
      const list = this.lists.find((l) => l.id === id);
      if (!list) throw new HttpError(404, 'lista não encontrada');
      if (method === 'PATCH') {
        if (typeof json.name === 'string' && validName(json.name)) list.name = validName(json.name)!;
        if (typeof json.enabled === 'boolean') list.enabled = json.enabled;
        if (typeof json.url === 'string' && list.type === 'url' && validUrl(json.url)) list.url = validUrl(json.url);
        this.saveLists();
        this.rebuild();
        return { ...list, ...this.st(id) };
      }
      if (method === 'POST' && m[3] === 'move') {
        const i = this.lists.indexOf(list);
        const j = i + (json.dir === -1 ? -1 : 1);
        if (j >= 0 && j < this.lists.length) [this.lists[i], this.lists[j]] = [this.lists[j], this.lists[i]];
        this.saveLists();
        this.rebuild();
        return { ok: true };
      }
      if (method === 'POST' && m[3] === 'refresh') {
        await this.refresh(id);
        return { ...list, ...this.st(id) };
      }
      if (method === 'DELETE') {
        this.lists = this.lists.filter((l) => l.id !== id);
        this.texts.delete(id);
        this.state.delete(id);
        await kv.del(`list:${id}`);
        this.saveLists();
        this.rebuild();
        return { ok: true };
      }
    }

    // ----- Meus links -----
    if (method === 'POST' && p === '/api/links') {
      const name = validName(json.name);
      const url = validUrl(json.url);
      if (!name || !url) throw new HttpError(400, 'informe um nome e um link http(s) válido');
      const entries = this.linkEntries().filter((e) => e.url !== url);
      entries.push({ name, url, group: typeof json.group === 'string' ? json.group.slice(0, 60) : '', logo: validUrl(json.logo) ?? '' });
      await this.writeLinks(entries);
      return { ok: true };
    }
    if (method === 'DELETE' && (m = p.match(/^\/api\/links\/(\d+)$/))) {
      const entries = this.linkEntries();
      const i = Number(m[1]);
      if (i < 0 || i >= entries.length) throw new HttpError(404, 'link não encontrado');
      entries.splice(i, 1);
      await this.writeLinks(entries);
      return { ok: true };
    }

    // ----- program guide sources -----
    if (method === 'POST' && p === '/api/epg/sources') {
      const name = validName(json.name);
      const url = validUrl(json.url);
      if (!name || !url) throw new HttpError(400, 'informe um nome e uma URL http(s) válida');
      const src = { id: uid(), name, url, enabled: true };
      this.epgSources.push(src);
      this.saveEpg();
      void this.loadEpg(src.id);
      return src;
    }
    if ((m = p.match(/^\/api\/epg\/sources\/([^/]+)(\/refresh)?$/))) {
      const src = this.epgSources.find((s) => s.id === m![1]);
      if (!src) throw new HttpError(404, 'guia não encontrado');
      if (method === 'PATCH') {
        if (typeof json.enabled === 'boolean') src.enabled = json.enabled;
        this.saveEpg();
        await this.loadEpg();
        return { ok: true };
      }
      if (method === 'POST' && m[2]) {
        await this.loadEpg(src.id);
        return { ok: true };
      }
      if (method === 'DELETE') {
        this.epgSources = this.epgSources.filter((s) => s !== src);
        this.saveEpg();
        await kv.del(`epg:${src.id}`);
        await this.loadEpg();
        return { ok: true };
      }
    }

    throw new HttpError(404, `rota não disponível nesta versão: ${method} ${p}`);
  }
}

let engine: Engine | null = null;

/** Same contract as fetch()+JSON against the Node server. */
export async function localRequest<T>(url: string, init?: RequestInit): Promise<T> {
  engine ??= new Engine();
  const method = (init?.method ?? 'GET').toUpperCase();
  let body: unknown = init?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      /* raw text */
    }
  }
  try {
    return (await engine.handle(method, url, body)) as T;
  } catch (err) {
    throw new Error(err instanceof HttpError ? err.message : (err as Error).message);
  }
}

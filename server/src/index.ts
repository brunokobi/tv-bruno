import { timingSafeEqual } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import express, { type Request, type RequestHandler } from 'express';
import { toDetail, toLite } from './catalog.js';
import { config } from './config.js';
import { EpgStore } from './epg.js';
import { LinksService } from './links.js';
import { SECTIONS } from './sections.js';
import { parseYouTube, resolveYouTube } from './youtube.js';
import { ListRepository } from './lists.js';
import { DEFAULT_UA, safeFetch, setLanAllowlist } from './net.js';
import { createHlsHandler } from './proxy.js';
import { parseM3UFile } from './m3u.js';
import { byteLimit, Store, type ChannelQuery } from './store.js';

const repo = new ListRepository(config.dataDir);
const store = new Store(repo);
const links = new LinksService(repo);
const epg = new EpgStore(config.dataDir, config.maxListBytes);
const app = express();
app.disable('x-powered-by');

const requireAdmin: RequestHandler = (req, res, next) => {
  if (!config.adminToken) return next();
  const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
  const expected = Buffer.from(config.adminToken);
  if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
  res.status(401).json({ error: 'senha de administrador inválida' });
};

function readQuery(req: Request): ChannelQuery {
  const str = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined);
  return {
    section: str('section') || undefined,
    collapse: str('collapse') === '1',
    cat: str('cat') || undefined,
    q: str('q') || undefined,
    list: str('list') || undefined,
    offline: str('offline') === '1',
    ids: str('ids') ? str('ids')!.split(',').filter(Boolean) : undefined,
    sort: str('sort') === 'release' || str('sort') === 'az' ? (str('sort') as 'release' | 'az') : undefined,
  };
}

// ---------- catalog ----------

app.get('/api/summary', (_req, res) => {
  res.set('Cache-Control', 'no-cache').json(store.summary());
});

app.get('/api/categories', (req, res) => {
  const { list, offline, section } = readQuery(req);
  res.json(store.categories(list, offline, section));
});

app.get('/api/sections', (req, res) => {
  const { list, offline } = readQuery(req);
  const counts = store.sectionCounts(list, offline);
  res.json(SECTIONS.map((s) => ({ ...s, count: counts[s.id] ?? 0 })));
});

app.get('/api/channels', (req, res) => {
  const all = store.query(readQuery(req));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 120));
  res.json({
    total: all.length,
    offset,
    items: all.slice(offset, offset + limit).map((c) => ({ ...toLite(c), episodes: store.seriesSize(c) || undefined })),
  });
});

app.get('/api/series', (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key : '';
  const eps = store.episodes(key);
  if (!eps) return void res.status(404).json({ error: 'série não encontrada' });
  res.json({ title: eps[0].series!.title, items: eps.map(toLite) });
});

app.get('/api/channels/:id', (req, res) => {
  const ch = store.get(req.params.id);
  if (!ch) return void res.status(404).json({ error: 'canal não encontrado' });
  res.json({ ...toDetail(ch), episodes: store.seriesSize(ch) || undefined });
});

app.get('/api/channels/:id/neighbor', (req, res) => {
  const ch = store.neighbor(req.params.id, req.query.dir === '-1' ? -1 : 1, readQuery(req));
  if (!ch) return void res.status(404).json({ error: 'sem canais' });
  res.json(toDetail(ch));
});

app.get('/api/number/:n', (req, res) => {
  const ch = store.byNumber(req.params.n);
  if (!ch) return void res.status(404).json({ error: 'número inexistente' });
  res.json(toDetail(ch));
});

app.get('/api/hls', createHlsHandler(store));

/** Current video id of a YouTube source (live channels resolve to their ongoing broadcast). */
app.get('/api/youtube', async (req, res) => {
  const u = typeof req.query.u === 'string' ? req.query.u : '';
  if (!parseYouTube(u)) return void res.status(400).json({ error: 'link do YouTube inválido' });
  const id = await resolveYouTube(u);
  if (!id) return void res.status(404).json({ error: 'canal não está ao vivo agora' });
  res.set('Cache-Control', 'no-cache').json({ id });
});

// ---------- program guide ----------

app.get('/api/epg/now', (req, res) => {
  const ids = typeof req.query.ids === 'string' ? req.query.ids.split(',').filter(Boolean).slice(0, 500) : [];
  const n = Math.min(8, Math.max(1, Number(req.query.n) || 2));
  const out: Record<string, ReturnType<typeof epg.upcoming>> = {};
  for (const id of ids) {
    const ch = store.get(id);
    if (!ch) continue;
    const progs = epg.upcoming(ch.tvgId, ch.name, n);
    if (progs.length) out[id] = progs.map(({ desc: _d, ...p }) => p);
  }
  res.set('Cache-Control', 'no-cache').json(out);
});

app.get('/api/epg/channel/:id', (req, res) => {
  const ch = store.get(req.params.id);
  if (!ch) return void res.status(404).json({ error: 'canal não encontrado' });
  res.json(epg.upcoming(ch.tvgId, ch.name, 24));
});

app.get('/api/epg/sources', (_req, res) => res.json(epg.list()));

// ---------- playlists (admin) ----------

const json = express.json({ limit: '1mb' });

function validName(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= 80 ? s : null;
}

/** True when an .m3u URL is a playlist of channels (#EXTINF with names) rather than a single HLS stream. */
async function looksLikeChannelList(url: string): Promise<boolean> {
  try {
    const { res } = await safeFetch(new URL(url), { headers: { 'User-Agent': DEFAULT_UA, Range: 'bytes=0-16383' }, signal: AbortSignal.timeout(10_000) });
    const head = (await res.text()).slice(0, 16384);
    return !/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/.test(head) && /#EXTINF:[^\n]*,\s*\S/.test(head) && /tvg-|group-title/.test(head);
  } catch {
    return false;
  }
}

function validUrl(v: unknown): string | null {
  try {
    const u = new URL(String(v));
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

async function reload(id: string) {
  const list = repo.get(id);
  if (list?.enabled) await store.loadList(list);
  await store.rebuild();
  void store.checkAll();
}

app.post('/api/lists', requireAdmin, json, async (req, res) => {
  const name = validName(req.body?.name);
  const url = validUrl(req.body?.url);
  if (!name || !url) return void res.status(400).json({ error: 'informe nome e URL http(s) válidos' });
  const list = await repo.add({ name, type: 'url', url });
  await reload(list.id);
  const state = store.listState(list.id);
  if (state.error && !state.count) {
    await repo.remove(list.id);
    store.forget(list.id);
    await store.rebuild();
    return void res.status(400).json({ error: `não consegui carregar a lista: ${state.error}` });
  }
  res.status(201).json({ ...list, ...state });
});

// The body is streamed straight to disk (no in-memory copy of big playlists).
app.post('/api/lists/upload', requireAdmin, async (req, res) => {
  const name = validName(req.query.name);
  if (!name) return void res.status(400).json({ error: 'informe um nome' });
  const tmp = repo.tempPath();
  try {
    await pipeline(req, byteLimit(config.maxListBytes), createWriteStream(tmp));
    if (!(await parseM3UFile(tmp, () => {}))) {
      return void res.status(400).json({ error: 'arquivo não parece um M3U (nenhum #EXTINF com URL)' });
    }
  } catch (err) {
    return void res.status(413).json({ error: (err as Error).message });
  } finally {
    if (res.headersSent) await rm(tmp, { force: true });
  }
  const list = await repo.add({ name, type: 'file', tempFile: tmp });
  await reload(list.id);
  res.status(201).json({ ...list, ...store.listState(list.id) });
});

app.patch('/api/lists/:id', requireAdmin, json, async (req, res) => {
  const patch: { name?: string; enabled?: boolean; url?: string } = {};
  if (req.body?.name !== undefined) {
    const name = validName(req.body.name);
    if (!name) return void res.status(400).json({ error: 'nome inválido' });
    patch.name = name;
  }
  if (req.body?.url !== undefined) {
    const url = validUrl(req.body.url);
    if (!url) return void res.status(400).json({ error: 'URL inválida' });
    patch.url = url;
  }
  if (typeof req.body?.enabled === 'boolean') patch.enabled = req.body.enabled;
  const list = await repo.update(req.params.id, patch);
  if (!list) return void res.status(404).json({ error: 'lista não encontrada' });
  if (patch.url || (patch.enabled && !store.listState(list.id).loadedAt)) await reload(list.id);
  else await store.rebuild();
  res.json({ ...list, ...store.listState(list.id) });
});

app.post('/api/lists/:id/move', requireAdmin, json, async (req, res) => {
  await repo.move(req.params.id, req.body?.dir === -1 ? -1 : 1);
  await store.rebuild();
  res.json({ ok: true });
});

app.post('/api/lists/:id/refresh', requireAdmin, async (req, res) => {
  if (!repo.get(req.params.id)) return void res.status(404).json({ error: 'lista não encontrada' });
  await reload(req.params.id);
  res.json(store.listState(req.params.id));
});

// ---------- single links ("Meus links") ----------

app.get('/api/links', async (_req, res) => {
  res.json({ listId: links.list()?.id ?? null, items: await links.all() });
});

app.post('/api/links', requireAdmin, json, async (req, res) => {
  const name = validName(req.body?.name);
  const url = validUrl(req.body?.url);
  if (!name || !url) return void res.status(400).json({ error: 'informe um nome e um link http(s) válido' });
  if (/\.m3u8?(\?|$)/i.test(url) && (await looksLikeChannelList(url))) {
    return void res.status(400).json({ error: 'esse link é uma lista de canais: adicione na aba URL' });
  }
  const group = typeof req.body?.group === 'string' ? req.body.group.slice(0, 60) : '';
  const logo = validUrl(req.body?.logo) ?? '';
  const listId = await links.add({ name, url, group, logo });
  await reload(listId);
  res.status(201).json({ ok: true, listId });
});

app.delete('/api/links/:index', requireAdmin, async (req, res) => {
  const listId = await links.remove(Number(req.params.index));
  if (!listId) return void res.status(404).json({ error: 'link não encontrado' });
  await reload(listId);
  res.json({ ok: true });
});

app.delete('/api/lists/:id', requireAdmin, async (req, res) => {
  if (!(await repo.remove(req.params.id))) return void res.status(404).json({ error: 'lista não encontrada' });
  store.forget(req.params.id);
  await store.rebuild();
  res.json({ ok: true });
});

app.post('/api/epg/sources', requireAdmin, json, async (req, res) => {
  const name = validName(req.body?.name);
  const url = validUrl(req.body?.url);
  if (!name || !url) return void res.status(400).json({ error: 'informe nome e URL http(s) válidos' });
  const src = await epg.add(name, url);
  await epg.refresh(src.id);
  res.status(201).json(epg.list().find((s) => s.id === src.id));
});

app.patch('/api/epg/sources/:id', requireAdmin, json, async (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') return void res.status(400).json({ error: 'enabled obrigatório' });
  if (!(await epg.setEnabled(req.params.id, req.body.enabled))) return void res.status(404).json({ error: 'guia não encontrado' });
  res.json({ ok: true });
});

app.post('/api/epg/sources/:id/refresh', requireAdmin, async (req, res) => {
  await epg.refresh(req.params.id);
  res.json({ ok: true });
});

app.delete('/api/epg/sources/:id', requireAdmin, async (req, res) => {
  if (!(await epg.remove(req.params.id))) return void res.status(404).json({ error: 'guia não encontrado' });
  res.json({ ok: true });
});

// ---------- web ----------

if (existsSync(config.webDist)) {
  app.use(express.static(config.webDist, { maxAge: '1h', index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
}

async function main() {
  setLanAllowlist(config.lanSources);
  if (config.lanSources.length) console.log(`[tv-bk] fontes locais liberadas: ${config.lanSources.join(', ')}`);
  await repo.init([
    ...config.countries.map((c) => ({
      name: `iptv-org · ${c.toUpperCase()}`,
      url: `https://iptv-org.github.io/iptv/countries/${c}.m3u`,
    })),
    // "Nome|https://…" names the list; a bare URL becomes "Lista N"; "Nome|file:C:\\…\\x.m3u" copies a local file.
    ...config.extraPlaylists.map((item, i) => {
      const [name, url] = item.includes('|') ? item.split('|', 2) : [`Lista ${i + 1}`, item];
      const src = url.trim();
      return src.startsWith('file:') ? { name: name.trim(), file: src.slice(5) } : { name: name.trim(), url: src };
    }),
  ]);

  app.listen(config.port, () => {
    console.log(`[tv-bk] ouvindo em http://localhost:${config.port} · dados em ${config.dataDir}`);
    if (!config.adminToken) console.log('[tv-bk] ADMIN_TOKEN vazio: gerenciamento de listas liberado (ok em rede local)');
  });

  await epg.init(config.epgSeed.map((url, i) => ({ name: `Guia Brasil ${i + 1} (epgshare01)`, url })));

  const cycle = async () => {
    await store.refreshAll();
    void store.checkYouTube();
    await epg.refreshAll();
    await store.checkAll();
  };
  void cycle();
  setInterval(() => void cycle(), config.refreshHours * 60 * 60 * 1000);
  setInterval(() => void store.checkAll(), config.healthMinutes * 60 * 1000);
  setInterval(() => void store.checkYouTube(), 3 * 60 * 1000);
}

void main();

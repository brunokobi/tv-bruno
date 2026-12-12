export type StreamStatus = 'online' | 'offline' | 'unknown';

export interface Source {
  key: string;
  url: string;
  listId: string;
  quality: number | null;
  notes: string[];
  status: StreamStatus;
  kind: 'hls' | 'file' | 'other' | 'youtube' | 'unknown';
  needsProxy: boolean;
}

export interface ChannelLite {
  id: string;
  number: number;
  chno: string | null;
  name: string;
  logo: string | null;
  categories: string[];
  lists: string[];
  status: StreamStatus;
  /** Episode info when the name has S01E02 / Ep. 3 / Capítulo 4… */
  series?: { key: string; title: string; season: number; episode: number };
  /** In a grid page: this card stands for a whole series with N episodes. */
  episodes?: number;
  /** On-demand movie/episode: shown as a poster card. */
  vod?: boolean;
  /** Release year read from the title. */
  year?: number;
}

export interface Channel extends ChannelLite {
  sources: Source[];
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
  channels: number;
  programmes: number;
  error: string | null;
  loadedAt: string | null;
  loading: boolean;
}

export const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export interface Playlist {
  id: string;
  name: string;
  type: 'url' | 'file';
  url: string | null;
  enabled: boolean;
  createdAt: string;
  count: number;
  error: string | null;
  loadedAt: string | null;
  loading: boolean;
  probed: boolean;
}

export interface Summary {
  loading: boolean;
  checking: boolean;
  updatedAt: string | null;
  total: number;
  online: number;
  adminRequired: boolean;
  /** Static build: no server (no proxy, no stream checks). */
  standalone?: boolean;
  liveChangedAt?: string | null;
  lists: Playlist[];
}

export interface Filter {
  collapse?: boolean;
  section?: string;
  cat?: string;
  q?: string;
  list?: string;
  offline?: boolean;
  ids?: string[];
  /** Result order: newest year first or alphabetical (default: list order). */
  sort?: 'release' | 'az';
}

const TOKEN_KEY = 'tvbk:adminToken';
export const adminToken = {
  get: () => localStorage.getItem(TOKEN_KEY) ?? '',
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
};

/** Static build (Netlify): no server, lists live in the browser (see local/engine.ts). */
export const STANDALONE = import.meta.env.VITE_STANDALONE === '1';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  if (STANDALONE) {
    const { localRequest } = await import('./local/engine');
    return localRequest<T>(url, init);
  }
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

function qs(f: Filter, extra: Record<string, string | number> = {}): string {
  const p = new URLSearchParams();
  if (f.collapse) p.set('collapse', '1');
  if (f.section) p.set('section', f.section);
  if (f.cat) p.set('cat', f.cat);
  if (f.q) p.set('q', f.q);
  if (f.list) p.set('list', f.list);
  if (f.offline) p.set('offline', '1');
  if (f.ids) p.set('ids', f.ids.join(','));
  if (f.sort) p.set('sort', f.sort);
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
}

export const api = {
  summary: () => request<Summary>('/api/summary'),
  categories: (f: Filter) => request<{ name: string; count: number }[]>(`/api/categories?${qs({ list: f.list, offline: f.offline, section: f.section })}`),
  sections: (f: Filter) =>
    request<{ id: string; label: string; count: number }[]>(`/api/sections?${qs({ list: f.list, offline: f.offline })}`),
  channels: (f: Filter, offset: number, limit = 120) =>
    request<{ total: number; offset: number; items: ChannelLite[] }>(`/api/channels?${qs(f, { offset, limit })}`),
  channel: (id: string) => request<Channel>(`/api/channels/${encodeURIComponent(id)}`),
  neighbor: (id: string, dir: 1 | -1, f: Filter) =>
    request<Channel>(`/api/channels/${encodeURIComponent(id)}/neighbor?${qs(f, { dir })}`),
  epgNow: (ids: string[], n = 4) =>
    request<Record<string, Programme[]>>(`/api/epg/now?ids=${ids.map(encodeURIComponent).join(',')}&n=${n}`),
  epgChannel: (id: string) => request<Programme[]>(`/api/epg/channel/${encodeURIComponent(id)}`),
  series: (key: string) => request<{ title: string; items: ChannelLite[] }>(`/api/series?key=${encodeURIComponent(key)}`),
  youtube: (url: string) => request<{ id: string }>(`/api/youtube?u=${encodeURIComponent(url)}`),
  epgSources: () => request<EpgSource[]>('/api/epg/sources'),
  byNumber: (n: string) => request<Channel>(`/api/number/${encodeURIComponent(n)}`),
  /** Standalone only: the player reports whether a stream played. */
  report: (url: string, status: 'online' | 'offline') =>
    STANDALONE ? request('/api/report', { method: 'POST', body: JSON.stringify({ url, status }) }) : Promise.resolve(),
};

function adminInit(method: string, body?: unknown, contentType = 'application/json'): RequestInit {
  return {
    method,
    headers: { Authorization: `Bearer ${adminToken.get()}`, ...(body !== undefined ? { 'Content-Type': contentType } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  };
}

export const listsApi = {
  addUrl: (name: string, url: string) => request<Playlist>('/api/lists', adminInit('POST', { name, url })),
  upload: (name: string, file: Blob) =>
    request<Playlist>(`/api/lists/upload?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken.get()}`, 'Content-Type': 'application/octet-stream' },
      body: file,
    }),
  update: (id: string, patch: Partial<Pick<Playlist, 'name' | 'enabled' | 'url'>>) =>
    request<Playlist>(`/api/lists/${id}`, adminInit('PATCH', patch)),
  move: (id: string, dir: 1 | -1) => request(`/api/lists/${id}/move`, adminInit('POST', { dir })),
  refresh: (id: string) => request(`/api/lists/${id}/refresh`, adminInit('POST')),
  remove: (id: string) => request(`/api/lists/${id}`, adminInit('DELETE')),
};

export interface LinkEntry {
  name: string;
  url: string;
  group: string;
  logo: string;
}

export const linksApi = {
  all: () => request<{ listId: string | null; items: LinkEntry[] }>('/api/links'),
  add: (l: { name: string; url: string; group?: string; logo?: string }) => request('/api/links', adminInit('POST', l)),
  remove: (index: number) => request(`/api/links/${index}`, adminInit('DELETE')),
};

export const epgApi = {
  add: (name: string, url: string) => request<EpgSource>('/api/epg/sources', adminInit('POST', { name, url })),
  setEnabled: (id: string, enabled: boolean) => request(`/api/epg/sources/${id}`, adminInit('PATCH', { enabled })),
  refresh: (id: string) => request(`/api/epg/sources/${id}/refresh`, adminInit('POST')),
  remove: (id: string) => request(`/api/epg/sources/${id}`, adminInit('DELETE')),
};

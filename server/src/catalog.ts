import { priorityRank } from "./priority.js";
import { episodeInfo, seriesKey } from "./series.js";
import { isYouTube } from "./youtube-core.js";
import { sectionsFor, type SectionId } from "./sections.js";
import type { M3UEntry } from "./m3u-core.js";
import { normalize } from "./text.js";

export type StreamStatus = "online" | "offline" | "unknown";
/** hls = .m3u8 playlist · file = progressive video (mp4/mkv/...) · other = raw stream (TS) */
export type StreamKind = "hls" | "file" | "other" | "youtube" | "unknown";

/** Movie/episode files and Xtream VOD paths (not a 24h channel). */
const ON_DEMAND_FILE = /\.(mp4|mkv|avi|mov|m4v|webm)(\?|$)|\/(movie|series)\//i;

export interface Source {
  url: string;
  listId: string;
  quality: number | null;
  headers: Record<string, string>;
  notes: string[];
  status: StreamStatus;
  kind: StreamKind;
  checkedAt: string | null;
}

export interface Channel {
  id: string;
  number: number;
  /** Channel number from the playlist (tvg-chno), e.g. "4.1". */
  chno: string | null;
  /** Raw tvg-id from the playlist (used to match the program guide). */
  tvgId: string | null;
  name: string;
  search: string;
  logo: string | null;
  categories: string[];
  /** Menu sections (TV Aberta, Notícias, …), computed in finish(). */
  sections: SectionId[];
  /** Set when the name carries an episode marker (S01E02, Ep. 3, Capítulo 4…). */
  series?: { key: string; title: string; season: number; episode: number };
  /** Release year read from the title ("Filme (2024)", "Filme - 2024"), for the "Lançamentos" order. */
  year?: number;
  lists: string[];
  sources: Source[];
}

const CATEGORY_PT: Record<string, string> = {
  General: "Geral",
  Entertainment: "Entretenimento",
  Movies: "Filmes",
  News: "Notícias",
  Series: "Séries",
  Religious: "Religiosos",
  Kids: "Infantil",
  Education: "Educação",
  Sports: "Esportes",
  Music: "Música",
  Documentary: "Documentários",
  Legislative: "Legislativo",
  Animation: "Animação",
  Outdoor: "Natureza",
  Comedy: "Comédia",
  Lifestyle: "Estilo de vida",
  Culture: "Cultura",
  Classic: "Clássicos",
  Travel: "Viagem",
  Shop: "Compras",
  Family: "Família",
  Business: "Negócios",
  Cooking: "Culinária",
  Weather: "Tempo",
  Science: "Ciência",
  Auto: "Automóveis",
  Relax: "Relax",
  Undefined: "Outros",
};

export function translateCategory(c: string): string {
  return CATEGORY_PT[c] ?? c;
}

export function splitGroups(group: string | undefined): string[] {
  const parts = (group?.trim() || "Undefined")
    .split(";")
    .map((g) => translateCategory(g.trim()));
  return [...new Set(parts.filter(Boolean))];
}

/** "Band (720p) [Not 24/7]" -> { name: "Band", quality: 720, notes: ["Not 24/7"] } */
export function cleanName(raw: string): {
  name: string;
  quality: number | null;
  notes: string[];
} {
  const q = raw.match(/\((\d{3,4})p\)/);
  const notes = [...raw.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  const name = raw
    .replace(/\(\d{3,4}p\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return { name, quality: q ? Number(q[1]) : null, notes };
}

export function slug(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function sourceKey(url: string): string {
  // cyrb53: small, browser-safe string hash (keys only need to be stable, not secure).
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < url.length; i++) {
    const ch = url.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0))
    .toString(16)
    .padStart(14, "0")
    .slice(0, 12);
}

export function guessKind(url: string): StreamKind {
  if (isYouTube(url)) return "youtube";
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (/\.m3u8?$/.test(path)) return "hls";
  if (/\.(mp4|m4v|mkv|webm|mov|avi)$/.test(path)) return "file";
  if (/\.ts$/.test(path)) return "other";
  return "unknown";
}

const NO_NOTES: string[] = [];

const keys = new Map<string, string>();
/** One string per series key (hundreds of episodes share it). */
function internKey(k: string): string {
  let v = keys.get(k);
  if (!v) keys.set(k, (v = k));
  return v;
}

/**
 * Turns playlist entries into channels, keeping list order (numbering follows it).
 * Entries sharing a tvg-id — even across lists — become alternative sources of one channel;
 * entries without tvg-id are grouped by list + group + name.
 * Built incrementally (entries can be streamed from disk); category and list arrays are
 * interned and shared between channels to keep huge catalogs small in memory.
 */
export class ChannelBuilder {
  private map = new Map<string, Channel>();
  private categoryArrays = new Map<string, string[]>();
  private listArrays = new Map<string, string[]>();

  private categoriesFor(group: string): string[] {
    let arr = this.categoryArrays.get(group);
    if (!arr) {
      arr = splitGroups(group);
      if (arr.length > 1) arr = arr.filter((c) => c !== "Outros");
      this.categoryArrays.set(group, arr);
    }
    return arr;
  }

  private listsFor(listId: string): string[] {
    let arr = this.listArrays.get(listId);
    if (!arr) this.listArrays.set(listId, (arr = [listId]));
    return arr;
  }

  add(entry: M3UEntry, listId: string): void {
    const { name, quality, notes } = cleanName(entry.name);
    if (!name) return;
    const tvgBase = (entry.attrs["tvg-id"] ?? "").split("@")[0].trim();
    const group = entry.attrs["group-title"] ?? "";
    const id = tvgBase
      ? `t-${slug(tvgBase)}`
      : `${listId}-${slug(`${group}-${name}`)}`;
    const logo = entry.attrs["tvg-logo"] || null;
    const categories = this.categoriesFor(group);

    let ch = this.map.get(id);
    if (!ch) {
      const chno = entry.attrs["tvg-chno"]?.trim() || null;
      const tvgId =
        (entry.attrs["tvg-epg"] || entry.attrs["tvg-id"])?.trim() || null;
      ch = {
        id,
        number: 0,
        chno,
        tvgId,
        name,
        search: normalize(name),
        logo,
        categories,
        sections: [],
        lists: this.listsFor(listId),
        sources: [],
      };
      this.map.set(id, ch);
    } else {
      ch.logo ??= logo;
      ch.chno ??= entry.attrs["tvg-chno"]?.trim() || null;
      // Copy-on-write: arrays may be shared with other channels.
      const extra = categories.filter((c) => !ch!.categories.includes(c));
      if (extra.length)
        ch.categories = [...ch.categories, ...extra].filter(
          (c, _i, all) => all.length === 1 || c !== "Outros",
        );
      if (!ch.lists.includes(listId)) ch.lists = [...ch.lists, listId];
    }
    if (ch.sources.some((s) => s.url === entry.url)) return;

    ch.sources.push({
      url: entry.url,
      listId,
      quality,
      headers: entry.headers,
      notes: notes.length ? notes : NO_NOTES,
      status: "unknown",
      kind: guessKind(entry.url),
      checkedAt: null,
    });
  }

  finish(): Channel[] {
    const channels = [...this.map.values()];
    this.map.clear();
    channels.forEach((ch) => {
      const ep = episodeInfo(ch.name);
      if (ep)
        ch.series = {
          key: internKey(seriesKey(ch.lists[0], ep.title)),
          title: internKey(ep.title),
          season: ep.season,
          episode: ep.episode,
        };
      const year = releaseYear(ch.name);
      if (year) ch.year = year;
      ch.sections = sectionsFor(
        ch.name,
        ch.categories,
        ch.chno,
        ch.sources.some((s) => s.kind === "youtube"),
        !!ep,
        ch.sources.some((s) => ON_DEMAND_FILE.test(s.url)),
      );
      if (ch.sources.length > 1) {
        ch.sources.sort(
          (a, b) =>
            a.notes.length - b.notes.length ||
            (b.quality ?? 0) - (a.quality ?? 0),
        );
      }
    });
    // The fixed line-up (priority.ts) first, everything else in list order.
    const rank = channels.map((ch) =>
      ch.sections.includes("filmes") || ch.sections.includes("series")
        ? Infinity
        : priorityRank(ch.name),
    );
    const order = channels
      .map((_, i) => i)
      .sort((a, b) => (rank[a] === rank[b] ? a - b : rank[a] - rank[b]));
    const sorted = order.map((i) => channels[i]);
    sorted.forEach((ch, i) => (ch.number = i + 1));
    return sorted;
  }
}

export function buildChannels(
  items: { entry: M3UEntry; listId: string }[],
): Channel[] {
  const builder = new ChannelBuilder();
  for (const { entry, listId } of items) builder.add(entry, listId);
  return builder.finish();
}

const MAX_YEAR = new Date().getFullYear() + 1;

/** Year in a title: "(2024)", "[2024]" or a trailing " - 2024" / " 2024". */
export function releaseYear(name: string): number | undefined {
  const m =
    name.match(/[([]((?:19|20)\d{2})[)\]]/) ??
    name.match(/(?:^|[\s\-–|])((?:19|20)\d{2})\s*$/);
  const y = m ? Number(m[1]) : NaN;
  return y >= 1920 && y <= MAX_YEAR ? y : undefined;
}

export type SortMode = "release" | "az";
const collator = new Intl.Collator("pt-BR", {
  sensitivity: "base",
  numeric: true,
});

/**
 * Orders a result list: 'release' = newest year first (titles without a year keep the list order, at the end);
 * 'az' = alphabetical by title (a series by its series title).
 */
export function sortChannels<
  T extends Pick<Channel, "name" | "year" | "series">,
>(list: T[], mode: SortMode | undefined): T[] {
  if (mode === "az")
    return [...list].sort((a, b) =>
      collator.compare(a.series?.title ?? a.name, b.series?.title ?? b.name),
    );
  if (mode === "release")
    return list
      .map((c, i) => [c, i] as const)
      .sort(([a, i], [b, j]) => (b.year ?? 0) - (a.year ?? 0) || i - j)
      .map(([c]) => c);
  return list;
}

export function channelStatus(ch: Channel): StreamStatus {
  if (ch.sources.some((s) => s.status === "online")) return "online";
  if (ch.sources.every((s) => s.status === "offline")) return "offline";
  return "unknown";
}

const STATUS_ORDER: Record<StreamStatus, number> = {
  online: 0,
  unknown: 1,
  offline: 2,
};

/** Grid item: everything a card needs, no stream URLs. */
export function toLite(ch: Channel) {
  return {
    id: ch.id,
    number: ch.number,
    chno: ch.chno,
    name: ch.name,
    logo: ch.logo,
    categories: ch.categories,
    lists: ch.lists,
    status: channelStatus(ch),
    series: ch.series,
    year: ch.year,
    /** On-demand title (movie/episode): the card shows the artwork as a poster. */
    ...(ch.sections.includes("filmes") || ch.sections.includes("series")
      ? { vod: true as const }
      : {}),
  };
}

/** Full channel for the player: no upstream headers, best sources first. */
export function toDetail(ch: Channel) {
  return {
    ...toLite(ch),
    sources: [...ch.sources]
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
      .map((s) => ({
        key: sourceKey(s.url),
        url: s.url,
        listId: s.listId,
        quality: s.quality,
        notes: s.notes,
        status: s.status,
        kind: s.kind,
        needsProxy: Object.keys(s.headers).length > 0,
      })),
  };
}

import { normalize } from './text.js';

export interface EpisodeInfo {
  /** Series title shown in the grid ("Minha Websérie"). */
  title: string;
  season: number;
  episode: number;
}

const PATTERNS: { re: RegExp; season: (m: RegExpMatchArray) => number; episode: (m: RegExpMatchArray) => number }[] = [
  // "Nome S01E02", "Nome s1e2", "Nome S01 E02"
  { re: /^(.*?)[\s._-]*\bS(\d{1,2})\s*E(\d{1,4})\b/i, season: (m) => +m[2], episode: (m) => +m[3] },
  // "Nome T1 E2", "Nome Temporada 1 Episódio 2", "Nome T01 - Ep 03"
  {
    re: /^(.*?)[\s._-]*\b(?:T|Temp\.?|Temporada)\s*(\d{1,2})\s*[-–:]?\s*(?:E|Ep\.?|Epis[oó]dio)\s*(\d{1,4})\b/i,
    season: (m) => +m[2],
    episode: (m) => +m[3],
  },
  // "Nome 1x02"
  { re: /^(.*?)[\s._-]+(\d{1,2})x(\d{1,3})\b/i, season: (m) => +m[2], episode: (m) => +m[3] },
  // "Nome - Ep. 3", "Nome Episódio 3", "Nome Capítulo 12", "Nome Parte 2"
  {
    re: /^(.*?)[\s._:-]*\b(?:Ep\.?|Epis[oó]dio|Cap\.?|Cap[ií]tulo|Chapter|Parte|Part)\s*(\d{1,4})\b/i,
    season: () => 1,
    episode: (m) => +m[2],
  },
];

/** Episode marker in a name, or null for regular channels/movies. */
export function episodeInfo(name: string): EpisodeInfo | null {
  for (const p of PATTERNS) {
    const m = name.match(p.re);
    if (!m) continue;
    const title = m[1].replace(/[\s\-–:|.,_]+$/, '').trim();
    if (title.length < 2) continue;
    return { title, season: p.season(m), episode: p.episode(m) };
  }
  return null;
}

/** Series key: same list + same normalized title. */
export const seriesKey = (listId: string, title: string) => `${listId}|${normalize(title).replace(/[^a-z0-9]+/g, ' ').trim()}`;

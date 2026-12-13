import { normalize } from "./text.js";

/** Fixed menu, most watched first (Brazilian audience: open TV, then movies/series, sports, news…). */
export const SECTIONS = [
  { id: "aberta", label: "TV Aberta" },
  { id: "filmes", label: "Filmes" },
  { id: "series", label: "Séries" },
  { id: "esportes", label: "Esportes" },
  { id: "noticias", label: "Notícias" },
  { id: "youtube", label: "YouTube" },
  { id: "infantil", label: "Infantil" },
  { id: "canais-filmes", label: "Canais de filmes" },
  { id: "canais-series", label: "Canais de séries" },
  { id: "variedades", label: "Variedades" },
  { id: "documentarios", label: "Documentários" },
] as const;

/**
 * Most watched first, for sub-categories (genres, platforms, live channel groups).
 * Matched against the last part of the name ("FILMES | Ação" -> "acao"), accents ignored.
 */
const POPULAR = [
  // highlights
  "lancamentos",
  "lancamento",
  "cinema",
  "em alta",
  "populares",
  "mais vistos",
  "top 10",
  // streaming platforms (series lists)
  "netflix",
  "globoplay",
  "amazon prime video",
  "prime video",
  "amazon",
  "disney plus",
  "disney+",
  "disney",
  "max",
  "hbo max",
  "hbo",
  "novelas",
  "novela",
  "apple tv",
  "apple tv+",
  "paramount",
  "paramount+",
  "star+",
  "star plus",
  "doramas",
  "dorama",
  "turcas",
  "animes",
  "anime",
  // movie genres
  "acao",
  "comedia",
  "terror",
  "suspense",
  "thriller",
  "drama",
  "romance",
  "aventura",
  "ficcao cientifica",
  "ficcao",
  "animacao",
  "familia",
  "infantil",
  "kids",
  "crime",
  "policial",
  "fantasia",
  "nacional",
  "nacionais",
  "brasileiros",
  "misterio",
  "comedia romantica",
  // live channel groups
  "geral",
  "noticias",
  "esportes",
  "entretenimento",
  "filmes",
  "series",
  // niche
  "documentario",
  "documentarios",
  "biografia",
  "historia",
  "guerra",
  "faroeste",
  "western",
  "musical",
  "musica",
  "reality",
  "reality show",
  "religiosos",
  "religioso",
  "educacao",
  "cultura",
  "legislativo",
];
const POPULAR_RANK = new Map(POPULAR.map((k, i) => [k, i]));

/** Per-section picks that beat the general ranking (series: doramas and animes first). */
const SECTION_FIRST: Record<string, string[]> = {
  filmes: ["lancamentos", "lancamento", "cinema"],
  series: ["doramas", "dorama", "animes", "anime"],
};

function popularity(name: string, section?: string): number {
  const key = normalize(name.split(/[|/]/).pop() ?? name)
    .replace(/\s+/g, " ")
    .trim();
  const first = section
    ? (SECTION_FIRST[section] ?? []).findIndex(
        (k) => key === k || key.startsWith(`${k} `),
      )
    : -1;
  if (first >= 0) return first - 1000;
  return POPULAR_RANK.get(key) ?? Infinity;
}

/** Known popular categories first (in POPULAR order); the others after, by item count. */
export function rankCategories<T extends { name: string; count: number }>(
  items: T[],
  section?: string,
): T[] {
  return [...items].sort((a, b) => {
    const pa = popularity(a.name, section);
    const pb = popularity(b.name, section);
    return pa === pb ? b.count - a.count : pa - pb;
  });
}

export type SectionId = (typeof SECTIONS)[number]["id"];

const MOVIE_CAT =
  /\b(filmes?|movies?|cinema|classicos?|classic|vod|lancamentos?)\b/;
const SERIES_CAT =
  /\b(series?|novelas?|doramas?|animes?|webseries?|sitcoms?)\b/;
const MOVIE_CH =
  /\b(hbo|telecine|megapix|cinemax|tnt|space|tcm|paramount|star channel|studio universal|prime box|canal brasil|cine ?\w*|filmes?|pluto tv (filmes|cine))\b/;
const SERIES_CH =
  /\b(warner|universal( tv)?|axn|sony|amc|syfy|a ?& ?e|fx|series?|novelas?|pluto tv series)\b/;

/** Rules over the normalized category text (cat) and channel name (name). Order matters: first match wins. */
const RULES: { id: SectionId; cat?: RegExp; name?: RegExp }[] = [
  {
    id: "infantil",
    cat: /\b(infantil|kids|animacao|animation|desenhos?|criancas?)\b/,
    name: /\b(cartoon|cartoonito|disney|nick(elodeon)?|nick jr|gloob(inho)?|discovery kids|tooncast|baby ?tv|zoomoo|boomerang|tv ra tim bum|ra tim bum)\b/,
  },
  {
    id: "noticias",
    cat: /\b(noticias|news|jornalismo|clima|tempo|weather)\b/,
    name: /\b(news|noticias|cnn|globo ?news|band ?news|jovem pan|bloomberg|bbc|sky news|france 24|dw|euronews|al jazeera|uol|cnbc|record news|sbt news)\b/,
  },
  {
    id: "esportes",
    cat: /\b(esportes?|sports?|futebol|futbol|ppv|lutas?)\b/,
    name: /\b(espn|sportv|premiere|combate|band ?sports|x ?sports|ge tv|sporty ?net|nsports|fox sports|tnt sports|dazn|eleven|canal do esporte|esporte|futebol|ufc|nba|nfl)\b/,
  },
  {
    id: "documentarios",
    cat: /\b(documentar\w*|documentary|ciencia|science|natureza|outdoor|viagem|travel|educacao|education|historia|cultura)\b/,
    name: /\b(discovery|history|h2|animal planet|nat ?geo|national geographic|tlc|investigacao discovery|id discovery|curta|smithsonian|travel box|love nature|arte 1)\b/,
  },
  // Linear 24h channels. On-demand titles (files, episodes) go to 'filmes' / 'series' in sectionsFor.
  { id: "canais-filmes", cat: MOVIE_CAT, name: MOVIE_CH },
  { id: "canais-series", cat: SERIES_CAT, name: SERIES_CH },
  {
    id: "variedades",
    cat: /\b(entretenimento|entertainment|variedades|musica|music|estilo de vida|lifestyle|culinaria|cooking|comedia|comedy|compras|shop|familia|family|reality|agro|rural)\b/,
    name: /\b(gnt|multishow|viva|bis|e!|food network|hgtv|lifetime|off|woohoo|comedy central|mtv|music box|terra ?viva|agro|canal rural|tru ?tv|discovery home|home ?& ?health|play ?tv)\b/,
  },
];

const OPEN_NAMES =
  /\b(globo|sbt|record|band|bandeirantes|rede ?tv|cultura|tv brasil|tve|gazeta|tribuna|tv sim|rede vida|cancao nova|aparecida|novo tempo|rit|cnt|rede brasil|futura|tv camara|tv senado|pai eterno|maanaim)\b/;
const NOT_OPEN =
  /\b(news|sports?|globonews|globoplay|premiere|sportv|internacional|international|kids)\b/;

const interned = new Map<string, SectionId[]>();

/** Sections a channel belongs to (usually one; TV Aberta can stack with another). */
/**
 * Sections a channel belongs to (usually one; TV Aberta can stack with another).
 * `episode`: the name looks like an episode (S01E02…). `onDemandFile`: the stream is a file (.mp4, /movie/…), not a 24h channel.
 */
export function sectionsFor(
  name: string,
  categories: string[],
  chno: string | null,
  youtube = false,
  episode = false,
  onDemandFile = false,
): SectionId[] {
  const n = normalize(name);
  const c = normalize(categories.join(" | "));
  const out: SectionId[] = [];
  // On-demand items (movies/series lists) and radios: categories win over the title.
  const vod =
    /\b(filmes?|series?|novelas?|lancamentos?|vod|doramas?|legendados?|dublados?|colecao|colecoes|animes?)\b/.test(
      c,
    );
  const radio = /\b(radios?|fm)\b/.test(c);
  const open =
    !!chno ||
    /\b(tv aberta|abertos?|canais abertos)\b/.test(c) ||
    (!vod && !radio && OPEN_NAMES.test(n) && !NOT_OPEN.test(n));
  if (open) out.push("aberta");
  const seriesCat = SERIES_CAT.test(c);
  let hit: { id: SectionId } | undefined;
  if (radio) hit = undefined;
  else if (episode || onDemandFile)
    hit = { id: episode || seriesCat ? "series" : "filmes" };
  else if (vod)
    hit = {
      id:
        SERIES_CH.test(n) || (seriesCat && !MOVIE_CH.test(n))
          ? "canais-series"
          : "canais-filmes",
    };
  else
    hit =
      RULES.find((r) => r.name?.test(n)) ?? RULES.find((r) => r.cat?.test(c));
  if (hit && !(open && hit.id === "variedades")) out.push(hit.id);
  if (youtube) out.push("youtube");
  const key = out.join(",");
  let arr = interned.get(key);
  if (!arr) interned.set(key, (arr = out));
  return arr;
}

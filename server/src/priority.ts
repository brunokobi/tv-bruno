import { normalize } from "./text.js";

/**
 * Live channels that always come first when a list has them, in this order
 * (Grande Vitória/ES locals, then the usual pay-TV line-up: open, sports, movies/series, news, variety, kids).
 * Each pattern must match the whole cleaned name (see channelKey). Only ordering: nothing is added to a list.
 */
const PRIORITY: string[] = [
  // Grande Vitória (ES)
  "tve (es|espirito santo)",
  "tv gazeta (es|espirito santo|vitoria)|gazeta es|globo (es|espirito santo)",
  "tv vitoria|record (tv )?(es|espirito santo)",
  "tv tribuna( es)?|band (es|espirito santo)",
  "tv capixaba",
  "tv sim( es)?",
  "rede ?tv!? (es|espirito santo)",
  // open TV
  "(tv )?cultura",
  "(tv )?globo(?! ?news| ?play| ?novelas)( [a-z ]+)?",
  "rede vida",
  "(rede )?record( tv)?(?! ?news)( [a-z ]+)?",
  "(tv )?cancao nova",
  "sbt(?! ?news)( [a-z ]+)?",
  "(rede )?band(?! ?news| ?sports?)( [a-z ]+)?|tv bandeirantes",
  "cnt",
  "rede ?tv!?( [a-z ]+)?",
  "record news",
  // sports
  "ge ?tv",
  "sportv ?3",
  "sportv ?2",
  "sportv",
  "espn( brasil| brazil| br)?",
  "espn ?2( brasil| brazil| br)?",
  "espn ?3( brasil| brazil| br)?",
  "espn ?4( brasil| brazil| br)?",
  "espn ?5( brasil| brazil| br)?",
  "espn ?6( brasil| brazil| br)?",
  "sportynet",
  "sportynet ?\\+",
  "band ?sports?",
  "premiere( [a-z0-9 ]+)?",
  // movies and series
  "megapix",
  "cinemax",
  "space",
  "canal brasil",
  "amc",
  "amc series?",
  "hbo",
  "hbo ?2",
  "hbo ?(plus|\\+)",
  "hbo family",
  "hbo signature",
  "hbo mundi",
  "hbo pop",
  "hbo xtreme",
  "sony movies?",
  "sony( channel)?",
  "axn",
  // news
  "globo ?news",
  "cnbc( brasil)?",
  "band ?news( tv)?",
  "bbc news( brasil)?",
  "bloomberg( tv)?( brasil| linea)?",
  "jovem pan( news)?",
  "cnn brasil",
  "sbt news",
  // variety and documentaries
  "canal off|off",
  "gnt",
  "multishow",
  "globoplay novelas",
  "modo viagem",
  "discovery( channel)?",
  "animal planet",
  "discovery turbo",
  "history( channel)?",
  "history ?2",
  "discovery (home (&|and) health|h&h)",
  "tlc",
  "a ?& ?e",
  // kids
  "discovery kids",
  "gloobinho",
  "gloob",
  "nickelodeon|nick",
  "nick ?jr",
  "cartoon( network)?",
];
const RULES = PRIORITY.map((p) => new RegExp(`^(?:${p})$`));

/** Name without country prefix, bracketed notes and quality tags: "BR: Globo ES (1080p) FHD" -> "globo es". */
export function channelKey(name: string): string {
  return normalize(name)
    .replace(/[([][^)\]]*[)\]]/g, " ")
    .replace(/^[a-z]{2}\s*[:|]\s*/, "")
    .replace(
      /\b(fhd|uhd|hd|sd|4k|h\.?265|hevc|\d{3,4}p|\d+ ?fps|alt(ernativo)?|backup|op ?\d)\b/g,
      " ",
    )
    .replace(/[^a-z0-9+&! ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Position in the priority line-up, or Infinity. */
export function priorityRank(name: string): number {
  const key = channelKey(name);
  if (!key) return Infinity;
  const i = RULES.findIndex((r) => r.test(key));
  return i < 0 ? Infinity : i;
}

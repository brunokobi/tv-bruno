import { describe, expect, it } from "vitest";
import {
  buildChannels,
  cleanName,
  guessKind,
  releaseYear,
  sortChannels,
  splitGroups,
} from "./catalog.js";
import { parseM3U } from "./m3u.js";
import { rankCategories } from "./sections.js";
import { ipInCidr, isPrivateIp, isPublicHost, setLanAllowlist } from "./net.js";
import { rewritePlaylist } from "./proxy.js";

const sample = `#EXTM3U
#EXTINF:-1 tvg-id="Band.br@SD" tvg-logo="https://x/band.png" group-title="General;News",Band (576p)
http://a.example/band/index.m3u8
#EXTINF:-1 tvg-id="Band.br@HD" tvg-logo="" group-title="General",Band (720p) [Not 24/7]
https://b.example/band.m3u8
#EXTINF:-1 tvg-id="" group-title="Kids",Canal, com vírgula (1080p)
#EXTVLCOPT:http-user-agent=Mozilla/5.0
#EXTVLCOPT:http-referrer=https://ref.example/
https://c.example/kids.m3u8
`;

describe("parseM3U", () => {
  it("parses entries, attributes, titles with commas and VLC headers", () => {
    const entries = parseM3U(sample);
    expect(entries).toHaveLength(3);
    expect(entries[0].attrs["tvg-id"]).toBe("Band.br@SD");
    expect(entries[2].name).toBe("Canal, com vírgula (1080p)");
    expect(entries[2].headers).toEqual({
      "User-Agent": "Mozilla/5.0",
      Referer: "https://ref.example/",
    });
    expect(entries[0].headers).toEqual({});
  });
});

describe("catalog", () => {
  it("cleans names", () => {
    expect(cleanName("Band (720p) [Not 24/7]")).toEqual({
      name: "Band",
      quality: 720,
      notes: ["Not 24/7"],
    });
  });

  it("translates categories", () => {
    expect(splitGroups("General;News")).toEqual(["Geral", "Notícias"]);
    expect(splitGroups(undefined)).toEqual(["Outros"]);
  });

  it("merges variants of the same tvg-id, keeps list order and numbers channels", () => {
    const channels = buildChannels(
      parseM3U(sample).map((entry) => ({ entry, listId: "L1" })),
    );
    expect(channels.map((c) => [c.number, c.name])).toEqual([
      [1, "Band"],
      [2, "Canal, com vírgula"],
    ]);
    const band = channels[0];
    expect(band.sources).toHaveLength(2);
    expect(band.sources[0].url).toBe("http://a.example/band/index.m3u8");
    expect(band.categories).toEqual(["Geral", "Notícias"]);
    expect(band.logo).toBe("https://x/band.png");
  });

  it("merges the same tvg-id across lists and keeps entries without tvg-id per list", () => {
    const items = [
      ...parseM3U(sample).map((entry) => ({ entry, listId: "A" })),
      ...parseM3U(sample).map((entry) => ({
        entry: { ...entry, url: entry.url + "?b" },
        listId: "B",
      })),
    ];
    const channels = buildChannels(items);
    const band = channels.find((c) => c.name === "Band")!;
    expect(band.lists).toEqual(["A", "B"]);
    expect(band.sources).toHaveLength(4);
    expect(channels.filter((c) => c.name.startsWith("Canal"))).toHaveLength(2);
  });

  it("keeps the playlist channel number (tvg-chno)", () => {
    const m3u =
      '#EXTM3U\n#EXTINF:-1 tvg-chno="4.1" group-title="TV Aberta",TV Gazeta\nhttps://g.example/live.m3u8\n';
    const [ch] = buildChannels(
      parseM3U(m3u).map((entry) => ({ entry, listId: "L" })),
    );
    expect(ch.chno).toBe("4.1");
  });

  it("guesses stream kind from the URL", () => {
    expect(guessKind("http://x/a/index.m3u8?t=1")).toBe("hls");
    expect(guessKind("http://x/movie.MP4")).toBe("file");
    expect(guessKind("http://x/live/1.ts")).toBe("other");
    expect(guessKind("http://x:8080/live/123")).toBe("unknown");
  });
});

describe("rewritePlaylist", () => {
  it("rewrites relative and absolute URIs, including key attributes", () => {
    const text =
      '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:6,\nseg1.ts\nhttps://cdn.example/seg2.ts\n';
    const out = rewritePlaylist(
      text,
      "http://a.example/live/index.m3u8",
      (u) => `P(${u})`,
    );
    expect(out).toContain('URI="P(http://a.example/live/key.bin)"');
    expect(out).toContain("P(http://a.example/live/seg1.ts)");
    expect(out).toContain("P(https://cdn.example/seg2.ts)");
    expect(out).toContain("#EXTINF:6,");
  });
});

describe("LAN_SOURCES allowlist", () => {
  it("matches CIDRs and single IPs", () => {
    expect(ipInCidr("192.168.0.10", "192.168.0.0/16")).toBe(true);
    expect(ipInCidr("192.168.0.10", "192.168.0.10")).toBe(true);
    expect(ipInCidr("10.0.0.1", "192.168.0.0/16")).toBe(false);
  });

  it("opens only the listed private ranges", async () => {
    expect(await isPublicHost("192.168.0.10")).toBe(false);
    setLanAllowlist(["192.168.0.0/24"]);
    expect(await isPublicHost("192.168.0.10")).toBe(true);
    expect(await isPublicHost("192.168.1.10")).toBe(false);
    expect(await isPublicHost("127.0.0.1")).toBe(false);
    setLanAllowlist([]);
    expect(await isPublicHost("192.168.0.10")).toBe(false);
  });
});

describe("isPrivateIp", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.1.2.3", true],
    ["172.20.0.1", true],
    ["192.168.0.10", true],
    ["169.254.169.254", true],
    ["::1", true],
    ["::ffff:127.0.0.1", true],
    ["8.8.8.8", false],
    ["170.83.16.50", false],
  ])("%s -> %s", (ip, expected) => {
    expect(isPrivateIp(ip)).toBe(expected);
  });
});

describe("epg", () => {
  it("normalizes guide and playlist names to the same key", async () => {
    const { epgKey } = await import("./epg.js");
    expect(epgKey("São Paulo/SP  Globo")).toBe("globo");
    expect(epgKey("Rede Globo (1080p)")).toBe("globo");
    expect(epgKey("São Paulo/SP  Animal Planet HD")).toBe("animalplanet");
    expect(epgKey("The History Channel")).toBe("history");
    expect(epgKey("TV Senado (Brazil) (720p)")).toBe("senado");
  });

  it("parses XMLTV times with offsets", async () => {
    const { parseXmltvTime } = await import("./epg.js");
    expect(parseXmltvTime("20261208153800 -0300")).toBe(
      Date.UTC(2026, 11, 8, 18, 38, 0),
    );
    expect(parseXmltvTime("20261208153800 +0000")).toBe(
      Date.UTC(2026, 11, 8, 15, 38, 0),
    );
  });

  it("streams channels and programmes inside the time window", async () => {
    const { parseXmltvFile } = await import("./epg.js");
    const { writeFileSync, mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "epg-"));
    const file = join(dir, "g.xml");
    writeFileSync(
      file,
      `<?xml version="1.0"?><tv>
  <channel id="SP..Globo.br"><display-name lang="pt">São Paulo/SP  Globo</display-name></channel>
  <programme channel="SP..Globo.br" start="20261208150000 -0300" stop="20261208160000 -0300"><title lang="pt">Jornal &amp; Cia</title><desc>Notícias</desc></programme>
  <programme channel="SP..Globo.br" start="20260101000000 -0300" stop="20260101010000 -0300"><title>Antigo</title></programme>
</tv>`,
    );
    const channels: [string, string[]][] = [];
    const progs: string[] = [];
    await parseXmltvFile(
      file,
      (id, names) => channels.push([id, names]),
      (_c, p) => progs.push(p.title),
      Date.UTC(2026, 11, 8, 18, 30),
    );
    expect(channels).toEqual([["SP..Globo.br", ["São Paulo/SP  Globo"]]]);
    expect(progs).toEqual(["Jornal & Cia"]);
  });
});

describe("sections", () => {
  it("groups channels like a TV guide menu", async () => {
    const { sectionsFor } = await import("./sections.js");
    expect(
      sectionsFor("TV Gazeta ES (sinal Globo nacional)", ["TV Aberta"], "4.1"),
    ).toEqual(["aberta"]);
    expect(sectionsFor("SBT", ["Geral"], null)).toEqual(["aberta"]);
    expect(sectionsFor("Record News", ["Notícias"], null)).toEqual([
      "noticias",
    ]);
    expect(sectionsFor("TV Senado", ["Legislativo"], "3.4")).toEqual([
      "aberta",
    ]);
    expect(sectionsFor("ESPN 2", ["Outros"], null)).toEqual(["esportes"]);
    expect(sectionsFor("Discovery Channel", ["Outros"], null)).toEqual([
      "documentarios",
    ]);
    expect(sectionsFor("Discovery Kids", ["Outros"], null)).toEqual([
      "infantil",
    ]);
    expect(sectionsFor("HBO 2", ["Outros"], null)).toEqual(["canais-filmes"]);
    expect(sectionsFor("Warner Channel", ["Entretenimento"], null)).toEqual([
      "canais-series",
    ]);
    expect(sectionsFor("Pluto TV Cine Clássicos", ["Movies"], null)).toEqual([
      "canais-filmes",
    ]);
    expect(sectionsFor("Pluto TV Cozinha", ["Culinária"], null)).toEqual([
      "variedades",
    ]);
    expect(sectionsFor("Canal X", ["Outros"], null)).toEqual([]);
  });
});

describe("sections: on-demand and radio", () => {
  it("keeps VOD in Filmes e Séries and radios out of TV sections", async () => {
    const { sectionsFor } = await import("./sections.js");
    expect(
      sectionsFor("The Newsroom", ["SÉRIES | HBO"], null, false, false, true),
    ).toEqual(["series"]);
    expect(
      sectionsFor("Matrix", ["FILMES | Ação"], null, false, false, true),
    ).toEqual(["filmes"]);
    expect(sectionsFor("Pluto TV Séries", ["Séries"], null)).toEqual([
      "canais-series",
    ]);
    expect(sectionsFor("Dark S01E02", ["VOD"], null, false, true)).toEqual([
      "series",
    ]);
    expect(sectionsFor("Band News FM", ["RÁDIOS FM"], null)).toEqual([]);
  });
});

describe("youtube", () => {
  it("parses channel, handle and video links", async () => {
    const { parseYouTube } = await import("./youtube.js");
    expect(
      parseYouTube(
        "https://www.youtube.com/channel/UCvdwhh_fDyWccR42-rReZLw/live",
      ),
    ).toEqual({
      type: "live",
      url: "https://www.youtube.com/channel/UCvdwhh_fDyWccR42-rReZLw/live",
    });
    expect(parseYouTube("https://www.youtube.com/@CNNbrasil/live")).toEqual({
      type: "live",
      url: "https://www.youtube.com/@CNNbrasil/live",
    });
    expect(parseYouTube("https://youtu.be/dRtfx9S3WQQ")).toEqual({
      type: "video",
      id: "dRtfx9S3WQQ",
    });
    expect(
      parseYouTube("https://www.youtube.com/watch?v=dRtfx9S3WQQ&t=1"),
    ).toEqual({ type: "video", id: "dRtfx9S3WQQ" });
    expect(parseYouTube("https://evil.com/watch?v=dRtfx9S3WQQ")).toBeNull();
  });
});

describe("sections: youtube", () => {
  it("adds YouTube channels to their own menu", async () => {
    const { sectionsFor } = await import("./sections.js");
    expect(
      sectionsFor(
        "Balanço Geral ES",
        ["TV Aberta", "Notícias", "YouTube"],
        null,
        true,
      ),
    ).toEqual(["aberta", "noticias", "youtube"]);
  });
});

describe("series", () => {
  it("detects episode markers in names", async () => {
    const { episodeInfo } = await import("./series.js");
    expect(episodeInfo("Minha Websérie S01E02")).toEqual({
      title: "Minha Websérie",
      season: 1,
      episode: 2,
    });
    expect(episodeInfo("Minha Websérie - T2 E10")).toEqual({
      title: "Minha Websérie",
      season: 2,
      episode: 10,
    });
    expect(episodeInfo("Novela 1x05")).toEqual({
      title: "Novela",
      season: 1,
      episode: 5,
    });
    expect(episodeInfo("Novela - Capítulo 12")).toEqual({
      title: "Novela",
      season: 1,
      episode: 12,
    });
    expect(episodeInfo("Podcast Ep. 3")).toEqual({
      title: "Podcast",
      season: 1,
      episode: 3,
    });
    expect(episodeInfo("ESPN 2")).toBeNull();
    expect(episodeInfo("TV Senado")).toBeNull();
  });
});

describe("lançamentos e A–Z", () => {
  it("lê o ano do título", () => {
    expect(releaseYear("Cara-de-Barro (2026)")).toBe(2026);
    expect(releaseYear("O Filme [1999] Dublado")).toBe(1999);
    expect(releaseYear("Outro Filme - 2021")).toBe(2021);
    expect(releaseYear("1917")).toBeUndefined();
    expect(releaseYear("Filme (3000)")).toBeUndefined();
  });
  it("ordena por ano (sem ano no fim, ordem da lista) e por nome", () => {
    const items = [
      { name: "B sem ano" },
      { name: "Antigo (1999)", year: 1999 },
      { name: "Novo (2025)", year: 2025 },
      { name: "A sem ano" },
      {
        name: "Ep 1",
        series: { key: "k", title: "Zebra", season: 1, episode: 1 },
      },
    ];
    expect(sortChannels(items, "release").map((c) => c.name)).toEqual([
      "Novo (2025)",
      "Antigo (1999)",
      "B sem ano",
      "A sem ano",
      "Ep 1",
    ]);
    expect(sortChannels(items, "az").map((c) => c.name)).toEqual([
      "A sem ano",
      "Antigo (1999)",
      "B sem ano",
      "Novo (2025)",
      "Ep 1",
    ]);
    expect(sortChannels(items, undefined)).toBe(items);
  });
});

describe("ordem das categorias por popularidade", () => {
  it("populares primeiro, desconhecidas depois por quantidade", () => {
    const cats = [
      { name: "FILMES | Legendados", count: 10000 },
      { name: "FILMES | Drama", count: 3000 },
      { name: "FILMES | Ação", count: 2000 },
      { name: "FILMES | Lançamentos", count: 50 },
      { name: "FILMES | Curtas", count: 900 },
      { name: "SÉRIES / Netflix", count: 10 },
    ];
    expect(rankCategories(cats).map((c) => c.name)).toEqual([
      "FILMES | Lançamentos",
      "SÉRIES / Netflix",
      "FILMES | Ação",
      "FILMES | Drama",
      "FILMES | Legendados",
      "FILMES | Curtas",
    ]);
  });
});

import { priorityRank, channelKey } from "./priority.js";
import { rankCategories as rankCats } from "./sections.js";

describe("fixed channel line-up", () => {
  it("cleans names and ranks ES locals before national channels", () => {
    expect(channelKey("BR: TV Gazeta ES (1080p) FHD")).toBe("tv gazeta es");
    expect(priorityRank("TVE Espírito Santo")).toBeLessThan(
      priorityRank("TV Gazeta ES"),
    );
    expect(priorityRank("TV Gazeta ES")).toBeLessThan(
      priorityRank("TV Cultura"),
    );
    expect(priorityRank("TV Cultura")).toBeLessThan(priorityRank("SporTV"));
    expect(priorityRank("GloboNews")).toBeGreaterThan(priorityRank("Globo SP"));
    expect(priorityRank("Record News")).toBeGreaterThan(
      priorityRank("Record TV"),
    );
    expect(priorityRank("Canal Qualquer")).toBe(Infinity);
  });
  it("puts doramas/animes first in series and lançamentos/cinema first in movies", () => {
    const cats = [
      { name: "Netflix", count: 90 },
      { name: "SÉRIES | Animes", count: 5 },
      { name: "Doramas", count: 3 },
    ];
    expect(rankCats(cats, "series").map((c) => c.name)).toEqual([
      "Doramas",
      "SÉRIES | Animes",
      "Netflix",
    ]);
    const movies = [
      { name: "Ação", count: 90 },
      { name: "Cinema", count: 2 },
      { name: "Lançamentos 2026", count: 1 },
    ];
    expect(rankCats(movies, "filmes").map((c) => c.name)).toEqual([
      "Lançamentos 2026",
      "Cinema",
      "Ação",
    ]);
  });
});

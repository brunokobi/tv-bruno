/**
 * Gera presets/youtube-ao-vivo.m3u: canais oficiais que transmitem ao vivo no YouTube,
 * tocados no player oficial incorporado (embed).
 *
 *   npm run preset:youtube
 *
 * Cada entrada aponta para https://www.youtube.com/channel/<ID>/live — o app descobre
 * sozinho qual vídeo está no ar. Canal fora do ar no momento aparece como offline.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_UA } from '../src/net.js';

/** handle (@nome) or a full channel link (/channel/UC…, /c/nome, /user/nome, /nome). */
const CHANNELS: { handle: string; group: string }[] = [
  // Espírito Santo — só fica no ar durante o programa.
  { handle: 'BalancoGeralES', group: 'TV Aberta;Notícias' },
  { handle: 'ESnoAr', group: 'TV Aberta;Notícias' },
  { handle: 'CidadeAlertaES', group: 'TV Aberta;Notícias' },
  { handle: 'tribunaonline', group: 'TV Aberta;Notícias' },
  { handle: 'tvsimsbtoficial', group: 'TV Aberta' },
  { handle: 'https://www.youtube.com/channel/UCnP5-RDT4HTRIakl8BCDJHg', group: 'TV Aberta;Notícias' },
  { handle: 'https://www.youtube.com/tvcapixaba', group: 'TV Aberta' },
  { handle: 'https://www.youtube.com/channel/UC94kyY3rSw4j4LjAd8tUBBw', group: 'TV Aberta' },
  { handle: 'https://www.youtube.com/c/JornaldaTVVitoria', group: 'TV Aberta;Notícias' },
  { handle: 'https://www.youtube.com/channel/UCNVrdbEJ_n7EPoBKkNVKvfg', group: 'Notícias' },
  { handle: 'https://www.youtube.com/c/giroesportivocapixaba', group: 'Esportes' },
  { handle: 'https://www.youtube.com/channel/UCdSnqsbrt-YehmeHY23C1TA', group: 'TV Aberta;Notícias' },
  { handle: 'https://www.youtube.com/channel/UCL6LR9vyTCXX73cGIklYd2Q', group: 'Rádios' },
  { handle: 'https://www.youtube.com/channel/UChBf_LwNqUqcGeMWylK8QyA', group: 'Cultura;Viagem' },
  { handle: 'CapixabadaGema', group: 'Cultura;Viagem' },
  { handle: 'https://www.youtube.com/c/CapixabasDesbravando', group: 'Viagem' },
  { handle: 'clube.capixaba', group: 'Cultura' },
  { handle: 'CazeTV', group: 'Esportes' },
  { handle: 'getv', group: 'Esportes' },
  { handle: 'R7Esporte', group: 'Esportes' },
  { handle: 'JornaldaRecord', group: 'Notícias' },
  { handle: 'domingoespetacular', group: 'Variedades' },
  { handle: 'CNNbrasil', group: 'Notícias' },
  { handle: 'jovempannews', group: 'Notícias' },
  { handle: 'SBTNews', group: 'Notícias' },
  { handle: 'RecordNews', group: 'Notícias' },
  { handle: 'BandJornalismo', group: 'Notícias' },
  { handle: 'UOL', group: 'Notícias' },
  { handle: 'canalgov', group: 'Notícias' },
  { handle: 'tvbrasil', group: 'Geral' },
  { handle: 'TVSenado', group: 'Legislativo' },
  { handle: 'camaradosdeputados', group: 'Legislativo' },
  { handle: 'CanalRural', group: 'Agro' },
  { handle: 'TVCulturaOficial', group: 'Geral' },
];

const attr = (s: string) => s.replace(/"/g, "'");

async function channelInfo(handle: string) {
  const url = handle.startsWith('http') ? handle : `https://www.youtube.com/@${handle}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': DEFAULT_UA, 'Accept-Language': 'pt-BR', Cookie: 'CONSENT=YES+1' },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const id = html.match(/"externalId":"(UC[\w-]{22})"/)?.[1];
  const name = html.match(/<meta property="og:title" content="([^"]*)"/)?.[1];
  const logo = html.match(/<meta property="og:image" content="([^"]*)"/)?.[1];
  return id && name ? { id, name: name.replace(/&amp;/g, '&'), logo: logo ?? '' } : null;
}

async function main() {
  const lines = ['#EXTM3U'];
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const ch of CHANNELS) {
    const info = await channelInfo(ch.handle).catch(() => null);
    if (!info) {
      missing.push(ch.handle.startsWith('http') ? ch.handle : `@${ch.handle}`);
      continue;
    }
    if (seen.has(info.id)) {
      console.log(`dup ${ch.handle} → ${info.name} (já está na lista)`);
      continue;
    }
    seen.add(info.id);
    lines.push(
      `#EXTINF:-1 tvg-id="yt-${info.id}" tvg-logo="${attr(info.logo)}" group-title="${ch.group};YouTube",${attr(info.name)}`,
      `https://www.youtube.com/channel/${info.id}/live`,
    );
    console.log(`ok  ${ch.handle.startsWith("http") ? ch.handle : `@${ch.handle}`} → ${info.name} (${info.id})`);
  }
  const out = fileURLToPath(new URL('../../presets/youtube-ao-vivo.m3u', import.meta.url));
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, lines.join('\n') + '\n', 'utf8');
  console.log(`${(lines.length - 1) / 2} canais → ${out}`);
  if (missing.length) console.log('não encontrados:', missing.join(', '));
}

void main();

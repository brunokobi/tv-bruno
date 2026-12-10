/**
 * Gera presets/tv-aberta-vitoria-es.m3u: os canais abertos de Vitória-ES com a numeração
 * da TV digital (tvg-chno), usando as transmissões públicas do iptv-org.
 *
 *   npx tsx server/scripts/tv-aberta-vitoria.ts
 *
 * Afiliadas sem stream próprio na internet usam o sinal da rede (marcado no nome).
 * Os links mudam com o tempo: rode de novo e reenvie a lista quando algo sair do ar.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanName } from '../src/catalog.js';
import { parseM3U, type M3UEntry } from '../src/m3u.js';

interface Slot {
  chno: string;
  name: string;
  /** Nomes (sem resolução) no iptv-org, em ordem de preferência. */
  from: string[];
  /** Texto exibido quando o stream é de outra praça/da rede nacional. */
  feed?: string;
  /** Id do canal no guia de programação (epgshare01 BR2) — vai em tvg-epg (o tvg-id fica único p/ não misturar com outras listas). */
  epg?: string;
  /** Canal oficial da emissora no YouTube (id UC…): usado quando não há stream oficial no iptv-org. */
  youtube?: { id: string; logo: string };
}

const SLOTS: Slot[] = [
  // Grandes redes primeiro (Globo, Band, SBT, Record); o resto na ordem da TV digital.
  { chno: '4.1', name: 'TV Gazeta ES', from: ['Rede Globo', 'TV Globo Sao Paulo'], feed: 'sinal Globo nacional', epg: 'Globo.br', youtube: { id: 'UCnP5-RDT4HTRIakl8BCDJHg', logo: 'https://yt3.googleusercontent.com/OCZ4JW2mqaTakl6h6PzW9sGUC588XViA_FMyNsP0tcEW0yTcqD1mnDmsad_9xDv7sqFoJjj4e3g=s900-c-k-c0x00ffffff-no-rj' } },
  { chno: '7.1', name: 'TV Tribuna', from: ['Band'], feed: 'sinal Band nacional', epg: 'Band.br', youtube: { id: 'UCqfWrrb93DNG-HywXC_46Lw', logo: 'https://yt3.googleusercontent.com/rS2xxbfP3lZcrqMBG5IF7KJQzV_UA_GsYRch-B9eJTGxfWVljHKNAd_s1DukIwnQx5lyDN61=s900-c-k-c0x00ffffff-no-rj' } },
  { chno: '10.1', name: 'TV Sim', from: ['TV Sim Sao Mateus', 'TV Sim Cachoeiro', 'SBT Nova Mutum', 'SBT Nacional'], feed: 'SBT · sinal TV Sim São Mateus', epg: 'SBT.br' },
  { chno: '6.1', name: 'TV Vitória', from: ['Record'], feed: 'sinal Record nacional', epg: 'Record.TV.br', youtube: { id: 'UCpaswfzfJsAH2futXIFmmGQ', logo: 'https://yt3.googleusercontent.com/TCfUD7I0fvKELwewRrnXP65C8hMzZunD93KN4wosHymNPsjatQMSa9XouJGn8-uEARKYN_Kgsg=s900-c-k-c0x00ffffff-no-rj' } },
  { chno: '2.1', name: 'TVE Espírito Santo', from: ['TV Brasil', 'TV Cultura'], feed: 'sinal TV Brasil', epg: 'TV.Brasil.br' },
  { chno: '3.1', name: 'TV Câmara', from: ['TV Camara (Brazil)'] },
  { chno: '3.4', name: 'TV Senado', from: ['TV Senado (Brazil)'], epg: 'TV.Senado.br' },
  { chno: '8.1', name: 'TV Capixaba', from: ['Pluto TV Record News', 'Record News'], feed: 'sinal Record News', epg: 'Record.News.br' },
  { chno: '12.1', name: 'Rede Brasil', from: ['Rede Brasil'] },
  { chno: '16.1', name: 'TV Foz', from: ['TV Brasil'], feed: 'sinal TV Brasil', epg: 'TV.Brasil.br' },
  { chno: '16.2', name: 'TV Maanaim', from: ['TV Maanaim'] },
  { chno: '18.1', name: 'RedeTV! ES', from: ['RedeTV! Parana'], feed: 'sinal RedeTV! PR', epg: 'Rede.TV.br' },
  { chno: '21.1', name: 'TV Novo Tempo', from: ['Novo Tempo'] },
  { chno: '24.1', name: 'TV Canção Nova', from: ['TV Cancao Nova'] },
  { chno: '26.1', name: 'RIT', from: ['RIT TV'] },
  { chno: '30.1', name: 'TV Aparecida', from: ['TV Aparecida'], epg: 'TV.Aparecida.(aberta).br' },
  { chno: '31.1', name: 'TV UVV', from: ['Canal Futura', 'Futura'], feed: 'sinal Futura', epg: 'Futura.br' },
  { chno: '34.1', name: 'CNT', from: ['Rede CNT Rio de Janeiro'], feed: 'sinal CNT RJ' },
  { chno: '36.1', name: 'Rede Vida', from: ['Rede Vida'], epg: 'Rede.Vida.br' },
  { chno: '41.1', name: 'TV Pai Eterno', from: ['TV Pai Eterno'] },
];

/** Canais da tabela sem nenhuma transmissão pública encontrada (ficam de fora). */
export const SEM_STREAM = [
  '2.2 TVE Educação (Univesp)',
  '3.2 TV Assembleia ES',
  '3.5 Rádio Câmara',
  '5.1/5.2 RBI TV',
  '12.2 RBTV',
  '13.1 Rede Mundial',
  '28.1 X-Sports',
  '34.2 CNT Multi',
  '36.2 Rede Vida +',
  '36.3 Rede Vida Educação',
];

const attr = (s: string) => s.replace(/"/g, "'");

/** Retransmissões não oficiais de redes comerciais (Globo/Record): ficam de fora. */
const UNOFFICIAL_HOSTS = ['satlabscloud.com.br', '170.84.165.204'];
function isOfficial(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return !UNOFFICIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

async function main() {
  const res = await fetch('https://iptv-org.github.io/iptv/countries/br.m3u');
  if (!res.ok) throw new Error(`iptv-org HTTP ${res.status}`);
  const byName = new Map<string, M3UEntry[]>();
  for (const e of parseM3U(await res.text())) {
    const key = cleanName(e.name).name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), e]);
  }

  const lines = ['#EXTM3U'];
  const missing: string[] = [];
  for (const slot of SLOTS) {
    const entries = slot.from.flatMap((n) => byName.get(n.toLowerCase()) ?? []).filter((e) => isOfficial(e.url));
    if (!entries.length && slot.youtube) {
      // tvg-id igual ao da lista "YouTube ao vivo": vira um card só (4.1 na TV Aberta e no menu YouTube).
      const yt = slot.youtube;
      lines.push(
        `#EXTINF:-1 tvg-id="yt-${yt.id}" tvg-chno="${slot.chno}" tvg-logo="${attr(yt.logo)}" group-title="TV Aberta",${attr(slot.name)} (YouTube oficial)`,
        `https://www.youtube.com/channel/${yt.id}/live`,
      );
      continue;
    }
    if (!entries.length) {
      missing.push(`${slot.chno} ${slot.name}`);
      continue;
    }
    const logo = entries.find((e) => e.attrs['tvg-logo'])?.attrs['tvg-logo'] ?? '';
    const title = slot.feed ? `${slot.name} (${slot.feed})` : slot.name;
    for (const e of entries) {
      const q = cleanName(e.name).quality;
      lines.push(
        `#EXTINF:-1 tvg-id="aberta-es-${slot.chno}"${slot.epg ? ` tvg-epg="${attr(slot.epg)}"` : ''} tvg-chno="${slot.chno}" tvg-logo="${attr(logo)}" group-title="TV Aberta",${attr(title)}${q ? ` (${q}p)` : ''}`,
      );
      if (e.headers['User-Agent']) lines.push(`#EXTVLCOPT:http-user-agent=${e.headers['User-Agent']}`);
      if (e.headers['Referer']) lines.push(`#EXTVLCOPT:http-referrer=${e.headers['Referer']}`);
      lines.push(e.url);
    }
  }

  const out = fileURLToPath(new URL('../../presets/tv-aberta-vitoria-es.m3u', import.meta.url));
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, lines.join('\n') + '\n', 'utf8');
  console.log(`ok: ${SLOTS.length - missing.length} canais → ${out}`);
  if (missing.length) console.log('não encontrados no iptv-org agora:', missing.join(', '));
  console.log('sem transmissão pública conhecida:', SEM_STREAM.join(', '));
}

void main();

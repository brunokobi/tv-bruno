/**
 * Junta as listas da versão local (data/) numa lista única para a versão web:
 *   npm run lista:exportar          -> presets/tv-bk.m3u
 * Publicar na vpsrafa (servida em https://tv-listas.brunokobi.tech/tv-bk.m3u):
 *   scp -i <chave da vpsrafa> presets/tv-bk.m3u ubuntu@130.61.140.66:/var/www/tv-listas/
 *
 * Ficam de fora listas marcadas em EXCLUIR (ex.: listas não autorizadas) e hosts não oficiais.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
/** Ids de data/lists.json que não vão para a lista pública. */
const EXCLUIR = new Set((process.env.EXCLUIR ?? '699ae599,cce7ea84').split(',').filter(Boolean));
const HOSTS_NAO_OFICIAIS = /lixe\.net|satlabscloud\.com\.br|170\.84\.165\.204/i;

interface Lista {
  id: string;
  name: string;
  type: 'url' | 'file';
  enabled: boolean;
}

const listas = JSON.parse(readFileSync(`${root}data/lists.json`, 'utf8')) as Lista[];
const out = ['#EXTM3U'];
let removidos = 0;
for (const l of listas) {
  if (EXCLUIR.has(l.id) || !l.enabled) continue;
  const file = `${root}data/${l.type === 'file' ? 'uploads' : 'cache'}/${l.id}.m3u`;
  if (!existsSync(file)) continue;
  let bloco: string[] = [];
  let n = 0;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#EXTM3U')) continue;
    if (line.startsWith('#')) {
      bloco.push(line);
      continue;
    }
    if (HOSTS_NAO_OFICIAIS.test(line)) removidos++;
    else if (bloco.some((b) => b.startsWith('#EXTINF'))) {
      out.push(...bloco, line);
      n++;
    }
    bloco = [];
  }
  console.log(`${l.name}: ${n}`);
}
writeFileSync(`${root}presets/tv-bk.m3u`, out.join('\n') + '\n', 'utf8');
console.log(`ok: presets/tv-bk.m3u (${removidos} links não oficiais removidos)`);

/**
 * Downloads the mpv player for Windows (build by shinchiro, linked from mpv.io) into vendor/mpv.
 * Pinned version + sha256: a new build only enters the installer when this file is updated.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { path7za } from '7zip-bin';

const URL_7Z =
  'https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/mpv-x86_64-20261210-git-afd386480c.7z';
const SHA256 = 'f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a';

const dest = fileURLToPath(new URL('../vendor/mpv/', import.meta.url));
const stamp = `${dest}.version`;

if (existsSync(`${dest}mpv.exe`) && existsSync(stamp)) {
  console.log('mpv já baixado');
  process.exit(0);
}

console.log('baixando mpv…');
const res = await fetch(URL_7Z);
if (!res.ok) throw new Error(`download do mpv falhou: HTTP ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
const got = createHash('sha256').update(buf).digest('hex');
if (got !== SHA256) throw new Error(`hash do mpv não confere (esperado ${SHA256}, veio ${got})`);

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
const archive = `${dest}mpv.7z`;
writeFileSync(archive, buf);
// Only the player and its license notes (no installer scripts / updater).
execFileSync(path7za, ['x', archive, `-o${dest}`, '-y', 'mpv.exe', 'doc', '*.txt', '*.md'], { stdio: 'ignore' });
rmSync(archive);
if (!existsSync(`${dest}mpv.exe`)) throw new Error('mpv.exe não veio no pacote');
writeFileSync(
  `${dest}LEIA-ME-mpv.txt`,
  `Player avançado do TV BK: mpv (https://mpv.io), software livre sob GPLv2+/LGPLv2.1+.\nCódigo-fonte: https://github.com/mpv-player/mpv\nBuild para Windows: ${URL_7Z}\n`,
);
writeFileSync(stamp, `${URL_7Z}\n`);
console.log('mpv pronto:', readdirSync(dest).join(', '));

/**
 * Prepares desktop/app: the web UI (normal "server" build) and the Node server bundled into a
 * single file (no node_modules needed inside the installer).
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = fileURLToPath(new URL('../app/', import.meta.url));

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });

execSync('npm run build -w web', { cwd: root, stdio: 'inherit' });
cpSync(`${root}web/dist`, `${app}web`, { recursive: true });

await build({
  entryPoints: [`${root}server/src/index.ts`],
  outfile: `${app}server.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  // Express & co. are CommonJS: give the ESM bundle a require().
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
console.log('desktop/app pronto');

import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
async function check(dir) {
  for (const file of await readdir(new URL(dir, root), { withFileTypes: true })) {
    const name = `${dir}${file.name}`;
    if (file.isDirectory()) { if (!['node_modules', '.git', '.vercel'].includes(file.name)) await check(`${name}/`); }
    else if (/\.(?:mjs|js)$/.test(file.name)) {
      const result = spawnSync(process.execPath, ['--check', fileURLToPath(new URL(name, root))], { encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr);
    }
  }
}
await check('');
const html = await readFile(new URL('public/index.html', root), 'utf8');
for (const path of ['/styles.css', '/js/app.mjs', '/manual-estilo.md']) {
  await readFile(new URL(`public${path}`, root));
}
if (!html.includes('lang="es"')) throw new Error('Falta el idioma del documento.');
console.log('Archivos estáticos y funciones verificados. Listo para Vercel; no se necesitan dependencias.');

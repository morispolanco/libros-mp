import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import generate from './api/generate.js';
import models from './api/models.js';
import batch from './api/batch.js';

const root = resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const config = JSON.parse(await readFile(new URL('./vercel.json', import.meta.url), 'utf8'));
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  for (const h of config.headers[0].headers) res.setHeader(h.key, h.value);
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/generate') return await generate(req, res);
    if (path === '/api/models') return await models(req, res);
    if (path === '/api/batch') return await batch(req, res);
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end('Método no permitido.'); }
    const file = resolve(root, '.' + decodeURIComponent(path === '/' ? '/index.html' : path));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { if (!res.headersSent) res.writeHead(404); res.end('No encontrado.'); }
});
server.requestTimeout = 300000;
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log(`Aplicación lista en http://localhost:${process.env.PORT || 3000}`));

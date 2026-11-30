import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import generate from '../api/generate.js';
import models from '../api/models.js';

test('API HTTP: autenticación, validación, streaming y catálogo sin exponer la clave', async t => {
  const originalFetch = globalThis.fetch;
  const server = createServer((req, res) => req.url === '/api/models' ? models(req, res) : generate(req, res));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { globalThis.fetch = originalFetch; server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const key = 'clave-local-de-prueba-no-real'; let calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/key')) return Response.json({ data: { limit_remaining: 12 } });
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'z-ai/glm-5.3-flash', name: 'GLM 5.3 Flash' }] });
    return new Response('data: {"choices":[{"delta":{"content":"Texto de prueba."}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  };
  assert.equal((await originalFetch(base + '/api/generate')).status, 405);
  assert.equal((await originalFetch(base + '/api/generate', { method: 'POST' })).status, 401);
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const invalid = await originalFetch(base + '/api/generate', { method: 'POST', headers, body: '{}' });
  assert.equal(invalid.status, 400); assert.equal(calls.length, 0);
  const cross = await originalFetch(base + '/api/generate', { method: 'POST', headers: { ...headers, Origin: 'https://otro-sitio.example' }, body: '{}' });
  assert.equal(cross.status, 403);
  const project = { title: 'Prueba', author: '', model: 'z-ai/glm-5.3-flash', toc: Array.from({ length: 10 }, (_, i) => `Título ${i}`), manual: 'Manual completo. '.repeat(20), genre: 'Ensayo', audience: 'General', variety: 'Español', treatment: 'Nosotros' };
  const response = await originalFetch(base + '/api/generate', { method: 'POST', headers, body: JSON.stringify({ action: 'plan', project }) });
  const content = await response.text();
  assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /ndjson/);
  assert.ok(content.includes('Texto de prueba.')); assert.ok(content.includes('"type":"done"'));
  assert.ok(!content.includes(key)); assert.equal(response.headers.get('cache-control'), 'no-store, no-transform');
  const catalog = await originalFetch(base + '/api/models', { headers });
  const data = await catalog.json(); assert.equal(data.models[0].id, 'z-ai/glm-5.3-flash');
  assert.equal(data.remaining, 12); assert.ok(!JSON.stringify(data).includes(key));
});

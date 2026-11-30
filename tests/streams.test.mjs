import test from 'node:test';
import assert from 'node:assert/strict';
import { readSSE } from '../public/js/sse.mjs';
import { normalizeCompletion, requestCompletion } from '../server/openrouter.mjs';
import { streamCompletion } from '../public/js/transport.mjs';

function stream(text, size = 3) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({ start(controller) {
    for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
    controller.close();
  } });
}
const sse = event => `data: ${JSON.stringify(event)}\n\n`;
test('SSE: Unicode dividido, CRLF, comentarios, multilínea y evento final', async () => {
  const events = [];
  for await (const e of readSSE(stream(': espera\r\ndata: ñ y razón\r\n\r\ndata: primera\ndata: segunda\n\ndata: último', 1))) events.push(e);
  assert.deepEqual(events, ['ñ y razón', 'primera\nsegunda', 'último']);
});
test('OpenRouter: emite solo contenido público y uso, y exige stop con DONE', async () => {
  const input = sse({ choices: [{ delta: { reasoning: 'privado', content: 'Razón.' }, finish_reason: null }] }) +
    sse({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 5, cost: .01 } }) + 'data: [DONE]\n\n';
  const events = []; for await (const e of normalizeCompletion(stream(input))) events.push(e);
  assert.deepEqual(events.map(e => e.type), ['token', 'usage', 'done']);
  assert.ok(!JSON.stringify(events).includes('privado'));
  assert.equal(events[1].usage.cost, .01);
});
test('OpenRouter: rechaza límite de tokens, error en pleno flujo y conexión cortada', async () => {
  for (const ending of [
    sse({ choices: [{ delta: {}, finish_reason: 'length' }] }) + 'data: [DONE]\n\n',
    sse({ error: { code: 401, message: 'dato privado' } }),
    ''
  ]) {
    await assert.rejects(async () => { for await (const e of normalizeCompletion(stream(sse({ choices: [{ delta: { content: 'Parcial.' } }] }) + ending))) void e; });
  }
});
test('el destino de la API es fijo y los errores no filtran contenido del proveedor', async () => {
  let captured;
  await assert.rejects(requestCompletion({ apiKey: 'prueba', model: 'z-ai/glm-5.3-flash', messages: [], maxTokens: 100,
    fetcher: async (url, init) => { captured = { url, init }; return new Response('secreto del proveedor', { status: 401 }); }
  }), /rechazó la clave/);
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured.init.headers.Authorization, 'Bearer prueba');
  assert.equal(JSON.parse(captured.init.body).stream, true);
  assert.equal(JSON.parse(captured.init.body).model, 'z-ai/glm-5.3-flash');
});
test('el navegador acepta NDJSON fragmentado únicamente con confirmación final', async () => {
  const content = [{ type: 'start' }, { type: 'token', text: 'La razón ' }, { type: 'token', text: 'importa.' },
    { type: 'usage', usage: { cost: .03 } }, { type: 'done', finishReason: 'stop' }].map(JSON.stringify).join('\n');
  let live = '', cost;
  const text = await streamCompletion({}, { apiKey: 'no-real', onToken: t => { live = t; }, onUsage: u => { cost = u.cost; },
    fetcher: async () => new Response(stream(content, 1)) });
  assert.equal(text, 'La razón importa.'); assert.equal(live, text); assert.equal(cost, .03);
  await assert.rejects(streamCompletion({}, { apiKey: 'no-real', fetcher: async () => new Response(stream('{"type":"token","text":"Parcial"}\n')) }), /no terminó/);
  await assert.rejects(streamCompletion({}, { apiKey: 'no-real', fetcher: async () => new Response(stream('{"type":"error","message":"Sin saldo"}\n')) }), /Sin saldo/);
});

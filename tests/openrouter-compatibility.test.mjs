import test from 'node:test';
import assert from 'node:assert/strict';
import { requestCompletion, normalizeCompletion, providerError } from '../server/openrouter.mjs';

const model = 'z-ai/glm-5.3-flash';
const messages = [{ role: 'user', content: 'Redacte una memoria breve.' }];
const success = () => new Response('data: {"choices":[{"delta":{"content":"El texto está completo."}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');

test('Nemotron Super VL usa su propio ajuste de razonamiento y conserva el endpoint gratuito', async () => {
  let captured;
  const stream = await requestCompletion({ apiKey: 'clave-prueba', model: 'nvidia/nemotron-3.5-super-vl:free', messages, maxTokens: 2600,
    fetcher: async (_, init) => { captured = JSON.parse(init.body); return success(); } });
  for await (const e of normalizeCompletion(stream)) void e;
  assert.equal(captured.model, 'nvidia/nemotron-3.5-super-vl:free');
  assert.equal(captured.reasoning.enabled, false); assert.equal(captured.reasoning.exclude, true);
  assert.equal(captured.max_tokens, 2600);
  assert.match(providerError(429, { message: 'Rate limit exceeded: free-models-per-day' }).message, /cuota diaria/);
});

test('GLM Flash: redacta con razonamiento permitido y reserva tokens también para una memoria breve', async () => {
  let request;
  const body = await requestCompletion({ apiKey: 'clave-prueba', model, messages, maxTokens: 700,
    fetcher: async (_, init) => {
      request = JSON.parse(init.body);
      // Reproducir la restricción real del proveedor que fallaba antes.
      if (request.reasoning?.enabled === false) return Response.json({ error: { code: 400, message: 'thinking cannot be disabled' } }, { status: 400 });
      return success();
    } });
  const events = []; for await (const e of normalizeCompletion(body)) events.push(e);
  assert.equal(events.at(-1).type, 'done');
  assert.equal(request.reasoning.effort, 'low');
  assert.equal(request.reasoning.exclude, true);
  assert.ok(request.max_tokens >= 8192);
});

test('un rechazo de opciones produce un solo reintento mínimo con el mismo modelo y mensajes', async () => {
  const calls = [];
  await requestCompletion({ apiKey: 'clave-prueba', model, messages, maxTokens: 2600,
    fetcher: async (_, init) => {
      const body = JSON.parse(init.body); calls.push(body);
      if (calls.length === 1) return Response.json({ error: { code: 400, message: 'Provider returned error',
        metadata: { raw: JSON.stringify({ error: { message: 'Unsupported parameter: stream_options' } }) } } }, { status: 400 });
      return success();
    } });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].model, model); assert.deepEqual(calls[1].messages, messages);
  assert.equal(calls[1].max_tokens, calls[0].max_tokens);
  assert.equal(calls[1].reasoning, undefined); assert.equal(calls[1].stream_options, undefined);
  assert.equal(calls[1].temperature, undefined); assert.equal(calls[1].stream, true);
});

test('los rechazos de contexto y saldo no se reintentan ni exponen el texto del proveedor', async () => {
  for (const status of [400, 402]) {
    let calls = 0;
    await assert.rejects(requestCompletion({ apiKey: 'clave-privada', model, messages, maxTokens: 2600,
      fetcher: async () => { calls++; return Response.json({ error: { code: status,
        message: 'Maximum context length exceeded. clave-privada Fragmento confidencial del manuscrito.' } }, { status }); }
    }), error => {
      assert.equal(error.status, status); assert.ok(!error.message.includes('clave-privada'));
      assert.ok(!error.message.includes('Fragmento confidencial'));
      if (status === 400) assert.match(error.message, /contexto/);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('si el segundo intento también falla, identifica el parámetro sin revelar el error crudo', async () => {
  let calls = 0;
  await assert.rejects(requestCompletion({ apiKey: 'clave-privada', model, messages, maxTokens: 2600,
    fetcher: async () => { calls++; return Response.json({ error: { code: 400, message: 'Provider returned error',
      metadata: { raw: '{"error":{"message":"Unsupported reasoning: clave-privada; texto privado"}}' } } }, { status: 400 }); }
  }), error => {
    assert.match(error.message, /reasoning/); assert.ok(!error.message.includes('clave-privada'));
    assert.ok(!error.message.includes('texto privado')); return true;
  });
  assert.equal(calls, 2);
});

test('respeta la cancelación antes de reintentar y reconoce errores dentro de choices', async () => {
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(requestCompletion({ apiKey: 'clave-prueba', model, messages, maxTokens: 2600,
    signal: controller.signal, fetcher: async () => {
      calls++; controller.abort();
      return Response.json({ error: { message: 'Unsupported parameter: temperature' } }, { status: 400 });
    }
  }), { name: 'AbortError' });
  assert.equal(calls, 1);
  const response = new Response('data: {"choices":[{"error":{"code":400,"message":"Unsupported thinking configuration"},"delta":{},"finish_reason":"error"}]}\n\n');
  await assert.rejects(async () => { for await (const e of normalizeCompletion(response.body)) void e; }, /thinking/);
});

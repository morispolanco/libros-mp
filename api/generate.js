import { authorize, readBody, json, publicError } from '../server/http.mjs';
import { validatePayload } from '../server/validation.mjs';
import { buildMessages, tokenLimit } from '../server/prompts.mjs';
import { requestCompletion, normalizeCompletion } from '../server/openrouter.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { error: 'Método no permitido.' }); }
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 120000);
  const disconnect = () => { if (!res.writableEnded) controller.abort(); };
  res.on('close', disconnect);
  req.on('aborted', disconnect);
  let heartbeat;
  const send = value => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(value)}\n`); };
  try {
    const apiKey = authorize(req);
    const payload = validatePayload(await readBody(req));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    send({ type: 'start' });
    heartbeat = setInterval(() => send({ type: 'heartbeat' }), 15000);
    const stream = await requestCompletion({ apiKey, model: payload.project.model,
      messages: buildMessages(payload), maxTokens: tokenLimit(payload.action, payload.detail), signal: controller.signal });
    for await (const event of normalizeCompletion(stream)) send(event);
  } catch (error) {
    if (res.headersSent) send({ type: 'error', message: timedOut
      ? 'La solicitud superó dos minutos. El avance se conserva; puede reintentar o pasar al siguiente capítulo.' : publicError(error), status: timedOut ? 408 : error.status ?? 502 });
    else json(res, error.status ?? 500, { error: publicError(error) });
  } finally {
    clearTimeout(timer); clearInterval(heartbeat);
    res.off('close', disconnect); req.off('aborted', disconnect);
    if (!res.writableEnded) res.end();
  }
}

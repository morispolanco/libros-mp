import { readSSE } from '../public/js/sse.mjs';
import { HttpError } from './http.mjs';

export const API_BASE = 'https://openrouter.ai/api/v1';

export function providerError(status) {
  const messages = {
    400: 'OpenRouter rechazó los parámetros. Compruebe que el modelo admite texto y esta configuración.',
    401: 'OpenRouter rechazó la clave. Revísela en Conexión.',
    402: 'La clave de OpenRouter no tiene saldo suficiente o alcanzó su límite de gasto.',
    403: 'La cuenta o el proveedor no permiten esta solicitud. Revise las restricciones en OpenRouter.',
    404: 'El modelo no está disponible con ese identificador. Compruébelo en Conexión.',
    408: 'El proveedor tardó demasiado en responder. Puede reanudar.',
    429: 'OpenRouter ha limitado temporalmente las solicitudes. Espere un momento y reanude.',
    502: 'El proveedor no pudo completar la respuesta. Puede reanudar.',
    503: 'No hay un proveedor disponible para el modelo seleccionado. Puede intentarlo más tarde.'
  };
  return new HttpError(status >= 400 && status <= 599 ? status : 502, messages[status] ?? 'OpenRouter no pudo completar la solicitud. Puede reanudar.');
}

export async function* normalizeCompletion(stream) {
  let finishReason = null;
  let text = '';
  let ended = false;
  for await (const data of readSSE(stream)) {
    if (data === '[DONE]') { ended = true; break; }
    let event;
    try { event = JSON.parse(data); }
    catch { throw new HttpError(502, 'El proveedor devolvió un evento ilegible; el bloque no se guardó.'); }
    if (event.error) throw providerError(Number(event.error.code) || 502);
    const choice = event.choices?.[0];
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    if (['error', 'content_filter'].includes(finishReason)) throw new HttpError(502, 'El proveedor interrumpió la respuesta; el bloque no se guardó.');
    const content = choice?.delta?.content;
    if (typeof content === 'string' && content) {
      text += content;
      if (text.length > 85000) throw new HttpError(502, 'La respuesta supera el tamaño permitido.');
      yield { type: 'token', text: content };
    }
    if (event.usage) yield { type: 'usage', usage: {
      promptTokens: event.usage.prompt_tokens ?? 0,
      completionTokens: event.usage.completion_tokens ?? 0,
      cost: typeof event.usage.cost === 'number' ? event.usage.cost : null
    } };
  }
  if (!ended || finishReason !== 'stop' || !text.trim()) {
    throw new HttpError(502, finishReason === 'length'
      ? 'El proveedor agotó el límite de salida. El bloque incompleto no se aceptó; puede reanudar o cambiar de modelo.'
      : 'La transmisión terminó sin confirmar una respuesta completa. El bloque no se guardó.');
  }
  yield { type: 'done', finishReason };
}

export async function requestCompletion({ apiKey, model, messages, maxTokens, signal, fetcher = fetch }) {
  const response = await fetcher(`${API_BASE}/chat/completions`, {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'Arje - Escritor de libros' },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.65,
      stream: true, stream_options: { include_usage: true }, reasoning: { enabled: false, exclude: true } })
  });
  if (!response.ok) { await response.body?.cancel(); throw providerError(response.status); }
  if (!response.body) throw new HttpError(502, 'OpenRouter devolvió una respuesta vacía.');
  return response.body;
}

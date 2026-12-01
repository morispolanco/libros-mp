import { readSSE } from '../public/js/sse.mjs';
import { HttpError } from './http.mjs';
import { isBatchModel } from '../public/js/models.mjs';

export const API_BASE = 'https://openrouter.ai/api/v1';

function errorText(details = {}) {
  const error = details?.error ?? details;
  const values = [error?.message, error?.param, error?.type, error?.error_type];
  const raw = error?.metadata?.raw;
  if (typeof raw === 'string') {
    try {
      const data = JSON.parse(raw); const inner = data.error ?? data;
      values.push(inner.message, inner.param, inner.type);
    } catch { values.push(raw); }
  }
  return values.filter(v => typeof v === 'string').join(' ').slice(0, 16000);
}

function parameterNames(text) {
  return ['reasoning', 'thinking', 'reasoning_effort', 'temperature', 'stream_options']
    .filter(name => new RegExp(`\\b${name}\\b`, 'i').test(text));
}

function optionalParameterRejection(details) {
  const text = errorText(details);
  return parameterNames(text).length > 0 && /not (?:supported|allowed|permitted)|unsupported|unknown|unexpected|unrecognized|extra (?:field|input)|cannot be disabled|must be enabled/i.test(text);
}

export function providerError(status, details = {}) {
  const messages = {
    400: 'OpenRouter rechazó la solicitud (HTTP 400). Consulte el detalle del proveedor en Actividad de OpenRouter.',
    401: 'OpenRouter rechazó la clave. Revísela en Conexión.',
    402: 'La clave de OpenRouter no tiene saldo suficiente o alcanzó su límite de gasto.',
    403: 'La cuenta o el proveedor no permiten esta solicitud. Revise las restricciones en OpenRouter.',
    404: 'El modelo no está disponible con ese identificador. Compruébelo en Conexión.',
    408: 'El proveedor tardó demasiado en responder. Puede reanudar.',
    429: 'OpenRouter ha limitado temporalmente las solicitudes. Espere un momento y reanude.',
    502: 'El proveedor no pudo completar la respuesta. Puede reanudar.',
    503: 'No hay un proveedor disponible para el modelo seleccionado. Puede intentarlo más tarde.'
  };
  let message = messages[status] ?? 'OpenRouter no pudo completar la solicitud. Puede reanudar.';
  if (status === 429 && /daily|per.day|24.hour|24h/i.test(errorText(details))) {
    message = 'Se alcanzó la cuota diaria de solicitudes gratuitas de OpenRouter. El avance se conserva; reanude cuando se restablezca la cuota de su cuenta.';
  }
  if (status === 400) {
    const text = errorText(details), names = parameterNames(text);
    // Solo se muestran categorías y nombres conocidos; nunca el error crudo,
    // que puede contener claves o fragmentos del manuscrito.
    if (/context.{0,35}(?:length|limit|exceed)|maximum context|too many tokens|input.{0,25}(?:too long|limit)/i.test(text)) {
      message = 'OpenRouter rechazó la solicitud porque supera el contexto del proveedor (HTTP 400). Reduzca los materiales adicionales o seleccione un modelo con mayor contexto.';
    } else if (names.length) {
      message = `El proveedor rechazó la configuración de estos parámetros: ${names.join(', ')} (HTTP 400). Consulte Actividad de OpenRouter para comprobar las restricciones del proveedor.`;
    } else if (/max[_ -]?(?:output[_ -]?|completion[_ -]?)?tokens|output.{0,15}(?:limit|budget)/i.test(text)) {
      message = 'El proveedor rechazó el límite de tokens de salida (HTTP 400). Consulte el límite admitido por el proveedor en OpenRouter.';
    } else if (/messages|system.{0,20}(?:role|message)/i.test(text)) {
      message = 'El proveedor rechazó el formato de los mensajes (HTTP 400). Consulte sus requisitos en Actividad de OpenRouter.';
    }
  }
  return new HttpError(status >= 400 && status <= 599 ? status : 502, message);
}

export async function* normalizeCompletion(stream) {
  let finishReason = null;
  let text = '';
  let ended = false;
  for await (const data of readSSE(stream)) {
    if (data === '[DONE]') { ended = true; break; }
    let event;
    try { event = JSON.parse(data); }
    catch { throw new HttpError(502, 'El proveedor devolvió un evento ilegible; la sección no se guardó.'); }
    const choice = event.choices?.[0];
    const error = event.error ?? choice?.error;
    if (error) throw providerError(Number(error.code) || 502, error);
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    if (['error', 'content_filter'].includes(finishReason)) throw new HttpError(502, 'El proveedor interrumpió la respuesta; la sección no se guardó.');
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
      ? 'El proveedor agotó el límite de salida. La sección incompleta no se aceptó; puede reanudar o cambiar de modelo.'
      : 'La transmisión terminó sin confirmar una respuesta completa. La sección no se guardó.');
  }
  yield { type: 'done', finishReason };
}

export function completionBody({model, messages, maxTokens, stream = true}) {
  const glm53 = /^z-ai\/glm-5\.3(?:[-:/]|$)/i.test(model);
  const nemotron35 = /^nvidia\/nemotron-3\.5-super-vl(?::|$)/i.test(model);
  const gpt54mini = /^openai\/gpt-5\.4-mini(?:[-:/]|$)/i.test(model);
  const deepseek41 = /^deepseek\/deepseek-v4\.1-flash-1017(?::|$)/i.test(model);
  const claude55 = /^anthropic\/claude-sonnet-5\.5(?:[-:/]|$)/i.test(model);
  // GLM y Sonnet mantienen el razonamiento activado. El presupuesto cubre
  // también esos tokens, incluso al pedir una memoria de continuidad breve.
  return { model, messages, max_tokens: glm53 || claude55 ? Math.max(8192, maxTokens + 4096) : maxTokens,
    ...(gpt54mini || claude55 ? {} : { temperature: 0.65 }),
    ...(stream ? {stream:true, stream_options:{include_usage:true}} : {}),
    ...(gpt54mini ? { reasoning: { effort: 'none', exclude: true } }
      : glm53 || claude55 ? { reasoning: { effort: 'low', exclude: true } }
      : nemotron35 || deepseek41 ? { reasoning: { enabled: false, exclude: true } } : {}) };
}

export async function requestCompletion({ apiKey, model, messages, maxTokens, signal, fetcher = fetch }) {
  if (isBatchModel(model)) throw new HttpError(400, 'Los modelos :batch deben enviarse mediante la API de lotes.');
  const nemotron35 = /^nvidia\/nemotron-3\.5-super-vl(?::|$)/i.test(model);
  const body = completionBody({model,messages,maxTokens});
  const send = payload => fetcher(`${API_BASE}/chat/completions`, {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'Arje - Escritor de libros' },
    body: JSON.stringify(payload)
  });
  let response = await send(body);
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    if (response.status !== 400 || !optionalParameterRejection(details)) throw providerError(response.status, details);
    signal?.throwIfAborted();
    // Un solo reintento antes de generar texto, con el mismo modelo y la
    // petición mínima. No se reintentan errores de saldo, contexto ni streaming.
    response = await send({ model, messages,
      max_tokens: nemotron35 ? Math.max(8192, body.max_tokens + 4096) : body.max_tokens, stream: true });
    if (!response.ok) throw providerError(response.status, await response.json().catch(() => ({})));
  }
  if (!response.body) throw new HttpError(502, 'OpenRouter devolvió una respuesta vacía.');
  return response.body;
}

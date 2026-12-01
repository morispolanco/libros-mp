import { API_BASE, completionBody, providerError } from './openrouter.mjs';
import { HttpError } from './http.mjs';
import { baseModel, isBatchModel, validBatchId, validRequestId } from '../public/js/models.mjs';

export async function submitBatch({apiKey, model, messages, maxTokens, requestId, signal, fetcher = fetch}) {
  if (!isBatchModel(model) || !validRequestId(requestId)) throw new HttpError(400, 'Modelo por lotes o identificador de operación inválido.');
  const selected = baseModel(model);
  const response = await fetcher(`${API_BASE}/batches`, {
    method:'POST', signal,
    headers:{Authorization:`Bearer ${apiKey}`, 'Content-Type':'application/json', 'X-Title':'Arje - Escritor de libros'},
    // OpenRouter exige estos campos antes de requests. La API Batch usa el
    // identificador base; el sufijo :batch se conserva en el proyecto.
    body:JSON.stringify({endpoint:'/v1/chat/completions', model:selected, completion_window:'24h',
      requests:[{custom_id:requestId, body:completionBody({model:selected, messages, maxTokens, stream:false})}]})
  });
  if (!response.ok) {
    const error = providerError(response.status, await response.json().catch(() => ({})));
    error.definitive = response.status >= 400 && response.status < 500 && ![408,409].includes(response.status);
    throw error;
  }
  const data = await response.json();
  if (!validBatchId(data.id)) throw new HttpError(502, 'OpenRouter no confirmó el identificador del lote. Consulte sus lotes antes de reenviar.');
  return {id:data.id, status:typeof data.status === 'string' ? data.status.slice(0,40) : 'queued'};
}

function usageOf(data, body) {
  const usage = body?.usage ?? data.usage;
  if (!usage) return null;
  const number = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
  return {promptTokens:number(usage.prompt_tokens), completionTokens:number(usage.completion_tokens),
    cost:typeof usage.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0 ? usage.cost : null};
}

export function batchResult(data, {id, requestId}) {
  const status = typeof data.status === 'string' ? data.status.slice(0,40) : 'queued';
  const result = {id, status};
  if (['failed','expired','cancelled'].includes(status)) {
    return {...result, terminal:true, usage:usageOf(data), error:status === 'expired'
      ? 'El lote caducó sin devolver una respuesta completa. Puede reanudar para solicitar otro.'
      : 'El lote terminó sin completar la operación. Consulte sus lotes en OpenRouter; puede reintentar después.'};
  }
  if (status !== 'completed') return result;
  const entry = data.results?.find(r => r.custom_id === requestId);
  if (!entry) return {...result, terminal:false, error:'Este lote no contiene la operación guardada. Compruebe el identificador vinculado; no se ha incorporado ningún texto.'};
  const body = entry.response?.body;
  const usage = usageOf(data, body);
  if (entry.error || body?.error || (entry.response?.status_code && entry.response.status_code !== 200)) {
    const error = entry.error ?? body?.error ?? {};
    return {...result, terminal:true, usage, error:providerError(Number(entry.response?.status_code) >= 400 ? Number(entry.response.status_code) : 400, error).message};
  }
  const choice = body?.choices?.[0];
  const text = typeof choice?.message?.content === 'string' ? choice.message.content
    : Array.isArray(choice?.message?.content) ? choice.message.content.filter(p => p.type === 'text').map(p => p.text ?? '').join('') : '';
  if (choice?.finish_reason !== 'stop' || !text.trim() || text.length > 85000) {
    return {...result, terminal:true, usage, error:choice?.finish_reason === 'length'
      ? 'El lote agotó su presupuesto de salida. La respuesta incompleta no se guardó; puede reintentar o elegir otro modelo.'
      : 'El lote no devolvió una respuesta de texto completa. No se incorporó al manuscrito.'};
  }
  return {...result, terminal:true, text, usage};
}

export async function readBatch({apiKey, id, requestId, signal, fetcher = fetch}) {
  if (!validBatchId(id) || !validRequestId(requestId)) throw new HttpError(400, 'Identificador de lote u operación inválido.');
  const response = await fetcher(`${API_BASE}/batches/${encodeURIComponent(id)}`, {signal, headers:{Authorization:`Bearer ${apiKey}`}});
  if (!response.ok) {
    if (response.status === 404) throw new HttpError(404, 'El lote todavía no aparece o no pertenece a esta cuenta. Compruebe el identificador y la clave.');
    if (response.status === 410) throw new HttpError(410, 'El resultado del lote ya no está disponible. Consulte sus lotes en OpenRouter.');
    throw providerError(response.status, await response.json().catch(() => ({})));
  }
  return batchResult(await response.json(), {id, requestId});
}

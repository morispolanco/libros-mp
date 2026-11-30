import { authorize, json, publicError } from '../server/http.mjs';
import { API_BASE, providerError } from '../server/openrouter.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return json(res, 405, { error: 'Método no permitido.' }); }
  try {
    const apiKey = authorize(req);
    const signal = AbortSignal.timeout(20000);
    const results = await Promise.all([
      fetch(`${API_BASE}/key`, { headers: { Authorization: `Bearer ${apiKey}` }, signal }),
      fetch(`${API_BASE}/models`, { signal })
    ]);
    for (const r of results) if (!r.ok) throw providerError(r.status);
    const [key, catalog] = await Promise.all(results.map(r => r.json()));
    const models = (catalog.data ?? []).filter(m => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'))
      .map(m => ({ id: m.id, name: m.name, context: m.context_length,
        inputPrice: m.pricing?.prompt, outputPrice: m.pricing?.completion }));
    const daily = key.data?.free_model_daily_requests;
    const freeDaily = daily ? Object.fromEntries(['used', 'limit', 'remaining']
      .filter(k => typeof daily[k] === 'number' && Number.isFinite(daily[k]) && daily[k] >= 0)
      .map(k => [k, daily[k]])) : null;
    json(res, 200, { models, remaining: key.data?.limit_remaining ?? null, freeDaily });
  } catch (error) { json(res, error.status ?? 502, { error: publicError(error) }); }
}

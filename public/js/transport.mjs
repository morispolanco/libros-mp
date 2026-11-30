export async function streamCompletion(payload, { apiKey, signal, onToken = () => {}, onUsage = () => {}, fetcher = fetch, timeoutMs = 130000 }) {
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  const response = await fetcher('/api/generate', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(payload), signal: requestSignal });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `El servidor devolvió el estado ${response.status}.`);
  }
  if (!response.body) throw new Error('El servidor no devolvió una transmisión.');
  const reader = response.body.getReader(); const decoder = new TextDecoder();
  let buffer = '', text = '', confirmed = false;
  function process(line) {
    if (!line.trim()) return;
    let event;
    try { event = JSON.parse(line); } catch { throw new Error('La conexión devolvió datos incompletos. Reanude para repetir la sección.'); }
    if (event.type === 'error') throw new Error(event.message || 'La generación se interrumpió.');
    if (event.type === 'token' && typeof event.text === 'string') { text += event.text; onToken(text); }
    if (event.type === 'usage') onUsage(event.usage);
    if (event.type === 'done' && event.finishReason === 'stop') confirmed = true;
  }
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) { process(buffer.slice(0, end)); buffer = buffer.slice(end + 1); }
      if (text.length > 85000 || buffer.length > 100000) throw new Error('Respuesta demasiado grande.');
      if (done) break;
    }
    if (buffer.trim()) process(buffer);
    if (!confirmed || !text.trim()) throw new Error('La transmisión no terminó correctamente. La sección incompleta no se guardó.');
    return text;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

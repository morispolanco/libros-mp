// Parser común para los eventos SSE de OpenRouter. Admite Unicode dividido
// entre paquetes, CRLF, comentarios, eventos multilínea y cola sin salto final.
export async function* readSSE(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  const process = (line) => {
    if (line === '') {
      if (!data.length) return null;
      const value = data.join('\n'); data = []; return value;
    }
    if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    return null;
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end).replace(/\r$/, '');
        buffer = buffer.slice(end + 1);
        const event = process(line);
        if (event !== null) yield event;
      }
      if (buffer.length > 1_000_000) throw new Error('Evento demasiado grande.');
      if (done) break;
    }
    if (buffer) { const e = process(buffer.replace(/\r$/, '')); if (e !== null) yield e; }
    if (data.length) yield data.join('\n');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

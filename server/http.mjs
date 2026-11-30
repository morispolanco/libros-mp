export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function json(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
}

export function authorize(req) {
  // No se usa una clave del propietario: cada lector aporta la suya.
  const match = String(req.headers.authorization ?? '').match(/^Bearer ([^\s]+)$/u);
  if (!match || match[1].length < 16 || match[1].length > 512) throw new HttpError(401, 'Introduzca una clave válida de OpenRouter en Conexión.');
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  if (origin) {
    let originHost;
    try { originHost = new URL(origin).host; } catch { throw new HttpError(403, 'Origen de solicitud inválido.'); }
    if (originHost !== host) throw new HttpError(403, 'La solicitud debe proceder de esta aplicación.');
  }
  return match[1];
}

export async function readBody(req, limit = 2000000) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Se requiere JSON.');
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'El proyecto supera el tamaño admitido por solicitud.');
  // Vercel puede entregar el JSON ya analizado; el servidor local entrega bytes.
  if (req.body !== undefined) {
    if (Buffer.byteLength(typeof req.body === 'string' ? req.body : JSON.stringify(req.body)) > limit) throw new HttpError(413, 'Solicitud demasiado grande.');
    try { return typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
    catch { throw new HttpError(400, 'JSON inválido.'); }
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Solicitud demasiado grande.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400, 'JSON inválido.'); }
}

export function publicError(error) {
  if (error instanceof HttpError) return error.message;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'La solicitud se interrumpió. La última sección guardada se conserva; puede reanudar.';
  return 'No se pudo completar la solicitud. Revise la conexión y reanude desde la última sección guardada.';
}

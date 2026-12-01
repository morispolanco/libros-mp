import { authorize, readBody, json, publicError, HttpError } from '../server/http.mjs';
import { validatePayload } from '../server/validation.mjs';
import { buildMessages, tokenLimit } from '../server/prompts.mjs';
import { submitBatch, readBatch } from '../server/batch.mjs';
import { isBatchModel, validRequestId } from '../public/js/models.mjs';

export default async function handler(req,res) {
  if (req.method !== 'POST') {res.setHeader('Allow','POST');return json(res,405,{error:'Método no permitido.'});}
  let submitting = false;
  try {
    const apiKey = authorize(req), raw = await readBody(req);
    if (!raw || typeof raw !== 'object') throw new HttpError(400,'Solicitud de lote inválida.');
    const signal = AbortSignal.timeout(25000);
    if (!validRequestId(raw.requestId)) throw new HttpError(400,'Identificador de operación inválido.');
    if (raw.operation === 'status') return json(res,200,await readBatch({apiKey,id:raw.id,requestId:raw.requestId,signal}));
    if (raw.operation !== 'submit') throw new HttpError(400,'Operación de lote desconocida.');
    const payload = validatePayload(raw.payload);
    if (!isBatchModel(payload.project.model)) throw new HttpError(400,'Seleccione un modelo por lotes.');
    submitting = true;
    const batch = await submitBatch({apiKey,model:payload.project.model,messages:buildMessages(payload),
      maxTokens:tokenLimit(payload.action,payload.detail),requestId:raw.requestId,signal});
    return json(res,200,batch);
  } catch(error) {
    // Nunca reintentar automáticamente una creación cuyo resultado sea incierto.
    return json(res,error.status ?? 502,{error:publicError(error),definitive:!submitting || error.definitive === true});
  }
}

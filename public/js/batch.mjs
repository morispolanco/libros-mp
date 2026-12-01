import { isBatchModel, validBatchId } from './models.mjs';

export async function batchFingerprint(payload, {legacyOutline = false} = {}) {
  const context = {...payload.project};
  // Las descripciones generadas en capítulos posteriores no invalidan un
  // lote de un capítulo que el usuario dejó pendiente para retomarlo después.
  if (Number.isInteger(payload.detail?.chapterIndex)) context.chapterDescriptions = context.chapterDescriptions?.slice(0,payload.detail.chapterIndex+1);
  const normalized = {...payload,project:context};
  if (legacyOutline) {
    normalized.detail = {...payload.detail}; delete normalized.detail.sectionPlan;
  }
  const bytes = new TextEncoder().encode(JSON.stringify(normalized));
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2,'0')).join('');
}
export function acknowledgeBatch(project, fingerprint) {
  project.batchJobs = project.batchJobs.filter(job => job.fingerprint !== fingerprint);
}
export async function batchCompletion(payload,{project,apiKey,signal,onChange=()=>{},onUsage=()=>{},onState=()=>{},
  onReady=()=>{},onSubmit=()=>{},fetcher=fetch,pollIntervalMs=30000,maxPolls=20,timeoutMs=35000}={}) {
  if (!isBatchModel(payload.project.model)) throw new Error('Esta operación necesita un modelo por lotes.');
  const fingerprint = await batchFingerprint(payload);
  project.batchJobs ??= [];
  const save = async () => {if (await onChange() === false) throw new Error('No se pudo guardar la referencia del lote. Descargue el proyecto antes de cerrar esta pestaña.');};
  const request = async (body,requestSignal) => {
    const combined = requestSignal ? AbortSignal.any([requestSignal,AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    const response = await fetcher('/api/batch',{method:'POST',signal:combined,
      headers:{'Content-Type':'application/json',Authorization:`Bearer ${apiKey}`},body:JSON.stringify(body)});
    const data = await response.json();
    if (!response.ok) {const error = new Error(data.error || 'No se pudo consultar el lote.');error.status=response.status;error.definitive=data.definitive === true;throw error;}
    return data;
  };
  signal?.throwIfAborted();
  let job = project.batchJobs.find(j => j.fingerprint === fingerprint);
  if (!job && payload.detail?.sectionPlan !== undefined && project.batchJobs.length) {
    const legacy = await batchFingerprint(payload,{legacyOutline:true});
    job = project.batchJobs.find(j => j.fingerprint === legacy);
  }
  if (!job) {
    if (project.batchJobs.length >= 64) throw new Error('Hay demasiadas referencias de lotes guardadas. Revise o descarte las que ya no necesite.');
    job = {fingerprint,id:'',requestId:`arje-${crypto.randomUUID()}`,model:payload.project.model,action:payload.action,
      chapterIndex:payload.detail?.chapterIndex ?? null,blockIndex:payload.detail?.blockIndex ?? null,
      createdAt:new Date().toISOString(),state:'submitting',usageRecorded:false};
    project.batchJobs.push(job);
    try {await save();} catch(error) {acknowledgeBatch(project,fingerprint);throw error;}
    onSubmit();
    try {
      // Terminar de recibir el ID aunque el usuario pause mientras se envía.
      // Al recargar durante el envío queda una referencia incierta: no reenviar.
      const data = await request({operation:'submit',requestId:job.requestId,payload});
      if (!validBatchId(data.id)) throw new Error('No se recibió el identificador del lote. Revise sus lotes en OpenRouter.');
      job.id=data.id;job.state='queued';await save();
    } catch(error) {
      if (error.definitive) acknowledgeBatch(project,fingerprint);else job.state='unknown';
      await save();throw error;
    }
  }
  if (!job.id) throw new Error('El envío anterior quedó sin confirmar. Vincule el identificador de OpenRouter en «Lotes guardados» o descarte su referencia después de comprobarlo. No se ha enviado otra solicitud.');
  let transient = 0;
  for (let poll=0;poll<maxPolls;poll++) {
    signal?.throwIfAborted();
    let data;
    try {data=await request({operation:'status',id:job.id,requestId:job.requestId},signal);transient=0;}
    catch(error) {
      signal?.throwIfAborted();
      if (![404,408,429,502,503,504].includes(error.status) || ++transient > 3) throw error;
      data={status:'pending'};
    }
    if (data.usage && !job.usageRecorded) {job.usageRecorded=true;onUsage(data.usage);await save();}
    if (data.error) {
      if (data.terminal) {acknowledgeBatch(project,job.fingerprint);await save();}
      throw new Error(data.error);
    }
    if (data.status === 'completed' && typeof data.text === 'string' && data.text.trim()) {
      signal?.throwIfAborted();onReady(job.fingerprint);return data.text;
    }
    onState({id:job.id,status:data.status,poll:poll+1});
    if (poll+1<maxPolls) await new Promise((resolve,reject) => {
      const done=()=>{signal?.removeEventListener('abort',abort);resolve();};
      const timer=setTimeout(done,pollIntervalMs);
      const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal.reason);};
      signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    });
  }
  const error=new Error('El lote sigue pendiente. La consulta se pausó tras diez minutos; Reanudar consultará el mismo lote sin volver a enviarlo. También puede pasar al siguiente capítulo.');
  error.name='BatchPendingError';throw error;
}

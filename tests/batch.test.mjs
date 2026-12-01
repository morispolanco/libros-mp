import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import batchHandler from '../api/batch.js';
import { submitBatch, readBatch, batchResult } from '../server/batch.mjs';
import { requestCompletion, normalizeCompletion } from '../server/openrouter.mjs';
import { batchCompletion, batchFingerprint, acknowledgeBatch } from '../public/js/batch.mjs';
import { DEEPSEEK_FLASH_MODEL, CLAUDE_BATCH_MODEL } from '../public/js/models.mjs';
import { newProject, importProject, projectJSON, isBookComplete, countWords } from '../public/js/domain.mjs';
import { requestProject, runBook } from '../public/js/engine.mjs';

const words = n => Array(n).fill('criterio').join(' ');
const section = i => `### Pregunta ${i+1}\n\n${words(78)}.`;
const messages = [{role:'user',content:'Redacte una sección en español.'}];
function project() {
  const p = newProject('Manual de claridad, precisión y respeto por las fuentes. '.repeat(5));
  p.title='Un criterio compartido';p.model=CLAUDE_BATCH_MODEL;
  p.tocText=Array.from({length:10},(_,i)=>`Pregunta ${i+1}`).join('\n');
  return p;
}
const payload = (p,action='plan',detail={}) => ({action,project:requestProject(p),detail});
const json = (data,status=200) => Response.json(data,{status});
const completed = (text='Una respuesta completa.') => json({id:'batch_test',status:'completed',terminal:true,text,
  usage:{promptTokens:100,completionTokens:20,cost:0.001}});
const options = (p,fetcher,extra={}) => ({project:p,apiKey:'clave-local-de-prueba-no-real',fetcher,pollIntervalMs:0,maxPolls:2,...extra});

// Verificar el identificador solicitado y su perfil de generación, sin llamadas de pago.
test('DeepSeek conserva el identificador exacto y devuelve solo su texto público', async()=>{
  let captured;
  const stream=await requestCompletion({apiKey:'clave-prueba',model:DEEPSEEK_FLASH_MODEL,messages,maxTokens:8000,
    fetcher:async(url,init)=>{
      assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');captured=JSON.parse(init.body);
      return new Response('data: {"choices":[{"delta":{"reasoning":"Interno","content":"Una sección."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }});
  const out=[];for await(const e of normalizeCompletion(stream))out.push(e);
  assert.equal(captured.model,DEEPSEEK_FLASH_MODEL);assert.equal(captured.reasoning.enabled,false);
  assert.equal(captured.reasoning.exclude,true);assert.equal(captured.max_tokens,8000);
  assert.ok(!JSON.stringify(out).includes('Interno'));
});

test('Sonnet batch usa la API de lotes, el modelo base y razonamiento bajo sin streaming',async()=>{
  let captured;
  const batch=await submitBatch({apiKey:'clave-prueba',model:CLAUDE_BATCH_MODEL,messages,maxTokens:700,requestId:'arje-prueba',
    fetcher:async(url,init)=>{
      assert.equal(url,'https://openrouter.ai/api/v1/batches');assert.equal(init.method,'POST');
      captured=JSON.parse(init.body);return json({id:'batch_test',status:'queued'});
    }});
  assert.equal(batch.id,'batch_test');assert.equal(captured.model,'anthropic/claude-sonnet-5.5');
  assert.equal(captured.endpoint,'/v1/chat/completions');assert.equal(captured.completion_window,'24h');
  assert.ok(Object.keys(captured).indexOf('requests')>Object.keys(captured).indexOf('model'));
  const body=captured.requests[0].body;
  assert.equal(captured.requests[0].custom_id,'arje-prueba');assert.deepEqual(body.messages,messages);
  assert.equal(body.model,'anthropic/claude-sonnet-5.5');assert.equal(body.reasoning.effort,'low');
  assert.equal(body.reasoning.exclude,true);assert.ok(body.max_tokens>=8192);
  assert.equal(body.temperature,undefined);assert.equal(body.stream,undefined);assert.equal(body.stream_options,undefined);
  let calls=0;
  await assert.rejects(requestCompletion({apiKey:'clave-prueba',model:CLAUDE_BATCH_MODEL,messages,maxTokens:8000,fetcher:async()=>{calls++;}}),/API de lotes/);
  assert.equal(calls,0);
});

test('el lote empareja custom_id y no incorpora razonamiento, resultados ajenos ni respuestas cortadas',()=>{
  const body={choices:[{finish_reason:'stop',message:{content:'Texto correcto.',reasoning:'Privado'}}],usage:{prompt_tokens:20,completion_tokens:7,cost:0.002}};
  const data={status:'completed',results:[{custom_id:'otro',response:{body:{choices:[{message:{content:'Texto ajeno'}}]}}},
    {custom_id:'arje-prueba',response:{status_code:200,body}}]};
  const result=batchResult(data,{id:'batch_test',requestId:'arje-prueba'});
  assert.equal(result.text,'Texto correcto.');assert.deepEqual(result.usage,{promptTokens:20,completionTokens:7,cost:0.002});
  assert.ok(!JSON.stringify(result).includes('Privado'));assert.ok(!JSON.stringify(result).includes('ajeno'));
  body.choices[0].finish_reason='length';
  const truncated=batchResult(data,{id:'batch_test',requestId:'arje-prueba'});
  assert.equal(truncated.text,undefined);assert.equal(truncated.terminal,true);assert.match(truncated.error,/incompleta/);
  const wrong=batchResult(data,{id:'batch_test',requestId:'arje-otro'});
  assert.equal(wrong.text,undefined);assert.equal(wrong.terminal,false);
});

test('errores de lote se clasifican sin reproducir claves ni contenido del proveedor',()=>{
  const result=batchResult({status:'completed',results:[{custom_id:'arje-prueba',error:{message:'Unsupported temperature; clave-privada y manuscrito privado'}}]},
    {id:'batch_test',requestId:'arje-prueba'});
  assert.equal(result.terminal,true);assert.equal(result.text,undefined);assert.match(result.error,/temperature/);
  assert.ok(!result.error.includes('clave-privada'));assert.ok(!result.error.includes('manuscrito privado'));
  for(const status of ['failed','expired','cancelled'])assert.equal(batchResult({status},{id:'batch_test',requestId:'arje-prueba'}).terminal,true);
});

test('las consultas usan el destino fijo y rechazan identificadores de rutas o URLs',async()=>{
  let calls=0;
  for(const id of ['https://example.com/lote','batch_../otra','../batch_test']){
    await assert.rejects(readBatch({apiKey:'clave',id,requestId:'arje-prueba',fetcher:async()=>{calls++;}}),/inválido/);
  }
  assert.equal(calls,0);
  const result=await readBatch({apiKey:'clave',id:'batch-123-Abc',requestId:'arje-prueba',fetcher:async(url,init)=>{
    assert.equal(url,'https://openrouter.ai/api/v1/batches/batch-123-Abc');assert.equal(init.headers.Authorization,'Bearer clave');
    return json({id:'batch-123-Abc',status:'in_progress'});
  }});
  assert.equal(result.status,'in_progress');
});

test('pausar la consulta y abrir la copia JSON recupera el mismo lote sin duplicar envío ni coste',async()=>{
  const p=project();let submits=0,reads=0,usage=0,ready;
  const fetcher=async(_,init)=>{
    const body=JSON.parse(init.body);
    if(body.operation==='submit'){submits++;return json({id:'batch_test',status:'queued'});}
    reads++;return json({id:'batch_test',status:'in_progress'});
  };
  await assert.rejects(batchCompletion(payload(p),options(p,fetcher)),{name:'BatchPendingError'});
  assert.equal(submits,1);assert.equal(reads,2);assert.equal(p.batchJobs.length,1);
  const copy=importProject(JSON.parse(projectJSON(p)));
  const resume=async(_,init)=>{assert.equal(JSON.parse(init.body).operation,'status');return completed();};
  const settings=options(copy,resume,{onUsage:()=>{usage++;},onReady:key=>{ready=key;}});
  assert.equal(await batchCompletion(payload(copy),settings),'Una respuesta completa.');
  // Simular una pausa entre recibir el resultado y aceptar el texto: volver a
  // leerlo no cobra de nuevo ni vuelve a sumar su uso comunicado.
  assert.equal(await batchCompletion(payload(copy),settings),'Una respuesta completa.');
  assert.equal(usage,1);assert.equal(copy.batchJobs.length,1);assert.equal(submits,1);
  acknowledgeBatch(copy,ready);assert.equal(copy.batchJobs.length,0);
});

test('pausar durante el envío conserva el identificador recibido antes de interrumpir',async()=>{
  const p=project(),controller=new AbortController();let submits=0;
  await assert.rejects(batchCompletion(payload(p),options(p,async(_,init)=>{
    assert.equal(JSON.parse(init.body).operation,'submit');submits++;controller.abort();return json({id:'batch_test'});
  },{signal:controller.signal})),{name:'AbortError'});
  assert.equal(p.batchJobs[0].id,'batch_test');assert.equal(submits,1);
  await batchCompletion(payload(p),options(p,async(_,init)=>{
    assert.equal(JSON.parse(init.body).operation,'status');return completed();
  }));
  assert.equal(submits,1);
});

test('un envío incierto no se repite; permite vincular después el identificador del lote',async()=>{
  const p=project();let calls=0;
  const lost=async()=>{calls++;throw new TypeError('Red interrumpida');};
  await assert.rejects(batchCompletion(payload(p),options(p,lost)),/interrumpida/);
  assert.equal(p.batchJobs[0].state,'unknown');assert.equal(p.batchJobs[0].id,'');
  await assert.rejects(batchCompletion(payload(p),options(p,lost)),/No se ha enviado otra solicitud/);
  assert.equal(calls,1);
  p.batchJobs[0].id='batch_recuperado';p.batchJobs[0].state='queued';
  const text=await batchCompletion(payload(p),options(p,async(_,init)=>{
    assert.equal(JSON.parse(init.body).id,'batch_recuperado');return completed();
  }));
  assert.equal(text,'Una respuesta completa.');
});

test('un rechazo definitivo permite reintentar, y un fallo de guardado no envía solicitudes',async()=>{
  const p=project();let calls=0;
  await assert.rejects(batchCompletion(payload(p),options(p,async()=>{
    calls++;return json({error:'Saldo insuficiente',definitive:true},402);
  })),/Saldo/);
  assert.equal(calls,1);assert.equal(p.batchJobs.length,0);
  await assert.rejects(batchCompletion(payload(p),options(p,async()=>{calls++;},{onChange:()=>false})),/No se pudo guardar/);
  assert.equal(calls,1);assert.equal(p.batchJobs.length,0);
});

test('retomar un capítulo ignora cambios en las descripciones generadas en capítulos posteriores',async()=>{
  const p=project();const d={chapterIndex:0,blockIndex:0,chapterText:'',memories:''};
  const first=await batchFingerprint(payload(p,'draft',d));
  p.chapterDescriptions[9]='Descripción creada mientras este capítulo estaba pendiente.';
  assert.equal(await batchFingerprint(payload(p,'draft',d)),first);
  p.chapterDescriptions[0]='Nuevo enfoque solicitado por el autor.';
  assert.notEqual(await batchFingerprint(payload(p,'draft',d)),first);
});

test('las referencias de lote se validan y se guardan sin claves ni campos extraños',async()=>{
  const p=project();
  await assert.rejects(batchCompletion(payload(p),options(p,async(_,init)=>JSON.parse(init.body).operation==='submit'
    ?json({id:'batch_test'}):json({status:'in_progress'}),{maxPolls:1})),{name:'BatchPendingError'});
  p.apiKey='clave-privada';p.batchJobs[0].apiKey='clave-privada';p.batchJobs[0].extra='privado';
  const encoded=projectJSON(p);assert.ok(!encoded.includes('clave-privada'));assert.ok(!encoded.includes('"extra"'));
  const restored=importProject(JSON.parse(encoded));assert.equal(restored.batchJobs[0].id,'batch_test');assert.equal(restored.model,CLAUDE_BATCH_MODEL);
  restored.batchJobs[0].id='../../x';assert.throws(()=>importProject(restored),/Referencia de lote inválida/);
  const old=project();delete old.batchJobs;assert.deepEqual(importProject(old).batchJobs,[]);
  const deep=project();deep.model=DEEPSEEK_FLASH_MODEL;assert.equal(importProject(deep).model,DEEPSEEK_FLASH_MODEL);
});

test('un error transitorio de consulta no crea otro lote y un fallo terminal conserva el texto aceptado',async()=>{
  const p=project();let submits=0,reads=0;
  const text=await batchCompletion(payload(p),options(p,async(_,init)=>{
    const body=JSON.parse(init.body);
    if(body.operation==='submit'){submits++;return json({id:'batch_test'});}
    reads++;return reads===1?json({error:'Aún no visible'},404):completed();
  },{maxPolls:3}));
  assert.equal(text,'Una respuesta completa.');assert.equal(submits,1);assert.equal(reads,2);
  const other=project();other.plan='Plan aceptado.';
  await assert.rejects(batchCompletion(payload(other,'draft',{chapterIndex:0,blockIndex:0}),options(other,async(_,init)=>
    JSON.parse(init.body).operation==='submit'?json({id:'batch_test'}):json({status:'failed',terminal:true,error:'Lote fallido.'})
  )),/fallido/);
  assert.equal(other.plan,'Plan aceptado.');assert.equal(other.batchJobs.length,0);
});

test('API por lotes comprueba clave, origen, modelo y operación sin exponer datos privados',async t=>{
  const originalFetch=globalThis.fetch,server=createServer(batchHandler);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{globalThis.fetch=originalFetch;server.closeAllConnections();server.close();});
  const base=`http://127.0.0.1:${server.address().port}`,key='clave-local-de-prueba-no-real';let calls=[];
  globalThis.fetch=async(url,init)=>{
    calls.push({url,init});
    if(init.method==='POST')return json({id:'batch_test',status:'queued'});
    return json({status:'completed',private_key:key,results:[{custom_id:'arje-prueba',response:{status_code:200,
      body:{choices:[{finish_reason:'stop',message:{content:'Una sección completa.',reasoning:'Interno privado'}}],usage:{prompt_tokens:10,completion_tokens:5,cost:0.01}}}}]});
  };
  const post=(body,extra={})=>originalFetch(base,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
  assert.equal((await originalFetch(base)).status,405);
  assert.equal((await originalFetch(base,{method:'POST'})).status,401);
  assert.equal((await post(null)).status,400);
  assert.equal((await post({operation:'status',requestId:'arje-prueba',id:'batch_test'},{Origin:'https://otro.example'})).status,403);
  const p=project();p.model='openai/gpt-5.4-mini';
  assert.equal((await post({operation:'submit',requestId:'arje-prueba',payload:payload(p)})).status,400);assert.equal(calls.length,0);
  p.model=CLAUDE_BATCH_MODEL;
  const created=await post({operation:'submit',requestId:'arje-prueba',payload:payload(p)});
  assert.equal(created.status,200);assert.equal((await created.json()).id,'batch_test');
  const checked=await post({operation:'status',requestId:'arje-prueba',id:'batch_test'}),result=await checked.json();
  assert.equal(result.text,'Una sección completa.');assert.equal(result.usage.cost,0.01);
  assert.ok(!JSON.stringify(result).includes(key));assert.ok(!JSON.stringify(result).includes('Interno privado'));
  assert.equal(calls.length,2);assert.equal(calls[0].url,'https://openrouter.ai/api/v1/batches');
  assert.equal(calls[1].url,'https://openrouter.ai/api/v1/batches/batch_test');
});

test('un libro completo por lotes acepta cada operación antes de enviar la siguiente y guarda su continuidad',async()=>{
  const p=project();p.sources='Ana López. Libro de prueba. Editorial de Prueba. 2026.';
  const remote=new Map();let submits=0,ready=null,usage=0;
  const fetcher=async(_,init)=>{
    const data=JSON.parse(init.body);
    if(data.operation==='submit'){
      assert.equal(p.batchJobs.length,1);assert.equal(data.payload.project.model,CLAUDE_BATCH_MODEL);
      const id=`batch_${++submits}`;remote.set(id,data.payload);return json({id,status:'queued'});
    }
    const d=remote.get(data.id);let text;
    if(d.action==='plan')text='Plan editorial de los diez capítulos.';
    else if(d.action==='outline')text=JSON.stringify({sections:Array.from({length:4},(_,i)=>({title:`Pregunta ${i+1}`,purpose:'Aportación prevista.'}))});
    else if(d.action==='draft')text=section(d.detail.blockIndex);
    else if(d.action==='review')text=d.detail.block;
    else if(d.action==='prologue')text=words(800);
    else if(d.action==='bibliography')text='López, Ana. *Libro de prueba*. Editorial de Prueba, 2026.';
    else text='El capítulo examina un criterio de decisión y sus límites.\n\nContinuidad para el siguiente capítulo.';
    return completed(text);
  };
  await runBook(p,{complete:d=>batchCompletion(d,options(p,fetcher,{onReady:f=>{ready=f;},onUsage:()=>{usage++;}})),
    checkpoint:()=>{if(ready){acknowledgeBatch(p,ready);ready=null;}assert.doesNotThrow(()=>projectJSON(p));}});
  assert.equal(submits,103);assert.equal(usage,103);assert.equal(p.batchJobs.length,0);assert.equal(isBookComplete(p),true);
  assert.ok(p.chapters.every(c=>countWords(c.text)===320));assert.equal(countWords(p.prologue.text),800);
});

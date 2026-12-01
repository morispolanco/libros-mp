import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, initializeChapters, importProject, projectJSON, isComplete, isBookComplete, skipChapter } from '../public/js/domain.mjs';
import { runBook, requestProject } from '../public/js/engine.mjs';
import { normalizeSectionPlan, parseSectionPlan, existingSectionPlan } from '../public/js/outline.mjs';
import { sectionCount } from '../public/js/editorial.mjs';
import { buildMessages } from '../server/prompts.mjs';
import { validatePayload } from '../server/validation.mjs';
import { plainBook, createDocx } from '../public/js/exports.mjs';
import { batchCompletion, batchFingerprint, acknowledgeBatch } from '../public/js/batch.mjs';
import { CLAUDE_BATCH_MODEL } from '../public/js/models.mjs';

const words = n => Array(n).fill('criterio').join(' ');
const outline = n => Array.from({length:n},(_,i)=>({title:`Tema ${i+1}`,purpose:`Desarrollar la aportación ${i+1} sin repeticiones.`}));
const section = title => `### ${title}\n\n${words(78)}.`;
function project() {
  const p=newProject('Manual de claridad, precisión y respeto a las fuentes. '.repeat(5));
  p.title='La estructura del criterio';p.tocText=Array.from({length:10},(_,i)=>`Pregunta ${i+1}`).join('\n');
  p.sources='Ana López. Libro de prueba. Editorial de Prueba, 2026.';
  return p;
}
async function mock(d,sizes=Array(10).fill(3)) {
  if(d.action==='plan')return 'Plan editorial con la aportación exclusiva de cada capítulo.';
  if(d.action==='outline')return JSON.stringify({sections:outline(sizes[d.detail.chapterIndex])});
  if(d.action==='draft')return section(d.detail.sectionPlan[d.detail.blockIndex].title);
  if(d.action==='review')return d.detail.block;
  if(d.action==='prologue')return words(800);
  if(d.action==='bibliography')return 'López, Ana. *Libro de prueba*. Editorial de Prueba, 2026.';
  return 'El capítulo desarrolla un criterio de decisión y sus límites.\n\nSe conservan la tesis, el ejemplo y la cuestión del capítulo siguiente.';
}

test('cada capítulo usa la cantidad que decide la IA, incluida una sola sección y más de cinco',async()=>{
  const p=project(),sizes=[1,2,3,6,7,9,2,5,8,1],calls=[];
  await runBook(p,{complete:async d=>{
    calls.push(d);const input=validatePayload(d);const messages=buildMessages(input);
    assert.match(messages[0].content,/La IA determina libremente/);
    assert.ok(!/máximo de cinco secciones|máximo absoluto de 5|cuatro secciones/iu.test(messages[0].content));
    return mock(d,sizes);
  }});
  assert.deepEqual(p.chapters.map(c=>c.sectionPlan.length),sizes);
  assert.deepEqual(p.chapters.map(c=>c.blocks.length),sizes);
  assert.deepEqual(p.chapters.map(c=>sectionCount(c.text)),sizes);
  const total=sizes.reduce((a,b)=>a+b,0);
  assert.equal(calls.filter(d=>d.action==='outline').length,10);
  assert.equal(calls.filter(d=>d.action==='draft').length,total);
  assert.equal(calls.filter(d=>d.action==='review').length,total);
  assert.equal(calls.length,23+total*2);assert.equal(isBookComplete(p),true);
  assert.ok(p.chapters.every(isComplete));
  const copy=importProject(JSON.parse(projectJSON(p)));
  assert.deepEqual(copy.chapters.map(c=>c.sectionPlan.length),sizes);
  assert.deepEqual(copy.chapters.map(c=>c.text),p.chapters.map(c=>c.text));
  assert.equal((plainBook(copy,true).match(/^### /gm)||[]).length,total);
  const docx=new TextDecoder().decode(createDocx(copy));
  assert.equal((docx.match(/w:pStyle w:val="Heading3"/g)||[]).length,total);
});

test('la séptima sección interrumpida se reanuda sin repetir el esquema ni perder las seis guardadas',async()=>{
  const p=project();initializeChapters(p);p.plan='Plan ya aceptado.';
  for(const c of p.chapters.slice(1))skipChapter(p,c.index);
  await assert.rejects(runBook(p,{complete:async d=>{
    if(d.action==='draft'&&d.detail.blockIndex===6)throw new Error('Interrupción de prueba');
    return mock(d,Array(10).fill(8));
  }}),/Interrupción/);
  assert.equal(p.chapters[0].blocks.length,6);assert.equal(p.chapters[0].sectionPlan.length,8);
  const accepted=p.chapters[0].text,copy=importProject(JSON.parse(projectJSON(p))),calls=[];
  await runBook(copy,{complete:async d=>{calls.push(d);return mock(d);}});
  assert.equal(calls[0].action,'draft');assert.equal(calls[0].detail.blockIndex,6);
  assert.ok(calls.every(d=>d.action!=='outline'));
  assert.ok(copy.chapters[0].text.startsWith(accepted));assert.equal(sectionCount(copy.chapters[0].text),8);
  assert.equal(copy.chapters[0].stage,'complete');
});

test('un esquema inválido se detiene tras una respuesta y permite pasar de capítulo',async()=>{
  const p=project();let attempts=0;
  await assert.rejects(runBook(p,{complete:async d=>{
    if(d.action==='outline'){attempts++;return 'No es JSON.';}return mock(d);
  }}),/esquema de secciones válido/);
  assert.equal(attempts,1);assert.equal(p.chapters[0].stage,'outline');assert.equal(p.chapters[0].blocks.length,0);
  skipChapter(p,0);const calls=[];
  await runBook(p,{complete:async d=>{calls.push(d);return mock(d);}});
  assert.equal(calls[0].action,'outline');assert.equal(calls[0].detail.chapterIndex,1);
  assert.equal(p.chapters[0].text,'');assert.equal(p.chapters[1].stage,'complete');
});

test('un capítulo antiguo parcialmente escrito conserva sus secciones y recibe solo la estructura que falta',async()=>{
  const p=project();initializeChapters(p);p.plan='Plan antiguo: cuatro secciones y un máximo de cinco.';
  const c=p.chapters[0],original=section('Apertura existente');
  c.stage='draft';delete c.sectionPlan;c.blocks=[{draft:original}];c.text=original;
  for(const other of p.chapters.slice(1))other.skipped=true;
  const copy=importProject(p),before=copy.chapters[0].text;
  await assert.rejects(runBook(copy,{complete:async d=>d.action==='outline'
    ?JSON.stringify({sections:[{title:'Otro comienzo',purpose:''}]}) :mock(d)}),/títulos de las secciones ya escritas/);
  assert.equal(copy.chapters[0].text,before);assert.deepEqual(copy.chapters[0].sectionPlan,[]);
  const plan=[{title:'Apertura existente',purpose:'Se conserva.'},{title:'Un límite nuevo',purpose:'Contrastar la idea.'},{title:'La decisión',purpose:'Resolver el capítulo.'}],calls=[];
  await runBook(copy,{complete:async d=>{
    calls.push(d);return d.action==='outline'?JSON.stringify({sections:plan}):mock(d);
  }});
  assert.equal(copy.chapters[0].blocks[0].draft,original);
  assert.deepEqual(calls.filter(d=>d.action==='draft').map(d=>d.detail.blockIndex),[1,2]);
  assert.equal(sectionCount(copy.chapters[0].text),3);assert.equal(copy.chapters[0].stage,'complete');
});

test('el cierre sigue la última sección del esquema y la cuarta no cierra un capítulo de siete',()=>{
  const p=project();
  for(const applyKdp of [true,false])for(const [count,index,closes] of [[1,0,true],[7,3,false],[7,6,true]]){
    const input=validatePayload({action:'draft',project:requestProject({...p,applyKdp}),detail:{chapterIndex:0,blockIndex:index,sectionPlan:outline(count)}});
    const messages=buildMessages(input),task=messages[1].content;
    assert.equal(task.includes('Esta es la última sección del esquema:'),closes);
    assert.ok(task.includes(`sección ${index+1} de ${count}`));
    assert.match(messages[0].content,/Toda cuota de secciones.*queda sustituida/);
  }
});

test('la API y las copias aceptan índices superiores a cinco y validan la relación con el esquema',()=>{
  const p=project(),detail={chapterIndex:0,blockIndex:8,sectionPlan:outline(9)};
  const valid=validatePayload({action:'draft',project:requestProject(p),detail});assert.equal(valid.detail.blockIndex,8);
  assert.equal(validatePayload({action:'outline',project:requestProject(p),detail:{chapterIndex:0}}).action,'outline');
  for(const index of [-1,9,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>validatePayload({action:'draft',project:requestProject(p),detail:{...detail,blockIndex:index}}),/Sección inválida/);
  p.batchJobs=[{fingerprint:'a'.repeat(64),id:'batch_test',requestId:'arje-prueba',model:CLAUDE_BATCH_MODEL,action:'draft',chapterIndex:0,blockIndex:8,
    createdAt:new Date().toISOString(),state:'queued',usageRecorded:false}];
  assert.equal(importProject(JSON.parse(projectJSON(p))).batchJobs[0].blockIndex,8);
});

test('el esquema admite JSON cercado o listas y excluye propiedades extrañas sin imponer cantidad',()=>{
  const data=outline(12);data[0].apiKey='clave-que-no-debe-guardarse';
  assert.equal(parseSectionPlan('```json\n'+JSON.stringify({sections:data})+'\n```').length,12);
  assert.deepEqual(parseSectionPlan('["Un tema","Otro tema"]'),[{title:'Un tema',purpose:''},{title:'Otro tema',purpose:''}]);
  assert.ok(!JSON.stringify(normalizeSectionPlan(data)).includes('clave-que-no-debe-guardarse'));
  for(const value of [[],{},[{title:''}],[{title:'Título\nSegundo'}]])assert.throws(()=>normalizeSectionPlan(value));
  assert.throws(()=>parseSectionPlan('Una explicación fuera del JSON.'),/esquema de secciones válido/);
});

test('un lote guardado antes de añadir esquemas se recupera sin reenviar la operación',async()=>{
  const p=project();p.model=CLAUDE_BATCH_MODEL;
  const old={action:'draft',project:requestProject(p),detail:{chapterIndex:0,chapterText:'',memories:'',blockIndex:0}};
  let submitted=0;
  await assert.rejects(batchCompletion(old,{project:p,apiKey:'clave-prueba',maxPolls:1,pollIntervalMs:0,fetcher:async(_,init)=>{
    if(JSON.parse(init.body).operation==='submit'){submitted++;return Response.json({id:'batch_test'});}
    return Response.json({status:'in_progress'});
  }}),{name:'BatchPendingError'});
  const oldFingerprint=p.batchJobs[0].fingerprint;
  const current={...old,detail:{...old.detail,sectionPlan:outline(7)}};
  assert.notEqual(await batchFingerprint(current),oldFingerprint);
  let ready;
  const text=await batchCompletion(current,{project:p,apiKey:'clave-prueba',onReady:key=>{ready=key;},fetcher:async(_,init)=>{
    assert.equal(JSON.parse(init.body).operation,'status');return Response.json({status:'completed',text:section('Tema 1')});
  }});
  assert.ok(text.includes('Tema 1'));assert.equal(submitted,1);assert.equal(ready,oldFingerprint);
  acknowledgeBatch(p,ready);assert.equal(p.batchJobs.length,0);
});

test('la estructura inferida tras editar refleja el texto actual y no antiguos bloques',()=>{
  const c={title:'Capítulo',edited:true,blocks:[{draft:section('Título antiguo')}],text:outline(8).map(s=>section(s.title)).join('\n\n')};
  assert.equal(existingSectionPlan(c).length,8);
  c.text='Un capítulo editado en prosa continua.';assert.equal(existingSectionPlan(c).length,1);
});

test('la estructura nueva se decide después de recuperar una sección ya enviada por una versión anterior',async()=>{
  const p=project();p.model=CLAUDE_BATCH_MODEL;initializeChapters(p);p.plan='Plan antiguo con cuatro secciones.';
  p.chapters[0].stage='draft';for(const c of p.chapters.slice(1))c.skipped=true;
  const oldDetail={chapterIndex:0,chapterText:'',memories:'',blockIndex:0};
  p.batchJobs=[{fingerprint:await batchFingerprint({action:'draft',project:requestProject(p),detail:oldDetail}),
    id:'batch_anterior',requestId:'arje-anterior',model:CLAUDE_BATCH_MODEL,action:'draft',chapterIndex:0,blockIndex:0,
    createdAt:new Date().toISOString(),state:'queued',usageRecorded:false}];
  const original=section('Entrada recibida'),remote=new Map(),submits=[],calls=[];let ready;
  const fetcher=async(_,init)=>{
    const data=JSON.parse(init.body);
    if(data.operation==='submit'){
      const id=`batch_nuevo_${submits.length+1}`;submits.push(data.payload);remote.set(id,data.payload);return Response.json({id});
    }
    if(data.id==='batch_anterior')return Response.json({status:'completed',text:original});
    const d=remote.get(data.id);
    if(d.action==='outline'){
      assert.ok(d.detail.chapterText.includes(original));
      return Response.json({status:'completed',text:JSON.stringify({sections:[{title:'Entrada recibida',purpose:'Se conserva.'},{title:'Resolución',purpose:'Cerrar lo que falta.'}]})});
    }
    return Response.json({status:'completed',text:await mock(d)});
  };
  await runBook(p,{complete:async d=>{
    calls.push(d);return batchCompletion(d,{project:p,apiKey:'clave-prueba',fetcher,onReady:key=>{ready=key;}});
  },checkpoint:()=>{if(ready){acknowledgeBatch(p,ready);ready=null;}assert.doesNotThrow(()=>projectJSON(p));}});
  assert.equal(calls[0].action,'draft');assert.equal(calls[1].action,'outline');
  assert.deepEqual(submits.filter(d=>d.action==='draft').map(d=>d.detail.blockIndex),[1]);
  assert.equal(p.chapters[0].blocks[0].draft,original);assert.equal(p.chapters[0].blocks.length,2);
  assert.equal(p.chapters[0].stage,'complete');assert.equal(p.batchJobs.length,0);
});

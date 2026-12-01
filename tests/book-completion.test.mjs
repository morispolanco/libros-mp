import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, initializeChapters, countWords, completeCount, isBookComplete, manuscriptWords,
  acceptablePrologueWords, skipChapter, importProject, projectJSON } from '../public/js/domain.mjs';
import { runBook, requestProject } from '../public/js/engine.mjs';
import { buildMessages, tokenLimit } from '../server/prompts.mjs';
import { generationManual, KDP_STYLE_SECTION, KDP_MARKER } from '../public/js/editorial.mjs';
import { requestCompletion, normalizeCompletion } from '../server/openrouter.mjs';
import { streamCompletion } from '../public/js/transport.mjs';
import { plainBook, createDocx } from '../public/js/exports.mjs';
import { validatePayload } from '../server/validation.mjs';

const words = n => Array(n).fill('criterio').join(' ');
const section = (n, i) => `### Criterio ${i + 1}\n\n${words(n - 2)}.`;
function project() {
  const p = newProject('Manual de estilo claro, preciso y documentado. '.repeat(6));
  p.title = 'El criterio compartido'; p.tocText = Array.from({ length: 10 }, (_, i) => `${i + 1}. Pregunta ${i + 1}`).join('\n');
  return p;
}
async function mock(data) {
  if (data.action === 'outline') return JSON.stringify({sections:Array.from({length:4},(_,i)=>({title:`Criterio ${i+1}`,purpose:'Aportación prevista de la sección.'}))});
  if (data.action === 'plan') return 'Un plan para diez capítulos.';
  if (data.action === 'draft') return section(575, data.detail.blockIndex);
  if (data.action === 'review') return data.detail.block;
  if (['adjust', 'prologue_adjust'].includes(data.action)) return words(data.detail.target);
  if (data.action === 'prologue') return words(800);
  if (data.action === 'bibliography') return 'López, Ana. *Libro de prueba*. Editorial de Prueba, 2026.';
  return 'Tesis, ejemplos y cuestiones pendientes del capítulo.';
}

test('acepta capítulos de extensiones distintas sin mínimos, máximos ni ajustes de palabras', async () => {
  assert.equal(acceptablePrologueWords(750), true); assert.equal(acceptablePrologueWords(850), true);
  const p = project(), calls = [], sizes = [60, 1301, 200, 400, 575, 630, 800, 1100, 1450, 5000];
  await runBook(p, { complete: async d => {
    calls.push(d.action); validatePayload(d);
    if (d.action === 'draft') return section(sizes[d.detail.chapterIndex], d.detail.blockIndex);
    if (d.action === 'prologue') return words(760);
    return mock(d);
  } });
  assert.equal(calls.filter(a => a.includes('adjust')).length, 0);
  assert.equal(completeCount(p), 10); assert.equal(isBookComplete(p), true);
  assert.deepEqual(p.chapters.map(c => countWords(c.text)), sizes.map(n => n * 4));
  assert.equal(manuscriptWords(p), sizes.reduce((a, b) => a + b * 4, 760));
  const copy = importProject(JSON.parse(projectJSON(p)));
  assert.deepEqual(copy.chapters.map(c => c.text), p.chapters.map(c => c.text));
});

test('pasar de capítulo conserva el borrador, continúa por el siguiente y permite retomarlo', async () => {
  const p = project();
  await assert.rejects(runBook(p, { complete: async d => {
    if (d.action === 'review' && d.detail.chapterIndex === 0) throw new Error('Fallo de prueba');
    return mock(d);
  } }), /Fallo/);
  const draft = p.chapters[0].text;
  skipChapter(p, 0); const calls = [];
  await runBook(p, { complete: async d => { calls.push(d); return mock(d); } });
  assert.equal(calls[0].detail.chapterIndex, 1); assert.equal(p.chapters[0].text, draft);
  assert.equal(completeCount(p), 9); assert.equal(isBookComplete(p), false);
  assert.ok(plainBook(p).includes('Capítulo pendiente de retomar'));
  const copy = importProject(JSON.parse(projectJSON(p))); assert.equal(copy.chapters[0].skipped, true);
  skipChapter(p, 0, false);
  await runBook(p, { complete: mock }); assert.equal(completeCount(p), 10);
  assert.equal(p.chapters[0].blocks[0].draft, draft);
});

test('los capítulos antiguos de 2500 palabras conservan su finalización y su memoria', () => {
  const p = project(); initializeChapters(p); delete p.lengthPolicyVersion;
  const c = p.chapters[0]; c.text = words(2500); c.memory = 'Memoria anterior.'; c.stage = 'complete';
  const copy = importProject(p);
  assert.equal(copy.chapters[0].text, c.text); assert.equal(copy.chapters[0].stage, 'complete');
  assert.equal(copy.chapters[0].memory, 'Memoria anterior.');
  assert.equal(copy.prologue.stage, 'pending');
});

test('desactivar KDP elimina su sección del mensaje y conserva la voz y la estructura libre', () => {
  const p = project(); p.applyKdp = false; p.manual += '\n\n' + KDP_STYLE_SECTION + '\n\n## 7. Norma\nConservar la norma.';
  assert.ok(!generationManual(p.manual, false).includes(KDP_MARKER));
  const messages = buildMessages({ action: 'draft', project: requestProject(p), detail: { chapterIndex: 0, blockIndex: 0, chapterText: '', memories: '' } });
  assert.ok(!messages[0].content.includes(KDP_MARKER)); assert.match(messages[0].content, /Conservar la norma/);
  assert.match(messages[0].content, /La IA determina libremente/);
  assert.equal(importProject(JSON.parse(projectJSON(p))).applyKdp, false);
});

test('plan, redacción y revisión piden extensión por contenido incluso con KDP activado', () => {
  for (const enabled of [true, false]) {
    const p = project(); p.applyKdp = enabled;
    for (const action of ['plan', 'outline', 'draft', 'review', 'remember']) {
      const payload = validatePayload({action, project:requestProject(p), detail:{chapterIndex:0,blockIndex:0,chapterText:section(200, 0),block:section(1500, 0),target:575}});
      const messages = buildMessages(payload);
      assert.match(messages[0].content, /no hay un mínimo, un máximo ni un objetivo editorial de palabras/);
      assert.ok(!/2300|2200|2400|575|500 a 650/u.test(messages.map(m => m.content).join('\n')));
      if (action === 'draft') assert.equal(payload.detail.target, undefined);
      if (action === 'review') assert.match(messages[1].content, /sin cuotas de palabras/);
    }
  }
  assert.ok(tokenLimit('draft', {}) > 2600);
  assert.ok(tokenLimit('review', {block:section(3000, 0)}) >= 12000);
});

test('reanudar un ajuste antiguo guarda la continuidad sin cambiar ni acortar el capítulo', async () => {
  const p = project(); initializeChapters(p); p.plan = 'Plan antiguo: capítulos de 2300 palabras y secciones de 575 palabras.';
  const c = p.chapters[0]; c.text = section(1700, 0); c.stage = 'adjust';
  for (const other of p.chapters.slice(1)) other.skipped = true;
  p.prologue = {text:words(800),stage:'complete'};
  p.bibliography = {text:'Fuentes pendientes de completar.',stage:'complete',needsSources:true};
  const copy = importProject(p), calls = [], original = c.text;
  await runBook(copy, {complete:async d => { calls.push(d); return mock(d); }});
  assert.deepEqual(calls.map(d => d.action), ['remember']);
  assert.equal(copy.chapters[0].text, original); assert.equal(copy.chapters[0].stage, 'complete');
  assert.match(buildMessages(calls[0])[0].content, /Cualquier cuota de palabras.*queda sustituida/s);
});

test('el prólogo conserva su objetivo de 800 palabras y sus tres intentos máximos', async () => {
  const p = project(); initializeChapters(p); p.plan = 'Plan preparado.';
  for (const c of p.chapters) c.skipped = true;
  let attempts = 0;
  await assert.rejects(runBook(p, {complete:async d => {
    if (d.action === 'prologue') return words(900);
    if (d.action === 'prologue_adjust') { attempts++; return d.detail.tail; }
    return mock(d);
  }}), /tres intentos/);
  assert.equal(attempts, 3); assert.equal(countWords(p.prologue.text), 900);
  assert.equal(p.prologue.stage, 'adjust');
});

test('genera prólogo y bibliografía Chicago solo con las fuentes aportadas, y las exporta', async () => {
  const p = project(); p.sources = 'Ana López. Libro de prueba. Editorial de Prueba. 2026.';
  const calls = [];
  await runBook(p, { complete: async d => { calls.push(d); return mock(d); } });
  assert.equal(countWords(p.prologue.text), 800); assert.equal(p.bibliography.needsSources, false);
  assert.equal(calls.filter(d => d.action === 'bibliography').length, 1);
  const b = calls.find(d => d.action === 'bibliography');
  const prompt = buildMessages(b)[1].content; assert.ok(prompt.includes(p.sources));
  assert.match(prompt, /no los inventes/); assert.match(prompt, /nunca las referencias del manual/);
  const md = plainBook(p, true); assert.ok(md.indexOf('## Prólogo') < md.indexOf('## Capítulo 1.'));
  assert.ok(md.includes('## Fuentes consultadas')); assert.ok(md.includes('*Libro de prueba*'));
  const zip = new TextDecoder().decode(createDocx(p));
  assert.ok(zip.includes('w:pStyle w:val="Bibliography"')); assert.ok(zip.includes('<w:i/>'));
  assert.ok(zip.includes('w:hanging="720"'));
});

test('si no hay fuentes lo indica y no pide al modelo inventar una bibliografía', async () => {
  const p = project(), calls = [];
  await runBook(p, { complete: async d => { calls.push(d.action); return mock(d); } });
  assert.equal(calls.includes('bibliography'), false); assert.equal(p.bibliography.needsSources, true);
  assert.match(p.bibliography.text, /No se han aportado fuentes/);
  assert.ok(plainBook(p).includes('BORRADOR EN CURSO'));
});

test('cada capítulo conserva su descripción, completa las vacías y las exporta sin alterar el cuerpo', async () => {
  const p = project(), calls = [];
  p.chapterDescriptions[0] = 'Descripción del autor para el primer capítulo.';
  const brief = 'Este capítulo explica cómo construir un criterio compartido con razones contrastables y ejemplos concretos, y examina sus límites cuando los participantes discrepan sobre la evidencia disponible.';
  await runBook(p, { complete: async d => {
    calls.push(d);
    return d.action === 'remember' ? `${brief}\n\nMemoria interna: conservar el ejemplo y enlazar con el criterio del capítulo siguiente.` : mock(d);
  } });
  assert.equal(p.chapters[0].description, p.chapterDescriptions[0]);
  assert.ok(p.chapters.slice(1).every(c => c.description === brief));
  assert.deepEqual(p.chapterDescriptions, p.chapters.map(c => c.description));
  assert.ok(p.chapters.every(c => countWords(c.text) === 2300));
  assert.ok(calls.every(d => !['description', 'chapter_description'].includes(d.action)));
  const payload = validatePayload(calls[0]);
  assert.equal(payload.project.chapterDescriptions[0], p.chapters[0].description);
  assert.ok(buildMessages(payload)[1].content.includes(p.chapters[0].description));
  const copy = importProject(JSON.parse(projectJSON(p)));
  assert.deepEqual(copy.chapterDescriptions, p.chapterDescriptions);
  assert.deepEqual(copy.chapters.map(c => c.description), p.chapterDescriptions);
  for (const markdown of [false, true]) {
    const exported = plainBook(copy, markdown);
    assert.ok(exported.includes(`${copy.chapters[0].title}\n\n${copy.chapters[0].description}`));
    assert.equal(exported.split(brief).length - 1, 9);
    assert.ok(!exported.includes('Memoria interna:'));
  }
  const docx = new TextDecoder().decode(createDocx(copy));
  assert.equal((docx.match(/w:pStyle w:val="ChapterDescription"/g) || []).length, 10);
});

test('valida descripciones de capítulos y recupera archivos que aún no las tenían', () => {
  const p = project(); initializeChapters(p);
  delete p.chapterDescriptions; for (const c of p.chapters) delete c.description;
  const copy = importProject(p);
  assert.deepEqual(copy.chapterDescriptions, Array(10).fill(''));
  assert.ok(copy.chapters.every(c => c.description === ''));
  const payload = { action: 'plan', project: requestProject(copy), detail: {} };
  payload.project.chapterDescriptions = ['Una descripción.'];
  assert.throws(() => validatePayload(payload), /Descripciones de capítulos/);
  payload.project.chapterDescriptions = Array(10).fill('');
  payload.project.chapterDescriptions[0] = 'a'.repeat(1501);
  assert.throws(() => validatePayload(payload), /descripción de capítulo/);
});

test('GPT-5.4 mini usa razonamiento none y no envía temperatura', async () => {
  let body;
  const stream = await requestCompletion({ apiKey: 'clave-prueba', model: 'openai/gpt-5.4-mini', messages: [], maxTokens: 2600,
    fetcher: async (_, init) => { body = JSON.parse(init.body); return new Response('data: {"choices":[{"delta":{"content":"Una respuesta."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'); } });
  for await (const e of normalizeCompletion(stream)) void e;
  assert.equal(body.model, 'openai/gpt-5.4-mini'); assert.equal(body.reasoning.effort, 'none');
  assert.equal(body.temperature, undefined);
});

test('una solicitud que no responde termina por tiempo de espera', async () => {
  await assert.rejects(streamCompletion({}, { apiKey: 'clave-prueba', timeoutMs: 20,
    fetcher: (_, init) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response('')), 200);
      init.signal.addEventListener('abort', () => { clearTimeout(timer); reject(init.signal.reason); }, { once: true });
    })
  }), { name: 'TimeoutError' });
});

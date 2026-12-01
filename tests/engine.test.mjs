import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, countWords, completeCount, totalWords, initializeChapters } from '../public/js/domain.mjs';
import { runBook } from '../public/js/engine.mjs';
import { buildMessages } from '../server/prompts.mjs';
import { validatePayload } from '../server/validation.mjs';

const words = n => Array.from({ length: n }, (_, i) => i % 25 === 24 ? 'criterio.' : 'razón').join(' ');
const section = (n, index = 0) => `### Criterio ${index + 1}\n\n${words(n - 2)}`;
function project() {
  const p = newProject('MANUAL ÍNTEGRO DE PRUEBA. '.repeat(12)); p.title = 'El criterio';
  p.subtitle = 'Razones para revisar nuestras ideas';
  p.description = 'Una defensa del pensamiento crítico a partir de problemas cotidianos.';
  p.tocText = Array.from({ length: 10 }, (_, i) => `Capítulo ${i + 1}: Pregunta ${i + 1}`).join('\n');
  return p;
}
async function mock({ action, detail }) {
  if (action === 'prologue') return words(800);
  if (action === 'bibliography') return 'Autor, Nombre. *Obra aportada*. Editorial, 2026.';
  if (action === 'outline') return JSON.stringify({sections:Array.from({length:4},(_,i)=>({title:`Criterio ${i+1}`,purpose:'Aportación prevista de la sección.'}))});
  if (action === 'plan') return 'Plan editorial para los diez capítulos.';
  if (action === 'draft') return section(575, detail.blockIndex);
  if (action === 'review') return detail.block;
  if (action === 'adjust') return words(detail.target);
  return 'Ideas desarrolladas, ejemplos usados y asuntos pendientes para el siguiente capítulo.';
}
test('flujo completo: diez capítulos, 23 000 palabras, revisión y continuidad', async () => {
  const p = project(), calls = []; let saves = 0;
  await runBook(p, { complete: async data => {
    calls.push(data); const valid = validatePayload(data);
    const messages = buildMessages(valid);
    assert.ok(messages[0].content.includes(p.manual.trim()));
    assert.ok(messages[1].content.includes(p.description));
    assert.ok(messages[1].content.includes(p.subtitle));
    return mock(data);
  }, checkpoint: () => { saves++; } });
  assert.equal(completeCount(p), 10); assert.equal(totalWords(p), 23000);
  assert.ok(p.chapters.every(c => countWords(c.text) === 2300));
  assert.equal(calls.filter(c => c.action === 'review').length, 40);
  assert.deepEqual(calls.slice(0, 6).map(c => c.action), ['plan', 'outline', 'draft', 'review', 'draft', 'review']);
  assert.equal(calls.length, 102); assert.ok(saves > 90);
  const second = calls.find(c => c.action === 'draft' && c.detail.chapterIndex === 1);
  assert.ok(second.detail.memories.includes(p.chapters[0].memory));
});
test('la revisión adapta la extensión de cada sección sin cuotas de palabras', async () => {
  const p = project(), calls = [], lengths = [80, 1500, 400, 50];
  await runBook(p, { complete: async data => {
    calls.push(data.action);
    if (data.action === 'draft') return section(300, data.detail.blockIndex);
    if (data.action === 'review') return section(lengths[data.detail.blockIndex], data.detail.blockIndex);
    return mock(data);
  } });
  assert.equal(completeCount(p), 10);
  assert.ok(p.chapters.every(c => countWords(c.text) === 2030));
  assert.ok(!calls.includes('adjust'));
});
test('reanuda el bloque interrumpido sin regenerar el plan ni duplicar texto', async () => {
  const p = project();
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'draft' && data.detail.blockIndex === 1) throw new DOMException('Interrupción de prueba', 'AbortError');
    return mock(data);
  } }), /Interrupción/);
  assert.equal(p.chapters[0].blocks.length, 1); assert.equal(countWords(p.chapters[0].text), 575);
  const resumed = [];
  await runBook(p, { complete: async data => { resumed.push(data); return mock(data); } });
  assert.equal(resumed[0].action, 'draft'); assert.equal(resumed[0].detail.blockIndex, 1);
  assert.equal(completeCount(p), 10); assert.equal(totalWords(p), 23000);
});
test('un capítulo breve continúa sin ampliaciones automáticas ni intentos de ajuste', async () => {
  const p = project(), calls = [];
  await runBook(p, { complete: async data => {
    calls.push(data);
    if (data.action === 'draft') return section(60, data.detail.blockIndex);
    return mock(data);
  } });
  assert.equal(completeCount(p), 10);
  assert.ok(p.chapters.every(c => countWords(c.text) === 240));
  assert.equal(calls.filter(d => d.action === 'draft').length, 40);
  assert.ok(calls.every(d => d.action !== 'adjust' && d.detail.blockIndex !== 4));
});
test('una interrupción al resumir conserva las 2300 palabras y solo repite la memoria', async () => {
  const p = project();
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'remember') throw new Error('Fallo de conexión de prueba');
    return mock(data);
  } }), /Fallo/);
  assert.equal(p.chapters[0].stage, 'remember'); assert.equal(countWords(p.chapters[0].text), 2300);
  let first;
  await runBook(p, { complete: async data => { first ??= data.action; return mock(data); } });
  assert.equal(first, 'remember'); assert.equal(totalWords(p), 23000);
});
test('valida parámetros y rechaza operaciones y extensiones ajenas al flujo', () => {
  assert.throws(() => validatePayload({ action: 'arbitrary' }), /desconocida/);
  const p = project();
  const input = { action: 'prologue_adjust', project: { ...p, toc: p.tocText.split('\n') }, detail: { chapterIndex: 0, target: 50000 } };
  assert.throws(() => validatePayload(input), /Extensión/);
  input.detail.target = 80; assert.doesNotThrow(() => validatePayload(input));
  input.action = 'adjust'; assert.throws(() => validatePayload(input), /desconocida/);
});
test('recupera una quinta sección pendiente de una versión anterior sin cambiar su longitud', async () => {
  const p = project(); initializeChapters(p); p.plan = 'Plan editorial anterior.';
  const c = p.chapters[0];
  c.blocks = Array.from({length:4}, (_, i) => ({draft:section(400, i), reviewed:section(400, i)}));
  c.reviewIndex = 4; c.text = c.blocks.map(b => b.reviewed).join('\n\n'); c.stage = 'adjust';
  c.pendingExpansion = section(1300, 4);
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'review' && data.detail.blockIndex === 4) throw new Error('Ampliación interrumpida');
    return mock(data);
  } }), /Ampliación/);
  assert.equal(countWords(c.pendingExpansion), 1300);
  const calls = [];
  await runBook(p, { complete: async data => { calls.push(data); return mock(data); } });
  assert.equal(calls[0].action, 'review'); assert.equal(calls[0].detail.blockIndex, 4);
  assert.equal(countWords(c.text), 2900); assert.equal(c.pendingExpansion, '');
  assert.equal(completeCount(p), 10);
  assert.ok(calls.every(d => d.action !== 'adjust'));
});

test('rechaza una respuesta que entrega varias secciones y conserva las ya aceptadas', async () => {
  const p = project();
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'draft' && data.detail.blockIndex === 1) return section(300, 1) + '\n\n' + section(300, 2);
    return mock(data);
  } }), /una sola sección/);
  assert.equal(p.chapters[0].blocks.length, 1); assert.equal(p.chapters[0].reviewIndex, 1);
  const calls = [];
  await runBook(p, { complete: async data => { calls.push(data); return mock(data); } });
  assert.equal(calls[0].action, 'draft'); assert.equal(calls[0].detail.blockIndex, 1);
  assert.equal(totalWords(p), 23000);
});

test('conserva y completa un capítulo con seis secciones introducidas al editar', async () => {
  const p = project(); initializeChapters(p); p.plan = 'Plan existente.';
  const text = Array.from({ length: 6 }, (_, i) => `### Criterio ${i + 1}`).join('\n\n') + '\n\n' + words(2288);
  p.chapters[0].text = text; p.chapters[0].stage = 'remember'; const calls = [];
  await runBook(p, { complete: async data => { calls.push(data); return mock(data); } });
  assert.equal(calls[0].action, 'remember'); assert.equal(completeCount(p), 10);
  assert.equal(p.chapters[0].text, text); assert.equal(p.chapters[0].sectionPlan.length, 6);
});

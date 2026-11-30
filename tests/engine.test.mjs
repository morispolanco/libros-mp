import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, countWords, completeCount, totalWords } from '../public/js/domain.mjs';
import { runBook } from '../public/js/engine.mjs';
import { buildMessages } from '../server/prompts.mjs';
import { validatePayload } from '../server/validation.mjs';

const words = n => Array.from({ length: n }, (_, i) => i % 25 === 24 ? 'criterio.' : 'razón').join(' ');
function project() {
  const p = newProject('MANUAL ÍNTEGRO DE PRUEBA. '.repeat(12)); p.title = 'El criterio';
  p.description = 'Una defensa del pensamiento crítico a partir de problemas cotidianos.';
  p.tocText = Array.from({ length: 10 }, (_, i) => `Capítulo ${i + 1}: Pregunta ${i + 1}`).join('\n');
  return p;
}
async function mock({ action, detail }) {
  if (action === 'plan') return 'Plan editorial para los diez capítulos.';
  if (action === 'draft') return words(625);
  if (action === 'review') return detail.block;
  if (action === 'adjust') return words(detail.target);
  return 'Ideas desarrolladas, ejemplos usados y asuntos pendientes para el siguiente capítulo.';
}
test('flujo completo: diez capítulos, 25 000 palabras, revisión y continuidad', async () => {
  const p = project(), calls = []; let saves = 0;
  await runBook(p, { complete: async data => {
    calls.push(data); const valid = validatePayload(data);
    const messages = buildMessages(valid);
    assert.ok(messages[0].content.includes(p.manual.trim()));
    assert.ok(messages[1].content.includes(p.description));
    return mock(data);
  }, checkpoint: () => { saves++; } });
  assert.equal(completeCount(p), 10); assert.equal(totalWords(p), 25000);
  assert.ok(p.chapters.every(c => countWords(c.text) === 2500));
  assert.equal(calls.filter(c => c.action === 'review').length, 40);
  assert.equal(calls.length, 91); assert.ok(saves > 90);
  const second = calls.find(c => c.action === 'draft' && c.detail.chapterIndex === 1);
  assert.ok(second.detail.memories.includes(p.chapters[0].memory));
});
test('corrige el cómputo medido, conservando el prefijo, sin cortar el capítulo', async () => {
  const p = project(); let adjusted = 0;
  await runBook(p, { complete: async data => {
    if (data.action === 'draft') return words(620);
    if (data.action === 'adjust') { adjusted++; assert.equal(data.detail.target, countWords(data.detail.tail) + 20); }
    return mock(data);
  } });
  assert.equal(adjusted, 10); assert.equal(totalWords(p), 25000);
});
test('reanuda el bloque interrumpido sin regenerar el plan ni duplicar texto', async () => {
  const p = project();
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'draft' && data.detail.blockIndex === 1) throw new DOMException('Interrupción de prueba', 'AbortError');
    return mock(data);
  } }), /Interrupción/);
  assert.equal(p.chapters[0].blocks.length, 1); assert.equal(countWords(p.chapters[0].text), 625);
  const resumed = [];
  await runBook(p, { complete: async data => { resumed.push(data); return mock(data); } });
  assert.equal(resumed[0].action, 'draft'); assert.equal(resumed[0].detail.blockIndex, 1);
  assert.equal(completeCount(p), 10); assert.equal(totalWords(p), 25000);
});
test('limita los ajustes fallidos y no declara terminado un capítulo corto', async () => {
  const p = project(); let attempts = 0;
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'draft') return words(620);
    if (data.action === 'adjust') { attempts++; return data.detail.tail; }
    return mock(data);
  } }), /8 ajustes/);
  assert.equal(attempts, 8); assert.equal(completeCount(p), 0);
  assert.equal(p.chapters[0].stage, 'adjust'); assert.equal(p.chapters[1].text, '');
  await runBook(p, { complete: mock }); assert.equal(completeCount(p), 10);
});
test('una interrupción al resumir conserva las 2500 palabras y solo repite la memoria', async () => {
  const p = project();
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'remember') throw new Error('Fallo de conexión de prueba');
    return mock(data);
  } }), /Fallo/);
  assert.equal(p.chapters[0].stage, 'remember'); assert.equal(countWords(p.chapters[0].text), 2500);
  let first;
  await runBook(p, { complete: async data => { first ??= data.action; return mock(data); } });
  assert.equal(first, 'remember'); assert.equal(totalWords(p), 25000);
});
test('valida parámetros y rechaza operaciones y extensiones ajenas al flujo', () => {
  assert.throws(() => validatePayload({ action: 'arbitrary' }), /desconocida/);
  const p = project();
  const input = { action: 'adjust', project: { ...p, toc: p.tocText.split('\n') }, detail: { chapterIndex: 0, target: 50000 } };
  assert.throws(() => validatePayload(input), /Extensión/);
  input.detail.target = 80; assert.doesNotThrow(() => validatePayload(input));
});
test('conserva una ampliación aceptada si falla su revisión y no la vuelve a solicitar', async () => {
  const p = project(); let failed = false;
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'draft' && data.detail.blockIndex < 4) return words(400);
    if (data.action === 'review' && countWords(data.detail.chapterText) === 1600) { failed = true; throw new Error('Revisión interrumpida'); }
    return mock(data);
  } }), /Revisión/);
  // La primera interrupción sucede al revisar los bloques iniciales.
  assert.equal(failed, true);
  // Terminar esas revisiones y provocar ahora el fallo de la ampliación.
  await assert.rejects(runBook(p, { complete: async data => {
    if (data.action === 'review' && countWords(data.detail.block) === 625) throw new Error('Ampliación interrumpida');
    return mock(data);
  } }), /Ampliación/);
  assert.equal(countWords(p.chapters[0].pendingExpansion), 625);
  const calls = [];
  await runBook(p, { complete: async data => { calls.push(data.action); return mock(data); } });
  assert.equal(calls[0], 'review'); assert.equal(totalWords(p), 25000);
});

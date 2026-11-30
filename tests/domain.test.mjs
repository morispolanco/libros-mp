import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, parseToc, newProject, importProject, projectJSON, initializeChapters,
  adjustmentWindow, joinReplacement, editorialFlags } from '../public/js/domain.mjs';
import { createDocx, plainBook, slug } from '../public/js/exports.mjs';

export function fixture() {
  const p = newProject('Manual de estilo: claridad, precisión y honradez en las fuentes. '.repeat(5));
  p.title = 'La razón y la experiencia'; p.tocText = Array.from({ length: 10 }, (_, i) => `${i + 1}. Pregunta ${i + 1}`).join('\n');
  return p;
}
test('cuenta palabras españolas, cifras y compuestos sin contar signos aislados', () => {
  assert.equal(countWords('¿Aún así? Sí; guion, solo. ***'), 5);
  assert.equal(countWords("teórico-práctico d’Artagnan 50 % 2500"), 4);
  assert.equal(countWords('La razón —y la duda— cuestan 12,50 €.'), 8);
  assert.equal(countWords(' \n — % «» '), 0);
});
test('admite un índice numerado y exige diez títulos distintos', () => {
  assert.deepEqual(parseToc('Capítulo 1: La pregunta\n\n2. El criterio\n### 3) La experiencia'), ['La pregunta', 'El criterio', 'La experiencia']);
  const p = fixture(); initializeChapters(p); assert.equal(p.chapters.length, 10);
  p.tocText = 'Una pregunta'; assert.throws(() => initializeChapters(p), /10 títulos/);
  p.tocText = Array(10).fill('El mismo título').join('\n'); assert.throws(() => initializeChapters(p), /distinto/);
});
test('la copia JSON conserva la identidad y descarta propiedades extrañas y claves', () => {
  const p = fixture(); p.apiKey = 'CLAVE-QUE-NO-DEBE-EXPORTARSE';
  p.description = 'Un ensayo sobre cómo corregimos nuestras ideas a partir de la experiencia.';
  const copy = importProject(JSON.parse(projectJSON(p)));
  assert.equal(copy.id, p.id); assert.equal(copy.createdAt, p.createdAt);
  assert.equal(copy.manual, p.manual); assert.equal(copy.apiKey, undefined);
  assert.equal(copy.description, p.description);
  assert.ok(!projectJSON(p).includes('CLAVE-QUE-NO-DEBE-EXPORTARSE'));
  const legacy = { ...p, model: 'qwen/qwen3.8-27b' }; delete legacy.modelDefaultsVersion;
  assert.equal(importProject(legacy).model, 'nvidia/nemotron-3.5-super-vl:free');
  assert.equal(importProject({ ...p, model: 'z-ai/glm-5.3-flash', modelDefaultsVersion: 2 }).model, 'nvidia/nemotron-3.5-super-vl:free');
  assert.equal(importProject({ ...p, model: 'z-ai/glm-5.3-flash' }).model, 'z-ai/glm-5.3-flash');
  assert.equal(importProject({ ...p, model: 'qwen/qwen3.8-27b' }).model, 'qwen/qwen3.8-27b');
  const previous = { ...p }; delete previous.description;
  assert.equal(importProject(previous).description, '');
});
test('rechaza estados de finalización falsos e índices de revisión inválidos', () => {
  const p = fixture(); initializeChapters(p);
  p.chapters[0].stage = 'complete'; p.chapters[0].text = 'Demasiado breve.';
  assert.throws(() => importProject(p), /2500/);
  p.chapters[0].stage = 'draft'; p.chapters[0].reviewIndex = -1;
  assert.throws(() => importProject(p), /revisión inválido/);
});
test('el ajuste conserva un prefijo completo y sustituye una oración entera', () => {
  const text = 'La experiencia importa. Pensar exige razones y una disposición a corregirlas.';
  const w = adjustmentWindow(text, countWords(text) + 2);
  assert.equal(w.mode, 'sentence'); assert.equal(w.prefix, 'La experiencia importa.');
  assert.equal(w.target, countWords(w.tail) + 2);
  assert.equal(joinReplacement(w, w.tail), text);
});
test('señala expresiones concretas y fuentes pendientes sin cambiar el texto', () => {
  const text = 'A mi juicio, no obstante, 50% [verificar fuente: cifra].';
  assert.equal(editorialFlags(text).length, 4);
});
test('exporta un DOCX con metadatos escapados y marca el texto incompleto', () => {
  const p = fixture(); p.title = 'Razón < experiencia & diálogo'; initializeChapters(p);
  p.chapters[0].text = 'Una frase con ñ y «comillas».';
  const bytes = createDocx(p), contents = new TextDecoder().decode(bytes);
  assert.deepEqual([...bytes.slice(0, 4)], [80, 75, 3, 4]);
  assert.ok(contents.includes('Razón &lt; experiencia &amp; diálogo'));
  assert.ok(contents.includes('Borrador en curso'));
  assert.ok(contents.includes('word/_rels/document.xml.rels'));
  assert.ok(plainBook(p).includes('BORRADOR EN CURSO'));
  assert.ok(plainBook(p, true).includes('## Capítulo 1.'));
  assert.equal(slug('¿Razón y acción?'), 'Razon-y-accion');
});

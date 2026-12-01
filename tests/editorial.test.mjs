import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chapterBlocks, KDP_STYLE_SECTION, KDP_MARKER, KDP_LAYOUT_MARKER, isKdpNonfiction,
  refreshBundledManual, generationManual, BUNDLED_MANUAL_NAME, sectionCount } from '../public/js/editorial.mjs';
import { newProject, importProject, projectJSON, countWords, editorialFlags,
  adjustmentWindow, joinReplacement, initializeChapters, isComplete } from '../public/js/domain.mjs';
import { plainBook, createDocx } from '../public/js/exports.mjs';
import { buildMessages } from '../server/prompts.mjs';
import { validatePayload } from '../server/validation.mjs';

const words = n => Array(n).fill('criterio').join(' ');
const section = i => `### Criterio ${i}\n\n${[82, 82, 82, 82, 82, 82, 81].map(n => words(n) + '.').join('\n\n')}`;
function project() {
  const p = newProject('Manual personalizado para una prosa clara y documentada. '.repeat(5));
  p.title = 'La ciudad y sus decisiones'; p.subtitle = 'Una investigación sobre el espacio que compartimos';
  p.genre = 'Reportaje periodístico';
  p.tocText = Array.from({ length: 10 }, (_, i) => `${i + 1}. Investigación ${i + 1}`).join('\n');
  initializeChapters(p); return p;
}

test('el manual adjunto conserva sus secciones y el apartado de edición KDP con sus siete subapartados', async () => {
  const manual = await readFile(new URL('../public/manual-estilo.md', import.meta.url), 'utf8');
  assert.match(manual, /^## 6\. Norma panhispánica/m);
  assert.match(manual, /^## 7\. Ortotipografía/m);
  assert.match(manual, /^## 8\. Evitar calcos/m);
  assert.ok(manual.toLocaleUpperCase('es').includes(KDP_LAYOUT_MARKER));
  assert.ok(!manual.includes(KDP_STYLE_SECTION));
  const sections = [...manual.matchAll(/^## (\d+)\./gm)].map(match => Number(match[1]));
  assert.deepEqual(sections, Array.from({ length: 11 }, (_, i) => i + 1));
  assert.deepEqual([...manual.matchAll(/^### 11\.(\d+) /gm)].map(match => Number(match[1])), [1, 2, 3, 4, 5, 6, 7]);
  assert.match(manual, /\*\*Versión:\*\* 1\.5/);
});

test('la opción KDP incluye o retira íntegramente el nuevo apartado sin alterar el manual del proyecto', async () => {
  const manual = await readFile(new URL('../public/manual-estilo.md', import.meta.url), 'utf8');
  const p = project(); p.manual = manual;
  for (const enabled of [true, false]) {
    p.applyKdp = enabled;
    for (const action of ['plan', 'outline', 'draft', 'review', 'remember', 'prologue', 'prologue_adjust', 'bibliography']) {
      const input = validatePayload({ action, project: { ...p, toc: p.chapters.map(c => c.title) },
        detail: {chapterIndex:0, blockIndex:0, chapterText:section(1), block:section(1), target:90} });
      const system = buildMessages(input)[0].content;
      assert.equal(system.toLocaleUpperCase('es').includes(KDP_LAYOUT_MARKER), enabled);
      assert.equal(system.includes('https://kdp.amazon.com/'), enabled);
      assert.ok(!system.includes(KDP_MARKER));
      assert.ok(system.includes('## 6. Norma panhispánica'));
      assert.ok(system.includes('## 10. Criterios personales pendientes de definir'));
      assert.ok(system.includes('## Instrucción base para asistentes de IA'));
      assert.ok(system.includes('## Apéndice · Nota sobre el corpus medido'));
      assert.match(system, /no hay un mínimo, un máximo ni un objetivo editorial de palabras/);
      if (enabled) {
        assert.ok(system.includes('### 11.7 Comprobación antes de entregar un archivo para KDP'));
        assert.match(system, /No inventes biografías, ISBN/);
        assert.match(system, /No afirmes haber verificado las páginas de Amazon/);
      } else assert.ok(!/^### 11\./mu.test(system));
    }
    assert.equal(p.manual, manual);
  }
  p.genre = 'Novela'; p.applyKdp = true;
  assert.ok(!buildMessages({action:'plan',project:{...p,toc:p.chapters.map(c => c.title)},detail:{}})[0].content.toLocaleUpperCase('es').includes(KDP_LAYOUT_MARKER));
});

test('actualiza la variante anterior v1.5 una sola vez conservando el manuscrito y las preferencias', async () => {
  const manual = await readFile(new URL('../public/manual-estilo.md', import.meta.url), 'utf8');
  const p = project(), accepted = p.chapters;
  p.chapters[0].text = section(1); p.chapters[0].memory = 'Continuidad conservada.';
  p.chapters[0].description = 'Descripción conservada.'; p.chapterDescriptions[0] = p.chapters[0].description;
  p.prologue.text = 'Prólogo conservado.'; p.bibliography.text = 'Bibliografía conservada.'; p.applyKdp = false;
  const before = JSON.stringify([p.chapters,p.prologue,p.bibliography,p.chapterDescriptions,p.applyKdp]);
  p.manualName = 'Manual de Moris Polanco · v1.5 (KDP)';
  p.manual = '# Manual de estilo para la escritura de textos en español\n\n' + KDP_STYLE_SECTION;
  assert.equal(refreshBundledManual(p, manual), true);
  assert.equal(p.manual, manual); assert.equal(p.manualName, BUNDLED_MANUAL_NAME);
  assert.equal(p.chapters, accepted);
  assert.equal(JSON.stringify([p.chapters,p.prologue,p.bibliography,p.chapterDescriptions,p.applyKdp]), before);
  assert.equal(refreshBundledManual(p, manual), false);
  p.manualName = 'Manual personalizado'; p.manual = '# Manual de estilo para la escritura de textos en español\nVoz editada por el autor.';
  const custom = p.manual;
  assert.equal(refreshBundledManual(p, manual), false); assert.equal(p.manual, custom);
});

test('reportaje aplica las pautas de no ficción y mantiene su atribución de fuentes en todas las operaciones', () => {
  const p = project();
  for (const action of ['plan', 'outline', 'draft', 'review', 'remember', 'prologue', 'bibliography']) {
    const input = validatePayload({ action, project: { ...p, toc: p.chapters.map(c => c.title) },
      detail: { chapterIndex: 0, blockIndex: 0, chapterText: section(1), block: section(1), prefix: 'Texto previo.', tail: 'Cierre.', target: 90 } });
    const messages = buildMessages(input);
    assert.ok(messages[0].content.includes(generationManual(p.manual.trim(), true)));
    assert.match(messages[0].content, /No inventes entrevistas, declaraciones/);
    assert.match(messages[0].content, /La IA determina libremente/);
    assert.ok(messages[1].content.includes(p.subtitle));
  }
  assert.equal(isKdpNonfiction('Reportaje periodístico'), true);
  assert.equal(isKdpNonfiction('Novela'), false);
});

test('las pautas KDP no se duplican y no se imponen a una novela con un manual propio', () => {
  const p = project(); p.manual += '\n\n' + KDP_STYLE_SECTION;
  const messages = buildMessages({ action: 'plan', project: { ...p, toc: p.chapters.map(c => c.title) }, detail: {} });
  assert.equal(messages[0].content.split(KDP_MARKER).length - 1, 1);
  p.genre = 'Novela'; p.manual = 'Manual narrativo del autor.';
  const novel = buildMessages({ action: 'plan', project: { ...p, toc: p.chapters.map(c => c.title) }, detail: {} });
  assert.ok(!novel[0].content.includes(KDP_MARKER));
  assert.match(novel[0].content, /no las impongas a la novela/);
});

test('el subtítulo se conserva en proyectos nuevos y los anteriores se abren sin exigirlo', () => {
  const p = project(), copy = importProject(JSON.parse(projectJSON(p)));
  assert.equal(copy.subtitle, p.subtitle); assert.equal(copy.genre, 'Reportaje periodístico');
  const old = { ...p }; delete old.subtitle;
  assert.equal(importProject(old).subtitle, '');
});

test('al actualizar el manual predeterminado se conserva el manuscrito y no se reemplaza un manual personalizado', () => {
  const p = project(), accepted = p.chapters;
  p.manualName = 'Manual de Moris Polanco · v1.4';
  p.manual = '# Manual de estilo para la escritura de textos en español (guía de autor · Moris Polanco)\nContenido anterior.';
  assert.equal(refreshBundledManual(p, 'Manual base ampliado con KDP.'), true);
  assert.equal(p.manualName, BUNDLED_MANUAL_NAME); assert.equal(p.chapters, accepted);
  p.manualName = 'Manual personalizado'; p.manual = 'Voz propia.';
  assert.equal(refreshBundledManual(p, 'Otro manual.'), false); assert.equal(p.manual, 'Voz propia.');
});

test('interpreta subtítulos sin líneas vacías y conserva como texto cualquier etiqueta HTML', () => {
  const text = 'Primer párrafo.\n### Una distinción <script>\nOtro párrafo.\n\nÚltimo párrafo.';
  const blocks = chapterBlocks(text);
  assert.deepEqual(blocks.map(b => b.type), ['paragraph', 'heading', 'paragraph', 'paragraph']);
  assert.equal(blocks[1].text, 'Una distinción <script>');
});

test('una estructura de cuatro secciones y 2300 palabras cumple los avisos de longitud de párrafos y subtítulos', () => {
  const text = [1, 2, 3, 4].map(section).join('\n\n');
  assert.equal(countWords(text), 2300); assert.equal(sectionCount(text), 4);
  assert.deepEqual(editorialFlags(text, { kdp: true, finished: true }), []);
  assert.ok(editorialFlags('### Criterio\n\n' + words(141), { kdp: true }).some(flag => flag.includes('140')));
  assert.ok(editorialFlags(words(700), { kdp: true, finished: true }).every(flag => !flag.includes('500 a 650')));
});

test('el ajuste exacto conserva todos los subtítulos al sustituir el final de la última sección', () => {
  const text = [1, 2, 3, 4].map(section).join('\n\n');
  const w = adjustmentWindow(text, 2307, { kdp: true });
  assert.equal(w.target, 88); assert.ok(!w.tail.includes('###'));
  const candidate = joinReplacement(w, words(w.target) + '.');
  assert.equal(countWords(candidate), 2307); assert.equal(sectionCount(candidate), 4);
});

test('Word conserva el subtítulo del libro y convierte ### a Heading3; texto y Markdown mantienen su formato', () => {
  const p = project(); p.chapters[0].text = '### Una distinción <precisa>\n\nTexto de ejemplo.';
  const zip = new TextDecoder().decode(createDocx(p));
  assert.ok(zip.includes(p.subtitle)); assert.ok(zip.includes('w:pStyle w:val="Heading3"'));
  assert.ok(zip.includes('Una distinción &lt;precisa&gt;')); assert.ok(!zip.includes('### Una distinción'));
  assert.ok(plainBook(p).includes(p.subtitle)); assert.ok(!plainBook(p).includes('### Una distinción'));
  assert.ok(plainBook(p, true).includes('### Una distinción <precisa>'));
});

test('un capítulo de seis secciones se considera completo y se puede recuperar', () => {
  const p = project(), c = p.chapters[0];
  c.text = Array.from({ length: 6 }, (_, i) => `### Tesis ${i + 1}`).join('\n\n') + '\n\n' + words(2288);
  c.stage = 'complete'; c.memory = 'Continuidad.';
  assert.equal(countWords(c.text), 2300); assert.equal(isComplete(c), true);
  assert.equal(importProject(p).chapters[0].text, c.text);
});

test('la revisión distingue el borrador de otra sección idéntica y conserva la memoria de otros capítulos', () => {
  const p = project();
  const shared = '### El puente\n\nLa crecida obligó a cerrar el puente.';
  const ending = '### El desvío\n\nEl tráfico se trasladó a la carretera vecinal.';
  const detail = {chapterIndex: 1, blockIndex: 1, block: shared, chapterText: [shared, shared, ending].join('\n\n'),
    memories: 'El capítulo anterior documentó el costo del desvío.'};
  for (const applyKdp of [true, false]) {
    const [system, user] = buildMessages(validatePayload({action: 'review', project: {...p, applyKdp, toc: p.chapters.map(c => c.title)}, detail}));
    assert.match(system.content, /evita a toda costa las repeticiones innecesarias/);
    assert.ok(user.content.includes(detail.memories));
    const context = user.content.split('OTRAS SECCIONES DEL CAPÍTULO (material de contraste):\n')[1].split('\nSECCIÓN QUE DEBES REVISAR:')[0];
    assert.equal(context, [shared, ending].join('\n\n'));
    assert.ok(user.content.includes('<bloque>' + shared + '</bloque>'));
  }
});

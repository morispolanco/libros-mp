import { BLOCKS, WORDS, MIN_WORDS, MAX_WORDS, PROLOGUE_WORDS, MAX_ADJUSTMENTS, countWords, cleanText, initializeChapters, draftText,
  isComplete, isBookComplete, acceptableChapterWords, acceptablePrologueWords, adjustmentWindow, joinReplacement, parseToc } from './domain.mjs';
import { isKdpEnabled, chapterBlocks, sectionCount, MAX_SECTIONS } from './editorial.mjs';

function cancelled(signal) { signal?.throwIfAborted(); }
function acceptText(text, max = 80000) {
  const value = cleanText(text);
  if (!value || value.length > max) throw new Error('La respuesta está vacía o supera el tamaño permitido. La última sección guardada se conserva.');
  return value;
}

function acceptSection(text) {
  const blocks = chapterBlocks(text);
  const headings = text.match(/^\s{0,3}#{1,6}\s+\S/gm) ?? [];
  if (headings.length !== 1 || blocks[0]?.type !== 'heading' || !blocks.some(b => b.type === 'paragraph')) {
    throw new Error('La respuesta debe contener una sola sección con un subtítulo ### informativo y su desarrollo. Reanude para repetir esa sección.');
  }
  return text;
}

export function requestProject(p) {
  return Object.fromEntries(['title', 'subtitle', 'description', 'author', 'model', 'genre', 'audience', 'variety', 'treatment',
    'instructions', 'sources', 'opening', 'manual', 'plan', 'applyKdp', 'chapterDescriptions'].map(key => [key, p[key]]).concat([['toc', parseToc(p.tocText)]]));
}

// Cada checkpoint es una operación terminada y recuperable. Ningún token que
// siga en transmisión modifica el manuscrito aceptado.
export async function runBook(project, { complete, checkpoint = () => {}, status = () => {}, signal }) {
  initializeChapters(project);
  await checkpoint();
  const call = async (action, detail, label) => {
    cancelled(signal);
    status({ action, label, chapterIndex: detail.chapterIndex ?? null });
    const text = await complete({ action, project: requestProject(project), detail }, signal);
    cancelled(signal);
    return acceptText(text, action === 'plan' ? 16000 : action === 'remember' ? 3000 : ['prologue', 'prologue_adjust', 'bibliography'].includes(action) ? 24000 : 80000);
  };
  if (!project.plan) {
    project.plan = await call('plan', {}, 'Preparando el plan editorial');
    await checkpoint();
  }
  for (const chapter of project.chapters) {
    cancelled(signal);
    if (chapter.skipped) continue;
    if (isComplete(chapter)) continue;
    const memories = project.chapters.slice(0, chapter.index).map(c => `Capítulo ${c.index + 1}, ${c.title}: ${c.memory || 'Pendiente de terminar; no des por demostradas sus conclusiones.'}`).join('\n\n');
    const detail = () => ({ chapterIndex: chapter.index, chapterText: chapter.text, memories });
    const reviewPending = async () => {
      if (!project.editorialReview) return;
      while (chapter.reviewIndex < chapter.blocks.length) {
        const block = chapter.blocks[chapter.reviewIndex];
        const revised = acceptSection(await call('review', { ...detail(), block: block.draft, blockIndex: chapter.reviewIndex },
          `Capítulo ${chapter.index + 1} · revisando la sección ${chapter.reviewIndex + 1} de ${BLOCKS}`));
        if (countWords(revised) < 120 || countWords(revised) > 1200) throw new Error('La revisión no conservó la extensión de la sección. Reanude para volver a intentarlo.');
        block.reviewed = revised; chapter.reviewIndex++; chapter.text = draftText(chapter);
        await checkpoint();
      }
    };
    if (chapter.stage === 'complete') chapter.stage = 'adjust';
    if (chapter.stage === 'draft') {
      while (chapter.blocks.length < BLOCKS) {
        await reviewPending();
        const blockIndex = chapter.blocks.length;
        const draft = acceptSection(await call('draft', { ...detail(), blockIndex }, `Capítulo ${chapter.index + 1} · redactando sección ${blockIndex + 1} de ${BLOCKS}`));
        if (countWords(draft) < 120 || countWords(draft) > 1200) throw new Error('El modelo no respetó la extensión orientativa de la sección. Reanude para volver a intentarlo.');
        chapter.blocks.push({ draft }); chapter.text = draftText(chapter);
        await checkpoint();
        await reviewPending();
      }
      chapter.stage = 'review'; await checkpoint();
    }
    if (chapter.stage === 'review') {
      await reviewPending();
      chapter.stage = 'adjust'; await checkpoint();
    }
    if (chapter.stage === 'adjust') {
      // Si el modelo resumió en exceso, primero se pide desarrollo sustantivo.
      let expansions = 0;
      while (countWords(chapter.text) < 1800 && expansions < 1 && sectionCount(chapter.text) < MAX_SECTIONS) {
        if (!chapter.pendingExpansion) {
          const extra = acceptSection(await call('draft', { ...detail(), blockIndex: BLOCKS + expansions },
            `Capítulo ${chapter.index + 1} · redactando la sección adicional (máximo ${MAX_SECTIONS})`));
          if (countWords(extra) < 120 || countWords(extra) > 1200) throw new Error('La ampliación no respetó la extensión prevista.');
          chapter.pendingExpansion = extra; await checkpoint();
        }
        const revised = acceptSection(project.editorialReview ? await call('review', { ...detail(), block: chapter.pendingExpansion, blockIndex: BLOCKS + expansions },
          `Capítulo ${chapter.index + 1} · revisando la sección adicional`) : chapter.pendingExpansion);
        if (countWords(revised) < 120 || countWords(revised) > 1200) throw new Error('La ampliación no respetó la extensión prevista.');
        chapter.text = `${chapter.text}\n\n${revised}`.trim(); chapter.pendingExpansion = ''; expansions++; await checkpoint();
      }
      if (countWords(chapter.text) < 1800) throw new Error('El capítulo sigue siendo demasiado breve. Revise el borrador o reanude para ampliarlo.');
      for (let attempt = 0; !acceptableChapterWords(countWords(chapter.text)) && attempt < MAX_ADJUSTMENTS; attempt++) {
        const window = adjustmentWindow(chapter.text, WORDS, { kdp: isKdpEnabled(project) });
        if (window.target < 8 || window.target > 1200) throw new Error('Este capítulo requiere una edición más amplia. Edítelo antes de reanudar.');
        const result = await call('adjust', { ...detail(), ...window },
          `Capítulo ${chapter.index + 1} · acercando ${countWords(chapter.text)} a ${WORDS} palabras (${attempt + 1}/${MAX_ADJUSTMENTS})`);
        const candidate = joinReplacement(window, result);
        const improved = Math.abs(countWords(candidate) - WORDS) <= Math.abs(countWords(chapter.text) - WORDS);
        if (improved && sectionCount(candidate) === sectionCount(chapter.text)) chapter.text = candidate;
        chapter.adjustmentAttempts++; await checkpoint();
      }
      if (!acceptableChapterWords(countWords(chapter.text))) throw new Error(`El capítulo ${chapter.index + 1} conserva ${countWords(chapter.text)} palabras. Se detuvo tras ${MAX_ADJUSTMENTS} ajustes; el intervalo aceptado es ${MIN_WORDS}–${MAX_WORDS}. Puede pasar al siguiente capítulo, editarlo o reintentar después.`);
      chapter.stage = 'remember'; await checkpoint();
    }
    if (chapter.stage === 'remember') {
      if (!acceptableChapterWords(countWords(chapter.text))) { chapter.stage = 'adjust'; await checkpoint(); throw new Error('La extensión cambió. Reanude para ajustarla o pase al siguiente capítulo.'); }
      if (sectionCount(chapter.text) > MAX_SECTIONS) throw new Error('El capítulo supera cinco secciones internas. Edite su estructura antes de continuar.');
      chapter.memory = await call('remember', detail(), `Capítulo ${chapter.index + 1} · guardando continuidad`);
      if (!chapter.description) {
        const firstParagraph = chapter.memory.split(/\n\s*\n/)[0].trim();
        const firstSentence = firstParagraph.match(/^.*?[.!?](?:\s|$)/su)?.[0]?.trim();
        chapter.description = (firstSentence || firstParagraph).slice(0, 1500);
        project.chapterDescriptions[chapter.index] = chapter.description;
      }
      chapter.stage = 'complete'; await checkpoint();
    }
  }
  const memories = project.chapters.map(c => `Capítulo ${c.index + 1}, ${c.title}: ${c.memory || 'Pendiente de terminar.'}`).join('\n\n');
  if (project.prologue.stage === 'pending') {
    project.prologue.text = await call('prologue', { memories }, 'Redactando el prólogo de unas 800 palabras');
    project.prologue.stage = acceptablePrologueWords(countWords(project.prologue.text)) ? 'complete' : 'adjust';
    await checkpoint();
  }
  if (project.prologue.stage === 'adjust') {
    for (let attempt = 0; !acceptablePrologueWords(countWords(project.prologue.text)) && attempt < MAX_ADJUSTMENTS; attempt++) {
      const window = adjustmentWindow(project.prologue.text, PROLOGUE_WORDS);
      if (window.target < 8 || window.target > 1200) break;
      const text = await call('prologue_adjust', { ...window, memories, chapterText: project.prologue.text }, `Ajustando el prólogo (${attempt + 1}/${MAX_ADJUSTMENTS})`);
      const candidate = joinReplacement(window, text);
      if (Math.abs(countWords(candidate) - PROLOGUE_WORDS) <= Math.abs(countWords(project.prologue.text) - PROLOGUE_WORDS)) project.prologue.text = candidate;
      await checkpoint();
    }
    if (!acceptablePrologueWords(countWords(project.prologue.text))) throw new Error('El prólogo sigue fuera de 750–850 palabras tras tres intentos. Se conserva el texto; puede editarlo o reintentar después.');
    project.prologue.stage = 'complete'; await checkpoint();
  }
  if (project.bibliography.stage !== 'complete') {
    project.bibliography.text = project.sources.trim()
      ? await call('bibliography', { memories }, 'Preparando las fuentes consultadas en estilo Chicago')
      : 'No se han aportado fuentes consultadas para esta edición. Añada las referencias realmente consultadas en el campo de fuentes para preparar la bibliografía en estilo Chicago.';
    project.bibliography.needsSources = !project.sources.trim() || /\[(?:dato pendiente|verificar|completar)/iu.test(project.bibliography.text);
    project.bibliography.stage = 'complete'; await checkpoint();
  }
  const skipped = project.chapters.filter(c => c.skipped).length;
  status({ action: isBookComplete(project) ? 'complete' : 'partial', label: skipped
    ? `Borrador conservado: ${skipped} capítulo(s) pendientes de retomar.`
    : 'Manuscrito generado: capítulos de unas 2300 palabras, prólogo y fuentes.', chapterIndex: null });
  return project;
}

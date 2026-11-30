import { BLOCKS, WORDS, countWords, cleanText, initializeChapters, draftText,
  isComplete, adjustmentWindow, joinReplacement, parseToc } from './domain.mjs';
import { isKdpNonfiction, chapterBlocks, sectionCount, MAX_SECTIONS } from './editorial.mjs';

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
    'instructions', 'sources', 'opening', 'manual', 'plan'].map(key => [key, p[key]]).concat([['toc', parseToc(p.tocText)]]));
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
    return acceptText(text, action === 'plan' ? 16000 : action === 'remember' ? 3000 : 80000);
  };
  if (!project.plan) {
    project.plan = await call('plan', {}, 'Preparando el plan editorial');
    await checkpoint();
  }
  for (const chapter of project.chapters) {
    cancelled(signal);
    if (isComplete(chapter)) continue;
    const memories = project.chapters.slice(0, chapter.index).map(c => `Capítulo ${c.index + 1}, ${c.title}: ${c.memory}`).join('\n\n');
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
      for (let attempt = 0; countWords(chapter.text) !== WORDS && attempt < 8; attempt++) {
        const window = adjustmentWindow(chapter.text, WORDS, { kdp: isKdpNonfiction(project.genre) });
        if (window.target < 8 || window.target > 1200) throw new Error('Este capítulo requiere una edición más amplia. Edítelo antes de reanudar.');
        const result = await call('adjust', { ...detail(), ...window },
          `Capítulo ${chapter.index + 1} · ajustando ${countWords(chapter.text)} a 2500 palabras (${attempt + 1}/8)`);
        const candidate = joinReplacement(window, result);
        const improved = Math.abs(countWords(candidate) - WORDS) <= Math.abs(countWords(chapter.text) - WORDS);
        if (improved && sectionCount(candidate) === sectionCount(chapter.text)) chapter.text = candidate;
        chapter.adjustmentAttempts++; await checkpoint();
      }
      if (countWords(chapter.text) !== WORDS) throw new Error(`El capítulo ${chapter.index + 1} conserva ${countWords(chapter.text)} palabras. Se detuvo tras 8 ajustes para limitar el gasto. Puede editarlo o reanudar el ajuste; todavía no está completo.`);
      chapter.stage = 'remember'; await checkpoint();
    }
    if (chapter.stage === 'remember') {
      if (countWords(chapter.text) !== WORDS) { chapter.stage = 'adjust'; await checkpoint(); throw new Error('La extensión cambió. Reanude para ajustarla.'); }
      if (sectionCount(chapter.text) > MAX_SECTIONS) throw new Error('El capítulo supera cinco secciones internas. Edite su estructura antes de continuar.');
      chapter.memory = await call('remember', detail(), `Capítulo ${chapter.index + 1} · guardando continuidad`);
      chapter.stage = 'complete'; await checkpoint();
    }
  }
  status({ action: 'complete', label: 'El manuscrito tiene 10 capítulos de 2500 palabras.', chapterIndex: null });
  return project;
}

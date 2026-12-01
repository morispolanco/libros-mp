import { PROLOGUE_WORDS, MAX_ADJUSTMENTS, MAX_SECTION_CHARS, MAX_CHAPTER_CHARS, countWords, cleanText, initializeChapters, draftText,
  isComplete, isBookComplete, hasChapterContent, acceptablePrologueWords, adjustmentWindow, joinReplacement, parseToc } from './domain.mjs';
import { chapterBlocks } from './editorial.mjs';
import { parseSectionPlan, preserveWrittenSections, existingSectionPlan, sectionTitle, MAX_OUTLINE_CHARS } from './outline.mjs';
import { batchFingerprint } from './batch.mjs';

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
    return acceptText(text, action === 'plan' ? 16000 : action === 'outline' ? MAX_OUTLINE_CHARS : action === 'remember' ? 3000 : ['prologue', 'prologue_adjust', 'bibliography'].includes(action) ? 24000 : MAX_SECTION_CHARS);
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
    chapter.sectionPlan ??= [];
    if (!chapter.sectionPlan.length && !['outline','draft'].includes(chapter.stage)) chapter.sectionPlan = existingSectionPlan(chapter);
    const detail = () => ({ chapterIndex: chapter.index, chapterText: chapter.text, memories, sectionPlan: chapter.sectionPlan });
    // Recuperar primero una sección ya enviada con la versión anterior. El
    // esquema nuevo debe decidir lo que falta a partir de ese texto real.
    if (['outline','draft'].includes(chapter.stage) && !chapter.sectionPlan.length && project.batchJobs?.some(job =>
      job.model === project.model && job.action === 'draft' && job.chapterIndex === chapter.index && job.blockIndex === chapter.blocks.length)) {
      const oldDetail = {chapterIndex:chapter.index,chapterText:chapter.text,memories,blockIndex:chapter.blocks.length};
      const fingerprint = await batchFingerprint({action:'draft',project:requestProject(project),detail:oldDetail});
      if (project.batchJobs.some(job => job.fingerprint === fingerprint)) {
        const draft = acceptSection(await call('draft',oldDetail,`Capítulo ${chapter.index + 1} · recuperando la sección ya enviada`));
        const candidate = [draftText(chapter),draft].filter(Boolean).join('\n\n');
        if (candidate.length > MAX_CHAPTER_CHARS) throw new Error('La sección pendiente supera el tamaño técnico de una operación. Se conserva el avance.');
        chapter.blocks.push({draft});chapter.text=candidate;chapter.stage='draft';await checkpoint();
      }
    }
    if (['outline','draft'].includes(chapter.stage) && !chapter.sectionPlan.length) {
      const plan = parseSectionPlan(await call('outline', detail(), `Capítulo ${chapter.index + 1} · definiendo sus secciones según el contenido`));
      preserveWrittenSections(plan, chapter.blocks);
      chapter.sectionPlan = plan; chapter.stage = 'draft'; await checkpoint();
    }
    if (chapter.stage === 'outline') { chapter.stage = 'draft'; await checkpoint(); }
    const reviewPending = async () => {
      if (!project.editorialReview) return;
      while (chapter.reviewIndex < chapter.blocks.length) {
        const block = chapter.blocks[chapter.reviewIndex];
        const revised = acceptSection(await call('review', { ...detail(), block: block.draft, blockIndex: chapter.reviewIndex },
          `Capítulo ${chapter.index + 1} · revisando la sección ${chapter.reviewIndex + 1} de ${chapter.sectionPlan.length}`));
        const candidate = chapter.blocks.map((entry,i)=> i === chapter.reviewIndex ? revised : entry.reviewed ?? entry.draft).join('\n\n');
        if (candidate.length > MAX_CHAPTER_CHARS) throw new Error('El capítulo supera el tamaño técnico de una operación. Se conserva el texto aceptado; puede editarlo o pasar al siguiente.');
        block.reviewed = revised; chapter.reviewIndex++; chapter.text = candidate;
        await checkpoint();
      }
    };
    if (chapter.stage === 'complete') chapter.stage = 'adjust';
    if (chapter.stage === 'draft') {
      while (chapter.blocks.length < chapter.sectionPlan.length) {
        await reviewPending();
        const blockIndex = chapter.blocks.length;
        const draft = acceptSection(await call('draft', { ...detail(), blockIndex }, `Capítulo ${chapter.index + 1} · redactando sección ${blockIndex + 1} de ${chapter.sectionPlan.length}`));
        if ([draftText(chapter),draft].filter(Boolean).join('\n\n').length > MAX_CHAPTER_CHARS) throw new Error('El capítulo supera el tamaño técnico de una operación. Se conserva el texto aceptado; puede editarlo o pasar al siguiente.');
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
      // Recuperar una sección ya recibida por una versión anterior.
      // No se generan ampliaciones ni recortes basados en el número de palabras.
      if (chapter.pendingExpansion) {
        const plan = [...chapter.sectionPlan,{title:sectionTitle(chapter.pendingExpansion,'Sección pendiente'),purpose:''}];
        const revised = acceptSection(project.editorialReview ? await call('review', { ...detail(), sectionPlan:plan, block: chapter.pendingExpansion, blockIndex: plan.length - 1 },
          `Capítulo ${chapter.index + 1} · recuperando la sección pendiente`) : chapter.pendingExpansion);
        const candidate = `${chapter.text}\n\n${revised}`.trim();
        if (candidate.length > MAX_CHAPTER_CHARS) throw new Error('La sección pendiente supera el tamaño técnico de una operación. Se conserva el texto; puede editarlo o pasar al siguiente.');
        chapter.text = candidate; chapter.sectionPlan = plan; chapter.pendingExpansion = ''; await checkpoint();
      }
      chapter.stage = 'remember'; await checkpoint();
    }
    if (chapter.stage === 'remember') {
      if (!hasChapterContent(chapter.text)) throw new Error('El capítulo necesita contenido antes de guardar su continuidad. Puede editarlo o pasar al siguiente capítulo.');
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
    : 'Manuscrito generado: capítulos con extensión según su contenido, prólogo y fuentes.', chapterIndex: null });
  return project;
}

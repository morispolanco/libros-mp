import { BUNDLED_MANUAL_NAME, chapterBlocks, SECTIONS_PER_CHAPTER, MAX_SECTIONS, sectionCount } from './editorial.mjs';
import { isBatchModel, validBatchId, validRequestId } from './models.mjs';

export const CHAPTERS = 10;
export const PROLOGUE_WORDS = 800;
export const PROLOGUE_MIN = 750;
export const PROLOGUE_MAX = 850;
export const MAX_ADJUSTMENTS = 3;
export const BLOCKS = SECTIONS_PER_CHAPTER;
// Límites de transporte y almacenamiento; no son objetivos editoriales.
export const MAX_SECTION_CHARS = 60000;
export const MAX_CHAPTER_CHARS = 400000;
export const DEFAULT_MODEL = 'openai/gpt-5.4-mini';
export const STORAGE_KEY = 'arje.escritor.v1';

// Regla pública y compartida por el navegador y el servidor. Los números y
// términos unidos por guion o apóstrofo cuentan como una unidad. Los símbolos no.
export function wordMatches(text = '') {
  return [...String(text).matchAll(/[\p{L}\p{N}]+(?:[’'\-][\p{L}\p{N}]+)*/gu)];
}
export function countWords(text = '') { return wordMatches(text).length; }
export function acceptablePrologueWords(count) { return count >= PROLOGUE_MIN && count <= PROLOGUE_MAX; }
export function hasChapterContent(text = '') { return chapterBlocks(text).some(block => block.type === 'paragraph' && /[\p{L}\p{N}]/u.test(block.text)); }

export function cleanText(text = '') {
  return String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .replace(/^```(?:markdown|text|md)?\s*\n([\s\S]*?)\n```\s*$/i, '$1').trim();
}

export function parseToc(text) {
  return String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    .map(line => line.replace(/^#{1,6}\s+/, '')
      .replace(/^(?:cap[íi]tulo\s+)?\d{1,2}\s*[.):\-–—]\s*/i, '')
      .replace(/^cap[íi]tulo\s+\d{1,2}\s*[:.\-–—]?\s*/i, '').trim());
}

export function newProject(manual = '') {
  return {
    schemaVersion: 1, id: globalThis.crypto.randomUUID(),
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    title: '', subtitle: '', description: '', author: '', tocText: '', model: DEFAULT_MODEL, modelDefaultsVersion: 4, lengthPolicyVersion: 3,
    genre: 'Ensayo humanístico', audience: 'Público general interesado en el tema',
    variety: 'Español general, con sensibilidad al uso de Guatemala', treatment: 'Nosotros inclusivo',
    instructions: '', sources: '', opening: '', manual, manualName: BUNDLED_MANUAL_NAME,
    editorialReview: true, applyKdp: true, plan: '', chapters: [], chapterDescriptions: Array(CHAPTERS).fill(''), batchJobs: [],
    prologue: { text: '', stage: 'pending' },
    bibliography: { text: '', stage: 'pending', needsSources: false },
    stats: { requests: 0, promptTokens: 0, completionTokens: 0, cost: 0, costReports: 0 }
  };
}

export function initializeChapters(project) {
  const toc = parseToc(project.tocText);
  if (!project.title.trim()) throw new Error('Escriba el título del libro.');
  if (toc.length !== CHAPTERS || toc.some(t => !t || t.length > 240)) {
    throw new Error('El índice debe contener exactamente 10 títulos, uno por línea (máximo 240 caracteres por título).');
  }
  if (new Set(toc.map(t => t.toLocaleLowerCase('es'))).size !== CHAPTERS) {
    throw new Error('Cada capítulo debe tener un título distinto.');
  }
  if (project.manual.trim().length < 100) throw new Error('Cargue un manual de estilo de al menos 100 caracteres.');
  if (project.title.length > 240) throw new Error('El título no debe superar los 240 caracteres.');
  if (!project.chapters.length) project.chapters = toc.map((title, index) => ({
    index, title, description: project.chapterDescriptions[index] || '', stage: 'draft', blocks: [], reviewIndex: 0, text: '', memory: '',
    adjustmentAttempts: 0, edited: false, pendingExpansion: '', skipped: false
  }));
  return project;
}

export function isComplete(chapter) {
  return !chapter.skipped && chapter.stage === 'complete' && hasChapterContent(chapter.text) && Boolean(chapter.memory?.trim()) && sectionCount(chapter.text) <= MAX_SECTIONS;
}
export function totalWords(project) { return project.chapters.reduce((sum, c) => sum + countWords(c.text), 0); }
export function completeCount(project) { return project.chapters.filter(isComplete).length; }
export function manuscriptWords(project) { return totalWords(project) + countWords(project.prologue?.text); }
export function isBookComplete(project) {
  return completeCount(project) === CHAPTERS && project.prologue?.stage === 'complete'
    && acceptablePrologueWords(countWords(project.prologue.text)) && project.bibliography?.stage === 'complete';
}
export function skipChapter(project, index, skipped = true) {
  if (!Number.isInteger(index) || !project.chapters[index]) throw new Error('Seleccione un capítulo.');
  const chapter = project.chapters[index];
  if (skipped && isComplete(chapter)) return false;
  chapter.skipped = skipped; return true;
}

export function draftText(chapter) { return chapter.blocks.map(b => b.reviewed ?? b.draft).join('\n\n'); }

// Una operación solo sustituye una cola completa. Nunca se corta prosa para
// forzar la extensión ni se rellenan palabras por medios mecánicos.
export function adjustmentWindow(text, target = PROLOGUE_WORDS, { kdp = false } = {}) {
  text = cleanText(text);
  const current = countWords(text);
  const delta = target - current;
  if (kdp) {
    const blocks = chapterBlocks(text);
    const lastHeading = blocks.findLastIndex(block => block.type === 'heading');
    const body = blocks.slice(lastHeading + 1).filter(block => block.type === 'paragraph');
    if (body.length) {
      let start = body.at(-1).start;
      const lastTarget = countWords(body.at(-1).text) + delta;
      if (lastTarget < 60 || lastTarget > 110) {
        let removed = 0;
        const required = Math.max(220, current - target + 180);
        for (let i = body.length - 1; i >= 0 && removed < required; i--) {
          removed += countWords(body[i].text); start = body[i].start;
        }
      }
      const prefix = text.slice(0, start).trimEnd();
      return { prefix, tail: text.slice(start).trim(), target: target - countWords(prefix), mode: 'paragraphs' };
    }
  }
  const sentences = [...text.matchAll(/[^.!?…]+[.!?…]+[»”"')\]]*(?:\s+|$)/gu)];
  const last = sentences.at(-1);
  if (Math.abs(delta) <= 35 && last && last.index + last[0].length >= text.trimEnd().length) {
    const prefix = text.slice(0, last.index).trimEnd();
    const wanted = target - countWords(prefix);
    if (wanted >= 8 && wanted <= 100) return {
      prefix, tail: text.slice(last.index).trim(), target: wanted, mode: 'sentence'
    };
  }
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim());
  let cut = paragraphs.length;
  let removed = 0;
  const required = Math.max(220, current - target + 180);
  while (cut > 0 && removed < required) removed += countWords(paragraphs[--cut]);
  const prefix = paragraphs.slice(0, cut).join('\n\n');
  return { prefix, tail: paragraphs.slice(cut).join('\n\n'), target: target - countWords(prefix), mode: 'paragraphs' };
}

export function joinReplacement(window, replacement) {
  return [window.prefix, cleanText(replacement)].filter(Boolean).join(window.mode === 'sentence' ? ' ' : '\n\n');
}

export function editorialFlags(text, { kdp = false, finished = false } = {}) {
  const rules = [
    [/\ba mi juicio\b/iu, '«A mi juicio»: fórmula excluida por el manual.'],
    [/\ben mi humilde opinión\b/iu, '«En mi humilde opinión»: fórmula excluida.'],
    [/\bno obstante\b/iu, '«No obstante»: el manual prefiere «pero».'],
    [/\bcabe (destacar|señalar)\b/iu, 'Fórmula de importancia que el manual excluye.'],
    [/\ben rigor\b/iu, '«En rigor»: fórmula excluida por el manual.'],
    [/\b(sólo|guión)\b/iu, 'Revise las tildes de «solo» y «guion».'],
    [/\d%/u, 'Debe haber un espacio antes de %.'],
    [/\[verificar (?:fuente|dato|cita)[^\]]*\]/iu, 'Hay fuentes o datos pendientes de comprobación.']
  ];
  const flags = rules.filter(([rule]) => rule.test(text)).map(([, message]) => message);
  if (sectionCount(text) > MAX_SECTIONS) flags.push('El capítulo supera el máximo de cinco secciones internas.');
  if (kdp && text.trim()) {
    const blocks = chapterBlocks(text);
    const paragraphs = blocks.filter(block => block.type === 'paragraph' && !/^(?:[-*•]|\d+[.)])\s/u.test(block.text));
    const long = paragraphs.filter(block => countWords(block.text) > 140).length;
    if (long) flags.push(`KDP: ${long} párrafo(s) superan las 140 palabras.`);
    if (finished) {
      const unbalanced = paragraphs.filter(block => { const n = countWords(block.text); return n < 60 || (n > 110 && n <= 140); }).length;
      if (unbalanced) flags.push(`KDP: ${unbalanced} párrafo(s) están fuera del intervalo orientativo de 60 a 110 palabras.`);
    }
  }
  return flags;
}

function string(value, max, name) {
  if (typeof value !== 'string' || value.length > max) throw new Error(`El archivo contiene un campo inválido: ${name}.`);
  return value;
}

// Reconstruir una lista cerrada también descarta claves y propiedades extrañas.
export function importProject(raw) {
  if (!raw || raw.schemaVersion !== 1) throw new Error('Este archivo no es un proyecto compatible.');
  const p = newProject();
  if (typeof raw.id === 'string' && /^[\w-]{1,80}$/.test(raw.id)) p.id = raw.id;
  for (const key of ['createdAt', 'updatedAt']) if (typeof raw[key] === 'string' && Number.isFinite(Date.parse(raw[key]))) p[key] = raw[key];
  for (const [key, max] of Object.entries({ title: 240, author: 160, tocText: 4000, model: 180,
    genre: 160, audience: 2000, variety: 200, treatment: 100, instructions: 10000, sources: 20000,
    opening: 4000, manual: 80000, manualName: 240, plan: 16000 })) {
    p[key] = string(raw[key], max, key);
  }
  p.description = string(raw.description ?? '', 10000, 'descripción');
  p.subtitle = string(raw.subtitle ?? '', 400, 'subtítulo');
  // Actualizar una sola vez el modelo predeterminado de versiones anteriores.
  // Las elecciones que se guarden a partir de esta versión se conservan.
  if (raw.modelDefaultsVersion !== 4 && ['qwen/qwen3.8-27b', 'z-ai/glm-5.3-flash', 'nvidia/nemotron-3.5-super-vl:free'].includes(p.model)) p.model = DEFAULT_MODEL;
  if (!/^[\w.-]+\/[\w.\-:/]+$/u.test(p.model)) throw new Error('Identificador de modelo inválido.');
  p.editorialReview = raw.editorialReview !== false;
  p.applyKdp = raw.applyKdp !== false;
  if (raw.batchJobs !== undefined) {
    if (!Array.isArray(raw.batchJobs) || raw.batchJobs.length > 64) throw new Error('Referencias de lotes inválidas.');
    p.batchJobs = raw.batchJobs.map(job => {
      if (!job || typeof job.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(job.fingerprint) || !validRequestId(job.requestId)
        || (job.id !== '' && !validBatchId(job.id)) || !['submitting','queued','unknown'].includes(job.state)
        || !['plan','draft','review','remember','prologue','prologue_adjust','bibliography'].includes(job.action)
        || !(job.chapterIndex === null || (Number.isInteger(job.chapterIndex) && job.chapterIndex >= 0 && job.chapterIndex < CHAPTERS))
        || !(job.blockIndex === null || (Number.isInteger(job.blockIndex) && job.blockIndex >= 0 && job.blockIndex < MAX_SECTIONS))) throw new Error('Referencia de lote inválida.');
      const model = string(job.model, 180, 'modelo del lote');
      if (!isBatchModel(model) || !/^[\w.-]+\/[\w.\-:/]+$/u.test(model)) throw new Error('Modelo del lote inválido.');
      const createdAt = string(job.createdAt, 64, 'fecha del lote');
      if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Fecha del lote inválida.');
      return {fingerprint:job.fingerprint,id:job.id,requestId:job.requestId,model,action:job.action,
        chapterIndex:job.chapterIndex,blockIndex:job.blockIndex,createdAt,state:job.state,usageRecorded:job.usageRecorded === true};
    });
    if (new Set(p.batchJobs.map(job => job.fingerprint)).size !== p.batchJobs.length) throw new Error('Referencias de lotes duplicadas.');
  }
  if (raw.chapterDescriptions !== undefined) {
    if (!Array.isArray(raw.chapterDescriptions) || raw.chapterDescriptions.length !== CHAPTERS) throw new Error('Descripciones de capítulos inválidas.');
    p.chapterDescriptions = raw.chapterDescriptions.map(value => string(value, 1500, 'descripción de capítulo'));
  }
  if (!Array.isArray(raw.chapters) || ![0, CHAPTERS].includes(raw.chapters.length)) throw new Error('El proyecto debe tener cero o diez capítulos.');
  p.chapters = raw.chapters.map((c, i) => {
    if (!c || c.index !== i || !['draft', 'review', 'adjust', 'remember', 'complete'].includes(c.stage)) throw new Error('Estado de capítulo inválido.');
    if (!Array.isArray(c.blocks) || c.blocks.length > MAX_SECTIONS) throw new Error('Secciones de capítulo inválidas.');
    const blocks = c.blocks.map(b => ({ draft: string(b.draft, MAX_SECTION_CHARS, 'borrador'),
      ...(typeof b.reviewed === 'string' ? { reviewed: string(b.reviewed, MAX_SECTION_CHARS, 'revisión') } : {}) }));
    const text = string(c.text, MAX_CHAPTER_CHARS, 'capítulo');
    const memory = string(c.memory, 3000, 'memoria');
    if (!Number.isInteger(c.reviewIndex) || c.reviewIndex < 0 || c.reviewIndex > blocks.length) throw new Error('Índice de revisión inválido.');
    if (c.stage === 'complete' && (!hasChapterContent(text) || !memory.trim())) throw new Error('Un capítulo completo debe tener contenido y una memoria de continuidad.');
    if (c.stage === 'complete' && sectionCount(text) > MAX_SECTIONS) throw new Error('Un capítulo completo no puede superar cinco secciones internas.');
    return { index: i, title: string(c.title, 240, 'título de capítulo'), description: string(raw.chapterDescriptions ? p.chapterDescriptions[i] : c.description ?? '', 1500, 'descripción de capítulo'), stage: c.stage, blocks,
      reviewIndex: c.reviewIndex, text, memory, adjustmentAttempts: 0, edited: c.edited === true, skipped: c.skipped === true,
      pendingExpansion: string(c.pendingExpansion ?? '', MAX_SECTION_CHARS, 'ampliación pendiente') };
  });
  if (raw.prologue !== undefined) {
    if (!raw.prologue || !['pending', 'adjust', 'complete'].includes(raw.prologue.stage)) throw new Error('Estado de prólogo inválido.');
    p.prologue = { text: string(raw.prologue.text, 24000, 'prólogo'), stage: raw.prologue.stage };
    if (p.prologue.stage === 'complete' && !acceptablePrologueWords(countWords(p.prologue.text))) throw new Error('El prólogo debe tener entre 750 y 850 palabras.');
  }
  if (raw.bibliography !== undefined) {
    if (!raw.bibliography || !['pending', 'complete'].includes(raw.bibliography.stage)) throw new Error('Estado de fuentes inválido.');
    p.bibliography = { text: string(raw.bibliography.text, 24000, 'fuentes consultadas'), stage: raw.bibliography.stage, needsSources: raw.bibliography.needsSources === true };
    if (p.bibliography.stage === 'complete' && !p.bibliography.text.trim()) throw new Error('El apartado de fuentes no puede estar vacío si se marca como completo.');
  }
  if (p.chapters.length) {
    p.chapterDescriptions = p.chapters.map(c => c.description);
    const titles = parseToc(p.tocText);
    if (titles.length !== CHAPTERS || p.chapters.some((c, i) => c.title !== titles[i])) throw new Error('Los capítulos no corresponden al índice.');
    initializeChapters(p);
  }
  if (raw.stats && typeof raw.stats === 'object') {
    for (const key of Object.keys(p.stats)) {
      const v = raw.stats[key];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) p.stats[key] = v;
    }
  }
  return p;
}

export function projectJSON(project) {
  // Lista cerrada; una clave de API nunca forma parte del proyecto.
  return JSON.stringify(importProject(project), null, 2);
}


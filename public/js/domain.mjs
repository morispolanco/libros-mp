export const CHAPTERS = 10;
export const WORDS = 2500;
export const BLOCKS = 4;
export const BLOCK_WORDS = WORDS / BLOCKS;
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
export const STORAGE_KEY = 'arje.escritor.v1';

// Regla pública y compartida por el navegador y el servidor. Los números y
// términos unidos por guion o apóstrofo cuentan como una unidad. Los símbolos no.
export function wordMatches(text = '') {
  return [...String(text).matchAll(/[\p{L}\p{N}]+(?:[’'\-][\p{L}\p{N}]+)*/gu)];
}
export function countWords(text = '') { return wordMatches(text).length; }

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
    title: '', description: '', author: '', tocText: '', model: DEFAULT_MODEL, modelDefaultsVersion: 3,
    genre: 'Ensayo humanístico', audience: 'Público general interesado en el tema',
    variety: 'Español general, con sensibilidad al uso de Guatemala', treatment: 'Nosotros inclusivo',
    instructions: '', sources: '', opening: '', manual, manualName: 'Manual de Moris Polanco · v1.4',
    editorialReview: true, plan: '', chapters: [],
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
    index, title, stage: 'draft', blocks: [], reviewIndex: 0, text: '', memory: '',
    adjustmentAttempts: 0, edited: false, pendingExpansion: ''
  }));
  return project;
}

export function isComplete(chapter) {
  return chapter.stage === 'complete' && countWords(chapter.text) === WORDS;
}
export function totalWords(project) { return project.chapters.reduce((sum, c) => sum + countWords(c.text), 0); }
export function completeCount(project) { return project.chapters.filter(isComplete).length; }

export function draftText(chapter) { return chapter.blocks.map(b => b.reviewed ?? b.draft).join('\n\n'); }

// Una operación solo sustituye una cola completa. Nunca se corta prosa para
// forzar la extensión ni se rellenan palabras por medios mecánicos.
export function adjustmentWindow(text, target = WORDS) {
  const current = countWords(text);
  const delta = target - current;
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

export function editorialFlags(text) {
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
  return rules.filter(([rule]) => rule.test(text)).map(([, message]) => message);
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
  // Actualizar una sola vez el modelo predeterminado de versiones anteriores.
  // Las elecciones que se guarden a partir de esta versión se conservan.
  if (raw.modelDefaultsVersion !== 3 && ['qwen/qwen3.8-27b', 'z-ai/glm-5.3-flash'].includes(p.model)) p.model = DEFAULT_MODEL;
  if (!/^[\w.-]+\/[\w.\-:/]+$/u.test(p.model)) throw new Error('Identificador de modelo inválido.');
  p.editorialReview = raw.editorialReview !== false;
  if (!Array.isArray(raw.chapters) || ![0, CHAPTERS].includes(raw.chapters.length)) throw new Error('El proyecto debe tener cero o diez capítulos.');
  p.chapters = raw.chapters.map((c, i) => {
    if (!c || c.index !== i || !['draft', 'review', 'adjust', 'remember', 'complete'].includes(c.stage)) throw new Error('Estado de capítulo inválido.');
    if (!Array.isArray(c.blocks) || c.blocks.length > 8) throw new Error('Bloques de capítulo inválidos.');
    const blocks = c.blocks.map(b => ({ draft: string(b.draft, 24000, 'borrador'),
      ...(typeof b.reviewed === 'string' ? { reviewed: string(b.reviewed, 24000, 'revisión') } : {}) }));
    const text = string(c.text, 80000, 'capítulo');
    const memory = string(c.memory, 3000, 'memoria');
    if (!Number.isInteger(c.reviewIndex) || c.reviewIndex < 0 || c.reviewIndex > blocks.length) throw new Error('Índice de revisión inválido.');
    if (c.stage === 'complete' && (countWords(text) !== WORDS || !memory.trim())) throw new Error('Un capítulo completo debe tener 2500 palabras y una memoria de continuidad.');
    return { index: i, title: string(c.title, 240, 'título de capítulo'), stage: c.stage, blocks,
      reviewIndex: c.reviewIndex, text, memory, adjustmentAttempts: 0, edited: c.edited === true,
      pendingExpansion: string(c.pendingExpansion ?? '', 24000, 'ampliación pendiente') };
  });
  if (p.chapters.length) {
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

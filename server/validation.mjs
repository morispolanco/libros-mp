import { HttpError } from './http.mjs';
import { MAX_SECTIONS } from '../public/js/editorial.mjs';
import { BLOCK_WORDS } from '../public/js/domain.mjs';

function text(value, min, max, name) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) throw new HttpError(400, `Campo inválido: ${name}.`);
  return value.trim();
}
export function validatePayload(raw) {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, 'Solicitud inválida.');
  if (!['plan', 'draft', 'review', 'adjust', 'remember', 'prologue', 'prologue_adjust', 'bibliography'].includes(raw.action)) throw new HttpError(400, 'Operación desconocida.');
  const p = raw.project;
  if (!p || typeof p !== 'object') throw new HttpError(400, 'Falta el proyecto.');
  const model = text(p.model, 3, 180, 'modelo');
  if (!/^[\w.-]+\/[\w.\-:/]+$/u.test(model)) throw new HttpError(400, 'Use el identificador proveedor/modelo de OpenRouter.');
  if (!Array.isArray(p.toc) || p.toc.length !== 10) throw new HttpError(400, 'Se requieren diez capítulos.');
  if (p.chapterDescriptions !== undefined && (!Array.isArray(p.chapterDescriptions) || p.chapterDescriptions.length !== 10)) throw new HttpError(400, 'Descripciones de capítulos inválidas.');
  const project = { model, applyKdp: p.applyKdp !== false, title: text(p.title, 1, 240, 'título'), author: text(p.author ?? '', 0, 160, 'autor'),
    subtitle: text(p.subtitle ?? '', 0, 400, 'subtítulo'),
    description: text(p.description ?? '', 0, 10000, 'descripción'),
    toc: p.toc.map(t => text(t, 1, 240, 'índice')),
    chapterDescriptions: (p.chapterDescriptions ?? Array(10).fill('')).map(t => text(t, 0, 1500, 'descripción de capítulo')),
    manual: text(p.manual, 100, 80000, 'manual'), genre: text(p.genre, 1, 160, 'género'),
    audience: text(p.audience, 1, 2000, 'lector'), variety: text(p.variety, 1, 200, 'variedad'),
    treatment: text(p.treatment, 1, 100, 'tratamiento'),
    instructions: text(p.instructions ?? '', 0, 10000, 'indicaciones'), sources: text(p.sources ?? '', 0, 20000, 'fuentes'),
    opening: text(p.opening ?? '', 0, 4000, 'párrafo inicial'), plan: text(p.plan ?? '', 0, 16000, 'plan') };
  const d = raw.detail ?? {};
  const detail = { chapterText: text(d.chapterText ?? '', 0, 80000, 'texto'),
    block: text(d.block ?? '', 0, 24000, 'bloque'), memories: text(d.memories ?? '', 0, 30000, 'continuidad'),
    prefix: text(d.prefix ?? '', 0, 80000, 'prefijo'), tail: text(d.tail ?? '', 0, 80000, 'cola'),
    mode: d.mode === 'sentence' ? 'sentence' : 'paragraphs' };
  if (!['plan', 'prologue', 'prologue_adjust', 'bibliography'].includes(raw.action)) {
    if (!Number.isInteger(d.chapterIndex) || d.chapterIndex < 0 || d.chapterIndex > 9) throw new HttpError(400, 'Capítulo inválido.');
    detail.chapterIndex = d.chapterIndex;
  }
  if (raw.action === 'draft') {
    if (!Number.isInteger(d.blockIndex) || d.blockIndex < 0 || d.blockIndex >= MAX_SECTIONS) throw new HttpError(400, 'Sección inválida.');
    detail.blockIndex = d.blockIndex;
    detail.target = BLOCK_WORDS;
  }
  if (['adjust', 'prologue_adjust'].includes(raw.action)) {
    if (!Number.isInteger(d.target) || d.target < 8 || d.target > 1200) throw new HttpError(400, 'Extensión de ajuste inválida.');
    detail.target = d.target;
  }
  if (raw.action === 'review' && !detail.block) throw new HttpError(400, 'Falta el bloque para revisar.');
  if (raw.action === 'review' && d.blockIndex !== undefined) {
    if (!Number.isInteger(d.blockIndex) || d.blockIndex < 0 || d.blockIndex >= MAX_SECTIONS) throw new HttpError(400, 'Sección inválida.');
    detail.blockIndex = d.blockIndex;
  }
  if (['remember'].includes(raw.action) && !detail.chapterText) throw new HttpError(400, 'Falta el capítulo.');
  return { action: raw.action, project, detail };
}

import { chapterBlocks } from './editorial.mjs';

// Tamaño técnico del mensaje de estructura; no se fija una cantidad de secciones.
export const MAX_OUTLINE_CHARS = 60000;

export function normalizeSectionPlan(value, {allowEmpty = false} = {}) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) throw new Error('El esquema debe incluir las secciones necesarias para el capítulo.');
  if (JSON.stringify(value).length > MAX_OUTLINE_CHARS) throw new Error('El esquema supera el tamaño técnico de una operación.');
  const plan = value.map(item => {
    const title = typeof item === 'string' ? item : item?.title;
    const purpose = typeof item === 'object' && item !== null ? item.purpose ?? '' : '';
    if (typeof title !== 'string' || !title.trim() || title.length > 240 || /[\r\n]/u.test(title)
      || typeof purpose !== 'string' || purpose.length > 2000) throw new Error('El esquema contiene una sección sin título válido o con una descripción demasiado extensa.');
    return {title:title.trim().replace(/^#{1,6}\s+/u,''),purpose:purpose.trim()};
  });
  if (plan.some(item => !item.title)) throw new Error('Cada sección necesita un título.');
  if (JSON.stringify(plan).length > MAX_OUTLINE_CHARS) throw new Error('El esquema supera el tamaño técnico de una operación. Se conserva el capítulo; puede reintentar o revisar sus indicaciones.');
  return plan;
}

export function parseSectionPlan(text) {
  const source = String(text).trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/iu,'$1');
  let value;
  try {value=JSON.parse(source);} catch {throw new Error('La IA no devolvió un esquema de secciones válido. El avance se conserva; puede reanudar o pasar al siguiente capítulo.');}
  return normalizeSectionPlan(Array.isArray(value) ? value : value?.sections);
}

export function sectionTitle(text, fallback = '') {
  return chapterBlocks(text).find(block => block.type === 'heading')?.text || fallback;
}

export function preserveWrittenSections(plan, blocks) {
  if (plan.length < blocks.length) throw new Error('El esquema no puede eliminar secciones ya escritas. Se conserva el borrador; puede reanudar.');
  for (let i=0;i<blocks.length;i++) {
    const title=sectionTitle(blocks[i].reviewed ?? blocks[i].draft);
    if (title && title.toLocaleLowerCase('es') !== plan[i].title.toLocaleLowerCase('es')) throw new Error('El esquema cambió el orden o los títulos de las secciones ya escritas. Se conserva el borrador; puede reanudar.');
  }
}

export function existingSectionPlan(chapter) {
  const headings=chapterBlocks(chapter.text).filter(block=>block.type==='heading');
  if (headings.length) return headings.map(block=>({title:block.text,purpose:''}));
  if (!chapter.edited && chapter.blocks.length) return chapter.blocks.map((block,i)=>({title:sectionTitle(block.reviewed ?? block.draft,`Sección ${i+1}`),purpose:''}));
  return chapter.text.trim() ? [{title:chapter.title,purpose:''}] : [];
}

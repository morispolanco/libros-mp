export const BUNDLED_MANUAL_NAME = 'Manual de Moris Polanco · v1.5';
export const SECTIONS_PER_CHAPTER = 4;
export const MAX_SECTIONS = 5;
export const KDP_MARKER = 'OPTIMIZACIÓN EDITORIAL PARA NO FICCIÓN EN KINDLE DIRECT PUBLISHING (KDP)';
export const KDP_LAYOUT_MARKER = 'EDICIÓN Y MAQUETACIÓN DE LIBROS DE NO FICCIÓN PARA KDP';
export const KDP_STYLE_SECTION = `## 6. ${KDP_MARKER}
- Muestra gratuita (Capítulo 1): entra directamente en el problema o la tesis desde el primer párrafo, sin preámbulos genéricos ni elogios al propio libro. Declara alcance y no-alcance al inicio.
- Legibilidad en pantalla: mantén párrafos equilibrados (entre 60 y 110 palabras) y evita muros de texto de más de 140 palabras. Inserta un subtítulo de tercer nivel (###) informativo y en capitalización española cada 500 a 650 palabras.
- Progresión sin repeticiones: cada capítulo desarrolla una sola tesis central y da por sentado lo ya demostrado en capítulos anteriores; prohíbe redefinir el tema del libro al comienzo de cada capítulo.
- Profundidad y credibilidad: incluye en cada capítulo al menos una distinción conceptual clara («no X, sino Y»), un ejemplo concreto (rotulado explícitamente como hipótesis si es imaginado) y una objeción o límite práctico antes del cierre.
- Formato compatible con Kindle: evita tablas anchas (máximo 2 o 3 columnas) y usa listas solo cuando aporten claridad real con un patrón sintáctico uniforme.
- Cierre con impulso: concluye cada capítulo reformulando la tesis o la decisión práctica (sin moralejas genéricas) y deja tendida de forma natural la cuestión del capítulo siguiente.`;

export function isKdpNonfiction(genre) {
  return ['Ensayo humanístico', 'Divulgación', 'Libro práctico', 'Texto académico', 'Reportaje periodístico'].includes(genre);
}
export function isKdpEnabled(project) { return project.applyKdp !== false && isKdpNonfiction(project.genre); }
function isKdpHeading(line) {
  if (!/^##\s/u.test(line)) return false;
  const heading = line.toLocaleUpperCase('es');
  return heading.includes(KDP_MARKER) || heading.includes(KDP_LAYOUT_MARKER);
}
export function generationManual(manual, enabled) {
  if (enabled) {
    const text = manual.split('\n').some(isKdpHeading) ? manual : `${manual}\n\n${KDP_STYLE_SECTION}`;
    // La edición actual organiza los subtítulos por contenido y conserva el
    // manual original en el proyecto, sin imponer un tope indirecto al capítulo.
    return text.replace(/cada 500 a 650 palabras\./giu, 'cuando cambie el tema, según la progresión del contenido y con un máximo de cinco secciones por capítulo.');
  }
  const lines = []; let omit = false;
  for (const line of manual.split('\n')) {
    if (/^#{1,2}\s/u.test(line)) omit = isKdpHeading(line);
    if (!omit) lines.push(line);
  }
  return lines.join('\n').trim();
}

export function sectionCount(text = '') {
  const headings = String(text).match(/^\s{0,3}#{1,6}\s+\S/gm)?.length ?? 0;
  return headings || (String(text).trim() ? 1 : 0);
}

// Sustituir solo el manual predeterminado antiguo; los manuales personalizados
// conservan su texto. Las pautas KDP se añaden también a la petición del modelo.
export function refreshBundledManual(project, manual) {
  const previous = ['Manual de Moris Polanco · v1.4', 'Manual de Moris Polanco · v1.5 (KDP)', BUNDLED_MANUAL_NAME].includes(project.manualName)
    && project.manual.startsWith('# Manual de estilo para la escritura de textos en español');
  if (!manual || (project.manual && !previous)) return false;
  if (project.manual === manual && project.manualName === BUNDLED_MANUAL_NAME) return false;
  project.manual = manual; project.manualName = BUNDLED_MANUAL_NAME;
  return true;
}

// Analizar solo los subtítulos de nivel 3. El contenido se presenta como texto,
// nunca como HTML. Los offsets permiten ajustar el final sin borrar subtítulos.
export function chapterBlocks(source = '') {
  const text = String(source).replace(/\r\n?/g, '\n');
  const blocks = []; let lines = [], start = 0, end = 0;
  const flush = () => {
    if (lines.length) blocks.push({ type: 'paragraph', text: lines.join('\n').trim(), start, end });
    lines = [];
  };
  for (const match of text.matchAll(/[^\n]+|\n/g)) {
    // Los saltos vacíos que siguen a una línea son separadores, no párrafos.
    if (match[0] === '\n') {
      const at = match.index;
      if (at === 0 || text[at - 1] === '\n') flush();
      continue;
    }
    const line = match[0], heading = line.match(/^\s*###(?!#)\s+(.+?)\s*$/u);
    if (!line.trim()) { flush(); continue; }
    if (heading) {
      flush(); blocks.push({ type: 'heading', level: 3, text: heading[1], start: match.index, end: match.index + line.length });
    } else {
      if (!lines.length) start = match.index;
      lines.push(line); end = match.index + line.length;
    }
  }
  flush(); return blocks;
}

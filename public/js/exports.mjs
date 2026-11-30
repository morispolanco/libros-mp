import { isBookComplete } from './domain.mjs';
import { chapterBlocks } from './editorial.mjs';
const encode = text => new TextEncoder().encode(text);
const escapeXML = text => String(text).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c])
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

export function slug(title) {
  return String(title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'libro';
}
export function plainBook(project, markdown = false) {
  const h = level => markdown ? '#'.repeat(level) + ' ' : '';
  const pieces = [`${h(1)}${project.title}`, ...(project.subtitle ? [project.subtitle] : []), ...(project.author ? [project.author] : []),
    ...(isBookComplete(project) && !project.bibliography?.needsSources ? [] : ['BORRADOR EN CURSO']),
    `${h(2)}Índice`, 'Prólogo', ...project.chapters.map((c, i) => `${i + 1}. ${c.title}`), 'Fuentes consultadas',
    `${h(2)}Prólogo`, project.prologue?.text || '[Prólogo pendiente]'];
  for (const c of project.chapters) pieces.push(`${h(2)}Capítulo ${c.index + 1}. ${c.title}`,
    ...(c.description ? [c.description] : []),
    ...(c.skipped ? ['[Capítulo pendiente de retomar]'] : []),
    c.text ? (markdown ? c.text : chapterBlocks(c.text).map(block => block.text).join('\n\n')) : '[Capítulo pendiente]');
  pieces.push(`${h(2)}Fuentes consultadas`, markdown ? (project.bibliography?.text || '[Fuentes pendientes]')
    : (project.bibliography?.text || '[Fuentes pendientes]').replace(/\*([^*\n]+)\*/g, '$1'));
  return pieces.join('\n\n') + '\n';
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function concat(parts) {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0; for (const p of parts) { result.set(p, offset); offset += p.length; }
  return result;
}
export function zipFiles(files) {
  const local = [], central = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const filename = encode(name), data = typeof content === 'string' ? encode(content) : content;
    const crc = crc32(data), header = new Uint8Array(30), view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint16(6, 0x0800, true);
    view.setUint16(12, 33, true); view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true); view.setUint32(22, data.length, true); view.setUint16(26, filename.length, true);
    local.push(header, filename, data);
    const directory = new Uint8Array(46), dv = new DataView(directory.buffer);
    dv.setUint32(0, 0x02014b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 20, true);
    dv.setUint16(8, 0x0800, true); dv.setUint16(14, 33, true); dv.setUint32(16, crc, true);
    dv.setUint32(20, data.length, true); dv.setUint32(24, data.length, true); dv.setUint16(28, filename.length, true);
    dv.setUint32(42, offset, true); central.push(directory, filename);
    offset += header.length + filename.length + data.length;
  }
  const centralData = concat(central), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, central.length / 2, true); ev.setUint16(10, central.length / 2, true);
  ev.setUint32(12, centralData.length, true); ev.setUint32(16, offset, true);
  return concat([...local, centralData, end]);
}

function paragraph(text, style = '', breakBefore = false, italics = false) {
  const run = (value, italic = false) => `<w:r>${italic ? '<w:rPr><w:i/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXML(value)}</w:t></w:r>`;
  const runs = []; let at = 0;
  if (italics) for (const match of String(text).matchAll(/\*([^*\n]+)\*/g)) {
    runs.push(run(text.slice(at, match.index)), run(match[1], true)); at = match.index + match[0].length;
  }
  runs.push(run(String(text).slice(at)));
  return `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${breakBefore ? '<w:pageBreakBefore/>' : ''}</w:pPr>${runs.join('')}</w:p>`;
}
export function createDocx(project) {
  const body = [paragraph(project.title, 'Title'), ...(project.subtitle ? [paragraph(project.subtitle, 'Subtitle')] : []), paragraph(project.author || '', 'Author')];
  if (!isBookComplete(project) || project.bibliography?.needsSources) body.push(paragraph('Borrador en curso', 'Subtitle'));
  body.push(paragraph('Índice', 'Heading1', true));
  body.push(paragraph('Prólogo'));
  project.chapters.forEach(c => body.push(paragraph(`${c.index + 1}. ${c.title}`)));
  body.push(paragraph('Fuentes consultadas'), paragraph('Prólogo', 'Heading1', true));
  for (const block of chapterBlocks(project.prologue?.text || '[Prólogo pendiente]')) body.push(paragraph(block.text));
  for (const c of project.chapters) {
    body.push(paragraph(`Capítulo ${c.index + 1}. ${c.title}`, 'Heading1', true));
    if (c.description) body.push(paragraph(c.description, 'ChapterDescription'));
    if (c.skipped) body.push(paragraph('[Capítulo pendiente de retomar]', 'Subtitle'));
    for (const block of chapterBlocks(c.text || '[Capítulo pendiente]')) body.push(paragraph(block.text, block.type === 'heading' ? 'Heading3' : ''));
  }
  body.push(paragraph('Fuentes consultadas', 'Heading1', true));
  for (const entry of (project.bibliography?.text || '[Fuentes pendientes]').split(/\n\s*\n/)) body.push(paragraph(entry, 'Bibliography', false, true));
  return zipFiles({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/styles.xml': '<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="24"/><w:lang w:val="es-GT"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="56"/><w:color w:val="6B2439"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:i/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/><w:spacing w:before="240" w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="6B2439"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="2"/><w:spacing w:before="200" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="6B2439"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Author"><w:name w:val="Author"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Bibliography"><w:name w:val="Bibliography"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720" w:hanging="720"/><w:spacing w:after="140"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="ChapterDescription"><w:name w:val="Chapter Description"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:after="240"/></w:pPr><w:rPr><w:i/><w:sz w:val="22"/></w:rPr></w:style></w:styles>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`
  });
}

export function downloadFile(name, data, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

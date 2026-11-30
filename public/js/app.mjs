import { newProject, importProject, projectJSON, STORAGE_KEY, CHAPTERS, WORDS,
  parseToc, countWords, totalWords, completeCount, isComplete, editorialFlags } from './domain.mjs';
import { runBook } from './engine.mjs';
import { streamCompletion } from './transport.mjs';
import { slug, plainBook, createDocx, downloadFile } from './exports.mjs';
import { BUNDLED_MANUAL_NAME, chapterBlocks, isKdpNonfiction, sectionCount, refreshBundledManual } from './editorial.mjs';

const $ = id => document.getElementById(id);
const formFields = { title: 'book-title', subtitle: 'book-subtitle', description: 'book-description', author: 'book-author', tocText: 'book-toc', genre: 'book-genre',
  audience: 'book-audience', variety: 'book-variety', treatment: 'book-treatment', instructions: 'book-instructions',
  sources: 'book-sources', opening: 'book-opening' };
let project = newProject(), defaultManual = '', apiKey = '', validatedKey = '', validatedModel = '';
let running = false, editing = false, controller, selectedChapter = 0, activeTab = 'project';
let activityLabel = '', activityError = false, liveText = '', pendingStart = false;
let toastTimer, persistTimer, liveFrame, storageFailed = false, checking = false;
const number = n => n >= 10000 ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : String(n);
const locked = () => project.chapters.length > 0 || Boolean(project.plan);
const stageNames = { draft: 'Borrador en curso', review: 'Revisión de estilo', adjust: 'Ajuste de extensión',
  remember: 'Pendiente de memoria de continuidad', complete: 'Capítulo completo' };

function toast(message, error = false) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  $('toast').classList.toggle('error', error);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 10000 : 5000);
}
function persist() {
  project.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); storageFailed = false;
    $('save-status').textContent = 'Guardado en este navegador';
  } catch {
    if (!storageFailed) toast('El navegador no permite guardar el avance. Descargue una copia con «Guardar proyecto» antes de cerrar.', true);
    storageFailed = true; $('save-status').textContent = 'Sin guardar · descargue el proyecto';
  }
}
function persistSoon() { clearTimeout(persistTimer); persistTimer = setTimeout(persist, 350); }
function hydrateForm() {
  for (const [key, id] of Object.entries(formFields)) $(id).value = project[key];
  $('manual-text').value = project.manual;
  $('editorial-review').checked = project.editorialReview;
}
function setTab(tab) {
  if (editing && tab !== activeTab && !confirm('Hay cambios de edición sin guardar. ¿Desea descartarlos?')) return;
  if (editing && tab !== activeTab) editing = false;
  activeTab = tab;
  for (const panel of document.querySelectorAll('.tab-panel')) panel.hidden = panel.id !== `panel-${tab}`;
  for (const b of document.querySelectorAll('.main-nav [data-tab]')) {
    b.classList.toggle('active', b.dataset.tab === tab);
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (tab === 'manuscript') renderReader();
}
function renderMeta() {
  const toc = parseToc(project.tocText), done = completeCount(project), words = totalWords(project);
  $('breadcrumb-title').textContent = project.title.trim() || 'Nuevo libro';
  $('cover-title').textContent = project.title.trim() || 'El comienzo de una idea';
  $('cover-subtitle').textContent = project.subtitle.trim();
  $('cover-subtitle').hidden = !project.subtitle.trim();
  $('cover-author').textContent = project.author.trim() || 'Un libro por escribir';
  $('toc-count').textContent = `${toc.length} de 10`;
  $('toc-count').classList.toggle('valid', toc.length === 10);
  $('toc-count').classList.toggle('invalid', toc.length > 10);
  $('side-completed').textContent = `${done}/10`;
  $('manual-caption').textContent = project.manualName;
  $('manual-name').textContent = project.manualName;
  $('manual-length').textContent = `${number(project.manual.length)} caracteres · ${number(countWords(project.manual))} palabras`;
  $('stat-chapters').replaceChildren(document.createTextNode(`${done} `));
  const small = document.createElement('small'); small.textContent = '/ 10'; $('stat-chapters').append(small);
  $('stat-words').textContent = number(words);
  $('stat-requests').textContent = number(project.stats.requests);
  $('stat-cost').textContent = project.stats.costReports > 0 ? `$${project.stats.cost.toFixed(3)}` : '—';
  $('cost-caption').textContent = project.stats.costReports > 0 ? 'USD comunicados por el proveedor' : 'coste registrado en USD';
  $('stat-cost').title = `${number(project.stats.promptTokens)} tokens de entrada; ${number(project.stats.completionTokens)} de salida. Los costes pueden ser parciales si el proveedor no los comunica.`;
  const frozen = locked();
  for (const input of document.querySelectorAll('[data-config]')) input.disabled = running || frozen;
  $('locked-note').hidden = !frozen;
  $('generate').disabled = running || !project.manual || done === CHAPTERS;
  $('generate').replaceChildren(document.createTextNode(running ? 'Escribiendo…' : done === CHAPTERS ? 'Libro terminado ✓' : frozen ? 'Continuar mi libro' : 'Escribir mi libro'));
  $('ready-label').textContent = done === CHAPTERS ? '25 000 palabras, con una estructura completa' : frozen ? 'El avance está listo para continuar' : 'Su idea, con una estructura completa';
  $('new-book').disabled = running;
  $('import-project').disabled = running;
  $('connection-open').disabled = running;
  for (const id of ['export-docx', 'export-md', 'export-txt']) $(id).disabled = !project.chapters.some(c => c.text.trim());
  renderChapterList();
  renderActivity();
}
function renderChapterList() {
  const titles = project.chapters.length ? project.chapters.map(c => c.title) : parseToc(project.tocText);
  const list = document.createDocumentFragment();
  for (let i = 0; i < CHAPTERS; i++) {
    const c = project.chapters[i], button = document.createElement('button'); button.className = 'chapter-link';
    button.classList.toggle('selected', activeTab === 'manuscript' && selectedChapter === i);
    button.classList.toggle('done', Boolean(c && isComplete(c)));
    button.classList.toggle('in-progress', Boolean(c?.text && !isComplete(c)));
    button.title = titles[i] || `Capítulo ${i + 1}`;
    for (const [cls, text] of [['number', String(i + 1).padStart(2, '0')], ['chapter-name', titles[i] || `Capítulo ${i + 1}`], ['chapter-indicator', '']]) {
      const span = document.createElement('span'); span.className = cls; span.textContent = text; button.append(span);
    }
    button.addEventListener('click', () => selectChapter(i)); list.append(button);
  }
  $('chapter-list').replaceChildren(list);
}
function selectChapter(index) {
  if (editing && !confirm('Hay cambios sin guardar. ¿Desea descartarlos?')) return;
  editing = false; selectedChapter = index; setTab('manuscript'); renderChapterList(); renderReader();
}
function renderReader() {
  const c = project.chapters[selectedChapter];
  $('manuscript-empty').hidden = Boolean(c);
  $('chapter-workspace').hidden = !c;
  $('plan-details').hidden = !project.plan;
  $('plan-view').textContent = project.plan;
  if (!c) return;
  $('chapter-select').replaceChildren(...project.chapters.map((chapter, i) => {
    const option = document.createElement('option'); option.value = String(i); option.textContent = `${i + 1}. ${chapter.title}`; return option;
  }));
  $('chapter-select').value = String(selectedChapter);
  $('reader-number').textContent = `CAPÍTULO ${String(selectedChapter + 1).padStart(2, '0')}`;
  $('reader-title').textContent = c.title;
  $('reader-count').textContent = `${number(countWords(editing ? $('chapter-editor').value : c.text))} / 2500`;
  $('reader-count').classList.toggle('valid', countWords(c.text) === WORDS);
  $('reader-stage').textContent = stageNames[c.stage] + (c.edited ? ' · con edición manual' : '');
  $('reader-sections').textContent = `${sectionCount(c.text)} secciones internas · máximo 5`;
  $('edit-chapter').hidden = editing; $('edit-chapter').disabled = running || !c.text;
  $('save-chapter').hidden = !editing; $('cancel-edit').hidden = !editing;
  $('chapter-editor').hidden = !editing; $('reader-content').hidden = editing;
  if (!editing) {
    const fragment = document.createDocumentFragment();
    for (const block of chapterBlocks(c.text || 'El texto aparecerá cuando se acepte la primera sección del capítulo.')) {
      const p = document.createElement(block.type === 'heading' ? 'h3' : 'p'); p.textContent = block.text;
      if (!c.text) p.className = 'placeholder'; fragment.append(p);
    }
    $('reader-content').replaceChildren(fragment);
  }
  const flags = editorialFlags(c.text, { kdp: isKdpNonfiction(project.genre), finished: ['remember', 'complete'].includes(c.stage) });
  $('editorial-flags').hidden = !flags.length;
  $('flags-list').replaceChildren(...flags.map(flag => { const li = document.createElement('li'); li.textContent = flag; return li; }));
}
function renderActivity() {
  const done = completeCount(project), words = totalWords(project);
  $('activity').hidden = !locked() && !running;
  $('activity').classList.toggle('running', running);
  $('activity').classList.toggle('error', activityError);
  $('activity-label').textContent = activityLabel || (done === CHAPTERS ? 'El manuscrito está completo.' : 'Su avance está guardado.');
  $('activity').querySelector('.eyebrow').textContent = running ? 'EL TALLER ESTÁ TRABAJANDO' : done === CHAPTERS ? 'MANUSCRITO TERMINADO' : 'SU TRABAJO SE CONSERVA';
  $('book-progress').value = Math.min(25000, words);
  $('progress-description').textContent = `${done} de 10 capítulos completos`;
  $('progress-words').textContent = `${number(words)} / 25 000 palabras`;
  $('pause').hidden = !running;
  $('resume').hidden = running || !locked() || done === CHAPTERS;
  $('live-details').hidden = !running;
}
function renderAll() { renderMeta(); renderReader(); }

function openConnection() {
  $('api-key').value = apiKey;
  const known = [...$('model-select').options].some(option => option.value === project.model);
  $('model-select').value = known ? project.model : 'custom';
  $('custom-model').value = known ? '' : project.model;
  $('custom-model-field').hidden = $('model-select').value !== 'custom';
  updateModelInfo();
  $('connection-result').textContent = '';
  $('connection-dialog').showModal();
}
function connectionValues() {
  const key = $('api-key').value.trim();
  const model = $('model-select').value === 'custom' ? $('custom-model').value.trim() : $('model-select').value;
  if (key.length < 16 || key.length > 512 || /\s/.test(key)) throw new Error('Introduzca una clave de API de OpenRouter.');
  if (!/^[\w.-]+\/[\w.\-:/]+$/u.test(model)) throw new Error('Use el identificador exacto proveedor/modelo.');
  return { key, model };
}
function updateModelInfo() {
  const model = $('model-select').value;
  $('model-info').textContent = model.endsWith(':free')
    ? 'Modelo gratuito sujeto a las cuotas de su cuenta. Un libro con revisión requiere al menos 91 solicitudes; puede pausar y reanudar.'
    : model === 'custom' ? 'Use un modelo que genere texto. Los modelos Embed y Rerank no redactan libros.'
      : 'GLM 5.3 Flash utiliza el saldo de su cuenta de OpenRouter.';
}
function showConnectionResult(message, error = false) {
  $('connection-result').textContent = message; $('connection-result').classList.toggle('error', error);
}
async function testConnection() {
  if (checking) return;
  try {
    const { key, model } = connectionValues(); checking = true; $('test-connection').disabled = true;
    showConnectionResult('Comprobando la clave y el catálogo de modelos…');
    const r = await fetch('/api/models', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(25000) });
    const data = await r.json(); if (!r.ok) throw new Error(data.error || 'No se pudo comprobar la conexión.');
    const found = data.models.find(m => m.id === model);
    if (!found) throw new Error(`La clave funciona, pero ${model} no figura en el catálogo actual. Revise el identificador; no se ha sustituido el modelo.`);
    validatedKey = key; validatedModel = model;
    const million = price => Number.isFinite(Number(price)) ? `$${(Number(price) * 1e6).toFixed(3)}` : 'sin datos';
    $('model-info').textContent = `${found.name} · Entrada ${million(found.inputPrice)} / salida ${million(found.outputPrice)} por millón de tokens. Tarifas de catálogo variables.`;
    const quota = model.endsWith(':free') && typeof data.freeDaily?.remaining === 'number'
      ? ` Solicitudes gratuitas restantes en la cuota diaria: ${data.freeDaily.remaining}${typeof data.freeDaily.limit === 'number' ? ` de ${data.freeDaily.limit}` : ''}.` : '';
    showConnectionResult(`Conexión comprobada. Modelo disponible.${quota}${!model.endsWith(':free') && typeof data.remaining === 'number' ? ` Límite restante de la clave: USD ${data.remaining.toFixed(2)}.` : ''}`);
  } catch (error) { showConnectionResult(error.message, true); }
  finally { checking = false; $('test-connection').disabled = false; }
}
function useConnection() {
  try {
    if (running) return;
    const { key, model } = connectionValues(); apiKey = key; project.model = model;
    $('connection-open').classList.add('connected');
    $('connection-label').textContent = validatedKey === key && validatedModel === model ? 'OpenRouter conectado' : 'Clave cargada';
    $('api-key').value = ''; $('connection-dialog').close(); persist();
    if (pendingStart) { pendingStart = false; startBook(); }
  } catch (error) { showConnectionResult(error.message, true); }
}

async function executeBook() {
  running = true; activityError = false; controller = new AbortController(); editing = false;
  $('activity-note').textContent = 'Mantenga esta pestaña abierta. Las secciones aceptadas se guardan; la que esté en curso se repetirá si lo interrumpe.';
  const onToken = text => {
    liveText = text;
    if (!liveFrame) liveFrame = setTimeout(() => { $('live-text').textContent = liveText; liveFrame = null; }, 120);
  };
  try {
    await runBook(project, {
      signal: controller.signal,
      complete: async (payload, signal) => {
        liveText = ''; $('live-text').textContent = ''; project.stats.requests++; persist(); renderMeta();
        return streamCompletion(payload, { apiKey, signal, onToken, onUsage(usage) {
          if (Number.isFinite(usage.promptTokens)) project.stats.promptTokens += Math.max(0, usage.promptTokens);
          if (Number.isFinite(usage.completionTokens)) project.stats.completionTokens += Math.max(0, usage.completionTokens);
          if (typeof usage.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0) { project.stats.cost += usage.cost; project.stats.costReports++; }
          persist();
        } });
      },
      checkpoint: () => { persist(); renderAll(); },
      status: value => { activityLabel = value.label; if (value.chapterIndex !== null) selectedChapter = value.chapterIndex; renderAll(); }
    });
    activityLabel = 'Libro terminado: 10 capítulos de 2500 palabras.';
    $('activity-note').textContent = 'El cómputo del cuerpo de los diez capítulos es exacto. Revise el contenido, las fuentes y las observaciones de estilo antes de publicar.';
    toast('Manuscrito completo. Ya puede descargarlo.'); setTab('manuscript');
  } catch (error) {
    if (controller.signal.aborted) {
      activityLabel = 'La escritura está en pausa.';
      $('activity-note').textContent = 'Se conservaron las secciones terminadas. Al reanudar, se repetirá la operación que estaba en curso.';
    } else {
      activityError = true; activityLabel = 'La escritura necesita atención.';
      $('activity-note').textContent = error.message; toast(error.message, true);
    }
  } finally {
    running = false; clearTimeout(liveFrame); liveFrame = null; persist(); renderAll();
  }
}
async function startBook() {
  if (running) return;
  if (editing) { toast('Guarde o cancele los cambios del capítulo antes de continuar.', true); return; }
  if (!project.title.trim()) { setTab('project'); $('book-title').focus(); toast('Escriba el título del libro.', true); return; }
  if (parseToc(project.tocText).length !== 10) { setTab('project'); $('book-toc').focus(); toast('El índice debe tener exactamente diez títulos, uno por línea.', true); return; }
  if (!project.manual.trim()) { toast('Espere a que se cargue el manual o importe uno.', true); return; }
  if (!apiKey) { pendingStart = true; openConnection(); return; }
  clearTimeout(persistTimer);
  if (!project.audience.trim()) project.audience = 'Público general interesado en el tema';
  if (!project.variety.trim()) project.variety = 'Español general';
  // Web Locks evita que dos pestañas generen sobre el mismo trabajo local.
  if (navigator.locks?.request) {
    await navigator.locks.request('arje.generacion', { ifAvailable: true }, async lock => {
      if (!lock) { toast('Ya hay una generación en otra pestaña de esta aplicación.', true); return; }
      await executeBook();
    });
  } else await executeBook();
}

for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { setTab(b.dataset.tab); renderChapterList(); });
$('chapter-select').addEventListener('change', () => selectChapter(Number($('chapter-select').value)));
for (const [key, id] of Object.entries(formFields)) $(id).addEventListener('input', () => {
  if (locked() || running) return;
  project[key] = $(id).value; persistSoon(); renderMeta();
});
$('editorial-review').addEventListener('change', () => { if (!locked()) { project.editorialReview = $('editorial-review').checked; persist(); } });
$('book-form').addEventListener('submit', e => { e.preventDefault(); startBook(); });
$('resume').addEventListener('click', startBook);
$('pause').addEventListener('click', () => controller?.abort());
$('connection-open').addEventListener('click', () => { pendingStart = false; openConnection(); });
$('model-select').addEventListener('change', () => { $('custom-model-field').hidden = $('model-select').value !== 'custom'; updateModelInfo(); });
$('test-connection').addEventListener('click', testConnection);
$('save-connection').addEventListener('click', useConnection);
$('toggle-key').addEventListener('click', () => {
  const show = $('api-key').type === 'password'; $('api-key').type = show ? 'text' : 'password';
  $('toggle-key').textContent = show ? 'Ocultar' : 'Ver'; $('toggle-key').setAttribute('aria-label', show ? 'Ocultar clave' : 'Mostrar clave');
});
$('connection-dialog').addEventListener('close', () => { $('api-key').value = ''; $('api-key').type = 'password'; $('toggle-key').textContent = 'Ver'; });
$('load-example').addEventListener('click', () => {
  if (locked()) return;
  if ((project.title || project.tocText) && !confirm('¿Sustituir el título y el índice actuales por el ejemplo?')) return;
  project.title = 'Pensar por cuenta propia';
  project.tocText = ['El oficio de preguntar', 'Lo que damos por supuesto', 'La razón y sus límites', 'Aprender a distinguir', 'La experiencia como criterio', 'El desacuerdo fecundo', 'Las trampas del lenguaje', 'Pensar con otros', 'Del juicio a la decisión', 'Una vida examinada'].map((t, i) => `${i + 1}. ${t}`).join('\n');
  hydrateForm(); persist(); renderAll();
});
$('new-book').addEventListener('click', () => {
  if (running) return;
  if ((project.title || project.chapters.length) && !confirm('Se abrirá un libro vacío. Antes de continuar, conserve el actual con «Guardar proyecto». ¿Desea continuar?')) return;
  clearTimeout(persistTimer); project = newProject(defaultManual); selectedChapter = 0; editing = false; activityLabel = ''; activityError = false;
  hydrateForm(); persist(); setTab('project'); renderAll();
});
$('edit-chapter').addEventListener('click', () => {
  if (running) return;
  editing = true; $('chapter-editor').value = project.chapters[selectedChapter].text; renderReader(); $('chapter-editor').focus();
});
$('chapter-editor').addEventListener('input', () => {
  const n = countWords($('chapter-editor').value); $('reader-count').textContent = `${number(n)} / 2500`; $('reader-count').classList.toggle('valid', n === WORDS);
});
$('cancel-edit').addEventListener('click', () => { editing = false; renderReader(); });
$('save-chapter').addEventListener('click', () => {
  const c = project.chapters[selectedChapter], text = $('chapter-editor').value.trim();
  if (!text) return toast('El capítulo no puede quedar vacío.', true);
  c.text = text; c.stage = countWords(text) === WORDS ? 'remember' : 'adjust'; c.memory = ''; c.edited = true; c.pendingExpansion = '';
  editing = false; persist(); renderAll();
  toast('Edición guardada. Reanude para comprobar la extensión y actualizar la continuidad. Revise también los capítulos posteriores.');
});
$('manual-text').addEventListener('input', () => {
  if (locked()) return;
  project.manual = $('manual-text').value; project.manualName = 'Manual personalizado'; persistSoon(); renderMeta();
});
$('import-manual').addEventListener('click', () => $('manual-file').click());
$('manual-file').addEventListener('change', async () => {
  const file = $('manual-file').files[0]; $('manual-file').value = '';
  if (!file || locked()) return;
  try {
    if (!/\.(md|txt)$/i.test(file.name) || file.size > 250000) throw new Error('Use un archivo .md o .txt de hasta 250 kB.');
    const text = await file.text(); if (text.trim().length < 100 || text.length > 80000) throw new Error('El manual debe tener entre 100 y 80 000 caracteres.');
    project.manual = text; project.manualName = file.name.slice(0, 240); hydrateForm(); persist(); renderAll(); toast('Manual incorporado al proyecto.');
  } catch (error) { toast(error.message, true); }
});
$('restore-manual').addEventListener('click', () => {
  if (locked() || !defaultManual) return;
  if (project.manual !== defaultManual && !confirm('¿Sustituir el manual personalizado por el manual base de Moris Polanco con las pautas KDP?')) return;
  project.manual = defaultManual; project.manualName = BUNDLED_MANUAL_NAME; hydrateForm(); persist(); renderAll();
});
$('backup-project').addEventListener('click', () => {
  try { downloadFile(`${slug(project.title)}-proyecto.json`, projectJSON(project), 'application/json;charset=utf-8'); }
  catch (error) { toast(error.message, true); }
});
$('import-project').addEventListener('click', () => { if (!running) $('project-file').click(); });
$('project-file').addEventListener('change', async () => {
  const file = $('project-file').files[0]; $('project-file').value = '';
  if (!file || running) return;
  try {
    if (file.size > 3000000) throw new Error('El archivo de proyecto supera los 3 MB.');
    const imported = importProject(JSON.parse(await file.text()));
    if ((project.title || project.chapters.length) && !confirm('¿Sustituir el proyecto abierto por este archivo? Conserve antes una copia del actual.')) return;
    clearTimeout(persistTimer); project = imported; refreshBundledManual(project, defaultManual); selectedChapter = 0; editing = false; activityLabel = ''; activityError = false;
    hydrateForm(); persist(); renderAll(); setTab(project.chapters.length ? 'manuscript' : 'project'); toast('Proyecto recuperado. Puede continuar desde su última sección guardada.');
  } catch (error) { toast(`No se pudo abrir el proyecto: ${error.message}`, true); }
});
for (const [id, extension, format] of [['export-docx', 'docx'], ['export-md', 'md', true], ['export-txt', 'txt', false]]) {
  $(id).addEventListener('click', () => {
    if (!project.chapters.some(c => c.text)) return;
    const name = `${slug(project.title)}${completeCount(project) < CHAPTERS ? '-borrador' : ''}.${extension}`;
    downloadFile(name, extension === 'docx' ? createDocx(project) : plainBook(project, format), extension === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain;charset=utf-8');
    $('export-menu').open = false;
  });
}
window.addEventListener('beforeunload', e => {
  if (running || editing) { e.preventDefault(); e.returnValue = ''; }
  else { clearTimeout(persistTimer); persist(); }
});
// Otra pestaña puede recuperar la última versión, pero nunca pisa una edición.
window.addEventListener('storage', e => {
  if (e.key !== STORAGE_KEY || !e.newValue || running || editing) return;
  try { project = importProject(JSON.parse(e.newValue)); if (refreshBundledManual(project, defaultManual)) persist(); hydrateForm(); renderAll(); }
  catch { /* Mantener el proyecto local si la otra pestaña aún está escribiendo. */ }
});

try {
  const stored = localStorage.getItem(STORAGE_KEY); if (stored) project = importProject(JSON.parse(stored));
} catch { toast('No se pudo recuperar el proyecto del navegador. Si tiene una copia JSON, ábrala con «Abrir proyecto».', true); }
hydrateForm(); renderAll();
try {
  const r = await fetch('/manual-estilo.md'); if (!r.ok) throw new Error(); defaultManual = await r.text();
  if (refreshBundledManual(project, defaultManual)) { hydrateForm(); persist(); renderAll(); }
} catch { if (!project.manual) toast('No se pudo cargar el manual. Puede importarlo en la sección Manual de estilo.', true); }

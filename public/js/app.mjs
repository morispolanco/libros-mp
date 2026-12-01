import { newProject, importProject, projectJSON, STORAGE_KEY, CHAPTERS,
  parseToc, countWords, manuscriptWords, completeCount, isComplete, isBookComplete, acceptablePrologueWords, skipChapter, editorialFlags } from './domain.mjs';
import { runBook } from './engine.mjs';
import { streamCompletion } from './transport.mjs';
import { batchCompletion, acknowledgeBatch } from './batch.mjs';
import { isBatchModel, baseModel, validBatchId } from './models.mjs';
import { existingSectionPlan } from './outline.mjs';
import { slug, plainBook, createDocx, downloadFile } from './exports.mjs';
import { BUNDLED_MANUAL_NAME, chapterBlocks, isKdpEnabled, sectionCount, refreshBundledManual } from './editorial.mjs';

const $ = id => document.getElementById(id);
const formFields = { title: 'book-title', subtitle: 'book-subtitle', description: 'book-description', author: 'book-author', tocText: 'book-toc', genre: 'book-genre',
  audience: 'book-audience', variety: 'book-variety', treatment: 'book-treatment', instructions: 'book-instructions',
  sources: 'book-sources', opening: 'book-opening' };
let project = newProject(), defaultManual = '', apiKey = '', validatedKey = '', validatedModel = '';
let running = false, editing = false, controller, selectedChapter = 0, activeTab = 'project';
let activityLabel = '', activityError = false, liveText = '', pendingStart = false;
let currentChapterIndex = null, pendingSkipIndex = null;
let toastTimer, persistTimer, liveFrame, storageFailed = false, checking = false;
const number = n => n >= 10000 ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : String(n);
const locked = () => project.chapters.length > 0 || Boolean(project.plan);
const stageNames = { outline: 'Esquema de secciones', draft: 'Borrador en curso', review: 'Revisión de estilo', adjust: 'Preparando la continuidad',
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
    return true;
  } catch {
    if (!storageFailed) toast('El navegador no permite guardar el avance. Descargue una copia con «Guardar proyecto» antes de cerrar.', true);
    storageFailed = true; $('save-status').textContent = 'Sin guardar · descargue el proyecto';
    return false;
  }
}
function persistSoon() { clearTimeout(persistTimer); persistTimer = setTimeout(persist, 350); }
function mountChapterDescriptions() {
  for (let i = 0; i < CHAPTERS; i++) {
    const label = document.createElement('label'); label.id = `chapter-description-label-${i}`; label.htmlFor = `chapter-description-${i}`;
    const field = document.createElement('textarea'); field.id = `chapter-description-${i}`; field.rows = 2; field.maxLength = 1500;
    field.className = 'chapter-description-input'; field.setAttribute('data-config', ''); field.placeholder = 'Breve descripción del contenido. Si queda vacía, se completará al terminar el capítulo.';
    field.addEventListener('input', () => {
      if (running) return; project.chapterDescriptions[i] = field.value;
      if (project.chapters[i]) project.chapters[i].description = field.value;
      persistSoon(); renderReader();
    });
    $('chapter-description-fields').append(label, field);
  }
}
function hydrateForm() {
  for (const [key, id] of Object.entries(formFields)) $(id).value = project[key];
  $('manual-text').value = project.manual;
  $('editorial-review').checked = project.editorialReview;
  $('apply-kdp').checked = project.applyKdp;
  for (let i = 0; i < CHAPTERS; i++) $(`chapter-description-${i}`).value = project.chapterDescriptions[i];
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
  const toc = parseToc(project.tocText), done = completeCount(project), words = manuscriptWords(project), bookDone = isBookComplete(project);
  $('breadcrumb-title').textContent = project.title.trim() || 'Nuevo libro';
  $('cover-title').textContent = project.title.trim() || 'El comienzo de una idea';
  $('cover-subtitle').textContent = project.subtitle.trim();
  $('cover-subtitle').hidden = !project.subtitle.trim();
  $('cover-author').textContent = project.author.trim() || 'Un libro por escribir';
  $('toc-count').textContent = `${toc.length} de 10`;
  $('toc-count').classList.toggle('valid', toc.length === 10);
  $('toc-count').classList.toggle('invalid', toc.length > 10);
  for (let i = 0; i < CHAPTERS; i++) {
    $(`chapter-description-label-${i}`).textContent = `${i + 1}. ${toc[i] || 'Título pendiente'}`;
    if (document.activeElement !== $(`chapter-description-${i}`)) $(`chapter-description-${i}`).value = project.chapterDescriptions[i];
  }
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
  for (const input of document.querySelectorAll('[data-config]')) input.disabled = running || (frozen && !['book-sources', 'apply-kdp'].includes(input.id) && !input.classList.contains('chapter-description-input'));
  $('locked-note').hidden = !frozen;
  $('generate').disabled = running || !project.manual || bookDone;
  $('generate').replaceChildren(document.createTextNode(running ? 'Escribiendo…' : bookDone ? 'Generación terminada ✓' : frozen ? 'Continuar mi libro' : 'Escribir mi libro'));
  $('ready-label').textContent = bookDone ? `${number(words)} palabras de texto generadas` : frozen ? 'El avance está listo para continuar' : 'Su idea, con una estructura completa';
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
    button.classList.toggle('skipped', Boolean(c?.skipped));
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
  $('reader-description').textContent = c.description || '';
  $('reader-description').hidden = !c.description;
  $('reader-count').textContent = `${number(countWords(editing ? $('chapter-editor').value : c.text))} palabras`;
  $('reader-count').classList.toggle('valid', isComplete(c));
  $('reader-stage').textContent = (c.skipped ? 'Pendiente de retomar · ' : '') + stageNames[c.stage] + (c.edited ? ' · con edición manual' : '');
  $('reader-sections').textContent = `${sectionCount(c.text)} secciones escritas${c.sectionPlan?.length && ['outline','draft','review'].includes(c.stage) ? ` · ${c.sectionPlan.length} decididas por la IA` : ''}`;
  $('edit-chapter').hidden = editing; $('edit-chapter').disabled = running || !c.text;
  $('save-chapter').hidden = !editing; $('cancel-edit').hidden = !editing;
  $('skip-chapter').hidden = running || isComplete(c) || c.skipped;
  $('retake-chapter').hidden = running || !c.skipped;
  $('chapter-editor').hidden = !editing; $('reader-content').hidden = editing;
  if (!editing) {
    const fragment = document.createDocumentFragment();
    for (const block of chapterBlocks(c.text || 'El texto aparecerá cuando se acepte la primera sección del capítulo.')) {
      const p = document.createElement(block.type === 'heading' ? 'h3' : 'p'); p.textContent = block.text;
      if (!c.text) p.className = 'placeholder'; fragment.append(p);
    }
    $('reader-content').replaceChildren(fragment);
  }
  const flags = editorialFlags(c.text, { kdp: isKdpEnabled(project), finished: ['remember', 'complete'].includes(c.stage) });
  $('editorial-flags').hidden = !flags.length;
  $('flags-list').replaceChildren(...flags.map(flag => { const li = document.createElement('li'); li.textContent = flag; return li; }));
}
function renderActivity() {
  const done = completeCount(project), words = manuscriptWords(project), bookDone = isBookComplete(project);
  $('activity').hidden = !locked() && !running;
  $('activity').classList.toggle('running', running);
  $('activity').classList.toggle('error', activityError);
  $('activity-label').textContent = activityLabel || (bookDone ? 'La generación está terminada.' : 'Su avance está guardado.');
  $('activity').querySelector('.eyebrow').textContent = running ? 'EL TALLER ESTÁ TRABAJANDO' : bookDone ? 'GENERACIÓN TERMINADA' : 'SU TRABAJO SE CONSERVA';
  $('book-progress').max = CHAPTERS + 2;
  $('book-progress').value = done + Number(project.prologue.stage === 'complete') + Number(project.bibliography.stage === 'complete');
  $('progress-description').textContent = `${done} de 10 capítulos completos`;
  $('progress-words').textContent = `${number(words)} palabras escritas`;
  $('pause').hidden = !running;
  $('resume').hidden = running || !locked() || bookDone;
  const skipIndex = running ? currentChapterIndex : selectedChapter;
  const canSkip = skipIndex !== null && project.chapters[skipIndex] && !isComplete(project.chapters[skipIndex]) && !project.chapters[skipIndex].skipped;
  $('skip-active').hidden = !canSkip;
  $('live-details').hidden = !running;
}
function renderSupplement() {
  $('supplements').hidden = !locked();
  for (const [key, id] of [['prologue', 'prologue-editor'], ['bibliography', 'bibliography-editor']]) {
    if (document.activeElement !== $(id)) $(id).value = project[key].text;
    $(id).disabled = running;
  }
  $('prologue-count').textContent = `${countWords(project.prologue.text)} palabras · objetivo 800 (750–850)`;
  $('bibliography-note').textContent = project.bibliography.needsSources
    ? 'Faltan fuentes o datos bibliográficos. Complete las fuentes consultadas en Proyecto o edite aquí las referencias comprobadas.'
    : 'Sistema Chicago de notas y bibliografía. Compruebe los datos antes de publicar.';
}
function renderBatches() {
  $('batch-jobs-panel').hidden = !project.batchJobs.length;
  $('batch-jobs-count').textContent = `(${project.batchJobs.length})`;
  const previous = $('batch-job-select').value;
  const labels = {plan:'Plan editorial',outline:'Esquema de secciones',draft:'Redacción',review:'Revisión',remember:'Continuidad',prologue:'Prólogo',prologue_adjust:'Ajuste del prólogo',bibliography:'Fuentes consultadas'};
  $('batch-job-select').replaceChildren(...project.batchJobs.map(job => {
    const option = document.createElement('option');option.value=job.fingerprint;
    option.textContent = `${labels[job.action]}${job.chapterIndex !== null ? ` · capítulo ${job.chapterIndex+1}` : ''}${job.blockIndex !== null ? ` · sección ${job.blockIndex+1}` : ''}`;
    return option;
  }));
  if(project.batchJobs.some(job => job.fingerprint === previous)) $('batch-job-select').value=previous;
  const job = project.batchJobs.find(job => job.fingerprint === $('batch-job-select').value);
  $('batch-job-reference').textContent = job ? `${job.id || 'Envío sin confirmar'} · operación ${job.requestId}` : '';
  if(document.activeElement !== $('batch-recovery-id')) $('batch-recovery-id').value=job?.id || '';
  for(const id of ['batch-job-select','batch-recovery-id','batch-link','batch-forget']) $(id).disabled=running;
}
function renderAll() { renderMeta(); renderReader(); renderSupplement(); renderBatches(); }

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
    ? 'Modelo gratuito sujeto a las cuotas de su cuenta. La cantidad de solicitudes depende de las secciones que decida la IA; puede pausar y reanudar.'
    : isBatchModel(model) ? 'Procesamiento por lotes, sin transmisión en directo. Cada operación puede tardar hasta 24 horas. Se guarda el identificador para pausar y reanudar sin volver a enviarla.'
    : model === 'custom' ? 'Use un modelo que genere texto. Los modelos Embed y Rerank no redactan libros.'
      : `${$('model-select').selectedOptions[0].textContent} utiliza el saldo de su cuenta de OpenRouter.`;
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
    const found = data.models.find(m => m.id === model) ?? (isBatchModel(model) ? data.models.find(m => m.id === baseModel(model)) : null);
    if (!found) throw new Error(`La clave funciona, pero ${model} no figura en el catálogo actual. Revise el identificador; no se ha sustituido el modelo.`);
    validatedKey = key; validatedModel = model;
    const million = price => Number.isFinite(Number(price)) ? `$${(Number(price) * 1e6).toFixed(3)}` : 'sin datos';
    const baseOnly = found.id !== model;
    $('model-info').textContent = baseOnly ? 'El modelo base figura en el catálogo. La disponibilidad y la tarifa de la variante por lotes se confirman al enviarla; no se sustituirá por una solicitud en directo.'
      : `${found.name} · Entrada ${million(found.inputPrice)} / salida ${million(found.outputPrice)} por millón de tokens. Tarifas de catálogo variables.${isBatchModel(model) ? ' Resultado diferido por lotes.' : ''}`;
    const quota = model.endsWith(':free') && typeof data.freeDaily?.remaining === 'number'
      ? ` Solicitudes gratuitas restantes en la cuota diaria: ${data.freeDaily.remaining}${typeof data.freeDaily.limit === 'number' ? ` de ${data.freeDaily.limit}` : ''}.` : '';
    showConnectionResult(`Conexión comprobada. ${baseOnly ? 'Modelo base disponible; la modalidad por lotes se confirmará al enviarla.' : 'Modelo disponible.'}${quota}${!model.endsWith(':free') && typeof data.remaining === 'number' ? ` Límite restante de la clave: USD ${data.remaining.toFixed(2)}.` : ''}`);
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
    if (pendingStart) { const auto = pendingStart === 'skip'; pendingStart = false; startBook(auto); }
  } catch (error) { showConnectionResult(error.message, true); }
}

function passChapter(index) {
  if (index === null || !project.chapters[index] || isComplete(project.chapters[index])) return;
  if (running) { pendingSkipIndex = index; controller.abort(); return; }
  if (editing && selectedChapter === index && $('chapter-editor').value.trim()) {
    const c = project.chapters[index]; c.text = $('chapter-editor').value.trim();
    c.stage = 'remember'; c.memory = ''; c.edited = true; c.pendingExpansion = ''; c.sectionPlan = existingSectionPlan(c);
  }
  skipChapter(project, index); editing = false; persist(); renderAll(); startBook(true);
}

async function executeBook() {
  let continueNext = false, resolvedBatchFingerprint = null; currentChapterIndex = null;
  running = true; activityError = false; controller = new AbortController(); editing = false;
  $('activity-note').textContent = isBatchModel(project.model) ? 'Las operaciones por lotes se envían una a una. Su identificador se guarda; pausar o cerrar conserva la consulta pendiente, mientras OpenRouter continúa procesándola.'
    : 'Mantenga esta pestaña abierta. Las secciones aceptadas se guardan; la que esté en curso se repetirá si lo interrumpe.';
  const onToken = text => {
    liveText = text;
    if (!liveFrame) liveFrame = setTimeout(() => { $('live-text').textContent = liveText; liveFrame = null; }, 120);
  };
  try {
    await runBook(project, {
      signal: controller.signal,
      complete: async (payload, signal) => {
        liveText = ''; $('live-text').textContent = '';
        const onUsage = usage => {
          if (Number.isFinite(usage.promptTokens)) project.stats.promptTokens += Math.max(0, usage.promptTokens);
          if (Number.isFinite(usage.completionTokens)) project.stats.completionTokens += Math.max(0, usage.completionTokens);
          if (typeof usage.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0) { project.stats.cost += usage.cost; project.stats.costReports++; }
          persist();
        };
        if (isBatchModel(payload.project.model)) {
          const text = await batchCompletion(payload, {project,apiKey,signal,onUsage,
            onSubmit:()=>{project.stats.requests++;persist();renderMeta();},
            onChange:()=>{const saved=persist();renderAll();return saved;},
            onReady:fingerprint=>{resolvedBatchFingerprint=fingerprint;},
            onState:batch=>{ $('activity-note').textContent=`Lote ${batch.id} en espera de resultado. Puede pausar, cerrar o pasar de capítulo; el lote continúa en OpenRouter y su referencia queda guardada.`; }
          });
          onToken(text);return text;
        }
        project.stats.requests++;persist();renderMeta();
        return streamCompletion(payload,{apiKey,signal,onToken,onUsage});
      },
      checkpoint: () => { if(resolvedBatchFingerprint){acknowledgeBatch(project,resolvedBatchFingerprint);resolvedBatchFingerprint=null;} persist(); renderAll(); },
      status: value => { activityLabel = value.label; currentChapterIndex = value.chapterIndex; if (value.chapterIndex !== null) selectedChapter = value.chapterIndex; renderAll(); }
    });
    $('activity-note').textContent = project.bibliography.needsSources ? 'Se conservó el borrador. Faltan fuentes consultadas o datos bibliográficos; puede completarlos en Proyecto o en el apartado de fuentes.' : 'Revise el contenido, las fuentes y las observaciones de estilo antes de publicar. Los capítulos que haya pasado siguen pendientes.';
    toast(isBookComplete(project) ? 'Generación terminada. Revise el manuscrito antes de publicar.' : 'Borrador guardado. Puede retomar los capítulos pendientes.'); setTab('manuscript');
  } catch (error) {
    if (controller.signal.aborted) {
      if (pendingSkipIndex !== null) { skipChapter(project, pendingSkipIndex); pendingSkipIndex = null; continueNext = true; }
      activityLabel = continueNext ? 'Borrador conservado. Continuando con el siguiente capítulo…' : 'La escritura está en pausa.';
      $('activity-note').textContent = project.batchJobs.length ? 'Las secciones terminadas y las referencias de lotes se conservaron. Al retomar una operación por lotes se consulta su identificador; el procesamiento sigue en OpenRouter.'
        : 'Se conservaron las secciones terminadas. Al reanudar, se repetirá la operación que estaba en curso.';
    } else {
      if(resolvedBatchFingerprint) acknowledgeBatch(project,resolvedBatchFingerprint);
      activityError = error.name !== 'BatchPendingError'; activityLabel = activityError ? 'La escritura necesita atención.' : 'El lote sigue en proceso.';
      const message = error.name === 'TimeoutError' ? 'La solicitud superó el tiempo de espera. Puede pasar al siguiente capítulo o reintentar después.' : error.message;
      $('activity-note').textContent = message; toast(message, true);
    }
  } finally {
    running = false; clearTimeout(liveFrame); liveFrame = null; persist(); renderAll();
    if (continueNext) setTimeout(() => startBook(true), 0);
  }
}
async function startBook(continueAfterSkip = false) {
  if (running) return;
  if (editing) { toast('Guarde o cancele los cambios del capítulo antes de continuar.', true); return; }
  if (!project.title.trim()) { setTab('project'); $('book-title').focus(); toast('Escriba el título del libro.', true); return; }
  if (parseToc(project.tocText).length !== 10) { setTab('project'); $('book-toc').focus(); toast('El índice debe tener exactamente diez títulos, uno por línea.', true); return; }
  if (!project.manual.trim()) { toast('Espere a que se cargue el manual o importe uno.', true); return; }
  if (!apiKey) { pendingStart = continueAfterSkip ? 'skip' : true; openConnection(); return; }
  if (!continueAfterSkip && project.chapters.length && !project.chapters.some(c => !c.skipped && !isComplete(c))) {
    const pending = project.chapters.find(c => c.skipped);
    if (pending) { skipChapter(project, pending.index, false); selectedChapter = pending.index; }
  }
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
  if (running || (locked() && key !== 'sources')) return;
  project[key] = $(id).value;
  if (key === 'sources') { project.bibliography.stage = 'pending'; project.bibliography.needsSources = false; }
  persistSoon(); renderMeta();
});
$('editorial-review').addEventListener('change', () => { if (!locked()) { project.editorialReview = $('editorial-review').checked; persist(); } });
$('apply-kdp').addEventListener('change', () => { if (!running) { project.applyKdp = $('apply-kdp').checked; persist(); renderAll(); } });
$('book-form').addEventListener('submit', e => { e.preventDefault(); startBook(); });
$('resume').addEventListener('click', () => startBook());
$('pause').addEventListener('click', () => { pendingSkipIndex = null; controller?.abort(); });
$('skip-active').addEventListener('click', () => passChapter(running ? currentChapterIndex : selectedChapter));
$('skip-chapter').addEventListener('click', () => passChapter(selectedChapter));
$('retake-chapter').addEventListener('click', () => { skipChapter(project, selectedChapter, false); persist(); renderAll(); startBook(); });
$('prologue-editor').addEventListener('input', () => {
  if (running) return; project.prologue.text = $('prologue-editor').value;
  project.prologue.stage = acceptablePrologueWords(countWords(project.prologue.text)) ? 'complete' : 'adjust'; persistSoon(); renderMeta(); renderSupplement();
});
$('bibliography-editor').addEventListener('input', () => {
  if (running) return; project.bibliography.text = $('bibliography-editor').value;
  project.bibliography.stage = project.bibliography.text.trim() ? 'complete' : 'pending'; project.bibliography.needsSources = false; persistSoon(); renderMeta();
});
$('connection-open').addEventListener('click', () => { pendingStart = false; openConnection(); });
$('model-select').addEventListener('change', () => { $('custom-model-field').hidden = $('model-select').value !== 'custom'; updateModelInfo(); });
$('batch-job-select').addEventListener('change',()=>renderBatches());
$('batch-link').addEventListener('click',()=>{
  if(running)return;
  const job=project.batchJobs.find(j=>j.fingerprint===$('batch-job-select').value);
  const id=$('batch-recovery-id').value.trim();
  if(!job || !validBatchId(id))return toast('Escriba un identificador de lote válido de OpenRouter.',true);
  job.id=id;job.state='queued';persist();renderBatches();toast('Identificador vinculado. Reanude para consultar esta operación.');
});
$('batch-forget').addEventListener('click',()=>{
  if(running)return;
  const fingerprint=$('batch-job-select').value;
  if(!project.batchJobs.some(j=>j.fingerprint===fingerprint))return;
  acknowledgeBatch(project,fingerprint);persist();renderBatches();
  toast('Referencia descartada. El lote anterior continúa en OpenRouter; reanudar podrá enviar una nueva solicitud.');
});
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
  const n = countWords($('chapter-editor').value); $('reader-count').textContent = `${number(n)} palabras`; $('reader-count').classList.remove('valid');
});
$('cancel-edit').addEventListener('click', () => { editing = false; renderReader(); });
$('save-chapter').addEventListener('click', () => {
  const c = project.chapters[selectedChapter], text = $('chapter-editor').value.trim();
  if (!text) return toast('El capítulo no puede quedar vacío.', true);
  c.text = text; c.stage = 'remember'; c.memory = ''; c.edited = true; c.pendingExpansion = ''; c.sectionPlan = existingSectionPlan(c);
  editing = false; persist(); renderAll();
  toast('Edición guardada. Reanude para actualizar la continuidad. Revise también los capítulos posteriores.');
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
    if (file.size > 50000000) throw new Error('El archivo de proyecto supera los 50 MB.');
    const imported = importProject(JSON.parse(await file.text()));
    if ((project.title || project.chapters.length) && !confirm('¿Sustituir el proyecto abierto por este archivo? Conserve antes una copia del actual.')) return;
    clearTimeout(persistTimer); project = imported; refreshBundledManual(project, defaultManual); selectedChapter = 0; editing = false; activityLabel = ''; activityError = false;
    hydrateForm(); persist(); renderAll(); setTab(project.chapters.length ? 'manuscript' : 'project'); toast('Proyecto recuperado. Puede continuar desde su última sección guardada.');
  } catch (error) { toast(`No se pudo abrir el proyecto: ${error.message}`, true); }
});
for (const [id, extension, format] of [['export-docx', 'docx'], ['export-md', 'md', true], ['export-txt', 'txt', false]]) {
  $(id).addEventListener('click', () => {
    if (!project.chapters.some(c => c.text)) return;
    const name = `${slug(project.title)}${isBookComplete(project) && !project.bibliography.needsSources ? '' : '-borrador'}.${extension}`;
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

mountChapterDescriptions();
try {
  const stored = localStorage.getItem(STORAGE_KEY); if (stored) project = importProject(JSON.parse(stored));
} catch { toast('No se pudo recuperar el proyecto del navegador. Si tiene una copia JSON, ábrala con «Abrir proyecto».', true); }
hydrateForm(); renderAll();
try {
  const r = await fetch('/manual-estilo.md'); if (!r.ok) throw new Error(); defaultManual = await r.text();
  if (refreshBundledManual(project, defaultManual)) { hydrateForm(); persist(); renderAll(); }
} catch { if (!project.manual) toast('No se pudo cargar el manual. Puede importarlo en la sección Manual de estilo.', true); }

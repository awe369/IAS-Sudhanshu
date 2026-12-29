// ─────────────────────────────────────────────────────────────────────────────
//  Create / edit a test.
// ─────────────────────────────────────────────────────────────────────────────
import {
  getExam, getQuestions, getKey, getPaperMeta, loadPaperBytes, watchAllUsers, newExamId, saveExamDoc,
  saveQuestions, saveKey, uploadPaper, setDrivePaper, examPhase, isAdminEmail,
} from '../db.js';
import {
  parseQuestions, parseAnswerKey, serializeQuestions, driveFileId, parseJsonQuestions, rowsToItems,
  checkItems, csvTemplate, AI_PROMPT, AI_KEY_PROMPT, parseAnswerKeyAny, hasHindi, itemsToJson, makeItem,
} from '../parser.js';
import { readSpreadsheet } from '../spreadsheet.js';
import { langAvail, richText } from '../lang.js';
import {
  MARKING_PRESETS, DEFAULT_INSTRUCTIONS, OPTION_KEYS, PDF_MAX_BYTES, MAX_QUESTIONS,
} from '../config.js';
import {
  html, setHTML, $, $$, on, toast, modal, confirmDialog, friendlyError, logError, now,
  toLocalInput, fromLocalInput, fmtDateTime, fmtBytes, plural, initials, downloadText,
} from '../util.js';
import { tagStats, hasTag, withTag, withoutTag, normTags, tagTone, tagLabel } from '../tags.js';
import { followsTag } from '../autoassign.js';

const SAMPLE = `Section: Polity
Q1. Consider the following statements:
1. The President can promulgate ordinances only when Parliament is not in session.
2. An ordinance must be approved by Parliament within six weeks of its reassembly.
Which of the statements given above is/are correct?
(a) 1 only (b) 2 only (c) Both 1 and 2 (d) Neither 1 nor 2
Hindi: निम्नलिखित कथनों पर विचार कीजिए:
1. राष्ट्रपति केवल तभी अध्यादेश जारी कर सकता है जब संसद सत्र में न हो।
2. अध्यादेश को संसद के पुनः समवेत होने के छह सप्ताह के भीतर अनुमोदित होना चाहिए।
उपर्युक्त कथनों में से कौन-सा/से सही है/हैं?
(a) केवल 1 (b) केवल 2 (c) 1 और 2 दोनों (d) न तो 1 और न ही 2
Answer: c
Explanation: Article 123.
Explanation-Hindi: अनुच्छेद 123।

Section: Geography
Q2. Which river is called the "Dakshin Ganga"?
(a) Krishna
(b) Godavari
(c) Kaveri
(d) Mahanadi
Answer: b`;

export async function renderExamEditor(root, params, ctx) {
  const editingId = params.id || null;
  const isNew = !editingId;
  const sourceId = editingId || params.copyFrom || null; // copyFrom: a new test filled from an old one
  let copiedFrom = '';

  // ── load ─────────────────────────────────────────────────────────────────
  let existing = null;
  let paperMeta = null;
  const f = {
    title: '',
    description: '',
    instructions: DEFAULT_INSTRUCTIONS,
    mode: 'cbt',
    startAt: roundedFuture(),
    durationMin: 120,
    windowEnabled: false,
    endAt: null,
    marksCorrect: 2,
    marksWrong: 0.66,
    showSolutions: true,
    allowed: new Set(),
    autoTags: [],        // everyone with these tags gets the test, also later ones
    excluded: new Set(), // tagged students unticked by hand
    items: [],           // parsed CBT questions (source of truth)
    raw: '',             // text in the "paste" tab
    rawParsed: '',       // text that produced `items` last time
    srcTab: 'file',
    pvLang: 'en',
    jsonRaw: '',
    append: false,
    insertAfter: null,   // null = at the end
    undo: null,          // { items, label } snapshot for the Undo button
    count: 100,
    paperSource: 'upload',
    driveUrl: '',
    file: null,
    omrKey: new Array(100).fill(null),
  };

  if (sourceId) {
    existing = await getExam(sourceId);
    if (!existing) {
      setHTML(root, html`<div class="status-page"><h2>Test not found</h2><a class="btn primary mt-3" href="#/admin/exams">Back to tests</a></div>`);
      return undefined;
    }
    const [items, key, meta] = await Promise.all([
      existing.mode === 'cbt' ? getQuestions(sourceId) : Promise.resolve([]),
      getKey(sourceId),
      existing.mode === 'omr' ? getPaperMeta(sourceId) : Promise.resolve(null),
    ]);
    paperMeta = meta;
    Object.assign(f, {
      title: existing.title,
      description: existing.description,
      instructions: existing.instructions,
      mode: existing.mode,
      startAt: existing.startAt,
      durationMin: existing.durationMin,
      endAt: existing.endAt,
      windowEnabled: existing.endAt - existing.startAt > existing.durationMin * 60000 + 30000,
      marksCorrect: existing.marksCorrect,
      marksWrong: existing.marksWrong,
      showSolutions: existing.showSolutions,
      allowed: new Set(existing.allowedUids),
      autoTags: existing.autoTags,
      excluded: new Set(existing.autoExclude),
      count: existing.questionCount || 100,
    });
    if (existing.mode === 'cbt') {
      f.items = items.map((q, i) => ({
        text: q.text || '', options: q.options || ['', '', '', ''], textHi: q.textHi || '', optionsHi: q.optionsHi || ['', '', '', ''],
        section: q.section || '', answer: key.answers[i] || null, explanation: key.explanations[i] || '', explanationHi: key.explanationsHi?.[i] || '',
      }));
      f.raw = serializeQuestions(f.items);
      f.rawParsed = f.raw;
      f.srcTab = 'paste';
    } else {
      f.omrKey = Array.from({ length: f.count }, (_, i) => key.answers[i] || null);
      if (meta?.source === 'drive') { f.paperSource = 'drive'; f.driveUrl = `https://drive.google.com/file/d/${meta.driveId}/view`; }
    }
  }
  if (isNew && existing) {
    // a copy: everything stays except the title, the date, and the results
    copiedFrom = existing.title;
    f.title = `${existing.title.slice(0, 113)} (copy)`;
    const span = existing.endAt - existing.startAt;
    f.startAt = roundedFuture();
    f.endAt = f.startAt + span;
    if (paperMeta?.source === 'upload') {
      try { f.file = new File([await loadPaperBytes(sourceId, paperMeta)], paperMeta.fileName || 'paper.pdf', { type: 'application/pdf' }); } catch (err) {
        logError('copyPaper', err);
        toast('The PDF could not be copied. Please choose it again in section 3.', 'warn', 7000);
      }
    }
    paperMeta = null;
    existing = null;
  }
  if (!ctx.isCurrent()) return undefined;

  let users = [];
  let userSearch = '';
  let userGroup = '';
  let dirty = false;
  let saving = false;
  const phase = existing ? examPhase(existing) : 'draft';

  // ── layout ───────────────────────────────────────────────────────────────
  setHTML(root, html`
    <div class="container" style="max-width:980px">
      <div class="breadcrumb"><a href="#/admin/exams">Tests</a> / ${isNew ? 'New test' : html`<a href="#/admin/exams/${editingId}">${existing.title}</a> / Edit`}</div>
      <div class="page-head">
        <div><h1>${copiedFrom ? 'Copy a test' : isNew ? 'Create a test' : 'Edit test'}</h1>
          <p class="sub">${isNew ? 'Fill the sections below. You can save it as a draft and publish later.' : `Status: ${existing.status === 'published' ? 'Published' : 'Draft'}`}</p></div>
      </div>
      ${phase === 'live' || phase === 'ended' ? html`<div class="alert warn mb-3" style="margin-bottom:16px">This test has already ${phase === 'live' ? 'started' : 'ended'}. Changing questions or the answer key changes everyone's results. Changing the schedule affects students who are writing it right now.</div>` : ''}
      ${copiedFrom ? html`<div class="alert info" id="copy-note" style="margin-bottom:16px"><div>Copied from <strong>${copiedFrom}</strong>: questions, answers, marking and students are filled in. Check the <strong>title, date and students</strong>, then save. The old test is not changed.</div></div>` : ''}
      <div id="errors"></div>

      <div class="card">
        <section class="form-section">
          <h3>1. Basic details</h3>
          <p class="lead">Students see the title and description on their dashboard.</p>
          <div class="stack">
            <div class="field"><label for="title">Test title *</label><input class="input" id="title" maxlength="120" placeholder="e.g. UPSC Prelims Mock 04 — Polity" value="${f.title}"></div>
            <div class="field"><label for="desc">Short description</label><input class="input" id="desc" maxlength="240" placeholder="Syllabus, source, or anything students should know" value="${f.description}"></div>
            <div class="field"><label for="instr">Instructions (one per line)</label><textarea class="textarea" id="instr" rows="5">${f.instructions}</textarea></div>
          </div>
        </section>

        <section class="form-section">
          <h3>2. Test format</h3>
          <p class="lead">Choose how students will read the questions.</p>
          <div class="choice-cards">
            <label class="choice-card"><input type="radio" name="mode" value="cbt" ${f.mode === 'cbt' ? 'checked' : ''} ${!isNew ? 'disabled' : ''}>
              <div class="t">Online questions (CBT)</div><div class="d">Paste questions as text. Students see one question at a time with a palette — like the real UPSC/SSC computer test.</div></label>
            <label class="choice-card"><input type="radio" name="mode" value="omr" ${f.mode === 'omr' ? 'checked' : ''} ${!isNew ? 'disabled' : ''}>
              <div class="t">PDF paper + OMR sheet</div><div class="d">Upload the question paper as a PDF. Students read the PDF and fill bubbles on an OMR sheet.</div></label>
          </div>
          ${!isNew ? html`<p class="help small muted mt-1">The format cannot be changed after a test is created.</p>` : ''}
        </section>

        <section class="form-section" id="paper-section"></section>

        <section class="form-section">
          <h3>4. Schedule</h3>
          <p class="lead">Times are in your device's time zone (IST).</p>
          <div class="grid cols-2">
            <div class="field"><label for="start">Starts at *</label><input class="input" type="datetime-local" id="start" value="${toLocalInput(f.startAt)}"></div>
            <div class="field"><label for="dur">Duration *</label><div class="input-group"><input class="input" type="number" id="dur" min="1" max="600" step="1" value="${f.durationMin}"><span class="addon">minutes</span></div></div>
          </div>
          <label class="check mt-3"><input type="checkbox" id="win" ${f.windowEnabled ? 'checked' : ''}> Flexible start — students can begin any time until a closing time (each gets the full duration)</label>
          <div class="field mt-2 ${f.windowEnabled ? '' : 'hidden'}" id="win-field" style="max-width:calc(50% - 8px);min-width:240px">
            <label for="end">Last moment to submit *</label><input class="input" type="datetime-local" id="end" value="${toLocalInput(f.endAt || f.startAt + f.durationMin * 60000)}">
          </div>
          <p class="small muted mt-2" id="sched-summary"></p>
        </section>

        <section class="form-section">
          <h3>5. Marking</h3>
          <div class="chips mb-2" style="margin-bottom:12px">${MARKING_PRESETS.map((p) => html`<button class="chip" type="button" data-preset="${p.id}">${p.label}</button>`)}</div>
          <div class="grid cols-2">
            <div class="field"><label for="mc">Marks for a correct answer</label><input class="input" type="number" id="mc" step="0.01" min="0" value="${f.marksCorrect}"></div>
            <div class="field"><label for="mw">Marks deducted for a wrong answer</label><input class="input" type="number" id="mw" step="0.01" min="0" value="${f.marksWrong}"></div>
          </div>
          <label class="check mt-3"><input type="checkbox" id="sol" ${f.showSolutions ? 'checked' : ''}> Show correct answers and explanations to students when I publish the result</label>
        </section>

        <section class="form-section">
          <h3>6. Who can take this test</h3>
          <p class="lead">Only the students you tick here will ever see this test. Other students won't know it exists.</p>
          <div id="people"></div>
        </section>

        <div class="sticky-actions">
          <span class="small muted grow" id="save-hint"></span>
          <a class="btn ghost" href="${isNew ? '#/admin/exams' : `#/admin/exams/${editingId}`}">Cancel</a>
          <button class="btn secondary" id="save-draft">${existing?.status === 'published' ? 'Unpublish & save as draft' : 'Save draft'}</button>
          <button class="btn primary" id="save-pub">${existing?.status === 'published' ? 'Save changes' : 'Save & publish'}</button>
        </div>
      </div>
    </div>`);

  const disposers = [];
  const markDirty = () => { dirty = true; };
  root.addEventListener('input', markDirty);
  root.addEventListener('change', markDirty);

  // ── paper section ────────────────────────────────────────────────────────
  function drawPaper() {
    const sec = $('#paper-section', root);
    if (f.mode === 'cbt') {
      setHTML(sec, html`
        <h3>3. Questions</h3>
        <p class="lead">Add questions in <strong>English, Hindi or both</strong>. Students can then choose English, हिन्दी, or both together during the test. Pick the easiest way for you:</p>
        <div class="seg" id="src-tabs" role="tablist">
          <button type="button" data-src-tab="file" class="${f.srcTab === 'file' ? 'active' : ''}">📊 Excel / CSV file</button>
          <button type="button" data-src-tab="paste" class="${f.srcTab === 'paste' ? 'active' : ''}">📝 Paste text</button>
          <button type="button" data-src-tab="json" class="${f.srcTab === 'json' ? 'active' : ''}">🤖 JSON (from AI)</button>
        </div>
        <div class="mt-3" id="src-pane"></div>
        <div id="q-preview" class="mt-3"></div>`);
      $$('[data-src-tab]', sec).forEach((b) => {
        b.onclick = () => { f.srcTab = b.dataset.srcTab; $$('[data-src-tab]', sec).forEach((x) => x.classList.toggle('active', x === b)); drawSrcPane(); };
      });
      drawSrcPane();
      drawPreview();
    } else {
      setHTML(sec, html`
        <h3>3. Question paper & answer key</h3>
        <p class="lead">Upload the PDF, then fill the answer key in one go from an AI-made JSON (or type it).</p>
        <div class="field" style="max-width:260px"><label for="omr-count">Number of questions *</label><input class="input" type="number" id="omr-count" min="1" max="${MAX_QUESTIONS}" value="${f.count}"></div>
        <div class="mt-3">
          <div class="seg"><button type="button" data-src="upload" class="${f.paperSource === 'upload' ? 'active' : ''}">Upload PDF</button><button type="button" data-src="drive" class="${f.paperSource === 'drive' ? 'active' : ''}">Google Drive link</button></div>
        </div>
        <div class="mt-3" id="src-box"></div>
        <div class="section-title mt-4">Answer key</div>
        <div class="alert info"><div><strong>No need to tick answers by hand.</strong> Give the answer key (PDF, photo or text) to an AI with the button below, then paste the JSON it returns. Plain text like <code>1-b 2-c 3-a</code> or <code>bcadbac…</code> also works.</div></div>
        <textarea class="textarea code mt-2" id="omr-key-text" rows="4" spellcheck="false" placeholder='{"1":"b","2":"d","3":"a", …}   or   1-b 2-c 3-a …   or   bcadbac…'></textarea>
        <div class="row mt-2"><button class="btn primary" type="button" id="omr-fill">Fill answers</button><button class="btn secondary" type="button" id="omr-copy-prompt">📋 Copy AI prompt for answer key</button><button class="btn ghost" type="button" id="omr-clear">Clear all</button></div>
        <p class="help small muted mt-1">You can also click the bubbles below to fix any single answer. Leave a question empty to drop it (it will not be counted).</p>
        <div class="key-grid mt-2" id="omr-key"></div>
        <p class="small muted mt-1" id="omr-key-count"></p>`);
      const countEl = $('#omr-count', sec);
      countEl.onchange = () => {
        const n = Math.max(1, Math.min(MAX_QUESTIONS, Math.round(Number(countEl.value) || 0)));
        countEl.value = n;
        f.count = n;
        f.omrKey = Array.from({ length: n }, (_, i) => f.omrKey[i] || null);
        drawKeyGrid();
      };
      $$('[data-src]', sec).forEach((b) => {
        b.onclick = () => { f.paperSource = b.dataset.src; dirty = true; $$('[data-src]', sec).forEach((x) => x.classList.toggle('active', x === b)); drawSource(); };
      });
      $('#omr-fill', sec).onclick = () => {
        const r = parseAnswerKeyAny($('#omr-key-text', sec).value, f.count);
        if (r.error) { toast(r.error, 'warn', 7000); if (!r.filled) return; }
        if (r.key.length > f.count) {
          if (r.key.length > MAX_QUESTIONS) { toast(`The key has ${r.key.length} questions; the limit is ${MAX_QUESTIONS}.`, 'warn', 6000); return; }
          f.count = r.key.length; countEl.value = f.count;
          toast(`Number of questions set to ${f.count} to match the key.`, 'info', 5000);
        }
        (r.warnings || []).forEach((w) => toast(w, 'warn', 8000));
        if (r.filled) {
          f.omrKey = Array.from({ length: f.count }, (_, i) => r.key[i] || null);
          dirty = true; drawKeyGrid();
          const missing = f.count - r.filled;
          toast(`${r.filled} answers filled${missing ? ` — ${missing} still empty (check the grid)` : ''}.`, missing ? 'warn' : 'success', 6000);
        }
      };
      $('#omr-clear', sec).onclick = async () => {
        if (!(await confirmDialog('All answers in the key will be cleared.', { title: 'Clear the answer key?', okLabel: 'Clear', danger: true }))) return;
        f.omrKey = new Array(f.count).fill(null); dirty = true; drawKeyGrid();
      };
      $('#omr-copy-prompt', sec).onclick = async () => {
        try { await navigator.clipboard.writeText(AI_KEY_PROMPT); toast('Prompt copied. Paste it in the AI together with your answer key.', 'success', 5000); } catch {
          modal({ title: 'Copy this prompt', body: html`<textarea class="textarea code" rows="14" readonly>${AI_KEY_PROMPT}</textarea>`, actions: [{ label: 'Close', value: true, variant: 'primary' }], size: 'wide' });
        }
      };
      drawSource();
      drawKeyGrid();
    }
  }

  function drawSource() {
    const box = $('#src-box', root);
    if (!box) return;
    if (f.paperSource === 'drive') {
      setHTML(box, html`
        <div class="field"><label for="drive">Google Drive link to the PDF</label><input class="input" id="drive" placeholder="https://drive.google.com/file/d/…/view" value="${f.driveUrl}">
          <div class="help">In Drive: Share → General access → "Anyone with the link". Note: anyone who gets this link can open the paper, so uploading is safer.</div></div>`);
      $('#drive', box).oninput = (e) => { f.driveUrl = e.target.value.trim(); };
      return;
    }
    const current = f.file
      ? html`<strong>${f.file.name}</strong> · ${fmtBytes(f.file.size)} <span class="badge info">Will upload on save</span>`
      : paperMeta?.source === 'upload' ? html`Current paper: <strong>${paperMeta.fileName || 'paper.pdf'}</strong> · ${fmtBytes(paperMeta.size || 0)}` : html`No PDF uploaded yet.`;
    setHTML(box, html`
      <label class="dropzone" id="dz">
        <input type="file" accept="application/pdf,.pdf" id="pdf-file" class="sr-only">
        <div style="font-size:28px">📄</div>
        <div><strong>Click to choose a PDF</strong> or drag it here</div>
        <div class="small muted mt-1">Max ${fmtBytes(PDF_MAX_BYTES)}. The file is stored privately and opens for students only when the test starts.</div>
      </label>
      <p class="small mt-2">${current}</p>`);
    const input = $('#pdf-file', box);
    const dz = $('#dz', box);
    const take = (file) => {
      if (!file) return;
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('Please choose a PDF file.', 'warn'); return; }
      if (file.size > PDF_MAX_BYTES) { toast(`This PDF is ${fmtBytes(file.size)}. Maximum is ${fmtBytes(PDF_MAX_BYTES)} — compress it first.`, 'warn', 6000); return; }
      f.file = file;
      dirty = true;
      drawSource();
    };
    input.onchange = () => take(input.files[0]);
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
    dz.ondragleave = () => dz.classList.remove('drag');
    dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('drag'); take(e.dataTransfer.files[0]); };
  }

  function drawKeyGrid() {
    const grid = $('#omr-key', root);
    if (!grid) return;
    setHTML(grid, html`${f.omrKey.map((k, i) => html`
      <div class="omr-row"><span class="qn">${i + 1}</span>${OPTION_KEYS.map((o) => html`<button type="button" class="bubble ${k === o ? 'on' : ''}" data-kq="${i}" data-ko="${o}">${o}</button>`)}</div>`)}`);
    updateKeyCount();
  }
  function updateKeyCount() {
    const el = $('#omr-key-count', root);
    if (el) el.textContent = `${f.omrKey.filter(Boolean).length} of ${f.count} answers set.`;
  }
  disposers.push(on(root, 'click', '[data-kq]', (e, b) => {
    const i = Number(b.dataset.kq);
    f.omrKey[i] = f.omrKey[i] === b.dataset.ko ? null : b.dataset.ko;
    dirty = true;
    $$(`[data-kq="${i}"]`, root).forEach((x) => x.classList.toggle('on', f.omrKey[i] === x.dataset.ko));
    updateKeyCount();
  }));

  // ── question sources ─────────────────────────────────────────────────────
  function drawSrcPane() {
    const pane = $('#src-pane', root);
    if (!pane) return;
    if (f.srcTab === 'file') {
      setHTML(pane, html`
        <div class="alert info"><div>
          <strong>How it works:</strong> download the template, fill one row per question (English columns, Hindi columns, or both), save, and upload.
          Works with Excel, Google Sheets (File → Download → CSV or .xlsx) and LibreOffice.
        </div></div>
        <div class="row mt-2">
          <button class="btn secondary" type="button" id="dl-template">⬇ Download template (CSV)</button>
        </div>
        ${modeBar()}
        <label class="dropzone mt-2" id="qdz">
          <input type="file" accept=".csv,.xlsx,.xls,text/csv" id="q-file" class="sr-only">
          <div style="font-size:28px">📊</div>
          <div><strong>Click to choose your Excel / CSV file</strong> or drag it here</div>
          <div class="small muted mt-1">First row must be the column names. Only the first sheet of an Excel file is read.</div>
        </label>
        <details class="mt-2"><summary class="small" style="cursor:pointer;color:var(--brand-2);font-weight:600">What do the columns mean?</summary>
          <div class="small muted-strong mt-1">
            <p><code>section</code> subject name (optional) · <code>question_en</code> / <code>question_hi</code> the question · <code>a_en … d_en</code> / <code>a_hi … d_hi</code> the four options ·
            <code>answer</code> a, b, c or d (1-4 also works) · <code>explanation_en</code> / <code>explanation_hi</code> optional.</p>
            <p class="mt-1">English only? Leave the <code>_hi</code> columns empty (or delete them). Hindi only? Fill only the <code>_hi</code> columns.
            For statement-type questions, press Alt+Enter inside the cell for a new line.</p>
          </div></details>`);
      $('#dl-template', pane).onclick = () => downloadText('question-template.csv', csvTemplate());
      bindModeBar(pane);
      const input = $('#q-file', pane);
      const dz = $('#qdz', pane);
      input.onchange = () => { importFile(input.files[0]); input.value = ''; };
      dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
      dz.ondragleave = () => dz.classList.remove('drag');
      dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('drag'); importFile(e.dataTransfer.files[0]); };
    } else if (f.srcTab === 'paste') {
      setHTML(pane, html`
        <details class="mb-2" style="margin-bottom:12px"><summary class="small" style="cursor:pointer;color:var(--brand-2);font-weight:600">See the format (English + Hindi)</summary>
          <pre class="explain mono" style="font-size:12.5px">${SAMPLE}</pre>
          <p class="small muted mt-1">The Hindi version goes right after the English options, starting with <code>Hindi:</code>. Hindi-only questions need no marker. <code>Section: …</code> applies to every question below it.</p>
        </details>
        <textarea class="textarea code" id="q-raw" spellcheck="false" placeholder="Q1. Question text…&#10;(a) … (b) … (c) … (d) …&#10;Hindi: हिन्दी प्रश्न…&#10;(a) … (b) … (c) … (d) …&#10;Answer: a">${f.raw}</textarea>
        <div class="field mt-3"><label for="q-key">Answer key (optional — use if answers are not written under each question)</label>
          <input class="input mono" id="q-key" placeholder="e.g.  1-b 2-c 3-a …   or   bcadbac…"></div>
        <div class="row mt-3"><button class="btn secondary" type="button" id="parse-btn">Check questions</button><button class="btn ghost" type="button" id="insert-sample">Insert sample questions</button><span class="small muted" id="parse-status"></span></div>`);
      $('#q-raw', pane).oninput = (e) => { f.raw = e.target.value; $('#parse-status', pane).textContent = f.raw === f.rawParsed ? '' : 'Changed — press Check questions.'; };
      $('#parse-btn', pane).onclick = () => { runParse(); };
      $('#insert-sample', pane).onclick = () => {
        const ta = $('#q-raw', pane);
        ta.value = ta.value.trim() ? `${ta.value.trim()}\n\n${SAMPLE}` : SAMPLE;
        f.raw = ta.value;
        runParse();
      };
    } else {
      setHTML(pane, html`
        <div class="alert info"><div>
          <strong>Have the questions as a PDF or photo?</strong> Let an AI (Claude, ChatGPT, Gemini) convert them for you:
          <ol style="margin:6px 0 0;padding-left:18px">
            <li>Press <em>Copy AI prompt</em> below.</li>
            <li>Open the AI, attach your PDF / photos, and paste the prompt.</li>
            <li>Upload the JSON file it gives, or paste the JSON in the box below.</li>
          </ol>
          <div class="small mt-1">Always glance through the preview afterwards — AI can misread a word or an answer.</div>
        </div></div>
        <div class="row mt-2">
          <button class="btn secondary" type="button" id="copy-prompt">📋 Copy AI prompt</button>
          <button class="btn secondary" type="button" id="json-export" ${f.items.length ? '' : 'disabled'}>⬇ Download current as JSON</button>
          <button class="btn ghost" type="button" id="json-load" ${f.items.length ? '' : 'disabled'}>✎ Load current into box to edit</button>
        </div>
        ${modeBar()}
        <label class="dropzone mt-2" id="jdz">
          <input type="file" accept=".json,.txt,application/json,text/plain" id="json-file" class="sr-only">
          <div style="font-size:28px">📁</div>
          <div><strong>Click to choose your JSON file</strong> or drag it here</div>
          <div class="small muted mt-1">.json or .txt, up to 5 MB. The questions appear in the preview below.</div>
        </label>
        <p class="small muted mt-3">Or paste the JSON here:</p>
        <textarea class="textarea code mt-2" id="json-raw" spellcheck="false" placeholder='[ { "question": { "en": "…", "hi": "…" }, "options": { "en": ["…","…","…","…"], "hi": [ … ] }, "answer": "a" }, … ]'>${f.jsonRaw}</textarea>
        <div class="row mt-2"><button class="btn primary" type="button" id="import-json">${f.append ? 'Add these questions' : 'Replace with this JSON'}</button><button class="btn ghost" type="button" id="json-clear">Clear box</button></div>`);
      bindModeBar(pane);
      $('#json-export', pane).onclick = () => downloadText('questions.json', itemsToJson(f.items));
      $('#json-load', pane).onclick = () => {
        f.jsonRaw = itemsToJson(f.items); f.append = false; f.insertAfter = null;
        drawSrcPane();
        toast('Current questions loaded. Edit the JSON, then press “Replace with this JSON”.', 'success', 5000);
      };
      $('#json-clear', pane).onclick = () => { f.jsonRaw = ''; $('#json-raw', pane).value = ''; };
      $('#copy-prompt', pane).onclick = async () => {
        try { await navigator.clipboard.writeText(AI_PROMPT); toast('Prompt copied.', 'success'); } catch {
          modal({ title: 'Copy this prompt', body: html`<textarea class="textarea code" rows="14" readonly>${AI_PROMPT}</textarea>`, actions: [{ label: 'Close', value: true, variant: 'primary' }], size: 'wide' });
        }
      };
      const input = $('#json-file', pane);
      const dz = $('#jdz', pane);
      input.onchange = () => { importJsonFile(input.files[0]); input.value = ''; };
      dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
      dz.ondragleave = () => dz.classList.remove('drag');
      dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('drag'); importJsonFile(e.dataTransfer.files[0]); };
      $('#json-raw', pane).oninput = (e) => { f.jsonRaw = e.target.value; };
      $('#import-json', pane).onclick = () => applyImport(parseJsonQuestions($('#json-raw', pane).value), `JSON`);
    }
  }

  async function importJsonFile(file) {
    if (!file) return;
    if (!/\.(json|txt)$/i.test(file.name) && file.type !== 'application/json') { toast('Please choose a .json file.', 'warn'); return; }
    if (file.size > 5 * 1024 * 1024) { toast('This file is larger than 5 MB. Split it into smaller files.', 'warn', 6000); return; }
    try {
      const text = await file.text();
      if (!text.trim()) { toast('This file is empty.', 'warn'); return; }
      const r = parseJsonQuestions(text);
      if (r.error) toast(`${file.name}: ${r.error}`, 'error', 7000);
      await applyImport(r, file.name);
    } catch (err) {
      logError('importJsonFile', err);
      toast(friendlyError(err), 'error', 6000);
    }
  }

  async function importFile(file) {
    if (!file) return;
    if (/\.json$/i.test(file.name)) { importJsonFile(file); return; }
    if (file.size > 5 * 1024 * 1024) { toast('This file is larger than 5 MB. Split it into smaller files.', 'warn', 6000); return; }
    try {
      const { rows, garbled, sheets } = await readSpreadsheet(file);
      const r = rowsToItems(rows);
      if (garbled) r.warnings.unshift('Some characters look broken. In Excel use "Save as → CSV UTF-8", or upload the .xlsx file instead.');
      if (sheets > 1) r.warnings.push(`Only the first sheet was read (${sheets} sheets in the file).`);
      applyImport(r, file.name);
    } catch (err) {
      logError('importFile', err);
      toast(friendlyError(err), 'error', 6000);
    }
  }

  function modeBar() {
    const n = f.items.length;
    return html`<div class="mode-bar mt-2">
      <div class="seg" role="tablist" aria-label="Import mode">
        <button type="button" data-imode="replace" class="${f.append ? '' : 'active'}">Replace all questions</button>
        <button type="button" data-imode="add" class="${f.append ? 'active' : ''}">Add to existing</button>
      </div>
      ${f.append ? html`<label class="small muted-strong" style="display:inline-flex;gap:8px;align-items:center">Insert after question
        <input class="input" id="ins-after" type="number" min="0" max="${n}" placeholder="end" style="width:84px;height:34px" value="${f.insertAfter ?? ''}"></label>` : ''}
      <span class="small muted">${n ? `Now: ${plural(n, 'question')} in this test${f.append ? ' — new ones are added, nothing is removed.' : ' — they will be replaced.'}` : 'No questions yet.'}</span>
    </div>`;
  }
  function bindModeBar(pane) {
    $$('[data-imode]', pane).forEach((b) => {
      b.onclick = () => { f.append = b.dataset.imode === 'add'; drawSrcPane(); };
    });
    const ins = $('#ins-after', pane);
    if (ins) ins.oninput = () => { f.insertAfter = ins.value === '' ? null : Math.max(0, Math.min(f.items.length, Math.floor(Number(ins.value) || 0))); };
  }

  /** The one place where the question list changes, so Undo, sync and redraw always happen together. */
  function commit(items, label) {
    f.undo = { items: f.items, label };
    f.items = items;
    f.raw = serializeQuestions(items);
    f.rawParsed = f.raw;
    const ta = $('#q-raw', root); if (ta) ta.value = f.raw;
    dirty = true;
    drawPreview();
  }

  async function applyImport(r, label) {
    const errBox = $('#q-preview', root);
    if (r.error) { setHTML(errBox, html`<div class="alert bad">${r.error}</div>`); return; }
    const base = f.items;
    let merged;
    if (f.append) {
      const pos = f.insertAfter == null ? base.length : Math.min(f.insertAfter, base.length);
      merged = [...base.slice(0, pos), ...r.items, ...base.slice(pos)];
    } else {
      if (base.length && !(await confirmDialog(`${plural(base.length, 'existing question')} will be replaced by the ${plural(r.items.length, 'new question')}. You can undo this right after.`, { title: 'Replace all questions?', okLabel: 'Replace', danger: true }))) return;
      merged = r.items;
    }
    if (merged.length > MAX_QUESTIONS) { setHTML(errBox, html`<div class="alert bad">Only ${MAX_QUESTIONS} questions are allowed in one test (this would make ${merged.length}).</div>`); return; }
    f.extraWarnings = r.warnings.filter((w) => !/^Q\d+:/.test(w));
    f.pvLang = hasHindi(merged) && !merged.some((q) => q.text && q.text !== q.textHi) ? 'hi' : 'en';
    commit(merged, `import from ${label}`);
    if (f.srcTab === 'json') { f.jsonRaw = ''; drawSrcPane(); }
    toast(`${plural(r.items.length, 'question')} ${f.append ? 'added' : 'imported'} from ${label}.`, 'success');
  }

  /** Add / edit one question in a form. idx = null → new question. */
  async function editQuestion(idx) {
    const q = idx == null ? makeItem({}) : f.items[idx];
    const o = (arr, i) => arr?.[i] || '';
    const fieldRow = (pre, arr, label) => html`${OPTION_KEYS.map((k, i) => html`<div class="field"><label>${label} ${k.toUpperCase()}</label><input class="input" data-e="${pre}${i}" value="${o(arr, i)}"></div>`)}`;
    let result = null;
    await modal({
      title: idx == null ? 'Add a question' : `Edit question ${idx + 1}`,
      size: 'wide',
      body: html`<div class="stack sm">
        <div class="field"><label>Section / subject (optional)</label><input class="input" data-e="section" value="${q.section}" placeholder="e.g. Polity"></div>
        <div class="edit-lang"><h4>English</h4>
          <div class="field"><label>Question</label><textarea class="textarea" rows="3" data-e="qEn">${q.text}</textarea></div>
          <div class="grid cols-2">${fieldRow('oEn', q.options, 'Option')}</div></div>
        <div class="edit-lang"><h4>हिन्दी <span class="small muted">(optional)</span></h4>
          <div class="field"><label>प्रश्न</label><textarea class="textarea" rows="3" data-e="qHi">${q.textHi}</textarea></div>
          <div class="grid cols-2">${fieldRow('oHi', q.optionsHi, 'विकल्प')}</div></div>
        <div class="grid cols-2">
          <div class="field"><label>Correct answer</label><select class="select" data-e="answer"><option value="">— not set —</option>${OPTION_KEYS.map((k) => html`<option value="${k}" ${q.answer === k ? 'selected' : ''}>${k.toUpperCase()}</option>`)}</select></div>
        </div>
        <div class="field"><label>Explanation (English, optional)</label><textarea class="textarea" rows="2" data-e="expEn">${q.explanation}</textarea></div>
        <div class="field"><label>व्याख्या (हिन्दी, optional)</label><textarea class="textarea" rows="2" data-e="expHi">${q.explanationHi}</textarea></div>
      </div>`,
      actions: [
        { label: 'Cancel', value: null },
        {
          label: idx == null ? 'Add question' : 'Save question', variant: 'primary', value: true,
          handler: (wrap) => {
            const v = (k) => ($(`[data-e="${k}"]`, wrap)?.value || '').trim();
            const four = (pre) => [0, 1, 2, 3].map((i) => v(`${pre}${i}`));
            const item = makeItem({ qEn: v('qEn'), oEn: four('oEn'), qHi: v('qHi'), oHi: four('oHi'), answer: v('answer') || null, expEn: v('expEn'), expHi: v('expHi'), section: v('section') });
            if (!item.text || item.options.filter(Boolean).length < 2) { toast('Write the question and at least two options.', 'warn'); return false; }
            result = item;
            return true;
          },
        },
      ],
    });
    if (!result) return;
    const next = f.items.slice();
    if (idx == null) next.push(result); else next[idx] = result;
    if (next.length > MAX_QUESTIONS) { toast(`Only ${MAX_QUESTIONS} questions are allowed.`, 'warn'); return; }
    commit(next, idx == null ? 'add question' : `edit Q${idx + 1}`);
    if (idx == null) { const box = $('.q-preview', root); if (box) box.scrollTop = box.scrollHeight; }
  }

  // per-question buttons
  disposers.push(on(root, 'click', '[data-qa]', async (e, b) => {
    const i = Number(b.dataset.i);
    const act = b.dataset.qa;
    const next = f.items.slice();
    if (act === 'edit') return editQuestion(i);
    if (act === 'dup') { next.splice(i + 1, 0, { ...next[i] }); return commit(next, `duplicate Q${i + 1}`); }
    if (act === 'up' && i > 0) { [next[i - 1], next[i]] = [next[i], next[i - 1]]; return commit(next, 'move question'); }
    if (act === 'down' && i < next.length - 1) { [next[i + 1], next[i]] = [next[i], next[i + 1]]; return commit(next, 'move question'); }
    if (act === 'del') { next.splice(i, 1); return commit(next, `delete Q${i + 1}`); }
    return undefined;
  }));

  function runParse() {
    const raw = $('#q-raw', root)?.value ?? f.raw;
    f.raw = raw;
    const parsed = parseQuestions(raw);
    const keyText = $('#q-key', root)?.value || '';
    if (keyText.trim()) {
      const k = parseAnswerKey(keyText, parsed.items.length);
      if (k.error) toast(k.error, 'warn', 6000);
      k.key.forEach((a, i) => { if (a) parsed.items[i].answer = a; });
    }
    if (parsed.items.length > MAX_QUESTIONS) { toast(`Only ${MAX_QUESTIONS} questions are allowed in one test.`, 'warn'); }
    f.items = parsed.items;
    f.extraWarnings = [];
    f.rawParsed = raw;
    const st = $('#parse-status', root);
    if (st) st.textContent = '';
    drawPreview();
    return parsed;
  }

  function drawPreview() {
    const box = $('#q-preview', root);
    if (!box) return;
    const items = f.items;
    if (!items.length) {
      setHTML(box, html`${f.srcTab === 'paste' && f.raw.trim() ? html`<div class="alert warn">No questions found. Check the format above.</div>` : ''}
        <div class="row mt-1">${f.undo ? html`<button class="btn secondary sm" type="button" id="undo-q">↩ Undo ${f.undo.label}</button>` : ''}<button class="btn secondary sm" type="button" id="add-q">＋ Add a question by hand</button></div>`);
      const u0 = $('#undo-q', box);
      if (u0) u0.onclick = () => { const u = f.undo; f.undo = null; f.items = u.items; f.raw = serializeQuestions(f.items); f.rawParsed = f.raw; dirty = true; drawPreview(); };
      $('#add-q', box).onclick = () => editQuestion(null);
      return;
    }
    const warnings = [...(f.extraWarnings || []), ...checkItems(items)];
    const noAns = items.filter((q) => !q.answer).length;
    const av = langAvail(items);
    const show = av.both ? f.pvLang : av.hi && !av.en ? 'hi' : 'en';
    const sections = [...new Set(items.map((q) => q.section).filter(Boolean))];
    const pickT = (q) => (show === 'hi' ? q.textHi || q.text : q.text);
    const pickO = (q, i) => (show === 'hi' ? q.optionsHi?.[i] || q.options[i] : q.options[i]);
    setHTML(box, html`
      <div class="alert ${warnings.length ? 'warn' : 'ok'}">
        <div><strong>${plural(items.length, 'question')} found.</strong>
          ${av.both ? ' English + Hindi.' : av.hi ? ' Hindi only.' : ' English only.'}${sections.length ? ` ${plural(sections.length, 'section')}: ${sections.join(', ')}.` : ''}
          ${noAns ? `${noAns} without an answer (they will not be scored until you set one).` : 'All have answers.'}
          ${warnings.length ? html`<ul>${warnings.slice(0, 12).map((w) => html`<li>${w}</li>`)}${warnings.length > 12 ? html`<li>…and ${warnings.length - 12} more</li>` : ''}</ul>` : ''}</div>
      </div>
      <div class="row between mt-2">
        <strong class="small">Preview</strong>
        ${av.both ? html`<div class="seg">${[['en', 'English'], ['hi', 'हिन्दी']].map(([v, l]) => html`<button type="button" class="${f.pvLang === v ? 'active' : ''}" data-pv="${v}">${l}</button>`)}</div>` : ''}
        <div class="row">
          ${f.undo ? html`<button class="btn secondary sm" type="button" id="undo-q" title="Undo: ${f.undo.label}">↩ Undo</button>` : ''}
          <button class="btn secondary sm" type="button" id="add-q">＋ Add a question</button>
          <button class="btn ghost sm" type="button" id="clear-items">Remove all</button>
        </div>
      </div>
      <div class="q-preview mt-2">${items.map((q, i) => html`
        <div class="item">
          <div class="row between" style="align-items:flex-start;flex-wrap:nowrap">
            <div class="pre" style="font-weight:600;flex:1">${q.section ? html`<span class="badge violet" style="margin-right:6px">${q.section}</span>` : ''}Q${i + 1}. ${pickT(q) ? richText(pickT(q)) : html`<span style="color:var(--bad)">[empty]</span>`}</div>
            <select class="select" style="width:auto;height:32px" data-ans="${i}" aria-label="Answer for question ${i + 1}">
              <option value="">Answer?</option>${OPTION_KEYS.map((k) => html`<option value="${k}" ${q.answer === k ? 'selected' : ''}>${k.toUpperCase()}</option>`)}
            </select>
          </div>
          <div class="opts">${OPTION_KEYS.map((k, oi) => html`<div class="${q.answer === k ? 'ans' : ''}">(${k}) ${pickO(q, oi) || html`<span style="color:var(--bad)">missing</span>`}</div>`)}</div>
          ${(show === 'hi' ? q.explanationHi || q.explanation : q.explanation) ? html`<div class="small muted mt-1 pre">💡 ${show === 'hi' ? q.explanationHi || q.explanation : q.explanation}</div>` : ''}
          <div class="q-actions">
            <button type="button" class="btn ghost sm" data-qa="edit" data-i="${i}">✎ Edit</button>
            <button type="button" class="btn ghost sm" data-qa="dup" data-i="${i}">⧉ Duplicate</button>
            <button type="button" class="btn ghost sm" data-qa="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button type="button" class="btn ghost sm" data-qa="down" data-i="${i}" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button type="button" class="btn ghost sm danger-text" data-qa="del" data-i="${i}">🗑 Delete</button>
          </div>
        </div>`)}</div>`);
    const undo = $('#undo-q', box);
    if (undo) undo.onclick = () => { const u = f.undo; f.undo = null; f.items = u.items; f.raw = serializeQuestions(f.items); f.rawParsed = f.raw; const ta = $('#q-raw', root); if (ta) ta.value = f.raw; dirty = true; drawPreview(); toast(`Undone: ${u.label}.`, 'success'); };
    $('#add-q', box).onclick = () => editQuestion(null);
    $$('[data-pv]', box).forEach((b) => { b.onclick = () => { f.pvLang = b.dataset.pv; drawPreview(); }; });
    $('#clear-items', box).onclick = async () => {
      if (!(await confirmDialog('All questions in this list will be removed (nothing is saved until you press Save). You can undo it.', { title: 'Remove all questions?', okLabel: 'Remove', danger: true }))) return;
      f.extraWarnings = [];
      commit([], 'remove all');
    };
  }
  // answer changed from the preview dropdown
  disposers.push(on(root, 'change', '[data-ans]', (e, sel) => {
    const i = Number(sel.dataset.ans);
    if (!f.items[i]) return;
    f.items[i] = { ...f.items[i], answer: sel.value || null };
    f.raw = serializeQuestions(f.items);
    f.rawParsed = f.raw;
    const ta = $('#q-raw', root);
    if (ta) ta.value = f.raw;
    drawPreview();
  }));

  // ── schedule ─────────────────────────────────────────────────────────────
  function readSchedule() {
    const startAt = fromLocalInput($('#start', root).value);
    const durationMin = Math.round(Number($('#dur', root).value));
    const windowEnabled = $('#win', root).checked;
    const endInput = fromLocalInput($('#end', root).value);
    const endAt = startAt == null || !durationMin ? null : windowEnabled ? endInput : startAt + durationMin * 60000;
    return { startAt, durationMin, windowEnabled, endAt };
  }
  function updateSchedSummary() {
    const s = readSchedule();
    const el = $('#sched-summary', root);
    if (s.startAt == null || !s.durationMin || s.endAt == null) { el.textContent = ''; return; }
    el.textContent = s.windowEnabled
      ? `Open from ${fmtDateTime(s.startAt)} to ${fmtDateTime(s.endAt)}. Each student gets ${s.durationMin} min from when they press Start (less if they start late).`
      : `Everyone writes together: ${fmtDateTime(s.startAt)} → ${fmtDateTime(s.endAt)}.`;
  }
  $('#win', root).onchange = (e) => {
    $('#win-field', root).classList.toggle('hidden', !e.target.checked);
    if (e.target.checked) {
      const s = readSchedule();
      const endEl = $('#end', root);
      if (s.startAt != null && (!fromLocalInput(endEl.value) || fromLocalInput(endEl.value) <= s.startAt + s.durationMin * 60000)) {
        endEl.value = toLocalInput(s.startAt + (s.durationMin + 24 * 60) * 60000);
      }
    }
    updateSchedSummary();
  };
  ['#start', '#dur', '#end'].forEach((sel) => { $(sel, root).addEventListener('input', updateSchedSummary); });
  updateSchedSummary();

  $$('[data-preset]', root).forEach((b) => {
    b.onclick = () => {
      const p = MARKING_PRESETS.find((x) => x.id === b.dataset.preset);
      $('#mc', root).value = p.correct;
      $('#mw', root).value = p.wrong;
      dirty = true;
    };
  });

  $$('input[name="mode"]', root).forEach((r) => {
    r.onchange = () => { f.mode = r.value; drawPaper(); };
  });

  // ── participants ─────────────────────────────────────────────────────────
  let userView = 'all'; // all | selected | not
  const pick = (u) => { f.allowed.add(u.uid); f.excluded.delete(u.uid); };
  function drawPeople() {
    const box = $('#people', root);
    const pool = users.filter((u) => u.status === 'approved');
    const groups = normTags([...tagStats(pool).map((t) => t.name), ...f.autoTags]);
    if (userGroup && !hasTag(groups, userGroup)) userGroup = '';
    const q = userSearch.toLowerCase();
    const inPool = (id) => pool.some((u) => u.uid === id);
    const selCount = pool.filter((u) => f.allowed.has(u.uid)).length;
    const shown = pool.filter((u) => (!userGroup || hasTag(u.tags, userGroup))
      && (userView === 'all' || (userView === 'selected') === f.allowed.has(u.uid))
      && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));
    const unknown = [...f.allowed].filter((id) => !inPool(id));
    const hadFocus = document.activeElement?.id === 'p-search';
    const prevScroll = $('.user-pick', box)?.scrollTop || 0;
    const pct = pool.length ? Math.round((selCount / pool.length) * 100) : 0;
    const gStat = (g) => { const m = pool.filter((u) => hasTag(u.tags, g)); const n = m.filter((u) => f.allowed.has(u.uid)).length; return { total: m.length, n }; };
    setHTML(box, html`
      <div class="pick-summary">
        <div class="grow">
          <div class="row" style="gap:8px;align-items:baseline"><strong>${selCount} selected</strong><span class="muted">of ${plural(pool.length, 'approved student')}</span></div>
          <div class="progress mt-1"><span style="width:${pct}%"></span></div>
          <p class="small muted mt-1">${selCount ? 'Only these students will see this test.' : 'Nobody selected yet — the test will stay invisible to everyone.'}</p>
        </div>
        <div class="row"><button type="button" class="btn secondary sm" id="p-all">Select ${userGroup ? `all in “${userGroup}”` : userView !== 'all' || q ? 'all shown' : 'everyone'}</button><button type="button" class="btn ghost sm" id="p-none">Clear</button></div>
      </div>
      ${groups.length ? html`<p class="small muted-strong" style="margin-bottom:8px">Tap a tag: everyone who has it gets this test, and so does anyone you give the tag to before the test ends</p><div class="group-cards">${groups.map((g) => { const st = gStat(g); const full = hasTag(f.autoTags, g); const part = st.n > 0 && !full;
        return html`<button type="button" class="group-card ${tagTone(g)} ${full ? 'full' : part ? 'part' : ''}" data-gtoggle="${g}" aria-pressed="${full ? 'true' : 'false'}" title="${full ? 'Stop following this tag and remove its students' : 'Give this test to everyone with this tag'}">
          <span class="g-ic">${full ? '✓' : part ? '–' : '＋'}</span><span class="g-name">${g}</span><span class="g-n">${st.n}/${st.total}</span></button>`; })}</div>` : ''}
      <div class="toolbar">
        <input class="input" id="p-search" type="search" placeholder="Search name or email" value="${userSearch}">
        ${groups.length ? html`<div class="chips"><button type="button" class="chip ${!userGroup ? 'active' : ''}" data-pg="">All tags</button>${groups.map((g) => html`<button type="button" class="chip ${userGroup === g ? 'active' : ''}" data-pg="${g}">${g}</button>`)}</div>` : ''}
        <div class="seg">${[['all', 'All'], ['selected', 'Selected'], ['not', 'Not selected']].map(([v, l]) => html`<button type="button" class="${userView === v ? 'active' : ''}" data-pv2="${v}">${l}</button>`)}</div>
      </div>
      ${pool.length ? html`<div class="user-pick">${shown.map((u) => html`
          <label class="${f.allowed.has(u.uid) ? 'on' : ''}"><input type="checkbox" data-pu="${u.uid}" ${f.allowed.has(u.uid) ? 'checked' : ''}>
            <span class="avatar">${initials(u.name)}</span>
            <span class="grow" style="min-width:0"><span style="font-weight:600">${u.name}</span>${isAdminEmail(u.email) ? html` <span class="badge info">You</span>` : ''}<br><span class="small muted">${u.email}</span></span>
            ${u.tags.map(tagLabel)}
          </label>`)}${shown.length ? '' : html`<div class="empty small">No student matches.</div>`}</div>`
        : html`<div class="alert info">No approved students yet. Approve sign-up requests on the <a href="#/admin/users">Students</a> page — you can save this test as a draft meanwhile.</div>`}
      ${unknown.length ? html`<p class="small muted mt-2">${plural(unknown.length, 'selected account is', 'selected accounts are')} no longer approved and will not see the test.</p>` : ''}`);
    const list = $('.user-pick', box); if (list) list.scrollTop = prevScroll;
    const s = $('#p-search', box);
    s.oninput = () => { userSearch = s.value; drawPeople(); };
    if (hadFocus) { const n = $('#p-search', box); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
    $$('[data-pg]', box).forEach((b) => { b.onclick = () => { userGroup = b.dataset.pg; drawPeople(); }; });
    $$('[data-pv2]', box).forEach((b) => { b.onclick = () => { userView = b.dataset.pv2; drawPeople(); }; });
    $$('[data-gtoggle]', box).forEach((b) => {
      b.onclick = () => {
        const t = b.dataset.gtoggle;
        const members = pool.filter((u) => hasTag(u.tags, t));
        if (hasTag(f.autoTags, t)) {
          f.autoTags = withoutTag(f.autoTags, t);
          members.filter((u) => !followsTag(f, u)).forEach((u) => { f.allowed.delete(u.uid); f.excluded.delete(u.uid); });
        } else {
          f.autoTags = withTag(f.autoTags, t);
          members.forEach(pick);
        }
        dirty = true; drawPeople();
      };
    });
    $('#p-all', box).onclick = () => { shown.forEach(pick); dirty = true; drawPeople(); };
    $('#p-none', box).onclick = () => { f.allowed.clear(); f.autoTags = []; f.excluded.clear(); dirty = true; drawPeople(); };
  }
  disposers.push(on(root, 'change', '[data-pu]', (e, cb) => {
    const u = users.find((x) => x.uid === cb.dataset.pu);
    if (!u) return;
    if (cb.checked) pick(u);
    else { f.allowed.delete(u.uid); if (followsTag(f, u)) f.excluded.add(u.uid); } // stays out even though the tag is on
    drawPeople();
  }));

  const unsubUsers = watchAllUsers((list) => {
    users = list;
    // someone tagged while this page is open
    if (phase !== 'ended') users.filter((u) => u.status === 'approved' && followsTag(f, u) && !f.excluded.has(u.uid)).forEach(pick);
    drawPeople();
  }, (e) => toast(friendlyError(e), 'error'));

  drawPaper();

  // ── save ─────────────────────────────────────────────────────────────────
  function collect() {
    const errors = [];
    const title = $('#title', root).value.trim();
    const sched = readSchedule();
    const mc = Number($('#mc', root).value);
    const mw = Number($('#mw', root).value);
    if (!title) errors.push('Give the test a title.');
    if (sched.startAt == null) errors.push('Choose when the test starts.');
    if (!Number.isInteger(sched.durationMin) || sched.durationMin < 1 || sched.durationMin > 600) errors.push('Duration must be between 1 and 600 minutes.');
    if (sched.windowEnabled && (sched.endAt == null || sched.endAt <= sched.startAt)) errors.push('The closing time must be after the start time.');
    if (!(mc > 0)) errors.push('Marks for a correct answer must be more than 0.');
    if (!(mw >= 0)) errors.push('Negative marks cannot be less than 0.');

    let items = null;
    let key = null;
    let explanations = [];
    let explanationsHi = [];
    let questionCount = 0;
    let langFlags = { hasEn: true, hasHi: false };
    if (f.mode === 'cbt') {
      // text typed in the paste tab but never checked is parsed now, so nothing is lost
      if (f.srcTab === 'paste' && f.raw.trim() && f.raw !== f.rawParsed) runParse();
      items = f.items;
      if (!items.length) errors.push('Add at least one question (section 3).');
      if (items.length > MAX_QUESTIONS) errors.push(`Only ${MAX_QUESTIONS} questions are allowed.`);
      const bad = items.findIndex((q) => !q.text || q.options.filter(Boolean).length < 2);
      if (bad >= 0) errors.push(`Question ${bad + 1} needs text and at least two options.`);
      key = items.map((q) => q.answer || null);
      explanations = items.map((q) => q.explanation || '');
      explanationsHi = items.map((q) => q.explanationHi || '');
      questionCount = items.length;
      const av = langAvail(items);
      langFlags = { hasEn: av.en || !av.hi, hasHi: av.hi };
      if (JSON.stringify(items).length > 900_000) errors.push('These questions are too long to store in one go (limit about 900 KB). Split them into two tests or shorten the explanations.');
    } else {
      questionCount = f.count;
      key = f.omrKey.slice(0, f.count);
      if (f.paperSource === 'upload' && !f.file && paperMeta?.source !== 'upload') errors.push('Upload the question paper PDF (section 3).');
      if (f.paperSource === 'drive' && !driveFileId(f.driveUrl)) errors.push('Paste a valid Google Drive file link (section 3).');
    }
    return {
      errors,
      data: {
        title,
        description: $('#desc', root).value.trim(),
        instructions: $('#instr', root).value.trim(),
        mode: f.mode,
        paperSource: f.mode === 'cbt' ? 'questions' : f.paperSource,
        startAt: sched.startAt,
        endAt: sched.endAt,
        durationMin: sched.durationMin,
        questionCount,
        marksCorrect: mc,
        marksWrong: mw,
        showSolutions: $('#sol', root).checked,
        allowedUids: [...f.allowed],
        autoTags: f.autoTags,
        autoExclude: [...f.excluded],
        hasKey: (key || []).some(Boolean),
        ...langFlags,
      },
      items,
      key,
      explanations,
      explanationsHi,
    };
  }

  async function save(publish) {
    if (saving) return;
    const { errors, data, items, key, explanations, explanationsHi } = collect();
    const errBox = $('#errors', root);
    if (errors.length) {
      setHTML(errBox, html`<div class="alert bad" style="margin-bottom:16px"><div><strong>Please fix these:</strong><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div></div>`);
      errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setHTML(errBox, '');

    if (publish) {
      const warnings = [];
      if (!data.allowedUids.length) warnings.push('No student is selected, so nobody will see this test.');
      const missing = key.filter((k) => !k).length;
      if (missing) warnings.push(`${plural(missing, 'question')} ${missing === 1 ? 'has' : 'have'} no answer and will not be scored (you can add answers later).`);
      if (data.startAt < now() && phase !== 'live' && phase !== 'ended') warnings.push('The start time is in the past, so the test will be live immediately.');
      if (warnings.length && !(await confirmDialog(html`<ul style="margin:0;padding-left:18px">${warnings.map((w) => html`<li>${w}</li>`)}</ul>`, { title: 'Publish anyway?', okLabel: 'Publish' }))) return;
    } else if (existing?.status === 'published' && !(await confirmDialog('Students will no longer see this test until you publish it again.', { title: 'Unpublish this test?', okLabel: 'Unpublish', danger: true }))) {
      return;
    }

    saving = true;
    const id = editingId || newExamId();
    data.status = publish ? 'published' : 'draft';
    const steps = html`<div class="stack sm"><p id="save-step" class="muted-strong">Saving…</p><div class="progress"><span id="save-bar" style="width:5%"></span></div></div>`;
    let closeModal = () => {};
    modal({ title: 'Saving test', body: steps, actions: [], dismissible: false, onMount: (m, close) => { closeModal = close; } });
    const step = (msg, pct) => {
      const s = document.getElementById('save-step');
      const b = document.getElementById('save-bar');
      if (s) s.textContent = msg;
      if (b && pct != null) b.style.width = `${pct}%`;
    };

    try {
      if (isNew) { step('Creating test…', 10); await saveExamDoc(id, { ...data, status: 'draft' }, true); }
      if (f.mode === 'cbt') {
        step('Saving questions…', 40);
        await saveQuestions(id, items);
      } else if (f.paperSource === 'upload' && f.file) {
        await uploadPaper(id, f.file, (p) => step(`Uploading PDF… ${Math.round(p * 100)}%`, 20 + p * 60));
        f.file = null;
      } else if (f.paperSource === 'drive') {
        step('Saving paper link…', 50);
        await setDrivePaper(id, driveFileId(f.driveUrl));
      }
      step('Saving answer key…', 85);
      await saveKey(id, key, explanations, explanationsHi);
      step(publish ? 'Publishing…' : 'Saving…', 95);
      await saveExamDoc(id, data, false);
      step('Done', 100);
      dirty = false;
      closeModal(true);
      toast(publish ? 'Test published.' : 'Draft saved.', 'success');
      location.hash = `#/admin/exams/${id}`;
    } catch (err) {
      logError('saveExam', err);
      closeModal(false);
      setHTML(errBox, html`<div class="alert bad" style="margin-bottom:16px">Could not save: ${friendlyError(err)}${isNew ? ' A draft may have been created — check the Tests page.' : ''}</div>`);
      errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally {
      saving = false;
    }
  }

  $('#save-draft', root).onclick = () => save(false);
  $('#save-pub', root).onclick = () => save(true);

  const onBeforeUnload = (e) => { if (dirty && !saving) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onBeforeUnload);

  return () => {
    unsubUsers();
    disposers.forEach((d) => d());
    root.removeEventListener('input', markDirty);
    root.removeEventListener('change', markDirty);
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}

function roundedFuture() {
  const d = new Date(now() + 24 * 3600 * 1000);
  d.setHours(10, 0, 0, 0);
  return d.getTime();
}

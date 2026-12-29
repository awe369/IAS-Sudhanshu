// ─────────────────────────────────────────────────────────────────────────────
//  The exam hall: waiting room → instructions → test (CBT or PDF + OMR) → done.
// ─────────────────────────────────────────────────────────────────────────────
import { session } from '../session.js';
import {
  watchExam, getAttempt, watchAttempt, startAttempt, saveAttemptProgress, submitAttempt,
  getQuestions, getPaperMeta, getReview, loadPaperBytes, examPhase, attemptDeadline,
  lobbyEnter, lobbyLeave, lobbyCount, LOBBY_BEAT_MS, LOBBY_POLL_MS,
} from '../db.js';
import { questionStatus, diffAnswers, adoptRemote, scoreAttempt } from '../scoring.js';
import { openRun, saveRun, runTimeLeft, finishRun } from '../practice.js';
import { drivePreviewUrl } from '../parser.js';
import { mountPdfViewer } from '../pdfviewer.js';
import { OPTION_KEYS } from '../config.js';
import { langAvail, resolveLang, stemView, optView, hasOption, LANG_LABEL } from '../lang.js';
import {
  html, setHTML, $, $$, on, now, fmtClock, fmtDateTime, fmtDuration, fmtTime,
  toast, confirmDialog, modal, friendlyError, logError, debounce, readJSON, writeJSON, store, plural, withBusy, fmtMarking, fmtNum,
} from '../util.js';

const SYNC_DELAY_MS = 1500;
const RETRY_MS = 5000;

export async function renderRunner(root, params, ctx = {}) {
  const examId = params.id;
  const practice = !!params.practice; // same test again after the result: nothing is sent
  const preview = !!params.preview || practice;
  const backTo = practice ? `#/result/${examId}` : preview ? `#/admin/exams/${examId}` : '#/dashboard';
  let practiceKey = null;
  let practiceStart = 0;
  const uid = session.user.uid;
  const myName = session.profile?.name || session.user.displayName || session.user.email;
  const localKey = `portal.att.${examId}.${uid}`;

  let exam = null;
  let attempt = null;
  let stage = 'loading';
  let examGone = false;
  const timers = new Set();
  const disposers = [];
  let viewer = null;

  // test state
  let items = [];          // CBT questions
  let av = { en: true, hi: false, both: false };
  let lang = 'en';
  let qScale = Number(readJSON('portal.qscale', 1)) || 1;
  let count = 0;
  let cur = 0;
  let answers = {};
  let base = {};   // what the server is known to hold; only differences are ever written
  let marked = new Set();
  let visited = new Set([0]);
  let tabSwitches = 0;
  let deadline = Infinity;
  let submitting = false;
  let warned = { five: false, one: false };

  // ── helpers ────────────────────────────────────────────────────────────────
  const every = (fn, ms) => { const t = setInterval(fn, ms); timers.add(t); return t; };
  const stopTimers = () => { timers.forEach(clearInterval); timers.clear(); };

  function shell(content) {
    document.body.classList.remove('exam-mode');
    document.body.classList.add('exam-mode');
    setHTML(root, html`
      <div class="runner">
        <div class="runner-bar">
          <a class="btn secondary sm" href="${backTo}">← Back</a>
          <div class="grow"><div class="t">${exam?.title || 'Test'}</div><div class="s">${myName}</div></div>
        </div>
        <div style="flex:1;overflow:auto">${content}</div>
      </div>`);
  }

  function showMessage(icon, title, text, actions = '') {
    stage = 'message';
    stopTimers();
    shell(html`
      <div class="status-page">
        <div class="big-icon" style="background:var(--surface)">${icon}</div>
        <h1 style="font-size:24px">${title}</h1>
        <p class="muted-strong mt-2">${text}</p>
        <div class="row mt-3" style="justify-content:center">${actions || html`<a class="btn primary" href="${backTo}">${practice ? 'Back to result' : 'Back to my tests'}</a>`}</div>
      </div>`);
  }

  // ── decide what to show ────────────────────────────────────────────────────
  async function decide() {
    if (!ctx.isCurrent?.() && ctx.isCurrent) return;
    if (examGone || !exam) {
      showMessage('🔒', 'Test not available', 'This test does not exist or is no longer assigned to you.');
      return;
    }
    if (practice && !practiceKey) {
      showMessage('🔒', 'Practice is not available', 'Practice opens after the result and the answers of a test are published.');
      return;
    }
    if (preview) { if (stage === 'loading') await beginRunning(); return; }

    const phase = examPhase(exam);
    if (attempt?.status === 'submitted') return showDone();
    if (attempt && attempt.status === 'in_progress') {
      if (now() >= attemptDeadline(exam, attempt)) return finish(true);
      if (stage !== 'running' && stage !== 'starting') await beginRunning();
      return;
    }
    if (phase === 'upcoming') return showLobby();
    if (phase === 'live') { if (stage !== 'instructions' && stage !== 'starting') showInstructions(); return; }
    if (phase === 'ended') return showMessage('⌛', 'This test has ended', `The test closed on ${fmtDateTime(exam.endAt)}. You did not attempt it.`,
      exam.resultsPublished ? html`<a class="btn primary" href="#/result/${examId}">See rank list</a>` : '');
    return showMessage('🔒', 'Test not available', 'This test is not published yet.');
  }

  // ── waiting room ───────────────────────────────────────────────────────────
  function showLobby() {
    if (stage === 'lobby') return;
    stage = 'lobby';
    stopTimers();
    shell(html`
      <div class="container narrow center" style="padding-top:6vh">
        <span class="badge info">Waiting room</span> <span class="badge ok hidden" id="lobby-online" role="status"></span>
        <h1 class="mt-2">${exam.title}</h1>
        <p class="muted-strong mt-1">Starts at <strong>${fmtDateTime(exam.startAt)}</strong> · ${fmtDuration(exam.durationMin * 60000)} · ${plural(exam.questionCount, 'question')}</p>
        <div class="countdown mt-4" aria-live="polite">
          <div class="unit"><div class="n" id="cd-h">00</div><div class="l">Hours</div></div>
          <div class="unit"><div class="n" id="cd-m">00</div><div class="l">Minutes</div></div>
          <div class="unit"><div class="n" id="cd-s" style="color:var(--brand-2)">00</div><div class="l">Seconds</div></div>
        </div>
        <p class="muted mt-3 small">Keep this page open. The test opens here automatically.</p>
        ${instructionsBlock()}
      </div>`);
    const tick = () => {
      const left = exam.startAt - now();
      if (left <= 0) { stopTimers(); stage = 'loading'; decide(); return; }
      const s = Math.floor(left / 1000);
      const set = (id, v) => { const el = $(id, root); if (el) el.textContent = String(v).padStart(2, '0'); };
      set('#cd-h', Math.floor(s / 3600));
      set('#cd-m', Math.floor((s % 3600) / 60));
      set('#cd-s', s % 60);
    };
    tick();
    if (stage !== 'lobby') return;
    every(tick, 250);
    showOnline();
  }

  // "3 online": students with this waiting room open and on screen. The admin is not counted.
  let inLobby = false; // this student is on the list
  let beatAt = 0;
  async function showOnline() {
    const counted = !session.isAdmin;
    let busy = false;
    let off = false;
    let polledAt = 0;
    const step = async () => {
      if (off || busy || stage !== 'lobby' || document.visibilityState === 'hidden') return;
      const t = Date.now();
      const beat = counted && t - beatAt >= LOBBY_BEAT_MS;
      if (!beat && t - polledAt < LOBBY_POLL_MS) return;
      busy = true;
      try {
        if (beat) { beatAt = t; inLobby = true; await lobbyEnter(examId, uid); }
        polledAt = t;
        const n = Math.max(await lobbyCount(examId), counted ? 1 : 0);
        const el = $('#lobby-online', root);
        if (el && stage === 'lobby') { setHTML(el, html`<span class="lobby-dot"></span>${n} online`); el.classList.remove('hidden'); }
      } catch (err) {
        // rules without the waiting room (not published yet): leave the number out
        if (err?.code === 'permission-denied') { off = true; inLobby = false; $('#lobby-online', root)?.classList.add('hidden'); }
        else logError('lobby', err);
      } finally { busy = false; }
    };
    every(step, 2000);
    step();
  }
  function leaveLobby() {
    if (!inLobby || stage !== 'lobby') return;
    inLobby = false;
    beatAt = 0;
    lobbyLeave(examId, uid).catch(() => {}); // not reached: the entry expires by itself
  }

  function instructionsBlock() {
    const lines = (exam.instructions || '').split('\n').map((l) => l.trim()).filter(Boolean);
    return html`
      <div class="card card-pad instructions mt-4">
        <h3>Instructions</h3>
        <ol class="mt-2">
          <li>Marking: <strong>+${exam.marksCorrect}</strong> for a correct answer${exam.marksWrong ? html`, <strong>−${exam.marksWrong}</strong> for a wrong answer` : ', no negative marking'}. Unanswered questions get 0.</li>
          ${exam.mode === 'omr' ? html`<li>The question paper opens on the left; mark your answers on the OMR sheet on the right (on phones use the tabs at the top).</li>` : ''}
          ${lines.map((l) => html`<li>${l}</li>`)}
        </ol>
      </div>`;
  }

  // ── instructions + start ───────────────────────────────────────────────────
  function showInstructions() {
    stage = 'instructions';
    stopTimers();
    const windowLeft = exam.endAt - now();
    const youGet = Math.min(windowLeft, exam.durationMin * 60000);
    shell(html`
      <div class="container narrow" style="padding-top:4vh">
        <span class="badge live"><span class="dot"></span>Live now</span>
        <h1 class="mt-2">${exam.title}</h1>
        ${exam.description ? html`<p class="muted-strong mt-1">${exam.description}</p>` : ''}
        <div class="grid cols-3 mt-3">
          <div class="card stat"><div class="label">Questions</div><div class="value">${exam.questionCount}</div></div>
          <div class="card stat"><div class="label">Your time</div><div class="value">${fmtDuration(youGet)}</div>
            ${youGet < exam.durationMin * 60000 - 30000 ? html`<div class="hint" style="color:var(--warn)">Test closes at ${fmtTime(exam.endAt)}</div>` : ''}</div>
          <div class="card stat"><div class="label">Marking</div><div class="value" style="font-size:22px">${fmtMarking(exam.marksCorrect, exam.marksWrong)}</div></div>
        </div>
        ${instructionsBlock()}
        <div class="card card-pad mt-3">
          <label class="check"><input type="checkbox" id="agree"> I have read the instructions. The timer starts when I press Start.</label>
          <button class="btn primary lg block mt-3" id="start-btn" disabled>Start test</button>
        </div>
      </div>`);
    const agree = $('#agree', root);
    const btn = $('#start-btn', root);
    agree.onchange = () => { btn.disabled = !agree.checked; };
    btn.onclick = () => withBusy(btn, async () => {
      stage = 'starting';
      try {
        attempt = await startAttempt(examId, uid, myName);
        await beginRunning();
      } catch (err) {
        logError('startAttempt', err);
        stage = 'instructions';
        // maybe the attempt was created by another tab or the window closed meanwhile
        try { attempt = await getAttempt(examId, uid); } catch { /* ignore */ }
        if (attempt) { await decide(); return; }
        toast(friendlyError(err), 'error', 6000);
      }
    }, 'Starting…');
  }

  // ── running ────────────────────────────────────────────────────────────────
  async function beginRunning() {
    stage = 'starting';
    restoreState();
    shell(html`<div class="page-loader"><div class="inner"><span class="spinner"></span><span id="load-msg">Opening question paper…</span>
      <div class="progress hidden" id="load-prog" style="width:220px"><span style="width:0"></span></div></div></div>`);

    let paper = null;
    try {
      if (exam.mode === 'cbt') {
        items = await getQuestions(examId);
        count = items.length;
        if (!count) throw new Error('This test has no questions yet. Contact the admin.');
        av = langAvail(items);
        lang = resolveLang(readJSON('portal.lang', 'en'), av);
      } else {
        count = exam.questionCount;
        const meta = await getPaperMeta(examId);
        if (!meta) throw new Error('The question paper has not been uploaded yet. Contact the admin.');
        if (meta.source === 'drive') paper = { kind: 'drive', id: meta.driveId };
        else {
          const prog = $('#load-prog', root);
          prog?.classList.remove('hidden');
          const bytes = await loadPaperBytes(examId, meta, (p) => { const s = $('#load-prog span', root); if (s) s.style.width = `${Math.round(p * 100)}%`; });
          paper = { kind: 'pdf', bytes };
        }
      }
    } catch (err) {
      logError('loadPaper', err);
      stage = 'error';
      showMessage('⚠️', 'Could not open the paper', friendlyError(err), html`
        <button class="btn primary" id="retry">Try again</button>`);
      $('#retry', root).onclick = () => { stage = 'loading'; beginRunning(); };
      return;
    }

    if (cur >= count) cur = 0;
    computeDeadline();
    stage = 'running';
    drawRunner(paper);
    if (practice && stage === 'running') savePractice();
    if (!preview) flushNow();
  }

  function restoreState() {
    if (practice) {
      let run = openRun(examId, uid);
      if (run && runTimeLeft(run, exam.durationMin) <= 0 && !Object.keys(run.answers || {}).length) run = null; // opened once and left
      answers = { ...(run?.answers || {}) };
      marked = new Set(run?.marked || []);
      visited = new Set(run?.visited?.length ? run.visited : [0]);
      cur = Number.isInteger(run?.cur) ? run.cur : 0;
      practiceStart = run?.startedAt || now();
      return;
    }
    if (preview) return;
    const fromServer = attempt || {};
    answers = { ...(fromServer.answers || {}) };
    base = { ...(fromServer.answers || {}) };
    marked = new Set(fromServer.marked || []);
    visited = new Set(fromServer.visited?.length ? fromServer.visited : [0]);
    tabSwitches = fromServer.tabSwitches || 0;
    const local = readJSON(localKey);
    if (local && local.startedAt === fromServer.startedAt && (local.savedAt || 0) > (fromServer.updatedAt || 0)) {
      // re-apply only what this device changed on top of the server's latest, so another device's answers survive
      if (local.base && local.answers) {
        const mine = diffAnswers(local.base, local.answers);
        Object.keys(mine).forEach((k) => { if (mine[k] == null) delete answers[k]; else answers[k] = mine[k]; });
      } else {
        answers = { ...answers, ...local.answers };
      }
      marked = new Set(local.marked || []);
      (local.visited || []).forEach((v) => visited.add(v));
      tabSwitches = Math.max(tabSwitches, local.tabSwitches || 0);
    }
    if (Number.isInteger(local?.cur)) cur = local.cur;
  }

  function computeDeadline() {
    deadline = practice ? practiceStart + exam.durationMin * 60000 : preview ? now() + exam.durationMin * 60000 : attemptDeadline(exam, attempt);
  }

  function snapshot() {
    return {
      answers: { ...answers },
      marked: [...marked].sort((a, b) => a - b),
      visited: [...visited].sort((a, b) => a - b),
      tabSwitches,
    };
  }

  // ── saving ─────────────────────────────────────────────────────────────────
  let changeSeq = 0;
  let syncedSeq = 0;
  let inflight = false;
  let retryTimer = null;

  function setSaveState(kind) {
    const el = $('#save-state', root);
    if (!el) return;
    el.classList.toggle('err', kind === 'error' || kind === 'offline');
    const map = {
      saved: '✓ <span class="txt">All answers saved</span>',
      saving: '<span class="spinner sm"></span><span class="txt">Saving…</span>',
      offline: '⚠ <span class="txt">Offline — saved on this device</span>',
      error: '⚠ <span class="txt">Not synced — retrying</span>',
      preview: '<span class="txt">Preview — nothing is saved</span>',
      practice: '<span class="txt">Practice</span>',
    };
    el.innerHTML = map[kind] || '';
  }

  function changed() {
    changeSeq += 1;
    if (practice) savePractice();
    if (preview) return;
    writeJSON(localKey, { ...snapshot(), base: { ...base }, cur, savedAt: now(), startedAt: attempt?.startedAt ?? null });
    setSaveState(navigator.onLine ? 'saving' : 'offline');
    scheduleSync();
  }
  const savePractice = () => saveRun(examId, uid, { ...snapshot(), cur, startedAt: practiceStart });
  const scheduleSync = debounce(() => sync(), SYNC_DELAY_MS);

  async function sync() {
    if (preview || stage !== 'running' || submitting) return;
    if (inflight) return;
    if (syncedSeq === changeSeq) { setSaveState('saved'); return; }
    inflight = true;
    const seq = changeSeq;
    try {
      const snap = snapshot();
      const patch = diffAnswers(base, snap.answers);
      await saveAttemptProgress(examId, uid, snap, patch);
      Object.keys(patch).forEach((k) => { if (patch[k] == null) delete base[k]; else base[k] = patch[k]; });
      syncedSeq = Math.max(syncedSeq, seq);
      setSaveState(syncedSeq === changeSeq ? 'saved' : 'saving');
    } catch (err) {
      logError('sync', err);
      setSaveState(navigator.onLine ? 'error' : 'offline');
      if (err?.code === 'permission-denied') {
        // window closed or attempt submitted elsewhere — re-read and decide
        inflight = false;
        try { attempt = await getAttempt(examId, uid); } catch { /* ignore */ }
        if (!attempt || attempt.status === 'submitted' || now() >= deadline) { finish(true); return; }
      }
      clearTimeout(retryTimer);
      retryTimer = setTimeout(sync, RETRY_MS);
    } finally {
      inflight = false;
    }
    if (syncedSeq !== changeSeq && stage === 'running') scheduleSync();
  }
  function flushNow() { scheduleSync.cancel(); return sync(); }

  // ── runner UI ──────────────────────────────────────────────────────────────
  function drawRunner(paper) {
    const omr = exam.mode === 'omr';
    setHTML(root, html`
      <div class="runner">
        <div class="runner-bar">
          <div class="grow">
            <div class="t">${exam.title}</div>
            <div class="s">${myName} · ${plural(count, 'question')} · ${fmtMarking(exam.marksCorrect, exam.marksWrong)}</div>
          </div>
          <div class="save-state" id="save-state" aria-live="polite"></div>
          ${!omr ? html`<div class="rb-tools">
            ${av.both ? html`<select class="rb-select" id="lang-sel" aria-label="Language">${['en', 'hi', 'both'].map((l) => html`<option value="${l}" ${lang === l ? 'selected' : ''}>${LANG_LABEL[l]}</option>`)}</select>` : ''}
            <button class="btn secondary sm" id="fs-minus" title="Smaller text" aria-label="Smaller text">A−</button>
            <button class="btn secondary sm" id="fs-plus" title="Larger text" aria-label="Larger text">A+</button>
          </div>` : ''}
          <button class="btn secondary sm" id="instr-btn" title="Instructions">ℹ</button>
          <div class="timer" id="timer" role="timer" aria-label="Time left">--:--:--</div>
          <button class="btn secondary sm" id="fs-btn" title="Full screen" aria-label="Full screen">⛶</button>
          <button class="btn danger sm" id="submit-top">Submit</button>
        </div>
        ${practice ? html`<div class="preview-banner">Practice — your real score and rank do not change.</div>` : preview ? html`<div class="preview-banner">Admin preview — answers are not saved and the timer is only for show.</div>` : ''}
        <div class="mobile-switch">
          <button class="active" data-pane="main">${omr ? 'Question paper' : 'Question'}</button>
          <button data-pane="side">${omr ? 'Answer sheet' : 'All questions'} (<span data-answered>0</span>/${count})</button>
        </div>
        <div class="runner-body ${omr ? 'omr' : ''}" id="rbody">
          ${omr ? paperPane(paper) : questionPane()}
          <aside class="side">
            <div class="side-head">
              <div class="cand"><span class="avatar">${(myName || '?').slice(0, 1).toUpperCase()}</span><div style="min-width:0"><div class="n">${myName}</div><div class="e">${exam.title}</div></div></div>
              <div class="row between"><strong>${omr ? 'OMR answer sheet' : 'Question palette'}</strong><span class="small muted"><span data-answered>0</span>/${count} answered</span></div>
              <div class="legend mt-2" id="legend"></div>
            </div>
            <div class="side-scroll">${omr ? html`<div class="omr-list" id="omr"></div>` : html`<div class="palette" id="palette"></div>`}</div>
            <div class="side-foot"><button class="btn danger block" id="submit-side">Submit test</button></div>
          </aside>
        </div>
      </div>`);

    setSaveState(practice ? 'practice' : preview ? 'preview' : 'saved');

    // pane switch (phones)
    $$('.mobile-switch [data-pane]', root).forEach((b) => {
      b.onclick = () => {
        $$('.mobile-switch [data-pane]', root).forEach((x) => x.classList.toggle('active', x === b));
        $('#rbody', root).classList.toggle('show-side', b.dataset.pane === 'side');
      };
    });
    $('#submit-top', root).onclick = () => askSubmit();
    $('#submit-side', root).onclick = () => askSubmit();
    $('#fs-btn', root).onclick = () => {
      const el = document.documentElement;
      if (!document.fullscreenElement) el.requestFullscreen?.().catch(() => toast('Full screen is not available on this device.'));
      else document.exitFullscreen?.();
    };

    $('#instr-btn', root).onclick = () => modal({
      title: 'Instructions', body: html`<div class="instructions">${instructionsBlock()}</div>`,
      actions: [{ label: 'Close', value: true, variant: 'primary' }], size: 'wide',
    });
    const applyScale = () => { const el = $('#qscroll', root); if (el) el.style.setProperty('--qs', String(qScale)); };
    if (!omr) {
      const ls = $('#lang-sel', root);
      if (ls) ls.onchange = () => { lang = ls.value; writeJSON('portal.lang', lang); drawQuestion(); };
      $('#fs-minus', root).onclick = () => { qScale = Math.max(0.8, +(qScale - 0.1).toFixed(1)); writeJSON('portal.qscale', qScale); applyScale(); };
      $('#fs-plus', root).onclick = () => { qScale = Math.min(1.8, +(qScale + 0.1).toFixed(1)); writeJSON('portal.qscale', qScale); applyScale(); };
    }

    if (omr) {
      drawOmr();
      mountPaper(paper);
    } else {
      drawPalette();
      drawQuestion();
      applyScale();
      bindQuestionPane();
    }
    updateCounts();
    startClock();
  }

  // CBT ───────────────────────────────────────────────────────────────────────
  function questionPane() {
    return html`
      <section class="q-pane">
        <div class="q-head"><span><span class="qn" id="qn"></span><span class="badge violet hidden" id="qsec" style="margin-left:10px"></span></span><span class="small muted" id="qmarks"></span></div>
        <div class="q-scroll" id="qscroll"><div class="q-text" id="qtext"></div><div class="options" id="qopts" role="radiogroup"></div></div>
        <div class="q-actions">
          <button class="btn secondary" id="mark-next">Mark for review & next</button>
          <button class="btn ghost" id="clear">Clear response</button>
          <span class="spacer"></span>
          <button class="btn secondary" id="prev">← Previous</button>
          <button class="btn primary" id="next">Save & next →</button>
        </div>
      </section>`;
  }

  function drawQuestion() {
    const q = items[cur] || { text: '', options: [] };
    $('#qn', root).textContent = `Question ${cur + 1} of ${count}`;
    $('#qmarks', root).textContent = marked.has(cur) ? '⚑ Marked for review' : '';
    const secEl = $('#qsec', root);
    secEl.textContent = q.section || '';
    secEl.classList.toggle('hidden', !q.section);
    setHTML($('#qtext', root), stemView(q, lang));
    setHTML($('#qopts', root), html`${OPTION_KEYS.map((k, i) => (hasOption(q, i) ? html`
      <button class="option ${answers[cur] === k ? 'selected' : ''}" data-opt="${k}" role="radio" aria-checked="${answers[cur] === k}">
        <span class="key">${k}</span><span class="o-wrap">${optView(q, i, lang)}</span>
      </button>` : ''))}`);
    $('#prev', root).disabled = cur === 0;
    $('#next', root).textContent = cur === count - 1 ? 'Save' : 'Save & next →';
    $('#qscroll', root).scrollTop = 0;
  }

  function bindQuestionPane() {
    disposers.push(on($('#qopts', root), 'click', '[data-opt]', (e, b) => {
      const k = b.dataset.opt;
      if (answers[cur] === k) delete answers[cur]; else answers[cur] = k;
      afterAnswerChange();
    }));
    $('#clear', root).onclick = () => { if (answers[cur]) { delete answers[cur]; afterAnswerChange(); } };
    $('#prev', root).onclick = () => goTo(cur - 1);
    $('#next', root).onclick = () => { if (cur < count - 1) goTo(cur + 1); else toast('This is the last question. Use Submit when you are done.'); };
    $('#mark-next', root).onclick = () => {
      if (marked.has(cur)) marked.delete(cur); else marked.add(cur);
      changed();
      if (cur < count - 1) goTo(cur + 1); else { drawQuestion(); drawPalette(); updateCounts(); }
    };
    disposers.push(on($('#palette', root), 'click', '[data-q]', (e, b) => {
      goTo(Number(b.dataset.q));
      $('#rbody', root).classList.remove('show-side');
      $$('.mobile-switch [data-pane]', root).forEach((x) => x.classList.toggle('active', x.dataset.pane === 'main'));
    }));
    const onKey = (e) => {
      if (stage !== 'running' || document.querySelector('.modal-backdrop')) return;
      if (e.target.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (OPTION_KEYS.includes(k) || ['1', '2', '3', '4'].includes(k)) {
        const key = OPTION_KEYS.includes(k) ? k : OPTION_KEYS[Number(k) - 1];
        if (!hasOption(items[cur] || {}, OPTION_KEYS.indexOf(key))) return;
        answers[cur] = key;
        afterAnswerChange();
      } else if (e.key === 'ArrowRight') goTo(cur + 1);
      else if (e.key === 'ArrowLeft') goTo(cur - 1);
    };
    document.addEventListener('keydown', onKey);
    disposers.push(() => document.removeEventListener('keydown', onKey));
  }

  function afterAnswerChange() {
    changed();
    drawQuestion();
    paintPal(cur);
    updateCounts();
  }

  function goTo(i) {
    if (i < 0 || i >= count) return;
    const prev = cur;
    cur = i;
    visited.add(i);
    changed();
    drawQuestion();
    paintPal(prev);
    paintPal(cur);
    updateCounts();
  }

  function drawPalette() {
    let last = null;
    setHTML($('#palette', root), html`${Array.from({ length: count }, (_, i) => {
      const sec = items[i]?.section || '';
      const head = sec !== last && sec ? html`<div class="pal-sec">${sec}</div>` : '';
      last = sec;
      return html`${head}<button class="pal" data-q="${i}" aria-label="Question ${i + 1}">${i + 1}</button>`;
    })}`);
    for (let i = 0; i < count; i++) paintPal(i);
  }
  function paintPal(i) {
    const b = $(`#palette [data-q="${i}"]`, root);
    if (!b) return;
    b.className = `pal s-${questionStatus(i, answers, marked, visited)}${i === cur ? ' current' : ''}`;
  }

  // OMR ───────────────────────────────────────────────────────────────────────
  function paperPane(paper) {
    if (paper?.kind === 'drive') {
      return html`<section class="paper-pane"><div class="paper-tools"><span>Question paper</span><span class="grow"></span>
        <span class="small">If the paper does not show, sign in to Google in this browser.</span></div>
        <iframe class="paper-frame" src="${drivePreviewUrl(paper.id)}" allow="fullscreen" referrerpolicy="no-referrer" title="Question paper"></iframe></section>`;
    }
    return html`<section class="paper-pane" id="paper-pane"><div class="paper-tools"></div><div class="paper-scroll"><div class="paper-msg"><span class="spinner"></span><p class="mt-2">Rendering paper…</p></div></div></section>`;
  }

  async function mountPaper(paper) {
    if (paper?.kind !== 'pdf') return;
    try {
      viewer = await mountPdfViewer($('#paper-pane', root), paper.bytes);
    } catch (err) {
      logError('pdf', err);
      const box = $('#paper-pane .paper-scroll', root);
      if (box) setHTML(box, html`<div class="paper-msg">⚠️ ${friendlyError(err)}<br><button class="btn secondary sm mt-2" id="pdf-dl">Download paper instead</button></div>`);
      const dl = $('#pdf-dl', root);
      if (dl) dl.onclick = () => {
        const url = URL.createObjectURL(new Blob([paper.bytes], { type: 'application/pdf' }));
        window.open(url, '_blank', 'noopener');
      };
    }
  }

  function drawOmr() {
    setHTML($('#omr', root), html`${Array.from({ length: count }, (_, i) => html`
      <div class="omr-row" data-row="${i}">
        <span class="qn">${i + 1}</span>
        ${OPTION_KEYS.map((k) => html`<button class="bubble" data-q="${i}" data-k="${k}" aria-label="Question ${i + 1} option ${k}">${k}</button>`)}
        <button class="icon-btn flag-btn" data-flag="${i}" title="Mark for review" aria-label="Mark question ${i + 1} for review">⚑</button>
      </div>`)}`);
    for (let i = 0; i < count; i++) paintRow(i);
    disposers.push(on($('#omr', root), 'click', '[data-k]', (e, b) => {
      const i = Number(b.dataset.q);
      const k = b.dataset.k;
      if (answers[i] === k) delete answers[i]; else answers[i] = k;
      visited.add(i);
      changed();
      paintRow(i);
      updateCounts();
    }));
    disposers.push(on($('#omr', root), 'click', '[data-flag]', (e, b) => {
      const i = Number(b.dataset.flag);
      if (marked.has(i)) marked.delete(i); else marked.add(i);
      changed();
      paintRow(i);
      updateCounts();
    }));
  }
  function paintRow(i) {
    const row = $(`#omr [data-row="${i}"]`, root);
    if (!row) return;
    row.classList.toggle('flag', marked.has(i));
    $$('.bubble', row).forEach((b) => b.classList.toggle('on', answers[i] === b.dataset.k));
    const f = $('.flag-btn', row);
    f.style.color = marked.has(i) ? 'var(--violet)' : '';
  }

  // shared ────────────────────────────────────────────────────────────────────
  function counts() {
    let answered = 0; let markedN = 0; let markedAns = 0; let skipped = 0;
    for (let i = 0; i < count; i++) {
      const s = questionStatus(i, answers, marked, visited);
      if (s === 'answered') answered += 1;
      else if (s === 'answered-marked') { answered += 1; markedAns += 1; }
      else if (s === 'marked') markedN += 1;
      else if (s === 'skipped') skipped += 1;
    }
    return { answered, marked: markedN, markedAns, skipped, unseen: count - answered - markedN - skipped };
  }

  function updateCounts() {
    const c = counts();
    $$('[data-answered]', root).forEach((el) => { el.textContent = String(c.answered); });
    const legend = $('#legend', root);
    if (!legend) return;
    setHTML(legend, exam.mode === 'omr'
      ? html`<span><i class="s-answered">${c.answered}</i>Answered</span><span><i class="s-unseen" style="color:var(--text-2)">${count - c.answered}</i>Not answered</span>
             <span><i class="s-marked">${c.marked + c.markedAns}</i>Marked</span>`
      : html`<span><i class="s-answered">${c.answered - c.markedAns}</i>Answered</span>
             <span><i class="s-skipped">${c.skipped}</i>Not answered</span>
             <span><i class="s-marked">${c.marked}</i>Marked</span>
             <span><i class="s-answered-marked">${c.markedAns}</i>Answered & marked</span>
             <span><i class="s-unseen" style="color:var(--text-2)">${c.unseen}</i>Not visited</span>`);
  }

  // ── clock ──────────────────────────────────────────────────────────────────
  function startClock() {
    const tick = () => {
      const left = deadline - now();
      const el = $('#timer', root);
      if (el) {
        el.textContent = fmtClock(left);
        el.classList.toggle('warn', left <= 10 * 60000 && left > 2 * 60000);
        el.classList.toggle('danger', left <= 2 * 60000);
      }
      if (!warned.five && left <= 5 * 60000 && left > 4 * 60000) { warned.five = true; toast('5 minutes left.', 'warn', 5000); }
      if (!warned.one && left <= 60000 && left > 50000) { warned.one = true; toast('1 minute left. Your test will be submitted automatically.', 'warn', 6000); }
      if (left <= 0 && stage === 'running') {
        if (practice) { finishPractice(true); return; }
        if (preview) { stopTimers(); toast('Preview time over.'); return; }
        finish(true);
      }
    };
    tick();
    every(tick, 500);
  }

  // ── submit ─────────────────────────────────────────────────────────────────
  function sectionSummary() {
    const groups = [];
    const idx = new Map();
    for (let i = 0; i < count; i++) {
      const name = (exam.mode === 'cbt' && items[i]?.section) || 'All questions';
      if (!idx.has(name)) { idx.set(name, groups.length); groups.push({ name, total: 0, answered: 0, marked: 0, unseen: 0 }); }
      const g = groups[idx.get(name)];
      g.total += 1;
      const st = questionStatus(i, answers, marked, visited);
      if (st === 'answered' || st === 'answered-marked') g.answered += 1;
      if (st === 'marked' || st === 'answered-marked') g.marked += 1;
      if (st === 'unseen') g.unseen += 1;
    }
    return groups;
  }

  async function askSubmit() {
    if (submitting) return;
    const c = counts();
    const groups = sectionSummary();
    const ok = await confirmDialog(html`
      <div>You have answered <strong>${c.answered}</strong> of <strong>${count}</strong> questions.
        ${c.marked ? html`<span> ${plural(c.marked, 'question')} marked for review without an answer.</span>` : ''}</div>
      <div class="table-wrap mt-2"><table class="table sum-table">
        <thead><tr><th>Section</th><th class="num">Total</th><th class="num">Answered</th><th class="num">Not answered</th><th class="num">Marked</th><th class="num">Not visited</th></tr></thead>
        <tbody>${groups.map((g) => html`<tr><td>${g.name}</td><td class="num">${g.total}</td><td class="num" style="color:var(--ok);font-weight:700">${g.answered}</td>
          <td class="num" style="color:${g.total - g.answered ? 'var(--bad)' : 'inherit'}">${g.total - g.answered}</td><td class="num">${g.marked}</td><td class="num">${g.unseen}</td></tr>`)}</tbody>
      </table></div>
      <div class="mt-2 small">After submitting you cannot change your answers.</div>`, {
      title: 'Submit test?', okLabel: 'Submit now', cancelLabel: 'Keep working',
    });
    if (!ok) return;
    if (practice) { finishPractice(false); return; }
    if (preview) { toast('Preview finished.'); location.hash = `#/admin/exams/${examId}`; return; }
    finish(false);
  }

  function finishPractice(auto) {
    if (stage !== 'running') return;
    stage = 'done';
    stopTimers();
    document.querySelector('.modal-backdrop [data-close]')?.click();
    finishRun(examId, uid, answers);
    const sc = scoreAttempt(answers, practiceKey, exam.marksCorrect, exam.marksWrong);
    const real = attempt ? scoreAttempt(attempt.answers, practiceKey, exam.marksCorrect, exam.marksWrong).score : null;
    const diff = real == null ? 0 : sc.score - real;
    shell(html`
      <div class="status-page">
        <div class="big-icon" style="background:var(--ok-soft)">🎯</div>
        <h1 style="font-size:26px">${auto ? 'Time is up' : 'Practice finished'}</h1>
        <p class="muted-strong mt-2">${exam.title}</p>
        <div class="grid cols-2 mt-3">
          <div class="card stat"><div class="label">Practice score</div><div class="value">${fmtNum(sc.score)} / ${fmtNum(sc.maxScore)}</div>
            ${real == null ? '' : html`<div class="hint">${Math.abs(diff) < 0.005 ? 'Same as' : `${fmtNum(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than`} in the real test</div>`}</div>
          <div class="card stat"><div class="label">Correct / wrong</div><div class="value">${sc.correct} / ${sc.wrong}</div><div class="hint">${sc.unattempted} not answered</div></div>
        </div>
        <p class="muted mt-3">Your real score and rank have not changed.</p>
        <div class="row mt-3" style="justify-content:center">
          <a class="btn secondary" href="#/result/${examId}">Back to result</a>
          <a class="btn primary" href="#/result/${examId}?practice=1">See my answers</a>
        </div>
      </div>`);
  }

  async function finish(auto) {
    if (submitting || preview) return;
    submitting = true;
    stage = 'submitting';
    stopTimers();
    scheduleSync.cancel();
    clearTimeout(retryTimer);
    // fold in anything saved from another device before sending, so nothing is lost
    if (attempt?.status !== 'submitted') {
      try {
        const fresh = await Promise.race([getAttempt(examId, uid), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]);
        if (fresh) { tabSwitches = Math.max(tabSwitches, fresh.tabSwitches || 0); adoptRemote(answers, base, fresh.answers); fresh.visited.forEach((v) => visited.add(v)); if (fresh.status === 'submitted') attempt = fresh; }
      } catch { /* offline — send what we have; only changed answers are written */ }
    }
    const payload = snapshot();
    shell(html`<div class="page-loader"><div class="inner"><span class="spinner"></span>${auto ? 'Time is up — submitting your answers…' : 'Submitting your answers…'}</div></div>`);

    let note = '';
    if (attempt?.status !== 'submitted') {
      try {
        await Promise.race([
          submitAttempt(examId, uid, payload, auto, diffAnswers(base, payload.answers)),
          new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'deadline-exceeded' })), 20000)),
        ]);
      } catch (err) {
        logError('submit', err);
        if (err?.code === 'permission-denied') {
          note = 'The submission window had already closed. Your answers saved before the deadline will be evaluated.';
        } else if (err?.code === 'deadline-exceeded' || !navigator.onLine) {
          note = 'Your submission is queued. Keep this page open until you are back online.';
        } else {
          note = `Submission problem: ${friendlyError(err)} Your saved answers will still be evaluated.`;
        }
      }
    }
    try { attempt = await getAttempt(examId, uid); } catch { /* offline */ }
    if (attempt?.status === 'submitted' || !note) store.removeItem(localKey);
    submitting = false;
    showDone(note, payload);
  }

  function showDone(note = '', payload = null) {
    stage = 'done';
    stopTimers();
    const ans = attempt?.status === 'submitted' || !payload ? Object.keys(attempt?.answers || {}).length : Object.keys(payload.answers).length;
    shell(html`
      <div class="status-page">
        <div class="big-icon" style="background:var(--ok-soft)">✅</div>
        <h1 style="font-size:26px">Test submitted</h1>
        <p class="muted-strong mt-2">${exam.title}</p>
        <div class="grid cols-2 mt-3">
          <div class="card stat"><div class="label">Answered</div><div class="value">${ans} / ${exam.questionCount}</div></div>
          <div class="card stat"><div class="label">Submitted</div><div class="value" style="font-size:18px">${fmtDateTime(attempt?.submittedAt || now())}</div></div>
        </div>
        ${note ? html`<div class="alert warn mt-3" style="text-align:left">${note}</div>` : ''}
        <p class="muted mt-3">${exam.resultsPublished ? 'Results are out.' : 'Your result and rank will appear once the admin publishes them.'}</p>
        <div class="row mt-3" style="justify-content:center">
          <a class="btn secondary" href="#/dashboard">Back to my tests</a>
          ${exam.resultsPublished ? html`<a class="btn primary" href="#/result/${examId}">View result</a>` : ''}
        </div>
      </div>`);
  }

  // ── global listeners ───────────────────────────────────────────────────────
  let unloading = false;
  const onPageHide = () => { unloading = true; leaveLobby(); };
  const onVisibility = () => {
    if (stage !== 'running' || preview || unloading) return;
    if (document.visibilityState === 'hidden') {
      tabSwitches += 1;
      changed();
      flushNow();
    } else {
      toast(`You left the test window (${plural(tabSwitches, 'time')}). This is recorded.`, 'warn', 4000);
      // timers may have been throttled in the background
      if (now() >= deadline) finish(true);
    }
  };
  const onBeforeUnload = (e) => {
    unloading = true;
    setTimeout(() => { unloading = false; }, 1000); // reload cancelled → keep counting
    if (stage === 'running' && !preview && (syncedSeq !== changeSeq || inflight)) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  const onOnline = () => { if (stage === 'running') { setSaveState('saving'); flushNow(); } };
  const onOffline = () => { if (stage === 'running') setSaveState('offline'); };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  // ── load ───────────────────────────────────────────────────────────────────
  let firstExam = true;
  const unsubExam = watchExam(examId, (e) => {
    const prevEnd = exam?.endAt;
    const prevDur = exam?.durationMin;
    exam = e;
    examGone = !e;
    if (firstExam) return; // initial load handled below
    if (!e) { if (stage === 'running') finish(true); else decide(); return; }
    if (stage === 'running') {
      computeDeadline();
      if (!practice && (e.endAt !== prevEnd || e.durationMin !== prevDur)) {
        const diff = e.endAt - prevEnd;
        toast(diff > 0 ? 'The admin extended the time.' : 'The admin changed the end time.', 'warn', 5000);
      }
      if (!preview && (e.status !== 'published' || !e.visibleTo.includes(uid))) finish(true);
      return;
    }
    if (stage === 'lobby' || stage === 'instructions' || stage === 'message') { stage = stage === 'message' ? 'loading' : stage; decide(); }
  }, (err) => {
    examGone = true;
    if (err?.code === 'permission-denied' && stage === 'running') finish(true);
    else if (firstExam) { /* handled by initial wait */ } else decide();
  });

  // live merge: answers saved from the student's other device appear here, and a submit elsewhere ends this session
  function repaintAll() {
    if (exam.mode === 'omr') { for (let i = 0; i < count; i++) paintRow(i); }
    else { drawQuestion(); for (let i = 0; i < count; i++) paintPal(i); }
    updateCounts();
  }
  const unsubAttempt = preview ? () => {} : watchAttempt(examId, uid, (a) => {
    if (!a || stage !== 'running' || submitting) return;
    if (a.status === 'submitted') {
      attempt = a;
      toast('This test was submitted from another device.', 'warn', 5000);
      finish(true);
      return;
    }
    const diff = adoptRemote(answers, base, a.answers);
    tabSwitches = Math.max(tabSwitches, a.tabSwitches || 0); // the server only accepts a non-decreasing counter
    a.visited.forEach((v) => visited.add(v));
    if (diff.length) {
      writeJSON(localKey, { ...snapshot(), base: { ...base }, cur, savedAt: now(), startedAt: attempt?.startedAt ?? null });
      repaintAll();
      toast(`Synced ${plural(diff.length, 'answer')} from your other device.`, 'success', 3500);
    }
  }, () => { /* offline / denied: the normal save path reports it */ });

  // wait for the first exam snapshot
  await new Promise((resolve) => {
    const t = setInterval(() => { if (exam || examGone) { clearInterval(t); resolve(); } }, 50);
    setTimeout(() => { clearInterval(t); resolve(); }, 15000);
  });
  firstExam = false;

  if (practice && exam?.resultsPublished) {
    try {
      const [{ solutions }, mine] = await Promise.all([getReview(examId), getAttempt(examId, uid)]);
      attempt = mine; // only to compare the score at the end
      if (mine && !solutions.hidden && solutions.answers?.some(Boolean)) practiceKey = solutions.answers;
    } catch (err) { logError('practice', err); }
  }
  if (!preview && exam) {
    try { attempt = await getAttempt(examId, uid); } catch (err) { logError('getAttempt', err); }
  }
  await decide();

  // re-evaluate occasionally (e.g. lobby → live, instructions page left open past the end)
  const reeval = setInterval(() => {
    if (stage === 'instructions' && examPhase(exam) !== 'live') { stage = 'loading'; decide(); }
  }, 5000);

  return () => {
    clearInterval(reeval);
    leaveLobby();
    stopTimers();
    scheduleSync.cancel();
    clearTimeout(retryTimer);
    if (stage === 'running' && !preview && syncedSeq !== changeSeq) sync();
    unsubExam();
    unsubAttempt();
    disposers.forEach((d) => d());
    viewer?.destroy();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.body.classList.remove('exam-mode');
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  };
}

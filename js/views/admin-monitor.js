// ─────────────────────────────────────────────────────────────────────────────
//  One test: live monitoring, time controls, evaluation and result publishing.
// ─────────────────────────────────────────────────────────────────────────────
import {
  watchExam, watchAllUsers, watchAttempts, getKey, getQuestions, examPhase, attemptDeadline, setExamPublished,
  extendExam, endExamNow, adminResetAttempt, adminForceSubmit, publishResults, unpublishResults, deleteExamDeep,
} from '../db.js';
import { scoreAttempt, rankRows, sectionBreakdown, questionStats } from '../scoring.js';
import { langAvail, resolveLang, stemView, optView, hasOption, LANG_LABEL } from '../lang.js';
import { OPTION_KEYS } from '../config.js';
import { phaseBadge } from './admin-exams.js';
import {
  html, setHTML, $, $$, on, now, toast, modal, confirmDialog, friendlyError, logError, fmtDateTime, fmtDuration,
  fmtAgo, fmtNum, fmtCountdown, plural, withBusy, downloadText, csvRow, initials, fmtMarking,
} from '../util.js';

export async function renderExamMonitor(root, { id }) {
  let exam;
  let examGone = false;
  let users = [];
  let attempts = [];
  let key = null;
  let loadedKeyAt = 0;

  let questions = null;
  async function ensureQuestions() {
    if (exam?.mode !== 'cbt') return [];
    if (!questions) { try { questions = await getQuestions(id); } catch (err) { logError('questions', err); questions = []; } }
    return questions;
  }

  /** One student's answer sheet: which questions were right, wrong or skipped. */
  async function openAnswers(uid) {
    const row = buildRows().find((r) => r.uid === uid);
    if (!row?.attempt) return;
    if (!key?.answers?.length) await refreshKey();
    const qs = await ensureQuestions();
    const kk = key?.answers || [];
    if (!kk.some(Boolean)) { toast('No answer key is set for this test yet, so answers cannot be checked.', 'warn', 5000); return; }
    const n = exam.mode === 'cbt' ? qs.length : exam.questionCount;
    const mine = row.attempt.answers || {};
    const items = Array.from({ length: n }, (_, i) => {
      const k = kk[i] || null;
      const a = mine[i] ?? mine[String(i)] ?? null;
      return { i, k, a, status: !k ? 'dropped' : !a ? 'skipped' : a === k ? 'correct' : 'wrong' };
    });
    const sc = scoreAttempt(mine, kk, exam.marksCorrect, exam.marksWrong);
    const sections = exam.mode === 'cbt' ? sectionBreakdown(qs, kk, mine) : [];
    const av = langAvail(qs);
    let lang = resolveLang('en', av);
    let filter = 'all';
    const listOf = (st) => items.filter((x) => x.status === st).map((x) => x.i + 1);
    const labelOf = { correct: 'Correct', wrong: 'Wrong', skipped: 'Not answered', dropped: 'Dropped' };

    await modal({
      title: `${row.name} — answer sheet`,
      size: 'wide',
      body: html`<div id="ans-box"></div>`,
      actions: [{ label: 'Close', value: true, variant: 'primary' }],
      onMount: (wrap) => {
        const box = $('#ans-box', wrap);
        const draw = () => {
          const shown = items.filter((x) => filter === 'all' || x.status === filter);
          const long = (arr) => (arr.length ? arr.join(', ') : '—');
          setHTML(box, html`
            <div class="ans-head">
              <div><div class="small muted">Score</div><div class="big">${fmtNum(sc.score)} <span class="small muted">/ ${fmtNum(sc.maxScore)}</span></div></div>
              <div><div class="small muted">Correct</div><div class="big" style="color:var(--ok)">${sc.correct}</div></div>
              <div><div class="small muted">Wrong</div><div class="big" style="color:var(--bad)">${sc.wrong}</div></div>
              <div><div class="small muted">Not answered</div><div class="big">${sc.unattempted}</div></div>
              <div><div class="small muted">Accuracy</div><div class="big">${sc.accuracy == null ? '—' : `${sc.accuracy}%`}</div></div>
            </div>
            <div class="ans-grid mt-2">${items.map((x) => html`<button type="button" class="ans-chip ${x.status}" data-jump="${x.i}" title="Q${x.i + 1}: ${labelOf[x.status]}">${x.i + 1}</button>`)}</div>
            <div class="ans-legend small"><span><i class="ans-chip correct"></i>Correct</span><span><i class="ans-chip wrong"></i>Wrong</span><span><i class="ans-chip skipped"></i>Not answered</span></div>
            <div class="ans-lists small mt-2">
              <div><strong style="color:var(--bad)">✗ Wrong (${sc.wrong}):</strong> ${long(listOf('wrong'))}</div>
              <div><strong style="color:var(--ok)">✓ Correct (${sc.correct}):</strong> ${long(listOf('correct'))}</div>
              <div><strong>— Not answered (${sc.unattempted}):</strong> ${long(listOf('skipped'))}</div>
            </div>
            ${sections.length > 1 ? html`<div class="table-wrap mt-2"><table class="table"><thead><tr><th>Section</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Not answered</th></tr></thead>
              <tbody>${sections.map((x) => html`<tr><td>${x.name}</td><td class="num" style="color:var(--ok)">${x.correct}</td><td class="num" style="color:var(--bad)">${x.wrong}</td><td class="num">${x.skipped}</td></tr>`)}</tbody></table></div>` : ''}
            <div class="row between mt-3">
              <div class="seg">${[['all', 'All'], ['wrong', 'Wrong'], ['correct', 'Correct'], ['skipped', 'Not answered']].map(([v, l]) => html`<button type="button" class="${filter === v ? 'active' : ''}" data-af="${v}">${l}</button>`)}</div>
              ${av.both && exam.mode === 'cbt' ? html`<div class="seg">${['en', 'hi', 'both'].map((l) => html`<button type="button" class="${lang === l ? 'active' : ''}" data-al="${l}">${LANG_LABEL[l]}</button>`)}</div>` : ''}
            </div>
            <div class="ans-list mt-2">${shown.length ? shown.map(({ i, k, a, status }) => {
              const tag = { correct: html`<span class="badge ok">Correct</span>`, wrong: html`<span class="badge bad">Wrong</span>`, skipped: html`<span class="badge">Not answered</span>`, dropped: html`<span class="badge warn">Dropped</span>` }[status];
              if (exam.mode === 'omr') {
                return html`<div class="ans-row omr-line" id="ans-q-${i}"><span class="qn">Q${i + 1}</span>
                  <span>Student: <strong>${a ? a.toUpperCase() : '—'}</strong></span><span>Correct: <strong>${k ? k.toUpperCase() : '—'}</strong></span>${tag}</div>`;
              }
              const q = qs[i] || { text: '', options: [] };
              return html`<div class="review-item" id="ans-q-${i}">
                <div class="row between"><strong>Question ${i + 1}</strong>${tag}</div>
                <div class="q-text mt-1" style="font-size:14.5px">${q.section ? html`<span class="badge violet" style="margin-bottom:6px">${q.section}</span>` : ''}${stemView(q, lang)}</div>
                <div class="options">${OPTION_KEYS.map((o, oi) => (hasOption(q, oi) ? html`
                  <div class="option ${o === k ? 'correct' : o === a ? 'wrong' : ''}"><span class="key">${o}</span><span class="o-wrap">${optView(q, oi, lang)}${o === a ? html` <span class="small muted">(student's answer)</span>` : ''}</span></div>` : ''))}</div>
              </div>`;
            }) : html`<div class="empty"><p>No questions in this filter.</p></div>`}</div>`);
          $$('[data-af]', box).forEach((b) => { b.onclick = () => { filter = b.dataset.af; draw(); }; });
          $$('[data-al]', box).forEach((b) => { b.onclick = () => { lang = b.dataset.al; draw(); }; });
          $$('[data-jump]', box).forEach((b) => {
            b.onclick = () => {
              if (filter !== 'all' && filter !== items[Number(b.dataset.jump)].status) { filter = 'all'; draw(); }
              $(`#ans-q-${b.dataset.jump}`, box)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            };
          });
        };
        draw();
      },
    });
  }

  /** Finished attempts only: someone still writing would look like "not answered". */
  const doneAnswers = () => buildRows().filter((r) => r.attempt && r.state !== 'writing').map((r) => r.attempt.answers || {});

  /** Every question with what the group chose: finds hard questions and wrong answer keys. */
  async function openAnalysis() {
    await refreshKey();
    const qs = await ensureQuestions();
    const list = doneAnswers();
    const stats = questionStats(list, key?.answers || [], exam.mode === 'cbt' ? qs.length : exam.questionCount);
    const doubts = stats.filter((s) => s.doubt).length;
    const av = langAvail(qs);
    let lang = resolveLang('en', av);
    let view = doubts ? 'doubt' : 'wrong';
    const views = {
      doubt: () => stats.filter((s) => s.doubt),
      wrong: () => stats.filter((s) => s.wrong).sort((x, y) => y.wrongPct - x.wrongPct || y.wrong - x.wrong || x.i - y.i),
      skipped: () => stats.filter((s) => s.skipped).sort((x, y) => y.skipped - x.skipped || x.i - y.i),
      all: () => stats,
    };
    await modal({
      title: 'Question analysis',
      size: 'wide',
      body: html`<div id="qa-box"></div>`,
      actions: [{ label: 'Close', value: true, variant: 'primary' }],
      onMount: (wrap, close) => {
        const box = $('#qa-box', wrap);
        const draw2 = () => {
          const shown = views[view]();
          setHTML(box, html`
            <p class="small muted-strong">From ${plural(list.length, 'finished attempt')}.${doubts ? ` ${plural(doubts, 'answer needs', 'answers need')} a check: most students chose another option, so the answer key may be wrong.` : ''}</p>
            <div class="row between mt-2">
              <div class="seg qa-seg">${[['doubt', `Check answer (${doubts})`], ['wrong', 'Most wrong'], ['skipped', 'Most skipped'], ['all', 'All']].map(([v, l]) => html`<button type="button" class="${view === v ? 'active' : ''}" data-qv="${v}">${l}</button>`)}</div>
              ${av.both && exam.mode === 'cbt' ? html`<div class="seg">${['en', 'hi', 'both'].map((l) => html`<button type="button" class="${lang === l ? 'active' : ''}" data-ql="${l}">${LANG_LABEL[l]}</button>`)}</div>` : ''}
            </div>
            <div class="mt-2">${shown.length ? shown.map((s) => {
              const q = qs[s.i];
              return html`<div class="review-item qa-item">
                <div class="row between"><strong>Question ${s.i + 1}</strong>
                  <span class="row" style="gap:6px">${s.doubt ? html`<span class="badge warn">Check answer</span>` : ''}${s.key ? html`<span class="badge ${s.wrongPct >= 50 ? 'bad' : ''}">${s.wrongPct}% wrong</span>` : html`<span class="badge warn">No answer set</span>`}</span></div>
                ${q ? html`<div class="q-text mt-1" style="font-size:14.5px">${q.section ? html`<span class="badge violet" style="margin-bottom:6px">${q.section}</span>` : ''}${stemView(q, lang)}</div>` : ''}
                <div class="qa-opts mt-2">${OPTION_KEYS.map((o, oi) => (q && !hasOption(q, oi) ? '' : html`
                  <div class="qa-opt ${o === s.key ? 'key' : s.doubt && o === s.rival ? 'rival' : ''}">
                    <span class="qa-fill" style="width:${list.length ? Math.round((s.picks[o] / list.length) * 100) : 0}%"></span>
                    <span class="qa-k">${o.toUpperCase()}</span><span class="qa-t">${q ? optView(q, oi, lang) : ''}${o === s.key ? html` <span class="small" style="color:var(--ok);font-weight:700">✓ answer key</span>` : ''}</span><strong>${s.picks[o]}</strong>
                  </div>`))}</div>
                <p class="small muted mt-1">${s.right} right · ${s.wrong} wrong · ${s.skipped} not answered</p>
              </div>`;
            }) : html`<div class="empty"><p>${view === 'doubt' ? 'No doubtful answer found.' : 'No questions here.'}</p></div>`}</div>
            <p class="small muted mt-3">To correct an answer, open <a href="#/admin/exams/${id}/edit" data-qa-edit>Edit</a>, save it, then press “Publish again” so ranks are updated.</p>`);
          $$('[data-qv]', box).forEach((b) => { b.onclick = () => { view = b.dataset.qv; draw2(); }; });
          $$('[data-ql]', box).forEach((b) => { b.onclick = () => { lang = b.dataset.ql; draw2(); }; });
          $('[data-qa-edit]', box).onclick = () => close(true);
        };
        draw2();
      },
    });
  }

  async function refreshKey() {
    try { key = await getKey(id); loadedKeyAt = Date.now(); } catch (err) { logError('key', err); key = { answers: [], explanations: [] }; }
  }

  function buildRows() {
    const byUid = new Map(users.map((u) => [u.uid, u]));
    const ids = new Set([...(exam?.allowedUids || []), ...attempts.map((a) => a.uid)]);
    return [...ids].map((uid) => {
      const u = byUid.get(uid);
      const a = attempts.find((x) => x.uid === uid) || null;
      const name = u?.name || a?.name || 'Removed account';
      let state = 'not-started';
      if (a) {
        if (a.status === 'submitted') state = a.autoSubmitted ? 'auto' : 'submitted';
        else state = now() >= attemptDeadline(exam, a) ? 'timeout' : 'writing';
      }
      const sc = a && key?.answers?.length ? scoreAttempt(a.answers, key.answers, exam.marksCorrect, exam.marksWrong) : null;
      return {
        uid, name, email: u?.email || '', tags: (u?.tags || []).join(', '), assigned: exam.allowedUids.includes(uid), attempt: a, state,
        answered: a ? Object.keys(a.answers).length : 0, ...(sc || {}), hasScore: !!sc,
      };
    }).sort((x, y) => (y.hasScore ? y.score : -1e9) - (x.hasScore ? x.score : -1e9) || x.name.localeCompare(y.name));
  }

  const stateBadge = (s) => ({
    'not-started': html`<span class="badge">Not started</span>`,
    writing: html`<span class="badge live"><span class="dot"></span>Writing</span>`,
    timeout: html`<span class="badge warn">Time over</span>`,
    submitted: html`<span class="badge ok">Submitted</span>`,
    auto: html`<span class="badge ok">Auto-submitted</span>`,
  })[s];

  function draw() {
    if (examGone) {
      setHTML(root, html`<div class="status-page"><h2>Test not found</h2><p class="muted-strong mt-1">It may have been deleted.</p><a class="btn primary mt-3" href="#/admin/exams">Back to tests</a></div>`);
      return;
    }
    if (!exam) return;
    const phase = examPhase(exam);
    const rows = buildRows();
    const started = rows.filter((r) => r.attempt).length;
    const submitted = rows.filter((r) => r.state === 'submitted' || r.state === 'auto').length;
    const writing = rows.filter((r) => r.state === 'writing').length;
    const keyCount = (key?.answers || []).filter(Boolean).length;
    const scored = rows.filter((r) => r.hasScore);
    const avg = scored.length ? scored.reduce((s, r) => s + r.score, 0) / scored.length : null;

    setHTML(root, html`
      <div class="container">
        <div class="breadcrumb"><a href="#/admin/exams">Tests</a> / ${exam.title}</div>
        <div class="page-head">
          <div>
            <div class="row"><h1>${exam.title}</h1>${phaseBadge(exam)}</div>
            <p class="sub">${exam.mode === 'omr' ? 'PDF + OMR' : 'Online (CBT)'} · ${plural(exam.questionCount, 'question')} · ${fmtMarking(exam.marksCorrect, exam.marksWrong)}</p>
          </div>
          <div class="row">
            <a class="btn secondary" href="#/admin/preview/${id}">Preview</a>
            <a class="btn secondary" href="#/admin/exams/${id}/edit">Edit</a>
            <a class="btn secondary" href="#/admin/exams/${id}/copy" title="New test with the same questions and settings">Copy</a>
            ${exam.status === 'published'
              ? html`<button class="btn secondary" data-act="unpublish">Unpublish</button>`
              : html`<button class="btn primary" data-act="publish">Publish test</button>`}
          </div>
        </div>

        ${exam.status !== 'published' ? html`<div class="alert info" style="margin-bottom:16px">This test is a <strong>draft</strong>. Students cannot see it until you publish it.</div>` : ''}
        ${keyCount < exam.questionCount ? html`<div class="alert warn" style="margin-bottom:16px">Answer key: ${keyCount} of ${exam.questionCount} answers set. Questions without an answer are not scored. <a href="#/admin/exams/${id}/edit">Set answers →</a></div>` : ''}

        <div class="grid cols-4">
          <div class="card stat"><div class="label">${phase === 'upcoming' ? 'Starts in' : phase === 'live' ? 'Closes in' : 'Schedule'}</div>
            <div class="value" style="font-size:20px" data-tick>${phase === 'upcoming' ? fmtCountdown(exam.startAt - now()) : phase === 'live' ? fmtCountdown(exam.endAt - now()) : fmtDateTime(exam.startAt)}</div>
            <div class="hint">${fmtDateTime(exam.startAt)} → ${fmtDateTime(exam.endAt)} · ${fmtDuration(exam.durationMin * 60000)}</div></div>
          <div class="card stat"><div class="label">Assigned</div><div class="value">${exam.allowedUids.length}</div><div class="hint">${started} started · ${writing} writing now${exam.autoTags.length ? ` · follows ${exam.autoTags.join(', ')}` : ''}</div></div>
          <div class="card stat"><div class="label">Submitted</div><div class="value">${submitted}</div><div class="hint">${exam.allowedUids.length - started} not started</div></div>
          <div class="card stat"><div class="label">Average score</div><div class="value">${avg == null ? '—' : fmtNum(avg)}</div><div class="hint">${scored.length ? `Top ${fmtNum(Math.max(...scored.map((r) => r.score)))}` : 'After attempts'}</div></div>
        </div>

        ${exam.status === 'published' && phase !== 'ended' ? html`
          <div class="card card-pad mt-3 row between">
            <div><strong>Time controls</strong><div class="small muted">Changes reach every student's screen within seconds.</div></div>
            <div class="row">
              <button class="btn secondary sm" data-act="extend" data-min="5">+5 min</button>
              <button class="btn secondary sm" data-act="extend" data-min="15">+15 min</button>
              <button class="btn secondary sm" data-act="extend-custom">Custom…</button>
              ${phase === 'live' ? html`<button class="btn danger-soft sm" data-act="end">End test now</button>` : ''}
            </div>
          </div>` : ''}

        <div class="section-title mt-4">Students</div>
        <div class="card">
          ${rows.length ? html`<div class="table-wrap"><table class="table">
            <thead><tr><th>Student</th><th>Status</th><th class="num">Answered</th><th class="num">Score</th><th class="num">✓ / ✗</th><th class="num" title="Times the student left the test window">Tab switches</th><th>Last saved</th><th class="num"></th></tr></thead>
            <tbody>${rows.map((r) => html`
              <tr>
                <td><div class="person"><span class="avatar">${initials(r.name)}</span><div style="min-width:0"><div class="n">${r.name}${!r.assigned ? html` <span class="badge warn" title="Removed from this test after attempting">removed</span>` : ''}</div><div class="e">${r.email}${r.tags ? ` · ${r.tags}` : ''}</div></div></div></td>
                <td>${stateBadge(r.state)}</td>
                <td class="num">${r.attempt ? `${r.answered}/${exam.questionCount}` : '—'}</td>
                <td class="num"><strong>${r.hasScore ? fmtNum(r.score) : '—'}</strong></td>
                <td class="num small">${r.hasScore ? `${r.correct} / ${r.wrong}` : '—'}</td>
                <td class="num">${r.attempt ? html`<span style="${r.attempt.tabSwitches > 3 ? 'color:var(--bad);font-weight:700' : ''}">${r.attempt.tabSwitches}</span>` : '—'}</td>
                <td class="small nowrap">${r.attempt ? fmtAgo(r.attempt.updatedAt) : '—'}</td>
                <td class="num nowrap">
                  ${r.attempt && r.answered ? html`<button class="btn secondary sm" data-act="answers" data-uid="${r.uid}">View answers</button>` : ''}
                  ${r.state === 'writing' || r.state === 'timeout' ? html`<button class="btn ghost sm" data-act="force" data-uid="${r.uid}">Submit for them</button>` : ''}
                  ${r.attempt ? html`<button class="btn ghost sm" data-act="reset" data-uid="${r.uid}" title="Delete this attempt so the student can start again">Reset</button>` : ''}
                </td>
              </tr>`)}</tbody></table></div>`
            : html`<div class="empty"><div class="icon">👥</div><p>No student is assigned. <a href="#/admin/exams/${id}/edit">Choose students →</a></p></div>`}
        </div>

        ${submitted || rows.some((r) => r.state === 'timeout') ? (() => {
          const done = doneAnswers();
          const doubts = questionStats(done, key?.answers || [], exam.questionCount).filter((s) => s.doubt).length;
          return html`<div class="section-title mt-4">Question analysis</div>
            <div class="card card-pad row between">
              <div style="flex:1;min-width:220px"><strong>${doubts ? html`<span style="color:var(--warn)">${plural(doubts, 'answer needs', 'answers need')} a check</span>` : 'See which questions were hard'}</strong>
                <div class="small muted">${doubts ? 'Most students chose a different option there, so the answer key may be wrong.' : 'How many got each question wrong, and which option they chose.'}</div></div>
              <button class="btn ${doubts ? 'primary' : 'secondary'}" data-act="analysis">Open analysis</button>
            </div>`;
        })() : ''}

        <div class="section-title mt-4">Result</div>
        <div class="card card-pad">
          <div class="row between">
            <div>
              ${exam.resultsPublished
                ? html`<strong style="color:var(--ok)">✓ Result is published.</strong><div class="small muted">Students see their score, rank${exam.showSolutions ? ', and the answer key with explanations' : ''}. If you change answers or someone submits later, publish again to update it.</div>`
                : html`<strong>Result not published.</strong><div class="small muted">${phase === 'live' ? 'The test is still running. You can publish after it ends.' : 'Scores are calculated from the answer key. Check the table above, then publish.'}</div>`}
            </div>
            <div class="row">
              <button class="btn ghost sm" data-act="reload-key" title="Reload answer key">↻ Recalculate</button>
              <button class="btn secondary sm" data-act="csv" ${started ? '' : 'disabled'}>Export CSV</button>
              <button class="btn secondary sm" data-act="answers-csv" ${started ? '' : 'disabled'} title="Every student's answer to every question, marked ✓ / ✗">Export all answers</button>
              ${exam.resultsPublished ? html`<button class="btn ghost sm" data-act="unpublish-result">Hide result</button>` : ''}
              <button class="btn ${exam.resultsPublished ? 'secondary' : 'primary'}" data-act="publish-result" ${started && keyCount ? '' : 'disabled'}>${exam.resultsPublished ? 'Publish again' : 'Publish result'}</button>
            </div>
          </div>
        </div>

        <div class="section-title mt-4">Danger zone</div>
        <div class="card card-pad row between">
          <div><strong>Delete this test</strong><div class="small muted">Removes the paper, answer key, all attempts and results. This cannot be undone.</div></div>
          <button class="btn danger-soft" data-act="delete">Delete test</button>
        </div>
      </div>`);
  }

  // ── actions ──────────────────────────────────────────────────────────────
  const offActions = on(root, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    const run = (fn, ok) => withBusy(b, async () => {
      try { await fn(); if (ok) toast(ok, 'success'); } catch (err) { logError(act, err); toast(friendlyError(err), 'error'); }
    });
    const rows = buildRows();
    const row = rows.find((r) => r.uid === b.dataset.uid);

    switch (act) {
      case 'publish':
        if (!exam.allowedUids.length && !(await confirmDialog('No student is assigned, so nobody will see it.', { title: 'Publish anyway?', okLabel: 'Publish' }))) return;
        return run(() => setExamPublished(exam, true), 'Test published. Assigned students can see it now.');
      case 'unpublish':
        if (!(await confirmDialog(examPhase(exam) === 'live' ? 'The test is live. Students writing it will be stopped and their saved answers kept.' : 'Students will no longer see this test.', { title: 'Unpublish test?', okLabel: 'Unpublish', danger: true }))) return;
        return run(() => setExamPublished(exam, false), 'Test unpublished.');
      case 'extend':
        return run(() => extendExam(exam, Number(b.dataset.min)), `Extended by ${b.dataset.min} minutes.`);
      case 'extend-custom': {
        const mins = await modal({
          title: 'Extend time',
          body: html`<div class="field"><label for="ext">Add minutes for everyone</label><input class="input" id="ext" type="number" min="1" max="600" value="10"></div>`,
          actions: [{ label: 'Cancel', value: null, variant: 'ghost' }, { label: 'Extend', variant: 'primary', handler: (m) => {
            const v = Math.round(Number($('#ext', m).value));
            if (!(v >= 1 && v <= 600)) { toast('Enter 1–600 minutes.', 'warn'); return false; }
            return v;
          } }],
        });
        if (mins) return run(() => extendExam(exam, mins), `Extended by ${mins} minutes.`);
        return undefined;
      }
      case 'end':
        if (!(await confirmDialog('Everyone still writing will be submitted automatically with their saved answers.', { title: 'End the test now?', okLabel: 'End now', danger: true }))) return;
        return run(() => endExamNow(exam), 'Test ended.');
      case 'force':
        if (!(await confirmDialog(`Submit ${row?.name}'s test now with the answers saved so far?`, { title: 'Submit for student?', okLabel: 'Submit' }))) return;
        return run(() => adminForceSubmit(id, b.dataset.uid), 'Submitted.');
      case 'reset':
        if (!(await confirmDialog(`${row?.name}'s answers will be deleted and they can start again (only while the test is open).`, { title: 'Reset attempt?', okLabel: 'Reset', danger: true }))) return;
        return run(() => adminResetAttempt(id, b.dataset.uid), 'Attempt reset.');
      case 'reload-key':
        return run(async () => { await refreshKey(); draw(); }, 'Scores recalculated.');
      case 'analysis':
        return withBusy(b, openAnalysis, 'Opening…');
      case 'answers':
        return withBusy(b, () => openAnswers(b.dataset.uid), 'Opening…');
      case 'answers-csv': {
        await refreshKey();
        const kk = key?.answers || [];
        const n = exam.mode === 'cbt' ? (await ensureQuestions()).length : exam.questionCount;
        const head = ['Name', 'Email', 'Tags', 'Status', 'Score', 'Correct', 'Wrong', 'Not answered', ...Array.from({ length: n }, (_, i) => `Q${i + 1}`)];
        const lines = [csvRow(head), csvRow(['ANSWER KEY', '', '', '', '', '', '', '', ...Array.from({ length: n }, (_, i) => (kk[i] || '').toUpperCase())])];
        rows.filter((r) => r.attempt).forEach((r) => {
          const a = r.attempt.answers || {};
          lines.push(csvRow([r.name, r.email, r.tags, r.state, r.hasScore ? r.score : '', r.correct ?? '', r.wrong ?? '', r.unattempted ?? '',
            ...Array.from({ length: n }, (_, i) => { const v = a[i] ?? a[String(i)]; if (!v) return '-'; if (!kk[i]) return v.toUpperCase(); return `${v.toUpperCase()} ${v === kk[i] ? '✓' : '✗'}`; })]));
        });
        downloadText(`${exam.title.replace(/[^\w\- ]+/g, '').trim() || 'answers'} - all answers.csv`, `\uFEFF${lines.join('\n')}`);
        return undefined;
      }
      case 'csv': {
        const lines = [csvRow(['Rank', 'Name', 'Email', 'Tags', 'Status', 'Score', 'Correct', 'Wrong', 'Not answered', 'Tab switches', 'Started', 'Submitted'])];
        const ranked = rankRows(rows.filter((r) => r.hasScore));
        const rankOf = new Map(ranked.map((r) => [r.uid, r.rank]));
        rows.forEach((r) => lines.push(csvRow([
          rankOf.get(r.uid) ?? '', r.name, r.email, r.tags, r.state, r.hasScore ? r.score : '', r.correct ?? '', r.wrong ?? '', r.unattempted ?? '',
          r.attempt?.tabSwitches ?? '', r.attempt ? fmtDateTime(r.attempt.startedAt) : '', r.attempt?.submittedAt ? fmtDateTime(r.attempt.submittedAt) : '',
        ])));
        downloadText(`${exam.title.replace(/[^\w\- ]+/g, '').trim() || 'result'} - result.csv`, lines.join('\n'));
        return undefined;
      }
      case 'publish-result': {
        await refreshKey();
        const scoredRows = buildRows().filter((r) => r.attempt && r.hasScore);
        const ranked = rankRows(scoredRows.map((r) => ({ uid: r.uid, name: r.name, score: r.score, correct: r.correct, wrong: r.wrong, unattempted: r.unattempted, maxScore: r.maxScore })));
        const stillWriting = buildRows().filter((r) => r.state === 'writing').length;
        const msg = html`${plural(ranked.length, 'student')} will be ranked.${stillWriting ? html`<br><strong style="color:var(--warn)">${plural(stillWriting, 'student is', 'students are')} still writing — their current answers will be used. Publish again after they finish.</strong>` : ''}`;
        if (!(await confirmDialog(msg, { title: exam.resultsPublished ? 'Publish result again?' : 'Publish result?', okLabel: 'Publish' }))) return;
        return run(() => publishResults(exam, ranked, key), 'Result published. Students can see it now.');
      }
      case 'unpublish-result':
        return run(() => unpublishResults(exam), 'Result hidden from students.');
      case 'delete': {
        const ok = await modal({
          title: 'Delete this test?',
          body: html`<p class="muted-strong">This permanently deletes <strong>${exam.title}</strong>, its paper, answer key and ${plural(attempts.length, 'attempt')}.</p>
            <div class="field mt-3"><label for="del-confirm">Type <strong>DELETE</strong> to confirm</label><input class="input" id="del-confirm" autocomplete="off"></div>`,
          actions: [{ label: 'Cancel', value: false, variant: 'ghost' }, { label: 'Delete forever', variant: 'danger', handler: async (m) => {
            if ($('#del-confirm', m).value.trim() !== 'DELETE') { toast('Type DELETE to confirm.', 'warn'); return false; }
            await deleteExamDeep(exam);
            return true;
          } }],
        });
        if (ok) { toast('Test deleted.', 'success'); location.hash = '#/admin/exams'; }
        return undefined;
      }
      default:
        return undefined;
    }
  });

  await refreshKey();
  const u1 = watchExam(id, (e) => { exam = e; examGone = !e; draw(); }, () => { examGone = true; draw(); });
  const u2 = watchAllUsers((list) => { users = list; draw(); });
  const u3 = watchAttempts(id, (list) => { attempts = list; draw(); });

  // refresh countdown every second; statuses (writing → time over) every 15 s
  let n = 0;
  const tick = setInterval(() => {
    n += 1;
    if (!exam) return;
    const el = root.querySelector('[data-tick]');
    const phase = examPhase(exam);
    if (el && phase === 'upcoming') el.textContent = fmtCountdown(exam.startAt - now());
    if (el && phase === 'live') el.textContent = fmtCountdown(exam.endAt - now());
    if (n % 15 === 0 && !document.querySelector('.modal-backdrop')) draw();
    if (Date.now() - loadedKeyAt > 5 * 60_000) refreshKey();
  }, 1000);

  return () => { offActions(); u1(); u2(); u3(); clearInterval(tick); };
}

// "My mistakes": wrong answers from published CBT results, repeated after 1, 7 and 21 days.
// Reachable only while the admin has switched it on for this student.
import { session } from '../session.js';
import { getMyExams, getReview, getAttempt, getQuestions, getNotebook, createNotebook, saveNotebookItem } from '../db.js';
import { collectMistakes, stateOf, isDue, afterAnswer, mergeProgress, CLEARED, GAPS } from '../mistakes.js';
import { indiaDay } from '../looks.js';
import { OPTION_KEYS } from '../config.js';
import { langAvail, resolveLang, stemView, optView, hasOption, expView, LANG_LABEL } from '../lang.js';
import { html, setHTML, $, $$, now, friendlyError, logError, plural, readJSON, writeJSON, toast } from '../util.js';

async function loadOne(exam, uid) {
  const [{ solutions }, attempt] = await Promise.all([getReview(exam.id), getAttempt(exam.id, uid)]);
  if (!attempt || solutions.hidden) return [];
  return collectMistakes({ exam, questions: await getQuestions(exam.id), solutions, attempt });
}

const dayLabel = (iso) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

export async function renderMistakes(root) {
  const uid = session.user.uid;
  const cacheKey = `portal.mistakes.${uid}`;
  setHTML(root, html`<div class="page-loader"><div class="inner"><span class="spinner"></span>Collecting your mistakes…</div></div>`);

  let entries;
  let progress = readJSON(cacheKey, {}) || {};
  let synced = true;   // progress reaches the server, so it follows the student to other devices
  let exists = false;
  let failed = 0;
  try {
    const exams = (await getMyExams(uid)).filter((e) => e.resultsPublished && e.showSolutions && e.mode === 'cbt');
    const lists = await Promise.all(exams.map((e) => loadOne(e, uid).catch((err) => { logError('mistakes one', err); failed += 1; return []; })));
    entries = lists.flat();
  } catch (err) {
    setHTML(root, html`<div class="container"><div class="alert bad">${friendlyError(err)}</div></div>`);
    return;
  }
  try {
    const remote = await getNotebook(uid);
    exists = remote !== null;
    const merged = mergeProgress(progress, remote);
    const ahead = Object.keys(merged).some((id) => (remote?.[id]?.t || 0) < (merged[id].t || 0));
    progress = merged;
    writeJSON(cacheKey, progress);
    if (ahead) { await createNotebook(uid, progress); exists = true; }
  } catch (err) { logError('notebook sync', err); synced = false; }

  const st = (e) => stateOf(e, progress[e.id]);
  const today = () => indiaDay(now());
  const av = langAvail(entries.map((e) => e.q));
  let lang = resolveLang(readJSON('portal.lang', 'en'), av);
  let subject = '';
  let round = null; // { queue, at, picked, right }

  async function record(entry, right) {
    const next = { ...afterAnswer(st(entry), right, today()), t: now() };
    progress[entry.id] = next;
    writeJSON(cacheKey, progress);
    if (!synced) return;
    try {
      if (exists) await saveNotebookItem(uid, entry.id, next);
      else { exists = true; await createNotebook(uid, progress); }
    } catch (err) {
      logError('notebook save', err);
      synced = false;
      toast('Saved on this device only. It will sync next time.', 'warn');
    }
  }

  const langBar = () => (av.both ? html`<div class="seg">${['en', 'hi', 'both'].map((l) => html`<button type="button" class="${lang === l ? 'active' : ''}" data-lang="${l}">${LANG_LABEL[l]}</button>`)}</div>` : '');

  function drawRound() {
    const e = round.queue[round.at];
    if (!e) {
      const n = round.queue.length;
      setHTML(root, html`<div class="container narrow"><div class="card empty mk-done"><h1>${round.right} of ${n} right</h1>
        <p>${round.right === n ? 'Every one of them fixed today.' : `${plural(n - round.right, 'question')} will return tomorrow.`} Right answers come back after a longer gap.</p>
        <button type="button" class="btn primary mt-3" id="mk-back">Back to my mistakes</button></div></div>`);
      $('#mk-back', root).onclick = () => { round = null; draw(); };
      return;
    }
    const p = round.picked;
    const s = st(e);
    const exp = expView(e.exp, e.expHi, lang);
    setHTML(root, html`<div class="container narrow">
      <div class="row between mk-bar"><button type="button" class="btn ghost sm" id="mk-stop">Stop here</button><strong>${round.at + 1} of ${round.queue.length}</strong>${langBar()}</div>
      <div class="progress"><span style="width:${((round.at + (p ? 1 : 0)) / round.queue.length) * 100}%"></span></div>
      <div class="card card-pad mt-3" id="mk-card">
        <p class="small muted-strong">${e.section} · ${e.examTitle}, question ${e.no}</p>
        <div class="q-text mt-2">${stemView(e.q, lang)}</div>
        <div class="options mt-3">${OPTION_KEYS.map((o, i) => (hasOption(e.q, i) ? html`
          <button type="button" class="option ${p ? (o === e.answer ? 'correct' : o === p ? 'wrong' : '') : ''}" data-pick="${o}" ${p ? 'disabled' : ''}><span class="key">${o}</span><span class="o-wrap">${optView(e.q, i, lang)}</span></button>` : ''))}</div>
        <div aria-live="polite">${p ? html`
          <div class="alert ${p === e.answer ? 'ok' : 'bad'} mt-3"><div><strong>${p === e.answer ? 'Right.' : `Not yet. The answer is ${e.answer.toUpperCase()}.`}</strong>
            ${s.s >= CLEARED ? 'Third time right, so this question leaves your notebook.' : `Comes back on ${dayLabel(s.d)}.`}</div></div>
          ${exp ? html`<div class="explain mt-3"><strong>Explanation: </strong>${exp}</div>` : ''}` : ''}</div>
        ${p ? html`<button type="button" class="btn primary mt-3" id="mk-next">${round.at + 1 < round.queue.length ? 'Next question' : 'Finish'}</button>` : ''}
      </div></div>`);
    $('#mk-stop', root).onclick = () => { round = null; draw(); };
    $$('[data-lang]', root).forEach((b) => { b.onclick = () => { lang = b.dataset.lang; writeJSON('portal.lang', lang); drawRound(); }; });
    if (!p) $$('[data-pick]', root).forEach((b) => {
      b.onclick = () => {
        round.picked = b.dataset.pick;
        const right = b.dataset.pick === e.answer;
        if (right) round.right += 1;
        record(e, right);
        drawRound();
        $('#mk-next', root)?.focus();
      };
    });
    else $('#mk-next', root).onclick = () => { round.at += 1; round.picked = null; drawRound(); window.scrollTo(0, 0); };
  }

  function draw() {
    if (round) { drawRound(); return; }
    const t = today();
    const subjects = [...new Set(entries.map((e) => e.section))].sort((a, b) => a.localeCompare(b));
    const scope = entries.filter((e) => !subject || e.section === subject);
    const open = scope.filter((e) => st(e).s < CLEARED);
    const due = open.filter((e) => isDue(st(e), t)).sort((a, b) => st(a).d.localeCompare(st(b).d));
    const waiting = open.filter((e) => !isDue(st(e), t)).sort((a, b) => st(a).d.localeCompare(st(b).d));
    const cleared = scope.length - open.length;
    setHTML(root, html`<div class="container narrow">
      <div class="page-head"><div><h1>My mistakes</h1><p class="sub">Every question you got wrong returns after ${GAPS.join(', ').replace(/, (\d+)$/, ' and $1')} days. Get it right three times in a row and it is gone.</p></div></div>
      ${failed ? html`<div class="alert warn">${plural(failed, 'test')} could not be loaded. Reload the page to try again.</div>` : ''}
      ${!entries.length ? html`<div class="card empty"><h3>No mistakes collected yet</h3><p>Wrong answers appear here when the result of an online test is published with its answer key. PDF tests are not included.</p></div>` : html`
        <div class="card card-pad mk-top">
          <div><b>${due.length}</b><span>to do today</span></div><div><b>${waiting.length}</b><span>coming later</span></div><div><b>${cleared}</b><span>cleared</span></div>
          <button type="button" class="btn primary" id="mk-start" ${due.length ? '' : 'disabled'}>${due.length ? `Practise ${plural(due.length, 'question')}` : 'Nothing due today'}</button>
        </div>
        ${subjects.length > 1 ? html`<div class="chips mt-3"><button type="button" class="chip ${subject ? '' : 'active'}" data-sub="">All subjects</button>${subjects.map((x) => html`<button type="button" class="chip ${subject === x ? 'active' : ''}" data-sub="${x}">${x}</button>`)}</div>` : ''}
        ${open.length ? html`<div class="card mt-3 mk-list">${[...due, ...waiting].map((e) => {
          const s = st(e);
          return html`<div><div class="grow"><p class="mk-q">${e.q.text || e.q.textHi}</p><p class="small muted-strong">${e.section} · ${e.examTitle}, question ${e.no}</p></div>
            <div class="mk-when"><strong>${isDue(s, t) ? 'Today' : dayLabel(s.d)}</strong><span class="mk-dots" role="img" aria-label="${s.s} of ${CLEARED} right">${GAPS.map((_, i) => html`<i class="${i < s.s ? 'on' : ''}"></i>`)}</span></div></div>`; })}</div>`
          : html`<p class="muted-strong mt-3">All cleared. New mistakes will show up after your next result.</p>`}`}
      ${synced ? '' : html`<p class="small muted-strong mt-3">Progress is being saved on this device only right now.</p>`}
    </div>`);
    const start = $('#mk-start', root);
    if (start) start.onclick = () => { round = { queue: due, at: 0, picked: null, right: 0 }; drawRound(); window.scrollTo(0, 0); };
    $$('[data-sub]', root).forEach((b) => { b.onclick = () => { subject = b.dataset.sub; draw(); }; });
  }
  draw();
}

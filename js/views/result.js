import { session } from '../session.js';
import { getExam, getReview, getAttempt, getQuestions, getPaperMeta, loadPaperBytes } from '../db.js';
import { mountPdfViewer } from '../pdfviewer.js';
import { drivePreviewUrl } from '../parser.js';
import { scoreAttempt, sectionBreakdown, negativeReport } from '../scoring.js';
import { openRun, runTimeLeft, practiceRuns } from '../practice.js';
import { OPTION_KEYS } from '../config.js';
import { langAvail, resolveLang, stemView, optView, hasOption, expView, LANG_LABEL } from '../lang.js';
import { html, setHTML, $, $$, fmtNum, fmtDateTime, logError, fmtMarking, readJSON, writeJSON, fmtDuration, confirmDialog,
} from '../util.js';

export async function renderResult(root, { id }) {
  const uid = session.user.uid;
  const exam = await getExam(id);
  if (!exam) {
    setHTML(root, html`<div class="status-page"><div class="big-icon" style="background:var(--surface)">🔒</div><h2>Result not available</h2>
      <p class="muted-strong mt-1">This test does not exist or is not assigned to you.</p><a class="btn primary mt-3" href="#/dashboard">Back</a></div>`);
    return;
  }
  if (!exam.resultsPublished) {
    setHTML(root, html`<div class="status-page"><div class="big-icon" style="background:var(--warn-soft)">⏳</div><h2>Result not published yet</h2>
      <p class="muted-strong mt-1">The admin will publish the result of “${exam.title}” soon.</p><a class="btn primary mt-3" href="#/dashboard">Back to my tests</a></div>`);
    return;
  }

  const [{ leaderboard, solutions }, attempt] = await Promise.all([getReview(id), getAttempt(id, uid).catch(() => null)]);
  let questions = [];
  if (exam.mode === 'cbt' && attempt) {
    try { questions = await getQuestions(id); } catch (err) { logError('questions', err); }
  }

  const rows = leaderboard.rows || [];
  const mine = rows.find((r) => r.uid === uid) || null;
  const key = solutions.hidden ? null : solutions.answers || [];
  const calc = key && attempt ? scoreAttempt(attempt.answers, key, exam.marksCorrect, exam.marksWrong) : null;
  const score = mine?.score ?? calc?.score ?? null;
  const maxScore = leaderboard.maxScore || calc?.maxScore || exam.questionCount * exam.marksCorrect;
  const pct = score != null && maxScore ? Math.max(0, Math.min(100, (score / maxScore) * 100)) : 0;
  const correct = mine?.correct ?? calc?.correct ?? 0;
  const wrong = mine?.wrong ?? calc?.wrong ?? 0;
  const skipped = mine?.unattempted ?? calc?.unattempted ?? 0;
  const accuracy = correct + wrong ? Math.round((correct / (correct + wrong)) * 1000) / 10 : null;
  const top = rows[0]?.score;

  const neg = attempt && exam.marksWrong > 0
    ? negativeReport(key && exam.mode === 'cbt' ? sectionBreakdown(questions, key, attempt.answers) : [], wrong, exam.marksCorrect, exam.marksWrong) : null;
  function negativeCard() {
    if (!neg) return '';
    if (!wrong) return html`<div class="card card-pad mt-3"><h3>Negative marking</h3><p class="muted-strong mt-1">No wrong answers, so you lost nothing.</p></div>`;
    const clean = score + neg.lost;
    const cleanRank = rows.filter((r) => r.uid !== uid && r.score > clean + 0.005).length + 1;
    const worst = neg.sections[0];
    const losing = neg.sections.filter((s) => s.net < 0);
    return html`
      <div class="card mt-3" id="neg">
        <div class="card-head"><h3>What wrong answers cost you</h3><span class="small muted">−${exam.marksWrong} each</span></div>
        <div class="card-body">
          <div class="neg-sum">
            <div><b class="neg-lost">−${fmtNum(neg.lost)}</b><span>marks lost on ${wrong} wrong</span></div>
            <div><b>${fmtNum(score)} → ${fmtNum(clean)}</b><span>score if you had left them blank</span></div>
            ${mine && cleanRank < mine.rank ? html`<div><b>#${mine.rank} → #${cleanRank}</b><span>rank with that score</span></div>` : ''}
          </div>
          ${neg.sections.length ? html`
            <p class="muted-strong mt-3">${losing.length
              ? html`<strong>${losing.map((s) => s.name).join(', ')}</strong>: here wrong answers took more marks than right ones earned. Attempt only what you are sure of.`
              : html`Costliest subject: <strong>${worst.name}</strong>, −${fmtNum(worst.lost)} marks. You still gained overall there.`}</p>
            <div class="table-wrap mt-2"><table class="table"><thead><tr><th>Subject</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Marks lost</th><th class="num">Net marks</th></tr></thead>
              <tbody>${neg.sections.map((s) => html`<tr><td><strong>${s.name}</strong></td><td class="num">${s.correct}</td><td class="num">${s.wrong}</td><td class="num neg-lost">−${fmtNum(s.lost)}</td>
                <td class="num ${s.net < 0 ? 'neg-lost' : ''}">${s.net < 0 ? `−${fmtNum(-s.net)}` : fmtNum(s.net)}</td></tr>`)}</tbody></table></div>` : ''}
          <p class="small muted-strong mt-2">With this marking an attempt pays off only when you are right more than ${neg.breakEven}% of the time.</p>
        </div>
      </div>`;
  }

  // practice runs of this test, kept on this device
  const canPractise = !!attempt && !!key && key.some(Boolean);
  const runs = canPractise ? practiceRuns(id, uid) : [];
  const runScores = runs.map((r) => scoreAttempt(r.answers, key, exam.marksCorrect, exam.marksWrong));
  let shownRun = /[?&]practice=1/.test(location.hash) && runs.length ? 0 : -1; // -1 = the real test
  const shownAnswers = () => (shownRun < 0 ? attempt.answers : runs[shownRun].answers);
  const running = canPractise ? openRun(id, uid) : null;
  const resume = !!running && runTimeLeft(running, exam.durationMin) > 0;
  function practiceCard() {
    if (!canPractise) return '';
    return html`
      <div class="card mt-3" id="practice">
        <div class="card-pad row between">
          <div style="flex:1;min-width:220px"><h3>Practise this test again</h3>
            <p class="small muted-strong mt-1">Same questions, same time (${fmtDuration(exam.durationMin * 60000)}). Your real score and rank stay as they are.</p></div>
          <button class="btn primary" type="button" id="prac-start">${resume ? 'Continue practice' : 'Start practice'}</button>
        </div>
        ${runs.length ? html`<div class="table-wrap"><table class="table prac-table">
          <thead><tr><th>Practice</th><th class="num">Score</th><th class="num">Correct</th><th class="num">Wrong</th></tr></thead>
          <tbody>${runs.map((r, i) => html`<tr><td class="small">${fmtDateTime(r.at)}<br><button class="btn ghost sm" type="button" data-run="${i}" style="margin-left:-10px">See answers</button></td><td class="num"><strong>${fmtNum(runScores[i].score)}</strong></td>
            <td class="num">${runScores[i].correct}</td><td class="num">${runScores[i].wrong}</td></tr>`)}</tbody></table></div>
          <p class="small muted" style="padding:0 20px 16px">Practice scores are kept on this device only (last 10).</p>` : ''}
      </div>`;
  }

  let filter = 'all';
  const split = exam.mode === 'omr' && !!key && !!attempt; // PDF test: show the paper beside the review
  const av = langAvail(questions);
  let lang = resolveLang(readJSON('portal.lang', 'en'), av);

  function reviewList() {
    if (!key || !attempt) return '';
    const n = exam.mode === 'cbt' ? questions.length : exam.questionCount;
    const list = [];
    for (let i = 0; i < n; i++) {
      const k = key[i] || null;
      const a = shownAnswers()[i] || null;
      const status = !k ? 'dropped' : !a ? 'skipped' : a === k ? 'correct' : 'wrong';
      if (filter !== 'all' && filter !== status) continue;
      list.push({ i, k, a, status });
    }
    if (!list.length) return html`<div class="empty"><p>No questions in this filter.</p></div>`;
    const tag = (s) => ({
      correct: html`<span class="badge ok">Correct</span>`,
      wrong: html`<span class="badge bad">Wrong</span>`,
      skipped: html`<span class="badge">Not answered</span>`,
      dropped: html`<span class="badge warn">Dropped</span>`,
    })[s];

    if (exam.mode === 'omr') {
      return html`<div class="card-body"><div class="key-grid" style="max-height:none;border:0">${list.map(({ i, k, a, status }) => html`
        <div class="omr-row" title="${status}">
          <span class="qn">${i + 1}</span>
          ${OPTION_KEYS.map((o) => {
            let c = '';
            if (o === k && a === k) c = 'k-ok';
            else if (o === a && a !== k) c = 'k-bad';
            else if (o === k) c = 'k-key';
            return html`<span class="bubble ${c}" style="display:inline-grid;place-items:center;cursor:default">${o}</span>`;
          })}
        </div>`)}</div>
        <p class="small muted mt-2">Green = your correct answer · Red = your wrong answer · Green ring = correct answer you missed.</p></div>`;
    }

    return html`${list.map(({ i, k, a, status }) => {
      const q = questions[i] || { text: '', options: [] };
      const exp = expView((solutions.explanations || [])[i], (solutions.explanationsHi || [])[i], lang);
      return html`
        <div class="review-item">
          <div class="row between"><strong>Question ${i + 1}</strong>${tag(status)}</div>
          <div class="q-text mt-1" style="font-size:15px">${q.section ? html`<span class="badge violet" style="margin-bottom:6px">${q.section}</span>` : ''}${stemView(q, lang)}</div>
          <div class="options">${OPTION_KEYS.map((o, oi) => (hasOption(q, oi) ? html`
            <div class="option ${o === k ? 'correct' : o === a ? 'wrong' : ''}">
              <span class="key">${o}</span><span class="o-wrap">${optView(q, oi, lang)}${o === a ? html` <span class="small muted">(your answer)</span>` : ''}</span>
            </div>` : ''))}</div>
          ${exp ? html`<div class="explain"><strong>Explanation: </strong>${exp}</div>` : ''}
        </div>`;
    })}`;
  }

  function draw() {
    setHTML(root, html`
      <div class="container">
        <div class="breadcrumb"><a href="#/dashboard">My tests</a> / Result</div>
        <div class="page-head">
          <div><h1>${exam.title}</h1><p class="sub">Held on ${fmtDateTime(exam.startAt)} · ${fmtMarking(exam.marksCorrect, exam.marksWrong)} marking</p></div>
        </div>

        ${attempt ? html`
          <div class="card score-hero">
            <div class="ring" style="--p:${pct.toFixed(1)}"><div class="inner"><div><div class="v">${fmtNum(score)}</div><div class="l">of ${fmtNum(maxScore)}</div></div></div></div>
            <div>
              ${mine ? html`<div class="badge info" style="font-size:13px;height:28px">Rank ${mine.rank} of ${rows.length}</div>` : ''}
              <div class="grid cols-4 mt-2">
                <div><div class="small muted">Correct</div><div style="font-size:22px;font-weight:800;color:var(--ok)">${correct}</div></div>
                <div><div class="small muted">Wrong</div><div style="font-size:22px;font-weight:800;color:var(--bad)">${wrong}</div></div>
                <div><div class="small muted">Not answered</div><div style="font-size:22px;font-weight:800">${skipped}</div></div>
                <div><div class="small muted">Accuracy</div><div style="font-size:22px;font-weight:800">${accuracy == null ? '—' : `${accuracy}%`}</div></div>
              </div>
              ${top != null && score != null ? html`<p class="small muted mt-2">Topper scored ${fmtNum(top)}. ${score >= top ? 'That is you — well done! 🏆' : `You are ${fmtNum(top - score)} marks behind.`}</p>` : ''}
            </div>
          </div>` : html`<div class="alert info">You did not attempt this test, so only the rank list is shown.</div>`}
        ${attempt ? negativeCard() : ''}
        ${practiceCard()}

        <div class="section-title mt-4">Rank list</div>
        <div class="card">
          <div class="table-wrap"><table class="table">
            <thead><tr><th>Rank</th><th>Name</th><th class="num">Score</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Not answered</th></tr></thead>
            <tbody>${rows.length ? rows.map((r) => html`
              <tr class="${r.uid === uid ? 'me' : ''}"><td><strong>${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</strong></td>
                <td>${r.name}${r.uid === uid ? html` <span class="badge info">You</span>` : ''}</td>
                <td class="num"><strong>${fmtNum(r.score)}</strong></td><td class="num">${r.correct}</td><td class="num">${r.wrong}</td><td class="num">${r.unattempted}</td></tr>`)
              : html`<tr><td colspan="6" class="muted center">No one attempted this test.</td></tr>`}</tbody>
          </table></div>
        </div>

        ${attempt ? html`
          <div class="section-title mt-4" id="review-title">Answer review${shownRun < 0 ? '' : ` · practice of ${fmtDateTime(runs[shownRun].at)}`}</div>
          ${shownRun < 0 ? '' : html`<p class="mt-1" style="margin-bottom:12px"><button class="btn secondary sm" type="button" data-run="-1">Show my real test answers</button></p>`}
          ${key ? html`
            <div class="${split ? 'review-split' : ''}">
            ${split ? html`<div class="card rv-paper-card"><div class="card-head"><h3>Question paper</h3><span class="small muted">scroll to find question numbers</span></div><section class="paper-pane rv-paper" id="rv-paper"><div class="paper-tools"></div><div class="paper-scroll"><div class="paper-msg"><span class="spinner"></span><p class="mt-2">Loading paper…</p></div></div></section></div>` : ''}
            <div class="card">
              <div class="card-head">
                ${av.both ? html`<div class="seg" role="tablist" style="margin-right:12px">${['en', 'hi', 'both'].map((l) => html`<button class="${lang === l ? 'active' : ''}" data-lang="${l}">${LANG_LABEL[l]}</button>`)}</div>` : ''}
                <div class="seg" role="tablist">
                  ${[['all', 'All'], ['correct', 'Correct'], ['wrong', 'Wrong'], ['skipped', 'Not answered']].map(([v, l]) => html`
                    <button class="${filter === v ? 'active' : ''}" data-f="${v}">${l}</button>`)}
                </div>
              </div>
              <div id="review">${reviewList()}</div>
            </div></div>` : html`<div class="alert info">The admin has chosen not to show the answer key for this test.</div>`}` : ''}
      </div>`);
    const start = $('#prac-start', root);
    if (start) start.onclick = async () => {
      if (!resume && !(await confirmDialog(`The timer of ${fmtDuration(exam.durationMin * 60000)} starts at once. Your real score and rank will not change.`, { title: 'Start practice?', okLabel: 'Start' }))) return;
      location.hash = `#/practice/${id}`;
    };
    $$('[data-run]', root).forEach((b) => {
      b.onclick = () => {
        shownRun = Number(b.dataset.run);
        filter = 'all';
        draw();
        if (split) loadReviewPaper();
        $('#review-title', root)?.scrollIntoView({ block: 'start' });
      };
    });
    $$('[data-lang]', root).forEach((b) => {
      b.onclick = () => { lang = b.dataset.lang; writeJSON('portal.lang', lang); draw(); };
    });
    $$('[data-f]', root).forEach((b) => {
      b.onclick = () => {
        filter = b.dataset.f;
        $$('[data-f]', root).forEach((x) => x.classList.toggle('active', x === b));
        setHTML($('#review', root), reviewList());
      };
    });
  }

  draw();
  if (split) loadReviewPaper();
  if (shownRun >= 0) $('#review-title', root)?.scrollIntoView({ block: 'start' });

  async function loadReviewPaper() {
    const pane = $('#rv-paper', root);
    if (!pane) return;
    try {
      const meta = await getPaperMeta(id);
      if (!meta) throw new Error('The question paper is not available.');
      if (meta.source === 'drive') {
        setHTML(pane, html`<iframe class="paper-frame" src="${drivePreviewUrl(meta.driveId)}" allow="fullscreen" referrerpolicy="no-referrer" title="Question paper"></iframe>`);
        return;
      }
      const bytes = await loadPaperBytes(id, meta);
      await mountPdfViewer(pane, bytes);
    } catch (err) {
      logError('review paper', err);
      setHTML($('.paper-scroll', pane) || pane, html`<div class="paper-msg">⚠️ Could not load the question paper.<br><button class="btn secondary sm mt-2" id="rv-retry">Try again</button></div>`);
      const b = $('#rv-retry', root);
      if (b) b.onclick = () => { setHTML(pane, html`<div class="paper-tools"></div><div class="paper-scroll"><div class="paper-msg"><span class="spinner"></span></div></div>`); loadReviewPaper(); };
    }
  }
}

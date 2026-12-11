// "My progress": every published result of the signed-in student on one page —
// trend, overall accuracy, section-wise strengths/weaknesses and a list to reopen each review.
import { session } from '../session.js';
import { getMyExams, getReview, getAttempt, getQuestions } from '../db.js';
import { sectionBreakdown, mergeSections } from '../scoring.js';
import { html, setHTML, fmtDateTime, fmtNum, friendlyError, logError, plural } from '../util.js';

async function loadOne(exam, uid) {
  const { leaderboard, solutions } = await getReview(exam.id);
  const rows = leaderboard.rows || [];
  const mine = rows.find((r) => r.uid === uid);
  if (!mine) return null; // did not take this test
  const key = solutions.hidden ? null : solutions.answers || [];
  const maxScore = leaderboard.maxScore || exam.questionCount * exam.marksCorrect;
  const pct = maxScore ? Math.max(0, Math.min(100, (mine.score / maxScore) * 100)) : 0;
  let sections = [];
  if (key && exam.mode === 'cbt') {
    try {
      const [attempt, questions] = await Promise.all([getAttempt(exam.id, uid), getQuestions(exam.id)]);
      if (attempt) sections = sectionBreakdown(questions, key, attempt.answers);
    } catch (err) { logError('progress sections', err); }
  }
  return {
    exam, score: mine.score, maxScore, pct, rank: mine.rank, total: rows.length,
    correct: mine.correct, wrong: mine.wrong, skipped: mine.unattempted, sections,
  };
}

function trendChart(items) {
  const list = items.slice(-12);
  const W = 640; const H = 180; const pad = 28; const bw = Math.min(46, (W - pad * 2) / list.length - 10);
  const step = (W - pad * 2) / list.length;
  return html`<svg viewBox="0 0 ${W} ${H + 34}" role="img" aria-label="Score percentage of your last ${list.length} tests" style="width:100%;height:auto;max-width:${W}px">
    ${[0, 50, 100].map((g) => html`<g><line x1="${pad}" x2="${W - 6}" y1="${H - (g / 100) * (H - 20)}" y2="${H - (g / 100) * (H - 20)}" stroke="#e3e8f0" stroke-dasharray="${g === 0 ? '0' : '4 4'}"/><text x="2" y="${H - (g / 100) * (H - 20) + 4}" font-size="11" fill="#8391a7">${g}%</text></g>`)}
    ${list.map((it, i) => {
      const h = Math.max(2, (it.pct / 100) * (H - 20));
      const x = pad + i * step + (step - bw) / 2;
      return html`<g><rect x="${x}" y="${H - h}" width="${bw}" height="${h}" rx="6" fill="${it.pct >= 60 ? '#2b4fc7' : it.pct >= 35 ? '#7a95ff' : '#b7c4f5'}"><title>${it.exam.title}: ${Math.round(it.pct)}%</title></rect>
        <text x="${x + bw / 2}" y="${H - h - 6}" font-size="11" font-weight="700" text-anchor="middle" fill="#14245c">${Math.round(it.pct)}</text>
        <text x="${x + bw / 2}" y="${H + 16}" font-size="10.5" text-anchor="middle" fill="#8391a7">T${i + 1 + (items.length - list.length)}</text></g>`;
    })}
  </svg>`;
}

export async function renderProgress(root) {
  const uid = session.user.uid;
  setHTML(root, html`<div class="container"><div class="card empty"><div class="icon">📈</div><p>Loading your results…</p></div></div>`);
  let items = [];
  try {
    const exams = (await getMyExams(uid)).filter((e) => e.resultsPublished);
    const loaded = await Promise.all(exams.map((e) => loadOne(e, uid).catch((err) => { logError('progress one', err); return null; })));
    items = loaded.filter(Boolean).sort((a, b) => (a.exam.startAt || 0) - (b.exam.startAt || 0));
  } catch (err) {
    setHTML(root, html`<div class="container"><div class="alert bad">${friendlyError(err)}</div></div>`);
    return;
  }

  if (!items.length) {
    setHTML(root, html`<div class="container narrow"><div class="page-head"><div><h1>My progress</h1></div></div>
      <div class="card empty"><div class="icon">📈</div><h3>No results yet</h3>
      <p>After you write a test and the admin publishes the result, your marks, rank and mistakes show up here. They stay until the admin removes that test.</p>
      <a class="btn primary mt-3" href="#/dashboard">Go to my tests</a></div></div>`);
    return;
  }

  const sum = (k) => items.reduce((n, it) => n + (it[k] || 0), 0);
  const correct = sum('correct'); const wrong = sum('wrong'); const skipped = sum('skipped');
  const accuracy = correct + wrong ? Math.round((correct / (correct + wrong)) * 1000) / 10 : null;
  const avg = Math.round((items.reduce((n, it) => n + it.pct, 0) / items.length) * 10) / 10;
  const best = items.reduce((b, it) => (it.pct > b.pct ? it : b), items[0]);
  const bestRank = items.reduce((b, it) => (it.rank < b.rank ? it : b), items[0]);
  const last = items[items.length - 1];
  const prev = items.length > 1 ? items[items.length - 2] : null;
  const delta = prev ? Math.round((last.pct - prev.pct) * 10) / 10 : null;
  const sections = mergeSections(items.map((it) => it.sections));

  setHTML(root, html`
    <div class="container">
      <div class="page-head"><div><h1>My progress</h1><p class="sub">${plural(items.length, 'test')} with published results. Everything here stays until the admin deletes the test.</p></div></div>

      <div class="grid cols-4 prog-stats">
        <div class="card stat"><div class="label">Average score</div><div class="value">${avg}%</div>
          <div class="hint">${delta == null ? 'First test' : html`<span style="color:${delta >= 0 ? 'var(--ok)' : 'var(--bad)'};font-weight:700">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)} pts</span> vs previous`}</div></div>
        <div class="card stat"><div class="label">Overall accuracy</div><div class="value">${accuracy == null ? '—' : accuracy + '%'}</div><div class="hint">${correct} right · ${wrong} wrong · ${skipped} skipped</div></div>
        <div class="card stat"><div class="label">Best rank</div><div class="value">#${bestRank.rank}</div><div class="hint">of ${bestRank.total} in ${bestRank.exam.title}</div></div>
        <div class="card stat"><div class="label">Best score</div><div class="value">${Math.round(best.pct)}%</div><div class="hint">${best.exam.title}</div></div>
      </div>

      <div class="grid cols-2 mt-3 prog-two">
        <div class="card"><div class="card-head"><h3>Score trend</h3><span class="small muted">% of maximum marks, oldest → newest</span></div>
          <div class="card-body">${trendChart(items)}</div></div>
        <div class="card"><div class="card-head"><h3>Subject-wise accuracy</h3><span class="small muted">weakest first</span></div>
          <div class="card-body">${sections.length ? html`<div class="stack sm">${sections.map((s, i) => html`
            <div>
              <div class="row between small"><strong>${s.name}${i === 0 && s.accuracy != null && s.accuracy < 60 && s.correct + s.wrong >= 3 ? html` <span class="badge bad" style="margin-left:6px">Needs work</span>` : ''}</strong>
                <span class="muted-strong">${s.accuracy == null ? 'not attempted' : s.accuracy + '%'} · ${s.correct}✓ ${s.wrong}✗ ${s.skipped}–</span></div>
              <div class="bar"><span class="ok" style="width:${(s.correct / s.total) * 100}%"></span><span class="bad" style="width:${(s.wrong / s.total) * 100}%"></span></div>
            </div>`)}</div>` : html`<p class="muted-strong small">Subject-wise numbers appear for online (CBT) tests whose solutions are visible to students.</p>`}</div></div>
      </div>

      <h3 class="section-title">All tests</h3>
      <div class="card table-wrap"><table class="table">
        <thead><tr><th>Test</th><th>Date</th><th class="num">Score</th><th class="num">%</th><th class="num">Right</th><th class="num">Wrong</th><th class="num">Skipped</th><th class="num">Rank</th><th></th></tr></thead>
        <tbody>${[...items].reverse().map((it) => html`<tr>
          <td><strong>${it.exam.title}</strong></td><td class="nowrap small muted-strong">${fmtDateTime(it.exam.startAt)}</td>
          <td class="num">${fmtNum(it.score)} / ${fmtNum(it.maxScore)}</td><td class="num">${Math.round(it.pct)}%</td>
          <td class="num" style="color:var(--ok);font-weight:700">${it.correct}</td><td class="num" style="color:var(--bad);font-weight:700">${it.wrong}</td><td class="num">${it.skipped}</td>
          <td class="num"><strong>#${it.rank}</strong> <span class="muted small">/ ${it.total}</span></td>
          <td><a class="btn secondary sm" href="#/result/${it.exam.id}">Review mistakes</a></td></tr>`)}</tbody>
      </table></div>
    </div>`);
}

import { watchAllExams, examPhase } from '../db.js';
import { html, setHTML, $$, fmtDateTime, fmtDuration, plural, toast, friendlyError, fmtMarking,
} from '../util.js';
import { tagLabel } from '../tags.js';

export function phaseBadge(e) {
  const p = examPhase(e);
  if (p === 'live') return html`<span class="badge live"><span class="dot"></span>Live</span>`;
  if (p === 'upcoming') return html`<span class="badge info">Scheduled</span>`;
  if (p === 'ended') return e.resultsPublished ? html`<span class="badge ok">Result published</span>` : html`<span class="badge warn">Ended · result pending</span>`;
  return html`<span class="badge">Draft</span>`;
}

export async function renderAdminExams(root) {
  let exams = null;
  let tab = 'all';

  const draw = () => {
    if (!exams) return;
    const by = (p) => exams.filter((e) => examPhase(e) === p);
    const tabs = [['all', 'All', exams], ['live', 'Live', by('live')], ['upcoming', 'Scheduled', by('upcoming')], ['draft', 'Drafts', by('draft')], ['ended', 'Ended', by('ended')]];
    const list = tabs.find((t) => t[0] === tab)[2];
    setHTML(root, html`
      <div class="container">
        <div class="page-head">
          <div><h1>Tests</h1><p class="sub">Create tests, choose who can see them, and publish results.</p></div>
          <a class="btn primary" href="#/admin/exams/new">+ New test</a>
        </div>
        <div class="tabs">${tabs.map(([k, l, arr]) => html`<button class="${tab === k ? 'active' : ''}" data-tab="${k}">${l} (${arr.length})</button>`)}</div>
        <div class="card">
          ${list.length ? html`<div class="table-wrap"><table class="table">
            <thead><tr><th>Test</th><th>Format</th><th>Schedule</th><th class="num">Students</th><th>Status</th><th class="num"></th></tr></thead>
            <tbody>${list.map((e) => html`
              <tr>
                <td><a href="#/admin/exams/${e.id}" style="font-weight:700;color:var(--text)">${e.title}</a>
                  <div class="small muted">${plural(e.questionCount, 'question')} · ${fmtMarking(e.marksCorrect, e.marksWrong)}</div>
                  ${e.autoTags.length ? html`<div class="tag-row mt-1">${e.autoTags.map(tagLabel)}</div>` : ''}</td>
                <td class="small">${e.mode === 'omr' ? 'PDF + OMR' : 'Online (CBT)'}</td>
                <td class="small nowrap">${fmtDateTime(e.startAt)}<div class="muted">${fmtDuration(e.durationMin * 60000)}</div></td>
                <td class="num">${e.allowedUids.length}</td>
                <td>${phaseBadge(e)}</td>
                <td class="num nowrap"><a class="btn secondary sm" href="#/admin/exams/${e.id}">Open</a> <a class="btn ghost sm" href="#/admin/exams/${e.id}/edit">Edit</a> <a class="btn ghost sm" href="#/admin/exams/${e.id}/copy" title="New test with the same questions and settings">Copy</a></td>
              </tr>`)}</tbody></table></div>`
            : html`<div class="empty"><div class="icon">📝</div><h3>No tests here</h3><p>Create your first test — paste questions or upload a PDF.</p>
                <a class="btn primary mt-3" href="#/admin/exams/new">+ New test</a></div>`}
        </div>
      </div>`);
    $$('[data-tab]', root).forEach((b) => { b.onclick = () => { tab = b.dataset.tab; draw(); }; });
  };

  const unsub = watchAllExams((x) => { exams = x; draw(); }, (e) => toast(friendlyError(e), 'error'));
  return () => unsub();
}

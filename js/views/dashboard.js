import { session } from '../session.js';
import { watchMyExams, getAttempt, examPhase, attemptDeadline } from '../db.js';
import {
  html, setHTML, $$, now, fmtDateTime, fmtDuration, fmtCountdown, friendlyError, logError, plural, fmtMarking,
} from '../util.js';

export async function renderDashboard(root) {
  const uid = session.user.uid;
  let exams = null;
  let error = null;
  const attempts = new Map(); // examId → attempt | null
  let tab = 'active';

  async function loadAttempts(list) {
    await Promise.all(list.map(async (e) => {
      if (examPhase(e) === 'upcoming') { attempts.set(e.id, null); return; }
      try { attempts.set(e.id, await getAttempt(e.id, uid)); } catch (err) { logError('attempt', err); attempts.set(e.id, null); }
    }));
  }

  const unsub = watchMyExams(uid, async (list) => {
    await loadAttempts(list);
    exams = list;
    error = null;
    draw();
  }, (err) => { error = err; draw(); });

  function cardState(e) {
    const phase = examPhase(e);
    const a = attempts.get(e.id);
    const deadline = a ? attemptDeadline(e, a) : e.endAt;
    const timeUp = a && a.status === 'in_progress' && now() >= deadline;
    if (phase === 'upcoming') return { phase, label: 'Upcoming', badge: 'info', cta: { text: 'Open waiting room', href: `#/exam/${e.id}`, variant: 'secondary' } };
    if (a?.status === 'submitted' || timeUp || (phase === 'ended' && a)) {
      if (e.resultsPublished) return { phase, done: true, label: 'Result out', badge: 'ok', cta: { text: 'View result', href: `#/result/${e.id}`, variant: 'primary' } };
      return { phase, done: true, label: 'Submitted', badge: 'ok', cta: null, note: 'Result will be published by the admin.' };
    }
    if (phase === 'live') {
      if (a) return { phase, label: 'In progress', badge: 'warn', cta: { text: 'Resume test', href: `#/exam/${e.id}`, variant: 'primary' } };
      return { phase, label: 'Live now', badge: 'live', cta: { text: 'Start test', href: `#/exam/${e.id}`, variant: 'primary' } };
    }
    if (e.resultsPublished) return { phase, done: true, label: 'Missed', badge: 'bad', cta: { text: 'See rank list', href: `#/result/${e.id}`, variant: 'secondary' } };
    return { phase, done: true, label: 'Missed', badge: 'bad', cta: null, note: 'You did not attempt this test.' };
  }

  function examCard(e) {
    const st = cardState(e);
    return html`
      <article class="card exam-card ${st.phase === 'live' && !st.done ? 'is-live' : ''}">
        <div class="row between" style="align-items:flex-start">
          <div class="title">${e.title}</div>
          <span class="badge ${st.badge}">${st.badge === 'live' ? html`<span class="dot"></span>` : ''}${st.label}</span>
        </div>
        ${e.description ? html`<div class="desc">${e.description}</div>` : ''}
        <div class="exam-meta">
          <div><div class="k">Starts</div><div class="v">${fmtDateTime(e.startAt)}</div></div>
          <div><div class="k">Duration</div><div class="v">${fmtDuration(e.durationMin * 60000)}</div></div>
          <div><div class="k">Questions</div><div class="v">${e.questionCount}</div></div>
        </div>
        <div class="foot">
          <span class="small muted">${st.phase === 'upcoming'
            ? html`Opens in <strong data-cd="${e.startAt}">${fmtCountdown(e.startAt - now())}</strong>`
            : st.phase === 'live' && !st.done
              ? html`Closes in <strong data-cd="${e.endAt}">${fmtCountdown(e.endAt - now())}</strong>`
              : (st.note || `${fmtMarking(e.marksCorrect, e.marksWrong)} marking`)}</span>
          ${st.cta ? html`<a class="btn ${st.cta.variant}" href="${st.cta.href}">${st.cta.text}</a>` : ''}
        </div>
      </article>`;
  }

  function draw() {
    if (error && !exams) {
      setHTML(root, html`<div class="container"><div class="alert bad">${friendlyError(error)}</div></div>`);
      return;
    }
    if (!exams) return;
    const decorated = exams.map((e) => ({ e, st: cardState(e) }));
    const active = decorated.filter((x) => !x.st.done).sort((a, b) => a.e.startAt - b.e.startAt);
    const past = decorated.filter((x) => x.st.done).sort((a, b) => b.e.startAt - a.e.startAt);
    const liveCount = active.filter((x) => x.st.phase === 'live').length;
    const list = tab === 'active' ? active : past;
    const first = (session.profile?.name || '').split(' ')[0];

    setHTML(root, html`
      <div class="container">
        <section class="hero-band">
          <h1>${greeting()}${first ? `, ${first}` : ''}</h1>
          <p>${liveCount ? html`<span class="live-note">${plural(liveCount, 'test')} live right now.</span> Good luck — stay calm and read every option.` : 'Your assigned tests appear here. Practise like it is the real exam.'}</p>
          <div class="hero-stats">
            <div class="hero-stat"><b>${liveCount}</b><span>Live now</span></div>
            <div class="hero-stat"><b>${active.length - liveCount}</b><span>Upcoming</span></div>
            <div class="hero-stat"><b>${past.length}</b><span>Completed</span></div>
          </div>
        </section>
        <div class="tabs" role="tablist">
          <button class="${tab === 'active' ? 'active' : ''}" data-tab="active">Live & upcoming (${active.length})</button>
          <button class="${tab === 'past' ? 'active' : ''}" data-tab="past">Completed (${past.length})</button>
        </div>
        ${list.length ? html`<div class="exam-list">${list.map((x) => examCard(x.e))}</div>` : html`
          <div class="card empty">
            <div class="icon">${tab === 'active' ? '🗓️' : '📄'}</div>
            <h3>${tab === 'active' ? 'No tests scheduled for you' : 'No completed tests yet'}</h3>
            <p>${tab === 'active' ? 'When the admin assigns you a test it will show up here instantly.' : 'Tests you finish will be listed here with their results.'}</p>
          </div>`}
      </div>`);
    $$('[data-tab]', root).forEach((b) => { b.onclick = () => { tab = b.dataset.tab; draw(); }; });
  }

  // live countdowns; full redraw when a test changes phase
  let lastPhaseSig = '';
  const tick = setInterval(() => {
    if (!exams) return;
    const sig = exams.map((e) => examPhase(e)).join();
    if (sig !== lastPhaseSig) {
      const changed = lastPhaseSig !== '';
      lastPhaseSig = sig;
      if (changed) loadAttempts(exams).then(draw);
      return;
    }
    $$('[data-cd]', root).forEach((el) => { el.textContent = fmtCountdown(Number(el.dataset.cd) - now()); });
  }, 1000);

  return () => { unsub(); clearInterval(tick); };
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Burning the midnight oil' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

import { session, onSession } from '../session.js';
import { watchMyExams, getAttempt, examPhase, attemptDeadline } from '../db.js';
import {
  html, setHTML, $$, now, fmtDateTime, fmtDuration, fmtCountdown, friendlyError, logError, plural, fmtMarking,
} from '../util.js';
import { isUpsc } from '../tags.js';
import { mountUpscHome } from './upsc-home.js';

export async function renderDashboard(root) {
  const uid = session.user.uid;
  // Students tagged UPSC get their own home screen; everyone else sees the Ivory one.
  let upsc = isUpsc(session.profile?.tags);
  let home = null; // mounted UPSC screen
  const syncLook = () => {
    document.body.classList.toggle('upsc', upsc);
    document.body.classList.toggle('ivory', !upsc);
  };
  syncLook();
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

  function examCard(e, i) {
    const st = cardState(e);
    const live = st.phase === 'live' && !st.done;
    const meta = [fmtDateTime(e.startAt), fmtDuration(e.durationMin * 60000), plural(e.questionCount, 'question'), fmtMarking(e.marksCorrect, e.marksWrong)];
    return html`
      <article class="exam-card iv-row ${live ? 'is-live' : ''} ${st.done ? 'is-done' : ''}">
        <div class="iv-num">${String(i + 1).padStart(2, '0')}</div>
        <div class="iv-main">
          <div class="iv-titleline">
            <h2 class="title">${e.title}</h2>
            <span class="iv-badge ${st.badge}">${st.badge === 'live' ? html`<span class="dot"></span>` : ''}${st.label}</span>
          </div>
          ${e.description ? html`<p class="desc">${e.description}</p>` : ''}
          <p class="iv-meta">${meta.join(' · ')}</p>
        </div>
        <div class="iv-act">
          <div class="iv-when">${st.phase === 'upcoming'
            ? html`Opens in <strong data-cd="${e.startAt}">${fmtCountdown(e.startAt - now())}</strong>`
            : live
              ? html`Closes in <strong data-cd="${e.endAt}">${fmtCountdown(e.endAt - now())}</strong>`
              : (st.note || '')}</div>
          ${st.cta ? html`<a class="iv-btn ${st.cta.variant}" href="${st.cta.href}">${st.cta.text}${st.cta.variant === 'primary' ? html` <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg>` : ''}</a>` : ''}
        </div>
      </article>`;
  }

  function draw() {
    if (error && !exams) {
      home = null;
      setHTML(root, html`<div class="container"><div class="alert bad">${friendlyError(error)}</div></div>`);
      return;
    }
    if (!exams) return;
    const decorated = exams.map((e) => ({ e, st: cardState(e) }));
    const active = decorated.filter((x) => !x.st.done).sort((a, b) => a.e.startAt - b.e.startAt);
    const past = decorated.filter((x) => x.st.done).sort((a, b) => b.e.startAt - a.e.startAt);
    const liveCount = active.filter((x) => x.st.phase === 'live').length;
    if (upsc) {
      home ||= mountUpscHome(root, { uid, name: session.profile?.name || '' });
      home.update({ active, past, tab, setTab: (t) => { tab = t; draw(); } });
      return;
    }
    const list = tab === 'active' ? active : past;
    const first = (session.profile?.name || '').split(' ')[0];

    setHTML(root, html`
      <div class="container iv-dash">
        <section class="hero-band iv-hero">
          <div class="iv-hero-text">
            <p class="iv-eyebrow">${todayLabel()}</p>
            <h1>${greeting()}${first ? html`, <br><em>${first}.</em>` : '.'}</h1>
            <p class="iv-lede">${liveCount
              ? `${liveCount === 1 ? 'One test is' : `${liveCount} tests are`} open right now. Read every option, mark what you doubt, and keep an eye on the clock.`
              : 'Your assigned tests appear here. Practise like it is the real exam.'}</p>
          </div>
          <div class="iv-stats">
            <div><b>${liveCount}</b><span>Live now</span></div>
            <div><b>${active.length - liveCount}</b><span>Upcoming</span></div>
            <div><b>${past.length}</b><span>Completed</span></div>
          </div>
        </section>
        <div class="iv-tabs" role="tablist">
          <button class="${tab === 'active' ? 'active' : ''}" data-tab="active">Live &amp; upcoming (${active.length})</button>
          <button class="${tab === 'past' ? 'active' : ''}" data-tab="past">Completed (${past.length})</button>
        </div>
        ${list.length ? html`<div class="iv-list">${list.map((x, i) => examCard(x.e, i))}</div>` : html`
          <div class="iv-empty">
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

  // the admin may add or remove the tag while this page is open
  const offSession = onSession((s) => {
    const next = isUpsc(s.profile?.tags);
    if (next === upsc) return;
    upsc = next;
    home = null;
    syncLook();
    draw();
  });

  return () => { unsub(); offSession(); clearInterval(tick); document.body.classList.remove('ivory', 'upsc'); };
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Burning the midnight oil' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function todayLabel() {
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(now()));
}

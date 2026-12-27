import { session, onSession } from '../session.js';
import { watchMyExams, getAttempt, examPhase, attemptDeadline, watchSettings } from '../db.js';
import {
  html, setHTML, $$, now, fmtDateTime, fmtDuration, fmtCountdown, friendlyError, logError, plural, fmtMarking, readJSON, writeJSON,
} from '../util.js';
import { LOOKS, looksFor, pickLook, indiaDay } from '../looks.js';
import { pickTheme, classicById, countdown } from '../themes.js';
import { mountExamHome } from './exam-home.js';
import { mountThemeHome } from './theme-home.js';
import { setBodyLook } from './body-look.js';

export async function renderDashboard(root) {
  const uid = session.user.uid;
  // UPSC, UPPSC and PGT tags open their own home screen; everyone else sees the Ivory one.
  // With several such tags the student can switch, and the choice is remembered here.
  const lookKey = `portal.look.${uid}`;
  let looks = looksFor(session.profile?.tags);
  let look = pickLook(looks, readJSON(lookKey));
  // The admin picks the UPSC theme; the last one seen opens at once, a change arrives live.
  const THEME_KEY = 'portal.theme.upsc';
  let theme = pickTheme(readJSON(THEME_KEY));
  let home = null; // mounted exam home
  const unmount = () => { home?.destroy?.(); home = null; };
  const setLook = (id) => { look = id; unmount(); syncLook(); };
  const themed = () => look === 'upsc' && !classicById(theme);
  const plain = () => !look || (look === 'upsc' && theme === 'ivory'); // the Ivory home, with a countdown for UPSC
  const syncLook = () => setBodyLook(plain() ? '' : look, themed() ? theme : '');
  syncLook();
  let exams = null;
  let error = null;
  const attempts = new Map(); // examId → attempt | null
  let tab = 'active';
  let plainDay = ''; // day the Ivory home was drawn

  async function loadAttempts(list) {
    await Promise.all(list.map(async (e) => {
      if (examPhase(e) === 'upcoming') { attempts.set(e.id, null); return; }
      try { attempts.set(e.id, await getAttempt(e.id, uid)); } catch (err) { logError('attempt', err); attempts.set(e.id, null); }
    }));
  }

  let settled = null; // resolves with the first answer about the theme
  const themeReady = new Promise((r) => { settled = r; });
  const offTheme = watchSettings((s) => {
    const next = pickTheme(s.upscTheme);
    writeJSON(THEME_KEY, next);
    if (next !== theme) { theme = next; if (look === 'upsc') { unmount(); syncLook(); draw(); } }
    settled();
  }, () => settled()); // rules not published yet: stay on the default theme

  const unsub = watchMyExams(uid, async (list) => {
    await Promise.all([loadAttempts(list), Promise.race([themeReady, new Promise((r) => { setTimeout(r, 1500); })])]);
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
      unmount();
      setHTML(root, html`<div class="container"><div class="alert bad">${friendlyError(error)}</div></div>`);
      return;
    }
    if (!exams) return;
    const decorated = exams.map((e) => ({ e, st: cardState(e) }));
    const active = decorated.filter((x) => !x.st.done).sort((a, b) => a.e.startAt - b.e.startAt);
    const past = decorated.filter((x) => x.st.done).sort((a, b) => b.e.startAt - a.e.startAt);
    const liveCount = active.filter((x) => x.st.phase === 'live').length;
    const onLook = (id) => { writeJSON(lookKey, id); setLook(id); draw(); $$('[data-look]', root).find((x) => x.dataset.look === id)?.focus(); };
    if (!plain()) {
      const opts = { looks, uid, name: session.profile?.name || '', onLook };
      home ||= themed() ? mountThemeHome(root, { themeId: theme, ...opts }) : mountExamHome(root, { lookId: look, ...opts });
      home.update({ active, past, tab, setTab: (t) => { tab = t; draw(); } });
      return;
    }
    const list = tab === 'active' ? active : past;
    const first = (session.profile?.name || '').split(' ')[0];
    plainDay = indiaDay(now());

    setHTML(root, html`${look && looks.length > 1 ? lookSwitch(looks, look) : ''}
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
        ${look ? countdownBand(countdown(now(), LOOKS[look])) : ''}
      </div>`);
    $$('[data-tab]', root).forEach((b) => { b.onclick = () => { tab = b.dataset.tab; draw(); }; });
    $$('[data-look]', root).forEach((b) => { b.onclick = () => { if (b.dataset.look !== look) onLook(b.dataset.look); }; });
  }

  // live countdowns; full redraw when a test changes phase
  let lastPhaseSig = '';
  const tick = setInterval(() => {
    if (!exams) return;
    const drawnDay = plain() ? plainDay : home?.day;
    if (drawnDay && drawnDay !== indiaDay(now())) { unmount(); draw(); return; } // midnight: one day less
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
    const next = looksFor(s.profile?.tags);
    if (next.join() === looks.join()) return;
    looks = next;
    setLook(pickLook(looks, readJSON(lookKey)));
    draw();
  });

  return () => { unsub(); offTheme(); offSession(); clearInterval(tick); unmount(); setBodyLook(null); };
}

function countdownBand(m) {
  const line = m.kind === 'count' ? `${m.short} is on ${m.date}` : m.kind === 'dday' ? `${m.label} is today. Go and write it.` : m.label;
  return html`<section class="iv-count" aria-label="Countdown">
    ${m.kind === 'dday' ? html`<b class="dday"><i>D</i>-<i>D</i>ay</b>` : html`<b class="${m.kind === 'rest' ? 'word' : ''}">${m.big}</b>`}
    <div><strong>${m.kind === 'count' ? (m.days === 1 ? 'day left' : 'days left') : m.small}</strong><span>${line}</span></div></section>`;
}

function lookSwitch(looks, look) {
  return html`<div class="up-switch"><div class="up-wrap"><span id="up-switch-l">Home screen</span>
    <div role="group" aria-labelledby="up-switch-l">${looks.map((id) => html`<button type="button" data-look="${id}" aria-pressed="${String(id === look)}">${LOOKS[id].name}</button>`)}</div></div></div>`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Burning the midnight oil' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function todayLabel() {
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(now()));
}

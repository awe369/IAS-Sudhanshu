// Home screens for students with an exam tag: UPSC (hill road), UPPSC (the Sangam), PGT (a classroom).
// One mount function; each look brings its own words (looks.js), scene and countdown.
import {
  html, setHTML, $, $$, now, fmtDateTime, fmtDuration, fmtCountdown, plural, fmtMarking, readJSON, writeJSON,
} from '../util.js';
import { LOOKS, indiaDay, nextExam, DUTY_MIN, dutyStreak, dutyHistory, verseOfDay } from '../looks.js';

const FONTS = 'https://fonts.googleapis.com/css2?family=Kalam:wght@400;700&family=Khand:wght@500;600;700&family=Tiro+Devanagari+Hindi&display=swap';
function loadFonts() {
  if (document.getElementById('look-fonts')) return;
  const l = document.createElement('link');
  l.id = 'look-fonts'; l.rel = 'stylesheet'; l.href = FONTS;
  document.head.appendChild(l);
}

const dayMonth = (iso) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

/** Winding road as one shape that widens smoothly towards the viewer. */
const ROAD = (() => {
  const curves = [[735, 338, 790, 356, 780, 370, 730, 380], [730, 380, 650, 396, 640, 408, 720, 420], [720, 420, 830, 436, 830, 450, 735, 468], [735, 468, 650, 484, 650, 504, 700, 534]];
  const left = []; const right = [];
  curves.forEach(([x0, y0, x1, y1, x2, y2, x3, y3], c) => {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16; const u = 1 - t;
      const x = u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3;
      const y = u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3;
      const dx = u * u * (x1 - x0) + 2 * u * t * (x2 - x1) + t * t * (x3 - x2);
      const dy = u * u * (y1 - y0) + 2 * u * t * (y2 - y1) + t * t * (y3 - y2);
      const w = (1.5 + ((c + t) / 4) ** 1.7 * 11) / Math.hypot(dx, dy);
      left.push(`${(x - dy * w).toFixed(1)} ${(y + dx * w).toFixed(1)}`);
      right.unshift(`${(x + dy * w).toFixed(1)} ${(y - dx * w).toFixed(1)}`);
    }
  });
  return `M${[...left, ...right].join('L')}Z`;
})();

/** UPSC: hill road at dawn. The sun climbs as the exam comes closer. */
function hillScene(days) {
  const risen = days == null ? 1 : Math.max(0, Math.min(1, 1 - days / 365));
  const sunY = Math.round(330 - risen * 130);
  const tree = (x, y, s) => html`<path d="M${x} ${y - 34 * s}l${9 * s} ${16 * s}h${-4 * s}l${7 * s} ${13 * s}h${-24 * s}l${7 * s} ${-13 * s}h${-4 * s}z"/>`;
  return html`<svg class="up-scene" viewBox="0 0 1440 520" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <radialGradient id="up-glow"><stop offset="0" stop-color="#ffd890" stop-opacity=".85"/><stop offset=".45" stop-color="#f7a35c" stop-opacity=".3"/><stop offset="1" stop-color="#f7a35c" stop-opacity="0"/></radialGradient>
    </defs>
    <g class="up-sun"><circle cx="720" cy="${sunY}" r="230" fill="url(#up-glow)"/><circle cx="720" cy="${sunY}" r="40" fill="#ffe3a6"/></g>
    <path fill="#8f8d86" d="M0 360L110 296 190 330 300 250 372 300 450 262 560 322 640 284 700 312 790 262 868 306 960 236 1046 296 1130 258 1240 318 1340 270 1440 322V520H0Z"/>
    <path fill="#e9dcc3" d="M300 250l-34 32 22-6 14 12 16-10 20 6zM960 236l-40 40 26-8 16 14 18-12 24 8zM790 262l-28 22 18-4 12 9 14-8 14 4zM110 296l-24 20 16-4 10 8 12-7 12 3z"/>
    <path fill="#4c6a63" d="M0 410L150 350 290 396 430 344 560 390 660 352 735 330 810 350 930 396 1080 346 1230 398 1440 344V520H0Z"/>
    <g fill="#223f3b"><path d="M694 336h82v-20h-82zM688 316l47-19 47 19zM729 297v-13h12v13z"/></g>
    <g fill="#ffd977"><path d="M702 322h7v8h-7zM716 322h7v8h-7zM747 322h7v8h-7zM761 322h7v8h-7zM731 321h8v15h-8z"/></g>
    <path fill="#25504a" d="M0 452C160 404 300 446 460 420S640 340 740 336 900 416 1040 418 1280 384 1440 430V520H0Z"/>
    <path fill="#d9c9a3" d="${ROAD}"/>
    <g fill="#143a35">${[[60, 466, 1.3], [104, 474, 1.7], [160, 470, 1.2], [330, 470, 1.5], [380, 478, 1.9], [520, 470, 1.4], [562, 480, 1.8], [610, 474, 1.2], [870, 474, 1.5], [912, 482, 1.9], [1010, 470, 1.4], [1190, 474, 1.7], [1240, 480, 1.3], [1350, 470, 1.8], [1398, 480, 1.4]].map(([x, y, s]) => tree(x, y, s))}</g>
    <path fill="#0f2b29" d="M0 486C200 462 420 494 640 492L672 520H0ZM760 520C800 490 1100 466 1440 488V520Z"/>
  </svg>`;
}

/** UPPSC: the Sangam at Prayagraj, where pale Ganga water meets the green Yamuna. */
function riverScene() {
  const cables = (x, dir) => html`${[1, 2, 3, 4, 5, 6].map((i) => html`<path d="M${x} ${168 + i * 7}L${x + dir * i * 36} 262"/>`)}`;
  const bird = (x, y, s) => html`<path d="M${x} ${y}q${7 * s} ${-8 * s} ${14 * s} 0q${7 * s} ${-8 * s} ${14 * s} 0"/>`;
  const lamp = (x, y, s) => html`<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="13" rx="30" ry="6" fill="#ffc46b" opacity=".45"/><path d="M-15 2h30q-3 12-15 12t-15-12z" fill="#a8431a"/><path d="M0-18q9 11 0 18q-9-7 0-18z" fill="#ff9d1f"/></g>`;
  return html`<svg class="up-scene" viewBox="0 0 1440 520" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <circle cx="672" cy="206" r="42" fill="#ffcf7d"/>
    <path fill="#a9bfc0" d="M0 262V240l60-6 40 4V214l14-22 14 22v22l70-6 60 8 30-4v-16l10-16 10 16v14l120 6 180-4 200 6 190-4 90 2V210l16-26 16 26v24l100-6 80 6V222l12-18 12 18v14l116-6V262Z"/>
    <g fill="none" stroke="#4c6f80" stroke-width="2">${cables(820, -1)}${cables(820, 1)}${cables(1180, -1)}${cables(1180, 1)}</g>
    <path fill="#345a6d" d="M812 262l5-104h6l5 104zM1172 262l5-104h6l5 104zM560 258h880v9H560z"/>
    <g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round">${bird(640, 120, 1.2)}${bird(690, 96, 0.9)}${bird(730, 138, 0.8)}${bird(980, 100, 1)}</g>
    <path fill="#d9d3b4" d="M0 266H1440V520H0Z"/>
    <path fill="#3b8a94" d="M1440 266H640C760 300 560 330 700 372S560 440 640 520H1440Z"/>
    <path fill="none" stroke="#f3efdd" stroke-width="5" stroke-linecap="round" d="M640 266C760 300 560 330 700 372S560 440 640 520"/>
    <g fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="3" stroke-linecap="round"><path d="M80 306h90M250 336h130M60 388h70M420 404h90M200 448h150M900 306h120M1240 330h140M840 372h80M1130 420h170M760 462h110"/></g>
    ${lamp(500, 452, 1)}${lamp(715, 476, 1.25)}${lamp(610, 408, 0.75)}${lamp(300, 480, 1.1)}${lamp(905, 440, 0.8)}
    <path fill="var(--up-bg)" d="M0 512C300 500 520 516 760 508S1200 500 1440 512V520H0Z"/>
  </svg>`;
}

const SCENES = { upsc: (next) => hillScene(next?.days), uppsc: riverScene, pgt: () => '' };

/** Countdown as an object of the scene: milestone, sail or wall calendar. */
function counter(look, next) {
  const c = next
    ? { label: next.label, big: next.days || 'आज', small: next.days ? 'दिन बाकी' : 'All the best' }
    : look.rest;
  return html`<div class="up-count ${typeof c.big === 'number' ? '' : 'word'}">
    <div class="up-count-face"><div class="up-count-cap">${c.label}</div><b>${c.big}</b><span>${c.small}</span></div>
    ${look.id === 'uppsc' ? html`<svg class="up-hull" viewBox="0 0 300 70" aria-hidden="true"><path fill="#7a3415" d="M6 10Q150 40 294 4Q270 62 200 64H96Q34 62 6 10Z"/><path fill="none" stroke="#f3b34c" stroke-width="5" d="M20 24Q150 50 282 19"/></svg>` : ''}
  </div>`;
}

function testCard(e, st) {
  const live = st.phase === 'live' && !st.done;
  const meta = [fmtDuration(e.durationMin * 60000), plural(e.questionCount, 'question'), fmtMarking(e.marksCorrect, e.marksWrong)];
  return html`
    <article class="exam-card up-test ${live ? 'is-live' : ''} ${st.done ? 'is-done' : ''}">
      <div>
        <p class="up-state ${st.badge}">${st.label}${st.phase === 'upcoming'
          ? html` · Opens in <strong data-cd="${e.startAt}">${fmtCountdown(e.startAt - now())}</strong>`
          : live ? html` · Closes in <strong data-cd="${e.endAt}">${fmtCountdown(e.endAt - now())}</strong>` : ''}</p>
        <h3 class="title">${e.title}</h3>
        ${e.description ? html`<p class="desc">${e.description}</p>` : ''}
        <p class="up-meta">${fmtDateTime(e.startAt)}<br>${meta.join(' · ')}</p>
        ${st.note ? html`<p class="up-meta">${st.note}</p>` : ''}
      </div>
      ${st.cta ? html`<a class="up-btn ${st.cta.variant}" href="${st.cta.href}">${st.cta.text}</a>` : ''}
    </article>`;
}

/**
 * Mounts a look once and returns { update(ctx) }; `ctx` carries the test lists.
 * Only the test area is redrawn on updates, so the scene does not restart.
 * `looks` are all looks open to this student; with several, a switch is shown.
 */
export function mountExamHome(root, { lookId, looks, uid, name, onLook }) {
  loadFonts();
  const look = LOOKS[lookId];
  const t = now();
  const today = () => indiaDay(now());
  const next = nextExam(t, look.exams);
  const first = (name || '').split(' ')[0];
  const prefKey = `portal.${lookId}.${uid}`;
  const saved = readJSON(prefKey, null) || {};
  const pref = {
    service: look.posts.some((s) => s.id === saved.service) ? saved.service : look.posts[0].id,
    days: saved.days && typeof saved.days === 'object' ? saved.days : {},
  };
  let verse = verseOfDay(look, t);
  const current = next ? next.id : look.exams.length ? look.afterExams : '';
  const board = lookId === 'pgt'; // the classroom writes the thought of the day on its blackboard

  const verseBox = html`<blockquote id="up-verse" aria-live="polite"></blockquote>
    <button type="button" class="up-btn secondary" id="up-verse-next">${board ? 'Another thought' : 'Another verse'}</button>`;

  setHTML(root, html`
    <div class="up-dash">
      ${looks.length > 1 ? html`<div class="up-switch"><div class="up-wrap">
        <span id="up-switch-l">Home screen</span>
        <div role="group" aria-labelledby="up-switch-l">${looks.map((id) => html`<button type="button" data-look="${id}" aria-pressed="${String(id === lookId)}">${LOOKS[id].name}</button>`)}</div>
        <span class="up-switch-n">Your tests are the same on each.</span></div></div>` : ''}
      <section class="hero-band up-hero">
        ${SCENES[lookId](next)}
        <div class="up-wrap up-hero-in">
          <div class="up-hello">
            ${board ? html`<p class="up-board-top"><span>${new Intl.DateTimeFormat('hi-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(t))}</span><span>${dayMonth(today())}</span></p>` : ''}
            <h1>${look.hello(first ? `, ${first}` : '', new Date().getHours())}</h1>
            <p class="up-lede" id="up-lede"></p>
            <div id="up-cta"></div>
            ${board ? html`<div class="up-thought"><h2>आज का विचार</h2>${verseBox}</div>` : ''}
          </div>
          <div class="up-plate-box">
            <div class="up-plate">
              <p class="up-plate-name">${name || 'Your name'}, <span id="up-svc"></span></p>
              <p class="up-plate-full" id="up-svc-full"></p>
            </div>
            <div class="up-svcs" role="group" aria-label="${board ? 'Subject' : 'Post'} on your nameplate">
              ${look.posts.map((s) => html`<button type="button" data-svc="${s.id}">${s.id}</button>`)}
            </div>
            <p class="up-plate-note">This nameplate is waiting. Earn it.</p>
          </div>
          ${counter(look, next)}
        </div>
      </section>

      <div class="up-wrap up-cols">
        <section id="up-tests" aria-label="Your tests"></section>
        <section class="up-duty" id="up-duty" aria-label="Today's duty"></section>
      </div>

      ${board ? '' : html`<section class="up-verse"><div class="up-wrap">${verseBox}</div></section>`}

      <section class="up-wrap up-road">
        <h2>${look.roadTitle}</h2>
        <ol>${look.stages.map((s) => {
          const exam = look.exams.find((e) => e.id === s.id && e.date >= today());
          return html`<li class="${s.id === current ? 'now' : ''}">
          <span class="hi">${s.hi}</span><h3>${s.name}</h3>
          ${exam ? html`<p class="when">${dayMonth(exam.date)}</p>` : ''}
          <p>${s.text}</p></li>`; })}</ol>
      </section>
    </div>`);
  $$('[data-look]', root).forEach((b) => { b.onclick = () => { if (b.dataset.look !== lookId) onLook(b.dataset.look); }; });

  // ── nameplate ──
  const drawService = () => {
    const s = look.posts.find((x) => x.id === pref.service);
    $('#up-svc', root).textContent = s.suffix;
    $('#up-svc-full', root).textContent = s.full;
    $$('[data-svc]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.svc === s.id)));
  };
  $$('[data-svc]', root).forEach((b) => { b.onclick = () => { pref.service = b.dataset.svc; writeJSON(prefKey, pref); drawService(); }; });
  drawService();

  // ── verse ──
  const drawVerse = () => {
    const v = look.verses[verse];
    setHTML($('#up-verse', root), html`<p lang="hi">${v.lines[0]}<br>${v.lines[1]}</p><footer><cite lang="hi">${v.by}</cite><span>${v.note}</span></footer>`);
  };
  $('#up-verse-next', root).onclick = () => { verse = (verse + 1) % look.verses.length; drawVerse(); };
  drawVerse();

  // ── daily duty ──
  const drawDuty = () => {
    const iso = today();
    const done = pref.days[iso] || [];
    const streak = dutyStreak(pref.days, iso);
    setHTML($('#up-duty', root), html`
      <div class="up-duty-head"><h2>Today's duty</h2><p><b>${streak}</b> day streak</p></div>
      <div>${look.duties.map((d) => html`<label><input type="checkbox" data-duty="${d.id}" ${done.includes(d.id) ? 'checked' : ''}><span>${d.label}</span></label>`)}</div>
      <div class="up-days" role="img" aria-label="${dutyHistory(pref.days, iso).filter((x) => x.ok).length} of the last 14 days completed">
        ${dutyHistory(pref.days, iso).map((x) => html`<i class="${x.ok ? 'ok' : x.done ? 'some' : ''}"></i>`)}</div>
      <p class="up-meta">${done.length >= DUTY_MIN ? 'Today counts. Well done.' : `Tick ${DUTY_MIN - done.length} more to make today count.`} Last 14 days, saved on this device.</p>`);
    $$('[data-duty]', root).forEach((c) => {
      c.onchange = () => {
        const day = today(); // may have changed if the page stayed open past midnight
        const set = new Set(pref.days[day] || []);
        if (c.checked) set.add(c.dataset.duty); else set.delete(c.dataset.duty);
        pref.days[day] = [...set];
        writeJSON(prefKey, pref);
        drawDuty();
        $(`[data-duty="${c.dataset.duty}"]`, root)?.focus();
      };
    });
  };
  drawDuty();

  return {
    update({ active, past, tab, setTab }) {
      const live = active.filter((x) => x.st.phase === 'live');
      const lead = live[0] || active[0];
      $('#up-lede', root).textContent = live.length
        ? `${live.length === 1 ? 'One test is' : `${live.length} tests are`} open right now. Sit down, breathe, begin.`
        : active.length ? 'Your next test is scheduled. Revise once more before it opens.' : 'No test today. Use the quiet hours for revision.';
      setHTML($('#up-cta', root), lead?.st.cta ? html`<a class="up-btn primary big" href="${lead.st.cta.href}">${lead.st.phase === 'live' ? `${lead.st.label === 'In progress' ? 'Resume' : 'Begin'}: ${lead.e.title}` : 'Go to the waiting room'}</a>` : '');
      const list = tab === 'active' ? active : past;
      setHTML($('#up-tests', root), html`
        <div class="up-tabs"><h2>Your tests</h2><div>
          <button type="button" class="${tab === 'active' ? 'active' : ''}" aria-pressed="${String(tab === 'active')}" data-tab="active">Open and upcoming (${active.length})</button>
          <button type="button" class="${tab === 'past' ? 'active' : ''}" aria-pressed="${String(tab === 'past')}" data-tab="past">Completed (${past.length})</button></div></div>
        ${list.length ? list.map((x) => testCard(x.e, x.st)) : html`<div class="up-none">${tab === 'active'
          ? 'No tests scheduled for you. A new one appears here as soon as the admin assigns it.'
          : 'No completed tests yet. Finished tests and their results are listed here.'}</div>`}`);
      $$('#up-tests [data-tab]', root).forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
    },
  };
}

// Home screen for students tagged UPSC: a hill road at dawn, from Prelims to Mussoorie.
import {
  html, setHTML, $, $$, now, fmtDateTime, fmtDuration, fmtCountdown, plural, fmtMarking, readJSON, writeJSON,
} from '../util.js';
import {
  indiaDay, nextExam, DUTIES, DUTY_MIN, dutyStreak, dutyHistory, SERVICES, VERSES, verseOfDay, STAGES,
} from '../upsc.js';

const FONTS = 'https://fonts.googleapis.com/css2?family=Khand:wght@500;600;700&family=Tiro+Devanagari+Hindi&display=swap';
function loadFonts() {
  if (document.getElementById('upsc-fonts')) return;
  const l = document.createElement('link');
  l.id = 'upsc-fonts'; l.rel = 'stylesheet'; l.href = FONTS;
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

/** The sun climbs as the exam comes closer. */
function scene(days) {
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
 * Mounts the screen once and returns { update(ctx) }; `ctx` carries the test lists.
 * Only the test area is redrawn on updates, so the scene does not restart.
 */
export function mountUpscHome(root, { uid, name }) {
  loadFonts();
  const t = now();
  const today = () => indiaDay(now());
  const next = nextExam(t);
  const first = (name || '').split(' ')[0];
  const prefKey = `portal.upsc.${uid}`;
  const saved = readJSON(prefKey, null) || {};
  const pref = { service: SERVICES.some((s) => s.id === saved.service) ? saved.service : 'IAS', days: saved.days && typeof saved.days === 'object' ? saved.days : {} };
  let verse = verseOfDay(t);

  const current = next ? next.id : 'interview';
  const stageDate = (id) => (id === next?.id ? `${dayMonth(next.date)}` : '');

  setHTML(root, html`
    <div class="up-dash">
      <section class="hero-band up-hero">
        ${scene(next?.days)}
        <div class="up-wrap up-hero-in">
          <div class="up-hello">
            <h1>Keep climbing${first ? html`, ${first}` : ''}.</h1>
            <p class="up-lede" id="up-lede"></p>
            <div id="up-cta"></div>
          </div>
          <div class="up-plate-box">
            <div class="up-plate">
              <p class="up-plate-name">${name || 'Your name'}, <span id="up-svc"></span></p>
              <p class="up-plate-full" id="up-svc-full"></p>
            </div>
            <div class="up-svcs" role="group" aria-label="Service on your nameplate">
              ${SERVICES.map((s) => html`<button type="button" data-svc="${s.id}">${s.id}</button>`)}
            </div>
            <p class="up-plate-note">This nameplate is waiting. Earn it.</p>
          </div>
          <div class="up-stone">
            <div class="up-stone-cap">${next ? next.label : 'LBSNAA'}</div>
            ${next
              ? next.days ? html`<b>${next.days}</b><span>दिन बाकी</span>` : html`<b>आज</b><span>All the best</span>`
              : html`<b>मसूरी</b><span>Keep going</span>`}
          </div>
        </div>
      </section>

      <div class="up-wrap up-cols">
        <section id="up-tests" aria-label="Your tests"></section>
        <section class="up-duty" id="up-duty" aria-label="Today's duty"></section>
      </div>

      <section class="up-verse" aria-live="polite"><div class="up-wrap">
        <blockquote id="up-verse"></blockquote>
        <button type="button" class="up-btn secondary" id="up-verse-next">Another verse</button>
      </div></section>

      <section class="up-wrap up-road">
        <h2>The road to Mussoorie</h2>
        <ol>${STAGES.map((s) => html`<li class="${s.id === current ? 'now' : ''}">
          <span class="hi">${s.hi}</span><h3>${s.name}</h3>
          ${stageDate(s.id) ? html`<p class="when">${stageDate(s.id)}</p>` : ''}
          <p>${s.text}</p></li>`)}</ol>
      </section>
    </div>`);

  // ── nameplate ──
  const drawService = () => {
    const s = SERVICES.find((x) => x.id === pref.service);
    $('#up-svc', root).textContent = s.id;
    $('#up-svc-full', root).textContent = s.full;
    $$('[data-svc]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.svc === s.id)));
  };
  $$('[data-svc]', root).forEach((b) => { b.onclick = () => { pref.service = b.dataset.svc; writeJSON(prefKey, pref); drawService(); }; });
  drawService();

  // ── verse ──
  const drawVerse = () => {
    const v = VERSES[verse];
    setHTML($('#up-verse', root), html`<p lang="hi">${v.lines[0]}<br>${v.lines[1]}</p><footer><cite lang="hi">${v.by}</cite><span>${v.note}</span></footer>`);
  };
  $('#up-verse-next', root).onclick = () => { verse = (verse + 1) % VERSES.length; drawVerse(); };
  drawVerse();

  // ── daily duty ──
  const drawDuty = () => {
    const iso = today();
    const done = pref.days[iso] || [];
    const streak = dutyStreak(pref.days, iso);
    setHTML($('#up-duty', root), html`
      <div class="up-duty-head"><h2>Today's duty</h2><p><b>${streak}</b> day streak</p></div>
      <div>${DUTIES.map((d) => html`<label><input type="checkbox" data-duty="${d.id}" ${done.includes(d.id) ? 'checked' : ''}><span>${d.label}</span></label>`)}</div>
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

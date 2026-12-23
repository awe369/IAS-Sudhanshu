// UPSC home screen in one of the 15 themes (js/themes.js). Every theme shows the
// same two things, the countdown and the tests; the words and scene differ.
import {
  html, raw, setHTML, $, $$, now, fmtDuration, fmtCountdown, fmtTime, plural, fmtMarking, readJSON, writeJSON, logError,
} from '../util.js';
import { LOOKS, indiaDay, DUTY_MIN, dutyStreak, verseOfDay } from '../looks.js';
import { themeById, countdown, clockParts } from '../themes.js';
import { stars, sand, balls, doors, flame, pressPhoto } from './theme-fx.js';

const DDAY = raw('<span class="dday"><i>D</i>-Day</span>');
const two = (n) => String(n).padStart(2, '0');
const dayMonth = (ms) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long' }).format(new Date(ms));
const dayMon = (ms) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(ms));
const DONE_SHOWN = 3;
/** 120 → "2 hours", 90 → "1h 30m" */
const length = (min) => (min % 60 || min < 60 ? fmtDuration(min * 60000) : plural(min / 60, 'hour'));

function loadFonts(t) {
  if (!t.fonts || document.getElementById(`th-font-${t.id}`)) return;
  const l = document.createElement('link');
  l.id = `th-font-${t.id}`; l.rel = 'stylesheet'; l.href = t.fonts;
  document.head.appendChild(l);
}

// ── tests: the same clear list in every theme ────────────────────────────────
function testRow({ e, st }, lead) {
  const live = st.phase === 'live' && !st.done;
  const soon = st.phase === 'upcoming';
  const when = live ? ['Now', `till ${fmtTime(e.endAt)}`] : soon ? [dayMon(e.startAt), fmtTime(e.startAt)] : ['Done', dayMon(e.startAt)];
  const state = live
    ? html`${st.label === 'In progress' ? 'You are in this test' : 'Open now'}, closes in <strong data-cd="${e.endAt}">${fmtCountdown(e.endAt - now())}</strong>`
    : soon ? html`Opens in <strong data-cd="${e.startAt}">${fmtCountdown(e.startAt - now())}</strong>` : st.label;
  const facts = [plural(e.questionCount, 'question'), length(e.durationMin), fmtMarking(e.marksCorrect, e.marksWrong).replace(/ /g, '\u00a0')].join(', ');
  return html`<article class="tt ${lead ? 'lead' : ''} ${live ? 'is-live' : soon ? 'is-soon' : 'is-done'}">
    <div class="tt-when"><b>${when[0]}</b><span>${when[1]}</span></div>
    <div class="tt-main">
      <p class="tt-state">${state}</p>
      <h3 class="title">${e.title}</h3>
      ${lead && e.description ? html`<p class="tt-desc">${e.description}</p>` : ''}
      <p class="tt-meta">${st.done ? (st.note || dayMonth(e.startAt)) : html`<span class="tt-date">${dayMonth(e.startAt)}, ${fmtTime(e.startAt)}. </span>${facts}`}</p>
    </div>
    ${st.cta ? html`<a class="tt-btn" href="${st.cta.href}">${soon ? 'Waiting room' : st.cta.text}</a>` : ''}
  </article>`;
}

// ── shared pieces ────────────────────────────────────────────────────────────
const tests = html`<section class="th-tests" data-tests aria-label="Your tests"></section>`;
const verseBlock = (v) => html`<blockquote class="th-verse"><p lang="hi">${v.lines[0]}<br>${v.lines[1]}</p><cite lang="hi">${v.by}</cite></blockquote>`;
const canvas = (label) => html`<canvas class="th-fx" data-fx role="img" aria-label="${label}"></canvas>`;
const dutyBox = (title) => html`<section class="th-duty"><h2>${title}</h2><div data-duties></div></section>`;
const plate = (look) => html`<div class="th-svcs" role="group" aria-label="Service with your name">${look.posts.map((s) => html`<button type="button" data-svc="${s.id}">${s.id}</button>`)}</div>`;

function road(look, m, title, lastText) {
  const now_ = m.kind === 'rest' ? look.afterExams : m.id;
  return html`<section class="th-road"><h2>${title}</h2><ol>${look.stages.map((s) => {
    const exam = look.exams.find((e) => e.id === s.id && e.date >= m.today);
    return html`<li class="${s.id === now_ ? 'now' : ''}"><b>${s.id === 'academy' ? 'LBSNAA, Mussoorie' : s.name}</b><span>${exam ? dayMonth(Date.parse(`${exam.date}T12:00:00Z`)) : s.id === 'interview' ? '275 marks' : s.id === 'academy' ? lastText : s.date || 'Done or in progress'}</span></li>`;
  })}</ol></section>`;
}

/** Big countdown figure: 150, D-Day or मसूरी. */
const figure = (m) => (m.kind === 'dday' ? DDAY : m.big);
const left = (m) => (m.kind === 'count' ? plural(m.days, 'day') : '');
/** Words for the three situations. */
const say = (m, count, dday, rest) => (m.kind === 'count' ? count : m.kind === 'dday' ? dday : rest);
const comma = (n) => (n ? `, ${n}` : '');

function secretariat(m, lit, phone) {
  const W = phone ? 390 : 1366; const H = phone ? 290 : 350; const cols = phone ? 15 : 25; const rows = phone ? 5 : 3; const cx = W / 2;
  const wing = cx - (phone ? 32 : 107); const step = (wing - (phone ? 6 : 24)) / cols; const top = H - (phone ? 142 : 168); const rh = phone ? 25 : 46; const ww = phone ? 6.6 : 11; const wh = phone ? 13 : 25;
  const on = new Set(); let r = 7;
  while (on.size < Math.min(150, lit)) { r = (r * 61 + 17) % 150; while (on.has(r)) r = (r + 1) % 150; on.add(r); }
  let s = `<path fill="#b9614a" d="M0 ${top - 14}h${W}v${H}H0z"/><path fill="#e09a7c" d="M0 ${top - 20}h${W}v9H0z"/><path fill="#8a3f2e" d="M0 ${H - 13}h${W}v13H0z"/>`;
  for (const x of phone ? [28, W - 28] : [70, 330, W - 330, W - 70]) s += `<g transform="translate(${x} ${top - 20}) scale(${phone ? 0.6 : 1})"><path d="M-26 0V-26H26V0" fill="#8a3f2e"/><path d="M-30-26H30M-22 0V-26M-7 0V-26M7 0V-26M22 0V-26" stroke="#e09a7c" stroke-width="5"/><path d="M-22-29a22 24 0 0 1 44 0z" fill="#c97a60"/><path d="M0-52V-64" stroke="#c97a60" stroke-width="3"/></g>`;
  let n = 0;
  for (const side of [0, 1]) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (side ? W - wing : phone ? 4 : 14) + i * step + (step - ww) / 2 - (side && !phone ? 4 : 0); const y = top + 6 + j * rh;
    s += `<path d="M${x.toFixed(1)} ${y + wh}V${y + ww / 2}a${ww / 2} ${ww / 2} 0 0 1 ${ww} 0V${y + wh}z" fill="${on.has(n++) ? '#ffd257' : '#5f2519'}"/>`;
  }
  s += `<g transform="translate(${cx} ${H}) scale(${phone ? 0.62 : 1})"><path fill="#c66e55" d="M-104-226h208V0h-208z"/><path fill="#eeb193" d="M-112-234h224v11h-224z"/><path fill="#b9614a" d="M-62-262h124v30H-62z"/><path d="M-56-262v-26h112v26" fill="#7a3324"/><path d="M-50-262v-26M-30-262v-26M-10-262v-26M10-262v-26M30-262v-26M50-262v-26" stroke="#eeb193" stroke-width="6"/><path d="M-60-288H60" stroke="#eeb193" stroke-width="7"/><path d="M-54-291C-54-346-20-352 0-356C20-352 54-346 54-291z" fill="#d98a6d"/><path d="M0-356V-378" stroke="#eeb193" stroke-width="4"/><path d="M-46 0V-118a46 50 0 0 1 92 0V0z" fill="#3d150d"/><path d="M-34 0V-112a34 38 0 0 1 68 0V0z" fill="#ffd98a"/><path d="M0 0V-150M-34-70H34" stroke="#3d150d" stroke-width="4"/>${[-90, -66, 66, 90].map((x) => `<path fill="#eeb193" d="M${x - 6}-196h12V-13h-12z"/>`).join('')}</g>`;
  return raw(`<svg class="${phone ? 'only-phone' : 'only-wide'}" viewBox="0 ${phone ? 0 : -32} ${W} ${H + (phone ? 0 : 32)}" aria-hidden="true">${s}</svg>`);
}

const HILLS = raw('<svg class="mac-bg" viewBox="0 0 1366 860" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><linearGradient id="mac-s" x2="0" y2="1"><stop stop-color="#6fa9cf"/><stop offset=".45" stop-color="#c8dfe8"/><stop offset=".62" stop-color="#f7dcb6"/></linearGradient><path fill="url(#mac-s)" d="M0 0h1366v860H0z"/><path d="M0 560L180 430 330 520 520 380 720 530 900 420 1090 520 1240 440 1366 510V860H0z" fill="#8fb4c7"/><path d="M0 640Q220 520 430 620T860 590 1366 630V860H0z" fill="#5f93ab"/><path d="M0 720Q300 620 620 710T1366 690V860H0z" fill="#34708c"/><path d="M0 800Q400 720 760 790T1366 770V860H0z" fill="#184f6b"/></svg>');

const flap = (key, n) => html`<span class="flaps" data-flap="${key}">${[...n].map((c) => html`<span class="flap"><b>${c}</b></span>`)}</span>`;

// ── the 15 pages ─────────────────────────────────────────────────────────────
const PAGES = {
  file: ({ m, look, name, first, verse, date }) => html`<div class="th-w">
    <div class="fl-file"><div class="fl-sheet"><div class="fl-hd"><span>टिप्पणी / Note sheet</span><span>${date}</span></div>
      <h1>${say(m, `This file is moving up${comma(first)}.`, `Today the file is yours${comma(first)}.`, `Do not let this file rest${comma(first)}.`)}</h1>
      <div class="fl-notes" data-lead></div>
      <div class="fl-sig">${name}<small>Applicant, today</small></div></div>
    <div class="fl-cover"><div class="fl-label"><p>File no. CSE / ${m.at ? new Date(m.at).getFullYear() : 'Next'}</p><b>${name}, <span data-svc-id></span></b><p data-svc-full></p></div>${plate(look)}
      <div class="fl-stamp"><span>${m.label}</span><b>${figure(m)}</b><span>${m.small}</span></div></div></div>
    <div class="fl-low">${tests}${dutyBox("Today's orders")}</div>
    ${road(look, m, 'File movement', 'File closed. Service begins.')}${verseBlock(verse)}</div>`,

  dusk: ({ m, look, name, first, verse, finished }) => html`
    <div class="dk-sky"><div class="th-w dk-top"><div><h1>${say(m, `Light the next window${comma(first)}.`, `Every light is on for you${comma(first)}.`, `Keep the lights on${comma(first)}.`)}</h1><div data-lead></div></div>
      <div><div class="dk-plate"><b>${name}, <span data-svc-id></span></b><span data-svc-full></span></div>${plate(look)}</div></div>
      ${[false, true].map((phone) => secretariat(m, m.kind === 'dday' ? 150 : finished, phone))}</div>
    <div class="dk-legend"><div class="th-w"><div><b>${figure(m)}</b><span>${say(m, html`${m.days === 1 ? 'day' : 'days'} to ${m.short}<br>on ${m.date}.`, html`${m.label} is today.<br>Go and write it.`, m.small)}</span></div><div><b data-finished>${finished}</b><span>${m.kind === 'dday' ? html`${finished === 1 ? 'day' : 'days'} of full duty<br>brought you here.` : html`${finished === 1 ? 'window' : 'windows'} lit so far. Finish your<br>daily duty to light one more.`}</span></div></div></div>
    <div class="th-w dk-low">${tests}${dutyBox("Tonight's window")}</div>
    <div class="dk-v"><div class="th-w">${verseBlock(verse)}</div></div>
    <div class="th-w">${road(look, m, 'Steps to the front door', 'The nameplate becomes real.')}</div>`,

  press: ({ m, look, name, verse, date }) => html`<div class="th-w">
    <div class="pr-mast" lang="hi">परीक्षा समाचार</div>
    <div class="pr-bar"><span>${date}</span><span>Private edition for ${name}</span><b>${say(m, `${m.short} in ${left(m)}`, `${m.short} is today`, m.small)}</b></div>
    <h1>${name} clears Civil Services</h1><p class="pr-sub">${say(m, "The front page you are working for. Today's work decides when it gets printed.", 'The presses are waiting. Write calmly, and read every question twice.', 'The front page you are working for. The next chapter is still being written.')}</p>
    <div class="pr-g"><figure><canvas data-photo role="img" aria-label="An empty officer's chair with your name on it"></canvas><figcaption>${name}, <span data-svc-id></span>. The chair is waiting for you.</figcaption></figure>
      <div class="pr-lead"><h2>“I only did today's work, every day”</h2><p>The names on this page change every year. The habit behind them does not: one paper read, one chapter finished, every mistake checked.</p><p>Print my name with:</p>${plate(look)}</div>
      <div class="pr-ad"><div data-lead></div><div class="pr-cnt"><strong>${figure(m)}</strong><span>${m.small}${m.date ? html`<br>${m.short}, ${m.date}` : ''}</span></div></div></div>
    <div class="pr-g pr-h">${dutyBox("Today's assignments")}${tests}<section><h2 lang="hi">संपादकीय</h2>${verseBlock(verse)}</section></div>
    ${road(look, m, 'Coming editions', 'This page goes to print.')}</div>`,

  number: ({ m, look, name, first, verse }) => html`<div class="th-w">
    <div class="nb-hero"><p class="nb-k">${m.label}</p><div class="nb-n ${typeof m.big === 'number' ? '' : 'word'}">${figure(m)}</div><p class="nb-k">${m.small}</p>
      <h1>${name}, <span data-svc-id></span>.</h1><p>${say(m, 'One good day at a time.', `This is your day${comma(first)}.`, 'One good day at a time.')}</p>${plate(look)}</div>
    <div class="nb-g">${tests}${dutyBox('Today')}</div>
    ${verseBlock(verse)}${road(look, m, 'The way there.', 'Foundation Course')}</div>`,

  rings: ({ m, look, name, first, verse }) => html`<div class="th-w">
    <div class="rg-hero"><div><h1>${say(m, `Close today's rings${comma(first)}.`, `Today closes the last ring${comma(first)}.`, `Close today's rings${comma(first)}.`)}</h1>
      <div class="rg-lg"><div class="a"><b data-r="duty"></b><span>duties today</span></div><div class="b"><b data-r="tests"></b><span>tests taken</span></div><div class="c"><b>${m.span ? `${Math.floor(m.gone / m.span * 100)}%` : 'Done'}</b><span>of the time gone</span></div></div></div>
      <div class="rg-rings"><svg viewBox="0 0 500 500" fill="none" stroke-width="38" stroke-linecap="round" aria-hidden="true"><g transform="rotate(-90 250 250)">
        ${[[226, '#3a2206', '#ff9933', 'duty'], [182, '#2a2a2d', '#f7f7f8', 'tests'], [138, '#401015', '#ff453a', 'time']].map(([r, bg, fg, k]) => html`<circle cx="250" cy="250" r="${r}" stroke="${bg}"/><circle cx="250" cy="250" r="${r}" stroke="${fg}" pathLength="100" stroke-dasharray="0 100" data-ring="${k}"/>`)}</g></svg>
        <div class="rg-c"><b class="${typeof m.big === 'number' ? '' : 'word'}">${figure(m)}</b><span>${m.small}</span></div></div></div>
    <div class="rg-g">${tests}${dutyBox('Today')}
      <div class="rg-t"><div><b>${name}, <span data-svc-id></span></b><p data-svc-full></p></div>${plate(look)}</div><div class="rg-t">${verseBlock(verse)}</div></div>
    ${road(look, m, 'The way there', 'Foundation Course')}</div>`,

  mac: ({ m, look, name, first, verse }) => html`${HILLS}<div class="mac-win"><div class="mac-bar" aria-hidden="true"><i></i><i></i><i></i><span>UPSC ${m.at ? new Date(m.at).getFullYear() : ''}</span></div><div class="mac-in">
    <h1>${greet()}${comma(first)}.</h1><p class="mac-sub" data-summary></p>
    <div class="mac-g"><div class="mac-t mac-cd"><span>${m.label}</span><b class="${typeof m.big === 'number' ? '' : 'word'}">${figure(m)}</b><span>${m.small}</span><svg viewBox="0 0 300 90" aria-hidden="true"><path d="M0 60L60 25 110 55 170 15 230 55 300 30V90H0z" fill="#5d8ca6"/><path d="M0 75Q80 45 160 70T300 62V90H0z" fill="#1d4f6c"/></svg></div>
      <div class="mac-t mac-id"><div><b>${name}, <span data-svc-id></span></b><small data-svc-full></small></div>${plate(look)}</div>
      ${dutyBox('Today')}${tests}${road(look, m, 'The way there', 'Service begins')}<div class="mac-t mac-v">${verseBlock(verse)}</div></div></div></div>`,

  clock: ({ m, first }) => html`<div class="ck-top"><div class="th-w"><p>${say(m, `${m.label}. The clock has not stopped${comma(first)}.`, `${m.label}. This is the day${comma(first)}.`, `${m.label}. ${m.small}${comma(first)}.`)}</p>
    <h1 class="sr-only">${say(m, `${left(m)} left`, 'D-Day', 'Keep going')}</h1>
    ${m.kind === 'count' ? html`<div class="ck-c" role="timer" aria-label="Time left to ${m.short}">${[['d', 'दिन'], ['h', 'घंटे'], ['m', 'मिनट'], ['s', 'सेकंड']].map(([k, l]) => html`<div class="ck-${k}"><b data-clock="${k}">00</b><span>${l}</span></div>`)}</div>` : html`<div class="ck-word">${figure(m)}</div>`}</div></div>
    <div class="ck-sheet"><div class="th-w">${tests}</div></div>`,

  dots: ({ m, first }) => html`<div class="th-w dt-g"><div>
    <h1>${say(m, html`${plural(m.gone, 'day')} gone. <em>${m.days} left.</em>`, html`Today is <em>${DDAY}</em>`, html`Keep going${comma(first)}. <em class="hi">${m.big}</em>`)}</h1>
    <p class="dt-lo">${say(m, `One dot is one day. After the last one comes ${m.short}.`, `${m.label}. Every dot was a day you gave. Go and write it${comma(first)}.`, 'The next dots appear with the next exam date.')}</p>
    ${m.kind === 'rest' ? '' : html`<div class="dt-dots" role="img" aria-label="${m.gone} days gone, ${m.days} left">${Array.from({ length: m.span }, (_, i) => html`<i style="--i:${i}" class="${i < m.gone ? 'x' : i === m.gone ? 't' : ''}"></i>`)}<span class="dt-dday ${m.kind === 'dday' ? 'on' : ''} ${m.span % 21 === 0 || m.span % 21 > 14 ? 'own' : ''}"><u></u>${DDAY}</span></div>
    <div class="dt-lg"><span style="--c:#d6d6db">Gone</span>${m.kind === 'dday' ? '' : html`<span style="--c:#d70015">Today</span><span style="--c:#1d1d1f">Left</span>`}<span class="dt-end">D-Day, ${m.date}</span></div>`}</div>
    ${tests}</div>`,

  sundays: ({ m, first }) => html`<div class="th-w"><div class="sn-h">
    <h1>${say(m, m.sundays > 1 ? `Only ${m.sundays} Sundays left.` : m.sundays === 1 ? 'Only 1 Sunday left.' : 'No Sundays left.', DDAY, `Keep going${comma(first)}.`)}</h1>
    <p>${say(m, `${m.days} दिन बाकी. ${m.short} is on ${m.date}.`, `${m.label} is today${comma(first)}. Go and write it.`, `${m.label}, ${m.big}. ${m.small}.`)}</p>
    ${m.sundays ? html`<div class="sn-tk" aria-hidden="true">${Array.from({ length: m.sundays }, (_, i) => html`<i style="--i:${i}"></i>`)}</div>` : ''}</div>${tests}</div>`,

  stars: ({ m, first }) => html`<div class="st-sky"><h1 class="sr-only">${say(m, `${left(m)} left to ${m.short}`, 'D-Day', `Keep going${comma(first)}`)}</h1>${canvas(say(m, `${m.days} written in stars`, 'D-Day written in stars', `${m.big} written in stars`))}
    <p class="st-cap"><b data-word></b><span>${say(m, `${m.short} is on ${m.date}.`, `${m.label} is today${comma(first)}. Shine.`, `Keep going${comma(first)}.`)}</span></p>
    <button type="button" class="th-hint" data-next-word>${m.kind === 'count' ? 'Tap the stars to count in weeks and hours' : 'Tap the stars'}</button></div>
    <div class="th-w">${tests}</div>`,

  sand: ({ m, first }) => html`<div class="th-w sd-g"><div class="sd-glass">${canvas('An hourglass. The sand on top is the time left.')}<p class="th-hint">Stir the sand with your finger</p></div>
    <div><p class="sd-k">${m.label}</p><h1>${say(m, html`<b>${m.days}</b> ${m.days === 1 ? 'day' : 'days'} of sand left.`, DDAY, `Keep going${comma(first)}.`)}</h1>
    <p class="sd-lo">${say(m, `It has been falling for ${plural(m.gone, 'day')}. It falls while you read this, ${first || 'too'}.`, `The last grain is down${comma(first)}. Now write.`, `${m.label}, ${m.big}. ${m.small}.`)}</p>${tests}</div></div>`,

  board: ({ m, first }) => html`<div class="th-w"><div class="bd-top"><div><p class="bd-k"><b>${say(m, `${m.short} Express`, `${m.short} Express`, 'LBSNAA Mail')}</b><span lang="hi">${say(m, 'समय से चल रही है', 'प्लेटफ़ॉर्म पर आ चुकी है', 'अगली स्टेशन मसूरी')}</span></p>
      <h1>${say(m, `This train will not wait${comma(first)}.`, `Your train is here${comma(first)}.`, `Stay on board${comma(first)}.`)}</h1></div>
    ${m.kind === 'count' ? html`<button type="button" class="bd-flaps" data-spin aria-label="${left(m)} left. Turn the flaps.">${[['d', 'days', '000'], ['h', 'hours', '00'], ['m', 'min', '00'], ['s', 'sec', '00']].map(([k, l, z]) => html`<span class="bd-u u-${k}">${flap(k, z)}<small>${l}</small></span>`)}</button>` : html`<div class="bd-flaps bd-word"><span class="bd-u"><span class="flaps">${m.kind === 'dday' ? [...'D-DAY'].map((c) => html`<span class="flap"><b>${c}</b></span>`) : html`<span class="flap wide"><b>${m.big}</b></span>`}</span></span></div>`}</div>
    ${tests}<p class="bd-foot">${m.date ? `Departure: ${m.date}, 9:30 am. Late arrival is not allowed.` : 'Next departure will be announced.'}</p></div>`,

  diya: ({ m, first, verse }) => html`<div class="dy-top"><div class="th-w dy-g"><div><p class="dy-k">${m.label}</p><h1>${say(m, html`<b>${m.days}</b> ${m.days === 1 ? 'night' : 'nights'} to burn.`, DDAY, `Keep it burning${comma(first)}.`)}</h1><p class="dy-lo" data-diya-text></p>${verseBlock(verse)}</div>
    <div class="dy-lamp">${canvas('An oil lamp')}<button type="button" class="dy-btn" data-light></button></div></div></div><div class="th-w">${tests}</div>`,

  balls: ({ m, first }) => html`<div class="bl-hero"><div class="bl-txt"><h1><span class="bl-n ${typeof m.big === 'number' ? '' : 'word'}">${figure(m)}</span> <span class="bl-s">${say(m, `${m.days === 1 ? 'day' : 'days'} left. Each one is in your hands.`, `Everything was for today${comma(first)}.`, `${m.small}${comma(first)}.`)}</span></h1></div>${canvas(say(m, `${m.days} balls, one for each day left`, 'One ball: D-Day', 'One ball'))}</div>
    <div class="th-w">${tests}</div>`,

  doors: ({ m, first }) => html`<div class="dr-g"><div class="dr-l">${canvas('A corridor of arches, one for each week left')}<div class="dr-txt"><h1>${say(m, html`${plural(m.weeks, 'door')} to&nbsp;${DDAY}`, DDAY, `Keep walking${comma(first)}.`)}</h1><p>${say(m, `One door is one week. ${left(m)} to ${m.short}.`, `The last door is open${comma(first)}. Walk in.`, `${m.label}, ${m.big}.`)}</p></div>${m.kind === 'count' ? html`<p class="th-hint">Press and hold to walk</p>` : ''}</div><div class="dr-r">${tests}</div></div>`,
};

function greet() {
  const h = new Date().getHours();
  return h < 5 ? 'Still awake' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/**
 * Mounts a theme and returns { update(ctx), tick(), destroy(), day }.
 * `at` shows the page as of another moment (used by the admin's preview).
 */
export function mountThemeHome(root, { themeId, looks, uid, name, onLook, at = now }) {
  const theme = themeById(themeId);
  const look = LOOKS.upsc;
  loadFonts(theme);
  const t0 = at();
  const m = countdown(t0, look);
  const full = name || 'Your name';
  const first = (name || '').split(' ')[0];
  const prefKey = `portal.upsc.${uid}`; // shared with the older home, so streaks carry over
  const saved = readJSON(prefKey, null) || {};
  const pref = { ...saved, service: look.posts.some((s) => s.id === saved.service) ? saved.service : 'IAS', days: saved.days && typeof saved.days === 'object' ? saved.days : {} };
  const save = () => writeJSON(prefKey, pref);
  const finished = () => Object.values(pref.days).filter((d) => d.length >= DUTY_MIN).length;
  const today = () => indiaDay(at());
  const stops = [];
  let ctx = { active: [], past: [] };
  let showAll = false;

  setHTML(root, html`<div class="th t-${themeId}">
    ${looks.length > 1 ? html`<div class="up-switch"><div class="up-wrap"><span id="up-switch-l">Home screen</span>
      <div role="group" aria-labelledby="up-switch-l">${looks.map((id) => html`<button type="button" data-look="${id}" aria-pressed="${String(id === 'upsc')}">${LOOKS[id].name}</button>`)}</div></div></div>` : ''}
    ${PAGES[themeId]({ m, look, name: full, first, verse: look.verses[verseOfDay(look, t0)], finished: finished(), date: dayMonth(t0) + ` ${new Date(t0).getFullYear()}` })}</div>`);
  $$('[data-look]', root).forEach((b) => { b.onclick = () => { if (b.dataset.look !== 'upsc') onLook(b.dataset.look); }; });

  // ── service on the nameplate ──
  const drawSvc = () => {
    const s = look.posts.find((x) => x.id === pref.service);
    $$('[data-svc-id]', root).forEach((e) => { e.textContent = s.suffix; });
    $$('[data-svc-full]', root).forEach((e) => { e.textContent = s.full; });
    $$('[data-svc]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.svc === s.id)));
  };
  $$('[data-svc]', root).forEach((b) => { b.onclick = () => { pref.service = b.dataset.svc; save(); drawSvc(); }; });
  drawSvc();

  // ── daily duty ──
  const drawDuty = () => {
    const box = $('[data-duties]', root);
    const done = pref.days[today()] || [];
    if (box) {
      setHTML(box, html`${look.duties.map((d) => html`<label><input type="checkbox" data-duty="${d.id}" ${done.includes(d.id) ? 'checked' : ''}><span>${d.label}</span></label>`)}
        <p class="th-streak"><b>${dutyStreak(pref.days, today())}</b> day streak. ${done.length >= DUTY_MIN ? 'Today counts.' : `Tick ${DUTY_MIN - done.length} more to make today count.`}</p>`);
      $$('[data-duty]', box).forEach((c) => {
        c.onchange = () => {
          const day = today(); const set = new Set(pref.days[day] || []);
          if (c.checked) set.add(c.dataset.duty); else set.delete(c.dataset.duty);
          pref.days[day] = [...set]; save(); drawDuty(); drawStats();
          $(`[data-duty="${c.dataset.duty}"]`, root)?.focus();
        };
      });
    }
    const f = $('[data-finished]', root); if (f) f.textContent = finished();
  };
  const drawStats = () => {
    const done = (pref.days[today()] || []).length; const all = ctx.active.length + ctx.past.length;
    const set = (k, txt, share) => { const e = $(`[data-r="${k}"]`, root); if (e) e.textContent = txt; $(`[data-ring="${k}"]`, root)?.setAttribute('stroke-dasharray', `${share > 0 ? Math.max(0.1, share * 100) : 0} 100`); $(`[data-ring="${k}"]`, root)?.setAttribute('stroke-opacity', share > 0 ? 1 : 0); };
    const taken = ctx.past.filter((x) => x.st.label !== 'Missed').length;
    set('duty', `${done} of ${look.duties.length}`, done / look.duties.length);
    set('tests', `${taken} of ${all}`, all ? taken / all : 0);
    set('time', '', m.span ? m.gone / m.span : 1);
    const sum = $('[data-summary]', root);
    if (sum) {
      const live = ctx.active.filter((x) => x.st.phase === 'live').length; const duty = Math.max(0, DUTY_MIN - done);
      sum.textContent = `${live ? `${plural(live, 'test')} open now.` : ctx.active.length ? `${plural(ctx.active.length, 'test')} coming up.` : 'No test scheduled.'} ${duty ? `${duty === 1 ? 'One duty' : `${duty} duties`} left to make today count.` : 'Today counts already.'}`;
    }
  };
  drawDuty(); drawStats();

  // ── clocks ──
  let shown = {};
  const setFlaps = (k, text, all) => {
    const box = $(`[data-flap="${k}"]`, root); if (!box) return;
    [...text].forEach((c, i) => {
      const f = box.children[i]; if (!f || (!all && f.textContent === c)) return;
      f.firstElementChild.textContent = c; f.classList.remove('turn'); void f.offsetWidth; f.classList.add('turn');
    });
  };
  const drawClock = (all = false) => {
    if (m.kind !== 'count') return;
    const c = clockParts(m.at - at());
    for (const k of 'dhms') {
      const text = k === 'd' ? String(c.d).padStart(3, '0') : two(c[k]);
      if (!all && shown[k] === text) continue;
      shown[k] = text; setFlaps(k, text, all);
      const e = $(`[data-clock="${k}"]`, root); if (e) e.textContent = k === 'd' ? c.d : text;
    }
  };
  if (themeId === 'clock' || themeId === 'board') {
    drawClock(); const iv = setInterval(drawClock, 250); stops.push(() => clearInterval(iv));
    const spin = $('[data-spin]', root); if (spin) spin.onclick = () => drawClock(true);
  }

  // ── moving scenes; the page must work even if one cannot start ──
  const cv = $('[data-fx]', root);
  const start = (fn) => { try { const s = fn(); if (s) stops.push(s); } catch (err) { logError(`theme ${themeId}`, err); } };
  if (themeId === 'stars') {
    const words = m.kind === 'count' ? [{ big: m.days, small: 'दिन बाकी' }, { big: m.weeks, small: m.weeks === 1 ? 'week left' : 'weeks left' }, { big: Math.max(0, Math.floor((m.at - t0) / 3600000)), small: 'hours left' }] : [{ big: m.big, small: m.kind === 'rest' ? m.label : m.small }];
    let api;
    start(() => { api = stars(cv, m, { words, onWord: (w) => { $('[data-word]', root).textContent = w.small; } }); return api; });
    $('[data-next-word]', root).onclick = () => { // same as tapping the sky, for keyboards
      const r = cv.getBoundingClientRect(); const o = { clientX: r.left + 4, clientY: r.top + 4, pointerType: 'touch' };
      cv.dispatchEvent(new PointerEvent('pointerdown', o)); cv.dispatchEvent(new PointerEvent('pointerup', o));
    };
    document.fonts?.load('700 100px Inter').catch(() => {});
  }
  if (themeId === 'sand') start(() => sand(cv, m));
  if (themeId === 'balls') start(() => balls(cv, m));
  if (themeId === 'doors') start(() => doors(cv, m));
  if (themeId === 'diya') {
    const isLit = () => pref.diya === today();
    const draw = () => {
      $('[data-diya-text]', root).textContent = isLit() ? say(m, `Your diya is lit. Keep it burning till ${m.short}${comma(first)}.`, `Your diya is lit. Go and write it${comma(first)}.`, 'Your diya is lit. Keep going.') : `Tonight's diya is still dark${comma(first)}. Light it and sit down to study.`;
      const b = $('[data-light]', root); b.textContent = isLit() ? 'Blow out' : "Light today's diya"; $('.t-diya', root).classList.toggle('lit', isLit());
    };
    const toggle = () => { pref.diya = isLit() ? '' : today(); save(); draw(); };
    $('[data-light]', root).onclick = toggle; draw();
    start(() => flame(cv, m, { isLit, onTap: toggle }));
  }
  if (themeId === 'press') {
    let dead = false; stops.push(() => { dead = true; });
    const go = () => { if (!dead) start(() => { pressPhoto($('[data-photo]', root), full.toUpperCase()); }); };
    Promise.race([document.fonts?.load('900 40px "Frank Ruhl Libre"') || Promise.resolve(), new Promise((r) => { setTimeout(r, 1500); })]).then(go, go);
  }

  const drawTests = () => {
    const { active, past } = ctx;
    const box = $('[data-tests]', root);
    const live = active.filter((x) => x.st.phase === 'live');
    const soon = active.filter((x) => x.st.phase !== 'live');
    const lead = live.length ? live : soon.slice(0, 1);
    const rows = live.length ? soon : soon.slice(1);
    const doneList = showAll ? past : past.slice(0, DONE_SHOWN);
    setHTML(box, html`<h2>Your tests</h2>
      ${lead.map((x) => testRow(x, true))}
      ${active.length ? '' : html`<p class="tt-none">No test is scheduled. A new one appears here as soon as the admin gives it to you.</p>`}
      ${rows.length || doneList.length ? html`<div class="tt-rows">${rows.map((x) => testRow(x))}${doneList.map((x) => testRow(x))}</div>` : ''}
      ${past.length > DONE_SHOWN ? html`<button type="button" class="tt-more" data-more>${showAll ? 'Show fewer' : `Show all ${past.length} finished tests`}</button>` : ''}`);
    const more = $('[data-more]', box); if (more) more.onclick = () => { showAll = !showAll; drawTests(); $('[data-more]', root)?.focus(); };
    const say_ = $('[data-lead]', root);
    if (say_) {
      const x = lead[0];
      setHTML(say_, x ? html`<p><b>${x.e.title}</b> ${x.st.phase === 'live' ? `is open now, till ${fmtTime(x.e.endAt)}.` : `is fixed for ${dayMonth(x.e.startAt)}, ${fmtTime(x.e.startAt)}.`} ${plural(x.e.questionCount, 'question')}, ${length(x.e.durationMin)}.</p>
        ${x.st.cta ? html`<a class="th-cta" href="${x.st.cta.href}">${x.st.phase === 'live' ? x.st.cta.text : 'Open waiting room'}</a>` : ''}` : html`<p>No test today. Use the quiet hours for revision.</p>`);
    }
    drawStats();
  };

  return {
    day: m.today,
    update(c) { ctx = c; drawTests(); },
    destroy() { stops.splice(0).forEach((f) => f()); },
  };
}

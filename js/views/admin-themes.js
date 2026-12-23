// Admin → Themes: pick the home screen that students with a UPSC tag see.
import { html, setHTML, $, $$, now, toast, friendlyError, withBusy } from '../util.js';
import { watchSettings, saveSettings } from '../db.js';
import { APP } from '../config.js';
import { LOOKS } from '../looks.js';
import { THEMES, OLD_HOME, pickTheme, themeById, themeNo } from '../themes.js';
import { session } from '../session.js';
import { mountThemeHome } from './theme-home.js';
import { setBodyLook } from './body-look.js';

const nameOf = (id) => (id === OLD_HOME ? 'Hill road' : themeById(id).name);
const RULES = 'The theme could not be saved because the new security rules are not published yet. Paste firestore.rules in the Firebase console, publish it, and try again.';

/** Saves the theme for all UPSC students. Returns true when it worked. */
async function useTheme(id) {
  try {
    await saveSettings({ upscTheme: id });
    toast(`“${nameOf(id)}” is now the home screen of all UPSC students.`, 'success', 5000);
    return true;
  } catch (err) {
    toast(/permission-denied/.test(err?.code) ? RULES : friendlyError(err), 'error', 12000);
    return false;
  }
}

export async function renderAdminThemes(root) {
  let current = null;
  let blocked = false;
  const draw = () => {
    const card = (t, i) => html`<article class="tc ${t.id === current ? 'on' : ''}" data-theme="${t.id}">
      ${i ? html`<a class="tc-pic" href="#/admin/themes/${t.id}" tabindex="-1" aria-hidden="true"><img src="assets/themes/${t.id}.webp?v=${APP.version}" alt="" width="640" height="420" loading="lazy"></a>` : ''}
      <div class="tc-body"><h2>${i ? `${i}. ` : ''}${t.name}</h2>${t.live ? html`<span class="badge info">Interactive</span>` : ''}<p>${t.text}</p></div>
      <div class="tc-act">${t.id === current ? html`<span class="tc-now">In use now</span>` : html`<button class="btn primary sm" data-use="${t.id}">Use this theme</button>`}
        ${i ? html`<a class="btn secondary sm" href="#/admin/themes/${t.id}">Preview</a>` : ''}</div></article>`;
    setHTML(root, html`<div class="container">
      <div class="page-head"><div><h1>Themes</h1><p class="sub">Choose the home screen for students with a UPSC tag. It changes on their screens at once.</p></div></div>
      ${blocked ? html`<div class="alert warn">${RULES} Until then every UPSC student sees “${nameOf(pickTheme())}”.</div>` : ''}
      <div class="tc-grid">${THEMES.map((t, i) => card(t, i + 1))}</div>
      <div class="tc-old">${card({ id: OLD_HOME, name: 'Hill road, the earlier home screen', text: 'The road to Mussoorie at dawn, used before these themes.' }, 0)}</div>
    </div>`);
    $$('[data-use]', root).forEach((b) => { b.onclick = () => withBusy(b, () => useTheme(b.dataset.use)); });
  };
  const off = watchSettings((s) => { current = pickTheme(s.upscTheme); blocked = false; draw(); }, () => { current = pickTheme(); blocked = true; draw(); });
  return off;
}

// ── full-size preview with sample tests ──────────────────────────────────────
function sample() {
  const H = 3_600_000; const t = now();
  const e = (title, start, hours, q = 100, extra = {}) => ({ id: 'sample', title, startAt: start, endAt: start + hours * H, durationMin: 120, questionCount: q, marksCorrect: 2, marksWrong: 0.66, ...extra });
  const look = { href: '#/admin/themes', variant: 'primary' };
  return {
    active: [
      { e: e('UPSC Prelims Mock 02: Polity', t - H, 5), st: { phase: 'live', label: 'Live now', cta: { ...look, text: 'Start test' } } },
      { e: e('CSAT Practice 05', t + 4 * 24 * H, 2, 80), st: { phase: 'upcoming', label: 'Upcoming', cta: { ...look, text: 'Open waiting room' } } },
      { e: e('UPSC Prelims Mock 03: Economy', t + 9 * 24 * H, 2), st: { phase: 'upcoming', label: 'Upcoming', cta: { ...look, text: 'Open waiting room' } } },
    ],
    past: [{ e: e('UPSC Prelims Mock 01: History', t - 6 * 24 * H, 2), st: { phase: 'ended', done: true, label: 'Result out', cta: { ...look, text: 'View result' } } }],
  };
}

export async function renderThemePreview(root, { id }, { go }) {
  if (!themeById(id)) { go('/admin/themes'); return undefined; }
  let current = null; let dday = false; let home = null;
  setHTML(root, html`<div data-stage></div><div class="tc-bar" role="region" aria-label="Theme preview"></div>`);
  const stage = $('[data-stage]', root);
  // sample buttons lead nowhere
  stage.addEventListener('click', (e) => { if (e.target.closest('a')) { e.preventDefault(); toast('This is a preview with sample tests.'); } });
  const show = () => {
    home?.destroy();
    const exam = LOOKS.upsc.exams[0];
    const examMorning = Date.parse(`${exam.date}T07:00:00+05:30`);
    home = mountThemeHome(stage, { themeId: id, looks: ['upsc'], uid: 'preview', name: session.profile?.name || 'Ravi Kumar', onLook() {}, at: dday ? () => examMorning : now });
    home.update(sample());
  };
  const bar = () => {
    const next = THEMES[themeNo(id) % THEMES.length];
    setHTML($('.tc-bar', root), html`<a class="btn ghost sm" href="#/admin/themes">All themes</a><strong>${themeNo(id)}. ${themeById(id).name}</strong>
      <button class="btn secondary sm" data-dday aria-pressed="${String(dday)}">${dday ? 'See today' : 'See D-Day'}</button><a class="btn secondary sm" href="#/admin/themes/${next.id}">Next</a>
      ${current === id ? html`<span class="tc-now">In use now</span>` : html`<button class="btn primary sm" data-use>Use this theme</button>`}`);
    $('[data-dday]', root).onclick = () => { dday = !dday; show(); bar(); window.scrollTo(0, 0); $('[data-dday]', root).focus(); };
    const use = $('[data-use]', root); if (use) use.onclick = () => withBusy(use, () => useTheme(id));
  };
  setBodyLook('upsc', id);
  show(); bar();
  const off = watchSettings((s) => { current = pickTheme(s.upscTheme); bar(); }, () => {});
  return () => { off(); home?.destroy(); setBodyLook(null); };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Student tags: clean-up, colours, clickable pills and the tag picker.
//  A student can carry several tags. The first one is mirrored to `group`,
//  the single-label field used before tags existed.
// ─────────────────────────────────────────────────────────────────────────────
import { html, setHTML, $, $$ } from './util.js';
import { LOOKS, looksFor } from './looks.js';

export const TAG_MAX = 30;
const SUGGESTED = ['UPSC', 'UPPSC', 'PGT'];

export const cleanTag = (s) => String(s || '').replace(/[,\s]+/g, ' ').trim().slice(0, TAG_MAX).trim();
const key = (s) => cleanTag(s).toLowerCase();

/** Trims, drops empties and removes duplicates that differ only in case. */
export function normTags(list) {
  const seen = new Map();
  (list || []).forEach((t) => { const c = cleanTag(t); if (c && !seen.has(key(c))) seen.set(key(c), c); });
  return [...seen.values()];
}
export const hasTag = (tags, t) => (tags || []).some((x) => key(x) === key(t));
export const withTag = (tags, t) => normTags([...(tags || []), t]);
export const withoutTag = (tags, t) => (tags || []).filter((x) => key(x) !== key(t));
export const renameTag = (tags, from, to) => normTags((tags || []).map((x) => (key(x) === key(from) ? to : x)));

/** Fields to write on users/{uid}. */
export function tagPatch(tags) {
  const t = normTags(tags);
  return { tags: t, group: t[0] || '' };
}

/** One line about the home screen these tags open, or '' for the normal one. */
export function lookNote(tags, who = 'This student gets') {
  const names = looksFor(tags).map((l) => LOOKS[l].name);
  if (!names.length) return '';
  return names.length === 1 ? `${who} the ${names[0]} home screen.`
    : `${who} the ${names.join(' and ')} home screens and can switch between them. ${names[0]} opens first.`;
}

/** Every tag in use with its number of students, A→Z. */
export function tagStats(users) {
  const m = new Map();
  users.forEach((u) => (u.tags || []).forEach((t) => {
    const e = m.get(key(t)) || { name: t, count: 0 };
    e.count += 1;
    m.set(key(t), e);
  }));
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Same tag → same colour everywhere. */
export function tagTone(t) {
  const [look] = looksFor([t]);
  if (look) return `tone-${look}`;
  let h = 0;
  for (const c of key(t)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `tone-${h % 6}`;
}

/** Plain label, for places where the tag is not clickable. */
export const tagLabel = (t) => html`<span class="tag ${tagTone(t)}">${t}</span>`;

/** Clickable tag. `attr` is the data attribute the view listens to. */
export const tagButton = (t, attr, { on = false, count = null, title = '' } = {}) => html`
  <button type="button" class="tag ${tagTone(t)} ${on ? 'on' : ''}" data-${attr}="${t}" aria-pressed="${on ? 'true' : 'false'}" title="${title}">${t}${count == null ? '' : html`<span class="tag-n">${count}</span>`}</button>`;

/** Tap-to-toggle picker with a box for new tags. Returns { value() }. */
export function mountTagPicker(box, { selected = [], all = [], inputId = 'tag-new' } = {}) {
  let chosen = normTags(selected);
  setHTML(box, html`
    <div class="tag-row" data-tp-list></div>
    <div class="tag-new">
      <input class="input" id="${inputId}" maxlength="${TAG_MAX}" placeholder="Type a new tag" autocomplete="off" enterkeyhint="done">
      <button type="button" class="btn secondary" data-tp-add>Add tag</button>
    </div>
    <p class="help" data-tp-note></p>`);
  const input = $(`#${inputId}`, box);
  const draw = () => {
    const options = normTags([...chosen, ...all, ...SUGGESTED]).sort((a, b) => a.localeCompare(b));
    setHTML($('[data-tp-list]', box), html`${options.map((t) => tagButton(t, 'tp', { on: hasTag(chosen, t) }))}`);
    $('[data-tp-note]', box).textContent = `Tap to add, tap again to remove. ${lookNote(chosen) || 'A student can have several tags.'}`;
    $$('[data-tp]', box).forEach((b) => {
      b.onclick = () => {
        const t = b.dataset.tp;
        chosen = hasTag(chosen, t) ? withoutTag(chosen, t) : withTag(chosen, t);
        draw();
        $$('[data-tp]', box).find((x) => x.dataset.tp === t)?.focus();
      };
    });
  };
  const add = () => {
    // reuse the spelling of an existing tag: "upsc" → "UPSC"
    const typed = input.value;
    const known = normTags([...all, ...SUGGESTED]).find((t) => key(t) === key(typed));
    chosen = withTag(chosen, known || typed);
    input.value = '';
    draw();
  };
  $('[data-tp-add]', box).onclick = () => { add(); input.focus(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  draw();
  return { value() { if (cleanTag(input.value)) add(); return chosen; } };
}

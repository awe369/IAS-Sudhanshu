// Language helpers shared by the exam hall and the result page.
// Questions may carry English (text/options) and Hindi (textHi/optionsHi).
import { html } from './util.js';

/**
 * Question text → safe HTML. Lines starting with "|" become a table (used for matching-type
 * questions); everything else stays plain text with line breaks preserved.
 */
export function richText(text) {
  const lines = String(text || '').split('\n');
  const parts = [];
  let buf = [];
  let tbl = [];
  const flushText = () => { if (buf.length) { const t = buf.join('\n').replace(/^\n+|\n+$/g, ''); if (t) parts.push(html`${t}`); buf = []; } };
  const flushTable = () => {
    if (!tbl.length) return;
    const rows = tbl.map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
      .filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c) || c === ''));
    tbl = [];
    if (!rows.length) return;
    parts.push(html`<table class="q-table"><thead><tr>${rows[0].map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${rows.slice(1).map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table>`);
  };
  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/.test(line)) { flushText(); tbl.push(line); } else { flushTable(); buf.push(line); }
  }
  flushText(); flushTable();
  return html`${parts}`;
}

const bad = (v) => String(v || '').replace(/\[object Object\]/g, '').trim(); // heals tests saved by an old import bug
const differs = (a, b) => !!a && !!b && a !== b;

/** Which languages exist in a question list. */
export function langAvail(items) {
  const hi = items.some((q) => q.textHi);
  const en = items.some((q) => bad(q.text) && bad(q.text) !== q.textHi);
  return { hi, en, both: hi && en };
}

/** Turns a stored preference into a language that is actually available. */
export function resolveLang(pref, av) {
  if (av.both) return ['en', 'hi', 'both'].includes(pref) ? pref : 'en';
  return av.hi && !av.en ? 'hi' : 'en';
}

export function stemView(q, lang) {
  const en = bad(q.text);
  const hi = q.textHi || '';
  if (lang === 'both' && differs(en, hi)) return html`<div class="q-en">${richText(en)}</div><div class="q-hi">${richText(hi)}</div>`;
  if (lang === 'hi' && hi) return html`<div class="q-hi">${richText(hi)}</div>`;
  return html`<div class="q-en">${richText(en || hi)}</div>`;
}

export const hasOption = (q, i) => !!(q.options?.[i] || q.optionsHi?.[i]);

export function optView(q, i, lang) {
  const en = q.options?.[i] || '';
  const hi = q.optionsHi?.[i] || '';
  if (lang === 'both' && differs(en, hi)) return html`<span class="o-en">${en}</span><span class="o-hi">${hi}</span>`;
  if (lang === 'hi' && hi) return html`<span class="o-hi">${hi}</span>`;
  return html`<span class="o-en">${en || hi}</span>`;
}

export function expView(en, hi, lang) {
  if (lang === 'both' && differs(en, hi)) return html`${en}<br>${hi}`;
  if (lang === 'hi' && hi) return hi;
  return en || hi || '';
}

export const LANG_LABEL = { en: 'English', hi: 'हिन्दी', both: 'English + हिन्दी' };

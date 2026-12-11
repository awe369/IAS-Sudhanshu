// Language helpers shared by the exam hall and the result page.
// Questions may carry English (text/options) and Hindi (textHi/optionsHi).
import { html } from './util.js';

const differs = (a, b) => !!a && !!b && a !== b;

/** Which languages exist in a question list. */
export function langAvail(items) {
  const hi = items.some((q) => q.textHi);
  const en = items.some((q) => q.text && q.text !== q.textHi);
  return { hi, en, both: hi && en };
}

/** Turns a stored preference into a language that is actually available. */
export function resolveLang(pref, av) {
  if (av.both) return ['en', 'hi', 'both'].includes(pref) ? pref : 'en';
  return av.hi && !av.en ? 'hi' : 'en';
}

export function stemView(q, lang) {
  const en = q.text || '';
  const hi = q.textHi || '';
  if (lang === 'both' && differs(en, hi)) return html`<div class="q-en">${en}</div><div class="q-hi">${hi}</div>`;
  if (lang === 'hi' && hi) return html`<div class="q-hi">${hi}</div>`;
  return html`<div class="q-en">${en || hi}</div>`;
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

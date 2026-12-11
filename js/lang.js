// Language helpers shared by the exam hall and the result page.
// Questions may carry English (text/options) and Hindi (textHi/optionsHi).
import { html } from './util.js';

/**
 * Question text → safe HTML.
 *  - "| a | b |" lines → table
 *  - "List-I … items … List-II … items" (or सूची-I / सूची-II) → side-by-side matching table
 *  - Assertion/Reason/Statement labels and NOT/EXCEPT/INCORRECT… in the question → bold
 *  - numbered / lettered lines get a hanging indent
 */
const LIST_HEAD = /^\s*(?:list|सूची)\s*[-–—]?\s*(II|I|1|2)(?![A-Za-z])/i;
const ITEM = /^\s*\(?[A-Da-d1-9]{1,2}[.)]\s*\S|^\s*\(?(?:i{1,3}|iv|v)[.)]\s*\S|^\s*\(?[कखगघ][.)]\s*\S/;
const LABEL = /^\s*((?:Assertion|Reason|Statement|Statements|Codes?)\s*(?:\([AR]\)|-?\s*(?:I{1,3}|IV|V|[1-5]))?\s*[:：]|(?:अभिकथन|कारण|कथन|संकेत)\s*(?:\([AR]\)|-?\s*(?:I{1,3}|IV|V|[1-5]))?\s*[:：]|(?:Assertion|Reason)\s*\([AR]\)|(?:कथन|Statement)[-\s]*(?:I{1,3}|IV|V|[1-5])\b)/;
const NEG_UP = /\b(NOT|EXCEPT|INCORRECT|INCORRECTLY|FALSE|WRONG|LEAST|NEVER|UNTRUE)\b/g;
const ASK = /\?|\b(which|what|who|how many|select|choose|identify|find)\b|(कौन|क्या|कितने|कितनी|चुनिए|चुनें|कीजिए|कीजिये|निम्न)/i;
const NEG_ASK = /\b(not|except|incorrect|incorrectly|false|wrong|least|never|untrue)\b|(नहीं|गलत|ग़लत|असत्य|अशुद्ध|सिवाय|छोड़कर|अतिरिक्त|असंगत)/gi;

function boldInline(line, isAsk) {
  const out = [];
  let rest = line;
  const lm = LABEL.exec(rest);
  if (lm) { out.push(html`<strong>${lm[0].trimStart()}</strong>`); rest = rest.slice(lm[0].length); if (lm[0].match(/^\s+/)) out.unshift(lm[0].match(/^\s+/)[0]); }
  const re = isAsk ? NEG_ASK : NEG_UP;
  re.lastIndex = 0;
  let last = 0; let m;
  while ((m = re.exec(rest))) {
    if (m.index > last) out.push(rest.slice(last, m.index));
    out.push(html`<strong class="neg">${m[0]}</strong>`);
    last = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < rest.length) out.push(rest.slice(last));
  return html`${out}`;
}

export function richText(text) {
  const lines = String(text || '').split('\n');
  const parts = [];
  let tbl = [];
  const flushTable = () => {
    if (!tbl.length) return;
    const rows = tbl.map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
      .filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c) || c === ''));
    tbl = [];
    if (!rows.length) return;
    parts.push(html`<table class="q-table"><thead><tr>${rows[0].map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${rows.slice(1).map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table>`);
  };
  const textLine = (line) => {
    if (!line.trim()) { parts.push(html`<div class="ql gap"></div>`); return; }
    const item = ITEM.test(line);
    const ask = !item && ASK.test(line);
    parts.push(html`<div class="ql${item ? ' item' : ''}">${boldInline(line, ask)}</div>`);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line)) { tbl.push(line); continue; }
    flushTable();
    const h1 = LIST_HEAD.exec(line);
    if (h1 && (h1[1] === 'I' || h1[1] === 'i' || h1[1] === '1')) {
      // collect List-I items, then expect a List-II header and its items
      let j = i + 1; const left = [];
      while (j < lines.length && ITEM.test(lines[j])) left.push(lines[j++].trim());
      const h2 = j < lines.length ? LIST_HEAD.exec(lines[j]) : null;
      if (left.length && h2 && /^(II|ii|2)$/.test(h2[1])) {
        const head2 = lines[j].trim(); let k = j + 1; const right = [];
        while (k < lines.length && ITEM.test(lines[k])) right.push(lines[k++].trim());
        if (right.length) {
          const n = Math.max(left.length, right.length);
          parts.push(html`<table class="q-table q-match"><thead><tr><th>${line.trim()}</th><th>${head2}</th></tr></thead><tbody>${Array.from({ length: n }, (_, r) => html`<tr><td>${left[r] || ''}</td><td>${right[r] || ''}</td></tr>`)}</tbody></table>`);
          i = k - 1;
          continue;
        }
      }
    }
    textLine(line);
  }
  flushTable();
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

// ─────────────────────────────────────────────────────────────────────────────
//  Pure parsing helpers (no DOM, no Firebase) — unit-tested in tests/.
//
//  A question item looks like:
//    { text, options[4],            ← English (or the only language given)
//      textHi, optionsHi[4],        ← Hindi ('' when the question has no Hindi)
//      answer: 'a'|'b'|'c'|'d'|null,
//      explanation, explanationHi, section }
//  A Hindi-only question stores the same Hindi in both places.
// ─────────────────────────────────────────────────────────────────────────────

const DEV = /[ऀ-ॿ]/g;
const LAT = /[A-Za-z]/g;
/** True when the text is mostly Devanagari. */
export function isHindi(s) {
  const d = (String(s).match(DEV) || []).length;
  const l = (String(s).match(LAT) || []).length;
  return d > 0 && d >= l;
}

const emptyOpts = () => ['', '', '', ''];
const pad4 = (arr) => { const a = (arr || []).map((x) => (x == null ? '' : String(x).trim())); while (a.length < 4) a.push(''); return a.slice(0, 4); };

/** Builds a normalised item from raw English / Hindi parts. */
export function makeItem({ qEn = '', oEn, qHi = '', oHi, answer = null, expEn = '', expHi = '', section = '' }) {
  const clean = (v) => String(v || '').replace(/\[object Object\]/g, '').trim(); // never keep a broken stringified object
  qEn = clean(qEn);
  qHi = clean(qHi);
  oEn = pad4(oEn);
  oHi = pad4(oHi);
  const hasEn = !!qEn || oEn.some(Boolean);
  const hasHi = !!qHi || oHi.some(Boolean);
  if (!hasHi && hasEn && isHindi([qEn, ...oEn].join(' '))) { qHi = qEn; oHi = oEn.slice(); } // Hindi-only, typed in the English slot
  else if (!hasEn && hasHi) { qEn = qHi; oEn = oHi.slice(); }                                // Hindi-only
  const hiPresent = !!qHi || oHi.some(Boolean);
  return {
    text: qEn,
    options: oEn,
    textHi: hiPresent ? qHi : '',
    optionsHi: hiPresent ? oHi : emptyOpts(),
    answer: answer || null,
    explanation: String(expEn || '').trim(),
    explanationHi: String(expHi || '').trim(),
    section: String(section || '').trim(),
  };
}

/** Human-readable problems for a list of items. */
export function checkItems(items) {
  const w = [];
  items.forEach((q, i) => {
    const n = i + 1;
    if (!q.text) w.push(`Q${n}: question text is empty. If this test was imported earlier, upload the questions again.`);
    const filled = q.options.filter(Boolean).length;
    if (filled < 4) w.push(`Q${n}: only ${filled} of 4 options found.`);
    if (!q.answer) w.push(`Q${n}: no answer given.`);
    if (q.textHi && q.textHi !== q.text) {
      const fh = (q.optionsHi || []).filter(Boolean).length;
      if (fh < filled) w.push(`Q${n}: Hindi has only ${fh} of ${filled} options.`);
    }
  });
  return w;
}

export const hasHindi = (items) => items.some((q) => q.textHi);

// ── free-text parser ─────────────────────────────────────────────────────────
const RE_Q_PREFIX = /^\s*Q(?:ues(?:tion)?)?\s*\.?\s*(\d{1,3})\s*[.):\-–]?\s*(.*)$/i;
const RE_Q_NUM = /^\s*(\d{1,3})\s*[.):]\s+(.*)$/;
const RE_OPT = /^\s*[([]?([a-dA-D])[)\].]\s*(.*)$/;
const RE_INLINE_OPT = /\(([a-dA-D])\)/g;
const RE_ANS = /^\s*(?:ans(?:wer)?|correct(?:\s+(?:answer|option))?|key|उत्तर)\s*[:.\-–=]?\s*[([]?([a-dA-D])[)\]]?(?:\s|$|[.,])/i;
const RE_EXP_HI = /^\s*(?:व्याख्या|हल|स्पष्टीकरण|(?:explanation|solution|exp)\s*[-–(]\s*(?:hindi|hi)\)?)\s*[:.\-–]\s*(.*)$/i;
const RE_EXP_EN = /^\s*(?:explanation|solution|exp|expl)\s*[:.\-–]\s*(.*)$/i;
const RE_HI_MARK = /^\s*(?:hindi|hi|हिंदी|हिन्दी)\s*[:\-–]\s*(.*)$/i;
const RE_SECTION = /^\s*(?:section|subject|विषय|खंड)\s*[:\-–]\s*(.+)$/i;

const letterIndex = (l) => 'abcd'.indexOf(l.toLowerCase());

/**
 * Parses pasted questions. Flexible shape:
 *   Section: Polity                               ← optional, applies to the questions below
 *   Q1. English question (numbered statements stay inside the question)
 *   (a) one (b) two (c) three (d) four            ← inline, or one option per line
 *   Hindi: हिन्दी प्रश्न                           ← optional Hindi version of the same question
 *   (a) एक (b) दो (c) तीन (d) चार
 *   Answer: c
 *   Explanation: …    Explanation-Hindi: …        ← both optional, multi-line
 * A question written only in Hindi needs no marker.
 */
export function parseQuestions(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const questions = [];
  let cur = null;
  let mode = 'stem'; // stem | options | explanation | after
  let section = '';

  const blank = () => ({ stem: [], options: [null, null, null, null], lastOpt: -1 });
  const S = () => cur[cur.lang];
  const optionCount = () => (cur ? S().options.filter((o) => o !== null).length : 0);

  const start = (firstLine) => {
    cur = { en: blank(), hi: blank(), lang: 'en', answer: null, exp: { en: [], hi: [] }, expLang: 'en', section };
    questions.push(cur);
    mode = 'stem';
    if (firstLine && firstLine.trim()) consumeStemLine(firstLine);
  };

  function setOption(idx, value) {
    const s = S();
    s.options[idx] = (value || '').trim();
    s.lastOpt = idx;
    mode = 'options';
  }

  function consumeInline(line) {
    const marks = [];
    let m;
    RE_INLINE_OPT.lastIndex = 0;
    while ((m = RE_INLINE_OPT.exec(line))) marks.push({ idx: letterIndex(m[1]), at: m.index, end: m.index + m[0].length });
    if (marks.length < 2) return false;
    for (let i = 1; i < marks.length; i++) if (marks[i].idx <= marks[i - 1].idx) return false;
    const before = line.slice(0, marks[0].at).trim();
    if (before) S().stem.push(before);
    marks.forEach((mk, i) => {
      setOption(mk.idx, line.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : line.length));
    });
    return true;
  }

  function consumeStemLine(line) {
    if (consumeInline(line)) return;
    S().stem.push(line.trim());
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      if (cur && mode === 'explanation') cur.exp[cur.expLang].push('');
      continue;
    }

    const qp = line.match(RE_Q_PREFIX);
    if (qp) { start(qp[2]); continue; }

    const sec = line.match(RE_SECTION);
    if (sec && (!cur || mode === 'options' || mode === 'explanation' || mode === 'after')) { section = sec[1].trim(); cur = null; continue; }

    if (cur) {
      if (cur.lang === 'en') {
        const hm = line.match(RE_HI_MARK);
        if (hm && (optionCount() >= 2 || mode === 'after' || mode === 'explanation')) {
          cur.lang = 'hi';
          mode = 'stem';
          if (hm[1].trim()) consumeStemLine(hm[1]);
          continue;
        }
      }
      const ans = line.match(RE_ANS);
      if (ans && (optionCount() >= 2 || mode !== 'stem')) {
        cur.answer = ans[1].toLowerCase();
        cur.expLang = 'en';
        const rest = line.slice(ans[0].length).trim();
        const exp = rest.match(/^(?:explanation|solution|exp)\s*[:.\-–]\s*(.*)$/i);
        if (exp) { mode = 'explanation'; if (exp[1]) cur.exp.en.push(exp[1]); } else mode = 'after';
        continue;
      }
      const exh = line.match(RE_EXP_HI);
      if (exh) { cur.expLang = 'hi'; mode = 'explanation'; if (exh[1]) cur.exp.hi.push(exh[1]); continue; }
      const exe = line.match(RE_EXP_EN);
      if (exe) { cur.expLang = 'en'; mode = 'explanation'; if (exe[1]) cur.exp.en.push(exe[1]); continue; }
    }

    const qn = line.match(RE_Q_NUM);
    if (qn && (!cur || optionCount() >= 2 || mode === 'explanation' || mode === 'after')) { start(qn[2]); continue; }

    if (!cur) start('');

    if (mode === 'explanation') { cur.exp[cur.expLang].push(line.trim()); continue; }
    if (mode === 'after') { cur.expLang = 'en'; cur.exp.en.push(line.trim()); mode = 'explanation'; continue; }

    if (consumeInline(line)) continue;

    const op = line.match(RE_OPT);
    if (op) {
      const idx = letterIndex(op[1]);
      if (mode === 'options' || idx === 0) { setOption(idx, op[2]); continue; }
    }

    const s = S();
    if (mode === 'options' && s.lastOpt >= 0) {
      s.options[s.lastOpt] = `${s.options[s.lastOpt]} ${line.trim()}`.trim();
      continue;
    }
    s.stem.push(line.trim());
  }

  const items = [];
  questions.forEach((q) => {
    const item = makeItem({
      qEn: q.en.stem.join('\n'),
      oEn: q.en.options.map((o) => o ?? ''),
      qHi: q.hi.stem.join('\n'),
      oHi: q.hi.options.map((o) => o ?? ''),
      answer: q.answer,
      expEn: q.exp.en.join('\n').replace(/\n{3,}/g, '\n\n'),
      expHi: q.exp.hi.join('\n').replace(/\n{3,}/g, '\n\n'),
      section: q.section,
    });
    if (!item.text && !item.options.some(Boolean)) return;
    items.push(item);
  });
  return { items, warnings: checkItems(items) };
}

/** Turns items back into the paste format so an existing test can be edited as text. */
export function serializeQuestions(items) {
  const out = [];
  let lastSection = '';
  (items || []).forEach((q, i) => {
    if ((q.section || '') !== lastSection) { lastSection = q.section || ''; if (lastSection) out.push(`Section: ${lastSection}`); }
    const lines = [`Q${i + 1}. ${q.text || ''}`];
    ['a', 'b', 'c', 'd'].forEach((k, oi) => lines.push(`(${k}) ${q.options?.[oi] || ''}`));
    const bilingual = q.textHi && (q.textHi !== q.text || (q.optionsHi || []).some((o, oi) => o !== (q.options || [])[oi]));
    if (bilingual) {
      lines.push(`Hindi: ${q.textHi}`);
      ['a', 'b', 'c', 'd'].forEach((k, oi) => lines.push(`(${k}) ${q.optionsHi?.[oi] || ''}`));
    }
    if (q.answer) lines.push(`Answer: ${q.answer}`);
    if (q.explanation) lines.push(`Explanation: ${q.explanation}`);
    if (q.explanationHi) lines.push(`Explanation-Hindi: ${q.explanationHi}`);
    out.push(lines.join('\n'));
  });
  return out.join('\n\n');
}

// ── spreadsheet / CSV / JSON import ──────────────────────────────────────────
/** Minimal RFC-4180 CSV reader: quotes, escaped quotes, newlines in cells, BOM, , ; or tab delimiter. */
export function parseCsv(text) {
  let s = String(text || '').replace(/^﻿/, '');
  const firstLine = s.split(/\r?\n/, 1)[0] || '';
  const count = (c) => firstLine.split(c).length - 1;
  const delim = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

const HEADER_ALIASES = (() => {
  const m = {};
  const add = (canon, list) => list.forEach((a) => { m[a] = canon; });
  add('question_en', ['question', 'question_en', 'q_en', 'english_question', 'question_english', 'q', 'questions', 'en_question']);
  add('question_hi', ['question_hi', 'q_hi', 'hindi_question', 'question_hindi', 'प्रश्न', 'प्रश्न_हिंदी', 'प्रश्न_हिन्दी', 'hi_question', 'hindi']);
  ['a', 'b', 'c', 'd'].forEach((l) => {
    add(`${l}_en`, [l, `${l}_en`, `option_${l}`, `opt_${l}`, `option${l}`, `option_${l}_en`, `${l}_english`, `option_${l}_english`, `en_${l}`]);
    add(`${l}_hi`, [`${l}_hi`, `option_${l}_hi`, `opt_${l}_hi`, `${l}_hindi`, `option_${l}_hindi`, `hi_${l}`, `विकल्प_${l}`]);
  });
  add('answer', ['answer', 'ans', 'correct', 'correct_answer', 'correct_option', 'key', 'उत्तर', 'सही_उत्तर']);
  add('explanation_en', ['explanation', 'explanation_en', 'solution', 'exp', 'exp_en', 'solution_en']);
  add('explanation_hi', ['explanation_hi', 'explanation_hindi', 'solution_hi', 'exp_hi', 'व्याख्या', 'हल']);
  add('section', ['section', 'subject', 'विषय', 'खंड']);
  add('no', ['no', 'sr', 'sr_no', 'q_no', 'qno', 's_no', 'sno', '#', 'number']);
  return m;
})();
const canonHeader = (h) => HEADER_ALIASES[String(h ?? '').trim().toLowerCase().replace(/[\s\-.]+/g, '_').replace(/[()]/g, '')] || null;

const ANS_MAP = { a: 'a', 1: 'a', क: 'a', b: 'b', 2: 'b', ख: 'b', c: 'c', 3: 'c', ग: 'c', d: 'd', 4: 'd', घ: 'd' };
export function normalizeAnswer(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/[()[\].]/g, '');
  return ANS_MAP[s] || null;
}

function itemFromCanon(c) {
  const g = (k) => (c[k] == null ? '' : String(c[k]));
  const letters = ['a', 'b', 'c', 'd'];
  const rawAns = g('answer');
  return {
    item: makeItem({
      qEn: g('question_en'),
      oEn: letters.map((l) => g(`${l}_en`)),
      qHi: g('question_hi'),
      oHi: letters.map((l) => g(`${l}_hi`)),
      answer: normalizeAnswer(rawAns),
      expEn: g('explanation_en'),
      expHi: g('explanation_hi'),
      section: g('section'),
    }),
    badAnswer: rawAns.trim() !== '' && !normalizeAnswer(rawAns) ? rawAns.trim() : null,
  };
}

/** rows[0] is the header row. Returns { items, warnings, error }. */
export function rowsToItems(rows) {
  if (!rows || !rows.length) return { items: [], warnings: [], error: 'The file is empty.' };
  const cols = rows[0].map(canonHeader);
  if (!cols.includes('question_en') && !cols.includes('question_hi')) {
    return { items: [], warnings: [], error: 'Could not find a "question" column in the first row. Download the template and keep its column names.' };
  }
  const items = [];
  const warnings = [];
  rows.slice(1).forEach((r, ri) => {
    const c = {};
    cols.forEach((k, i) => { if (k && c[k] === undefined) c[k] = r[i]; });
    const { item, badAnswer } = itemFromCanon(c);
    if (!item.text && !item.options.some(Boolean)) return;
    items.push(item);
    if (badAnswer) warnings.push(`Row ${ri + 2}: could not read the answer "${badAnswer}" (use a, b, c or d).`);
  });
  return { items, warnings: [...warnings, ...checkItems(items)], error: items.length ? null : 'No questions found in the file.' };
}

export const parseCsvQuestions = (text) => rowsToItems(parseCsv(text));

/**
 * JSON import. Accepts an array (or {questions:[…]}) of objects, either nested:
 *   { "question": {"en","hi"}, "options": {"en":[…4],"hi":[…4]}, "answer":"a", "explanation": {"en","hi"}, "section" }
 * or flat with the same column names as the spreadsheet (question_en, a_en, …).
 * Markdown code fences around the JSON are ignored.
 */
// AI sometimes keeps the option letter: "(a) Krishna", "B. Godavari", "क) कावेरी"
const stripLabel = (x) => String(x ?? '').replace(/^\s*[(\[]?[a-dA-Dकखगघ][)\].:]\s+/, '').trim();

export function parseJsonQuestions(text) {
  let src = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!src) return { items: [], warnings: [], error: 'Paste the JSON first.' };
  let data;
  try { data = JSON.parse(src); } catch (e) {
    const m = String(e.message).match(/position (\d+)/);
    return { items: [], warnings: [], error: `This is not valid JSON${m ? ` (problem near character ${m[1]})` : ''}. Ask the AI to output only the JSON array.` };
  }
  if (data && !Array.isArray(data) && Array.isArray(data.questions)) data = data.questions;
  if (!Array.isArray(data)) return { items: [], warnings: [], error: 'Expected a list of questions: [ {…}, {…} ].' };
  const langPair = (v) => (typeof v === 'string' || typeof v === 'number' ? { en: String(v), hi: '' } : v && typeof v === 'object' ? { en: v.en ?? v.english ?? '', hi: v.hi ?? v.hindi ?? '' } : { en: '', hi: '' });
  const items = [];
  data.forEach((q) => {
    if (!q || typeof q !== 'object') return;
    const c = {};
    Object.keys(q).forEach((k) => { const ck = canonHeader(k); if (ck && (q[k] === null || typeof q[k] !== 'object')) c[ck] = q[k]; });
    const qq = langPair(q.question ?? q.text ?? q.q);
    if (qq.en && !c.question_en) c.question_en = qq.en;
    if (qq.hi && !c.question_hi) c.question_hi = qq.hi;
    const ex = langPair(q.explanation ?? q.solution);
    if (ex.en && !c.explanation_en) c.explanation_en = ex.en;
    if (ex.hi && !c.explanation_hi) c.explanation_hi = ex.hi;
    const o = q.options ?? q.choices;
    const optSet = (arr, suffix) => (arr || []).slice(0, 4).forEach((x, i) => { c[`${'abcd'[i]}_${suffix}`] = stripLabel(typeof x === 'object' && x ? (x.text ?? x.en ?? '') : x); });
    if (Array.isArray(o)) optSet(o, 'en');
    else if (o && typeof o === 'object') {
      optSet(o.en ?? o.english, 'en');
      optSet(o.hi ?? o.hindi, 'hi');
      ['a', 'b', 'c', 'd'].forEach((l) => { if (o[l] !== undefined && typeof o[l] !== 'object') c[`${l}_en`] = o[l]; });
    }
    const { item } = itemFromCanon(c);
    if (!item.text && !item.options.some(Boolean)) return;
    items.push(item);
  });
  return { items, warnings: checkItems(items), error: items.length ? null : 'No questions found in the JSON.' };
}

/** Current questions as the same JSON shape the importer reads (so it can be edited and re-imported). */
export function itemsToJson(items) {
  const out = (items || []).map((q) => {
    const o = {};
    if (q.section) o.section = q.section;
    const bi = q.textHi && (q.textHi !== q.text || (q.optionsHi || []).some((x, i) => x !== (q.options || [])[i]));
    const hiOnly = q.textHi && q.textHi === q.text && !bi;
    o.question = bi ? { en: q.text || '', hi: q.textHi } : hiOnly ? { hi: q.textHi } : q.text || '';
    o.options = bi ? { en: (q.options || []).slice(0, 4), hi: (q.optionsHi || []).slice(0, 4) } : hiOnly ? { hi: (q.optionsHi || []).slice(0, 4) } : (q.options || []).slice(0, 4);
    o.answer = q.answer || '';
    if (q.explanation || q.explanationHi) o.explanation = q.explanationHi ? { en: q.explanation || '', hi: q.explanationHi } : q.explanation;
    return o;
  });
  return JSON.stringify(out, null, 2);
}

// ── helpers for the admin screen ─────────────────────────────────────────────
const csvCell = (v) => (/[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
export const CSV_COLUMNS = ['section', 'question_en', 'a_en', 'b_en', 'c_en', 'd_en', 'question_hi', 'a_hi', 'b_hi', 'c_hi', 'd_hi', 'answer', 'explanation_en', 'explanation_hi'];

export function csvTemplate() {
  const rows = [
    CSV_COLUMNS,
    ['Polity', 'Who is the ex-officio Chairman of the Rajya Sabha?', 'President', 'Vice-President', 'Speaker', 'Prime Minister',
      'राज्य सभा का पदेन सभापति कौन होता है?', 'राष्ट्रपति', 'उपराष्ट्रपति', 'लोक सभा अध्यक्ष', 'प्रधानमंत्री', 'b', 'Article 89.', 'अनुच्छेद 89।'],
    ['Geography', 'Which river is called the "Dakshin Ganga"?', 'Krishna', 'Godavari', 'Kaveri', 'Mahanadi',
      'किस नदी को "दक्षिण गंगा" कहा जाता है?', 'कृष्णा', 'गोदावरी', 'कावेरी', 'महानदी', 'b', '', ''],
    ['Polity', 'Consider the following statements:\n1. Statement one.\n2. Statement two.\nWhich is/are correct?', '1 only', '2 only', 'Both 1 and 2', 'Neither',
      '', '', '', '', '', 'c', '', ''],
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export const AI_PROMPT = `You are converting exam questions (for example UPSC / PCS / SSC previous-year papers) into JSON for an exam portal. Output ONLY one valid JSON array. No explanation, no markdown fences, no text before or after.

Each question is ONE object in exactly this shape:
{
  "section": "subject or paper name, or \\"\\"",
  "question": { "en": "English question text", "hi": "Hindi question text" },
  "options": { "en": ["A text", "B text", "C text", "D text"], "hi": ["क text", "ख text", "ग text", "घ text"] },
  "answer": "a" | "b" | "c" | "d" | null,
  "explanation": { "en": "", "hi": "" }
}

HOW TO WRITE DIFFERENT QUESTION TYPES (inside the "question" string, use \\n for line breaks):

1. Statement type ("Consider the following statements ... Which is/are correct?")
   Put the lead-in, every numbered statement, and the final ask in "question", one per line:
   "Consider the following statements:\\n1. First statement.\\n2. Second statement.\\n3. Third statement.\\nWhich of the statements given above is/are correct?"
   Options stay exactly as printed, e.g. "1 and 2 only", "2 and 3 only", "1, 2 and 3", "None of the above".

2. Assertion-Reason
   "Statement I: ....\\nStatement II: ....\\nWhich one of the following is correct in respect of the above statements?"
   (or "Assertion (A): ....\\nReason (R): ...."). Options are the long printed sentences, copied fully.

3. Matching (List-I / List-II, or "Match the following", or 3 rows x 3 columns)
   Write the table with lines that start and end with "|", the first line is the header:
   "Match List-I with List-II:\\n| List-I | List-II |\\n| A. Item | 1. Match |\\n| B. Item | 2. Match |\\n| C. Item | 3. Match |\\nSelect the correct answer using the code given below:"
   For 3 columns use 3 cells per line: "| Pair | Column X | Column Y |". Options are the codes exactly as printed, e.g. "A-3, B-1, C-2, D-4".

4. "How many of the above are correct?" / pairs type ("Consider the following pairs") - keep the pairs as numbered lines the same way, options like "Only one", "Only two", "All three".

5. Sequence / arrange-in-order: list the items as numbered lines, options are the codes (e.g. "2-1-4-3").

RULES
- Copy text EXACTLY as printed: every word, number, year, symbol, and the Hindi script. Never paraphrase, correct, shorten or merge questions.
- If the paper is bilingual, fill both "en" and "hi" (question and all 4 options). If there is only one language, write "" for the other ("hi": "" and "hi": ["","","",""]). Do NOT translate on your own.
- Options go in the array WITHOUT the letters: "Krishna", not "(a) Krishna".
- Only 4 options per question. If a question has a different count, still output it and add the note "CHECK OPTIONS" at the end of its question text.
- "answer": use the official answer key if one is given (match by question number). If there is no key, use null. NEVER guess or solve it yourself.
- "explanation": "" unless an explanation is printed in the file.
- A question that depends on a picture, map, graph or figure: still output it, and add "[FIGURE - add manually]" at the end of the question text.
- Keep the original order. Do not skip any question, even if it is hard to read; if a part is unreadable write "[unclear]" in that place.
- Escape double quotes inside strings as \\" so the JSON stays valid.
- Long paper? Do the first 25 questions, then stop. I will say "next" and you continue from the next question number with the same format.`;

/**
 * Parses an answer key for `count` questions.
 * Accepts "1-a 2-b 3-(c)…", "1.a, 2.b", "Q1 A", or a plain run "abcdacbd…".
 * In a plain run, x / - / * mark a dropped question.
 * Returns { key: Array<'a'|'b'|'c'|'d'|null>, filled, error }.
 */
export function parseAnswerKey(text, count) {
  const key = new Array(Math.max(0, count | 0)).fill(null);
  const src = String(text || '').trim();
  if (!src) return { key, filled: 0, error: null };

  const pairRe = /(?:^|[^\d])(\d{1,3})\s*[.\-:)=]?\s*[([]?([a-dA-D])[)\]]?(?![a-zA-Z])/g;
  const pairs = [];
  let m;
  while ((m = pairRe.exec(src))) pairs.push([Number(m[1]), m[2].toLowerCase()]);

  if (pairs.length) {
    const outOfRange = [];
    for (const [n, l] of pairs) {
      if (n >= 1 && n <= key.length) key[n - 1] = l;
      else outOfRange.push(n);
    }
    const filled = key.filter(Boolean).length;
    return {
      key,
      filled,
      error: outOfRange.length ? `Question number(s) ${outOfRange.slice(0, 5).join(', ')} are outside 1–${key.length}.` : null,
    };
  }

  const letters = src.replace(/[\s,;|/]+/g, '').split('');
  const bad = letters.find((c) => !/[a-dA-DxX\-*?]/.test(c));
  if (bad) return { key, filled: 0, error: `Could not read the key: unexpected character "${bad}".` };
  letters.slice(0, key.length).forEach((c, i) => {
    key[i] = /[a-dA-D]/.test(c) ? c.toLowerCase() : null;
  });
  const filled = key.filter(Boolean).length;
  const error = letters.length > key.length ? `Key has ${letters.length} answers but the test has ${key.length} questions.` : null;
  return { key, filled, error };
}

export function keyToText(key) {
  return (key || []).map((k, i) => `${i + 1}-${k || 'x'}`).join('  ');
}

/** Extracts a Google Drive file id from any common share-link shape. */
export function driveFileId(url) {
  const s = String(url || '').trim();
  if (!s) return null;
  let m = s.match(/drive\.google\.com\/(?:file\/d|open\?id=|uc\?(?:export=\w+&)?id=)\/?([\w-]{20,})/);
  if (m) return m[1];
  m = s.match(/[?&]id=([\w-]{20,})/);
  if (m && /google\.com/.test(s)) return m[1];
  m = s.match(/\/d\/([\w-]{20,})/);
  if (m && /google\.com/.test(s)) return m[1];
  return null;
}
export const drivePreviewUrl = (id) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;



/**
 * Answer key from anything an AI (or a person) might give: JSON in several shapes, or the plain
 * "1-b 2-c" / "bcad…" text. Returns { key, filled, error, warnings, maxQ }.
 *  JSON shapes: {"1":"b","2":"c"} · ["b","c",null] · [{"q":1,"answer":"b"}] · {"answers":…}
 *  A dropped / bonus / unreadable answer becomes null (the question is then not counted).
 */
export function parseAnswerKeyAny(text, count) {
  const src = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  if (!/^[[{]/.test(src)) return { ...parseAnswerKey(src, count), warnings: [], maxQ: count };
  let data;
  try { data = JSON.parse(src); } catch (e) {
    return { key: new Array(count).fill(null), filled: 0, error: `That is not valid JSON (${e.message}). Ask the AI to give only the JSON again.`, warnings: [], maxQ: count };
  }
  if (data && !Array.isArray(data) && typeof data === 'object') {
    const inner = data.answers ?? data.key ?? data.answer_key ?? data.data;
    if (inner != null) data = inner;
  }
  const entries = []; // [questionNumber, rawAnswer]
  if (Array.isArray(data)) {
    data.forEach((v, i) => {
      if (v && typeof v === 'object') {
        const q = Number(v.q ?? v.no ?? v.number ?? v.qno ?? v.question ?? v.question_no ?? v.question_number ?? v.id);
        const a = v.answer ?? v.ans ?? v.key ?? v.correct ?? v.option;
        if (Number.isFinite(q)) entries.push([q, a]);
      } else entries.push([i + 1, v]);
    });
  } else if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      const q = Number(String(k).replace(/\D/g, ''));
      if (Number.isFinite(q) && q > 0) entries.push([q, v]);
    }
  }
  if (!entries.length) return { key: new Array(count).fill(null), filled: 0, error: 'No answers found in that JSON.', warnings: [], maxQ: count };
  const maxQ = Math.max(...entries.map(([q]) => q));
  const size = Math.max(count, maxQ);
  const key = new Array(size).fill(null);
  const warnings = []; const unreadable = [];
  for (const [q, a] of entries) {
    if (q < 1) continue;
    const n = normalizeAnswer(a);
    if (n) key[q - 1] = n;
    else if (a != null && String(a).trim() !== '' && !/^(x|-|\*|\?|dropped|drop|none|null)$/i.test(String(a).trim())) unreadable.push(q);
  }
  if (unreadable.length) warnings.push(`Not counted (not a/b/c/d — bonus or unclear): question ${unreadable.slice(0, 12).join(', ')}${unreadable.length > 12 ? '…' : ''}.`);
  return { key, filled: key.filter(Boolean).length, error: null, warnings, maxQ };
}

export const AI_KEY_PROMPT = `Read the answer key I am giving you (a PDF, a photo, or pasted text) and convert it into JSON for an exam portal. Output ONLY one valid JSON object. No explanation, no markdown fences, no text before or after.

Shape: the keys are question numbers as strings, the values are the correct option as one lowercase letter:
{"1":"b","2":"d","3":"a","4":"c"}

RULES
- Options must be "a", "b", "c" or "d". If the key uses 1/2/3/4, A/B/C/D or क/ख/ग/घ, convert: 1=a, 2=b, 3=c, 4=d.
- Include every question number that appears in the key, in order. Do not skip any.
- If a question is marked bonus, dropped, cancelled or has no clear answer, write null for it (example: "57": null).
- If the key lists the same question twice (for example a revised key), use the final / corrected answer.
- If the key has several sets (A, B, C, D), use ONLY the set I name: {SET NAME}. If I did not name one, use the first set and say nothing else.
- Never guess or solve questions yourself. Copy only what is printed in the key.
- Long key? Do all of it in one JSON. Double-check that the count of entries equals the number of questions.`;

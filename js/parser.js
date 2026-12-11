// ─────────────────────────────────────────────────────────────────────────────
//  Pure parsing helpers (no DOM, no Firebase) — unit-tested in tests/.
// ─────────────────────────────────────────────────────────────────────────────

const RE_Q_PREFIX = /^\s*Q(?:ues(?:tion)?)?\s*\.?\s*(\d{1,3})\s*[.):\-–]?\s*(.*)$/i;
const RE_Q_NUM = /^\s*(\d{1,3})\s*[.):]\s+(.*)$/;
const RE_OPT = /^\s*[([]?([a-dA-D])[)\].]\s*(.*)$/;
const RE_INLINE_OPT = /\(([a-dA-D])\)/g;
const RE_ANS = /^\s*(?:ans(?:wer)?|correct(?:\s+(?:answer|option))?|key|उत्तर)\s*[:.\-–=]?\s*[([]?([a-dA-D])[)\]]?(?:\s|$|[.,])/i;
const RE_EXP = /^\s*(?:explanation|solution|exp|expl|व्याख्या|हल)\s*[:.\-–]\s*(.*)$/i;

const letterIndex = (l) => 'abcd'.indexOf(l.toLowerCase());

/**
 * Parses pasted questions into structured items.
 *
 * Accepted shape (flexible):
 *   Q1. Consider the following statements:
 *   1. Statement one
 *   2. Statement two
 *   Which of the above is/are correct?
 *   (a) 1 only   (b) 2 only   (c) Both   (d) Neither      ← inline or one per line
 *   Answer: b                                               ← optional
 *   Explanation: …                                          ← optional, multi-line
 *
 * Numbered lines inside a question stem (UPSC statements) stay in the stem: a
 * numbered line starts a new question only once the current one has options.
 */
export function parseQuestions(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const questions = [];
  let cur = null;
  let mode = 'stem'; // stem | options | explanation

  const start = (firstLine) => {
    cur = { stem: [], options: [null, null, null, null], answer: null, explanation: [], lastOpt: -1 };
    questions.push(cur);
    mode = 'stem';
    if (firstLine && firstLine.trim()) consumeStemLine(firstLine);
  };

  const optionCount = () => (cur ? cur.options.filter((o) => o !== null).length : 0);

  function setOption(idx, value) {
    cur.options[idx] = (value || '').trim();
    cur.lastOpt = idx;
    mode = 'options';
  }

  function consumeInline(line) {
    // "(a) one (b) two (c) three (d) four" — possibly preceded by stem text.
    const marks = [];
    let m;
    RE_INLINE_OPT.lastIndex = 0;
    while ((m = RE_INLINE_OPT.exec(line))) marks.push({ idx: letterIndex(m[1]), at: m.index, end: m.index + m[0].length });
    if (marks.length < 2) return false;
    // letters must be in increasing order to count as an options row
    for (let i = 1; i < marks.length; i++) if (marks[i].idx <= marks[i - 1].idx) return false;
    const before = line.slice(0, marks[0].at).trim();
    if (before) cur.stem.push(before);
    marks.forEach((mk, i) => {
      const val = line.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : line.length);
      setOption(mk.idx, val);
    });
    return true;
  }

  function consumeStemLine(line) {
    if (consumeInline(line)) return;
    cur.stem.push(line.trim());
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      if (cur && mode === 'explanation') cur.explanation.push('');
      continue;
    }

    // Explicit "Q12." always opens a new question.
    const qp = line.match(RE_Q_PREFIX);
    if (qp) { start(qp[2]); continue; }

    if (cur) {
      const ans = line.match(RE_ANS);
      if (ans && (optionCount() >= 2 || mode !== 'stem')) {
        cur.answer = ans[1].toLowerCase();
        const rest = line.slice(ans[0].length).trim();
        const exp = rest.match(/^(?:explanation|solution|exp)\s*[:.\-–]\s*(.*)$/i);
        if (exp) { mode = 'explanation'; if (exp[1]) cur.explanation.push(exp[1]); } else mode = 'after';
        continue;
      }
      const ex = line.match(RE_EXP);
      if (ex) { mode = 'explanation'; if (ex[1]) cur.explanation.push(ex[1]); continue; }
    }

    const qn = line.match(RE_Q_NUM);
    if (qn && (!cur || optionCount() >= 2 || mode === 'explanation' || mode === 'after')) {
      start(qn[2]);
      continue;
    }

    if (!cur) start('');

    if (mode === 'explanation') { cur.explanation.push(line.trim()); continue; }
    if (mode === 'after') { cur.explanation.push(line.trim()); mode = 'explanation'; continue; }

    if (consumeInline(line)) continue;

    const op = line.match(RE_OPT);
    if (op) {
      const idx = letterIndex(op[1]);
      // In the stem, "A." lines are only options if they look like a fresh a/b/c/d run.
      if (mode === 'options' || idx === 0) { setOption(idx, op[2]); continue; }
    }

    if (mode === 'options' && cur.lastOpt >= 0) {
      cur.options[cur.lastOpt] = `${cur.options[cur.lastOpt]} ${line.trim()}`.trim();
      continue;
    }
    cur.stem.push(line.trim());
  }

  const items = [];
  const warnings = [];
  questions.forEach((q) => {
    const text = q.stem.join('\n').trim();
    const options = q.options.map((o) => (o === null ? '' : o));
    const filled = options.filter((o) => o !== '').length;
    if (!text && filled === 0) return; // stray blank block
    const n = items.length + 1;
    if (!text) warnings.push(`Q${n}: question text is empty.`);
    if (filled < 4) warnings.push(`Q${n}: only ${filled} of 4 options found.`);
    if (!q.answer) warnings.push(`Q${n}: no answer given.`);
    items.push({
      text,
      options,
      answer: q.answer,
      explanation: q.explanation.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    });
  });
  return { items, warnings };
}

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

/** Turns items back into the paste format so an existing test can be edited as text. */
export function serializeQuestions(items) {
  return (items || []).map((q, i) => {
    const lines = [`Q${i + 1}. ${q.text || ''}`];
    ['a', 'b', 'c', 'd'].forEach((k, oi) => lines.push(`(${k}) ${q.options?.[oi] || ''}`));
    if (q.answer) lines.push(`Answer: ${q.answer}`);
    if (q.explanation) lines.push(`Explanation: ${q.explanation}`);
    return lines.join('\n');
  }).join('\n\n');
}

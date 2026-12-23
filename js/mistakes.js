// ─────────────────────────────────────────────────────────────────────────────
//  Mistake notebook: which questions are in it and when each one returns.
//  A wrong answer comes back after 1 day, then 7, then 21. Three right answers
//  in a row clear it; a wrong one sends it back to the start. No DOM in here.
// ─────────────────────────────────────────────────────────────────────────────
import { addDays, indiaDay } from './looks.js';

export const GAPS = [1, 7, 21];
export const CLEARED = GAPS.length;

/** Wrong answers of one test as notebook entries. */
export function collectMistakes({ exam, questions, solutions, attempt }) {
  if (!attempt || !solutions || solutions.hidden) return [];
  const key = solutions.answers || [];
  return questions.flatMap((q, i) => {
    const mine = attempt.answers?.[i] ?? null;
    if (!key[i] || !mine || mine === key[i]) return [];
    return [{
      id: `${exam.id}_${i}`, examTitle: exam.title, no: i + 1, q, answer: key[i], mine,
      exp: solutions.explanations?.[i] || '', expHi: solutions.explanationsHi?.[i] || '',
      section: q.section || 'General', firstDue: addDays(indiaDay(attempt.submittedAt || attempt.startedAt || exam.endAt), GAPS[0]),
    }];
  });
}

/** saved = { s: right answers in a row, d: next day, t: changed at } or undefined for a new entry. */
export const stateOf = (entry, saved) => (saved ? { s: saved.s, d: saved.d } : { s: 0, d: entry.firstDue });
export const isDue = (st, today) => st.s < CLEARED && st.d <= today;

export function afterAnswer(st, right, today) {
  if (!right) return { s: 0, d: addDays(today, GAPS[0]) };
  const s = st.s + 1;
  return s >= CLEARED ? { s: CLEARED, d: '' } : { s, d: addDays(today, GAPS[s]) };
}

/** Progress from this device and from the server; for each question the newer one wins. */
export function mergeProgress(a, b) {
  const out = { ...(a || {}) };
  Object.entries(b || {}).forEach(([id, v]) => { if (!out[id] || (v.t || 0) > (out[id].t || 0)) out[id] = v; });
  return out;
}

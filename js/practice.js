// ─────────────────────────────────────────────────────────────────────────────
//  Practice runs of a test whose result is out. They live only on the student's
//  device: nothing is sent, so the real score and rank never change.
// ─────────────────────────────────────────────────────────────────────────────
import { readJSON, writeJSON, store, now } from './util.js';

const KEEP = 10; // runs remembered per test
const runKey = (examId, uid) => `portal.prac.${examId}.${uid}`;
const doneKey = (examId, uid) => `portal.pracdone.${examId}.${uid}`;

/** The unfinished run, or null. */
export function openRun(examId, uid) {
  const r = readJSON(runKey(examId, uid));
  return r && r.startedAt ? r : null;
}
export const saveRun = (examId, uid, run) => writeJSON(runKey(examId, uid), run);
export const runTimeLeft = (run, durationMin) => run.startedAt + durationMin * 60_000 - now();

/** Finished runs, newest first: [{ at, answers }]. */
export function practiceRuns(examId, uid) {
  const list = readJSON(doneKey(examId, uid), []);
  return Array.isArray(list) ? list : [];
}
export function finishRun(examId, uid, answers) {
  writeJSON(doneKey(examId, uid), [{ at: now(), answers: { ...answers } }, ...practiceRuns(examId, uid)].slice(0, KEEP));
  store.removeItem(runKey(examId, uid));
}

// ─────────────────────────────────────────────────────────────────────────────
//  Data access layer. Views never call Firestore directly.
//
//  users/{uid}                         profile + approval status
//  users/{uid}/study/mistakes          revision progress of the mistake notebook
//  settings/site                       theme of the UPSC home screen
//  exams/{examId}                      test settings, schedule, who can see it
//  exams/{examId}/content/questions    online questions (no answers)
//  exams/{examId}/content/paper        PDF info (upload or Drive link)
//  exams/{examId}/content/chunk_N      uploaded PDF bytes, in pieces
//  exams/{examId}/private/key          answer key + explanations (admin only)
//  exams/{examId}/review/solutions     key copy, readable after results publish
//  exams/{examId}/review/leaderboard   ranked scores, readable after publish
//  exams/{examId}/attempts/{uid}       a student's answers
//  exams/{examId}/lobby/{uid}          last sign of life in the waiting room
// ─────────────────────────────────────────────────────────────────────────────
import {
  db, doc, collection, getDoc, getDocs, getDocFromServer, getCountFromServer, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, serverTimestamp, deleteField, arrayUnion, Timestamp, Bytes,
} from './firebase.js';
import { PDF_CHUNK_BYTES, ADMIN_EMAILS } from './config.js';
import { toMillis, now, logError, capName } from './util.js';
import { normTags, hasTag, renameTag, withoutTag } from './tags.js';

const userRef = (uid) => doc(db, 'users', uid);
const examRef = (id) => doc(db, 'exams', id);
const contentRef = (id, name) => doc(db, 'exams', id, 'content', name);
const keyRef = (id) => doc(db, 'exams', id, 'private', 'key');
const reviewRef = (id, name) => doc(db, 'exams', id, 'review', name);
const lobbyRef = (id, uid) => doc(db, 'exams', id, 'lobby', uid);
const attemptRef = (id, uid) => doc(db, 'exams', id, 'attempts', uid);

export const isAdminEmail = (email) => !!email && ADMIN_EMAILS.includes(String(email).toLowerCase());

// ── normalisers (Firestore → plain JS with millisecond times) ───────────────
function normUser(snap) {
  const d = snap.data() || {};
  return {
    id: snap.id,
    uid: snap.id,
    name: capName(d.name) || 'Unnamed',
    email: d.email || '',
    photoURL: d.photoURL || '',
    status: d.status || 'pending',
    tags: normTags(Array.isArray(d.tags) ? d.tags : [d.group]), // older profiles only have `group`
    mistakes: d.mistakes === true, // mistake notebook allowed by the admin
    provider: d.provider || '',
    createdAt: toMillis(d.createdAt),
    lastSeenAt: toMillis(d.lastSeenAt),
    approvedAt: toMillis(d.approvedAt),
  };
}

export function normExam(snap) {
  const d = snap.data() || {};
  return {
    id: snap.id,
    title: d.title || 'Untitled test',
    description: d.description || '',
    instructions: d.instructions || '',
    mode: d.mode === 'omr' ? 'omr' : 'cbt',
    paperSource: d.paperSource || (d.mode === 'omr' ? 'upload' : 'questions'),
    status: d.status || 'draft',
    startAt: toMillis(d.startAt),
    endAt: toMillis(d.endAt),
    durationMin: Number(d.durationMin) || 0,
    questionCount: Number(d.questionCount) || 0,
    marksCorrect: Number(d.marksCorrect ?? 2),
    marksWrong: Number(d.marksWrong ?? 0),
    allowedUids: Array.isArray(d.allowedUids) ? d.allowedUids : [],
    visibleTo: Array.isArray(d.visibleTo) ? d.visibleTo : [],
    autoTags: normTags(Array.isArray(d.autoTags) ? d.autoTags : []), // students with these tags get the test, also later ones
    autoExclude: Array.isArray(d.autoExclude) ? d.autoExclude : [], // tagged students the admin unticked
    resultsPublished: !!d.resultsPublished,
    showSolutions: d.showSolutions !== false,
    hasKey: !!d.hasKey,
    hasEn: d.hasEn !== false,
    hasHi: !!d.hasHi,
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

function normAttempt(snap) {
  if (!snap.exists()) return null;
  const d = snap.data() || {};
  return {
    uid: snap.id,
    name: capName(d.name),
    answers: d.answers || {},
    marked: Array.isArray(d.marked) ? d.marked : [],
    visited: Array.isArray(d.visited) ? d.visited : [],
    status: d.status || 'in_progress',
    startedAt: toMillis(d.startedAt),
    updatedAt: toMillis(d.updatedAt),
    submittedAt: toMillis(d.submittedAt),
    tabSwitches: Number(d.tabSwitches) || 0,
    autoSubmitted: !!d.autoSubmitted,
  };
}

/** Phase of an exam right now: draft | upcoming | live | ended. */
export function examPhase(exam, t = now()) {
  if (!exam || exam.status !== 'published') return 'draft';
  if (exam.startAt == null || exam.endAt == null) return 'draft';
  if (t < exam.startAt) return 'upcoming';
  if (t < exam.endAt) return 'live';
  return 'ended';
}

/** The moment a particular attempt must stop (window close or personal duration, whichever is first). */
export function attemptDeadline(exam, attempt) {
  if (!exam) return null;
  const personal = attempt?.startedAt != null ? attempt.startedAt + exam.durationMin * 60_000 : Infinity;
  return Math.min(exam.endAt ?? Infinity, personal);
}

// ── users ────────────────────────────────────────────────────────────────────
export async function ensureUserProfile(user, preferredName) {
  const ref = userRef(user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return normUser(snap);
  const admin = isAdminEmail(user.email);
  const name = (preferredName || user.displayName || (user.email || '').split('@')[0] || 'Student').trim().slice(0, 80);
  await setDoc(ref, {
    uid: user.uid,
    name,
    email: user.email || '',
    photoURL: user.photoURL || '',
    status: admin ? 'approved' : 'pending',
    group: '',
    provider: user.providerData?.[0]?.providerId || 'password',
    createdAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  });
  return normUser(await getDoc(ref));
}

/**
 * Writes a server timestamp and reads it back to learn how far the device
 * clock is from the server. Returns the offset in ms (server − device).
 */
export async function measureClockOffset(uid) {
  const t0 = Date.now();
  await updateDoc(userRef(uid), { lastSeenAt: serverTimestamp() });
  const snap = await getDocFromServer(userRef(uid));
  const t1 = Date.now();
  const server = toMillis(snap.data()?.lastSeenAt);
  if (server == null) return 0;
  const offset = server - (t0 + t1) / 2;
  // ignore tiny drifts; a few hundred ms is just network noise
  return Math.abs(offset) < 1500 ? 0 : offset;
}

export function watchUser(uid, cb, onErr) {
  return onSnapshot(userRef(uid), (s) => cb(s.exists() ? normUser(s) : null), (e) => { logError('watchUser', e); onErr?.(e); });
}

export function watchAllUsers(cb, onErr) {
  return onSnapshot(collection(db, 'users'), (qs) => {
    cb(qs.docs.map(normUser).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
  }, (e) => { logError('watchAllUsers', e); onErr?.(e); });
}

export const updateMyName = (uid, name) => updateDoc(userRef(uid), { name: name.trim().slice(0, 80) });

export function adminUpdateUser(uid, patch) {
  const p = { ...patch };
  if (p.status === 'approved') p.approvedAt = serverTimestamp();
  return updateDoc(userRef(uid), p);
}
export const adminDeleteUser = (uid) => deleteDoc(userRef(uid));

// ── exams ────────────────────────────────────────────────────────────────────
export function watchAllExams(cb, onErr) {
  return onSnapshot(collection(db, 'exams'), (qs) => {
    cb(qs.docs.map(normExam).sort((a, b) => (b.startAt || b.createdAt || 0) - (a.startAt || a.createdAt || 0)));
  }, (e) => { logError('watchAllExams', e); onErr?.(e); });
}

export function watchMyExams(uid, cb, onErr) {
  const q = query(collection(db, 'exams'), where('visibleTo', 'array-contains', uid));
  return onSnapshot(q, (qs) => cb(qs.docs.map(normExam)), (e) => { logError('watchMyExams', e); onErr?.(e); });
}

export async function getMyExams(uid) {
  const qs = await getDocs(query(collection(db, 'exams'), where('visibleTo', 'array-contains', uid)));
  return qs.docs.map(normExam);
}

export function watchExam(id, cb, onErr) {
  return onSnapshot(examRef(id), (s) => cb(s.exists() ? normExam(s) : null), (e) => {
    if (e?.code !== 'permission-denied') logError('watchExam', e); // not assigned → handled by the view
    onErr?.(e);
  });
}

export async function getExam(id) {
  const s = await getDoc(examRef(id));
  return s.exists() ? normExam(s) : null;
}

export const newExamId = () => doc(collection(db, 'exams')).id;

/** Creates or replaces exam settings. Times are ms; stored as Timestamps. */
export async function saveExamDoc(id, data, isNew) {
  const payload = {
    title: data.title,
    description: data.description || '',
    instructions: data.instructions || '',
    mode: data.mode,
    paperSource: data.paperSource,
    status: data.status,
    startAt: Timestamp.fromMillis(data.startAt),
    endAt: Timestamp.fromMillis(data.endAt),
    durationMin: Math.round(data.durationMin),
    questionCount: Math.round(data.questionCount),
    marksCorrect: Number(data.marksCorrect),
    marksWrong: Number(data.marksWrong),
    allowedUids: data.allowedUids,
    visibleTo: data.status === 'published' ? data.allowedUids : [],
    autoTags: data.autoTags || [],
    autoExclude: data.autoExclude || [],
    showSolutions: data.showSolutions !== false,
    hasKey: !!data.hasKey,
    hasEn: data.hasEn !== false,
    hasHi: !!data.hasHi,
    updatedAt: serverTimestamp(),
  };
  if (isNew) {
    payload.createdAt = serverTimestamp();
    payload.resultsPublished = false;
  }
  await setDoc(examRef(id), payload, { merge: true });
}

export function setExamPublished(exam, published) {
  return updateDoc(examRef(exam.id), {
    status: published ? 'published' : 'draft',
    visibleTo: published ? exam.allowedUids : [],
    updatedAt: serverTimestamp(),
  });
}

/** Adds students to a test without touching the others (safe against parallel edits). */
export function addToExam(exam, uids) {
  const patch = { allowedUids: arrayUnion(...uids), updatedAt: serverTimestamp() };
  if (exam.status === 'published') patch.visibleTo = arrayUnion(...uids);
  return updateDoc(examRef(exam.id), patch);
}

/** Keeps tests that follow a tag in step when the tag is renamed (`to`) or deleted (`to` empty). */
export async function retagExams(from, to) {
  const qs = await getDocs(collection(db, 'exams'));
  const hit = qs.docs.map(normExam).filter((e) => hasTag(e.autoTags, from));
  await Promise.all(hit.map((e) => updateDoc(examRef(e.id), { autoTags: to ? renameTag(e.autoTags, from, to) : withoutTag(e.autoTags, from) })));
}

/** Adds minutes to everyone's time (window end and personal duration). */
export function extendExam(exam, minutes) {
  return updateDoc(examRef(exam.id), {
    endAt: Timestamp.fromMillis(exam.endAt + minutes * 60_000),
    durationMin: exam.durationMin + minutes,
    updatedAt: serverTimestamp(),
  });
}

export function endExamNow(exam) {
  const t = Math.max(now(), (exam.startAt || 0) + 1000);
  return updateDoc(examRef(exam.id), { endAt: Timestamp.fromMillis(t), updatedAt: serverTimestamp() });
}

// ── paper content ────────────────────────────────────────────────────────────
export async function saveQuestions(examId, items) {
  await setDoc(contentRef(examId, 'questions'), {
    items: items.map((q) => ({
      text: q.text,
      options: q.options.slice(0, 4),
      textHi: q.textHi || '',
      optionsHi: (q.optionsHi || ['', '', '', '']).slice(0, 4),
      section: q.section || '',
    })),
    updatedAt: serverTimestamp(),
  });
}

export async function getQuestions(examId) {
  const s = await getDoc(contentRef(examId, 'questions'));
  return s.exists() ? (s.data().items || []) : [];
}

export async function saveKey(examId, answers, explanations, explanationsHi) {
  await setDoc(keyRef(examId), {
    answers: answers.map((a) => a || null),
    explanations: (explanations || []).map((e) => e || ''),
    explanationsHi: (explanationsHi || []).map((e) => e || ''),
    updatedAt: serverTimestamp(),
  });
}

export async function getKey(examId) {
  const s = await getDoc(keyRef(examId));
  if (!s.exists()) return { answers: [], explanations: [], explanationsHi: [] };
  const d = s.data();
  return { answers: d.answers || [], explanations: d.explanations || [], explanationsHi: d.explanationsHi || [] };
}

export async function getPaperMeta(examId) {
  const s = await getDoc(contentRef(examId, 'paper'));
  return s.exists() ? s.data() : null;
}

async function deleteChunks(examId, count) {
  for (let i = 0; i < count; i++) {
    try { await deleteDoc(contentRef(examId, `chunk_${i}`)); } catch (e) { logError('deleteChunk', e); }
  }
}

/** Uploads a PDF in ≤900 KB pieces. onProgress(0..1). */
export async function uploadPaper(examId, file, onProgress) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const old = await getPaperMeta(examId);
  const chunks = Math.ceil(buf.length / PDF_CHUNK_BYTES);
  for (let i = 0; i < chunks; i++) {
    const part = buf.subarray(i * PDF_CHUNK_BYTES, Math.min(buf.length, (i + 1) * PDF_CHUNK_BYTES));
    await setDoc(contentRef(examId, `chunk_${i}`), { data: Bytes.fromUint8Array(part), i });
    onProgress?.((i + 1) / chunks);
  }
  await setDoc(contentRef(examId, 'paper'), {
    source: 'upload', fileName: file.name.slice(0, 200), size: buf.length, chunks, driveId: null, updatedAt: serverTimestamp(),
  });
  if (old?.chunks > chunks) {
    for (let i = chunks; i < old.chunks; i++) {
      try { await deleteDoc(contentRef(examId, `chunk_${i}`)); } catch (e) { logError('deleteChunk', e); }
    }
  }
}

export async function setDrivePaper(examId, driveId) {
  const old = await getPaperMeta(examId);
  await setDoc(contentRef(examId, 'paper'), {
    source: 'drive', driveId, fileName: '', size: 0, chunks: 0, updatedAt: serverTimestamp(),
  });
  if (old?.chunks) await deleteChunks(examId, old.chunks);
}

/** Downloads uploaded PDF bytes. onProgress(0..1). */
export async function loadPaperBytes(examId, meta, onProgress) {
  const out = new Uint8Array(meta.size);
  let off = 0;
  for (let i = 0; i < meta.chunks; i++) {
    const s = await getDoc(contentRef(examId, `chunk_${i}`));
    if (!s.exists()) throw new Error('The question paper file is incomplete. Ask the admin to upload it again.');
    const part = s.data().data.toUint8Array();
    out.set(part, off);
    off += part.length;
    onProgress?.((i + 1) / meta.chunks);
  }
  return out;
}

// ── attempts ─────────────────────────────────────────────────────────────────
export async function getAttempt(examId, uid) {
  return normAttempt(await getDoc(attemptRef(examId, uid)));
}

export function watchAttempt(examId, uid, cb, onErr) {
  return onSnapshot(attemptRef(examId, uid), (s) => cb(normAttempt(s)), (e) => { logError('watchAttempt', e); onErr?.(e); });
}

export function watchAttempts(examId, cb, onErr) {
  return onSnapshot(collection(db, 'exams', examId, 'attempts'), (qs) => {
    cb(qs.docs.map(normAttempt).filter(Boolean));
  }, (e) => { logError('watchAttempts', e); onErr?.(e); });
}

export async function startAttempt(examId, uid, name) {
  await setDoc(attemptRef(examId, uid), {
    uid,
    name: String(name || '').slice(0, 80),
    answers: {},
    marked: [],
    visited: [0],
    status: 'in_progress',
    startedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    tabSwitches: 0,
  });
  return getAttempt(examId, uid);
}

/** `patch` = { questionIndex: 'a' | null } — only the questions that changed. Written as field paths so two
 *  devices never overwrite each other's answers. */
function answerFields(patch) {
  const out = {};
  Object.keys(patch || {}).forEach((k) => { out[`answers.${k}`] = patch[k] == null ? deleteField() : patch[k]; });
  return out;
}

export function saveAttemptProgress(examId, uid, state, patch) {
  return updateDoc(attemptRef(examId, uid), {
    ...answerFields(patch),
    marked: state.marked,
    visited: state.visited,
    tabSwitches: state.tabSwitches,
    updatedAt: serverTimestamp(),
  });
}

export function submitAttempt(examId, uid, state, auto = false, patch = {}) {
  return updateDoc(attemptRef(examId, uid), {
    ...answerFields(patch),
    marked: state.marked,
    visited: state.visited,
    tabSwitches: state.tabSwitches,
    status: 'submitted',
    autoSubmitted: !!auto,
    submittedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export const adminResetAttempt = (examId, uid) => deleteDoc(attemptRef(examId, uid));
export const adminForceSubmit = (examId, uid) => updateDoc(attemptRef(examId, uid), {
  status: 'submitted', autoSubmitted: true, submittedAt: serverTimestamp(), updatedAt: serverTimestamp(),
});

// ── results ──────────────────────────────────────────────────────────────────
export async function publishResults(exam, rows, key) {
  await setDoc(reviewRef(exam.id, 'leaderboard'), {
    rows: rows.map((r) => ({
      uid: r.uid, name: r.name, score: r.score, correct: r.correct, wrong: r.wrong,
      unattempted: r.unattempted, rank: r.rank,
    })),
    maxScore: rows[0]?.maxScore ?? 0,
    total: rows.length,
    generatedAt: serverTimestamp(),
  });
  await setDoc(reviewRef(exam.id, 'solutions'), exam.showSolutions
    ? {
      answers: key.answers.map((a) => a || null),
      explanations: key.explanations.map((e) => e || ''),
      explanationsHi: (key.explanationsHi || []).map((e) => e || ''),
      hidden: false,
    }
    : { answers: [], explanations: [], explanationsHi: [], hidden: true });
  await updateDoc(examRef(exam.id), { resultsPublished: true, updatedAt: serverTimestamp() });
}

export const unpublishResults = (exam) => updateDoc(examRef(exam.id), { resultsPublished: false, updatedAt: serverTimestamp() });

export async function getReview(examId) {
  const [lb, sol] = await Promise.all([getDoc(reviewRef(examId, 'leaderboard')), getDoc(reviewRef(examId, 'solutions'))]);
  return {
    leaderboard: lb.exists() ? { ...lb.data(), rows: (lb.data().rows || []).map((r) => ({ ...r, name: capName(r.name) })) } : { rows: [], maxScore: 0, total: 0 },
    solutions: sol.exists() ? sol.data() : { answers: [], explanations: [], explanationsHi: [], hidden: true },
  };
}

// ── mistake notebook progress ────────────────────────────────────────────────
const notebookRef = (uid) => doc(db, 'users', uid, 'study', 'mistakes');

export async function getNotebook(uid) {
  const s = await getDoc(notebookRef(uid));
  return s.exists() ? (s.data().items || {}) : null;
}
export const createNotebook = (uid, items) => setDoc(notebookRef(uid), { items, updatedAt: serverTimestamp() });
export const saveNotebookItem = (uid, id, state) => updateDoc(notebookRef(uid), { [`items.${id}`]: state, updatedAt: serverTimestamp() });

// ── site settings ────────────────────────────────────────────────────────────
const settingsRef = () => doc(db, 'settings', 'site');
export const watchSettings = (cb, onErr) => onSnapshot(settingsRef(), (s) => cb(s.data() || {}), (e) => { logError('settings', e); onErr?.(e); });
export const saveSettings = (patch) => setDoc(settingsRef(), { ...patch, updatedAt: serverTimestamp() }, { merge: true });

// ── deletion ─────────────────────────────────────────────────────────────────
// ── waiting room: who has it open right now ──────────────────────────────────
// Kept cheap for the free plan: one write a minute per student, and a count query instead of a live list.
export const LOBBY_BEAT_MS = 60_000;
export const LOBBY_POLL_MS = 30_000;
const LOBBY_FRESH_MS = 95_000; // no sign for this long = gone

export const lobbyEnter = (examId, uid) => setDoc(lobbyRef(examId, uid), { at: serverTimestamp() });
export const lobbyLeave = (examId, uid) => deleteDoc(lobbyRef(examId, uid));
export async function lobbyCount(examId) {
  const s = await getCountFromServer(query(collection(db, 'exams', examId, 'lobby'), where('at', '>', Timestamp.fromMillis(now() - LOBBY_FRESH_MS))));
  return s.data().count;
}

export async function deleteExamDeep(exam) {
  const meta = await getPaperMeta(exam.id).catch(() => null);
  const attempts = await getDocs(collection(db, 'exams', exam.id, 'attempts'));
  for (const d of attempts.docs) await deleteDoc(d.ref);
  try {
    const lobby = await getDocs(collection(db, 'exams', exam.id, 'lobby'));
    for (const d of lobby.docs) await deleteDoc(d.ref);
  } catch (e) { logError('deleteLobby', e); } // older rules: nothing was written there
  if (meta?.chunks) await deleteChunks(exam.id, meta.chunks);
  for (const name of ['questions', 'paper']) await deleteDoc(contentRef(exam.id, name)).catch(() => {});
  await deleteDoc(keyRef(exam.id)).catch(() => {});
  for (const name of ['leaderboard', 'solutions']) await deleteDoc(reviewRef(exam.id, name)).catch(() => {});
  await deleteDoc(examRef(exam.id));
}

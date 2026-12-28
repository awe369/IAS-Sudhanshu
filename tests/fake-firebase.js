// In-memory stand-in for js/firebase.js used by the browser tests (tests/e2e.py).
// Data lives in localStorage so several pages of one browser context share it,
// like several devices sharing one Firestore. A few security rules that the
// app's flows depend on are imitated so their error paths get exercised too.

const LS_DB = '__fake_db';
const LS_AUTH = '__fake_auth';
const LS_ACCOUNTS = '__fake_accounts';
const ADMIN = 'hc80520@gmail.com';
const GRACE = 2 * 60 * 1000;

// ── values ───────────────────────────────────────────────────────────────────
export class Timestamp {
  constructor(ms) { this._ms = ms; this.seconds = Math.floor(ms / 1000); this.nanoseconds = (ms % 1000) * 1e6; }
  static fromMillis(ms) { return new Timestamp(ms); }
  static now() { return new Timestamp(Date.now()); }
  toMillis() { return this._ms; }
  toDate() { return new Date(this._ms); }
}
export class Bytes {
  constructor(u8) { this._u8 = u8; }
  static fromUint8Array(u8) { return new Bytes(new Uint8Array(u8)); }
  toUint8Array() { return this._u8; }
}
const ST = { __serverTimestamp: true };
export const serverTimestamp = () => ST;
const DEL = { __deleteField: true };
export const deleteField = () => DEL;
export const arrayUnion = (...items) => ({ __union: items });

function encode(v) {
  if (v instanceof Timestamp) return { __ts: v.toMillis() };
  if (v instanceof Bytes) {
    let s = '';
    v._u8.forEach((b) => { s += String.fromCharCode(b); });
    return { __b64: btoa(s) };
  }
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = encode(v[k]); }); return o; }
  return v;
}
function decode(v) {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    if ('__ts' in v) return new Timestamp(v.__ts);
    if ('__b64' in v) { const s = atob(v.__b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Bytes(u); }
    const o = {}; Object.keys(v).forEach((k) => { o[k] = decode(v[k]); }); return o;
  }
  return v;
}
function resolveServer(v, t) {
  if (v === ST) return new Timestamp(t);
  if (Array.isArray(v)) return v.map((x) => resolveServer(x, t));
  if (v && typeof v === 'object' && !(v instanceof Timestamp) && !(v instanceof Bytes)) {
    const o = {}; Object.keys(v).forEach((k) => { o[k] = resolveServer(v[k], t); }); return o;
  }
  return v;
}

// ── store ────────────────────────────────────────────────────────────────────
let data = {};
const load = () => { try { data = JSON.parse(localStorage.getItem(LS_DB) || '{}'); } catch { data = {}; } };
const persist = () => localStorage.setItem(LS_DB, JSON.stringify(data));
load();
const getRaw = (path) => (data[path] ? decode(data[path]) : null);

const listeners = new Set();
function notify() { listeners.forEach((l) => { try { l(); } catch (e) { console.error(e); } }); }
window.addEventListener('storage', (e) => { if (e.key === LS_DB) { load(); notify(); } if (e.key === LS_AUTH) fireAuth(); });

const err = (code, msg) => Object.assign(new Error(msg || code), { code });
const delay = () => new Promise((r) => setTimeout(r, 15));

// ── refs ─────────────────────────────────────────────────────────────────────
export const db = { __fake: true };
let autoId = 0;
const newId = () => `id${Date.now().toString(36)}${(autoId++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function collection(_db, ...segs) {
  const path = segs.join('/');
  return { type: 'col', path, id: segs[segs.length - 1] };
}
export function doc(base, ...segs) {
  if (base && base.type === 'col') { const id = segs[0] || newId(); return mkDoc(`${base.path}/${id}`); }
  return mkDoc(segs.join('/'));
}
function mkDoc(path) {
  const parts = path.split('/');
  return { type: 'doc', path, id: parts[parts.length - 1], parentPath: parts.slice(0, -1).join('/') };
}
export const where = (field, op, value) => ({ field, op, value });
export const query = (col, ...wheres) => ({ type: 'query', path: col.path, wheres });

function snap(ref) {
  const d = getRaw(ref.path);
  return { id: ref.id, ref, exists: () => d !== null, data: () => (d === null ? undefined : d) };
}
function childrenOf(colPath) {
  const depth = colPath.split('/').length + 1;
  return Object.keys(data).filter((p) => p.startsWith(`${colPath}/`) && p.split('/').length === depth).map(mkDoc);
}
function matches(d, w) {
  const v = d?.[w.field];
  if (w.op === '==') return v === w.value;
  if (w.op === '>') return v?.toMillis?.() > w.value.toMillis();
  if (w.op === 'array-contains') return Array.isArray(v) && v.includes(w.value);
  return false;
}

// ── rule imitation ───────────────────────────────────────────────────────────
const me = () => currentUser;
const isAdmin = () => me()?.email === ADMIN;
const approved = () => isAdmin() || getRaw(`users/${me()?.uid}`)?.status === 'approved';
function check(op, path, next) {
  const u = me();
  if (!u) throw err('permission-denied');
  const p = path.split('/');
  if (p[0] === 'users' && p[2] === 'study') {
    if (isAdmin()) return;
    if (p[1] !== u.uid || getRaw(`users/${u.uid}`)?.mistakes !== true) throw err('permission-denied');
    return;
  }
  if (p[0] === 'users') {
    if (op === 'read' && !isAdmin() && p[1] !== u.uid) throw err('permission-denied');
    if (op === 'list' && !isAdmin()) throw err('permission-denied');
    if (op === 'write' && !isAdmin()) {
      if (p[1] !== u.uid) throw err('permission-denied');
      const cur = getRaw(path);
      if (!cur && next?.status !== 'pending') throw err('permission-denied');
      if (cur && next && (next.status !== cur.status || next.group !== cur.group || next.mistakes !== cur.mistakes || JSON.stringify(next.tags) !== JSON.stringify(cur.tags))) throw err('permission-denied');
    }
    return;
  }
  if (p[0] === 'settings') { if (op === 'write' ? !isAdmin() : !approved()) throw err('permission-denied'); return; }
  if (p[0] === 'exams') {
    const exam = getRaw(`exams/${p[1]}`);
    const sees = exam && approved() && (exam.visibleTo || []).includes(u.uid);
    if (isAdmin()) return;
    if (p.length === 2) { if (op !== 'read' || !sees) throw err('permission-denied'); return; }
    const sub = p[2];
    if (sub === 'private') throw err('permission-denied');
    if (sub === 'content') {
      if (op !== 'read' || !sees || Date.now() < exam.startAt.toMillis() || !getRaw(`exams/${p[1]}/attempts/${u.uid}`)) throw err('permission-denied');
      return;
    }
    if (sub === 'review') { if (op !== 'read' || !sees || !exam.resultsPublished) throw err('permission-denied'); return; }
    if (sub === 'lobby') {
      if (!sees) throw err('permission-denied');
      if (op === 'write' && (p[3] !== u.uid || (next && Date.now() >= exam.startAt.toMillis()))) throw err('permission-denied');
      return;
    }
    if (sub === 'attempts') {
      if (p[3] !== u.uid) throw err('permission-denied');
      if (op === 'read') return;
      if (!sees) throw err('permission-denied');
      const cur = getRaw(path);
      const t = Date.now();
      if (!cur) { if (t < exam.startAt.toMillis() || t >= exam.endAt.toMillis()) throw err('permission-denied'); return; }
      if (cur.status !== 'in_progress') throw err('permission-denied');
      if (t >= exam.endAt.toMillis() + GRACE) throw err('permission-denied');
      if (t >= cur.startedAt.toMillis() + exam.durationMin * 60000 + GRACE) throw err('permission-denied');
      return;
    }
  }
  throw err('permission-denied');
}

// ── reads / writes ───────────────────────────────────────────────────────────
export async function getDoc(ref) { await delay(); check('read', ref.path); return snap(ref); }
export const getDocFromServer = getDoc;
export async function getDocs(q) {
  await delay();
  if (q.type !== 'query') check('list', `${q.path}/x`);
  let refs = childrenOf(q.path);
  if (q.wheres) refs = refs.filter((r) => q.wheres.every((w) => matches(getRaw(r.path), w)));
  return { docs: refs.map(snap), size: refs.length };
}
export async function getCountFromServer(q) {
  await delay();
  check('list', `${q.path}/x`);
  const n = childrenOf(q.path).filter((r) => q.wheres.every((w) => matches(getRaw(r.path), w))).length;
  return { data: () => ({ count: n }) };
}
export async function setDoc(ref, value, opts) {
  await delay();
  const t = Date.now();
  const resolved = resolveServer(value, t);
  const next = opts?.merge ? { ...(getRaw(ref.path) || {}), ...resolved } : resolved;
  check('write', ref.path, next);
  data[ref.path] = encode(next);
  persist(); notify();
}
export async function updateDoc(ref, patch) {
  await delay();
  const cur = getRaw(ref.path);
  if (!cur) throw err('not-found');
  const next = { ...cur };
  const resolved = resolveServer(patch, Date.now());
  Object.keys(resolved).forEach((k) => {
    if (resolved[k]?.__union) { next[k] = [...new Set([...(cur[k] || []), ...resolved[k].__union])]; return; }
    if (!k.includes('.')) { next[k] = resolved[k]; return; }
    const [top, ...rest] = k.split('.');
    const sub = rest.join('.');
    next[top] = { ...(next[top] || {}) };
    if (resolved[k] && resolved[k].__deleteField) delete next[top][sub]; else next[top][sub] = resolved[k];
  });
  check('write', ref.path, next);
  data[ref.path] = encode(next);
  persist(); notify();
}
export async function deleteDoc(ref) {
  await delay();
  check('write', ref.path, null);
  delete data[ref.path];
  persist(); notify();
}

export function onSnapshot(target, cb, onErr) {
  let last;
  let active = true;
  const run = () => {
    if (!active) return;
    try {
      let out;
      if (target.type === 'doc') { check('read', target.path); out = snap(target); }
      else {
        if (target.type !== 'query') check('list', `${target.path}/x`);
        let refs = childrenOf(target.path);
        if (target.wheres) refs = refs.filter((r) => target.wheres.every((w) => matches(getRaw(r.path), w)));
        out = { docs: refs.map(snap), size: refs.length };
      }
      const sig = JSON.stringify(target.type === 'doc' ? data[target.path] ?? null : out.docs.map((d) => [d.id, data[d.ref.path]]));
      if (sig === last) return;
      last = sig;
      cb(out);
    } catch (e) {
      onErr?.(e);
    }
  };
  setTimeout(run, 10);
  listeners.add(run);
  return () => { active = false; listeners.delete(run); };
}

// ── auth ─────────────────────────────────────────────────────────────────────
export const app = {};
let currentUser = null;
const authListeners = new Set();
export const auth = { get currentUser() { return currentUser; } };

function userFrom(rec) {
  if (!rec) return null;
  return {
    uid: rec.uid, email: rec.email, displayName: rec.name || null, photoURL: rec.photoURL || null,
    emailVerified: true, providerData: [{ providerId: rec.provider || 'password' }],
  };
}
function fireAuth() {
  const rec = JSON.parse(localStorage.getItem(LS_AUTH) || 'null');
  const nextUid = rec?.uid || null;
  if ((currentUser?.uid || null) === nextUid && currentUser) return;
  currentUser = userFrom(rec);
  authListeners.forEach((l) => l(currentUser));
}
currentUser = userFrom(JSON.parse(localStorage.getItem(LS_AUTH) || 'null'));

export function onAuthStateChanged(_a, cb) {
  authListeners.add(cb);
  setTimeout(() => cb(currentUser), 20);
  return () => authListeners.delete(cb);
}
function setAuth(rec) {
  localStorage.setItem(LS_AUTH, JSON.stringify(rec));
  currentUser = userFrom(rec);
  authListeners.forEach((l) => l(currentUser));
}
const uidFor = (email) => `u_${email.replace(/[^a-z0-9]/gi, '_')}`;
const accounts = () => JSON.parse(localStorage.getItem(LS_ACCOUNTS) || '{}');

export class GoogleAuthProvider { setCustomParameters() {} }
export async function signInWithPopup() {
  await delay();
  const g = JSON.parse(localStorage.getItem('__fake_google') || 'null');
  if (!g) throw err('auth/popup-closed-by-user');
  setAuth({ uid: uidFor(g.email), email: g.email, name: g.name, provider: 'google.com' });
  return { user: currentUser };
}
export async function signInWithEmailAndPassword(_a, email, pass) {
  await delay();
  const acc = accounts()[email];
  if (!acc || acc.pass !== pass) throw err('auth/invalid-credential');
  setAuth({ uid: acc.uid, email, name: acc.name });
  return { user: currentUser };
}
export async function createUserWithEmailAndPassword(_a, email, pass) {
  await delay();
  const all = accounts();
  if (all[email]) throw err('auth/email-already-in-use');
  all[email] = { uid: uidFor(email), pass, name: null };
  localStorage.setItem(LS_ACCOUNTS, JSON.stringify(all));
  setAuth({ uid: all[email].uid, email, name: null });
  return { user: currentUser };
}
export async function updateProfile(user, p) {
  const all = accounts();
  if (all[user.email]) { all[user.email].name = p.displayName; localStorage.setItem(LS_ACCOUNTS, JSON.stringify(all)); }
  user.displayName = p.displayName;
}
export async function sendPasswordResetEmail() { await delay(); }
export async function signOut() { await delay(); localStorage.removeItem(LS_AUTH); currentUser = null; authListeners.forEach((l) => l(null)); }

// test hooks
window.__fake = {
  dump: () => data,
  setTheme(id) { data['settings/site'] = encode({ upscTheme: id }); persist(); notify(); },
  setUser(uid, fields) {
    data[`users/${uid}`] = encode({ ...getRaw(`users/${uid}`), ...fields });
    persist(); notify();
  },
  ageAttempt(id, uid, days) {
    const a = getRaw(`exams/${id}/attempts/${uid}`);
    a.submittedAt = new Timestamp(a.submittedAt.toMillis() - days * 86400000);
    data[`exams/${id}/attempts/${uid}`] = encode(a);
    persist(); notify();
  },
  setExamTimes(id, startMs, endMs) {
    const e = getRaw(`exams/${id}`);
    e.startAt = new Timestamp(startMs);
    e.endAt = new Timestamp(endMs);
    data[`exams/${id}`] = encode(e);
    persist(); notify();
  },
};

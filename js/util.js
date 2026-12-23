// ─────────────────────────────────────────────────────────────────────────────
//  DOM, formatting and UI helpers shared by all views.
// ─────────────────────────────────────────────────────────────────────────────

// ── safe HTML templating ─────────────────────────────────────────────────────
// html`` escapes every interpolated value unless it is itself an html`` result
// (or raw()). This keeps user-provided text (names, questions…) from ever being
// interpreted as markup.
export class SafeHTML {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new SafeHTML(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
export function esc(v) {
  return String(v).replace(/[&<>"'`]/g, (c) => ESC[c]);
}
function renderVal(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof SafeHTML) return v.s;
  if (Array.isArray(v)) return v.map(renderVal).join('');
  return esc(v);
}
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += renderVal(vals[i]) + strings[i + 1];
  return new SafeHTML(out);
}
export function setHTML(el, content) {
  el.innerHTML = content instanceof SafeHTML ? content.s : esc(content ?? '');
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Delegated event listener; returns an unsubscribe function. */
export function on(root, type, selector, handler, opts) {
  const fn = (e) => {
    const target = e.target.closest(selector);
    if (target && root.contains(target)) handler(e, target);
  };
  root.addEventListener(type, fn, opts);
  return () => root.removeEventListener(type, fn, opts);
}

// ── time ─────────────────────────────────────────────────────────────────────
// The device clock can be wrong. We measure the difference to Firestore's
// server clock once after login and use now() everywhere.
let clockOffset = 0;
export const setClockOffset = (ms) => { clockOffset = Number.isFinite(ms) ? ms : 0; };
export const getClockOffset = () => clockOffset;
export const now = () => Date.now() + clockOffset;

export function toMillis(t) {
  if (t === null || t === undefined) return null;
  if (typeof t === 'number') return t;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (t instanceof Date) return t.getTime();
  if (typeof t.seconds === 'number') return t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6);
  return null;
}

const pad = (n) => String(n).padStart(2, '0');

export function fmtClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function fmtDuration(ms) {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export function fmtCountdown(ms) {
  if (ms <= 0) return 'now';
  if (ms < 60_000) return `${Math.ceil(ms / 1000)}s`;
  if (ms < 3_600_000) {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${m}m ${pad(s)}s`;
  }
  return fmtDuration(ms);
}

const dtFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
});
const dFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const tFmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

export const fmtDateTime = (ms) => (ms == null ? '—' : dtFmt.format(new Date(ms)));
export const fmtDate = (ms) => (ms == null ? '—' : dFmt.format(new Date(ms)));
export const fmtTime = (ms) => (ms == null ? '—' : tFmt.format(new Date(ms)));

export function fmtAgo(ms) {
  if (ms == null) return '—';
  const diff = now() - ms;
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60000)} min ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} h ago`;
  return fmtDate(ms);
}

/** ms → value for <input type="datetime-local"> in the device's time zone. */
export function toLocalInput(ms) {
  if (ms == null) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(v) {
  if (!v) return null;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : null;
}

// ── numbers & text ───────────────────────────────────────────────────────────
export function fmtNum(n, digits = 2) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Number(n.toFixed(digits)).toString();
}
export const fmtMarking = (c, w) => (Number(w) ? `+${c} / −${w}` : `+${c} · no negative`);
/** "ravi kumar" → "Ravi Kumar". Other letters stay as typed. */
export const capName = (name) => String(name || '').replace(/(^|[\s.])(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
export const initials = (name) =>
  String(name || '').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase() || '?';
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function fmtBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export function debounce(fn, ms) {
  let t;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function safeStorage() {
  try {
    const k = '__probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    const mem = new Map();
    return {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
    };
  }
}
export const store = safeStorage();

export function readJSON(key, fallback = null) {
  try {
    const v = store.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
export function writeJSON(key, value) {
  try { store.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

// ── errors ───────────────────────────────────────────────────────────────────
const ERRORS = {
  'permission-denied': 'You do not have permission to do this. If you think this is wrong, contact the admin.',
  unavailable: 'Cannot reach the server. Check your internet connection and try again.',
  'deadline-exceeded': 'The server took too long to answer. Please try again.',
  'resource-exhausted': 'Daily server limit reached. Please try again later.',
  'not-found': 'This item no longer exists.',
  'auth/popup-closed-by-user': 'The sign-in window was closed before finishing.',
  'auth/cancelled-popup-request': 'The sign-in window was closed before finishing.',
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
  'auth/invalid-credential': 'Wrong e-mail or password.',
  'auth/wrong-password': 'Wrong e-mail or password.',
  'auth/user-not-found': 'No account with this e-mail. Create one first.',
  'auth/invalid-email': 'This e-mail address is not valid.',
  'auth/email-already-in-use': 'An account with this e-mail already exists. Sign in instead.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/network-request-failed': 'Network error. Check your internet connection.',
  'auth/unauthorized-domain': 'This website is not yet allowed to sign in. The admin must add it in Firebase → Authentication → Settings → Authorized domains.',
  'auth/operation-not-allowed': 'This sign-in method is turned off. The admin must enable it in Firebase → Authentication → Sign-in method.',
};
export function friendlyError(err) {
  const code = err?.code || '';
  const key = code.replace(/^firestore\//, '');
  return ERRORS[key] || ERRORS[code] || err?.message || 'Something went wrong. Please try again.';
}
export function logError(where, err) {
  // eslint-disable-next-line no-console
  console.error(`[portal] ${where}:`, err);
}

// ── toasts ───────────────────────────────────────────────────────────────────
function toastRoot() {
  let r = document.getElementById('toasts');
  if (!r) {
    r = document.createElement('div');
    r.id = 'toasts';
    r.setAttribute('role', 'status');
    r.setAttribute('aria-live', 'polite');
    document.body.appendChild(r);
  }
  return r;
}
export function toast(message, type = 'info', ms = 3800) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  const rootEl = toastRoot();
  while (rootEl.children.length >= 3) rootEl.firstElementChild.remove();
  rootEl.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

// ── modal dialogs ────────────────────────────────────────────────────────────
/**
 * Opens a modal and resolves with the value of the clicked action
 * (or null when dismissed). `onMount(root, close)` may wire up custom content.
 */
export function modal({ title, body = '', actions = [{ label: 'OK', value: true, variant: 'primary' }], dismissible = true, size = '', onMount } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    setHTML(wrap, html`
      <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head">
          <h3 id="modal-title">${title}</h3>
          ${dismissible ? html`<button class="icon-btn" data-close aria-label="Close">✕</button>` : ''}
        </div>
        <div class="modal-body">${body}</div>
        ${actions.length ? html`<div class="modal-foot">${actions.map((a, i) => html`
          <button class="btn ${a.variant || 'secondary'}" data-action="${i}">${a.label}</button>`)}
        </div>` : ''}
      </div>`);
    document.body.appendChild(wrap);
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => wrap.classList.add('show'));

    let done = false;
    const close = (value) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      wrap.classList.remove('show');
      setTimeout(() => {
        wrap.remove();
        if (!document.querySelector('.modal-backdrop')) document.body.classList.remove('modal-open');
        if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
      }, 180);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissible) { e.stopPropagation(); close(null); }
    };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap && dismissible) close(null); });
    $$('[data-close]', wrap).forEach((b) => b.addEventListener('click', () => close(null)));
    $$('[data-action]', wrap).forEach((b) => b.addEventListener('click', async () => {
      const a = actions[Number(b.dataset.action)];
      if (a.handler) {
        b.disabled = true;
        try {
          const r = await a.handler(wrap);
          if (r === false) { b.disabled = false; return; }
          close(r === undefined ? a.value : r);
        } catch (err) {
          b.disabled = false;
          toast(friendlyError(err), 'error');
        }
        return;
      }
      close(a.value);
    }));
    if (onMount) onMount(wrap, close);
    const first = wrap.querySelector('input, select, textarea') || wrap.querySelector('[data-action]:last-child');
    if (first) setTimeout(() => first.focus(), 50);
  });
}

export async function confirmDialog(message, { title = 'Are you sure?', okLabel = 'Confirm', danger = false, cancelLabel = 'Cancel' } = {}) {
  const v = await modal({
    title,
    body: html`<div class="muted-strong">${message}</div>`,
    actions: [
      { label: cancelLabel, value: false, variant: 'ghost' },
      { label: okLabel, value: true, variant: danger ? 'danger' : 'primary' },
    ],
  });
  return v === true;
}

/** Puts a button into a loading state while `fn` runs. */
export async function withBusy(btn, fn, busyText) {
  if (!btn) return fn();
  if (btn.dataset.busy === '1') return undefined;
  const old = btn.innerHTML;
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner sm"></span>${busyText ? ` ${esc(busyText)}` : ''}`;
  try {
    return await fn();
  } finally {
    btn.dataset.busy = '';
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

export function downloadText(filename, text, mime = 'text/csv') {
  const blob = new Blob(['﻿', text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function csvRow(cells) {
  return cells.map((c) => {
    const s = c === null || c === undefined ? '' : String(c);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',');
}

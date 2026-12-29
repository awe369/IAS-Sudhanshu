// ─────────────────────────────────────────────────────────────────────────────
//  App bootstrap: auth state → profile → router.
// ─────────────────────────────────────────────────────────────────────────────
import { auth, onAuthStateChanged, signOut } from './firebase.js';
import { session, setSession, onSession } from './session.js';
import {
  ensureUserProfile, watchUser, measureClockOffset, isAdminEmail, watchAllUsers, watchAllExams, addToExam,
} from './db.js';
import {
  html, setHTML, $, toast, friendlyError, logError, setClockOffset, initials, store, now, debounce,
} from './util.js';
import { tagLabel } from './tags.js';
import { autoAssignPlan } from './autoassign.js';
import { renderLogin, takePendingName, renderAccountStatus } from './views/auth.js';
import { renderDashboard } from './views/dashboard.js';
import { renderProgress } from './views/progress.js';
import { renderMistakes } from './views/mistakes.js';
import { renderRunner } from './views/runner.js';
import { renderResult } from './views/result.js';
import { renderAdminHome, renderAdminUsers } from './views/admin-users.js';
import { renderAdminExams } from './views/admin-exams.js';
import { renderExamEditor } from './views/admin-editor.js';
import { renderAdminThemes, renderThemePreview } from './views/admin-themes.js';
import { renderExamMonitor } from './views/admin-monitor.js';

const app = document.getElementById('app');

// ── routes ───────────────────────────────────────────────────────────────────
// access: public | any (signed in, any status) | member (approved) | admin
const ROUTES = [
  { path: '/login', access: 'public', view: renderLogin },
  { path: '/account', access: 'any', view: renderAccountStatus },
  { path: '/dashboard', access: 'member', view: renderDashboard, nav: 'dashboard' },
  { path: '/progress', access: 'member', view: renderProgress, nav: 'progress' },
  // only for students the admin has allowed; everyone else never sees it
  { path: '/mistakes', access: 'member', view: renderMistakes, nav: 'mistakes', needs: 'mistakes' },
  { path: '/exam/:id', access: 'member', view: renderRunner, fullscreen: true },
  { path: '/practice/:id', access: 'member', view: (root, p, ctx) => renderRunner(root, { ...p, practice: true }, ctx), fullscreen: true },
  { path: '/result/:id', access: 'member', view: renderResult, nav: 'dashboard' },
  { path: '/admin', access: 'admin', view: renderAdminHome, nav: 'admin' },
  { path: '/admin/users', access: 'admin', view: renderAdminUsers, nav: 'users' },
  { path: '/admin/exams', access: 'admin', view: renderAdminExams, nav: 'exams' },
  { path: '/admin/exams/new', access: 'admin', view: renderExamEditor, nav: 'exams' },
  { path: '/admin/exams/:id/copy', access: 'admin', view: (root, p, ctx) => renderExamEditor(root, { copyFrom: p.id }, ctx), nav: 'exams' },
  { path: '/admin/exams/:id/edit', access: 'admin', view: renderExamEditor, nav: 'exams' },
  { path: '/admin/exams/:id', access: 'admin', view: renderExamMonitor, nav: 'exams' },
  { path: '/admin/themes', access: 'admin', view: renderAdminThemes, nav: 'themes' },
  { path: '/admin/themes/:id', access: 'admin', view: renderThemePreview, nav: 'themes' },
  { path: '/admin/preview/:id', access: 'admin', view: (root, p) => renderRunner(root, { ...p, preview: true }), fullscreen: true },
];

function matchRoute(path) {
  for (const r of ROUTES) {
    const names = [];
    const re = new RegExp(`^${r.path.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}/?$`);
    const m = path.match(re);
    if (m) {
      const params = {};
      names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
  }
  return null;
}

const currentPath = () => (location.hash.replace(/^#/, '').split('?')[0] || '/');
const homePath = () => (session.isAdmin ? '/admin' : '/dashboard');
export const go = (path) => { if (currentPath() !== path) location.hash = path; else route(); };

let cleanup = null;
let renderToken = 0;
let signedOutByUser = false;

async function route() {
  if (!session.ready) return;
  const path = currentPath();
  const signedIn = !!session.user;
  const status = session.profile?.status;
  const approved = session.isAdmin || status === 'approved';

  if (path === '/' || path === '') return go(signedIn ? (approved ? homePath() : '/account') : '/login');

  const found = matchRoute(path);
  if (!found) return renderNotFound();
  const { route: r, params } = found;

  if (r.access !== 'public' && !signedIn) {
    store.setItem('portal.returnTo', path);
    return go('/login');
  }
  if (r.access === 'public' && signedIn) return go(approved ? homePath() : '/account');
  if (r.access === 'member' && !approved) return go('/account');
  if (r.access === 'admin' && !session.isAdmin) return go(approved ? '/dashboard' : '/account');
  if (r.needs && !session.profile?.[r.needs]) return go(homePath());
  if (r.path === '/account' && approved) return go(homePath());

  const token = ++renderToken;
  if (cleanup) { try { cleanup(); } catch (e) { logError('cleanup', e); } cleanup = null; }
  document.body.classList.toggle('exam-mode', !!r.fullscreen);
  renderTopbar(r.nav);
  setHTML(app, html`<div class="page-loader"><div class="inner"><span class="spinner"></span>Loading…</div></div>`);
  window.scrollTo(0, 0);
  try {
    const c = await r.view(app, params, { go, isCurrent: () => token === renderToken });
    if (token !== renderToken) { if (typeof c === 'function') c(); return; }
    cleanup = typeof c === 'function' ? c : null;
  } catch (err) {
    logError(`view ${r.path}`, err);
    if (token !== renderToken) return;
    setHTML(app, html`
      <div class="status-page">
        <div class="big-icon" style="background:var(--bad-soft)">⚠️</div>
        <h2>This page could not be loaded</h2>
        <p class="muted-strong mt-1">${friendlyError(err)}</p>
        <div class="row mt-3" style="justify-content:center">
          <button class="btn secondary" onclick="history.back()">Go back</button>
          <button class="btn primary" onclick="location.reload()">Try again</button>
        </div>
      </div>`);
  }
}

function renderNotFound() {
  if (cleanup) { cleanup(); cleanup = null; }
  document.body.classList.remove('exam-mode');
  renderTopbar();
  setHTML(app, html`
    <div class="status-page">
      <div class="big-icon" style="background:var(--surface-2)">🧭</div>
      <h2>Page not found</h2>
      <p class="muted-strong mt-1">The link may be old or mistyped.</p>
      <a class="btn primary mt-3" href="#/">Go to home</a>
    </div>`);
}

// ── top bar ──────────────────────────────────────────────────────────────────
let pendingCount = 0;
let pendingUnsub = null;
let assignUnsub = null;

function renderTopbar(active) {
  const nav = $('#nav');
  const slot = $('#user-slot');
  const { user, profile, isAdmin } = session;
  if (!user) { setHTML(nav, ''); setHTML(slot, ''); return; }
  const approved = isAdmin || profile?.status === 'approved';
  const links = [];
  if (isAdmin) {
    links.push(['admin', '#/admin', 'Overview']);
    links.push(['exams', '#/admin/exams', 'Tests']);
    links.push(['users', '#/admin/users', 'Students', pendingCount]);
    links.push(['themes', '#/admin/themes', 'Themes']);
    links.push(['dashboard', '#/dashboard', 'My tests']);
    links.push(['progress', '#/progress', 'My progress']);
  } else if (approved) {
    links.push(['dashboard', '#/dashboard', 'My tests']);
    links.push(['progress', '#/progress', 'My progress']);
  }
  if (approved && profile?.mistakes) links.push(['mistakes', '#/mistakes', 'My mistakes']);
  setHTML(nav, html`${links.map(([k, href, label, count]) => html`
    <a href="${href}" class="${k === active ? 'active' : ''}">${label}${count ? html`<span class="count">${count}</span>` : ''}</a>`)}`);
  const name = profile?.name || user.displayName || user.email;
  setHTML(slot, html`
    <div class="user-menu">
      <button class="user-btn" id="user-btn" aria-haspopup="true" aria-expanded="false">
        <span class="avatar">${user.photoURL ? html`<img src="${user.photoURL}" alt="" referrerpolicy="no-referrer">` : initials(name)}</span>
        <span class="name">${name}</span>
      </button>
      <div class="dropdown hidden" id="user-dd" role="menu">
        <div class="meta">
          <div style="font-weight:700">${name}</div>
          <div class="email">${user.email}</div>
          <div class="mt-1">${isAdmin ? html`<span class="badge info">Admin</span>` : statusBadge(profile?.status)}</div>
          ${profile?.tags?.length ? html`<div class="tag-row mt-1">${profile.tags.map(tagLabel)}</div>` : ''}
        </div>
        <button id="signout-btn" role="menuitem">Sign out</button>
      </div>
    </div>`);
  const btn = $('#user-btn');
  const dd = $('#user-dd');
  btn.onclick = (e) => {
    e.stopPropagation();
    const open = dd.classList.toggle('hidden') === false;
    btn.setAttribute('aria-expanded', String(open));
  };
  $('#signout-btn').onclick = async () => {
    try {
      signedOutByUser = true;
      store.removeItem('portal.returnTo');
      await signOut(auth);
      toast('Signed out.');
    } catch (err) { toast(friendlyError(err), 'error'); }
  };
}
document.addEventListener('click', () => $('#user-dd')?.classList.add('hidden'));

function statusBadge(s) {
  if (s === 'approved') return html`<span class="badge ok">Approved</span>`;
  if (s === 'blocked') return html`<span class="badge bad">Blocked</span>`;
  return html`<span class="badge warn">Waiting for approval</span>`;
}

// ── auth wiring ──────────────────────────────────────────────────────────────
let profileUnsub = null;

function resetWatchers() {
  if (profileUnsub) { profileUnsub(); profileUnsub = null; }
  if (pendingUnsub) { pendingUnsub(); pendingUnsub = null; }
  if (assignUnsub) { assignUnsub(); assignUnsub = null; }
  pendingCount = 0;
}

/** While the admin is signed in: give tests that follow a tag to students who got the tag later. */
function startAutoAssign() {
  let users = null;
  let exams = null;
  const sync = debounce(async () => {
    if (!users || !exams) return;
    for (const { exam, uids } of autoAssignPlan(exams, users, now())) {
      try { await addToExam(exam, uids); } catch (err) { logError('auto-assign', err); toast(`“${exam.title}” could not be given to newly tagged students. Reload to try again.`, 'error', 7000); }
    }
  }, 300);
  const u1 = watchAllUsers((u) => { users = u; sync(); });
  const u2 = watchAllExams((e) => { exams = e; sync(); });
  return () => { sync.cancel(); u1(); u2(); };
}

onAuthStateChanged(auth, async (user) => {
  resetWatchers();
  if (!user) {
    if (signedOutByUser) {
      // after "Sign out" land on the login page, not on a "return to" page
      signedOutByUser = false;
      history.replaceState(null, '', '#/login');
    }
    setSession({ ready: true, user: null, profile: null, isAdmin: false });
    markBooted();
    route();
    return;
  }
  if (user.isAnonymous || !user.email) {
    // Leftover guest session from the old portal: it has no e-mail, so it cannot be approved. Clear it.
    try { await signOut(auth); } catch (e) { logError('signOut anon', e); }
    return;
  }
  const isAdmin = isAdminEmail(user.email) && (user.emailVerified !== false);
  try {
    const profile = await ensureUserProfile(user, takePendingName());
    setSession({ ready: true, user, profile, isAdmin });
  } catch (err) {
    logError('ensureUserProfile', err);
    setSession({ ready: true, user, profile: null, isAdmin });
    toast(friendlyError(err), 'error', 7000);
  }
  markBooted();

  let first = true;
  profileUnsub = watchUser(user.uid, async (p) => {
    if (!p) {
      // Admin removed this profile: register again as a fresh request.
      try { await ensureUserProfile(user); } catch (e) { logError('re-register', e); }
      return;
    }
    const before = session.profile?.status;
    const hadMistakes = session.profile?.mistakes;
    setSession({ profile: p });
    if (first) { first = false; return; }
    if (before !== p.status) {
      if (p.status === 'approved') toast('Your account has been approved. Welcome!', 'success', 5000);
      if (p.status === 'blocked') toast('Your access has been removed by the admin.', 'warn', 6000);
      route();
    } else {
      const cur = matchRoute(currentPath())?.route;
      if (cur?.needs && hadMistakes !== p.mistakes) route();
      else renderTopbar(cur?.nav);
    }
  });

  if (isAdmin) {
    assignUnsub = startAutoAssign();
    pendingUnsub = watchAllUsers((users) => {
      const n = users.filter((u) => u.status === 'pending').length;
      if (n !== pendingCount) {
        pendingCount = n;
        renderTopbar(matchRoute(currentPath())?.route.nav);
      }
    });
  }

  measureClockOffset(user.uid)
    .then((off) => { setClockOffset(off); if (Math.abs(off) > 60_000) toast('Your device clock is wrong. The portal is using the server time.', 'warn', 6000); })
    .catch((e) => logError('clock', e));

  const returnTo = store.getItem('portal.returnTo');
  if (returnTo) {
    store.removeItem('portal.returnTo');
    location.hash = returnTo;
  }
  route();
});

function markBooted() {
  window.__portalBooted = true;
  clearTimeout(window.__bootTimer);
}

window.addEventListener('hashchange', route);
onSession(() => {});

window.addEventListener('unhandledrejection', (e) => {
  logError('unhandled', e.reason);
});

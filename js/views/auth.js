import {
  auth, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, updateProfile, signOut,
} from '../firebase.js';
import { session } from '../session.js';
import { html, setHTML, $, toast, friendlyError, withBusy, modal } from '../util.js';

let pendingName = null;
export function takePendingName() {
  const n = pendingName;
  pendingName = null;
  return n;
}

const GOOGLE_ICON = html`<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

export async function renderLogin(root) {
  let mode = 'signin';

  const draw = () => {
    setHTML(root, html`
      <div class="auth-wrap">
        <section class="auth-hero">
          <span class="badge" style="background:rgba(255,255,255,.1);color:#dbe4ff;border-color:rgba(255,255,255,.18);width:max-content">Private · Invite only</span>
          <h1>Serious practice.<br>Real exam conditions.</h1>
          <p>Timed mock tests for UPSC, PCS and teaching exams — with an exam-hall interface, instant evaluation and an honest rank.</p>
          <ul>
            <li><span class="tick">✓</span><span>Server-synced timer with auto-submit</span></li>
            <li><span class="tick">✓</span><span>Question palette, mark-for-review and OMR sheet</span></li>
            <li><span class="tick">✓</span><span>Negative marking, rank list and detailed solutions</span></li>
          </ul>
        </section>
        <section class="auth-panel">
          <div class="auth-card">
            <h2>${mode === 'signin' ? 'Sign in' : 'Create your account'}</h2>
            <p class="muted-strong mt-1">${mode === 'signin'
              ? 'Use the account the admin approved.'
              : 'After you sign up, the admin must approve you before you can see tests.'}</p>

            <button class="btn secondary lg block google-btn mt-3" id="google-btn">${GOOGLE_ICON} Continue with Google</button>
            <div class="divider">or with e-mail</div>

            <form id="auth-form" class="stack" novalidate>
              ${mode === 'signup' ? html`
                <div class="field">
                  <label for="f-name">Full name</label>
                  <input class="input" id="f-name" autocomplete="name" maxlength="80" required placeholder="As you want it on the rank list">
                </div>` : ''}
              <div class="field">
                <label for="f-email">E-mail</label>
                <input class="input" id="f-email" type="email" autocomplete="email" required placeholder="you@example.com">
              </div>
              <div class="field">
                <label for="f-pass">Password</label>
                <input class="input" id="f-pass" type="password" autocomplete="${mode === 'signin' ? 'current-password' : 'new-password'}" minlength="6" required placeholder="${mode === 'signup' ? 'At least 6 characters' : ''}">
              </div>
              <div class="error small hidden" id="auth-error" role="alert" style="color:var(--bad)"></div>
              <button class="btn primary lg block" type="submit" id="submit-btn">${mode === 'signin' ? 'Sign in' : 'Create account'}</button>
            </form>

            <div class="row between mt-2 small">
              ${mode === 'signin'
                ? html`<a href="#" id="forgot">Forgot password?</a><span>New here? <a href="#" id="switch">Create account</a></span>`
                : html`<span></span><span>Already have an account? <a href="#" id="switch">Sign in</a></span>`}
            </div>
          </div>
        </section>
      </div>`);

    const showError = (msg) => {
      const el = $('#auth-error', root);
      el.textContent = msg;
      el.classList.toggle('hidden', !msg);
    };

    $('#switch', root).onclick = (e) => { e.preventDefault(); mode = mode === 'signin' ? 'signup' : 'signin'; draw(); };

    $('#google-btn', root).onclick = (e) => withBusy(e.currentTarget, async () => {
      showError('');
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
      } catch (err) {
        if (err?.code !== 'auth/popup-closed-by-user' && err?.code !== 'auth/cancelled-popup-request') showError(friendlyError(err));
      }
    }, 'Opening Google…');

    const forgot = $('#forgot', root);
    if (forgot) forgot.onclick = async (e) => {
      e.preventDefault();
      const email = await modal({
        title: 'Reset password',
        body: html`<div class="field"><label for="reset-email">Your e-mail</label><input class="input" id="reset-email" type="email" value="${$('#f-email', root).value}"></div>
          <p class="help small muted mt-1">We will e-mail you a link to set a new password.</p>`,
        actions: [
          { label: 'Cancel', value: null, variant: 'ghost' },
          { label: 'Send link', variant: 'primary', handler: async (m) => {
            const v = $('#reset-email', m).value.trim();
            if (!/^\S+@\S+\.\S+$/.test(v)) { toast('Enter a valid e-mail.', 'warn'); return false; }
            await sendPasswordResetEmail(auth, v);
            return v;
          } },
        ],
      });
      if (email) toast(`If an account exists for ${email}, a reset link has been sent.`, 'success', 6000);
    };

    $('#auth-form', root).onsubmit = (e) => {
      e.preventDefault();
      showError('');
      const email = $('#f-email', root).value.trim();
      const pass = $('#f-pass', root).value;
      const nameEl = $('#f-name', root);
      const name = nameEl ? nameEl.value.trim() : '';
      if (mode === 'signup' && name.length < 2) return showError('Please enter your full name.');
      if (!/^\S+@\S+\.\S+$/.test(email)) return showError('Please enter a valid e-mail address.');
      if (pass.length < 6) return showError('Password must be at least 6 characters.');
      withBusy($('#submit-btn', root), async () => {
        try {
          if (mode === 'signin') {
            await signInWithEmailAndPassword(auth, email, pass);
          } else {
            pendingName = name;
            const cred = await createUserWithEmailAndPassword(auth, email, pass);
            try { await updateProfile(cred.user, { displayName: name }); } catch { /* name is also saved in the profile */ }
          }
        } catch (err) {
          pendingName = null;
          showError(friendlyError(err));
        }
      });
    };
  };

  draw();
}

export async function renderAccountStatus(root) {
  const p = session.profile;
  const blocked = p?.status === 'blocked';
  setHTML(root, html`
    <div class="status-page">
      <div class="big-icon" style="background:${blocked ? 'var(--bad-soft)' : 'var(--warn-soft)'}">${blocked ? '⛔' : '⏳'}</div>
      <h1 style="font-size:24px">${blocked ? 'Access removed' : 'Waiting for approval'}</h1>
      <p class="muted-strong mt-2">${blocked
        ? 'The admin has removed your access to this portal. If this is a mistake, contact the admin.'
        : 'Your request has reached the admin. As soon as you are approved this page will open your tests automatically — no need to refresh.'}</p>
      <div class="card card-pad mt-3" style="text-align:left">
        <div class="person">
          <span class="avatar lg">${(p?.name || '?').slice(0, 1).toUpperCase()}</span>
          <div style="min-width:0">
            <div class="n">${p?.name || session.user?.displayName || ''}</div>
            <div class="e">${session.user?.email || ''}</div>
          </div>
        </div>
      </div>
      <button class="btn ghost mt-3" id="so">Sign out</button>
    </div>`);
  $('#so', root).onclick = () => signOut(auth).catch((err) => toast(friendlyError(err), 'error'));
}

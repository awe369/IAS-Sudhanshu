// Shared, observable login state.
const listeners = new Set();

export const session = {
  ready: false,      // first auth check finished
  user: null,        // Firebase auth user
  profile: null,     // users/{uid} document (normalised)
  isAdmin: false,
};

export function setSession(patch) {
  Object.assign(session, patch);
  listeners.forEach((fn) => {
    try { fn(session); } catch (e) { console.error(e); } // eslint-disable-line no-console
  });
}

export function onSession(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const isApproved = () => session.isAdmin || session.profile?.status === 'approved';

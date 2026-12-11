import { session } from '../session.js';
import { watchAllUsers, watchAllExams, adminUpdateUser, adminDeleteUser, examPhase, isAdminEmail } from '../db.js';
import {
  html, setHTML, $, $$, on, toast, confirmDialog, modal, friendlyError, fmtAgo, fmtDateTime, initials, plural, now, fmtCountdown,
} from '../util.js';

function avatar(u) {
  return html`<span class="avatar">${u.photoURL ? html`<img src="${u.photoURL}" alt="" referrerpolicy="no-referrer">` : initials(u.name)}</span>`;
}

function statusBadge(s) {
  if (s === 'approved') return html`<span class="badge ok">Approved</span>`;
  if (s === 'blocked') return html`<span class="badge bad">Blocked</span>`;
  return html`<span class="badge warn">Pending</span>`;
}

async function act(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg, 'success');
  } catch (err) {
    toast(friendlyError(err), 'error');
  }
}

async function editUser(u, allGroups) {
  const result = await modal({
    title: 'Edit student',
    body: html`
      <div class="stack">
        <div class="field"><label for="eu-name">Name (shown on rank lists)</label><input class="input" id="eu-name" maxlength="80" value="${u.name}"></div>
        <div class="field"><label for="eu-group">Group</label>
          <input class="input" id="eu-group" maxlength="40" list="eu-groups" value="${u.group}" placeholder="e.g. UPSC, PGT, Bhaiya's friends">
          <datalist id="eu-groups">${allGroups.map((g) => html`<option value="${g}">`)}</datalist>
          <div class="help">Groups let you assign a test to many people in one click.</div>
        </div>
        <div class="small muted">${u.email}</div>
      </div>`,
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Save', variant: 'primary', handler: async (m) => {
        const name = $('#eu-name', m).value.trim();
        const group = $('#eu-group', m).value.trim();
        if (name.length < 2) { toast('Name is too short.', 'warn'); return false; }
        await adminUpdateUser(u.uid, { name, group });
        return true;
      } },
    ],
  });
  if (result) toast('Saved.', 'success');
}

async function approveWithGroup(u, allGroups) {
  const r = await modal({
    title: `Approve ${u.name}?`,
    body: html`
      <p class="muted-strong">${u.email}</p>
      <div class="field mt-3"><label for="ap-group">Group (optional)</label>
        <input class="input" id="ap-group" maxlength="40" list="ap-groups" placeholder="e.g. UPSC or PGT">
        <datalist id="ap-groups">${allGroups.map((g) => html`<option value="${g}">`)}</datalist>
      </div>`,
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Approve', variant: 'ok', handler: async (m) => {
        await adminUpdateUser(u.uid, { status: 'approved', group: $('#ap-group', m).value.trim() });
        return true;
      } },
    ],
  });
  if (r) toast(`${u.name} approved.`, 'success');
}

function userHandlers(root, getUsers, getGroups) {
  return on(root, 'click', '[data-ua]', async (e, b) => {
    const u = getUsers().find((x) => x.uid === b.dataset.uid);
    if (!u) return;
    const a = b.dataset.ua;
    if (a === 'approve') return approveWithGroup(u, getGroups());
    if (a === 'quick-approve') return act(() => adminUpdateUser(u.uid, { status: 'approved' }), `${u.name} approved.`);
    if (a === 'edit') return editUser(u, getGroups());
    if (a === 'block') {
      if (await confirmDialog(`${u.name} will lose access to all tests immediately.`, { title: 'Block this account?', okLabel: 'Block', danger: true })) {
        act(() => adminUpdateUser(u.uid, { status: 'blocked' }), `${u.name} blocked.`);
      }
      return undefined;
    }
    if (a === 'reject') return act(() => adminUpdateUser(u.uid, { status: 'blocked' }), 'Request rejected.');
    if (a === 'delete') {
      if (await confirmDialog(`This removes ${u.name}'s profile. Their old attempts stay in past results. If they sign in again they will appear as a new request.`, { title: 'Delete student?', okLabel: 'Delete', danger: true })) {
        act(() => adminDeleteUser(u.uid), 'Deleted.');
      }
    }
    return undefined;
  });
}

function actionsFor(u) {
  if (isAdminEmail(u.email)) return html`<span class="badge info">Admin</span>`;
  if (u.status === 'pending') {
    return html`<button class="btn ok sm" data-ua="approve" data-uid="${u.uid}">Approve</button>
      <button class="btn ghost sm" data-ua="reject" data-uid="${u.uid}">Reject</button>`;
  }
  if (u.status === 'blocked') {
    return html`<button class="btn secondary sm" data-ua="quick-approve" data-uid="${u.uid}">Unblock</button>
      <button class="btn ghost sm" data-ua="delete" data-uid="${u.uid}" title="Delete">🗑</button>`;
  }
  return html`<button class="btn secondary sm" data-ua="edit" data-uid="${u.uid}">Edit</button>
    <button class="btn ghost sm" data-ua="block" data-uid="${u.uid}">Block</button>
    <button class="btn ghost sm" data-ua="delete" data-uid="${u.uid}" title="Delete">🗑</button>`;
}

const groupsOf = (users) => [...new Set(users.map((u) => u.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));

// ── overview ─────────────────────────────────────────────────────────────────
export async function renderAdminHome(root) {
  let users = null;
  let exams = null;
  const draw = () => {
    if (!users || !exams) return;
    const pending = users.filter((u) => u.status === 'pending');
    const approved = users.filter((u) => u.status === 'approved' && !isAdminEmail(u.email));
    const live = exams.filter((e) => examPhase(e) === 'live');
    const upcoming = exams.filter((e) => examPhase(e) === 'upcoming').sort((a, b) => a.startAt - b.startAt);
    const drafts = exams.filter((e) => examPhase(e) === 'draft');
    const awaitingResult = exams.filter((e) => examPhase(e) === 'ended' && !e.resultsPublished);
    const first = (session.profile?.name || 'Admin').split(' ')[0];

    setHTML(root, html`
      <div class="container">
        <div class="page-head">
          <div><h1>Welcome back, ${first}</h1><p class="sub">Everything on your portal at a glance.</p></div>
          <a class="btn primary" href="#/admin/exams/new">+ New test</a>
        </div>
        <div class="grid cols-4">
          <a class="card stat" href="#/admin/users" style="color:inherit;text-decoration:none"><div class="label">Pending requests</div><div class="value" style="color:${pending.length ? 'var(--accent)' : 'inherit'}">${pending.length}</div><div class="hint">Waiting for your approval</div></a>
          <a class="card stat" href="#/admin/users" style="color:inherit;text-decoration:none"><div class="label">Students</div><div class="value">${approved.length}</div><div class="hint">${plural(groupsOf(approved).length, 'group')}</div></a>
          <a class="card stat" href="#/admin/exams" style="color:inherit;text-decoration:none"><div class="label">Live now</div><div class="value" style="color:${live.length ? 'var(--bad)' : 'inherit'}">${live.length}</div><div class="hint">${upcoming.length} upcoming · ${drafts.length} drafts</div></a>
          <a class="card stat" href="#/admin/exams" style="color:inherit;text-decoration:none"><div class="label">Results to publish</div><div class="value">${awaitingResult.length}</div><div class="hint">Ended tests</div></a>
        </div>

        <div class="grid cols-2 mt-4" style="align-items:start">
          <div class="card">
            <div class="card-head"><h3>Approval requests</h3>${pending.length > 1 ? html`<button class="btn secondary sm" id="approve-all">Approve all ${pending.length}</button>` : ''}</div>
            ${pending.length ? html`<div class="table-wrap"><table class="table"><tbody>${pending.slice(0, 8).map((u) => html`
              <tr><td><div class="person">${avatar(u)}<div style="min-width:0"><div class="n">${u.name}</div><div class="e">${u.email} · ${fmtAgo(u.createdAt)}</div></div></div></td>
              <td class="num nowrap">${actionsFor(u)}</td></tr>`)}</tbody></table></div>
              ${pending.length > 8 ? html`<div class="card-foot"><a href="#/admin/users">See all ${pending.length} requests →</a></div>` : ''}`
              : html`<div class="empty"><div class="icon">✅</div><p>No pending requests.</p><p class="small muted mt-1">Share this site's link with friends. They sign up and appear here.</p></div>`}
          </div>

          <div class="card">
            <div class="card-head"><h3>Live & upcoming tests</h3><a class="small" href="#/admin/exams">All tests →</a></div>
            ${live.length + upcoming.length ? html`<div class="table-wrap"><table class="table"><tbody>${[...live, ...upcoming].slice(0, 8).map((e) => html`
              <tr><td><a href="#/admin/exams/${e.id}" style="font-weight:600;color:var(--text)">${e.title}</a>
                <div class="small muted">${fmtDateTime(e.startAt)} · ${plural(e.allowedUids.length, 'student')}</div></td>
                <td class="num nowrap">${examPhase(e) === 'live'
                  ? html`<span class="badge live"><span class="dot"></span>Live</span>`
                  : html`<span class="badge info" data-cd="${e.startAt}">in ${fmtCountdown(e.startAt - now())}</span>`}</td></tr>`)}</tbody></table></div>`
              : html`<div class="empty"><div class="icon">🗓️</div><p>No test is scheduled.</p><a class="btn primary sm mt-2" href="#/admin/exams/new">Create a test</a></div>`}
            ${awaitingResult.length ? html`<div class="card-foot small">⏰ ${plural(awaitingResult.length, 'ended test')} waiting for result: ${awaitingResult.slice(0, 3).map((e, i) => html`${i ? ', ' : ''}<a href="#/admin/exams/${e.id}">${e.title}</a>`)}</div>` : ''}
          </div>
        </div>
      </div>`);

    const all = $('#approve-all', root);
    if (all) all.onclick = async () => {
      if (!(await confirmDialog(`Approve all ${pending.length} pending requests?`, { okLabel: 'Approve all' }))) return;
      await act(() => Promise.all(pending.map((u) => adminUpdateUser(u.uid, { status: 'approved' }))), 'All approved.');
    };
  };

  const off = userHandlers(root, () => users || [], () => groupsOf(users || []));
  const u1 = watchAllUsers((u) => { users = u; draw(); }, (e) => toast(friendlyError(e), 'error'));
  const u2 = watchAllExams((x) => { exams = x; draw(); }, (e) => toast(friendlyError(e), 'error'));
  const tick = setInterval(() => $$('[data-cd]', root).forEach((el) => { el.textContent = `in ${fmtCountdown(Number(el.dataset.cd) - now())}`; }), 1000);
  return () => { off(); u1(); u2(); clearInterval(tick); };
}

// ── students page ────────────────────────────────────────────────────────────
export async function renderAdminUsers(root) {
  let users = null;
  let tab = 'pending';
  let search = '';
  let group = '';
  let tabChosen = false;

  const draw = () => {
    if (!users) return;
    const counts = { pending: 0, approved: 0, blocked: 0 };
    users.forEach((u) => { counts[u.status] = (counts[u.status] || 0) + 1; });
    if (!tabChosen && !counts.pending) tab = 'approved';
    tabChosen = true;
    const groups = groupsOf(users);
    const q = search.toLowerCase();
    const list = users.filter((u) => (tab === 'all' || u.status === tab)
      && (!group || u.group === group)
      && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));

    const searchHadFocus = document.activeElement?.id === 'u-search';
    setHTML(root, html`
      <div class="container">
        <div class="page-head">
          <div><h1>Students</h1><p class="sub">Approve requests, organise students into groups, and remove access.</p></div>
          ${tab === 'pending' && counts.pending > 1 ? html`<button class="btn ok" id="approve-all">Approve all ${counts.pending}</button>` : ''}
        </div>
        <div class="tabs">
          ${[['pending', 'Requests'], ['approved', 'Approved'], ['blocked', 'Blocked'], ['all', 'All']].map(([k, l]) => html`
            <button class="${tab === k ? 'active' : ''}" data-tab="${k}">${l} (${k === 'all' ? users.length : counts[k] || 0})</button>`)}
        </div>
        <div class="toolbar">
          <input class="input" id="u-search" type="search" placeholder="Search name or e-mail" value="${search}">
          ${groups.length ? html`<div class="chips">
            <button class="chip ${!group ? 'active' : ''}" data-group="">All groups</button>
            ${groups.map((g) => html`<button class="chip ${group === g ? 'active' : ''}" data-group="${g}">${g}</button>`)}
          </div>` : ''}
        </div>
        <div class="card">
          ${list.length ? html`<div class="table-wrap"><table class="table">
            <thead><tr><th>Student</th><th>Group</th><th>Status</th><th>Joined</th><th>Last seen</th><th class="num">Actions</th></tr></thead>
            <tbody>${list.map((u) => html`
              <tr>
                <td><div class="person">${avatar(u)}<div style="min-width:0"><div class="n">${u.name}</div><div class="e">${u.email}</div></div></div></td>
                <td>${u.group ? html`<span class="badge violet">${u.group}</span>` : html`<span class="muted">—</span>`}</td>
                <td>${statusBadge(u.status)}</td>
                <td class="nowrap small" title="${fmtDateTime(u.createdAt)}">${fmtAgo(u.createdAt)}</td>
                <td class="nowrap small">${fmtAgo(u.lastSeenAt)}</td>
                <td class="num nowrap">${actionsFor(u)}</td>
              </tr>`)}</tbody></table></div>`
            : html`<div class="empty"><div class="icon">👥</div><h3>${tab === 'pending' ? 'No pending requests' : 'Nobody here'}</h3>
              <p>${tab === 'pending' ? 'Share the portal link with your friends. When they sign up they will show up here for approval.' : 'Try another tab or clear the search.'}</p></div>`}
        </div>
      </div>`);

    $$('[data-tab]', root).forEach((b) => { b.onclick = () => { tab = b.dataset.tab; tabChosen = true; draw(); }; });
    $$('[data-group]', root).forEach((b) => { b.onclick = () => { group = b.dataset.group; draw(); }; });
    const s = $('#u-search', root);
    s.oninput = () => { search = s.value; draw(); };
    if (searchHadFocus) { const n = $('#u-search', root); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
    const all = $('#approve-all', root);
    if (all) all.onclick = async () => {
      const pend = users.filter((u) => u.status === 'pending');
      if (!(await confirmDialog(`Approve all ${pend.length} pending requests?`, { okLabel: 'Approve all' }))) return;
      await act(() => Promise.all(pend.map((u) => adminUpdateUser(u.uid, { status: 'approved' }))), 'All approved.');
    };
  };

  const off = userHandlers(root, () => users || [], () => groupsOf(users || []));
  const unsub = watchAllUsers((u) => { users = u; draw(); }, (e) => toast(friendlyError(e), 'error'));
  return () => { off(); unsub(); };
}

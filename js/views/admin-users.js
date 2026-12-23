import { session } from '../session.js';
import { watchAllUsers, watchAllExams, adminUpdateUser, adminDeleteUser, retagExams, examPhase, isAdminEmail } from '../db.js';
import {
  html, setHTML, $, $$, on, toast, confirmDialog, modal, friendlyError, fmtAgo, fmtDateTime, initials, plural, now, fmtCountdown,
} from '../util.js';
import {
  cleanTag, hasTag, withTag, withoutTag, renameTag, tagPatch, tagStats, tagButton, tagTone, mountTagPicker, lookNote, TAG_MAX,
} from '../tags.js';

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

async function editUser(u, allTags) {
  let picker;
  const result = await modal({
    title: 'Edit student',
    body: html`
      <div class="stack">
        <div class="field"><label for="eu-name">Name (shown on rank lists)</label><input class="input" id="eu-name" maxlength="80" value="${u.name}"></div>
        <div class="field"><label for="eu-tag">Tags</label><div id="eu-tags"></div></div>
        <div class="small muted">${u.email}</div>
      </div>`,
    onMount: (m) => { picker = mountTagPicker($('#eu-tags', m), { selected: u.tags, all: allTags, inputId: 'eu-tag' }); },
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Save', variant: 'primary', handler: async (m) => {
        const name = $('#eu-name', m).value.trim();
        if (name.length < 2) { toast('Name is too short.', 'warn'); return false; }
        await adminUpdateUser(u.uid, { name, ...tagPatch(picker.value()) });
        return true;
      } },
    ],
  });
  if (result) toast('Saved.', 'success');
}

async function editTags(u, allTags) {
  let picker;
  const r = await modal({
    title: `Tags for ${u.name}`,
    body: html`<div id="et-tags"></div>`,
    onMount: (m) => { picker = mountTagPicker($('#et-tags', m), { selected: u.tags, all: allTags, inputId: 'et-tag' }); },
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Save tags', variant: 'primary', handler: async () => {
        await adminUpdateUser(u.uid, tagPatch(picker.value()));
        return true;
      } },
    ],
  });
  if (r) toast('Tags saved.', 'success');
}

/** The × on a tag: takes that one tag from one student. */
async function removeTag(u, tag) {
  const left = withoutTag(u.tags, tag);
  const home = lookNote([tag]) ? `${lookNote(left, 'They will then see') || 'They will then see the normal home screen.'} ` : '';
  const ok = await confirmDialog(`${home}Tests already given to them stay. New tests for “${tag}” will not reach them.`,
    { title: `Remove “${tag}” from ${u.name}?`, okLabel: 'Remove tag', danger: true });
  if (ok) await act(() => adminUpdateUser(u.uid, tagPatch(left)), `“${tag}” removed from ${u.name}.`);
}

async function approveWithTags(u, allTags) {
  let picker;
  const r = await modal({
    title: `Approve ${u.name}?`,
    body: html`
      <p class="muted-strong">${u.email}</p>
      <div class="field mt-3"><label for="ap-tag">Tags (optional)</label><div id="ap-tags"></div></div>`,
    onMount: (m) => { picker = mountTagPicker($('#ap-tags', m), { selected: u.tags, all: allTags, inputId: 'ap-tag' }); },
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Approve', variant: 'ok', handler: async () => {
        await adminUpdateUser(u.uid, { status: 'approved', ...tagPatch(picker.value()) });
        return true;
      } },
    ],
  });
  if (r) toast(`${u.name} approved.`, 'success');
}

/** Give one tag to many students at once. `tag` empty → create a new one. Returns the tag name. */
async function editMembers(users, tag) {
  const pool = users.filter((u) => u.status === 'approved').sort((a, b) => a.name.localeCompare(b.name));
  return modal({
    title: tag ? `Who has “${tag}”?` : 'New tag',
    body: html`
      <div class="stack">
        ${tag ? '' : html`<div class="field"><label for="tm-name">Tag name</label><input class="input" id="tm-name" maxlength="${TAG_MAX}" placeholder="e.g. UPSC 2027" autocomplete="off"></div>`}
        ${pool.length ? html`<div class="user-pick">${pool.map((u) => html`
          <label><input type="checkbox" data-tm="${u.uid}" ${tag && hasTag(u.tags, tag) ? 'checked' : ''}>${avatar(u)}
            <span class="grow" style="min-width:0"><span style="font-weight:600">${u.name}</span><br><span class="small muted">${u.email}</span></span></label>`)}</div>`
          : html`<p class="muted-strong">Approve a student first, then you can tag them.</p>`}
      </div>`,
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: tag ? 'Save' : 'Create tag', variant: 'primary', handler: async (m) => {
        const typed = tag || cleanTag($('#tm-name', m).value);
        if (!typed) { toast('Give the tag a name.', 'warn'); return false; }
        const name = tagStats(users).find((t) => hasTag([t.name], typed))?.name || typed;
        const ticked = new Set($$('[data-tm]:checked', m).map((c) => c.dataset.tm));
        if (!tag && !ticked.size) { toast('Select at least one student.', 'warn'); return false; }
        // a "new" tag that already exists only gains students, it never loses any
        const changed = pool.filter((u) => (tag ? hasTag(u.tags, name) !== ticked.has(u.uid) : ticked.has(u.uid) && !hasTag(u.tags, name)));
        await Promise.all(changed.map((u) => adminUpdateUser(u.uid, tagPatch(ticked.has(u.uid) ? withTag(u.tags, name) : withoutTag(u.tags, name)))));
        toast('Tag saved.', 'success');
        return name;
      } },
    ],
  });
}

async function renameTagDialog(users, tag) {
  return modal({
    title: `Rename “${tag}”`,
    body: html`<div class="field"><label for="tr-name">New name</label><input class="input" id="tr-name" maxlength="${TAG_MAX}" value="${tag}" autocomplete="off">
      <div class="help">Changes it for every student. Using the name of another tag joins the two, together with the tests set to follow them.</div></div>`,
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Rename', variant: 'primary', handler: async (m) => {
        const to = cleanTag($('#tr-name', m).value);
        if (!to) { toast('Give the tag a name.', 'warn'); return false; }
        const members = users.filter((u) => hasTag(u.tags, tag));
        await retagExams(tag, to);
        await Promise.all(members.map((u) => adminUpdateUser(u.uid, tagPatch(renameTag(u.tags, tag, to)))));
        toast('Tag renamed.', 'success');
        return to;
      } },
    ],
  });
}

function userHandlers(root, getUsers, getTags) {
  return on(root, 'click', '[data-ua]', async (e, b) => {
    const u = getUsers().find((x) => x.uid === b.dataset.uid);
    if (!u) return;
    const a = b.dataset.ua;
    if (a === 'approve') return approveWithTags(u, getTags());
    if (a === 'quick-approve') return act(() => adminUpdateUser(u.uid, { status: 'approved' }), `${u.name} approved.`);
    if (a === 'edit') return editUser(u, getTags());
    if (a === 'notebook') return act(() => adminUpdateUser(u.uid, { mistakes: !u.mistakes }), `Mistake notebook ${u.mistakes ? 'hidden from' : 'opened for'} ${u.name}.`);
    if (a === 'tags') return editTags(u, getTags());
    if (a === 'untag') return removeTag(u, b.dataset.untag);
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

const tagNames = (users) => tagStats(users).map((t) => t.name);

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
          <a class="card stat" href="#/admin/users" style="color:inherit;text-decoration:none"><div class="label">Students</div><div class="value">${approved.length}</div><div class="hint">${plural(tagNames(approved).length, 'tag')}</div></a>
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

  const off = userHandlers(root, () => users || [], () => tagNames(users || []));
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
  let tag = '';
  let tabChosen = false;

  const draw = () => {
    if (!users) return;
    const counts = { pending: 0, approved: 0, blocked: 0 };
    users.forEach((u) => { counts[u.status] = (counts[u.status] || 0) + 1; });
    if (!tabChosen && !counts.pending) tab = 'approved';
    tabChosen = true;
    const stats = tagStats(users);
    if (tag && !hasTag(tagNames(users), tag)) tag = '';
    const tagged = users.filter((u) => tag && u.status === 'approved' && hasTag(u.tags, tag));
    const q = search.toLowerCase();
    const list = users.filter((u) => (tab === 'all' || u.status === tab)
      && (!tag || hasTag(u.tags, tag))
      && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));

    const searchHadFocus = document.activeElement?.id === 'u-search';
    setHTML(root, html`
      <div class="container">
        <div class="page-head">
          <div><h1>Students</h1><p class="sub">Approve requests, sort students with tags, and remove access.</p></div>
          ${tab === 'pending' && counts.pending > 1 ? html`<button class="btn ok" id="approve-all">Approve all ${counts.pending}</button>` : ''}
        </div>
        <div class="tabs">
          ${[['pending', 'Requests'], ['approved', 'Approved'], ['blocked', 'Blocked'], ['all', 'All']].map(([k, l]) => html`
            <button class="${tab === k ? 'active' : ''}" data-tab="${k}">${l} (${k === 'all' ? users.length : counts[k] || 0})</button>`)}
        </div>
        <div class="toolbar">
          <input class="input" id="u-search" type="search" placeholder="Search name or e-mail" value="${search}">
        </div>
        <section class="tag-bar" aria-label="Tags">
          <div class="tag-row">
            ${stats.map((t) => tagButton(t.name, 'tag', { on: hasTag([t.name], tag), count: t.count, title: 'Show only these students' }))}
            <button type="button" class="tag-add" id="tag-create">+ New tag</button>
          </div>
          ${tag ? html`<div class="tag-tools">
            <span>${lookNote([tag], 'These students get') || `Showing students tagged “${tag}”.`}</span>
            <button type="button" class="btn secondary sm" id="tag-members">Add or remove students</button>
            <button type="button" class="btn secondary sm" id="tag-notebook">Mistake notebook: turn ${tagged.every((u) => u.mistakes) ? 'off' : 'on'} for all</button>
            <button type="button" class="btn ghost sm" id="tag-rename">Rename</button>
            <button type="button" class="btn ghost sm" id="tag-delete">Delete tag</button>
            <button type="button" class="btn ghost sm" id="tag-clear">Show everyone</button>
          </div>` : ''}
        </section>
        <div class="card">
          ${list.length ? html`<div class="table-wrap"><table class="table">
            <thead><tr><th>Student</th><th>Tags</th><th>Mistake notebook</th><th>Status</th><th>Joined</th><th>Last seen</th><th class="num">Actions</th></tr></thead>
            <tbody>${list.map((u) => html`
              <tr>
                <td><div class="person">${avatar(u)}<div style="min-width:0"><div class="n">${u.name}</div><div class="e">${u.email}</div></div></div></td>
                <td><div class="tag-row tag-cell">${u.tags.map((t) => html`<span class="tag-pair">${tagButton(t, 'tag', { on: hasTag([t], tag), title: 'Show only these students' })}<button type="button" class="tag-x ${tagTone(t)}" data-ua="untag" data-uid="${u.uid}" data-untag="${t}" title="Remove this tag" aria-label="Remove tag ${t} from ${u.name}">×</button></span>`)}${u.status === 'approved' ? html`<button type="button" class="tag-add" data-ua="tags" data-uid="${u.uid}" aria-label="Change tags for ${u.name}">${u.tags.length ? '+' : '+ Tag'}</button>` : ''}</div></td>
                <td>${u.status === 'approved' ? html`<button type="button" class="switch" role="switch" aria-checked="${String(u.mistakes)}" aria-label="Mistake notebook for ${u.name}" data-ua="notebook" data-uid="${u.uid}"><i></i>${u.mistakes ? 'On' : 'Off'}</button>` : ''}</td>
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
    $$('[data-tag]', root).forEach((b) => { b.onclick = () => { tag = hasTag([tag], b.dataset.tag) ? '' : b.dataset.tag; draw(); }; });
    $('#tag-create', root).onclick = async () => {
      const t = await editMembers(users, '');
      if (t) { tag = t; tab = 'approved'; draw(); }
    };
    if (tag) {
      $('#tag-clear', root).onclick = () => { tag = ''; draw(); };
      $('#tag-notebook', root).onclick = () => {
        const mistakes = !tagged.every((u) => u.mistakes);
        act(() => Promise.all(tagged.filter((u) => u.mistakes !== mistakes).map((u) => adminUpdateUser(u.uid, { mistakes }))),
          `Mistake notebook ${mistakes ? 'opened for' : 'hidden from'} ${plural(tagged.length, 'student')}.`);
      };
      $('#tag-members', root).onclick = () => editMembers(users, tag);
      $('#tag-rename', root).onclick = async () => { const t = await renameTagDialog(users, tag); if (t) { tag = t; draw(); } };
      $('#tag-delete', root).onclick = async () => {
        const t = tag;
        const members = users.filter((u) => hasTag(u.tags, t));
        if (!(await confirmDialog(`“${t}” will be removed from ${plural(members.length, 'student')}. The students and their tests stay.`, { title: 'Delete this tag?', okLabel: 'Delete tag', danger: true }))) return;
        await act(async () => {
          await retagExams(t, '');
          await Promise.all(members.map((u) => adminUpdateUser(u.uid, tagPatch(withoutTag(u.tags, t)))));
        }, 'Tag deleted.');
      };
    }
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

  const off = userHandlers(root, () => users || [], () => tagNames(users || []));
  const unsub = watchAllUsers((u) => { users = u; draw(); }, (e) => toast(friendlyError(e), 'error'));
  return () => { off(); unsub(); };
}

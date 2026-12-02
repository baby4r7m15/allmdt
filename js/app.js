// Fill these two in from Supabase > Project Settings > API. The anon key is safe to expose; RLS protects the data.
const SUPABASE_URL = 'https://gwpxlxdwbzsgbdrsiwsb.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_oEVXmqKthoEh4kOeHeXLJg_hykSpBV3';

const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const STATUSES = ['new', 'assigned', 'en_route', 'on_site', 'done'];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const opts = (list, label) => list.map(x => `<option value="${esc(x.id)}">${esc(label(x))}</option>`).join('');

const mo = new Date().getMonth();
document.documentElement.dataset.season = mo >= 2 && mo <= 4 ? 'spring' : mo <= 7 && mo >= 5 ? 'summer' : mo <= 10 && mo >= 8 ? 'autumn' : 'winter';

let me = null, tab = 'dispatch', D = {}, editing = null, chan = null, rt = null;
const dismissed = new Set();
const DISPATCH = ['owner', 'ops', 'hr', 'manager', 'fleet'], RANKS = [...DISPATCH, 'trainer', 'staff'];
const rankLabel = r => !r ? 'Staff' : (r === 'ops' || r === 'hr') ? r.toUpperCase() : r[0].toUpperCase() + r.slice(1);
const emp = id => D.employees.find(e => e.id === id) || {};
const isDisp = () => me && DISPATCH.includes(me.rank);
async function fn(body) {
  const { error } = await db.functions.invoke('manage-employee', { body });
  if (!error) return true;
  const j = error.context ? await error.context.json().catch(() => null) : null;
  alert((j && j.error) || error.message);
  return false;
}

async function boot() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) { $('#nav').hidden = true; return showLogin(); }
  const { data } = await db.from('employees').select('*').eq('id', session.user.id).maybeSingle();
  if (!data) { await db.auth.signOut(); return showLogin('This account is not set up as an employee.'); }
  me = { ...data, email: session.user.email }; $('#nav').hidden = false; load(); subscribe();
}

function showLogin(msg = '') {
  $('#app').innerHTML = `<div class="hud-panel" style="max-width:420px;margin:40px auto"><h2>Employee sign in</h2>
  <form id="login" class="stack"><label>Email<input name="email" type="email" required autocomplete="username"></label>
  <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
  <button class="btn primary">Sign in</button><div id="msg">${esc(msg)}</div></form></div>`;
}

async function load() {
  const [c, e, k, a, ph, lg] = await Promise.all([
    db.from('customers').select('*').order('name'),
    db.from('employees').select('*').order('name'),
    db.from('calls').select('*').order('created_at', { ascending: false }),
    db.from('call_assignments').select('*'),
    db.from('employee_phones').select('*'),
    db.from('call_log').select('*').order('assigned_at', { ascending: false }).limit(200)]);
  D = { customers: c.data || [], employees: (e.data || []).map(x => ({ ...x, phone: ((ph.data || []).find(p => p.employee_id === x.id) || {}).phone })), calls: k.data || [], assign: a.data || [], log: lg.data || [] };
  $('#nav-log').hidden = !isDisp();
  me = { ...me, ...(D.employees.find(x => x.id === me.id) || {}) };
  document.querySelectorAll('[data-tab]').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#app').innerHTML = { log: viewLog, account: viewAccount, active: viewActive, dispatch: viewCalls, customers: viewCustomers, employees: viewCrew }[tab]();
  checkAlerts();
}

const stLabel = s => s.replace('_', ' ');
const when = k => k.scheduled_at ? new Date(k.scheduled_at).toLocaleString() : 'Unscheduled';
const crewOf = id => D.assign.filter(a => a.call_id === id).map(a => (D.employees.find(e => e.id === a.employee_id) || {}).name).filter(Boolean);
const loc = iso => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

const cid = k => 'C-' + String(k.call_number || 0).padStart(4, '0');
const UNIT = ['assigned', 'en_route', 'on_site', 'cleared'];
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const avatar = (e, size = '') => `<span class="av r-${e.rank} ${size}">${e.avatar_url ? `<img src="${esc(e.avatar_url)}" alt="">` : esc(initials(e.name))}</span>`;

const mapUrl = a => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a || '');
const mapLink = a => a ? `<a href="${mapUrl(a)}" target="_blank" rel="noopener">${esc(a)}</a>` : '';
const tel = p => p ? `<a href="tel:${esc(p)}">${esc(p)}</a>` : '';

function checkAlerts() {
  if ($('#modal') || !me) return;
  const a = D.assign.find(x => x.employee_id === me.id && !x.acknowledged_at && x.status !== 'cleared' && !dismissed.has(x.call_id));
  if (a) showModal(a);
}

function showModal(a) {
  const k = D.calls.find(x => x.id === a.call_id); if (!k) return;
  const c = D.customers.find(x => x.id === k.customer_id) || {};
  const m = document.createElement('div'); m.id = 'modal';
  m.innerHTML = `<div class="hud-panel s-${k.status}" role="dialog" aria-modal="true" aria-label="Call assignment"><p class="mono meta">${cid(k)} | New assignment</p><h2>${esc(k.service)}</h2>
    <p class="meta">${esc(c.name)} ${c.phone ? '| ' + tel(c.phone) : ''}</p><p class="meta">${mapLink(c.address)}</p><p class="meta">${when(k)}</p>${k.notes ? `<p class="meta">${esc(k.notes)}</p>` : ''}
    <p><a class="btn secondary" href="${mapUrl(c.address)}" target="_blank" rel="noopener">Google Maps</a> <a class="btn secondary" href="https://maps.apple.com/?q=${encodeURIComponent(c.address || '')}" target="_blank" rel="noopener">Apple Maps</a></p>
    <label>My status<select data-unit="${k.id}|${me.id}">${UNIT.map(s => `<option value="${s}" ${s === a.status ? 'selected' : ''}>${stLabel(s)}</option>`).join('')}</select></label>
    <p style="margin-top:12px"><button class="btn primary" data-ack="${k.id}">Got it</button></p></div>`;
  document.body.appendChild(m);
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}

function subscribe() {
  if (chan) return;
  chan = db.channel('mdt').on('postgres_changes', { event: '*', schema: 'public' }, p => {
    const mine = p.table === 'call_assignments' && p.eventType === 'INSERT' && p.new.employee_id === me.id;
    clearTimeout(rt);
    rt = setTimeout(() => { const a = document.activeElement; if (mine || !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName))) load(); }, 400);
  }).subscribe();
}

function unitRows(k, edit) {
  return D.assign.filter(a => a.call_id === k.id).map(a => {
    const e = emp(a.employee_id), can = edit && (a.employee_id === me.id || isDisp());
    return `<div class="unit"><span class="chip r-${e.rank}" title="${rankLabel(e.rank)}">${avatar(e, 'sm')}${esc(e.name)}</span><span class="badge s-${a.status}">${stLabel(a.status)}</span>
      ${can ? `<select data-unit="${k.id}|${a.employee_id}" aria-label="Unit status">${UNIT.map(s => `<option value="${s}" ${s === a.status ? 'selected' : ''}>${stLabel(s)}</option>`).join('')}</select>` : ''}
      ${edit && isDisp() ? `<button class="chip" data-unassign="${k.id}|${a.employee_id}" aria-label="Remove from call">x</button>` : ''}</div>`;
  }).join('') || '<p class="meta">No crew assigned</p>';
}

function viewActive() {
  const list = D.calls.filter(k => k.status !== 'done').sort((a, b) => (a.scheduled_at || '9').localeCompare(b.scheduled_at || '9'));
  const legend = STATUSES.map(s => `<span class="badge s-${s}">${stLabel(s)}</span>`).join('');
  const cards = list.map(k => {
    const c = D.customers.find(x => x.id === k.customer_id) || {};
    return `<div class="hud-panel s-${k.status}"><p class="mono meta">${cid(k)}</p><span class="badge s-${k.status}">${stLabel(k.status)}</span><h3>${esc(k.service)}</h3>
      <p class="meta">${esc(c.name)} | ${mapLink(c.address)}</p><p class="meta">${when(k)}</p>${unitRows(k, false)}</div>`;
  }).join('');
  return `<div class="section-head"><h2>Active calls</h2><div>${legend}</div></div><div class="grid">${cards || '<p class="meta">No active calls.</p>'}</div>`;
}

function viewCalls() {
  const form = isDisp() ? `<div class="hud-panel"><h3>New call</h3><form id="new-call" class="stack row">
    <label>Customer<select name="customer_id" required>${opts(D.customers, c => c.name)}</select></label>
    <label>Service<input name="service" required placeholder="Mow, edge, leaf cleanup"></label>
    <label>Scheduled<input name="scheduled_at" type="datetime-local"></label>
    <label>Notes<input name="notes"></label><button class="btn primary">Create call</button></form></div>` : '';
  const cards = D.calls.map(k => {
    if (editing === k.id) return `<div class="hud-panel s-${k.status}"><h3>Edit call ${cid(k)}</h3><form id="edit-call" data-id="${k.id}" class="stack">
      <label>Customer<select name="customer_id">${D.customers.map(x => `<option value="${esc(x.id)}" ${x.id === k.customer_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>Service<input name="service" required value="${esc(k.service)}"></label>
      <label>Scheduled<input name="scheduled_at" type="datetime-local" value="${loc(k.scheduled_at)}"></label>
      <label>Notes<input name="notes" value="${esc(k.notes)}"></label>
      <button class="btn primary">Save changes</button><button type="button" class="btn secondary" data-cancel>Cancel</button></form></div>`;
    const c = D.customers.find(x => x.id === k.customer_id) || {}, crew = D.assign.filter(a => a.call_id === k.id);
    const free = D.employees.filter(e => !crew.some(a => a.employee_id === e.id));
    return `<div class="hud-panel s-${k.status}"><p class="mono meta">${cid(k)}</p><span class="badge s-${k.status}">${stLabel(k.status)}</span><h3>${esc(k.service)}</h3>
      <p class="meta">${esc(c.name)} | ${tel(c.phone)}</p><p class="meta">${mapLink(c.address)}</p>
      <p class="meta">${when(k)}</p>${k.notes ? `<p class="meta">${esc(k.notes)}</p>` : ''}
      ${isDisp() ? `<label>Call status<select data-status="${k.id}">${STATUSES.map(s => `<option ${s === k.status ? 'selected' : ''} value="${s}">${stLabel(s)}</option>`).join('')}</select></label>` : ''}
      <div style="margin-top:12px">${unitRows(k, true)}</div>
      ${isDisp() ? `<label>Assign<select data-assign="${k.id}"><option value="">Choose employee</option>${opts(free, e => `${e.name} (${rankLabel(e.rank)})`)}</select></label>
      <p style="margin-top:12px"><button class="btn secondary" data-edit="${k.id}">Edit</button> <button class="btn secondary" data-del="calls|${k.id}">Delete</button></p>` : ''}</div>`;
  }).join('');
  return `<div class="section-head"><h2>Calls</h2></div>${form}<div class="grid">${cards || '<p class="meta">No calls yet.</p>'}</div>`;
}

const logRow = (l, who) => {
  const dur = l.ended_at ? Math.max(1, Math.round((new Date(l.ended_at) - new Date(l.assigned_at)) / 60000)) + ' min' : 'in progress';
  return `<div class="unit"><span class="mono meta">C-${String(l.call_number || 0).padStart(4, '0')}</span><span class="badge s-${l.status}">${stLabel(l.status || 'assigned')}</span>
    <span class="meta">${who ? esc(l.employee_name) + ' | ' : ''}${new Date(l.assigned_at).toLocaleString()} | ${esc(l.service)} | ${esc(l.customer_name)} | ${dur}${l.end_reason && l.end_reason !== 'cleared' ? ' | ' + esc(l.end_reason) : ''}</span></div>`;
};
const callLog = () => D.log.filter(l => l.employee_id === me.id).slice(0, 50).map(l => logRow(l, false)).join('') || '<p class="meta">No calls yet.</p>';
const viewLog = () => `<div class="section-head"><h2>Call log</h2></div><div class="hud-panel">${D.log.slice(0, 100).map(l => logRow(l, true)).join('') || '<p class="meta">No calls logged yet.</p>'}</div>`;

function viewAccount() {
  const active = D.assign.filter(a => a.employee_id === me.id && a.status !== 'cleared').length;
  return `<div class="section-head"><h2>My account</h2></div><div class="grid">
    <div class="hud-panel r-${me.rank}">${avatar(me, 'lg')}<h3>${esc(me.name)}</h3><p class="meta">${rankLabel(me.rank)} | ${esc(me.email)}</p><p class="meta">${active} active call assignments</p>
      <form id="avatar-form" class="stack"><label>Profile icon<input type="file" name="icon" accept="image/*" required></label><button class="btn primary">Upload icon</button></form></div>
    <div class="hud-panel"><h3>Profile</h3><form id="profile" class="stack"><label>Display name<input name="name" required value="${esc(me.name)}"></label>
      <label>Phone<input name="phone" type="tel" value="${esc(me.phone)}"></label><button class="btn primary">Save profile</button></form></div>
    <div class="hud-panel"><h3>Change password</h3><form id="pw" class="stack"><label>New password<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><button class="btn primary">Update password</button></form></div></div>
    <div class="hud-panel" style="margin-top:22px"><h3>Call log</h3>${callLog()}</div>`;
}

async function resize(file) {
  const img = await createImageBitmap(file), n = 256, m = Math.min(img.width, img.height), c = document.createElement('canvas');
  c.width = c.height = n;
  c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, n, n);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
}

function viewCustomers() {
  const form = isDisp() ? `<div class="hud-panel"><h3>New customer</h3><form id="new-customer" class="stack row">
    <label>Name<input name="name" required></label><label>Phone<input name="phone" type="tel"></label>
    <label>Address<input name="address"></label><label>Notes<input name="notes"></label><button class="btn primary">Add customer</button></form></div>` : '';
  return `<div class="section-head"><h2>Customers</h2></div>${form}<div class="grid">${D.customers.map(c => `<div class="hud-panel"><h3>${esc(c.name)}</h3>
    <p class="meta">${esc(c.phone)}</p><p class="meta">${esc(c.address)}</p><p class="meta">${esc(c.notes)}</p>${isDisp() ? `<p style="margin-top:12px"><button class="btn secondary" data-del="customers|${c.id}">Delete</button></p>` : ''}</div>`).join('') || '<p class="meta">No customers visible.</p>'}</div>`;
}

function viewCrew() {
  const rankOpts = sel => RANKS.map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${rankLabel(r)}</option>`).join('');
  const form = isDisp() ? `<div class="hud-panel"><h3>Add employee</h3><form id="new-emp" class="stack row">
    <label>Name<input name="name" required></label><label>Email<input name="email" type="email" required></label><label>Phone<input name="phone" type="tel"></label>
    <label>Temporary password<input name="password" type="text" minlength="6" required></label>
    <label>Rank<select name="rank">${rankOpts('staff')}</select></label><button class="btn primary">Add employee</button></form></div>` : '';
  const legend = RANKS.map(r => `<span class="chip r-${r}">${rankLabel(r)}</span>`).join('');
  const live = e => {
    const rows = D.assign.filter(a => a.employee_id === e.id && a.status !== 'cleared').map(a => {
      const k = D.calls.find(x => x.id === a.call_id); if (!k || k.status === 'done') return '';
      const c = D.customers.find(x => x.id === k.customer_id) || {};
      return `<div class="unit"><span class="mono meta">${cid(k)}</span><span class="badge s-${a.status}">${stLabel(a.status)}</span><span class="meta">${esc(k.service)} | ${esc(c.name)} | ${mapLink(c.address)} | ${tel(c.phone)}</span></div>`;
    }).join('');
    return rows || '<p class="meta">Available</p>';
  };
  const cards = D.employees.slice().sort((a, b) => RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || a.name.localeCompare(b.name)).map(e => `<div class="hud-panel r-${e.rank}">${avatar(e)}<h3 style="display:inline">${esc(e.name)}</h3>
    <p class="meta">${rankLabel(e.rank)}${e.phone ? ' | ' + tel(e.phone) : (isDisp() || e.id === me.id ? ' | No phone on file' : '')}</p>
    ${isDisp() ? live(e) : ''}
    ${isDisp() && e.id !== me.id ? `<label>Phone<input type="tel" data-phone="${e.id}" value="${esc(e.phone)}"></label>
    <label>Rank<select data-rank="${e.id}">${rankOpts(e.rank)}</select></label>
    <p style="margin-top:12px"><button class="btn secondary" data-delemp="${e.id}">Remove</button></p>` : ''}</div>`).join('');
  return `<div class="section-head"><h2>${isDisp() ? 'Crew status' : 'Employees'}</h2><div>${legend}</div></div>${form}<div class="grid">${cards}</div>`;
}

document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'login') {
    const { error } = await db.auth.signInWithPassword({ email: v.email, password: v.password });
    if (error) { $('#msg').textContent = error.message; return; }
    return boot();
  }
  if (f.id === 'new-call') { v.scheduled_at = v.scheduled_at ? new Date(v.scheduled_at).toISOString() : null; await db.from('calls').insert(v); }
  if (f.id === 'edit-call') { v.scheduled_at = v.scheduled_at ? new Date(v.scheduled_at).toISOString() : null; await db.from('calls').update(v).eq('id', f.dataset.id); editing = null; }
  if (f.id === 'profile') { await db.from('employees').update({ name: v.name }).eq('id', me.id); await db.from('employee_phones').upsert({ employee_id: me.id, phone: v.phone || null }); }
  if (f.id === 'pw') { const { error } = await db.auth.updateUser({ password: v.password }); alert(error ? error.message : 'Password updated.'); f.reset(); }
  if (f.id === 'avatar-form') {
    const file = f.elements.icon.files[0];
    if (file) try {
      const path = `${me.id}/avatar.jpg`;
      const up = await db.storage.from('avatars').upload(path, await resize(file), { upsert: true, contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      await db.from('employees').update({ avatar_url: db.storage.from('avatars').getPublicUrl(path).data.publicUrl + '?v=' + Date.now() }).eq('id', me.id);
    } catch (err) { alert(err.message || 'Upload failed'); }
  }
  if (f.id === 'new-emp') await fn(v);
  if (f.id === 'new-customer') await db.from('customers').insert(v);
  load();
});

document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.dataset.rank) await db.from('employees').update({ rank: t.value }).eq('id', t.dataset.rank);
  else if (t.dataset.phone) await db.from('employee_phones').upsert({ employee_id: t.dataset.phone, phone: t.value || null });
  else if (t.dataset.status) await db.from('calls').update({ status: t.value }).eq('id', t.dataset.status);
  else if (t.dataset.unit) {
    const [c, e] = t.dataset.unit.split('|');
    const { error } = await db.from('call_assignments').update({ status: t.value }).eq('call_id', c).eq('employee_id', e);
    if (error) alert(error.message);
  } else if (t.dataset.assign && t.value) {
    await db.from('call_assignments').insert({ call_id: t.dataset.assign, employee_id: t.value });
    await db.from('calls').update({ status: 'assigned' }).eq('id', t.dataset.assign).eq('status', 'new');
  } else return;
  load();
});

document.addEventListener('click', async ev => {
  const t = ev.target.closest('[data-tab],[data-unassign],[data-edit],[data-cancel],[data-del],[data-delemp],[data-ack],#logout'); if (!t) return;
  ev.preventDefault();
  if (t.id === 'logout') { if (chan) { db.removeChannel(chan); chan = null; } $('#modal')?.remove(); await db.auth.signOut(); me = null; return boot(); }
  if (t.dataset.tab) { tab = t.dataset.tab; editing = null; return load(); }
  if (t.dataset.edit) { editing = t.dataset.edit; return load(); }
  if ('cancel' in t.dataset) { editing = null; return load(); }
  if (t.dataset.ack) {
    dismissed.add(t.dataset.ack);
    await db.from('call_assignments').update({ acknowledged_at: new Date().toISOString() }).eq('call_id', t.dataset.ack).eq('employee_id', me.id);
    $('#modal')?.remove();
    return load();
  }
  if (t.dataset.delemp) {
    if (!confirm('Remove this employee? They lose portal access and are taken off all calls.')) return;
    await fn({ action: 'delete', id: t.dataset.delemp });
    return load();
  }
  if (t.dataset.del) {
    const [table, id] = t.dataset.del.split('|');
    if (!confirm(table === 'customers' ? 'Delete this customer and all of their calls? This cannot be undone.' : 'Delete this call? This cannot be undone.')) return;
    const { error } = await db.from(table).delete().eq('id', id);
    if (error) alert(error.message);
    return load();
  }
  const [call, emp] = t.dataset.unassign.split('|');
  await db.from('call_assignments').delete().eq('call_id', call).eq('employee_id', emp);
  load();
});

boot();
setInterval(() => { if (me && tab === 'active') load(); }, 30000);

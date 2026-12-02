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

let me = null, tab = 'dispatch', D = {}, editing = null;
const isDisp = () => me && me.role === 'dispatcher';

async function boot() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) { $('#nav').hidden = true; return showLogin(); }
  const { data } = await db.from('employees').select('*').eq('id', session.user.id).maybeSingle();
  if (!data) { await db.auth.signOut(); return showLogin('This account is not set up as an employee.'); }
  me = data; $('#nav').hidden = false; load();
}

function showLogin(msg = '') {
  $('#app').innerHTML = `<div class="hud-panel" style="max-width:420px;margin:40px auto"><h2>Employee sign in</h2>
  <form id="login" class="stack"><label>Email<input name="email" type="email" required autocomplete="username"></label>
  <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
  <button class="btn primary">Sign in</button><div id="msg">${esc(msg)}</div></form></div>`;
}

async function load() {
  const [c, e, k, a] = await Promise.all([
    db.from('customers').select('*').order('name'),
    db.from('employees').select('*').order('name'),
    db.from('calls').select('*').order('created_at', { ascending: false }),
    db.from('call_assignments').select('*')]);
  D = { customers: c.data || [], employees: e.data || [], calls: k.data || [], assign: a.data || [] };
  document.querySelectorAll('[data-tab]').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#app').innerHTML = { active: viewActive, dispatch: viewCalls, customers: viewCustomers, employees: viewCrew }[tab]();
}

const stLabel = s => s.replace('_', ' ');
const when = k => k.scheduled_at ? new Date(k.scheduled_at).toLocaleString() : 'Unscheduled';
const crewOf = id => D.assign.filter(a => a.call_id === id).map(a => (D.employees.find(e => e.id === a.employee_id) || {}).name).filter(Boolean);
const loc = iso => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

function viewActive() {
  const list = D.calls.filter(k => k.status !== 'done').sort((a, b) => (a.scheduled_at || '9').localeCompare(b.scheduled_at || '9'));
  const legend = STATUSES.map(s => `<span class="badge s-${s}">${stLabel(s)}</span>`).join('');
  const cards = list.map(k => {
    const c = D.customers.find(x => x.id === k.customer_id) || {};
    return `<div class="hud-panel s-${k.status}"><span class="badge s-${k.status}">${stLabel(k.status)}</span><h3>${esc(k.service)}</h3>
      <p class="meta">${esc(c.name)} | ${esc(c.address)}</p><p class="meta">${when(k)}</p>
      <p class="meta">Crew: ${esc(crewOf(k.id).join(', ') || 'unassigned')}</p></div>`;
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
    if (editing === k.id) return `<div class="hud-panel s-${k.status}"><h3>Edit call</h3><form id="edit-call" data-id="${k.id}" class="stack">
      <label>Customer<select name="customer_id">${D.customers.map(x => `<option value="${esc(x.id)}" ${x.id === k.customer_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>Service<input name="service" required value="${esc(k.service)}"></label>
      <label>Scheduled<input name="scheduled_at" type="datetime-local" value="${loc(k.scheduled_at)}"></label>
      <label>Notes<input name="notes" value="${esc(k.notes)}"></label>
      <button class="btn primary">Save changes</button><button type="button" class="btn secondary" data-cancel>Cancel</button></form></div>`;
    const c = D.customers.find(x => x.id === k.customer_id) || {}, crew = D.assign.filter(a => a.call_id === k.id);
    const chips = crew.map(a => `<span class="chip">${esc((D.employees.find(e => e.id === a.employee_id) || {}).name)}${isDisp() ? `<button data-unassign="${k.id}|${a.employee_id}" aria-label="Remove">x</button>` : ''}</span>`).join('');
    const free = D.employees.filter(e => !crew.some(a => a.employee_id === e.id));
    return `<div class="hud-panel s-${k.status}"><span class="badge s-${k.status}">${stLabel(k.status)}</span><h3>${esc(k.service)}</h3>
      <p class="meta">${esc(c.name)} | ${esc(c.phone)}</p><p class="meta">${esc(c.address)}</p>
      <p class="meta">${when(k)}</p>${k.notes ? `<p class="meta">${esc(k.notes)}</p>` : ''}
      <label>Status<select data-status="${k.id}">${STATUSES.map(s => `<option ${s === k.status ? 'selected' : ''} value="${s}">${stLabel(s)}</option>`).join('')}</select></label>
      <p style="margin-top:12px">${chips || '<span class="meta">No crew assigned</span>'}</p>
      ${isDisp() ? `<label>Assign<select data-assign="${k.id}"><option value="">Choose employee</option>${opts(free, e => e.name)}</select></label>
      <p style="margin-top:12px"><button class="btn secondary" data-edit="${k.id}">Edit</button> <button class="btn secondary" data-del="calls|${k.id}">Delete</button></p>` : ''}</div>`;
  }).join('');
  return `<div class="section-head"><h2>Calls</h2></div>${form}<div class="grid">${cards || '<p class="meta">No calls yet.</p>'}</div>`;
}

function viewCustomers() {
  const form = isDisp() ? `<div class="hud-panel"><h3>New customer</h3><form id="new-customer" class="stack row">
    <label>Name<input name="name" required></label><label>Phone<input name="phone" type="tel"></label>
    <label>Address<input name="address"></label><label>Notes<input name="notes"></label><button class="btn primary">Add customer</button></form></div>` : '';
  return `<div class="section-head"><h2>Customers</h2></div>${form}<div class="grid">${D.customers.map(c => `<div class="hud-panel"><h3>${esc(c.name)}</h3>
    <p class="meta">${esc(c.phone)}</p><p class="meta">${esc(c.address)}</p><p class="meta">${esc(c.notes)}</p>${isDisp() ? `<p style="margin-top:12px"><button class="btn secondary" data-del="customers|${c.id}">Delete</button></p>` : ''}</div>`).join('') || '<p class="meta">No customers visible.</p>'}</div>`;
}

function viewCrew() {
  return `<div class="section-head"><h2>Crew</h2></div><div class="grid">${D.employees.map(e => `<div class="hud-panel"><h3>${esc(e.name)}</h3>
    <p class="meta">${esc(e.role)} | ${D.assign.filter(a => a.employee_id === e.id).length} active assignments</p></div>`).join('')}</div>`;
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
  if (f.id === 'new-customer') await db.from('customers').insert(v);
  load();
});

document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.dataset.status) await db.from('calls').update({ status: t.value }).eq('id', t.dataset.status);
  else if (t.dataset.assign && t.value) {
    await db.from('call_assignments').insert({ call_id: t.dataset.assign, employee_id: t.value });
    await db.from('calls').update({ status: 'assigned' }).eq('id', t.dataset.assign).eq('status', 'new');
  } else return;
  load();
});

document.addEventListener('click', async ev => {
  const t = ev.target.closest('[data-tab],[data-unassign],[data-edit],[data-cancel],[data-del],#logout'); if (!t) return;
  ev.preventDefault();
  if (t.id === 'logout') { await db.auth.signOut(); me = null; return boot(); }
  if (t.dataset.tab) { tab = t.dataset.tab; editing = null; return load(); }
  if (t.dataset.edit) { editing = t.dataset.edit; return load(); }
  if ('cancel' in t.dataset) { editing = null; return load(); }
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

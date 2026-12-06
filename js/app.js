const CONFIGURED = typeof SUPABASE_URL !== 'undefined' && typeof SUPABASE_ANON_KEY !== 'undefined' && !/YOUR-/.test(SUPABASE_URL + SUPABASE_ANON_KEY);
const db = CONFIGURED ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
const CALL_ST = ['new', 'assigned', 'en_route', 'on_site', 'done'], UNIT_ST = ['assigned', 'en_route', 'on_site', 'cleared'];
const LBL = { new: 'NEW', assigned: 'ASSIGNED', en_route: 'EN ROUTE', on_site: 'ON SITE', done: 'DONE', cleared: 'CLEARED' };
const DISPATCH = ['owner', 'ops', 'hr', 'manager', 'fleet'], RANKS = [...DISPATCH, 'trainer', 'staff'];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const opts = (l, f) => l.map(x => `<option value="${esc(x.id)}">${esc(f(x))}</option>`).join('');
const rankLabel = r => !r ? 'STAFF' : r.toUpperCase();
const cid = k => 'C-' + String(k.call_number || 0).padStart(4, '0');
const fmt = i => i ? new Date(i).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '--';
const toLocal = i => { if (!i) return ''; const d = new Date(i); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const mapUrl = a => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a || '');
const mapLink = a => a ? `<a href="${mapUrl(a)}" target="_blank" rel="noopener">${esc(a)}</a>` : '';
const tel = p => p ? `<a href="tel:${esc(p)}">${esc(p)}</a>` : '';
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const avatar = (e, size = '') => `<span class="av r-${e.rank} ${size}">${e.avatar_url ? `<img src="${esc(e.avatar_url)}" alt="">` : esc(initials(e.name))}</span>`;

const mo = new Date().getMonth();
document.documentElement.dataset.season = mo >= 2 && mo <= 4 ? 'spring' : mo <= 7 && mo >= 5 ? 'summer' : mo <= 10 && mo >= 8 ? 'autumn' : 'winter';
const tick = () => { $('#clock').textContent = fmt(new Date()); }; tick(); setInterval(tick, 15000);

let me = null, tab = 'calls', D = {}, sel = null, mode = null, showClosed = false, chan = null, rt = null;
const dismissed = new Set();
const isDisp = () => me && DISPATCH.includes(me.rank);
const emp = id => D.employees.find(e => e.id === id) || {};
const custOf = id => D.customers.find(x => x.id === id) || {};
const unitsOf = id => D.assign.filter(a => a.call_id === id);
const mine = k => unitsOf(k.id).find(a => a.employee_id === me.id);
const typing = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA)$/.test(a.tagName); };

async function boot() {
  if (!CONFIGURED) { $('#app').innerHTML = '<div class="hud-panel"><h3>SETUP NEEDED</h3><p class="meta">Open js/config.js in the repo and paste your Supabase project URL and publishable key, then reload.</p></div>'; return; }
  try {
    const { data: { session } } = await db.auth.getSession();
    if (!session) { $('#nav').hidden = true; return showLogin(); }
    const { data } = await db.from('employees').select('*').eq('id', session.user.id).maybeSingle();
    if (!data) { await db.auth.signOut(); return showLogin('This account is not set up as an employee.'); }
    me = { ...data, email: session.user.email }; $('#nav').hidden = false;
    await load(); subscribe();
  } catch (err) {
    $('#app').innerHTML = `<div class="hud-panel"><h3>CONNECTION PROBLEM</h3><p class="meta">${esc(err.message)}</p><button class="btn primary" onclick="boot()">Retry</button></div>`;
  }
}

function showLogin(msg = '') {
  $('#who').innerHTML = '';
  $('#app').innerHTML = `<div class="hud-panel" style="max-width:420px;margin:30px auto"><h2>EMPLOYEE SIGN IN</h2>
  <form id="login" class="stack"><label>Email<input name="email" type="email" required autocomplete="username"></label>
  <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
  <button class="btn primary">Sign in</button><div id="msg">${esc(msg)}</div></form></div>`;
}

async function load() {
  if (!me) return;
  const q = t => db.from(t).select('*');
  const [c, e, k, a, ph, lg] = await Promise.all([q('customers').order('name'), q('employees').order('name'), q('calls').order('call_number', { ascending: false }), q('call_assignments'), q('employee_phones'), q('call_log').order('assigned_at', { ascending: false }).limit(200)]);
  D = { customers: c.data || [], employees: (e.data || []).map(x => ({ ...x, phone: ((ph.data || []).find(p => p.employee_id === x.id) || {}).phone })), calls: k.data || [], assign: a.data || [], log: lg.data || [] };
  me = { ...me, ...(D.employees.find(x => x.id === me.id) || {}) };
  render();
}

function render() {
  document.querySelectorAll('[data-tab]').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#who').innerHTML = `${avatar(me, 'sm')} ${esc(me.name)} <span class="meta">${rankLabel(me.rank)}</span>`;
  $('#app').innerHTML = { calls: viewCalls, customers: viewCustomers, units: viewUnits, log: viewLog, me: viewMe }[tab]();
  checkAlerts();
}

/* ---------- Calls ---------- */
function openCalls() {
  return D.calls.filter(k => showClosed ? k.status === 'done' : k.status !== 'done' && (isDisp() || (mine(k) && mine(k).status !== 'cleared')));
}

function qrow(k) {
  const c = custOf(k.customer_id), u = unitsOf(k.id).filter(a => a.status !== 'cleared');
  return `<button class="qrow s-${k.status} ${sel === k.id ? 'on' : ''}" data-sel="${k.id}"><span class="mono">${cid(k)}</span><span class="pr p${k.priority}">P${k.priority}</span><b>${esc(k.service)}</b>
    <span class="meta">${esc(k.location || c.address || '')}</span><span class="meta">${u.length ? esc(u.map(a => emp(a.employee_id).name).join(', ')) : 'NO UNITS'}</span></button>`;
}

function callForm(k) {
  const v = k || { priority: 2 };
  return `<div class="hud-panel"><h3>${k ? 'EDIT ' + cid(k) : 'NEW CALL'}</h3><form id="${k ? 'edit-call' : 'new-call'}" data-id="${k ? k.id : ''}" class="stack">
    <label>Customer<select name="customer_id" required>${D.customers.map(x => `<option value="${esc(x.id)}" ${x.id === v.customer_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label>Service<input name="service" required value="${esc(v.service)}"></label>
    <label>Priority<select name="priority">${[1, 2, 3].map(p => `<option value="${p}" ${p === v.priority ? 'selected' : ''}>P${p}${p === 1 ? ' urgent' : p === 3 ? ' low' : ''}</option>`).join('')}</select></label>
    <label>Location (blank = customer address)<input name="location" value="${esc(v.location)}"></label>
    <label>Scheduled<input name="scheduled_at" type="datetime-local" value="${toLocal(v.scheduled_at)}"></label>
    <label>Notes<textarea name="notes" rows="3">${esc(v.notes)}</textarea></label>
    <button class="btn primary">Save</button><button type="button" class="btn secondary" data-cancel>Cancel</button></form></div>`;
}

function detail(k) {
  const c = custOf(k.customer_id), where = k.location || c.address, us = unitsOf(k.id);
  const free = D.employees.filter(e => !us.some(a => a.employee_id === e.id));
  const units = us.map(a => {
    const e = emp(a.employee_id), can = isDisp() || a.employee_id === me.id;
    return `<div class="urow r-${e.rank} ${a.status === 'cleared' ? 'off' : ''}">${avatar(e, 'sm')}<b>${esc(e.name)}</b> <span class="meta">${rankLabel(e.rank)}</span>${isDisp() ? ` <button class="x" data-unassign="${k.id}|${e.id}" aria-label="Remove unit">X</button>` : ''}
      ${can ? `<div class="seg">${UNIT_ST.map(s => `<button class="s-${s} ${s === a.status ? 'on' : ''}" data-unit="${k.id}|${e.id}|${s}">${LBL[s]}</button>`).join('')}</div>` : `<span class="badge s-${a.status}">${LBL[a.status]}</span>`}</div>`;
  }).join('') || '<p class="meta">NO UNITS ATTACHED</p>';
  return `<div class="hud-panel"><button class="btn secondary sm back" data-back>&lt; BACK</button>
    <p class="mono meta">${cid(k)} <span class="pr p${k.priority}">P${k.priority}</span> <span class="badge s-${k.status}">${LBL[k.status]}</span></p>
    <h2>${esc(k.service)}</h2><p class="meta">${esc(c.name)} ${c.phone ? '| ' + tel(c.phone) : ''}</p><p class="meta">${mapLink(where)}</p><p class="meta">SCHED ${fmt(k.scheduled_at)}</p>${k.notes ? `<p class="meta">${esc(k.notes)}</p>` : ''}
    <p><a class="btn secondary sm" href="${mapUrl(where)}" target="_blank" rel="noopener">GOOGLE MAPS</a> <a class="btn secondary sm" href="https://maps.apple.com/?q=${encodeURIComponent(where || '')}" target="_blank" rel="noopener">APPLE MAPS</a></p>
    <h3>UNITS</h3>${units}
    ${isDisp() ? `<label>Attach unit<select data-assign="${k.id}"><option value="">Choose...</option>${opts(free, e => `${e.name} (${rankLabel(e.rank)})`)}</select></label>
    <h3>CALL STATUS</h3><div class="seg">${CALL_ST.map(s => `<button class="s-${s} ${s === k.status ? 'on' : ''}" data-cstatus="${k.id}|${s}">${s === 'done' ? 'CLOSE' : LBL[s]}</button>`).join('')}</div>
    <p><button class="btn secondary sm" data-edit>EDIT</button> <button class="btn secondary sm" data-del="calls|${k.id}">DELETE</button></p>` : ''}</div>`;
}

function viewCalls() {
  const list = openCalls(), k = D.calls.find(x => x.id === sel);
  const q = `<div class="queue"><div class="qhead"><h2>${showClosed ? 'CLOSED' : 'ACTIVE'} (${list.length})</h2><div>${isDisp() ? '<button class="btn primary sm" data-new>+ NEW</button> ' : ''}<button class="btn secondary sm" data-closed>${showClosed ? 'ACTIVE' : 'CLOSED'}</button></div></div>${list.map(qrow).join('') || '<p class="meta">NO CALLS</p>'}</div>`;
  const body = mode === 'new' && isDisp() ? callForm(null) : k ? (mode === 'edit' && isDisp() ? callForm(k) : detail(k)) : '<div class="hud-panel"><p class="meta">SELECT A CALL</p></div>';
  return `<div class="split ${k || mode === 'new' ? 'has-sel' : ''}">${q}<div class="detail">${body}</div></div>`;
}

/* ---------- Customers ---------- */
function custForm(c) {
  return `<form id="${c ? 'edit-cust' : 'new-cust'}" data-id="${c ? c.id : ''}" class="stack"><label>Name<input name="name" required value="${esc(c && c.name)}"></label>
    <label>Phone<input name="phone" type="tel" value="${esc(c && c.phone)}"></label><label>Address<input name="address" value="${esc(c && c.address)}"></label>
    <label>Notes<textarea name="notes" rows="2">${esc(c && c.notes)}</textarea></label><button class="btn primary">Save</button>${c ? `<button type="button" class="btn secondary" data-del="customers|${c.id}">Delete</button>` : ''}</form>`;
}

function viewCustomers() {
  const rows = D.customers.map(c => `<details class="crow" data-s="${esc(`${c.name} ${c.phone || ''} ${c.address || ''}`.toLowerCase())}"><summary><b>${esc(c.name)}</b> <span class="meta">${esc(c.phone)} ${esc(c.address)}</span></summary>
    ${isDisp() ? custForm(c) : `<div class="body"><p class="meta">${tel(c.phone)}</p><p class="meta">${mapLink(c.address)}</p><p class="meta">${esc(c.notes)}</p></div>`}</details>`).join('');
  return `<div class="qhead"><h2>CUSTOMERS (${D.customers.length})</h2></div><input id="search" placeholder="Search name, phone, address" autocomplete="off">
    ${isDisp() ? `<details class="crow"><summary><b>+ NEW CUSTOMER</b></summary>${custForm(null)}</details>` : ''}${rows || '<p class="meta">NONE</p>'}`;
}

/* ---------- Units ---------- */
function viewUnits() {
  const rankOpts = sel => RANKS.map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${rankLabel(r)}</option>`).join('');
  const form = isDisp() ? `<details class="crow"><summary><b>+ ADD EMPLOYEE</b></summary><form id="new-emp" class="stack"><label>Name<input name="name" required></label><label>Email<input name="email" type="email" required></label>
    <label>Phone<input name="phone" type="tel"></label><label>Temporary password<input name="password" type="text" minlength="6" required></label>
    <label>Rank<select name="rank">${rankOpts('staff')}</select></label><button class="btn primary">Add employee</button></form></details>` : '';
  const rows = D.employees.slice().sort((a, b) => RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || a.name.localeCompare(b.name)).map(e => {
    const a = D.assign.find(x => x.employee_id === e.id && x.status !== 'cleared' && (D.calls.find(k => k.id === x.call_id) || {}).status !== 'done'), k = a && D.calls.find(x => x.id === a.call_id);
    const st = isDisp() ? (a ? `<span class="badge s-${a.status}">${LBL[a.status]}</span> <span class="mono meta">${cid(k)}</span>` : '<span class="badge s-cleared">AVAILABLE</span>') : '';
    return `<details class="crow r-${e.rank}"><summary>${avatar(e, 'sm')}<b>${esc(e.name)}</b> <span class="meta">${rankLabel(e.rank)}</span> ${st}</summary><div class="body">
      <p class="meta">${e.phone ? tel(e.phone) : (isDisp() || e.id === me.id ? 'No phone on file' : '')}</p>
      ${k ? `<p><button class="btn secondary sm" data-goto="${k.id}">OPEN ${cid(k)}</button></p>` : ''}
      ${isDisp() && e.id !== me.id ? `<label>Phone<input type="tel" data-phone="${e.id}" value="${esc(e.phone)}"></label><label>Rank<select data-rank="${e.id}">${rankOpts(e.rank)}</select></label>
      <p><button class="btn secondary sm" data-delemp="${e.id}">REMOVE</button></p>` : ''}</div></details>`;
  }).join('');
  return `<div class="qhead"><h2>UNITS (${D.employees.length})</h2></div>${form}${rows}`;
}

/* ---------- Log / Me ---------- */
function viewLog() {
  const rows = D.log.slice(0, 100).map(l => `<div class="urow ${l.end_reason && l.end_reason !== 'cleared' ? 'off' : ''}"><span class="mono">C-${String(l.call_number || 0).padStart(4, '0')}</span> <span class="badge s-${l.status || 'assigned'}">${LBL[l.status] || 'ASSIGNED'}</span>
    <b>${esc(l.service)}</b><p class="meta">${isDisp() ? esc(l.employee_name) + ' | ' : ''}${esc(l.customer_name)} | ${fmt(l.assigned_at)} &rarr; ${l.ended_at ? fmt(l.ended_at) : 'open'}${l.end_reason && l.end_reason !== 'cleared' ? ' | ' + esc(l.end_reason) : ''}</p></div>`).join('');
  return `<div class="qhead"><h2>${isDisp() ? 'CALL LOG' : 'MY CALL LOG'}</h2></div>${rows || '<p class="meta">NO ENTRIES</p>'}`;
}

function viewMe() {
  return `<div class="hud-panel r-${me.rank}">${avatar(me, 'lg')}<h2>${esc(me.name)}</h2><p class="meta">${rankLabel(me.rank)} | ${esc(me.email)}</p><p class="meta">${me.phone ? tel(me.phone) : 'No phone on file'}</p>
    <button class="btn secondary sm" data-logout>SIGN OUT</button></div>
    <details class="crow"><summary><b>PROFILE</b></summary><form id="profile" class="stack"><label>Display name<input name="name" required value="${esc(me.name)}"></label><label>Phone<input name="phone" type="tel" value="${esc(me.phone)}"></label><button class="btn primary">Save</button></form></details>
    <details class="crow"><summary><b>PROFILE ICON</b></summary><form id="avatar-form" class="stack"><label>Image<input type="file" name="icon" accept="image/*" required></label><button class="btn primary">Upload</button></form></details>
    <details class="crow"><summary><b>CHANGE PASSWORD</b></summary><form id="pw" class="stack"><label>New password<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><button class="btn primary">Update</button></form></details>`;
}

async function resize(file) {
  const img = await createImageBitmap(file), n = 256, m = Math.min(img.width, img.height), c = document.createElement('canvas');
  c.width = c.height = n; c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, n, n);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
}

async function fn(body) {
  const { error } = await db.functions.invoke('manage-employee', { body });
  if (!error) return true;
  const j = error.context ? await error.context.json().catch(() => null) : null;
  alert((j && j.error) || error.message); return false;
}

/* ---------- Assignment pop-up ---------- */
function modalHTML(a) {
  const k = D.calls.find(x => x.id === a.call_id), c = custOf(k.customer_id), where = k.location || c.address;
  return `<div class="hud-panel" role="dialog" aria-modal="true"><p class="mono meta">${cid(k)} | NEW ASSIGNMENT</p><h2>${esc(k.service)}</h2>
    <p class="meta">${esc(c.name)} ${c.phone ? '| ' + tel(c.phone) : ''}</p><p class="meta">${mapLink(where)}</p><p class="meta">SCHED ${fmt(k.scheduled_at)}</p>${k.notes ? `<p class="meta">${esc(k.notes)}</p>` : ''}
    <p><a class="btn secondary sm" href="${mapUrl(where)}" target="_blank" rel="noopener">GOOGLE MAPS</a> <a class="btn secondary sm" href="https://maps.apple.com/?q=${encodeURIComponent(where || '')}" target="_blank" rel="noopener">APPLE MAPS</a></p>
    <div class="seg">${UNIT_ST.map(s => `<button class="s-${s} ${s === a.status ? 'on' : ''}" data-unit="${k.id}|${me.id}|${s}">${LBL[s]}</button>`).join('')}</div>
    <p><button class="btn primary" data-ack="${k.id}">GOT IT</button></p></div>`;
}

function checkAlerts() {
  const m = $('#modal');
  if (m) { const a = D.assign.find(x => x.call_id === m.dataset.call && x.employee_id === me.id); if (a && D.calls.some(k => k.id === a.call_id)) m.innerHTML = modalHTML(a); return; }
  const a = D.assign.find(x => x.employee_id === me.id && !x.acknowledged_at && x.status !== 'cleared' && !dismissed.has(x.call_id) && D.calls.some(k => k.id === x.call_id));
  if (!a) return;
  const el = document.createElement('div'); el.id = 'modal'; el.dataset.call = a.call_id; el.innerHTML = modalHTML(a);
  document.body.appendChild(el); if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}

function subscribe() {
  if (chan) return;
  chan = db.channel('mdt').on('postgres_changes', { event: '*', schema: 'public' }, p => {
    const mineIns = p.table === 'call_assignments' && p.eventType === 'INSERT' && p.new.employee_id === me.id;
    clearTimeout(rt); rt = setTimeout(() => { if (mineIns || !typing()) load(); }, 400);
  }).subscribe();
}

/* ---------- Events ---------- */
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, v = Object.fromEntries(new FormData(f)), warn = r => { if (r && r.error) alert(r.error.message); };
  const cu = { name: v.name, phone: v.phone || null, address: v.address || null, notes: v.notes || null };
  if (f.id === 'login') {
    const { error } = await db.auth.signInWithPassword({ email: v.email, password: v.password });
    if (error) { $('#msg').textContent = error.message; return; }
    return boot();
  }
  if (f.id === 'new-call' || f.id === 'edit-call') {
    const row = { customer_id: v.customer_id, service: v.service, priority: +v.priority, location: v.location || null, scheduled_at: v.scheduled_at ? new Date(v.scheduled_at).toISOString() : null, notes: v.notes || null };
    if (f.id === 'new-call') { const r = await db.from('calls').insert(row).select().single(); if (r.error) return alert(r.error.message); sel = r.data.id; }
    else warn(await db.from('calls').update(row).eq('id', f.dataset.id));
    mode = null;
  }
  else if (f.id === 'new-cust') warn(await db.from('customers').insert(cu));
  else if (f.id === 'edit-cust') warn(await db.from('customers').update(cu).eq('id', f.dataset.id));
  else if (f.id === 'new-emp') await fn(v);
  else if (f.id === 'profile') { await db.from('employees').update({ name: v.name }).eq('id', me.id); await db.from('employee_phones').upsert({ employee_id: me.id, phone: v.phone || null }); }
  else if (f.id === 'pw') { const { error } = await db.auth.updateUser({ password: v.password }); alert(error ? error.message : 'Password updated.'); f.reset(); }
  else if (f.id === 'avatar-form') {
    const file = f.elements.icon.files[0];
    if (file) try {
      const path = `${me.id}/avatar.jpg`;
      const up = await db.storage.from('avatars').upload(path, await resize(file), { upsert: true, contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      await db.from('employees').update({ avatar_url: db.storage.from('avatars').getPublicUrl(path).data.publicUrl + '?v=' + Date.now() }).eq('id', me.id);
    } catch (err) { alert(err.message || 'Upload failed'); }
  }
  load();
});

document.addEventListener('change', async ev => {
  const t = ev.target, d = t.dataset;
  if (d.rank) await db.from('employees').update({ rank: t.value }).eq('id', d.rank);
  else if (d.phone) await db.from('employee_phones').upsert({ employee_id: d.phone, phone: t.value || null });
  else if (d.assign && t.value) {
    await db.from('call_assignments').insert({ call_id: d.assign, employee_id: t.value });
    await db.from('calls').update({ status: 'assigned' }).eq('id', d.assign).eq('status', 'new');
  } else return;
  load();
});

document.addEventListener('input', ev => {
  if (ev.target.id !== 'search') return;
  const q = ev.target.value.toLowerCase();
  document.querySelectorAll('.crow[data-s]').forEach(r => { r.hidden = !r.dataset.s.includes(q); });
});

document.addEventListener('click', async ev => {
  const t = ev.target.closest('[data-tab],[data-sel],[data-back],[data-new],[data-closed],[data-edit],[data-cancel],[data-del],[data-unit],[data-cstatus],[data-unassign],[data-ack],[data-delemp],[data-goto],[data-logout]');
  if (!t) return; ev.preventDefault();
  const d = t.dataset;
  if (d.tab) { tab = d.tab; mode = null; return render(); }
  if (d.sel) { sel = d.sel; mode = null; return render(); }
  if ('back' in d) { sel = null; mode = null; return render(); }
  if (d.goto) { tab = 'calls'; sel = d.goto; mode = null; showClosed = false; return render(); }
  if ('new' in d) { mode = 'new'; sel = null; return render(); }
  if ('closed' in d) { showClosed = !showClosed; sel = null; return render(); }
  if ('edit' in d) { mode = 'edit'; return render(); }
  if ('cancel' in d) { mode = null; return render(); }
  if ('logout' in d) { if (chan) { db.removeChannel(chan); chan = null; } $('#modal')?.remove(); await db.auth.signOut(); me = null; return boot(); }
  if (d.ack) {
    dismissed.add(d.ack);
    await db.from('call_assignments').update({ acknowledged_at: new Date().toISOString() }).eq('call_id', d.ack).eq('employee_id', me.id);
    $('#modal')?.remove(); return load();
  }
  if (d.unit) {
    const [c, e, s] = d.unit.split('|');
    const { error } = await db.from('call_assignments').update({ status: s }).eq('call_id', c).eq('employee_id', e);
    if (error) alert(error.message); return load();
  }
  if (d.cstatus) {
    const [c, s] = d.cstatus.split('|');
    await db.from('calls').update({ status: s }).eq('id', c);
    if (s === 'done') { await db.from('call_assignments').update({ status: 'cleared' }).eq('call_id', c); sel = null; }
    return load();
  }
  if (d.unassign) { const [c, e] = d.unassign.split('|'); await db.from('call_assignments').delete().eq('call_id', c).eq('employee_id', e); return load(); }
  if (d.delemp) {
    if (!confirm('Remove this employee? They lose portal access and are taken off all calls.')) return;
    await fn({ action: 'delete', id: d.delemp }); return load();
  }
  if (d.del) {
    const [table, id] = d.del.split('|');
    if (!confirm(table === 'customers' ? 'Delete this customer and all of their calls? This cannot be undone.' : 'Delete this call? This cannot be undone.')) return;
    const { error } = await db.from(table).delete().eq('id', id);
    if (error) alert(error.message); if (table === 'calls') { sel = null; mode = null; } return load();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !me) return;
  if (chan) { db.removeChannel(chan); chan = null; }
  subscribe(); load();
});
setInterval(() => { if (me && !document.hidden && !typing()) load(); }, 60000);

boot();
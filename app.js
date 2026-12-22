/* Hangr Lab: dry clean fabric testing and care reports.
   Same Supabase project and logins as Hangr Ops (pswvmkrtnantiwjoexyq); all lab data is in lab_* tables behind RLS.
   The publishable key below grants nothing on its own. */
const SB_URL = 'https://pswvmkrtnantiwjoexyq.supabase.co';
const SB_KEY = 'sb_publishable_ssdzvsceXUe5nQOIWiTUTA_Gs8QfWdL';
// One sign-in across the Hangr apps on this device (ops.hangr.au/shared/hangr.js)
const sb = supabase.createClient(SB_URL, SB_KEY, window.HangrAuth ? { auth: { storage: HangrAuth.storage } } : {});
document.addEventListener('visibilitychange', () => { if (!document.hidden && window.HangrAuth?.signedOut() && S.user) location.reload(); });
const S = { user: null, me: null, org: null, role: null, client: null, lab: null, clients: [] };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtD = d => d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
const isStaff = () => S.role === 'admin' || S.role === 'tester';
const isAdmin = () => S.role === 'admin';
const gradeTxt = g => g == null ? '–' : (g % 1 ? `${g - 0.5}-${g + 0.5}` : String(g));
const pctTxt = v => v == null ? '–' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}%`;
const pf = v => ({ pass: 'Pass', fail: 'Fail', na: 'N/A' }[v] || '–');
const chip = (t, k = '') => `<span class="chip ${k}">${esc(t)}</span>`;
const STAT = { submitted: ['Sent in', 'brass'], received: ['Received', ''], testing: ['Testing', 'warn'], review: ['To review', 'warn'], approved: ['Report ready', 'ok'],
  reported: ['Reported', 'ok'], closed: ['Closed', ''], draft: ['Draft', 'warn'], tested: ['Tested', 'warn'], reviewed: ['Reviewed', 'brass'], superseded: ['Replaced', ''] };
const stat = s => chip(...(STAT[s] || [s, '']));
const CAUSE = { manufacturer: 'Manufacturer: fabric, make or care label', cleaning: 'Cleaning process', customer: 'Customer: wear, stain or treatment before cleaning', unclear: 'Can\'t tell from testing' };
const SOLV = { P: 'Perchloroethylene (P)', F: 'Hydrocarbon (F)', W: 'Wet Clean (W)' };
const PROC = ['F-normal', 'F-mild', 'P-normal', 'P-mild', 'W-normal', 'W-mild'];
const procTxt = p => { const [s, m] = p.split('-'); return `${SOLV[s] || s}, ${m}`; };
const CARE = [
  ['P', 'Professional dry clean, perchloroethylene (P)', 'Professional dry clean (P).'],
  ['F', 'Professional dry clean, hydrocarbon only (F)', 'Professional dry clean, hydrocarbon solvent only (F).'],
  ['W', 'Professional wet clean (W)', 'Professional wet clean (W).'],
  ['mild', 'Mild / gentle process', 'Mild process.'],
  ['nodc', 'Do not dry clean', 'Do not dry clean.'],
  ['nowash', 'Do not wash', 'Do not wash.'],
  ['hand', 'Hand wash cold', 'Hand wash cold.'],
  ['nobleach', 'Do not bleach', 'Do not bleach.'],
  ['notumble', 'Do not tumble dry', 'Do not tumble dry.'],
  ['flat', 'Dry flat', 'Dry flat in the shade.'],
  ['iron_low', 'Cool iron', 'Cool iron.'],
  ['iron_med', 'Warm iron', 'Warm iron.'],
  ['reverse', 'Iron on reverse / pressing cloth', 'Iron on the reverse or use a pressing cloth.'],
  ['noiron', 'Do not iron', 'Do not iron.'],
  ['nosteam', 'Do not steam', 'Do not steam.'],
  ['steam_only', 'Steam only', 'Steam only, do not press.'],
  ['inside', 'Turn inside out', 'Turn inside out before cleaning.'],
  ['separate', 'Clean separately', 'Clean separately.']];
const careText = codes => CARE.filter(c => codes.includes(c[0])).map(c => c[2]).join(' ');

async function all(q) { const { data, error } = await q; if (error) throw error; return data || []; }
async function fn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || m; } catch { /* */ } throw new Error(m); }
  return data;
}
const toast = (m, bad) => { const t = document.createElement('div'); t.className = 'card'; t.style.cssText = `position:fixed;right:18px;bottom:18px;z-index:50;max-width:380px;${bad ? 'border-color:var(--bad);color:var(--bad)' : ''}`; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 6000 : 2600); };
const fail = e => toast(e?.message || String(e), true);

/* ---------- sign-in (same rules as Hangr Ops: password + authenticator code, re-asked every 7 days) ---------- */
async function boot() {
  const hashErr = new URLSearchParams(location.hash.replace(/^#/, '')).get('error_description');
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginView(hashErr ? `That link didn't work (${hashErr}). Ask for a new one, or use Forgot password.` : '');
  S.user = session.user;
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === 'aal2' && aal?.currentLevel !== 'aal2') return mfaChallengeView();
  if (new URLSearchParams(location.search).has('set')) return setPasswordView();
  const { data: sec } = await sb.rpc('security_settings');
  if (sec?.require_mfa !== false && aal?.currentLevel !== 'aal2') return mfaEnrolView();
  if (aal?.currentLevel === 'aal2') { const { data: fresh } = await sb.rpc('mfa_fresh'); if (fresh === false) return mfaChallengeView(true); }
  const { data: me, error } = await sb.rpc('lab_me');
  if (error) return app.innerHTML = `<div class="card login"><p class="err">${esc(error.message)}</p></div>`;
  S.me = me;
  const staff = (me.members || []).find(m => m.role !== 'client'), cli = (me.members || []).find(m => m.role === 'client');
  if (staff) { S.org = staff.org_id; S.role = staff.role; S.lab = staff.lab_name || staff.org_name; }
  else if (me.platform) { const o = (me.orgs || []).find(o => o.lab_name) || me.orgs[0]; S.org = o.org_id; S.role = 'admin'; S.lab = o.lab_name || o.org_name; }
  else if (cli) { S.org = cli.org_id; S.role = 'client'; S.client = cli.client_id; S.lab = cli.lab_name || cli.org_name; S.clientName = cli.client_name; }
  else {
    $('#hdr').hidden = true;
    app.innerHTML = `<div class="card login"><h2>Not set up for Hangr Lab yet</h2><p>You're signed in as ${esc(S.user.email)}, but this login hasn't been given access to Hangr Lab. Ask the lab to add you.</p><button class="btn ghost" onclick="signOut()">Sign out</button></div>`;
    return;
  }
  if (isStaff()) S.clients = await all(sb.from('lab_clients').select('*').eq('org_id', S.org).order('name'));
  $('#hdr').hidden = false;
  $('#orgName').textContent = S.role === 'client' ? `${S.clientName} · tested by ${S.lab}` : S.lab;
  $('#who').textContent = S.user.email;
  sb.auth.getSession().then(({ data }) => window.HangrAuth?.switcher($('#hangrApps'), 'lab', data.session?.access_token));
  window.onhashchange = route; route();
  staffMessages();
}
// staff announcements, full screen after sign-in (ops.hangr.au/shared/messages.js); brands' logins never get any
function staffMessages() {
  const m = { app: 'lab', token: async () => (await sb.auth.getSession()).data.session?.access_token };
  window.HangrMessages ? HangrMessages.check(m) : (window.HangrMessagesPending = m);
}
function loginView(msg) {
  $('#hdr').hidden = true;
  app.innerHTML = `<div class="card login" id="signin"><h2>Sign in to Hangr Lab</h2>
    <p class="note">Fabric testing and care reports. Staff use the same login as Hangr Ops.</p>
    <form id="lf"><label>Email</label><input id="em" type="email" autocomplete="username" required>
    <label>Password</label><input id="pw" type="password" autocomplete="current-password" required>
    <div class="row" style="margin-top:14px"><button class="btn">Sign in</button><button type="button" class="btn ghost" id="fp">Forgot password</button></div>
    <p class="note" id="lm">${esc(msg || '')}</p></form></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: $('#em').value.trim(), password: $('#pw').value });
    if (error) $('#lm').innerHTML = `<span class="err">${esc(error.message === 'Invalid login credentials' ? 'Email or password not right.' : error.message === 'Email not confirmed' ? 'Open the invite email first to set up this login.' : error.message)}</span>`;
    else boot();
  };
  $('#fp').onclick = async () => {
    const email = $('#em').value.trim();
    if (!email) return $('#lm').textContent = 'Type your email above first, then press Forgot password.';
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '?set=1' });
    $('#lm').innerHTML = error ? `<span class="err">${esc(error.message)}</span>` : 'If that email has a login, a link to set a new password is on its way. It works for an hour.';
  };
}
function setPasswordView() {
  $('#hdr').hidden = true;
  app.innerHTML = `<div class="card login"><h2>Set your password</h2><p class="note">For ${esc(S.user.email)}. At least 10 characters; a short sentence works well.</p>
    <form id="spf"><label>New password</label><input id="np1" type="password" autocomplete="new-password" required minlength="10">
    <label>Same again</label><input id="np2" type="password" autocomplete="new-password" required minlength="10">
    <div class="row" style="margin-top:14px"><button class="btn">Save password</button></div><p class="note" id="spm"></p></form></div>`;
  $('#spf').onsubmit = async e => {
    e.preventDefault();
    if ($('#np1').value !== $('#np2').value) return $('#spm').innerHTML = '<span class="err">The two passwords don\'t match.</span>';
    const { error } = await sb.auth.updateUser({ password: $('#np1').value });
    if (error) return $('#spm').innerHTML = `<span class="err">${esc(error.message)}</span>`;
    history.replaceState(null, '', location.pathname); boot();
  };
}
async function mfaEnrolView() {
  $('#hdr').hidden = true;
  app.innerHTML = '<div class="card login"><p>Setting up two-factor…</p></div>';
  const { data: f } = await sb.auth.mfa.listFactors();
  for (const x of (f?.all || []).filter(x => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Hangr ' + new Date().toISOString().slice(0, 16) });
  if (error) return app.innerHTML = `<div class="card login"><p class="err">${esc(error.message)}</p><button class="btn ghost" onclick="signOut()">Sign out</button></div>`;
  app.innerHTML = `<div class="card login" style="max-width:460px"><h2>Turn on two-factor</h2>
    <p>Every sign-in needs a 6-digit code from your phone as well as your password. One-time setup:</p>
    <ol style="padding-left:18px;line-height:1.6"><li>Install <b>Microsoft Authenticator</b> or <b>Google Authenticator</b> on your phone (free).</li><li>In the app, add an account and scan this code:</li></ol>
    <div style="text-align:center"><img src="${data.totp.qr_code}" alt="QR code" style="width:200px;height:200px"></div>
    <p class="note">Can't scan? Choose "enter a setup key" and type: <b style="word-break:break-all">${esc(data.totp.secret)}</b></p>
    <form id="mf"><input id="mc" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required style="font-size:20px;letter-spacing:4px;width:140px">
    <button class="btn" style="margin-left:8px">Turn on</button></form><p class="note" id="mm"></p>
    <p class="note">Signed in as ${esc(S.user.email)} · <a href="#" onclick="signOut();return false">sign out</a></p></div>`;
  $('#mc').focus();
  $('#mf').onsubmit = async e => {
    e.preventDefault();
    const { error: ve } = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code: $('#mc').value.trim() });
    if (ve) return $('#mm').innerHTML = `<span class="err">${esc(ve.message.includes('Invalid') ? "That code didn't match. Try the current one." : ve.message)}</span>`;
    boot();
  };
}
async function mfaChallengeView(weekly) {
  $('#hdr').hidden = true;
  const { data: f } = await sb.auth.mfa.listFactors();
  const factor = (f?.totp || []).find(x => x.status === 'verified');
  if (!factor) return mfaEnrolView();
  app.innerHTML = `<div class="card login"><h2>Enter your code</h2><p class="note">${weekly ? "It's been a week since this device last asked. " : ''}The 6-digit code from your authenticator app (the same one you use for Hangr Ops).</p>
    <form id="mf"><input id="mc" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required style="font-size:20px;letter-spacing:4px;width:140px">
    <button class="btn" style="margin-left:8px">Continue</button></form><p class="note" id="mm"></p>
    <p class="note">Lost your phone? Ask David to reset your two-factor. · <a href="#" onclick="signOut();return false">Sign out</a></p></div>`;
  $('#mc').focus();
  $('#mf').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: $('#mc').value.trim() });
    if (error) return $('#mm').innerHTML = `<span class="err">${esc(error.message.includes('Invalid') ? "That code didn't match. Try the current one." : error.message)}</span>`;
    if (weekly) { const { data: fresh } = await sb.rpc('mfa_fresh'); if (fresh === false) { await sb.auth.signOut({ scope: 'local' }); location.reload(); return; } }
    boot();
  };
}
async function signOut() { await sb.auth.signOut({ scope: 'local' }); location.hash = ''; location.reload(); }
$('#outBtn').onclick = signOut;
$('#burger').onclick = () => document.body.classList.toggle('navopen');
$('#scrim').onclick = () => document.body.classList.remove('navopen');

/* ---------- routing ---------- */
const ICON = {
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .6 3.2 2.5 3.5 5.5"/></svg>',
  shop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 9h16l-1 11H5zM8 9V7a4 4 0 0 1 8 0v2"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5"/></svg>' };
function nav(cur) {
  const items = S.role === 'client'
    ? [['#/', 'Our fabrics', 'box'], ['#/new', 'Send fabrics', 'plus']]
    : [['#/', 'Batches', 'box'], ['#/new', 'New batch', 'plus'], ...(isAdmin() ? [['#/clients', 'Clients', 'shop'], ['#/people', 'People', 'people']] : []), ['#/how', 'How to test', 'book']];
  $('#nav').innerHTML = items.map(([h, t, i]) => `<div class="sec ${cur === h ? 'on' : ''}"><a href="${h}">${ICON[i]}${t}</a></div>`).join('');
  $('#mcur').textContent = (items.find(x => x[0] === cur) || [])[1] || '';
  document.body.classList.remove('navopen');
}
async function route() {
  const [, a, b] = (location.hash.replace(/^#/, '') || '/').split('/');
  try {
    if (a === 'batch' && b) { nav('#/'); return await batchView(b); }
    if (a === 'sample' && b) { nav('#/'); return await sampleView(b); }
    if (a === 'test' && b) { nav('#/'); return await testView(b); }
    if (a === 'report' && b) { nav('#/'); return await reportView(b); }
    if (a === 'labels' && b) { nav('#/'); return await labelsView(b); }
    if (a === 'new') { nav('#/new'); return newBatchView(); }
    if (a === 'clients' && isAdmin()) { nav('#/clients'); return await clientsView(); }
    if (a === 'people' && isAdmin()) { nav('#/people'); return await peopleView(); }
    if (a === 'how') { nav('#/how'); return howView(); }
    nav('#/'); return await batchesView();
  } catch (e) { app.innerHTML = `<div class="card"><p class="err">${esc(e.message || e)}</p></div>`; }
}
const head = (title, kicker, right = '') => `<div class="ph row" style="justify-content:space-between"><h1 class="pt"><small>${esc(kicker || '')}</small>${esc(title)}</h1><div class="row noprint">${right}</div></div>`;

/* ---------- batches ---------- */
async function batchesView() {
  const [batches, samples] = await Promise.all([
    all(sb.from('lab_batches').select('*, lab_clients(name)').eq('org_id', S.org).order('submitted_at', { ascending: false })),
    all(sb.from('lab_samples').select('batch_id, status').eq('org_id', S.org))]);
  const cnt = id => { const s = samples.filter(x => x.batch_id === id); return { n: s.length, done: s.filter(x => x.status === 'approved').length }; };
  const rows = batches.map(b => { const c = cnt(b.id); return `<tr><td><a href="#/batch/${b.id}">${esc(b.ref)}</a></td>${S.role === 'client' ? '' : `<td>${esc(b.lab_clients?.name)}</td>`}
    <td>${esc(b.season || '')} ${esc(b.title || '')}</td><td>${fmtD(b.submitted_at)}</td><td>${b.due_date ? fmtD(b.due_date) : '–'}</td><td>${c.done} of ${c.n}</td><td>${stat(b.status)}</td></tr>`; }).join('');
  app.innerHTML = head(S.role === 'client' ? 'Our fabrics' : 'Batches', S.role === 'client' ? `Tested by ${S.lab}` : 'Hangr Lab', `<a class="btn" href="#/new">${S.role === 'client' ? 'Send fabrics' : 'New batch'}</a>`)
    + `<div class="card">${batches.length ? `<table><thead><tr><th>Batch</th>${S.role === 'client' ? '' : '<th>Client</th>'}<th>Season</th><th>Sent</th><th>Due</th><th>Reports ready</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="note">No batches yet. ${S.role === 'client' ? 'Press Send fabrics to list the fabrics you want tested.' : 'Press New batch when swatches arrive, or wait for the client to send their list.'}</p>`}</div>`;
}
const FAB_COLS = [['fabric_code', 'Fabric code'], ['description', 'Description'], ['colour', 'Colour'], ['composition', 'Composition'], ['supplier', 'Mill / supplier'], ['intended_care', 'Care label you plan'], ['watch_for', 'Watch for (beading, bonding, foil…)']];
function newBatchView() {
  const cl = S.role === 'client' ? '' : `<div><label>Client</label><select id="nbc" required>${S.clients.filter(c => c.active).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>`;
  app.innerHTML = head(S.role === 'client' ? 'Send fabrics for testing' : 'New batch', 'Step 1 of 2')
    + `<div class="card"><form id="nbf"><div class="fgrid">${cl}
      <div><label>Season</label><input id="nbs" placeholder="e.g. Resort 2027"></div>
      <div><label>Title (optional)</label><input id="nbt"></div>
      <div><label>Results needed by</label><input id="nbd" type="date"></div></div>
      <label class="fl" style="margin-top:10px">Notes</label><textarea id="nbn" placeholder="Anything the lab should know about this collection"></textarea>
      <div class="row" style="margin-top:12px"><button class="btn">Next: add the fabrics</button></div></form></div>`;
  $('#nbf').onsubmit = async e => {
    e.preventDefault();
    const row = { org_id: S.org, client_id: S.role === 'client' ? S.client : $('#nbc').value, season: $('#nbs').value.trim() || null, title: $('#nbt').value.trim() || null,
      due_date: $('#nbd').value || null, notes: $('#nbn').value.trim() || null, status: 'submitted' };
    const { data, error } = await sb.from('lab_batches').insert(row).select('id').single();
    if (error) return fail(error);
    location.hash = '#/batch/' + data.id;
  };
}
async function batchView(id) {
  const { data: b, error } = await sb.from('lab_batches').select('*, lab_clients(name)').eq('id', id).single();
  if (error) throw error;
  const samples = await all(sb.from('lab_samples').select('*').eq('batch_id', id).order('sort').order('created_at'));
  const tests = samples.length ? await all(sb.from('lab_tests').select('id, sample_id, solvent, process, status, version').in('sample_id', samples.map(s => s.id))) : [];
  const editable = isStaff() ? b.status !== 'closed' : b.status === 'submitted';
  const repLinks = s => tests.filter(t => t.sample_id === s.id && (isStaff() || t.status === 'approved') && t.status !== 'superseded')
    .map(t => `<a href="#/${isStaff() ? 'test' : 'report'}/${t.id}">${esc(t.solvent)} ${esc(t.process)}</a> ${isStaff() ? stat(t.status) : ''}`).join('<br>') || '–';
  const rows = samples.map(s => `<tr><td>${isStaff() ? `<a href="#/sample/${s.id}">${esc(s.report_no)}</a>` : esc(s.report_no)}</td><td>${esc(s.fabric_code)}</td><td>${esc(s.description)}</td><td>${esc(s.colour)}</td>
    <td>${esc((s.processes || []).map(procTxt).join('; '))}</td><td>${stat(s.status)}</td><td>${repLinks(s)}</td>
    ${editable && s.status === 'submitted' ? `<td><button class="btn sm ghost" data-del="${s.id}">Remove</button></td>` : '<td></td>'}</tr>`).join('');
  const staffBtns = isStaff() ? `${b.status === 'submitted' ? '<button class="btn" id="recv">Mark received</button>' : ''}<a class="btn ghost" href="#/labels/${b.id}">Print labels</a>
    <select id="bst" class="btn ghost">${['submitted', 'received', 'testing', 'reported', 'closed'].map(s => `<option value="${s}" ${s === b.status ? 'selected' : ''}>${STAT[s][0]}</option>`).join('')}</select>` : '';
  app.innerHTML = head(`${b.ref}${b.season ? ' · ' + b.season : ''}`, isStaff() ? b.lab_clients?.name : `Tested by ${S.lab}`, staffBtns)
    + `<div class="card"><div class="row" style="gap:18px">${stat(b.status)}<span>Sent ${fmtD(b.submitted_at)}</span><span>Received ${b.received_at ? fmtD(b.received_at) : '–'}</span><span>Needed by ${b.due_date ? fmtD(b.due_date) : '–'}</span><span>${samples.length} fabrics</span></div>${b.notes ? `<p>${esc(b.notes)}</p>` : ''}</div>
    ${b.kind === 'claim' ? claimCard(b.claim_detail || {}) : ''}
    <div class="card"><h2>Fabrics</h2>${samples.length ? `<table><thead><tr><th>Report no.</th><th>Fabric code</th><th>Description</th><th>Colour</th><th>Tests wanted</th><th>Status</th><th>Reports</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="note">No fabrics yet.</p>'}</div>
    ${editable ? `<div class="card"><h2>Add a fabric</h2><form id="af"><div class="fgrid">${FAB_COLS.map(([k, l]) => `<div><label>${l}</label><input name="${k}" ${k === 'fabric_code' ? 'required' : ''}></div>`).join('')}</div>
      <label class="fl" style="margin-top:10px">Tests wanted</label><div class="row">${PROC.map(p => `<label class="row" style="gap:5px"><input type="checkbox" name="proc" value="${p}" ${p === 'F-normal' ? 'checked' : ''}>${procTxt(p)}</label>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn">Add fabric</button></div></form></div>
      <div class="card"><h2>Or paste a list <small>copy rows from Excel: ${FAB_COLS.map(c => c[1]).join(', ')}, in that order</small></h2>
      <textarea id="paste" rows="5" placeholder="One fabric per row, columns separated by tabs (straight from Excel)"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn ghost" id="pasteGo">Add these fabrics</button><span class="note">Each gets hydrocarbon, normal process. For any other test, add that fabric on its own with the form above and tick the tests wanted.</span></div></div>` : ''}`;
  $$('[data-del]').forEach(x => x.onclick = async () => { if (!confirm('Remove this fabric from the batch?')) return; const { error } = await sb.from('lab_samples').delete().eq('id', x.dataset.del); if (error) return fail(error); route(); });
  if ($('#recv')) $('#recv').onclick = async () => {
    const now = new Date().toISOString();
    let { error } = await sb.from('lab_batches').update({ status: 'received', received_at: now }).eq('id', id);
    if (!error) ({ error } = await sb.from('lab_samples').update({ status: 'received', received_at: now }).eq('batch_id', id).eq('status', 'submitted'));
    if (error) return fail(error); toast('Marked received. Print the labels next.'); route();
  };
  if ($('#bst')) $('#bst').onchange = async e => { const { error } = await sb.from('lab_batches').update({ status: e.target.value }).eq('id', id); if (error) fail(error); else route(); };
  const addRows = async rows => {
    const base = samples.length;
    const { error } = await sb.from('lab_samples').insert(rows.map((r, i) => ({ ...r, batch_id: id, org_id: b.org_id, client_id: b.client_id, sort: base + i + 1,
      status: isStaff() && b.status !== 'submitted' ? 'received' : 'submitted', received_at: isStaff() && b.status !== 'submitted' ? new Date().toISOString() : null })));
    if (error) return fail(error); route();
  };
  if ($('#af')) $('#af').onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target), r = {};
    FAB_COLS.forEach(([k]) => r[k] = String(f.get(k) || '').trim() || null);
    r.processes = f.getAll('proc'); if (!r.processes.length) return fail('Tick at least one test.');
    addRows([r]);
  };
  if ($('#pasteGo')) $('#pasteGo').onclick = () => {
    const rows = $('#paste').value.split(/\r?\n/).map(l => l.split('\t')).filter(c => c.some(x => x.trim()))
      .filter(c => !/fabric\s*code/i.test(c[0] || ''))
      .map(c => { const r = { processes: ['F-normal'] }; FAB_COLS.forEach(([k], i) => r[k] = (c[i] || '').trim() || null); return r; });
    if (!rows.length) return fail('Nothing to add.');
    addRows(rows);
  };
}
function claimCard(d) {
  const row = (l, v) => v ? `<tr><td>${l}</td><td>${esc(v)}</td></tr>` : '';
  return `<div class="card"><h2>Claim garment <small>sent from Hangr Consultant</small></h2><table><tbody>
    ${row('Garment', d.garment)}${row('What the customer says', d.fault)}${row('What happened', d.what_happened)}${row('Care label', d.care_label)}${row('Fibre content', d.composition)}${row('Colour', d.colour)}
    ${row('Customer (first name)', d.customer_first_name)}${row('Return to', d.return_address)}${row('Notes', d.notes)}</tbody></table>
    <p class="note">Test it as a whole garment against its care label, then fill in the likely cause on the test.</p></div>`;
}
async function labelsView(id) {
  const { data: b } = await sb.from('lab_batches').select('*, lab_clients(name)').eq('id', id).single();
  const samples = await all(sb.from('lab_samples').select('*').eq('batch_id', id).order('sort').order('created_at'));
  const base = location.origin + location.pathname;
  const qr = t => { const q = qrcode(0, 'M'); q.addData(t); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); };
  app.innerHTML = head(`Labels · ${b.ref}`, b.lab_clients?.name, '<button class="btn" onclick="print()">Print</button>')
    + `<p class="note noprint">Two labels per fabric: one stays on the control half, one on the half that gets cleaned. Scanning either opens the fabric in Hangr Lab.</p>
    <div class="labels">${samples.flatMap(s => ['CONTROL', 'TEST'].map(k => `<div class="lbl">${qr(base + '#/sample/' + s.id)}<div><b>${esc(s.report_no)}</b> · ${k}<br>${esc(s.fabric_code || '')}<br>${esc(s.colour || '')}<br><span style="color:#555">${esc(b.lab_clients?.name)} · ${esc(b.ref)}</span></div></div>`)).join('')}</div>`;
}

/* ---------- one fabric ---------- */
async function photoUrls(photos) {
  if (!photos.length) return {};
  const { data } = await sb.storage.from('lab').createSignedUrls(photos.map(p => p.path), 3600);
  return Object.fromEntries((data || []).map((d, i) => [photos[i].id, d.signedUrl]));
}
async function shrinkImage(file) { // long edge 2400px JPEG: enough detail, colour untouched
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
}
async function uploadPhoto(sample, kind, file, testId, caption) {
  const blob = await shrinkImage(file);
  const path = `${sample.org_id}/${sample.id}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from('lab').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  const { data, error: e2 } = await sb.from('lab_photos').insert({ sample_id: sample.id, org_id: sample.org_id, client_id: sample.client_id, test_id: testId || null, kind, path, caption: caption || null }).select('*').single();
  if (e2) throw e2;
  return data;
}
const KIND = { intake: 'On arrival', before: 'Before', after: 'After', pair: 'Side by side (control | cleaned)', staining: 'Staining', detail: 'Detail' };
function photoPicker(kinds, id = 'pf') {
  return `<div class="row noprint"><select id="${id}k">${kinds.map(k => `<option value="${k}">${KIND[k]}</option>`).join('')}</select>
    <input id="${id}c" placeholder="Caption (optional)" style="width:200px"><label class="btn ghost">Take / add photo<input id="${id}" type="file" accept="image/*" capture="environment" multiple hidden></label><span class="note" id="${id}m"></span></div>`;
}
async function sampleView(id) {
  const { data: s, error } = await sb.from('lab_samples').select('*, lab_batches(ref, season, status), lab_clients(name)').eq('id', id).single();
  if (error) throw error;
  const [tests, photos] = await Promise.all([all(sb.from('lab_tests').select('*').eq('sample_id', id).order('created_at')), all(sb.from('lab_photos').select('*').eq('sample_id', id).order('created_at'))]);
  const urls = await photoUrls(photos);
  const done = new Set(tests.filter(t => t.status !== 'superseded').map(t => `${t.solvent}-${t.process}`));
  const todo = (s.processes || []).filter(p => !done.has(p));
  app.innerHTML = head(`${s.report_no} · ${s.fabric_code || 'Fabric'}`, `${s.lab_clients?.name} · ${s.lab_batches?.ref}`, `<a class="btn ghost" href="#/batch/${s.batch_id}">Back to batch</a>`)
    + `<div class="card"><h2>Fabric</h2><form id="sf"><div class="fgrid">${FAB_COLS.map(([k, l]) => `<div><label>${l}</label><input name="${k}" value="${esc(s[k] || '')}"></div>`).join('')}</div>
      <label class="fl" style="margin-top:10px">Tests wanted</label><div class="row">${PROC.map(p => `<label class="row" style="gap:5px"><input type="checkbox" name="proc" value="${p}" ${(s.processes || []).includes(p) ? 'checked' : ''}>${procTxt(p)}</label>`).join('')}</div>
      <label class="fl" style="margin-top:10px">Notes</label><textarea name="notes">${esc(s.notes || '')}</textarea>
      <div class="row" style="margin-top:10px"><button class="btn ghost">Save fabric</button>${stat(s.status)}</div></form></div>
    <div class="card"><h2>Tests</h2>${tests.length ? `<table><thead><tr><th>Test</th><th>Version</th><th>Colour change</th><th>Shrinkage warp / weft</th><th>Status</th><th></th></tr></thead><tbody>${tests.map(t => `<tr>
      <td><a href="#/test/${t.id}">${esc(SOLV[t.solvent])}, ${esc(t.process)}, ${t.cycles} cycle${t.cycles > 1 ? 's' : ''}</a></td><td>v${t.version}</td><td>${gradeTxt(t.colour_change)}</td>
      <td>${pctTxt(t.shrink_warp)} / ${pctTxt(t.shrink_weft)}</td><td>${stat(t.status)}</td><td><a href="#/report/${t.id}">Report</a></td></tr>`).join('')}</tbody></table>` : '<p class="note">No tests started.</p>'}
      <div class="row" style="margin-top:10px"><select id="np">${PROC.map(p => `<option value="${p}" ${todo[0] === p ? 'selected' : ''}>${procTxt(p)}${todo.includes(p) ? ' (wanted)' : ''}</option>`).join('')}</select><button class="btn" id="nt">Start a test</button></div></div>
    <div class="card"><h2>Photos on arrival</h2><div class="thumbs">${photos.filter(p => !p.test_id).map(p => `<figure><a href="${urls[p.id]}" target="_blank"><img src="${urls[p.id]}"></a><figcaption>${KIND[p.kind]}${p.caption ? ' · ' + esc(p.caption) : ''}</figcaption></figure>`).join('') || '<p class="note">None yet.</p>'}</div>
      <div style="margin-top:10px">${photoPicker(['intake', 'detail'])}</div></div>`;
  $('#sf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target), r = { notes: String(f.get('notes') || '').trim() || null, processes: f.getAll('proc') };
    FAB_COLS.forEach(([k]) => r[k] = String(f.get(k) || '').trim() || null);
    const { error } = await sb.from('lab_samples').update(r).eq('id', id); if (error) fail(error); else toast('Saved.');
  };
  $('#nt').onclick = async () => {
    const [solvent, process] = $('#np').value.split('-');
    const { data, error } = await sb.from('lab_tests').insert({ sample_id: id, org_id: s.org_id, client_id: s.client_id, solvent, process, tested_at: today(),
      warp_before: [250, 250, 250], weft_before: [250, 250, 250] }).select('id').single();
    if (error) return fail(error);
    if (s.status === 'received' || s.status === 'submitted') await sb.from('lab_samples').update({ status: 'testing' }).eq('id', id);
    location.hash = '#/test/' + data.id;
  };
  $('#pf').onchange = async e => {
    try { $('#pfm').textContent = 'Uploading…'; for (const f of e.target.files) await uploadPhoto(s, $('#pfk').value, f, null, $('#pfc').value.trim()); route(); } catch (er) { fail(er); $('#pfm').textContent = ''; }
  };
}

/* ---------- one test (the bench screen) ---------- */
const GRADES = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1];
async function testView(id) {
  const { data: t, error } = await sb.from('lab_tests').select('*').eq('id', id).single();
  if (error) throw error;
  const { data: s } = await sb.from('lab_samples').select('*, lab_clients(name), lab_batches(ref, kind, claim_detail)').eq('id', t.sample_id).single();
  const claim = s.lab_batches?.kind === 'claim', cd = s.lab_batches?.claim_detail || {};
  const photos = await all(sb.from('lab_photos').select('*').eq('sample_id', t.sample_id).order('created_at'));
  const urls = await photoUrls(photos);
  const locked = ['approved', 'superseded'].includes(t.status), dis = locked ? 'disabled' : '';
  const flow = ['draft', 'tested', 'reviewed', 'approved'], at = flow.indexOf(t.status);
  const v = (a, i) => a && a[i] != null ? a[i] : '';
  const meas = (k, lbl) => `<div class="meas"><b>${lbl}</b>${[0, 1, 2].map(i => `<input type="number" step="0.5" name="${k}${i}" value="${v(t[k], i)}" ${dis}>`).join('')}<span></span></div>`;
  const rate = (k, lbl, opts) => `<div class="rate"><b>${lbl}</b><select name="${k}" ${dis}><option value="">–</option>${opts.map(([val, txt]) => `<option value="${val}" ${String(t[k] ?? '') === String(val) ? 'selected' : ''}>${txt}</option>`).join('')}</select>
    <input name="${k}_note" value="${esc(t[k + '_note'] || '')}" placeholder="Comment" ${dis}></div>`;
  const G = GRADES.map(g => [g, gradeTxt(g)]), PF = [['pass', 'Pass'], ['fail', 'Fail'], ['na', 'N/A']];
  const testPhotos = photos.filter(p => p.test_id === id);
  const pair = testPhotos.filter(p => p.kind === 'pair');
  app.innerHTML = head(`${s.report_no} · ${SOLV[t.solvent]}, ${t.process}`, `${s.lab_clients?.name} · ${s.fabric_code || ''} ${s.colour || ''}`,
    `<a class="btn ghost" href="#/sample/${s.id}">Fabric</a><a class="btn ghost" href="#/report/${id}">Report</a>`)
    + `<div class="steps">${flow.map((f, i) => `<span class="${i < at ? 'done' : i === at ? 'cur' : ''}">${STAT[f][0]}</span>`).join('')}${t.version > 1 ? `<span>Version ${t.version}: ${esc(t.change_reason || '')}</span>` : ''}</div>
    ${locked ? `<div class="locked">${t.status === 'approved' ? `Approved by ${esc(t.approved_by_name)} on ${fmtD(t.approved_at)}. This report is locked.` : 'Replaced by a newer version.'}
      ${t.status === 'approved' ? '<button class="btn sm ghost" id="nv" style="margin-left:8px">Start a new version</button>' : ''}</div>` : ''}
    <form id="tf">
    <div class="card"><h2>Test details</h2><div class="fgrid">
      <div><label>Solvent</label><select name="solvent" ${dis}>${Object.entries(SOLV).map(([k, l]) => `<option value="${k}" ${t.solvent === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label>Process</label><select name="process" ${dis}>${['normal', 'mild'].map(p => `<option ${t.process === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div><label>Number of cycles</label><input type="number" name="cycles" min="1" max="20" value="${t.cycles}" ${dis}></div>
      <div><label>Date tested</label><input type="date" name="tested_at" value="${t.tested_at || ''}" ${dis}></div>
      <div><label>Laboratory</label><input name="laboratory" value="${esc(t.laboratory || '')}" ${dis}></div>
      <div><label>Machine</label><input name="machine" value="${esc(t.machine || '')}" placeholder="e.g. Union HL, program 3" ${dis}></div>
      <div><label>Ballast / load</label><input name="ballast" value="${esc(t.ballast || '')}" placeholder="e.g. 4 kg mixed polyester" ${dis}></div></div></div>
    <div class="card"><h2>Shrinkage <small>distance between marks in mm, three marks each way (250 mm is standard)</small></h2>
      <div class="meas note"><span></span><span>Mark 1</span><span>Mark 2</span><span>Mark 3</span><span style="text-align:right">Change</span></div>
      ${meas('warp_before', 'Warp before')}${meas('warp_after', 'Warp after')}<div class="meas"><span></span><span></span><span></span><span></span><span class="res" id="sw">${pctTxt(t.shrink_warp)}</span></div>
      ${meas('weft_before', 'Weft before')}${meas('weft_after', 'Weft after')}<div class="meas"><span></span><span></span><span></span><span></span><span class="res" id="sf2">${pctTxt(t.shrink_weft)}</span></div>
      <p class="note">Minus means the fabric got smaller.</p></div>
    <div class="card"><h2>Colour check from a photo</h2>
      <p class="note">Put the untested control half and the cleaned half side by side with the grey card, in the light box, and take one photo. Same photo means same light. Then mark a box on each.</p>
      ${locked ? '' : photoPicker(['pair', 'after', 'staining', 'detail'], 'tp')}
      <div class="thumbs" style="margin-top:10px">${testPhotos.map(p => `<figure data-ph="${p.id}" class="${t.measured?.photo_id === p.id ? 'sel' : ''}"><img src="${urls[p.id]}"><figcaption>${KIND[p.kind]}${p.caption ? ' · ' + esc(p.caption) : ''}</figcaption></figure>`).join('') || '<p class="note">No photos for this test yet.</p>'}</div>
      <div id="tool" style="margin-top:12px" hidden>
        <div class="row boxkey noprint" style="margin-bottom:8px"><span class="note">Drag a box on:</span><button type="button" class="btn sm ghost on" data-b="control">Control (untested)</button><button type="button" class="btn sm ghost" data-b="tested">Cleaned</button><button type="button" class="btn sm ghost" data-b="grey">Grey card</button>
          <button type="button" class="btn sm" id="mgo">Measure</button>${locked ? '' : '<button type="button" class="btn sm ghost" id="aigo">AI check</button>'}</div>
        <canvas id="cv"></canvas></div>
      <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:12px">
        <div class="mbox" id="mres">${measTxt(t.measured)}</div><div class="mbox" id="aires">${aiTxt(t.ai)}</div></div></div>
    <div class="card"><h2>Assessment</h2>
      ${rate('colour_change', 'Colour change (1-5)', G)}${rate('colour_staining', 'Colour staining (1-5)', G)}
      ${rate('surface', 'Surface appearance', PF)}${rate('handle', 'Handle (fabric feel)', PF)}${rate('delamination', 'Delamination', PF)}${rate('embellishment', 'Embellishment stability', PF)}
      <label class="fl" style="margin-top:10px">Visual inspection notes</label><textarea name="visual_notes" ${dis}>${esc(t.visual_notes || '')}</textarea></div>
    ${claim ? `<div class="card"><h2>Likely cause <small>goes on the claim report and back to the cleaner's claim</small></h2>
      <p class="note">Cleaner says: ${esc(cd.fault || '')}${cd.what_happened ? '. ' + esc(cd.what_happened) : ''}${cd.care_label ? ' · Care label: ' + esc(cd.care_label) : ''}</p>
      <div class="fgrid"><div><label>Likely cause</label><select name="likely_cause" ${dis}><option value="">–</option>${Object.entries(CAUSE).map(([k, l]) => `<option value="${k}" ${t.likely_cause === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <label class="fl" style="margin-top:10px">Reasons <span class="note">(what in the test shows it; plain words the customer can follow)</span></label><textarea name="cause_reason" ${dis}>${esc(t.cause_reason || '')}</textarea></div>` : ''}
    <div class="card"><h2>Care recommendation</h2><div class="care">${CARE.map(([k, l]) => `<label><input type="checkbox" name="care" value="${k}" ${(t.care_codes || []).includes(k) ? 'checked' : ''} ${dis}>${l}</label>`).join('')}</div>
      <label class="fl" style="margin-top:10px">Wording on the report <span class="note">(fills from the ticks; edit as needed)</span></label><textarea name="care_text" id="ct" ${dis}>${esc(t.care_text || '')}</textarea>
      ${s.intended_care ? `<p class="note">Client's planned label: ${esc(s.intended_care)}</p>` : ''}</div>
    ${locked ? '' : `<div class="row" style="margin-bottom:30px"><button class="btn">Save</button>
      ${t.status === 'draft' ? '<button type="button" class="btn ghost" data-st="tested">Save and mark tested</button>' : ''}
      ${t.status === 'tested' ? '<button type="button" class="btn ghost" data-st="reviewed">Save and mark reviewed</button><button type="button" class="btn ghost" data-st="draft">Back to draft</button>' : ''}
      ${t.status === 'reviewed' ? `${isAdmin() ? '<button type="button" class="btn" data-st="approved">Approve and lock</button>' : '<span class="note">Waiting for a lab admin to approve.</span>'}<button type="button" class="btn ghost" data-st="draft">Back to draft</button>` : ''}
      <span class="note" id="tm"></span></div>`}
    </form>`;
  const form = $('#tf');
  const nums = k => [0, 1, 2].map(i => form[k + i].value === '' ? null : Number(form[k + i].value));
  const shr = (b, a) => { const p = b.map((x, i) => x > 0 && a[i] != null ? (a[i] - x) / x * 100 : null).filter(x => x != null); return p.length ? p.reduce((m, x) => m + x, 0) / p.length : null; };
  form.oninput = e => {
    $('#sw').textContent = pctTxt(shr(nums('warp_before'), nums('warp_after')));
    $('#sf2').textContent = pctTxt(shr(nums('weft_before'), nums('weft_after')));
    if (e.target.name === 'care') $('#ct').value = careText($$('input[name=care]:checked').map(x => x.value));
  };
  const collect = () => {
    const f = new FormData(form), r = {};
    ['solvent', 'process', 'laboratory', 'machine', 'ballast', 'visual_notes', 'care_text'].forEach(k => r[k] = String(f.get(k) || '').trim() || null);
    r.cycles = Number(f.get('cycles') || 1); r.tested_at = f.get('tested_at') || null;
    ['warp_before', 'warp_after', 'weft_before', 'weft_after'].forEach(k => r[k] = nums(k));
    ['colour_change', 'colour_staining'].forEach(k => r[k] = f.get(k) ? Number(f.get(k)) : null);
    ['surface', 'handle', 'delamination', 'embellishment'].forEach(k => r[k] = f.get(k) || null);
    ['colour_change', 'colour_staining', 'surface', 'handle', 'delamination', 'embellishment'].forEach(k => r[k + '_note'] = String(f.get(k + '_note') || '').trim() || null);
    r.care_codes = f.getAll('care');
    if (claim) { r.likely_cause = f.get('likely_cause') || null; r.cause_reason = String(f.get('cause_reason') || '').trim() || null; }
    return r;
  };
  const save = async () => { const { error } = await sb.from('lab_tests').update(collect()).eq('id', id); if (error) throw error; };
  if (!locked) {
    form.onsubmit = async e => { e.preventDefault(); try { await save(); toast('Saved.'); route(); } catch (er) { fail(er); } };
    $$('[data-st]').forEach(b => b.onclick = async () => {
      try {
        if (b.dataset.st === 'approved' && claim && (!form.likely_cause.value || !form.cause_reason.value.trim())) return fail('Fill in the likely cause and the reasons before approving a claim report.');
        if (b.dataset.st === 'approved' && !confirm(claim ? 'Approve this claim report? It locks, shows on the cleaner\'s claim straight away, and adds the test fee to what they owe.' : 'Approve this report? It locks, and the client can see it straight away.')) return;
        await save(); const { error } = await sb.rpc('lab_set_status', { p_test: id, p_status: b.dataset.st }); if (error) throw error;
        toast(STAT[b.dataset.st][0] + '.'); route();
      } catch (er) { fail(er); }
    });
    if ($('#tp')) $('#tp').onchange = async e => {
      try { $('#tpm').textContent = 'Uploading…'; for (const f of e.target.files) await uploadPhoto(s, $('#tpk').value, f, id, $('#tpc').value.trim()); await save(); route(); } catch (er) { fail(er); $('#tpm').textContent = ''; }
    };
  }
  if ($('#nv')) $('#nv').onclick = async () => {
    const why = prompt('Why does this report need changing? (shown on the new version)'); if (!why) return;
    const { data, error } = await sb.rpc('lab_new_version', { p_test: id, p_reason: why }); if (error) return fail(error);
    location.hash = '#/test/' + data;
  };
  $$('[data-ph]').forEach(fg => fg.onclick = () => { $$('[data-ph]').forEach(x => x.classList.remove('sel')); fg.classList.add('sel'); openTool(fg.dataset.ph); });

  // box-drawing tool: boxes are stored as fractions of the image so they survive any screen size
  let cur = 'control', boxes = {}, img = null, photoId = null;
  function openTool(pid, saved) {
    photoId = pid; boxes = saved ? JSON.parse(JSON.stringify(saved)) : {}; $('#tool').hidden = false;
    img = new Image(); img.crossOrigin = 'anonymous'; img.onload = draw; img.src = urls[pid];
  }
  const cv = $('#cv'), cx = cv.getContext('2d', { willReadFrequently: true });
  const COL = { control: '#2F7A4C', tested: '#B4402E', grey: '#2E6FBF' };
  function draw() {
    cv.width = img.naturalWidth; cv.height = img.naturalHeight; cx.drawImage(img, 0, 0);
    cx.lineWidth = Math.max(3, cv.width / 300);
    for (const [k, b] of Object.entries(boxes)) { cx.strokeStyle = COL[k]; cx.strokeRect(b.x * cv.width, b.y * cv.height, b.w * cv.width, b.h * cv.height);
      cx.fillStyle = COL[k]; cx.font = `${Math.round(cv.width / 40)}px sans-serif`; cx.fillText({ control: 'Control', tested: 'Cleaned', grey: 'Grey' }[k], b.x * cv.width + 6, b.y * cv.height + cv.width / 35); }
  }
  $$('[data-b]').forEach(b => b.onclick = () => { cur = b.dataset.b; $$('[data-b]').forEach(x => x.classList.toggle('on', x === b)); });
  let start = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  cv.onpointerdown = e => { if (locked) return; start = pos(e); cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!start) return; const p = pos(e); boxes[cur] = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); };
  cv.onpointerup = () => { start = null; };
  // Open the saved or latest side-by-side photo only now: openTool uses the tool's state above, and
  // calling it earlier stopped the whole screen for any test that already had that photo.
  if (t.measured?.photo_id && urls[t.measured.photo_id]) openTool(t.measured.photo_id, t.measured.boxes);
  else if (pair.length) { $(`[data-ph="${pair[pair.length - 1].id}"]`)?.classList.add('sel'); openTool(pair[pair.length - 1].id); }
  $('#mgo').onclick = async () => {
    if (!boxes.control || !boxes.tested) return fail('Mark a box on the control half and on the cleaned half first.');
    cx.drawImage(img, 0, 0); // measure on the clean image, not the outlines
    const px = b => ({ x: b.x * cv.width, y: b.y * cv.height, w: b.w * cv.width, h: b.h * cv.height });
    let m; try { m = Colour.measure(cx, { control: px(boxes.control), tested: px(boxes.tested), grey: boxes.grey ? px(boxes.grey) : null }); }
    catch (e) { draw(); return fail('Couldn\'t read the photo colours: ' + e.message); }
    draw();
    m.photo_id = photoId; m.boxes = boxes; m.at = new Date().toISOString();
    $('#mres').innerHTML = measTxt(m);
    if (!locked) {
      const { error } = await sb.from('lab_tests').update({ measured: m }).eq('id', id); if (error) return fail(error);
      if (!form.colour_change.value) { form.colour_change.value = String(m.grade); toast(`Colour change set to ${gradeTxt(m.grade)} from the photo. Check it by eye.`); }
    }
  };
  if ($('#aigo')) $('#aigo').onclick = async () => {
    if (!photoId) return fail('Pick the side-by-side photo first.');
    $('#aires').innerHTML = '<p class="note">Asking the AI…</p>';
    try {
      const m = t.measured && t.measured.photo_id === photoId ? `ΔE ${t.measured.dE}, grade ${gradeTxt(t.measured.grade)}` : '';
      const r = await fn('lab-ai', { test_id: id, photo_id: photoId, control_side: boxes.control && boxes.tested && boxes.control.x > boxes.tested.x ? 'right' : 'left',
        fabric: [s.description, s.composition, s.colour, s.watch_for].filter(Boolean).join(', '), measured: m });
      $('#aires').innerHTML = aiTxt(r.ai);
    } catch (e) { $('#aires').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
}
function measTxt(m) {
  if (!m) return '<b>Measured from the photo</b><p class="note">Pick the side-by-side photo, mark the boxes, press Measure.</p>';
  return `<b>Measured from the photo</b><div class="big">${gradeTxt(m.grade)}</div><div>Colour difference ΔE ${m.dE} (${esc(m.direction)})${m.grey ? ', grey card corrected' : ''}</div>
    ${(m.warnings || []).map(w => `<div class="note" style="color:var(--warn)">${esc(w)}</div>`).join('')}<div class="note">Indicative grey-scale grade. The tester's rating is what goes on the report.</div>`;
}
function aiTxt(a) {
  if (!a) return '<b>AI second opinion</b><p class="note">Press AI check after marking the boxes. It suggests; you decide.</p>';
  return `<b>AI second opinion</b>${a.colour_change_grade != null ? `<div class="big">${gradeTxt(a.colour_change_grade)}</div>` : ''}<div>${esc(a.summary || '')}</div>
    ${a.surface ? `<div class="note">Surface: ${esc(a.surface)}${a.surface_note ? ' · ' + esc(a.surface_note) : ''}</div>` : ''}
    ${a.photo_quality && a.photo_quality !== 'good' ? `<div class="note" style="color:var(--warn)">Photo: ${esc(a.photo_quality)}. ${esc((a.photo_issues || []).join('; '))}</div>` : ''}`;
}

/* ---------- the report, in the client's template ---------- */
async function reportView(id) {
  const { data: t, error } = await sb.from('lab_tests').select('*').eq('id', id).single();
  if (error) throw error;
  const { data: s } = await sb.from('lab_samples').select('*, lab_clients(name), lab_batches(ref, season, kind)').eq('id', t.sample_id).single();
  const claim = s.lab_batches?.kind === 'claim';
  const { data: set } = await sb.from('lab_settings').select('*').eq('org_id', t.org_id).maybeSingle();
  const photos = (await all(sb.from('lab_photos').select('*').eq('test_id', id).order('created_at'))).filter(p => ['pair', 'after', 'staining', 'detail'].includes(p.kind));
  const urls = await photoUrls(photos);
  const r = (lbl, val, note) => `<tr><td>${lbl}</td><td>${val}</td><td>${esc(note || '')}</td></tr>`;
  const sig = (n, d) => n ? `${esc(n)}${d ? ', ' + fmtD(d) : ''}` : '';
  const draft = t.status !== 'approved';
  app.innerHTML = `<div class="row noprint" style="justify-content:space-between;margin-bottom:12px"><a class="btn ghost" href="${isStaff() ? '#/test/' + id : '#/batch/' + s.batch_id}">Back</a><button class="btn" onclick="print()">Print / save PDF</button></div>
  <div class="rep">${draft ? `<div class="wm">DRAFT: ${STAT[t.status][0].toUpperCase()}, NOT YET APPROVED</div>` : ''}
  <h1>${claim ? 'GARMENT CLAIM TEST REPORT' : t.solvent === 'W' ? 'FABRIC WET CLEAN TEST REPORT' : 'FABRIC DRY CLEAN TEST REPORT'}</h1>
  <table>
    <tr><td class="k">Company</td><td class="co">${esc((s.lab_clients?.name || '').toUpperCase())}</td><td class="k">${claim ? 'Reference' : 'Season'}</td><td>${esc(claim ? s.lab_batches?.ref : s.lab_batches?.season || '')}</td></tr>
    <tr><td class="k">Fabric Code</td><td>${esc(s.fabric_code || '')}</td><td class="k">Report No.</td><td>${esc(s.report_no)}${t.version > 1 ? ' v' + t.version : ''}</td></tr>
    <tr><td class="k">Fabric Description</td><td>${esc([s.description, s.composition].filter(Boolean).join(', '))}</td><td class="k">Date Tested</td><td>${fmtD(t.tested_at)}</td></tr>
    <tr><td class="k">Colour</td><td>${esc(s.colour || '')}</td><td></td><td></td></tr>
    <tr class="sec"><td colspan="4">TEST DETAILS</td></tr>
    <tr><td class="k">Test Method</td><td colspan="3">${t.solvent === 'W' ? 'Professional Wet Clean' : 'Professional Dry Clean'}</td></tr>
    <tr><td class="k">Solvent</td><td colspan="3">${esc(SOLV[t.solvent])}</td></tr>
    <tr><td class="k">Process</td><td colspan="3">${t.process === 'mild' ? 'Mild' : 'Normal'}</td></tr>
    <tr><td class="k">Number of Cycles</td><td colspan="3">${t.cycles}</td></tr>
    <tr><td class="k">Laboratory</td><td colspan="3">${esc(t.laboratory || '')}</td></tr>
  </table>
  <table style="margin-top:-1px">
    <tr class="sec"><td colspan="3">ASSESSMENT RESULTS</td></tr>
    <tr><td class="k">Property</td><td class="k" style="width:18%">Rating</td><td class="k" style="text-align:center">Comments</td></tr>
    ${r('Colour Change', gradeTxt(t.colour_change), t.colour_change_note)}${r('Colour Staining', gradeTxt(t.colour_staining), t.colour_staining_note)}
    ${r('Shrinkage (Warp %)', pctTxt(t.shrink_warp), '')}${r('Shrinkage (Weft %)', pctTxt(t.shrink_weft), '')}
    ${r('Surface Appearance', pf(t.surface), t.surface_note)}${r('Handle (Fabric Feel)', pf(t.handle), t.handle_note)}
    ${r('Delamination', pf(t.delamination), t.delamination_note)}${r('Embellishment Stability', pf(t.embellishment), t.embellishment_note)}
    <tr class="sec"><td colspan="3">VISUAL INSPECTION NOTES</td></tr><tr><td colspan="3" class="tall">${esc(t.visual_notes || '')}</td></tr>
    ${claim ? `<tr class="sec"><td colspan="3">LIKELY CAUSE</td></tr><tr><td colspan="3" class="tall"><b>${esc(CAUSE[t.likely_cause] || '')}</b>${t.cause_reason ? '<br>' + esc(t.cause_reason) : ''}</td></tr>` : ''}
    <tr class="sec"><td colspan="3">CARE RECOMMENDATION</td></tr><tr><td colspan="3" class="tall">${esc(t.care_text || '')}</td></tr>
  </table>
  <table style="margin-top:-1px">
    <tr><td class="k">Tested by</td><td>${sig(t.tested_by_name, t.tested_at)}</td><td class="k">Reviewed by</td><td>${sig(t.reviewed_by_name, t.reviewed_at)}</td></tr>
    <tr><td class="k">Approved</td><td colspan="3">${sig(t.approved_by_name, t.approved_at)}</td></tr>
  </table>
  ${t.version > 1 ? `<p class="foot">Version ${t.version}, replacing an earlier report: ${esc(t.change_reason || '')}</p>` : ''}
  <p class="foot">${esc(set?.lab_name || S.lab)}${set?.address ? ', ' + esc(set.address) : ''}. ${esc(set?.disclaimer || 'Professional cleaning trial and care assessment of the swatch supplied. Results apply only to the sample tested and are not a NATA-accredited laboratory test. The care label remains the responsibility of the garment supplier.')}</p>
  ${photos.length ? `<div class="pb"></div><h1>PHOTOS · ${esc(s.report_no)}</h1><div class="pics">${photos.map(p => `<div><img src="${urls[p.id]}">${KIND[p.kind]}${p.caption ? ' · ' + esc(p.caption) : ''}</div>`).join('')}</div>` : ''}
  </div>`;
}

/* ---------- clients and people (lab admins) ---------- */
async function clientsView() {
  const cl = await all(sb.from('lab_clients').select('*').eq('org_id', S.org).order('name'));
  const { data: set } = await sb.from('lab_settings').select('*').eq('org_id', S.org).maybeSingle();
  const ch = await all(sb.from('lab_charges').select('*, lab_clients(name)').eq('org_id', S.org).order('created_at', { ascending: false }));
  const owed = ch.filter(c => c.status === 'owed');
  app.innerHTML = head('Clients', 'Labels and retailers we test for')
    + `<div class="card"><table><thead><tr><th>Name</th><th>Contact</th><th>Email</th><th>Active</th><th></th></tr></thead><tbody>${cl.map(c => `<tr data-id="${c.id}">
      <td><input name="name" value="${esc(c.name)}"></td><td><input name="contact_name" value="${esc(c.contact_name || '')}"></td><td><input name="contact_email" value="${esc(c.contact_email || '')}"></td>
      <td><input type="checkbox" name="active" ${c.active ? 'checked' : ''}></td><td><button class="btn sm ghost" data-save>Save</button></td></tr>`).join('')}</tbody></table>
      <form id="ncf" class="row" style="margin-top:12px"><input id="ncn" placeholder="New client name" required><input id="ncc" placeholder="Contact"><input id="nce" placeholder="Email" type="email"><button class="btn">Add client</button></form>
      <p class="note">To give a client a login, add them on People with the role Client.</p></div>
    <div class="card"><h2>Our lab details <small>printed at the foot of every report</small></h2><form id="lsf"><div class="fgrid">
      <div><label>Lab name</label><input name="lab_name" value="${esc(set?.lab_name || '')}" required></div><div><label>Address</label><input name="address" value="${esc(set?.address || '')}"></div>
      <div><label>Report number prefix</label><input name="prefix" value="${esc(set?.prefix || 'L')}"></div><div><label>Laboratory (on each test)</label><input name="default_laboratory" value="${esc(set?.default_laboratory || '')}"></div></div>
      <label class="fl" style="margin-top:10px">Disclaimer</label><textarea name="disclaimer">${esc(set?.disclaimer || '')}</textarea>
      <div class="fgrid" style="margin-top:10px"><div><label>Claim test fee, ex GST</label><input name="claim_fee_ex_gst" type="number" step="0.01" value="${set?.claim_fee_ex_gst ?? 95}"></div>
        <div><label>Where cleaners post claim garments</label><input name="claim_address" value="${esc(set?.claim_address || '')}" placeholder="Printed on the send-in sheet"></div></div>
      <div class="row" style="margin-top:10px"><button class="btn ghost">Save lab details</button></div></form></div>
    <div class="card"><h2>Claim tests to invoice <small>${owed.length} owed, $${owed.reduce((a, c) => a + Number(c.amount_ex_gst), 0).toFixed(2)} ex GST</small></h2>
      ${ch.length ? `<table><thead><tr><th>Date</th><th>Cleaner</th><th>Test</th><th>Ex GST</th><th>Status</th><th>Invoice</th><th></th></tr></thead><tbody>${ch.map(c => `<tr data-ch="${c.id}"><td>${fmtD(c.created_at)}</td><td>${esc(c.lab_clients?.name)}</td><td>${esc(c.description)}</td><td>$${Number(c.amount_ex_gst).toFixed(2)}</td>
        <td><select name="status">${['owed', 'invoiced', 'waived'].map(x => `<option ${c.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td><td><input name="invoice_ref" value="${esc(c.invoice_ref || '')}" placeholder="e.g. INV-0001"></td><td><button class="btn sm ghost" data-chs>Save</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="note">None yet. Each claim report approved adds its fee here, to invoice once Hangr has its own company and Xero.</p>'}</div>`;
  $$('[data-chs]').forEach(b => b.onclick = async () => {
    const tr = b.closest('tr'); const { error } = await sb.from('lab_charges').update({ status: $('[name=status]', tr).value, invoice_ref: $('[name=invoice_ref]', tr).value.trim() || null, updated_at: new Date().toISOString() }).eq('id', tr.dataset.ch);
    if (error) fail(error); else toast('Saved.');
  });
  $$('[data-save]').forEach(b => b.onclick = async () => {
    const tr = b.closest('tr'), g = n => $(`[name=${n}]`, tr);
    const { error } = await sb.from('lab_clients').update({ name: g('name').value.trim(), contact_name: g('contact_name').value.trim() || null, contact_email: g('contact_email').value.trim() || null, active: g('active').checked }).eq('id', tr.dataset.id);
    if (error) fail(error); else toast('Saved.');
  });
  $('#ncf').onsubmit = async e => { e.preventDefault(); const { error } = await sb.from('lab_clients').insert({ org_id: S.org, name: $('#ncn').value.trim(), contact_name: $('#ncc').value.trim() || null, contact_email: $('#nce').value.trim() || null }); if (error) return fail(error); S.clients = await all(sb.from('lab_clients').select('*').eq('org_id', S.org).order('name')); route(); };
  $('#lsf').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); Object.keys(f).forEach(k => f[k] = String(f[k]).trim() || null);
    const { error } = await sb.from('lab_settings').upsert({ org_id: S.org, ...f, prefix: f.prefix || 'L', claim_fee_ex_gst: Number(f.claim_fee_ex_gst) || 95 }); if (error) fail(error); else toast('Saved.');
  };
}
async function peopleView() {
  app.innerHTML = head('People', 'Who can use Hangr Lab') + '<div class="card"><p class="note">Loading…</p></div>';
  const { members } = await fn('lab-users', { action: 'list', org_id: S.org });
  const cname = id => S.clients.find(c => c.id === id)?.name || '';
  const ROLE = { admin: 'Lab admin (tests, reviews, approves)', tester: 'Tester (tests and reviews)', client: 'Client' };
  app.innerHTML = head('People', 'Who can use Hangr Lab')
    + `<div class="card"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Login</th><th></th></tr></thead><tbody>${members.map(m => `<tr>
      <td>${esc(m.full_name || '')}</td><td>${esc(m.email || '')}</td><td>${esc(ROLE[m.role])}${m.client_id ? ': ' + esc(cname(m.client_id)) : ''}</td>
      <td>${m.confirmed ? (m.two_factor ? chip('Active', 'ok') : chip('No two-factor yet', 'warn')) : chip('Invite not opened', 'warn')}${m.last_sign_in ? ` <span class="note">last in ${fmtD(m.last_sign_in)}</span>` : ''}</td>
      <td><button class="btn sm ghost" data-rs="${m.id}">${m.confirmed ? 'Password reset' : 'Resend invite'}</button> <button class="btn sm ghost" data-rm="${m.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h2>Add someone</h2><form id="inv"><div class="fgrid">
      <div><label>Name</label><input id="iname" required></div><div><label>Email</label><input id="iem" type="email" required></div>
      <div><label>Role</label><select id="irole">${Object.entries(ROLE).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
      <div id="iclw" hidden><label>Client</label><select id="icl">${S.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div></div>
      <div class="row" style="margin-top:12px"><button class="btn">Add</button><span class="note">Anyone who already signs in to Hangr Ops keeps the same login. Anyone new gets an email to set a password.</span></div></form></div>`;
  $('#irole').onchange = () => $('#iclw').hidden = $('#irole').value !== 'client';
  $('#inv').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await fn('lab-users', { action: 'invite', org_id: S.org, email: $('#iem').value, full_name: $('#iname').value.trim(), role: $('#irole').value, client_id: $('#icl').value, site: location.origin + location.pathname });
      toast(r.invited ? 'Invite sent.' : 'Added. They sign in with their existing Hangr login.'); route();
    } catch (er) { fail(er); }
  };
  $$('[data-rs]').forEach(b => b.onclick = async () => { try { await fn('lab-users', { action: 'resend', org_id: S.org, member_id: b.dataset.rs, site: location.origin + location.pathname }); toast('Email sent.'); } catch (er) { fail(er); } });
  $$('[data-rm]').forEach(b => b.onclick = async () => { if (!confirm('Remove their Hangr Lab access? Their Hangr Ops login is not affected.')) return; try { await fn('lab-users', { action: 'remove', org_id: S.org, member_id: b.dataset.rm }); route(); } catch (er) { fail(er); } });
}

/* ---------- method guide for the bench ---------- */
function howView() {
  app.innerHTML = head('How to test a fabric', 'Bench guide') + `<div class="card" style="max-width:860px;line-height:1.6">
  <h2>1. On arrival</h2><p>Open the batch, press <b>Mark received</b>, print the labels. Photograph each swatch flat on the grey card (Photos on arrival). Cut each swatch in two: the <b>control</b> half is never cleaned and keeps the CONTROL label; the other half gets the TEST label.</p>
  <h2>2. Mark for shrinkage</h2><p>On the test half, mark three pairs of points 250 mm apart along the warp (lengthways) and three across the weft, with a fine fabric pen. Measure each and type them in as <b>before</b>. Smaller swatches: use whatever distance fits and type the real measurement.</p>
  <h2>3. Clean</h2><p>Run the test half the same way every time: same machine, same program, a ballast load of similar garments, the solvent and process the test asks for. Write the machine and load on the test so next season can be run the same way.</p>
  <h2>4. Measure and photograph</h2><p>Lay the piece flat for 30 minutes, then re-measure the same marks as <b>after</b>. Shrinkage works itself out.</p>
  <p>Put the <b>control half and the cleaned half side by side</b>, with the grey card next to them, inside the light box. Phone straight above, no flash, no shadows, fill the frame. Add it as <b>Side by side</b>. Because both halves are in one photo, they are in exactly the same light, which is what makes the colour check fair.</p>
  <h2>5. Colour check</h2><p>Tap the side-by-side photo, drag a box on the control, on the cleaned half and on the grey card, press <b>Measure</b>. It gives a colour difference and an indicative grade. Then look at the two halves yourself, by daylight or under the light box, against the grey scale, and set the rating you see. <b>AI check</b> gives a second opinion on colour and surface; it never sets anything.</p>
  <h2>6. Assess and recommend</h2><p>Fill in staining, surface, handle, delamination and embellishments, with a comment wherever something isn't a clean pass. Tick the care symbols; the wording fills in. If the fabric failed, start another test with a milder process from the fabric page.</p>
  <h2>7. Review and approve</h2><p><b>Mark tested</b>, then a second person checks it and presses <b>Mark reviewed</b>, then a lab admin presses <b>Approve and lock</b>. The client can see the report the moment it's approved. To change an approved report, start a new version and say why.</p>
  <h2>Kit</h2><p>A photo light box with daylight LEDs (5000-6500K), a grey card, an ISO 105 grey scale for colour change and one for staining, a steel ruler, a fabric marker. For staining, sew a small piece of white multifibre test fabric to the test half before cleaning and photograph it after.</p></div>`;
}

boot();

// ===== Common answers =====
// A "Common answers" drop-down under the boxes testers keep typing the same few things into.
// A pick writes the wording into the box, where it is edited like anything else; free typing stays.
// Hangr's lists live here and change only when David approves new wording (AIOS plan
// plans/2026-12-11-common-answer-dropdowns.md). The Lab's own answers sit in lab_settings.quick_picks
// (lab_0005) and only Lab admins add or remove them. Machine and laboratory also offer what this
// lab has typed on earlier tests.
//   mode 'one' replaces, 'many' adds after a comma, 'sentence' adds a sentence to finish on a new line.
const QP = {
  garment: { mode: 'many', items: ['Suit', 'Suit jacket or blazer', 'Trousers', 'Skirt', 'Dress', 'Evening or formal gown', 'Wedding gown', 'Shirt', 'Blouse', 'Knitwear or jumper', 'Coat or overcoat', 'Puffer or down jacket', 'Leather or suede jacket', 'Tie', 'School uniform', 'Work uniform', 'Doona or quilt', 'Blanket', 'Curtains', 'Cushion covers', 'Rug'] },
  colour: { mode: 'many', items: ['Black', 'Navy', 'Charcoal', 'Grey', 'White', 'Ivory or cream', 'Beige or camel', 'Brown', 'Red', 'Pink', 'Green', 'Blue', 'Multi-coloured or print'] },
  fabric: { mode: 'many', items: ['Wool', 'Wool blend', 'Cashmere', 'Silk', 'Linen', 'Cotton', 'Viscose or rayon', 'Acetate', 'Polyester', 'Nylon', 'Elastane blend', 'Leather', 'Suede', 'Down', 'Polyurethane (PU) coated'] },
  careLabel: { mode: 'many', items: ['Dry clean only', 'Dry clean, perc (P)', 'Dry clean, hydrocarbon only (F)', 'Professional wet clean (W)', 'Hand wash only', 'Machine wash cold', 'Do not dry clean', 'Do not wash', 'No care label'] },
  watch: { mode: 'many', items: ['Beading', 'Sequins', 'Bonding', 'Foil or metallic print', 'PU coating', 'Leather or suede trim', 'Pleats', 'Fusing or interfacing'] },
  ballast: { mode: 'one', items: ['4 kg mixed polyester', '2 kg cotton', 'Garment-weight polyester load'] },
  machine: { mode: 'one', items: [], past: 'machine' },
  laboratory: { mode: 'one', items: [], past: 'laboratory' },
  colour_change: { mode: 'many', items: ['No visible change', 'Slight overall fading', 'Uneven or patchy loss', 'Loss at seams and edges'] },
  colour_staining: { mode: 'many', items: ['No staining', 'Slight staining on the white', 'Dye transfer to lining or trim'] },
  surface: { mode: 'many', items: ['No change', 'Pilling', 'Shine', 'Fibre loss or fuzzing', 'Puckering'] },
  handle: { mode: 'many', items: ['No change', 'Slightly harsher', 'Stiff', 'Softer or limp'] },
  delamination: { mode: 'many', items: ['None', 'Bubbling', 'Lifting at edges', 'Fully separated'] },
  embellishment: { mode: 'many', items: ['All secure', 'Beads loose', 'Sequins dulled or curled', 'Glue failed', 'Foil or print lifted'] },
  visual: { mode: 'sentence', items: ['No visible change to the cleaned half', 'Slight colour loss compared with the control', 'Shrinkage visible at seams', 'Bubbling of the bonded areas', 'Trim loosened', 'Stain or residue visible before testing'] },
  // Reasons follow the likely cause picked above them.
  reason: { mode: 'sentence', byCause: {
    manufacturer: ['The care label allows this process, but the fabric failed under it in our controlled test.', 'The dye is not fast to dry cleaning solvent: the colour loss in our test matches the garment.', 'The fabric shrank more than 3% in our test, beyond what the labelled process should cause.', 'The coating or bonding failed in one normal cycle, so it is not fit for the process on the label.', "The trims or beads can't take the cleaning method the label gives.", 'The care label is missing, incomplete or wrong.'],
    cleaning: ['The same fabric came through our test unchanged under the labelled process, which points to how it was cleaned.', 'The damage is consistent with more heat (pressing or drying) than the fabric can take.', 'The damage is consistent with a harsher process than the label allows.', 'The damage is consistent with too much mechanical action in the machine.'],
    customer: ['The damage is in areas of wear: underarms, collar and cuffs.', 'The marks are consistent with perspiration, deodorant, perfume or a spill that was there before cleaning and has since oxidised.', 'There are signs of earlier home treatment or a previous clean.', 'The fading is on exposed areas and consistent with sun or light, not cleaning.'],
    unclear: ["The test fabric came through unchanged, but we can't recreate the garment's history.", "There wasn't enough matching fabric to test.", 'The results are borderline either way.'] } }
};
const QP_FIELDS = [
  ['#af [name=description], #sf [name=description]', 'garment'], ['#af [name=colour], #sf [name=colour]', 'colour'],
  ['#af [name=composition], #sf [name=composition]', 'fabric'], ['#af [name=intended_care], #sf [name=intended_care]', 'careLabel'],
  ['#af [name=watch_for], #sf [name=watch_for]', 'watch'],
  ['#tf [name=machine]', 'machine'], ['#tf [name=laboratory]', 'laboratory'], ['#tf [name=ballast]', 'ballast'],
  ['#tf [name=colour_change_note]', 'colour_change'], ['#tf [name=colour_staining_note]', 'colour_staining'],
  ['#tf [name=surface_note]', 'surface'], ['#tf [name=handle_note]', 'handle'], ['#tf [name=delamination_note]', 'delamination'],
  ['#tf [name=embellishment_note]', 'embellishment'], ['#tf [name=visual_notes]', 'visual'], ['#tf [name=cause_reason]', 'reason']
];
function qpApply(current, pick, mode) {
  const cur = String(current || '').trim();
  if (!cur || mode === 'one') return pick;
  if (cur.split(mode === 'sentence' ? /\n/ : /,\s*/).map(s => s.trim()).includes(pick)) return cur;
  return mode === 'sentence' ? cur + '\n' + pick + ' ' : cur + ', ' + pick;
}
const QPS = { org: null, own: {}, past: { machine: [], laboratory: [] } };
async function qpLoad() {
  if (!S.org || QPS.org === S.org) return;
  QPS.org = S.org;
  try {
    const { data } = await sb.from('lab_settings').select('quick_picks').eq('org_id', S.org).maybeSingle();
    QPS.own = (data && data.quick_picks) || {};
    if (isStaff()) {
      const rows = await all(sb.from('lab_tests').select('machine, laboratory').eq('org_id', S.org).limit(500));
      ['machine', 'laboratory'].forEach(k => QPS.past[k] = [...new Set(rows.map(r => (r[k] || '').trim()).filter(Boolean))].sort().slice(0, 30));
    }
  } catch (e) { /* the drop-downs still offer Hangr's lists */ }
  qpRefresh();
}
function qpItems(key, el) {
  const L = QP[key];
  if (L.byCause) { const c = el.form && el.form.likely_cause ? el.form.likely_cause.value : ''; return c ? L.byCause[c] || [] : []; }
  return L.items;
}
function qpSelectHtml(key, el) {
  const L = QP[key], items = qpItems(key, el), own = (QPS.own[key] || []).filter(Boolean), past = L.past ? QPS.past[L.past] : [];
  const edit = isAdmin();
  const opts = a => a.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  const none = L.byCause && !items.length ? '<option value="" disabled>Pick the likely cause first</option>' : '';
  if (!items.length && !own.length && !past.length && !edit && !none) return '';
  return `<option value="">Common answers ▾</option>${none}`
    + (items.length ? `<optgroup label="Hangr">${opts(items)}</optgroup>` : '')
    + (past.length ? `<optgroup label="Used before">${opts(past)}</optgroup>` : '')
    + (own.length ? `<optgroup label="Your lab's answers">${opts(own)}</optgroup>` : '')
    + (edit ? `<optgroup label="Change your answers"><option value="__add">+ Save what's in the box as one of your answers</option>${own.length ? '<option value="__remove">Remove one of your answers…</option>' : ''}</optgroup>` : '');
}
async function qpSaveOwn(key, list) {
  const next = { ...QPS.own, [key]: list };
  const { data, error } = await sb.from('lab_settings').update({ quick_picks: next }).eq('org_id', S.org).select('org_id');
  if (error) return fail(error);
  if (!data || !data.length) return fail('Fill in Clients > Our lab details and save them once before saving your own answers.');
  QPS.own = next; qpRefresh(); toast('Saved.');
}
function qpEnhance() {
  QP_FIELDS.forEach(([sel, key]) => $$(sel).forEach(el => {
    if (el.dataset.qpDone) return;
    el.dataset.qpDone = '1';
    const s = document.createElement('select');
    s.className = 'qp-select'; s.setAttribute('aria-label', 'Common answers');
    const fill = () => { s.innerHTML = qpSelectHtml(key, el); s.hidden = !s.innerHTML || el.disabled; };
    fill();
    if (el.parentElement.classList.contains('rate')) { const w = document.createElement('div'); el.replaceWith(w); w.append(el); }
    el.insertAdjacentElement('afterend', s);
    if (QP[key].byCause && el.form && el.form.likely_cause) el.form.likely_cause.addEventListener('change', fill);
    s.addEventListener('change', async () => {
      const v = s.value; s.value = '';
      if (!v) return;
      if (v === '__add') {
        const t = String(el.value || '').trim().replace(/\s+/g, ' ').slice(0, 300);
        if (!t) return toast('Type the answer in the box first, then save it from here.', true);
        const own = QPS.own[key] || [];
        if (own.includes(t) || qpItems(key, el).includes(t)) return toast('That one is already in the list.');
        return qpSaveOwn(key, own.concat(t));
      }
      if (v === '__remove') {
        const own = QPS.own[key] || [];
        const pick = prompt('Which of your answers should go? Type its number:\n\n' + own.map((x, i) => `${i + 1}. ${x}`).join('\n'));
        const i = Number(pick) - 1;
        if (pick == null || !(i >= 0 && i < own.length)) return;
        return qpSaveOwn(key, own.filter((x, j) => j !== i));
      }
      el.value = qpApply(el.value, v, QP[key].mode);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
    });
  }));
}
function qpRefresh() {
  $$('.qp-select').forEach(s => s.remove());
  $$('[data-qp-done]').forEach(el => { delete el.dataset.qpDone; });
  qpEnhance();
}
new MutationObserver(() => { if (!qpEnhance.q) { qpEnhance.q = true; requestAnimationFrame(() => { qpEnhance.q = false; qpLoad(); qpEnhance(); }); } })
  .observe(app, { childList: true, subtree: true });

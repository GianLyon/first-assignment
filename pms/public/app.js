// Azeli PMS: staff web app (talks to the JSON API under /api).
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
  const ugx = (n) => 'UGX ' + num(n);
  const fdate = (d) => d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '';
  const fdateLong = (d) => d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const ftime = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const nights = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5);
  const guestName = (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim();
  const DEPT = { rooms: 'Rooms', fnb: 'Food & beverage', amenities: 'Amenities', events: 'Events', other: 'Other' };
  const METHOD = { cash: 'Cash', card: 'Card', mobile_money: 'Mobile money', bank_transfer: 'Bank transfer', company_account: 'Company account' };
  const STATUS = { reserved: ['Reserved', 'info'], in_house: ['In-house', 'ink'], checked_out: ['Checked out', ''], cancelled: ['Cancelled', 'bad'], no_show: ['No-show', 'bad'] };
  const ROLE = { admin: 'Administrator', manager: 'Manager', front_office: 'Front office', housekeeping: 'Housekeeping', accountant: 'Accountant', night_auditor: 'Night auditor', waiter: 'Waiter / cashier', kitchen: 'Kitchen / bar', storekeeper: 'Storekeeper', hr_officer: 'HR officer', maintenance: 'Maintenance' };
  const HK = { clean: 'Clean', dirty: 'Dirty', out_of_order: 'Out of order' };

  let ME = null, CAN = {}, SETTINGS = null, MFA = {}, DEMO = null;
  const ui = { tab: {}, q: {} };

  /* ---------- API ---------- */
  async function api(method, path, body) {
    const res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body !== undefined || method !== 'GET' ? { 'content-type': 'application/json' } : {}, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !['/auth/login', '/auth/mfa'].includes(path)) { ME = null; renderLogin('Your session has ended. Please sign in again.'); throw new Error('Signed out'); }
    if (!res.ok) { const e = new Error(data.error || 'Request failed'); e.details = data.details; e.status = res.status; throw e; }
    return data;
  }
  const GET = (p) => api('GET', p), POST = (p, b) => api('POST', p, b), PUT = (p, b) => api('PUT', p, b), PATCH = (p, b) => api('PATCH', p, b), DEL = (p) => api('DELETE', p);

  /* ---------- UI helpers ---------- */
  function toast(html, bad = false) { const t = document.createElement('div'); t.className = 'toast'; if (bad) t.classList.add('toast-bad'); t.innerHTML = html; $('#toasts').appendChild(t); while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove(); setTimeout(() => t.remove(), 5000); }
  let modalSubmit = null;
  function modal(title, body, onSubmit) { $('#modal-title').textContent = title; $('#modal-body').innerHTML = body; modalSubmit = onSubmit || null; $('#modal').hidden = false; const f = $('#modal-body input:not([type=hidden]), #modal-body select, #modal-body textarea'); if (f) f.focus(); }
  const closeModal = () => { $('#modal').hidden = true; modalSubmit = null; };
  const pill = (t, c = '') => `<span class="pill ${c}">${esc(t)}</span>`;
  const statusPill = (s) => pill(...(STATUS[s] || [s, '']));
  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const table = (head, rows, empty = 'Nothing to show.') => `<div class="tbl-wrap"><table class="list"><thead><tr>${head.map((h) => `<th class="${h.startsWith('#') ? 'num' : ''}">${esc(h.replace(/^#/, ''))}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${head.length}" class="empty">${esc(empty)}</td></tr>`}</tbody></table></div>`;
  const tabs = (key, list, def) => { const cur = ui.tab[key] || def || list[0][0]; return `<div class="tabs" role="tablist">${list.map(([v, l]) => `<button type="button" role="tab" aria-selected="${v === cur}" class="${v === cur ? 'on' : ''}" data-action="tab" data-key="${key}" data-val="${v}">${esc(l)}</button>`).join('')}</div>`; };
  const cur = (key, def) => ui.tab[key] || def;
  const formErr = (form, msg) => { let n = form.querySelector('.form-err'); if (!n) { n = document.createElement('p'); n.className = 'note err form-err'; form.prepend(n); } n.textContent = msg; };
  const cancelBtn = '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>';

  /* ---------- login ---------- */
  function renderLogin(msg = '') {
    closeModal();
    $('#root').innerHTML = `<div class="login-wrap"><form class="login form" data-form="login">
      <div class="brand login-brand"><img class="mark" src="/brand/azeli-mark.svg" alt="" width="48" height="48"><span>Azeli<small>Property Management Software</small></span></div>
      <h1>Sign in</h1><p class="muted mt0">Use the account your administrator gave you.</p>
      ${msg ? `<p class="note err">${esc(msg)}</p>` : ''}
      <label>Username<input name="username" autocomplete="username" required autofocus></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn btn-gold">Sign in</button><div id="demo-entry"></div></form></div>`;
    fetch('/api/demo-info').then((r) => r.json()).then((d) => { DEMO = d; if (d.demo && $('#demo-entry')) $('#demo-entry').innerHTML = '<p class="small muted center">or</p><button type="button" class="btn btn-ok" data-action="demo-enter">Explore the demo hotel</button><p class="small muted center">No sign-up needed. A sample hotel, reset every night.</p>'; }).catch(() => {});
  }

  async function fillBackups() {
    const b = await GET('/backups').catch((e) => ({ error: e.message }));
    const el = $('#backups-card'); if (!el) return;
    if (b.error) { el.innerHTML = `<h2 class="sec">Backups</h2><p class="err">${esc(b.error)}</p>`; return; }
    const ready = b.key_set && b.storage_set;
    el.innerHTML = `<h2 class="sec">Backups</h2>
      <p>${ready ? `${pill('On', 'ok')} An encrypted copy of everything is stored off-site every night after ${String(b.hour).padStart(2, '0')}:00 (Kampala time), in <code class="mono">${esc(b.bucket)}</code>: one for each day of the last month, and one for every month.` : `${pill('Not set up', 'warn')} Nightly off-site backups need the storage and key settings on the server (see the go-live guide, "Backups"). ${b.key_set ? 'The key is set, so you can download a backup now.' : ''}`}</p>
      ${b.alert_email ? '' : '<p class="small muted">Tip: set BACKUP_ALERT_EMAIL to be emailed if a backup fails.</p>'}
      <div class="actions">${b.key_set ? '<a class="btn btn-ghost" href="/api/backups/download" download>Download a backup now</a>' : ''}${ready ? '<button class="btn btn-gold" data-action="backup-now">Back up now</button>' : ''}</div>
      ${table(['Started', 'How', 'Status', '#Size', '#Records', 'Stored as'], b.runs.map((r) => `<tr><td class="nowrap">${ftime(r.started_at)}</td><td>${esc({ scheduled: 'Nightly', manual: `Now${r.by_name ? ' · ' + r.by_name : ''}`, download: `Downloaded${r.by_name ? ' · ' + r.by_name : ''}` }[r.trigger])}</td>
        <td>${r.status === 'ok' ? pill('OK', 'ok') : r.status === 'failed' ? `${pill('Failed', 'bad')}<br><span class="small err">${esc(r.error || '')}</span>` : pill('Running', 'info')}</td><td class="num">${r.size_bytes ? `${num(Math.round(r.size_bytes / 1024))} KB` : ''}</td><td class="num">${r.rows ? num(r.rows) : ''}</td><td class="small">${esc(r.object_key || (r.trigger === 'download' ? 'your computer' : ''))}</td></tr>`), 'No backups yet.')}
      <p class="small muted">Backups are encrypted with your backup key. Keep the key in a password manager as well: without it no one, not even Azeli, can open a backup.</p>`;
  }
  function renderMfaStep(challenge, msg = '') {
    $('#root').innerHTML = `<div class="login-wrap"><form class="login form" data-form="login-mfa" data-challenge="${esc(challenge)}">
      <div class="brand login-brand"><img class="mark" src="/brand/azeli-mark.svg" alt="" width="48" height="48"><span>Azeli<small>Property Management Software</small></span></div>
      <h1>Two-step sign-in</h1><p class="muted mt0">Open your authenticator app and enter the 6-digit code for Azeli PMS. Lost your phone? Use one of your recovery codes.</p>
      ${msg ? `<p class="note err">${esc(msg)}</p>` : ''}
      <label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" required autofocus maxlength="12" class="code-input"></label>
      <button class="btn btn-gold">Continue</button><button type="button" class="btn btn-ghost" data-action="back-to-login">Back</button></form></div>`;
  }
  // set-up: QR code, then the first code, then the recovery codes
  async function mfaSetupHtml(forced) {
    const st = await POST('/auth/mfa/setup');
    return `${forced ? '<p class="note">Your administrator requires two-step sign-in for your role. Set it up to continue.</p>' : ''}
      <ol class="steps-list"><li>Install an authenticator app on your phone: <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or <b>Authy</b> (free).</li>
      <li>In the app, add an account and scan this code:</li></ol>
      <div class="qr">${st.qr_svg}</div>
      <p class="small muted center">Cannot scan? Enter this key in the app: <code class="mono">${esc(st.secret)}</code></p>
      <form class="form" data-form="mfa-enable"><label>3. Enter the 6-digit code the app shows<input name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="6" class="code-input"></label>
      <div class="actions">${forced ? '<button type="button" class="btn btn-ghost" data-action="logout">Sign out</button>' : cancelBtn}<button class="btn btn-gold">Turn on two-step sign-in</button></div></form>`;
  }
  function showRecoveryCodes(codes, justEnabled) {
    const html = `<p>${justEnabled ? '<b>Two-step sign-in is on.</b> ' : ''}Keep these <b>recovery codes</b> somewhere safe (print them or save them in a password manager). Each one signs you in once if you lose your phone. They are shown only now.</p>
      <div class="recovery">${codes.map((c) => `<code class="mono">${esc(c)}</code>`).join('')}</div>
      <div class="actions"><button type="button" class="btn btn-ghost" data-action="print">Print</button><button type="button" class="btn btn-gold" data-action="mfa-done">I have saved them</button></div>`;
    if ($('#modal').hidden) modal('Recovery codes', html); else { $('#modal-title').textContent = 'Recovery codes'; $('#modal-body').innerHTML = html; }
    document.body.classList.add('printing-modal');
  }
  async function renderForcedSetup() {
    $('#root').innerHTML = `<div class="login-wrap"><div class="login form wide"><div class="brand login-brand"><img class="mark" src="/brand/azeli-mark.svg" alt="" width="48" height="48"><span>Azeli<small>Property Management Software</small></span></div>
      <h1>Set up two-step sign-in</h1><div id="forced-setup"><p>Loading…</p></div></div></div>`;
    $('#forced-setup').innerHTML = await mfaSetupHtml(true);
  }

  /* ---------- shell ---------- */
  const NAV = [
    ['Front office', [['dashboard', 'Dashboard', 'reservations.view'], ['assistant', 'Assistant', 'assistant.use'], ['board', 'Room board', 'reservations.view'], ['housekeeping', 'Housekeeping', 'housekeeping.update'], ['inbox', 'WhatsApp inbox', 'messages.use'], ['phonebook', 'Phone book', 'messages.use'], ['reservations', 'Reservations', 'reservations.view'], ['availability', 'Availability', 'reservations.view'], ['audit', 'Night audit', 'audit.run']]],
    ['Distribution', [['rates', 'Rates & availability', 'reservations.view'], ['plans', 'Rate plans', 'distribution.manage'], ['channels', 'Channels (OTAs)', 'distribution.manage'], ['bookingengine', 'Booking engine', 'settings.manage']]],
    ['Food & beverage', [['pos', 'Point of sale', 'pos.use'], ['kitchen', 'Kitchen & bar screen', 'pos.kitchen'], ['menu', 'Menu & tables', 'pos.manage'], ['possales', 'F&B sales', 'reports.view']]],
    ['Stores & purchasing', [['stock', 'Stock', 'inventory.view'], ['requisitions', 'Requisitions', 'requisition.create'], ['purchasing', 'Purchasing', 'inventory.receive'], ['counts', 'Stock counts', 'stock.count'], ['stockitems', 'Items & recipes', 'inventory.manage'], ['invreports', 'Inventory reports', 'inventory.view']]],
    ['Finance', [['reports', 'Reports', 'reports.view'], ['cash', 'Daily cash', 'cash.view'], ['cards', 'OTA virtual cards', 'payments.post'], ['companies', 'Company accounts', 'finance.view'], ['payables', 'Suppliers & bills', 'finance.view'], ['money', 'Expenses & transfers', 'finance.view'], ['bankrec', 'Bank reconciliation', 'finance.view'], ['statements', 'Financial statements', 'finance.view'], ['accounts', 'Trial balance & journal', 'accounts.view'], ['chart', 'Chart of accounts', 'accounts.journal']]],
    ['People', [['myhr', 'My HR', 'staff.self'], ['employees', 'Employees', 'hr.view'], ['roster', 'Rosters', 'roster.manage'], ['attendance', 'Attendance', 'attendance.record'], ['leave', 'Leave', 'hr.view'], ['payroll', 'Payroll', 'hr.view']]],
    ['Operations', [['spa', 'Spa', 'amenities.sell'], ['club', 'Health club', 'amenities.sell'], ['amenities', 'Amenities & services', 'amenities.sell'], ['events', 'Events & banqueting', 'events.view'], ['maintenance', 'Maintenance', 'maintenance.report'], ['assets', 'Assets', 'assets.manage']]],
    ['Guests & marketing', [['guests', 'Guest profiles', 'reservations.view'], ['campaigns', 'Campaigns', 'marketing.manage'], ['guestemails', 'Automatic emails', 'marketing.manage'], ['whatsapp', 'WhatsApp set-up', 'messages.manage']]],
    ['Reports & group', [['library', 'Reports library', 'reports.library'], ['group', 'Group dashboard', 'group.view'], ['schedules', 'Department reports', 'reports.view']]],
    ['Administration', [['golive', 'Go-live checklist', 'settings.manage'], ['settings', 'Settings', 'settings.manage'], ['users', 'Staff & access', 'users.manage'], ['health', 'System health & feedback', 'settings.manage'], ['log', 'Audit log', 'auditlog.view']]],
  ];
  const VIEW_PERM = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([id, , perm]) => [id, perm])));
  const route = () => { const [r, id] = (location.hash.replace('#', '') || 'dashboard').split('/'); return { r, id }; };
  function shell() {
    $('#root').innerHTML = `<div class="app">
      <aside class="side" aria-label="Modules"><div class="brand"><img class="mark" src="/brand/azeli-mark-light.svg" alt="" width="32" height="32"><span>Azeli <em>PMS</em></span><span class="beta-tag">Beta</span></div><nav id="side-nav"></nav>
        <div class="side-account"><div class="grp">${esc(ME.full_name)} · ${esc(ROLE[ME.role] || ME.role)}</div>
          <a href="#" data-action="feedback">Report a problem or idea</a><a href="#" data-action="install-app" class="install-link" hidden>Install the app</a>
          <a href="#" data-action="mfa-manage">Two-step sign-in</a><a href="#" data-action="change-password">Change password</a><a href="#" data-action="logout">Sign out</a></div>
        <div class="side-foot"><span id="app-version"></span></div></aside>
      <div class="main"><header class="topbar">
        <button class="menu-btn" type="button" data-action="toggle-nav" aria-label="Show menu">☰</button>
        <div class="prop"><b id="prop-name"></b><span id="biz-date"></span></div>
        <form class="gsearch" role="search" data-form="gsearch"><input id="gq" autocomplete="off" placeholder="Search booking, room or guest" aria-label="Search bookings, rooms and guests"><kbd>Ctrl K</kbd><div class="gresults" id="gres" hidden></div></form>
        <div class="top-actions user-menu">${CAN['reservations.manage'] ? '<button class="btn btn-gold btn-sm" data-action="new-res">+ Booking</button>' : ''}<span class="user">${esc(ME.full_name)} · ${esc(ROLE[ME.role])}</span>
          <button class="btn btn-ghost btn-sm install-btn" data-action="install-app" hidden>Install app</button><button class="btn btn-ghost btn-sm" data-action="feedback">Feedback</button>
          <button class="btn btn-ghost btn-sm" data-action="mfa-manage">Two-step</button><button class="btn btn-ghost btn-sm" data-action="change-password">Password</button><button class="btn btn-ghost btn-sm" data-action="logout">Sign out</button></div>
      </header><div id="net-strip" class="net-strip" hidden></div><main id="view" tabindex="-1"></main></div>
      <nav class="tabbar" id="tabbar" aria-label="Quick menu"></nav></div>`;
    APP.showInstall();
    GET('/version').then((v) => { APP.version = v; const el = $('#app-version'); if (el) el.textContent = `Version ${v.label}`; }).catch(() => {});
  }
  // the bottom bar on phones: the four places this person uses most, then "More" for everything else
  const TAB_ICON = { dashboard: '⌂', board: '▦', housekeeping: '✓', reservations: '☰', inbox: '✉', pos: '◫', kitchen: '♨', assistant: '★', reports: '▤', stock: '▣', cards: '▭', myhr: '☺', maintenance: '⚒', events: '◷', companies: '▥' };
  const TAB_ORDER = { housekeeping: ['housekeeping', 'maintenance', 'myhr'], hk_supervisor: ['housekeeping', 'board', 'maintenance', 'assistant'], pos_cashier: ['pos', 'kitchen', 'myhr'], waiter: ['pos', 'kitchen', 'myhr'], kitchen: ['kitchen', 'myhr'],
    accountant: ['dashboard', 'reports', 'cards', 'companies'], finance_manager: ['dashboard', 'assistant', 'reports', 'cards'], storekeeper: ['stock', 'requisitions', 'purchasing', 'myhr'], stores_manager: ['stock', 'purchasing', 'assistant', 'reports'] };
  function renderTabbar() {
    const bar = $('#tabbar'); if (!bar) return;
    const { r } = route();
    const label = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([id, l]) => [id, l])));
    const pref = [...(TAB_ORDER[ME.role] || []), 'dashboard', 'board', 'reservations', 'inbox', 'housekeeping', 'pos', 'assistant', 'reports', 'stock', 'myhr'];
    const tabs = [...new Set(pref)].filter((id) => VIEW_PERM[id] && CAN[VIEW_PERM[id]]).slice(0, 4);
    const short = { reservations: 'Bookings', board: 'Rooms', housekeeping: 'Housekeeping', inbox: 'WhatsApp', pos: 'Sales', kitchen: 'Kitchen', assistant: 'To do', reports: 'Reports', stock: 'Stock', myhr: 'My HR', cards: 'Cards', companies: 'Companies', dashboard: 'Today', maintenance: 'Repairs', requisitions: 'Requests', purchasing: 'Orders' };
    bar.innerHTML = tabs.map((id) => `<a href="#${id}" class="${r === id || (r === 'res' && id === 'reservations') ? 'on' : ''}"><span aria-hidden="true">${TAB_ICON[id] || '•'}</span>${esc(short[id] || label[id])}${id === 'inbox' ? '<i class="tab-badge" id="tab-wa" hidden></i>' : ''}</a>`).join('')
      + '<button type="button" data-action="toggle-nav"><span aria-hidden="true">⋯</span>More</button>';
  }
  function demoBanner() {
    if (!DEMO?.demo || $('#demo-strip')) return;
    const b = document.createElement('div'); b.id = 'demo-strip'; b.className = 'demo-strip no-print';
    b.innerHTML = `<span><b>Demo hotel.</b> Click anywhere, try anything: it is all sample data, rebuilt every night.</span><a class="btn btn-sm btn-gold" href="${esc(DEMO.contact)}" target="_top">Book a walkthrough</a>`;
    $('.main')?.prepend(b);
  }
  function renderNav() {
    const { r } = route();
    $('#side-nav').innerHTML = NAV.map(([g, items]) => { const vis = items.filter(([, , p]) => CAN[p]); return vis.length ? `<div class="grp">${g}</div>` + vis.map(([id, l]) => `<a href="#${id}" class="${r === id || (r === 'res' && id === 'reservations') || ({ event: 'events', eventedit: 'events', beo: 'events', asset: 'assets', reportrun: 'schedules', guest: 'guests', campaign: 'campaigns' }[r] === id) ? 'on' : ''}">${l}</a>`).join('') : ''; }).join('');
    demoBanner(); renderTabbar();
    $('#prop-name').textContent = SETTINGS.property_name;
    $('#prop-name').classList.toggle('has-demo', !!SETTINGS.demo_data);
    $('#biz-date').textContent = 'Business date: ' + fdateLong(SETTINGS.business_date);
    // the business date only moves with the night audit: say so when it has fallen behind the calendar
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kampala' });
    const behind = Math.round((new Date(today) - new Date(SETTINGS.business_date)) / 864e5);
    $('#biz-date').classList.toggle('err', behind > 1);
    $('#biz-date').title = behind > 1 ? `${behind} days behind today. Bookings for today cannot be checked in until the night audit has caught up${SETTINGS.demo_data ? ', or remove the sample data (Settings → Sample data), which also moves the business date to today' : ' (Night audit, once per missed day)'}.` : '';
  }
  async function refreshSettings() { const me = await GET('/auth/me'); SETTINGS = me.settings; }

  const VIEWS = {};
  let renderSeq = 0;
  async function render() {
    if (!ME) return;
    const { r, id } = route();
    const need = VIEW_PERM[r] || { bankslip: 'cash.view', res: 'reservations.view', check: 'pos.use', count: 'stock.count', company: 'finance.view', supplier: 'finance.view', invoice: 'finance.view', rec: 'finance.view', employee: 'hr.view', payrun: 'hr.view', payslip: 'staff.self', event: 'events.view', eventedit: 'events.manage', beo: 'events.view', asset: 'assets.manage', reportrun: 'reports.view', guest: 'reservations.view', campaign: 'marketing.manage' }[r] || null;
    const home = ME.role === 'housekeeping' && CAN['housekeeping.update'] ? 'housekeeping' : NAV.flatMap(([, items]) => items).find(([, , p]) => CAN[p])?.[0] || 'dashboard';
    const view = VIEWS[r] && (!need || CAN[need]) ? r : home;
    if (view !== r) history.replaceState(null, '', '#' + view);
    clearInterval(ui.timer);
    if (view === 'kitchen') ui.timer = setInterval(() => { if (route().r === 'kitchen' && $('#modal').hidden) render(); }, 15000);
    if (view === 'housekeeping') ui.timer = setInterval(() => { if (route().r === 'housekeeping' && $('#modal').hidden && !document.activeElement?.matches('select')) render(); }, 30000);
    if (view === 'inbox') ui.timer = setInterval(refreshInbox, 8000);
    renderNav(); document.body.classList.remove('nav-open');
    const seq = ++renderSeq;
    try {
      const html = await VIEWS[view](id);
      if (seq === renderSeq) { $('#view').innerHTML = html; labelTables(); addPrinting(view); paintSwatches(); if (view === 'settings' && $('#backups-card')) fillBackups(); if (view === 'settings' && $('#network-card')) fillNetwork(); if (view === 'events') { const th = $('.cal thead th.today'), w = $('.cal-wrap'); if (th && w) w.scrollLeft = Math.max(0, th.offsetLeft - 190); } if (view === 'inbox') { scrollWa(); const t = $('form[data-form=wa-send] textarea'); if (ui.waDraft && t && ui.waDraft.id === route().id) { t.value = ui.waDraft.text; t.focus(); } ui.waDraft = null; } else updateWaBadge(); }
    } catch (e) { if (e.message !== 'Signed out' && seq === renderSeq) $('#view').innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
  }
  const refresh = async () => { await refreshSettings(); await render(); };

  /* ---------- views ---------- */
  VIEWS.dashboard = async () => {
    const d = await GET('/dashboard');
    const occPct = d.rooms.sellable ? Math.round((d.in_house / d.rooms.sellable) * 100) : 0;
    return `<div class="page-head"><div><h1 class="page">Today at ${esc(d.property_name)}</h1><p class="sub">${fdateLong(d.business_date)}</p></div>
      <div class="row">${CAN['reservations.manage'] ? '<button class="btn btn-gold" data-action="new-res">+ New reservation</button>' : ''}<a class="btn btn-ghost" href="#board">Room board</a></div></div>
      ${CAN['settings.manage'] ? await GET('/system/golive').then((g) => (g.required_done < g.required_total ? `<div class="card golive-card"><div><b>Getting ready to go live: ${g.required_done} of ${g.required_total} essentials done.</b> <span class="small muted">Next: ${esc(g.items.find((i) => i.required && !i.done)?.title || '')}</span></div><a class="btn btn-sm btn-gold" href="#golive">Open the checklist</a></div>` : '')).catch(() => '') : ''}
      ${CAN['assistant.use'] ? await todoCard(6) : ''}
      <div class="grid g4 mt">
        <div class="card kpi"><span>In-house</span><b>${d.in_house}</b><small>${occPct}% of ${d.rooms.sellable} sellable rooms</small></div>
        <div class="card kpi"><span>Arrivals</span><b>${d.arrivals.length}</b><small>still to check in</small></div>
        <div class="card kpi"><span>Departures</span><b>${d.departures.length}</b><small>still to check out</small></div>
        <div class="card kpi"><span>Rooms to clean</span><b>${d.rooms.dirty}</b><small>${d.rooms.ooo} out of order</small></div>
      </div>
      ${d.overbooked.length ? `<div class="card mt"><h2 class="sec err">Overbooked channel bookings</h2>${table(['Guest', 'Room type', 'Dates', 'Channel'], d.overbooked.map((o) => `<tr><td><a href="#res/${o.id}">${esc(guestName(o))}</a></td><td>${esc(o.room_type_name)}</td><td>${fdate(o.arrival)} → ${fdate(o.departure)}</td><td>${esc(o.source)}</td></tr>`))}</div>` : ''}
      <div class="grid g2 mt">
        <div class="card"><div class="row between"><h2 class="sec">Arrivals</h2>${d.arrivals.some((a) => !a.room_number) && (CAN['frontdesk.checkin'] || CAN['reservations.manage']) ? '<button class="btn btn-sm btn-ghost" data-action="auto-assign">Give rooms to arrivals</button>' : ''}</div>${table(['Guest', 'Room', 'Source', ''], d.arrivals.map((a) => `<tr><td><a href="#res/${a.id}">${esc(guestName(a))}</a><br><span class="small muted">${esc(a.code)}</span></td><td>${a.room_number ? `<b>${esc(a.room_number)}</b> ` : ''}<span class="small muted">${esc(a.room_type_name)}</span></td><td>${esc(a.source)}</td><td class="right">${CAN['frontdesk.checkin'] ? `<button class="btn btn-sm btn-gold" data-action="check-in" data-id="${a.id}">Check in</button>` : ''}</td></tr>`), 'No arrivals waiting.')}</div>
        <div class="card"><h2 class="sec">Departures</h2>${table(['Room', 'Guest', '#Balance', ''], d.departures.map((x) => `<tr><td>${esc(x.room_number)}</td><td><a href="#res/${x.id}">${esc(guestName(x))}</a></td><td class="num">${num(x.balance)}</td><td class="right"><a class="btn btn-sm" href="#res/${x.id}">Open bill</a></td></tr>`), 'No departures waiting.')}</div>
      </div>
      <p class="muted small mt">${d.last_audit ? `Last night audit: ${fdate(d.last_audit.business_date)} · ${d.last_audit.room_charges_posted} room charges · ${ugx(d.last_audit.room_revenue)}` : 'No night audit has been run yet.'}</p>`;
  };

  VIEWS.board = async () => {
    const d = await GET('/room-board');
    const key = (r) => `${r.building || ''}|${r.floor || '–'}`;
    const floors = [...new Set(d.rooms.map(key))];
    const fl = (k) => { const [b, f] = k.split('|'); return `${b ? esc(b) + ' · ' : ''}${/^\d+$/.test(f) ? `Floor ${esc(f)}` : esc(f)}`; };
    const cls = (r) => r.reservation_id ? (r.departure <= d.business_date ? 'dep' : 'occ') : { clean: 'vc', dirty: 'dirty', out_of_order: 'ooo' }[r.hk_status];
    return `<div class="page-head"><div><h1 class="page">Room board</h1><p class="sub">Click a room to open the guest's bill or update housekeeping.</p></div></div>
      <div class="legend"><span><i class="lg occ"></i>Occupied</span><span><i class="lg dep"></i>Due out</span><span><i class="lg vc"></i>Vacant clean</span><span><i class="lg dirty"></i>Vacant dirty</span><span><i class="lg ooo"></i>Out of order</span></div>
      ${floors.map((f) => `<div class="card mt"><h2 class="sec">${fl(f)}</h2><div class="rack">${d.rooms.filter((r) => key(r) === f).map((r) => `
        <button class="room ${cls(r)}" data-action="room" data-id="${r.id}" data-res="${r.reservation_id || ''}" data-number="${esc(r.number)}" data-hk="${r.hk_status}" data-type="${esc(r.type_code)}">
          <b>${esc(r.number)}</b><small>${esc(r.type_name)}</small><span class="g">${r.reservation_id ? esc(guestName(r)) : r.block && r.block.kind === 'out_of_order' ? esc(r.block.reason) : HK[r.hk_status]}</span>${r.block && r.block.kind === 'out_of_order' && !r.reservation_id ? `<small>${esc(blockUntil(r.block))}</small>` : ''}${r.block?.kind === 'out_of_service' ? `<small class="oos">⚠ ${esc(r.block.reason)}</small>` : ''}${r.next_block && !r.block ? `<small>Blocked from ${fdate(r.next_block)}</small>` : ''}${r.reservation_id ? `<small>Until ${fdate(r.departure)}${r.hk_status === 'dirty' ? ' · service' : ''}</small>` : ''}${!r.reservation_id && r.held ? `<small class="held">${r.held.arrival <= d.business_date ? 'Arriving' : 'Held from ' + fdate(r.held.arrival)}: ${esc(r.held.guest)}</small>` : ''}</button>`).join('')}</div></div>`).join('')}`;
  };

  VIEWS.reservations = async () => {
    const v = cur('res', 'active'), q = ui.q.res || '';
    const list = await GET(`/reservations?view=${v}&q=${encodeURIComponent(q)}`);
    return `<div class="page-head"><div><h1 class="page">Reservations</h1><p class="sub">Search by guest name, phone or booking code.</p></div>
      <div class="row"><form data-form="res-search" class="row"><input class="search" type="search" name="q" value="${esc(q)}" placeholder="Search…" aria-label="Search reservations"></form>${CAN['reservations.manage'] ? '<button class="btn btn-gold" data-action="new-res">+ New reservation</button>' : ''}</div></div>
      ${tabs('res', [['active', 'All active'], ['arrivals', 'Arrivals'], ['inhouse', 'In-house'], ['departures', 'Departures'], ['upcoming', 'Upcoming'], ['past', 'Past & cancelled']], 'active')}
      <div class="card">${table(['Guest', 'Room', 'Arrive', 'Depart', 'Source', 'Status', '#Balance'], list.map((r) => `<tr>
        <td><a href="#res/${r.id}"><b>${esc(guestName(r))}</b></a><br><span class="small muted">${esc(r.code)} · ${esc(r.room_type_name)}${r.phone ? ' · ' + esc(r.phone) : ''}</span></td>
        <td>${esc(r.room_number || '–')}</td><td class="nowrap">${fdate(r.arrival)}</td><td class="nowrap">${fdate(r.departure)}</td><td>${esc(r.source)}</td><td>${statusPill(r.status)}</td><td class="num">${num(r.balance)}</td></tr>`), 'No reservations found.')}</div>`;
  };

  VIEWS.res = async (id) => {
    const f = await GET(`/reservations/${id}`);
    const r = f.reservation, t = f.totals, bd = SETTINGS.business_date;
    const acts = [];
    if (r.status === 'reserved' && CAN['frontdesk.checkin'] && r.arrival <= bd) acts.push(`<button class="btn btn-gold" data-action="check-in" data-id="${r.id}">Check in</button>`);
    if (r.status === 'in_house' && CAN['frontdesk.checkout']) acts.push(`<button class="btn" data-action="check-out" data-id="${r.id}" data-bal="${t.balance}">Check out</button>`);
    if (r.status === 'in_house' && CAN['folio.post']) acts.push(`<button class="btn btn-ghost" data-action="post-charge" data-id="${r.id}">Post charge</button>`);
    if (['reserved', 'in_house', 'checked_out'].includes(r.status) && CAN['payments.post'] && (r.status !== 'checked_out' || t.balance > 0)) acts.push(`<button class="btn btn-ghost" data-action="take-payment" data-id="${r.id}" data-bal="${t.balance}" data-company="${esc(r.company_name || '')}">Take payment</button>`);
    if (['reserved', 'in_house'].includes(r.status) && CAN['reservations.manage']) acts.push(`<button class="btn btn-ghost" data-action="edit-res" data-id="${r.id}">Edit stay</button>`);
    if (r.status === 'reserved' && (CAN['frontdesk.checkin'] || CAN['reservations.manage'])) acts.push(`<button class="btn btn-ghost" data-action="assign-room" data-id="${r.id}">${r.room_number ? 'Change room' : 'Assign room'}</button>`);
    if (r.status === 'reserved' && CAN['reservations.manage']) acts.push(`<button class="btn btn-ghost" data-action="cancel-res" data-id="${r.id}">Cancel booking</button>`);
    if (r.status === 'in_house' && CAN['frontdesk.checkin']) acts.push(`<button class="btn btn-ghost" data-action="move-room" data-id="${r.id}">Move room</button>`);
    if (['reserved', 'in_house'].includes(r.status) && CAN['reservations.manage']) acts.push(`<button class="btn btn-ghost" data-action="extend-stay" data-id="${r.id}">Extend stay</button>`);
    if (['reserved', 'in_house', 'checked_out'].includes(r.status) && CAN['frontdesk.checkin']) acts.push(`<button class="btn btn-ghost" data-action="reg-edit" data-id="${r.id}">Registration card</button>`);
    if (CAN['messages.use'] && r.phone) acts.push(`<button class="btn btn-ghost" data-action="wa-open" data-guest="${r.guest_id}">WhatsApp</button>`);
    acts.push('<button class="btn btn-ghost" data-action="print">Print invoice</button>');
    if (r.status !== 'cancelled') acts.push('<button class="btn btn-ghost" data-action="print-reg">Print registration card</button>');
    const voidBtn = (kind, x) => !x.voided && CAN['folio.void'] ? `<button class="link small" data-action="void" data-kind="${kind}" data-id="${x.id}">Void</button>` : (x.voided ? `<span class="small muted" title="${esc(x.void_reason)}">void</span>` : '');
    return `<div class="page-head no-print"><div><p class="sub"><a href="#reservations">← Reservations</a></p><h1 class="page">${esc(guestName(r))}</h1><p class="sub">${esc(r.code)} · ${statusPill(r.status)}</p></div><div class="row">${acts.join('')}</div></div>
      ${letterhead(t.balance > 0 ? 'Invoice' : 'Receipt', [['No.', r.code], ['Date', fdateLong(bd)], ...(r.company_name ? [['Bill to', r.company_name]] : [])])}
      <div class="card invoice"><div class="inv-head"><div>
        <dl class="kv"><dt>Guest</dt><dd><a href="#guest/${r.guest_id}">${esc(guestName(r))}</a></dd><dt>Phone</dt><dd>${esc(r.phone || '–')}</dd><dt>Email</dt><dd>${esc(r.email || '–')}</dd><dt>ID</dt><dd>${esc([r.id_type, r.id_number].filter(Boolean).join(' ') || '–')}</dd>${r.company_name ? `<dt>Company</dt><dd>${esc(r.company_name)}</dd>` : ''}</dl></div>
        <dl class="kv"><dt>Room</dt><dd>${r.room_number ? `${esc(r.room_number)}${r.status === 'reserved' ? ' <span class="small muted">(held for this booking)</span>' : ''}` : 'Not assigned yet'} · ${esc(r.room_type_name)}</dd><dt>Stay</dt><dd>${fdate(r.arrival)} → ${fdate(r.departure)} (${nights(r.arrival, r.departure)} nights)</dd><dt>Rate</dt><dd>${f.nights.length ? ugx(f.nights.reduce((a, n) => a + n.rate, 0)) + ' total' : ugx(r.rate) + ' / night'}${r.rate_plan_name ? ' · ' + esc(r.rate_plan_name) : ''}</dd><dt>Guests</dt><dd>${r.adults} adult(s)${r.children ? `, ${r.children} child(ren)` : ''}</dd><dt>Source</dt><dd>${esc(r.source)}${r.external_ref ? ` · ref ${esc(r.external_ref)}` : ''}${r.commission_pct != null ? ` · ${num(r.commission_pct)}% commission` : ''}</dd>${r.eta ? `<dt>Arrival time</dt><dd>${esc(r.eta)}</dd>` : ''}${r.market_segment ? `<dt>Segment</dt><dd>${esc(SEG_L[r.market_segment] || r.market_segment)}</dd>` : ''}<dt>Guarantee</dt><dd>${esc(GUAR_L[r.guarantee] || 'Not guaranteed')}${r.booker_reference ? ` · ref ${esc(r.booker_reference)}` : ''}</dd>${r.travel_agent ? `<dt>Booked by</dt><dd>${esc(r.travel_agent)}</dd>` : ''}</dl></div>
        ${r.allergies ? `<p class="note err no-print"><b>Allergies:</b> ${esc(r.allergies)}</p>` : ''}
        ${prefSummary(r) ? `<p class="note no-print"><b>Usually likes:</b> ${esc(prefSummary(r))}</p>` : ''}
        ${r.special_requests ? `<p class="note"><b>Guest requests:</b> ${esc(r.special_requests)}</p>` : ''}
        ${f.group?.length > 1 ? `<p class="note no-print">Booking ${esc(r.group_code)}, ${f.group.length} rooms: ${f.group.map((x) => x.id === r.id ? `<b>${esc(x.code)}</b>` : `<a href="#res/${x.id}">${esc(x.code)}</a>`).map((h, i) => `${h} ${esc(f.group[i].room_number ? 'room ' + f.group[i].room_number : f.group[i].room_type_name)}`).join(' · ')}</p>` : ''}
        ${r.overbooked && r.status === 'reserved' ? '<p class="note err">Overbooked: this channel booking arrived when no room of this type was free. Move or upgrade another booking before arrival.</p>' : ''}
        ${f.nights.length ? `<p class="small muted">Nightly prices: ${f.nights.map((n) => `${fdate(n.night)} ${num(n.rate)}`).join(' · ')}</p>` : ''}
        ${r.notes ? `<p class="note no-print">${esc(r.notes)}</p>` : ''}
        <h2 class="sec mt">Charges</h2>
        ${table(['Date', 'Description', 'Department', '#Amount', ''], f.charges.map((c) => `<tr class="${c.voided ? 'void' : ''}"><td class="nowrap">${fdate(c.business_date)}</td><td>${esc(c.description)}</td><td>${DEPT[c.department]}</td><td class="num">${num(c.amount)}</td><td class="right no-print">${voidBtn('charge', c)}</td></tr>`), 'No charges yet.')}
        <h2 class="sec mt">Payments</h2>
        ${table(['Date', 'Method', 'Reference', '#Amount', ''], f.payments.map((p) => `<tr class="${p.voided ? 'void' : ''}"><td class="nowrap">${fdate(p.business_date)}</td><td>${METHOD[p.method]}${p.currency === 'USD' ? ` <span class="small muted">USD ${num(p.fx_amount)} @ ${num(p.fx_rate)}</span>` : ''}</td><td>${esc(p.reference || '')}</td><td class="num">${num(p.amount)}</td><td class="right no-print">${voidBtn('payment', p)}</td></tr>`), 'No payments yet.')}
        ${table(['Summary', '#UGX'], [`<tr><td>Total charges</td><td class="num">${num(t.charges)}</td></tr>`, `<tr><td>Total paid</td><td class="num">${num(t.payments)}</td></tr>`, `<tr class="total"><td>${t.balance < 0 ? 'Credit due to guest' : 'Balance due'}</td><td class="num">${num(Math.abs(t.balance))}</td></tr>`])}
        ${(() => { const vat = Math.round(t.charges * Number(SETTINGS.vat_rate) / (100 + Number(SETTINGS.vat_rate))); return `<p class="small">Of the total charges, VAT at ${num(SETTINGS.vat_rate)}% is UGX ${num(vat)} (net UGX ${num(t.charges - vat)}).</p>`; })()}
        ${f.moves.length ? `<div class="no-print"><h2 class="sec mt">Room moves</h2>${table(['Date', 'From', 'To', 'Reason', 'Rate', 'By'], f.moves.map((m) => `<tr><td>${fdate(m.d)}</td><td>${esc(m.from_room)}</td><td>${esc(m.to_room)}</td><td>${esc(m.reason)}</td><td>${m.new_rate !== m.old_rate ? `${num(m.old_rate)} → ${num(m.new_rate)}` : num(m.new_rate)}</td><td>${esc(m.moved_by_name || '')}</td></tr>`))}</div>` : ''}
        ${SETTINGS.invoice_footer ? `<p class="inv-footer">${esc(SETTINGS.invoice_footer)}</p>` : ''}
        <div class="only-print sign-row"><div>Guest signature</div><div>Cashier</div></div></div>
      <div class="card mt reg-card no-print-unless-reg">${letterhead('Guest registration card', [['Booking', r.code]]).replace('only-print letterhead', 'letterhead reg-only')}
        <h2 class="sec">Registration card</h2>
        <div class="grid g2"><dl class="kv"><dt>Name</dt><dd>${esc(guestName(r))}</dd><dt>Gender</dt><dd>${esc(GENDER[r.gender] || '–')}</dd><dt>Date of birth</dt><dd>${r.birth_date ? fdateLong(r.birth_date) : '–'}</dd><dt>Nationality</dt><dd>${esc(r.nationality || '–')}</dd><dt>Address</dt><dd>${esc(r.address || '–')}</dd><dt>Phone</dt><dd>${esc(r.phone || '–')}</dd><dt>Email</dt><dd>${esc(r.email || '–')}</dd></dl>
        <dl class="kv"><dt>ID</dt><dd>${esc([r.id_type, r.id_number].filter(Boolean).join(' ') || '–')}</dd><dt>Issued by</dt><dd>${esc(r.id_issued_by || '–')}</dd><dt>ID expires</dt><dd>${r.id_expiry ? fdateLong(r.id_expiry) : '–'}</dd><dt>Purpose</dt><dd>${esc(PURPOSE[r.purpose] || '–')}</dd><dt>Coming from</dt><dd>${esc(r.coming_from || '–')}</dd><dt>Going to</dt><dd>${esc(r.going_to || '–')}</dd><dt>Vehicle</dt><dd>${esc(r.vehicle_reg || '–')}</dd><dt>Room</dt><dd>${esc(r.room_number || '–')} · ${fdate(r.arrival)} → ${fdate(r.departure)}</dd></dl></div>
        <div class="only-print sign-row"><div>Guest signature</div><div>Receptionist</div></div></div>`;
  };

  VIEWS.availability = async () => {
    const from = ui.q.availFrom || SETTINGS.business_date;
    const grid = await GET(`/availability?from=${from}&days=14`);
    const days = grid[0]?.nights.map((n) => n.night) || [];
    return `<div class="page-head"><div><h1 class="page">Availability</h1><p class="sub">Rooms still free each night, after bookings and out-of-order rooms.</p></div>
      <form data-form="avail" class="row"><label class="row small">From <input class="search" type="date" name="from" value="${from}"></label><button class="btn btn-ghost">Show</button></form></div>
      <div class="card avail">${table(['Room type', 'Rate', ...days.map(fdate)], grid.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td>${num(t.base_rate)}</td>${t.nights.map((n) => `<td class="${n.free <= 0 ? 'free0' : n.free === 1 ? 'free1' : ''}">${n.free}</td>`).join('')}</tr>`))}</div>`;
  };

  VIEWS.audit = async () => {
    const { preview: p, history } = await GET('/night-audit');
    const blocked = p.pending_departures.length > 0;
    return `<div class="page-head"><div><h1 class="page">Night audit</h1><p class="sub">Closes ${fdateLong(p.business_date)}: posts tonight's room charges, marks no-shows and moves to the next business day.</p></div></div>
      <div class="grid g3">
        <div class="card kpi"><span>Room charges to post</span><b>${p.room_charges}</b><small>${ugx(p.room_revenue)}</small></div>
        <div class="card kpi"><span>Will become no-shows</span><b>${p.no_shows.length}</b><small>${p.no_shows.map((x) => esc(guestName(x))).join(', ') || 'none'}</small></div>
        <div class="card kpi"><span>Guests still due out</span><b>${p.pending_departures.length}</b><small>${blocked ? 'must check out or extend first' : 'all clear'}</small></div>
      </div>
      ${blocked ? `<div class="card mt"><h2 class="sec">Check out or extend these guests first</h2>${table(['Room', 'Guest', ''], p.pending_departures.map((x) => `<tr><td>${esc(x.room)}</td><td>${esc(guestName(x))}</td><td class="right"><a class="btn btn-sm" href="#res/${x.id}">Open</a></td></tr>`))}</div>` : ''}
      <div class="row mt"><button class="btn btn-gold" data-action="run-audit" ${blocked ? 'disabled' : ''}>Run night audit for ${fdate(p.business_date)}</button></div>
      <div class="card mt"><h2 class="sec">History</h2>${table(['Date', 'Run by', 'Run at', '#Room charges', '#Room revenue', '#No-shows'], history.map((h) => `<tr><td>${fdate(h.business_date)}</td><td>${esc(h.run_by_name || '')}</td><td>${ftime(h.run_at)}</td><td class="num">${h.room_charges_posted}</td><td class="num">${num(h.room_revenue)}</td><td class="num">${h.no_shows}</td></tr>`), 'No audits yet.')}</div>`;
  };

  VIEWS.reports = async () => {
    const date = ui.q.repDate || addDays(SETTINGS.business_date, -1);
    const d = await GET(`/reports/daily?date=${date}`);
    return `<div class="page-head"><div><h1 class="page">Daily manager's report</h1><p class="sub">${fdateLong(d.date)}${d.audited ? '' : ' · not yet closed by the night audit'}</p></div>
      <div class="row no-print"><form data-form="rep" class="row"><input class="search" type="date" name="date" value="${d.date}" aria-label="Report date"><button class="btn btn-ghost">Show</button></form><button class="btn btn-ghost" data-action="print">Print</button></div></div>
      <div class="grid g4">${[['Occupancy', Math.round(d.occupancy * 100) + '%', `${d.occupied_rooms} of ${d.sellable_rooms} rooms`], ['ADR', num(d.adr), 'UGX average rate'], ['RevPAR', num(d.revpar), 'UGX per available room'], ['Revenue', num(d.revenue_total), `incl. VAT ${num(d.vat_included)}`]].map(([l, v, s]) => `<div class="card kpi"><span>${l}</span><b>${v}</b><small>${s}</small></div>`).join('')}</div>
      <div class="grid g2 mt">
        <div class="card"><h2 class="sec">Revenue by department</h2>${table(['Department', '#UGX'], Object.entries(d.revenue).map(([k, v]) => `<tr><td>${DEPT[k]}</td><td class="num">${num(v)}</td></tr>`).concat([`<tr class="total"><td>Total</td><td class="num">${num(d.revenue_total)}</td></tr>`]))}</div>
        <div class="card"><h2 class="sec">Collections</h2>${table(['Method', '#UGX'], Object.entries(d.payments).map(([k, v]) => `<tr><td>${METHOD[k]}</td><td class="num">${num(v)}</td></tr>`).concat([`<tr class="total"><td>Total</td><td class="num">${num(Object.values(d.payments).reduce((a, b) => a + b, 0))}</td></tr>`]))}</div>
      </div>`;
  };

  VIEWS.accounts = async () => {
    const t = cur('acc', 'tb');
    let body;
    if (t === 'tb') {
      const tb = await GET('/accounts/trial-balance');
      const ok = tb.total_debit === tb.total_credit;
      body = `<div class="card">${table(['Code', 'Account', 'Type', '#Debit', '#Credit'], tb.lines.filter((l) => l.debit || l.credit).map((l) => `<tr><td>${l.code}</td><td>${esc(l.name)}</td><td>${esc(l.type)}</td><td class="num">${l.debit ? num(l.debit) : ''}</td><td class="num">${l.credit ? num(l.credit) : ''}</td></tr>`).concat([`<tr class="total"><td colspan="3">Totals ${ok ? pill('Balanced', 'ok') : pill('Out of balance', 'bad')}</td><td class="num">${num(tb.total_debit)}</td><td class="num">${num(tb.total_credit)}</td></tr>`]), 'No postings yet.')}</div>`;
    } else {
      const j = await GET('/accounts/journal?limit=100');
      body = `<div class="card">${table(['Date', 'Description', 'Account', '#Debit', '#Credit'], j.flatMap((e) => e.lines.map((l, i) => `<tr><td class="nowrap">${i ? '' : fdate(e.business_date)}</td><td>${i ? '' : esc(e.description) + `<br><span class="small muted">${esc(e.created_by_name || 'System')}</span>`}</td><td>${l.account} ${esc(l.name)}</td><td class="num">${l.debit ? num(l.debit) : ''}</td><td class="num">${l.credit ? num(l.credit) : ''}</td></tr>`)), 'No postings yet.')}</div>`;
    }
    return `<div class="page-head"><div><h1 class="page">Accounts</h1><p class="sub">Every charge, payment and void is posted automatically as a balanced double entry.</p></div></div>${tabs('acc', [['tb', 'Trial balance'], ['journal', 'Journal']], 'tb')}${body}`;
  };

  VIEWS.settings = async () => {
    const [types, rooms] = await Promise.all([GET('/room-types'), GET('/rooms')]);
    const t = cur('set', 'property');
    const parts = {
      property: () => `<div class="card"><h2 class="sec">Property</h2><form class="form" data-form="settings"><div class="two"><label>Property name<input name="property_name" value="${esc(SETTINGS.property_name)}" required></label><label>VAT rate (%)<input name="vat_rate" type="number" step="0.01" min="0" max="99" value="${SETTINGS.vat_rate}" required></label></div><div class="actions"><button class="btn btn-gold">Save</button></div></form></div>
      <div class="card mt"><h2 class="sec">Letterhead (printed invoices and reports)</h2><form class="form" data-form="letterhead">
        <div class="two"><label>Registered company name<input name="legal_name" value="${esc(SETTINGS.legal_name || '')}" maxlength="150" placeholder="e.g. Amaya Hotels Ltd"></label><label>TIN<input name="tin" value="${esc(SETTINGS.tin || '')}" maxlength="30"></label></div>
        <label>Address<textarea name="address" rows="2" maxlength="300" placeholder="Plot, street, P.O. Box, town">${esc(SETTINGS.address || '')}</textarea></label>
        <div class="three"><label>Phone<input name="contact_phone" value="${esc(SETTINGS.contact_phone || '')}" maxlength="60"></label><label>Email<input name="contact_email" type="email" value="${esc(SETTINGS.contact_email || '')}" maxlength="120"></label><label>Website<input name="website" value="${esc(SETTINGS.website || '')}" maxlength="120"></label></div>
        <label>Note at the bottom of invoices (bank details, thank-you…)<textarea name="invoice_footer" rows="2" maxlength="600">${esc(SETTINGS.invoice_footer || '')}</textarea></label>
        <div class="two"><label>Logo (PNG, JPG or WebP)<input type="file" name="logo_file" accept="image/png,image/jpeg,image/webp"></label><div>${SETTINGS.logo ? `<img class="logo-preview" src="${esc(SETTINGS.logo)}" alt="Current logo"><label class="row small"><input type="checkbox" name="remove_logo" value="1"> Remove the logo</label>` : '<p class="small muted">No logo yet.</p>'}</div></div>
        <div class="actions"><button class="btn btn-gold">Save letterhead</button></div></form></div>
      `,
      rooms: () => `<div class="card"><div class="row between"><h2 class="sec">Room types</h2><div class="row"><button class="btn btn-sm btn-ghost" data-action="rooms-import">Set up many rooms at once</button><button class="btn btn-sm btn-gold" data-action="room-type">+ Room type</button></div></div>
        ${table(['Group', 'Code', 'Name', 'Bed', '#m²', '#Rate (UGX)', '#Guests', '#Extra bed', 'Rooms', 'On sale', ''], types.map((t) => `<tr><td>${esc(t.category || '')}</td><td><code>${esc(t.code)}</code></td><td><b>${esc(t.name)}</b>${t.amenities?.length ? `<br><span class="small muted">${t.amenities.map((a) => AMEN_L[a] || a).join(', ')}</span>` : ''}</td><td>${esc(BED_L[t.bed_type] || '')}</td><td class="num">${t.size_sqm ?? ''}</td><td class="num">${t.base_rate ? num(t.base_rate) : '<span class="err">set the rate</span>'}</td><td class="num">${t.max_occupancy}${t.max_adults ? `<span class="small muted"> (${t.max_adults}A${t.max_children != null ? `+${t.max_children}C` : ''})</span>` : ''}</td><td class="num">${t.extra_bed_rate != null ? num(t.extra_bed_rate) : '–'}</td><td>${rooms.filter((r) => r.room_type_id === t.id && r.active).length}</td><td>${t.active ? pill('Yes', 'ok') : pill('No')}</td><td class="right nowrap"><button class="btn btn-sm btn-ghost" data-action="room-type" data-id="${t.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-action="room-type-del" data-id="${t.id}" data-name="${esc(t.name)}">Delete</button></td></tr>`))}</div>
      <div class="card mt"><div class="row between"><h2 class="sec">Rooms</h2><button class="btn btn-sm btn-gold" data-action="room-edit">+ Room</button></div>
        ${table(['Room', 'Type', 'Building', 'Floor', 'View', 'Beds', 'Features', 'Housekeeping', 'In service', ''], rooms.map((r) => `<tr><td><code>${esc(r.number)}</code></td><td>${esc(r.type_name)}</td><td>${esc(r.building || '')}</td><td>${esc(r.floor || '')}</td><td>${esc(VIEW_L[r.view] || '')}</td><td>${esc(BED_L[r.bed_setup] || '')}</td><td class="small">${[...(r.features || []).map((f) => FEAT_L[f] || f), r.connects_to ? `connects to ${r.connects_to}` : ''].filter(Boolean).map(esc).join(', ')}</td><td>${HK[r.hk_status]}</td><td>${r.active ? pill('Yes', 'ok') : pill('No')}</td><td class="right nowrap"><button class="btn btn-sm btn-ghost" data-action="room-edit" data-id="${r.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-action="room-del" data-id="${r.id}" data-name="${esc(r.number)}">Delete</button></td></tr>`))}${rooms.some((r) => !r.active) ? '<p class="small muted mt">Rooms out of service can be deleted if they were never used for a booking.</p>' : ''}</div>`,
      security: () => `${CAN['users.manage'] ? `<div class="card"><h2 class="sec">Security: two-step sign-in</h2><form class="form" data-form="security">
        <p class="small">Require a code from an authenticator app, as well as the password, for these roles. Each person sets it up at their next sign-in. Recommended for everyone who sees money or guest data.</p>
        <div class="chips-row">${Object.entries(ROLE).map(([k, l]) => `<label class="row small"><input type="checkbox" name="r_${k}" value="1" ${(SETTINGS.mfa_required_roles || []).includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
        <div class="actions"><button class="btn btn-gold">Save</button></div></form></div>
      <div class="card mt" id="network-card"><h2 class="sec">Hotel network only</h2><p class="small muted">Loading…</p></div>
      <div class="card mt" id="backups-card"><h2 class="sec">Backups</h2><p class="small muted">Loading…</p></div>` : ''}
      `,
      data: () => `${CAN['users.manage'] ? `<div class="card"><h2 class="sec">Sample data (for trying the system)</h2>${SETTINGS.demo_data
        ? `<p>This system contains <b>sample data</b>: made-up guests, bookings, sales and expenses for practice. Remove it before you start using the system for real.</p><p class="small muted" id="demo-progress"></p><div class="actions"><button class="btn btn-bad" data-action="demo-remove">Remove sample data and start fresh</button></div>`
        : `<p><b>Testing with your own made-up entries first?</b> Mark this period as test data. Everything entered until then can be removed in one step before you go live (set-up such as rooms, rates, menus and users is kept).</p><div class="actions mb"><button class="btn" data-action="demo-mark-test">Mark as a test period</button></div><p>Fill a new, unused system with 45 days of realistic made-up activity (bookings, in-house guests, restaurant and bar sales, extras, expenses and closed days) so you can explore every screen with real-looking figures. It can be removed completely later.</p><p class="small muted" id="demo-progress"></p><div class="actions"><button class="btn" data-action="demo-add">Add sample data</button></div>`}</div>` : ''}
      `,
    };
    const list = [['property', 'Property & letterhead'], ['rooms', `Room types & rooms (${rooms.filter((x) => x.active).length})`], ...(CAN['users.manage'] ? [['security', 'Security & backups'], ['data', 'Sample data']] : [])];
    return `<div class="page-head"><div><h1 class="page">Settings</h1><p class="sub">Property details, letterhead, rooms, security and data.</p></div></div>
      ${tabs('set', list, 'property')}` + (parts[t] || parts.property)();
  };

  VIEWS.users = async () => {
    const users = await GET('/users');
    return `<div class="page-head"><div><h1 class="page">Users</h1><p class="sub">Each person gets their own account. Roles control what they can see and do.</p></div><button class="btn btn-gold" data-action="user-edit">+ New user</button></div>
      <div class="card">${table(['Name', 'Department', 'Contact', 'Username', 'Role', 'Status', 'Two-step', ''], users.map((u) => `<tr><td><b>${esc(u.full_name)}</b>${u.job_title ? `<br><span class="small muted">${esc(u.job_title)}</span>` : ''}</td><td>${esc(u.department || '')}</td><td class="small">${esc([u.phone, u.email].filter(Boolean).join(' · '))}</td><td><code>${esc(u.username)}</code></td><td>${ROLE[u.role]}</td><td>${u.active ? pill('Active', 'ok') : pill('Disabled', 'bad')}</td><td>${u.mfa_enabled ? pill('On', 'ok') : (SETTINGS.mfa_required_roles || []).includes(u.role) ? pill('Required, not set up', 'warn') : pill('Off')}</td><td class="right nowrap">${u.mfa_enabled ? `<button class="btn btn-sm btn-ghost" data-action="mfa-reset" data-id="${u.id}" data-name="${esc(u.full_name)}">Reset two-step</button> ` : ''}<button class="btn btn-sm btn-ghost" data-action="user-edit" data-id="${u.id}">Edit</button></td></tr>`))}</div>
      <div class="card mt"><h2 class="sec">What each role can do</h2>${table(['Role', 'Access'], [['Administrator', 'Everything, including users'], ['Manager', 'All operations, voids, night audit, accounts, settings'], ['Front office', 'Reservations, check-in/out, charges and payments'], ['Night auditor', 'Front office plus the night audit and accounts'], ['Housekeeping', 'Room status only'], ['Accountant', 'Accounts, reports, voids and the audit log'], ['Waiter / cashier', 'Point of sale only: bills, sending orders, payments, own shift'], ['Kitchen / bar', 'Kitchen and bar ticket screen, stock levels, requisitions'], ['Storekeeper', 'Stock, deliveries, purchase orders (not approval), issuing requisitions, stock counts'], ['HR officer', 'Employees, rosters, attendance, leave records, payroll preparation (managers approve)']].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`))}</div>`;
  };

  VIEWS.log = async () => {
    const rows = await GET('/audit-log?limit=200');
    return `<div class="page-head"><div><h1 class="page">Audit log</h1><p class="sub">Who did what, and when. Entries cannot be edited.</p></div></div>
      <div class="card">${table(['When', 'User', 'Action', 'Record', 'Details'], rows.map((a) => `<tr><td class="nowrap">${ftime(a.at)}</td><td>${esc(a.full_name || '–')}</td><td>${esc(a.action)}</td><td>${esc(a.entity || '')} ${esc(a.entity_id || '')}</td><td class="small muted">${esc(JSON.stringify(a.details)).slice(0, 160)}</td></tr>`))}</div>`;
  };


  /* ================= FOOD & BEVERAGE ================= */
  const PMETHOD = { cash: 'Cash', card: 'Card', mobile_money: 'Mobile money', room: 'Charge to room' };
  const since = (t) => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  let POS = null; // cached menu & floor setup
  const posSetup = async (force) => (POS && !force ? POS : (POS = await GET('/pos/setup')));

  VIEWS.pos = async () => {
    const [shift, setup] = await Promise.all([GET('/pos/shift'), posSetup(true)]);
    if (!shift) {
      return `<div class="page-head"><div><h1 class="page">Point of sale</h1><p class="sub">Open your shift to start taking orders.</p></div></div>
        <div class="card"><form class="form" data-form="open-shift"><div class="two">
          <label>Outlet<select name="outlet_id">${opts(setup.outlets.filter((o) => o.active).map((o) => [o.id, o.name]))}</select></label>
          <label>Opening cash float (UGX)<input name="opening_float" type="number" min="0" step="1" value="0" required></label></div>
          <div class="actions"><button class="btn btn-gold">Open shift</button></div></form></div>`;
    }
    const outletId = ui.posOutlet && setup.outlets.some((o) => o.id === ui.posOutlet) ? ui.posOutlet : shift.outlet_id;
    const outlet = setup.outlets.find((o) => o.id === outletId);
    const floor = await GET(`/pos/floor?outlet_id=${outletId}`);
    return `<div class="page-head"><div><h1 class="page">${esc(outlet.name)}</h1><p class="sub">Shift opened ${ftime(shift.opened_at)} · float ${ugx(shift.opening_float)} · cash taken ${ugx(shift.takings.cash)}</p></div>
        <div class="row"><button class="btn btn-gold" data-action="quick-check">+ Bill without table</button><button class="btn btn-ghost" data-action="room-service">Room service</button><button class="btn btn-ghost" data-action="close-shift">Close shift</button></div></div>
      <div class="tabs">${setup.outlets.filter((o) => o.active).map((o) => `<button class="${o.id === outletId ? 'on' : ''}" data-action="pos-outlet" data-id="${o.id}">${esc(o.name)}</button>`).join('')}</div>
      ${floor.tables.length ? `<div class="card"><h2 class="sec">Tables</h2><div class="rack">${floor.tables.map((t) => t.check_id
        ? `<a class="room occ" href="#check/${t.check_id}"><b>${esc(t.name)}</b><small>${esc(t.code)} · ${t.covers} guest(s)</small><span class="g">${ugx(t.total)}</span><small>${since(t.opened_at)} · ${esc(t.opened_by_name || '')}</small></a>`
        : `<button class="room vc" data-action="new-check" data-table="${t.id}" data-name="${esc(t.name)}"><b>${esc(t.name)}</b><small>${t.seats} seats</small><span class="g">Free</span></button>`).join('')}</div></div>` : ''}
      <div class="card mt"><h2 class="sec">Other open bills</h2>${table(['Bill', 'For', 'Open', '#Total', ''], floor.other.map((c) => `<tr><td>${esc(c.code)}</td><td>${c.room_number ? `Room ${esc(c.room_number)} · ${esc(c.last_name)}` : 'Walk-in / takeaway'}</td><td>${since(c.opened_at)}</td><td class="num">${num(c.total)}</td><td class="right"><a class="btn btn-sm" href="#check/${c.check_id}">Open</a></td></tr>`), 'None.')}</div>`;
  };

  VIEWS.check = async (id) => {
    const [d, setup] = await Promise.all([GET(`/pos/checks/${id}`), posSetup()]);
    const c = d.check, open = c.status === 'open';
    const cats = setup.categories.filter((x) => x.active);
    const cat = cats.find((x) => x.id === ui.posCat) || cats[0];
    const items = setup.items.filter((i) => i.active && i.category_id === cat?.id);
    const pending = d.lines.filter((l) => l.status === 'pending').length;
    const who = c.table_name ? `Table ${esc(c.table_name)}` : c.room_number ? `Room ${esc(c.room_number)} · ${esc(c.last_name)}` : 'Walk-in';
    const lineRow = (l) => `<div class="cart-line ${l.status === 'voided' ? 'void-line' : ''}"><span>${esc(l.name)}${l.note ? `<br><small class="muted">${esc(l.note)}</small>` : ''}<br><small class="muted">${{ pending: 'not sent', sent: l.station === 'bar' ? 'sent to bar' : 'sent to kitchen', voided: 'void: ' + esc(l.void_reason || '') }[l.status]}</small></span>
      ${open && l.status === 'pending' ? `<span class="qty"><button class="link small" data-action="line-note" data-id="${l.id}" data-note="${esc(l.note || '')}">note</button> <button data-action="line-qty" data-id="${l.id}" data-qty="${l.qty - 1}" aria-label="Less">−</button>${l.qty}<button data-action="line-qty" data-id="${l.id}" data-qty="${l.qty + 1}" aria-label="More">+</button></span>`
        : `<span class="qty">${l.qty}${open && l.status === 'sent' && CAN['pos.void'] ? ` <button class="link small" data-action="line-void" data-id="${l.id}">void</button>` : ''}</span>`}
      <b>${num(l.unit_price * l.qty)}</b></div>`;
    return `<div class="page-head"><div><p class="sub"><a href="#pos">← Floor</a></p><h1 class="page">${who}</h1><p class="sub">${esc(c.code)} · ${esc(c.outlet_name)} · ${c.covers} guest(s) · ${open ? 'open ' + since(c.opened_at) : statusPillPos(c.status)}</p></div>
        ${open ? `<div class="row">${c.table_id ? `<button class="btn btn-ghost" data-action="move-check" data-id="${c.id}">Move table</button>` : ''}<button class="btn btn-ghost" data-action="void-check" data-id="${c.id}">Void bill</button></div>` : ''}</div>
      <div class="pos">
        <div>${open ? `<div class="tabs">${cats.map((x) => `<button class="${x.id === cat?.id ? 'on' : ''}" data-action="pos-cat" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>
          <div class="items">${items.map((i) => `<button class="item" data-action="add-item" data-check="${c.id}" data-id="${i.id}"><b>${esc(i.name)}</b><span>${num(i.price)}</span></button>`).join('') || '<p class="muted">No items in this category.</p>'}</div>
          <p class="small muted mt">Tap “note” on an item in the bill to add instructions for the kitchen or bar (e.g. “no onions”).</p>` : `<div class="card">${table(['Paid by', 'Reference', '#Amount'], d.payments.map((p) => `<tr><td>${PMETHOD[p.method]}${p.room_number ? ' · room ' + esc(p.room_number) : ''}</td><td>${esc(p.reference || '')}</td><td class="num">${num(p.amount)}</td></tr>`), 'No payments.')}</div>`}</div>
        <div class="card cart"><h2 class="sec">Bill ${esc(c.code)}</h2>
          ${d.lines.length ? d.lines.map(lineRow).join('') : '<p class="empty">Tap items to add them.</p>'}
          <div class="cart-total"><span>Total</span><span>${ugx(d.total)}</span></div>
          ${open ? `<div class="pay-btns"><button class="btn" data-action="send-check" data-id="${c.id}" ${pending ? '' : 'disabled'}>Send ${pending ? `(${pending})` : ''}</button><button class="btn btn-gold" data-action="pay-check" data-id="${c.id}" data-total="${d.total}" data-res="${c.reservation_id || ''}" ${d.total ? '' : 'disabled'}>Pay</button></div>
          <p class="note mt">“Send” prints the order to the kitchen or bar screen. Paying sends anything not yet sent.</p>` : '<div class="row"><button class="btn btn-ghost" data-action="print">Print receipt</button></div>'}
        </div></div>`;
  };
  const statusPillPos = (s) => pill({ settled: 'Paid', voided: 'Void', open: 'Open' }[s] || s, { settled: 'ok', voided: 'bad' }[s] || '');

  VIEWS.kitchen = async () => {
    const station = cur('station', 'kitchen');
    const list = await GET(`/pos/tickets?station=${station}`);
    return `<div class="page-head"><div><h1 class="page">${station === 'bar' ? 'Bar' : 'Kitchen'} tickets</h1><p class="sub">Refreshes every 15 seconds. Oldest first.</p></div></div>
      ${tabs('station', [['kitchen', 'Kitchen'], ['bar', 'Bar']], 'kitchen')}
      <div class="tickets">${list.map((t) => `<div class="card ticket t-${t.status}"><div class="row between"><b>${t.table_name ? 'Table ' + esc(t.table_name) : t.room_number ? 'Room ' + esc(t.room_number) : 'Walk-in'}</b><span class="small muted">${esc(t.code)} · ${esc(t.outlet_name)}</span></div>
        <p class="small muted mt0">${since(t.created_at)} ago · ${t.status}</p>
        <ul class="ticket-items">${t.items.map((i) => `<li class="${i.voided ? 'void-line' : ''}"><b>${i.qty}×</b> ${esc(i.name)}${i.note ? `<br><em>${esc(i.note)}</em>` : ''}${i.voided ? ' <span class="pill bad">VOID</span>' : ''}</li>`).join('')}</ul>
        ${t.status === 'new' ? `<button class="btn btn-gold" data-action="ticket" data-id="${t.id}" data-status="ready">Ready</button>` : t.status === 'ready' ? `<button class="btn" data-action="ticket" data-id="${t.id}" data-status="served">Served</button>` : '<span class="pill ok">Served</span>'}</div>`).join('') || '<div class="card"><p class="empty">No tickets right now.</p></div>'}</div>`;
  };

  VIEWS.menu = async () => {
    const setup = await posSetup(true);
    const catName = (id) => setup.categories.find((c) => c.id === id)?.name || '';
    const t = cur('menu', 'items');
    const body = {
      items: () => `<div class="row between mb"><span class="muted">Prices include VAT.</span><button class="btn btn-gold btn-sm" data-action="item-edit">+ Menu item</button></div>${table(['Item', 'Category', '#Price', 'On sale', ''], setup.items.map((i) => `<tr><td><b>${esc(i.name)}</b></td><td>${esc(catName(i.category_id))}</td><td class="num">${num(i.price)}</td><td>${i.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="item-edit" data-id="${i.id}">Edit</button></td></tr>`))}`,
      categories: () => `<div class="row between mb"><span class="muted">The station decides whether tickets go to the kitchen or the bar.</span><button class="btn btn-gold btn-sm" data-action="cat-edit">+ Category</button></div>${table(['Category', 'Station', '#Order', 'Active', ''], setup.categories.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.station === 'bar' ? 'Bar' : 'Kitchen'}</td><td class="num">${c.sort}</td><td>${c.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="cat-edit" data-id="${c.id}">Edit</button></td></tr>`))}`,
      tables: () => `<div class="row between mb"><span></span><button class="btn btn-gold btn-sm" data-action="table-edit">+ Table</button></div>${table(['Table', 'Outlet', '#Seats', 'Active', ''], setup.tables.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(setup.outlets.find((o) => o.id === x.outlet_id)?.name)}</td><td class="num">${x.seats}</td><td>${x.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="table-edit" data-id="${x.id}">Edit</button></td></tr>`))}`,
      outlets: () => `<div class="row between mb"><span></span><button class="btn btn-gold btn-sm" data-action="outlet-edit">+ Outlet</button></div>${table(['Outlet', 'Type', 'Active', ''], setup.outlets.map((o) => `<tr><td><b>${esc(o.name)}</b></td><td>${esc(o.kind.replace('_', ' '))}</td><td>${o.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="outlet-edit" data-id="${o.id}">Edit</button></td></tr>`))}`,
    }[t]();
    return `<div class="page-head"><div><h1 class="page">Menu &amp; tables</h1><p class="sub">Menu items, categories, tables and outlets for the point of sale.</p></div></div>
      ${tabs('menu', [['items', 'Menu items'], ['categories', 'Categories'], ['tables', 'Tables'], ['outlets', 'Outlets']], 'items')}<div class="card">${body}</div>`;
  };

  VIEWS.possales = async () => {
    const date = ui.q.posDate || SETTINGS.business_date;
    const d = await GET(`/pos/reports/sales?date=${date}`);
    return `<div class="page-head"><div><h1 class="page">Food &amp; beverage sales</h1><p class="sub">${fdateLong(d.date)}</p></div>
      <div class="row no-print"><form data-form="possales" class="row"><input class="search" type="date" name="date" value="${d.date}" aria-label="Date"><button class="btn btn-ghost">Show</button></form><button class="btn btn-ghost" data-action="print">Print</button></div></div>
      <div class="grid g4">${[['Total sales', num(d.total)], ['Cash', num(d.by_method.cash)], ['Card + mobile money', num(d.by_method.card + d.by_method.mobile_money)], ['Charged to rooms', num(d.by_method.room)]].map(([l, v]) => `<div class="card kpi"><span>${l}</span><b>${v}</b><small>UGX</small></div>`).join('')}</div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">By outlet</h2>${table(['Outlet', '#Bills', '#Guests', '#Sales'], d.by_outlet.map((o) => `<tr><td>${esc(o.outlet)}</td><td class="num">${o.bills}</td><td class="num">${o.covers}</td><td class="num">${num(o.amount)}</td></tr>`), 'No sales.')}</div>
        <div class="card"><h2 class="sec">Best sellers</h2>${table(['Item', '#Qty', '#Sales'], d.items.slice(0, 12).map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${i.qty}</td><td class="num">${num(i.amount)}</td></tr>`), 'No sales.')}</div></div>
      <div class="card mt"><h2 class="sec">Cashier shifts</h2>${table(['Cashier', 'Outlet', 'Opened', 'Closed', '#Expected cash', '#Counted', '#Variance'], d.shifts.map((s) => `<tr><td>${esc(s.full_name)}</td><td>${esc(s.outlet_name)}</td><td>${ftime(s.opened_at)}</td><td>${s.closed_at ? ftime(s.closed_at) : pill('Open', 'warn')}</td><td class="num">${num(s.expected_cash)}</td><td class="num">${s.closed_at ? num(s.counted_cash) : ''}</td><td class="num ${s.variance < 0 ? 'err' : ''}">${s.closed_at ? num(s.variance) : ''}</td></tr>`), 'No shifts.')}</div>
      <div class="card mt"><h2 class="sec">Voided items</h2>${table(['Bill', 'Item', '#Qty', '#Value', 'Reason', 'By'], d.voids.map((v) => `<tr><td>${esc(v.code)}</td><td>${esc(v.name)}</td><td class="num">${v.qty}</td><td class="num">${num(v.amount)}</td><td>${esc(v.void_reason || '')}</td><td>${esc(v.voided_by || '')}</td></tr>`), 'No voids.')}</div>`;
  };

  async function payForm(id, total, resId) {
    const rooms = await GET('/pos/rooms');
    const roomOpts = rooms.map((r) => [r.reservation_id, `Room ${r.room_number} · ${guestName(r)}`]);
    const row = (n, method, amount) => `<div class="two tender"><label>Payment ${n}<select name="m${n}">${opts([['', '–'], ...Object.entries(PMETHOD)], method)}</select></label><label>Amount<input name="a${n}" type="number" min="0" step="1" value="${amount}" data-calc="tender"></label></div>`;
    modal(`Pay ${ugx(total)}`, `<form class="form" data-form="pay-check">
      ${row(1, resId ? 'room' : 'cash', total)}${row(2, '', '')}${row(3, '', '')}
      <label>Room (for charge to room)<select name="res">${opts([['', '–'], ...roomOpts], resId)}</select></label>
      <div class="two"><label>Reference (card / mobile money)<input name="reference" maxlength="80"></label><label>Cash received (to work out change)<input name="tendered" type="number" min="0" step="1" data-calc="tender"></label></div>
      <p class="note" id="pay-calc" data-total="${total}">Remaining: UGX 0</p>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Complete payment</button></div></form>`,
      async (v) => {
        const payments = [1, 2, 3].map((n) => ({ method: v['m' + n], amount: Number(v['a' + n]) })).filter((p) => p.method && p.amount > 0)
          .map((p) => ({ ...p, reservation_id: p.method === 'room' ? Number(v.res) || null : undefined, reference: p.method === 'card' || p.method === 'mobile_money' ? v.reference : undefined }));
        if (payments.some((p) => p.method === 'room' && !p.reservation_id)) throw new Error('Choose the guest room to charge.');
        await POST(`/pos/checks/${id}/settle`, { payments });
        return 'Bill paid.';
      });
    updatePayCalc();
  }
  function updatePayCalc() {
    const f = $('#modal-body form[data-form=pay-check]'); const out = $('#pay-calc'); if (!f || !out) return;
    const v = Object.fromEntries(new FormData(f)); const total = Number(out.dataset.total);
    const paid = [1, 2, 3].reduce((a, n) => a + (v['m' + n] ? Number(v['a' + n]) || 0 : 0), 0);
    const cash = [1, 2, 3].reduce((a, n) => a + (v['m' + n] === 'cash' ? Number(v['a' + n]) || 0 : 0), 0);
    const tendered = Number(v.tendered) || 0;
    out.textContent = `Remaining: ${ugx(total - paid)}` + (tendered && cash ? ` · Change to give: ${ugx(Math.max(0, tendered - cash))}` : '');
    out.classList.toggle('err', total !== paid);
  }


  /* ================= STORES & PURCHASING ================= */
  const qn = (n) => { const v = Number(n) || 0; return Number.isInteger(v) ? num(v) : v.toLocaleString('en-US', { maximumFractionDigits: 3 }); };
  let INVS = null;
  const invSetup = async (force) => (INVS && !force ? INVS : (INVS = await GET('/inventory/setup')));
  const RQ_STATUS = { pending: ['Waiting approval', 'warn'], approved: ['Approved', 'info'], issued: ['Issued', 'ok'], rejected: ['Rejected', 'bad'], cancelled: ['Cancelled', ''] };
  const PO_STATUS = { draft: ['Draft', 'warn'], approved: ['Approved', 'info'], partly_received: ['Part received', 'info'], received: ['Received', 'ok'], cancelled: ['Cancelled', ''] };
  const MV = { receipt: 'Delivery', opening: 'Opening stock', transfer_in: 'Transfer in', transfer_out: 'Transfer out', issue: 'Issued to department', sale: 'Sold (recipe)', count: 'Stock count', write_off: 'Write-off' };
  const itemOpts = (items, sel) => opts([['', 'Choose item…'], ...items.filter((i) => i.active).map((i) => [i.id, `${i.name} (${i.unit})`])], sel);
  const lineRows = (n, items, { cost = false, pre = [] } = {}) => [...Array(n)].map((_, k) => `<div class="${cost ? 'three' : 'two'} line-row">
      <label>${k ? '' : 'Item'}<select name="item_${k}">${itemOpts(items, pre[k]?.item_id)}</select></label>
      <label>${k ? '' : 'Quantity'}<input name="qty_${k}" type="number" min="0" step="0.001" value="${pre[k]?.qty ?? ''}"></label>
      ${cost ? `<label>${k ? '' : 'Unit cost (UGX)'}<input name="cost_${k}" type="number" min="0" step="1" value="${pre[k]?.unit_cost ?? ''}"></label>` : ''}</div>`).join('');
  const readLines = (v, n, cost = false) => [...Array(n)].map((_, k) => ({ item_id: Number(v['item_' + k]), qty: Number(v['qty_' + k]), unit_cost: cost ? Number(v['cost_' + k]) : undefined })).filter((l) => l.item_id && l.qty > 0);

  VIEWS.stock = async () => {
    const S = await invSetup(true);
    const storeId = cur('stockStore', 'all');
    const list = await GET(`/inventory/stock${storeId === 'all' ? '' : '?store_id=' + storeId}`);
    const total = list.reduce((a, i) => a + i.value, 0);
    const shown = storeId === 'all' ? list : list.filter((i) => i.qty !== 0);
    return `<div class="page-head"><div><h1 class="page">Stock</h1><p class="sub">Quantities on hand, valued at weighted average cost.</p></div>
      <div class="row">${CAN['requisition.create'] ? '<button class="btn btn-gold" data-action="new-req">+ Requisition</button>' : ''}${CAN['inventory.receive'] ? '<button class="btn btn-ghost" data-action="write-off">Write-off</button>' : ''}</div></div>
      ${tabs('stockStore', [['all', 'All stores'], ...S.stores.filter((x) => x.active).map((x) => [String(x.id), x.name])], 'all')}
      <div class="grid g3 mb"><div class="card kpi"><span>Stock value</span><b>${num(total)}</b><small>UGX at average cost</small></div>
        <div class="card kpi"><span>At or below re-order level</span><b>${list.filter((i) => i.active && i.low).length}</b><small>items${storeId === 'all' ? ' (all stores)' : ' in this store'}</small></div>
        <div class="card kpi"><span>Below zero</span><b>${list.filter((i) => i.qty < 0).length}</b><small>sold before the delivery was entered</small></div></div>
      <div class="card">${table(['Item', 'Category', '#On hand', '#Re-order at', '#Avg cost', '#Value', ''], shown.map((i) => `<tr><td><b>${esc(i.name)}</b><br><span class="small muted">${esc(i.code)}</span></td><td>${esc(i.category)}</td>
        <td class="num ${i.qty < 0 ? 'err' : ''}">${qn(i.qty)} ${esc(i.unit)}</td><td class="num">${qn(i.reorder_level)}</td><td class="num">${num(i.avg_cost)}</td><td class="num">${num(i.value)}</td>
        <td class="right nowrap">${i.low && storeId === 'all' && i.active ? pill('Re-order', 'bad') + ' ' : ''}<button class="btn btn-sm btn-ghost" data-action="movements" data-id="${i.id}" data-name="${esc(i.name)}">History</button></td></tr>`), 'No stock in this store.')}</div>`;
  };

  VIEWS.requisitions = async () => {
    const v = cur('rq', CAN['requisition.approve'] ? 'pending' : CAN['requisition.issue'] ? 'approved' : 'mine');
    const list = await GET(`/inventory/requisitions?view=${v}`);
    return `<div class="page-head"><div><h1 class="page">Requisitions</h1><p class="sub">Departments request stock, a manager approves, the store issues it.</p></div><button class="btn btn-gold" data-action="new-req">+ New requisition</button></div>
      ${tabs('rq', [['pending', 'Waiting approval'], ['approved', 'Ready to issue'], ['done', 'Completed'], ['mine', 'Raised by me']], v)}
      <div class="card">${table(['Code', 'Department', 'From → to', 'Requested', '#Items', 'Status', '#Cost', ''], list.map((r) => `<tr><td>${esc(r.code)}</td><td>${esc(r.department)}</td><td>${esc(r.from_store)} → ${esc(r.to_store || 'used by department')}</td>
        <td>${ftime(r.requested_at)}<br><span class="small muted">${esc(r.requested_by_name || '')}</span></td><td class="num">${r.lines}</td><td>${pill(...RQ_STATUS[r.status])}</td><td class="num">${r.total_cost != null ? num(r.total_cost) : ''}</td>
        <td class="right"><button class="btn btn-sm" data-action="open-req" data-id="${r.id}">Open</button></td></tr>`), 'Nothing here.')}</div>`;
  };

  VIEWS.purchasing = async () => {
    const t = cur('po', 'open');
    let body;
    if (t === 'receipts') {
      const g = await GET('/inventory/receipts');
      body = table(['GRN', 'Date', 'Supplier', 'Store', 'Order', 'Invoice', '#Value', 'Received by'], g.map((x) => `<tr><td>${esc(x.code)}</td><td>${fdate(x.business_date)}</td><td>${x.is_opening ? pill('Opening stock') : esc(x.supplier_name)}</td><td>${esc(x.store_name)}</td><td>${esc(x.po_code || '–')}</td><td>${esc(x.invoice_ref || '')}</td><td class="num">${num(x.total)}</td><td>${esc(x.received_by_name || '')}</td></tr>`), 'No deliveries yet.');
    } else {
      const list = await GET(`/inventory/purchase-orders?view=${t}`);
      body = table(['Order', 'Supplier', 'Deliver to', 'Raised', 'Status', '#Value', ''], list.map((p) => `<tr><td>${esc(p.code)}</td><td>${esc(p.supplier_name)}</td><td>${esc(p.store_name)}</td><td>${ftime(p.created_at)}</td><td>${pill(...PO_STATUS[p.status])}</td><td class="num">${num(p.total)}</td><td class="right"><button class="btn btn-sm" data-action="open-po" data-id="${p.id}">Open</button></td></tr>`), 'No orders.');
    }
    return `<div class="page-head"><div><h1 class="page">Purchasing</h1><p class="sub">Purchase orders, deliveries (goods received) and opening stock.</p></div>
      <div class="row"><button class="btn btn-gold" data-action="new-po">+ Purchase order</button><button class="btn btn-ghost" data-action="receive" data-mode="direct">Delivery without order</button><button class="btn btn-ghost" data-action="receive" data-mode="opening">Opening stock</button></div></div>
      ${tabs('po', [['open', 'Open orders'], ['closed', 'Closed orders'], ['receipts', 'Deliveries']], 'open')}<div class="card">${body}</div>`;
  };

  VIEWS.counts = async () => {
    const [list, S] = await Promise.all([GET('/inventory/counts'), invSetup()]);
    return `<div class="page-head"><div><h1 class="page">Stock counts</h1><p class="sub">Count a store, then post: differences adjust stock and post to the accounts.</p></div>
      <form class="row" data-form="start-count"><select class="search" name="store_id" aria-label="Store">${opts(S.stores.filter((x) => x.active).map((x) => [x.id, x.name]))}</select><button class="btn btn-gold">Start count</button></form></div>
      <div class="card">${table(['#', 'Store', 'Started', 'Status', 'Progress', '#Variance (UGX)', ''], list.map((c) => `<tr><td>${c.id}</td><td>${esc(c.store_name)}</td><td>${ftime(c.created_at)}<br><span class="small muted">${esc(c.created_by_name || '')}</span></td>
        <td>${pill({ open: 'Open', posted: 'Posted', cancelled: 'Cancelled' }[c.status], { open: 'warn', posted: 'ok' }[c.status] || '')}</td><td>${c.counted} of ${c.lines} counted</td><td class="num ${c.variance_value < 0 ? 'err' : ''}">${c.variance_value != null ? num(c.variance_value) : ''}</td>
        <td class="right"><a class="btn btn-sm" href="#count/${c.id}">${c.status === 'open' ? 'Continue' : 'View'}</a></td></tr>`), 'No counts yet.')}</div>`;
  };

  VIEWS.count = async (id) => {
    const c = await GET(`/inventory/counts/${id}`);
    const open = c.status === 'open';
    return `<div class="page-head"><div><p class="sub"><a href="#counts">← Stock counts</a></p><h1 class="page">Count: ${esc(c.store_name)}</h1><p class="sub">Started ${fdateLong(c.business_date)}. Leave a line empty if you did not count it; it will not change.</p></div>
      ${open ? '<div class="row"><button class="btn btn-ghost" data-action="cancel-count" data-id="' + c.id + '">Cancel count</button></div>' : ''}</div>
      <form class="card" data-form="count-sheet" data-id="${c.id}">${table(['Item', 'Unit', ...(open ? [] : ['#System', '#Counted', '#Difference']), ...(open ? ['Counted'] : [])], c.lines.map((l) => open
        ? `<tr><td>${esc(l.name)}<br><span class="small muted">${esc(l.category)}</span></td><td>${esc(l.unit)}</td><td><input class="search count-input" name="c_${l.item_id}" type="number" min="0" step="0.001" value="${l.counted_qty ?? ''}" aria-label="Counted ${esc(l.name)}"></td></tr>`
        : `<tr><td>${esc(l.name)}</td><td>${esc(l.unit)}</td><td class="num">${l.posted_qty != null ? qn(l.posted_qty) : qn(l.expected_qty)}</td><td class="num">${l.counted_qty != null ? qn(l.counted_qty) : '–'}</td><td class="num ${l.counted_qty != null && l.counted_qty - l.posted_qty < 0 ? 'err' : ''}">${l.counted_qty != null && l.posted_qty != null ? qn(l.counted_qty - l.posted_qty) : ''}</td></tr>`))}
      ${open ? `<div class="row mt"><button class="btn btn-ghost" name="do" value="save">Save progress</button><button class="btn btn-gold" name="do" value="post">Post count</button></div>` : `<p class="mt">Net variance: <b>${ugx(c.variance_value)}</b></p>`}</form>`;
  };

  VIEWS.stockitems = async () => {
    const S = await invSetup(true);
    const t = cur('si', 'items');
    let body;
    if (t === 'items') body = `<div class="row between mb"><span class="muted">${S.items.length} items</span><button class="btn btn-gold btn-sm" data-action="stock-item">+ Item</button></div>${table(['Code', 'Item', 'Unit', 'Category', '#Re-order at', 'Active', ''], S.items.map((i) => `<tr><td>${esc(i.code)}</td><td><b>${esc(i.name)}</b></td><td>${esc(i.unit)}</td><td>${esc(i.category)}</td><td class="num">${qn(i.reorder_level)}</td><td>${i.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="stock-item" data-id="${i.id}">Edit</button></td></tr>`))}`;
    else if (t === 'suppliers') body = `<div class="row between mb"><span></span><button class="btn btn-gold btn-sm" data-action="supplier">+ Supplier</button></div>${table(['Supplier', 'Contact', 'Phone', 'Email', 'TIN', ''], S.suppliers.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.active ? '' : ' ' + pill('Inactive')}</td><td>${esc(x.contact || '')}</td><td>${esc(x.phone || '')}</td><td>${esc(x.email || '')}</td><td>${esc(x.tin || '')}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="supplier" data-id="${x.id}">Edit</button></td></tr>`))}`;
    else if (t === 'stores') body = `<div class="row between mb"><span class="muted">Each sales outlet takes its recipe ingredients from one store.</span><button class="btn btn-gold btn-sm" data-action="store-edit">+ Store</button></div>${table(['Store', 'Type', 'Active', ''], S.stores.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.kind)}</td><td>${x.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="store-edit" data-id="${x.id}">Edit</button></td></tr>`))}
      <h2 class="sec mt">Outlets</h2>${table(['Outlet', 'Takes stock from'], S.outlets.map((o) => `<tr><td>${esc(o.name)}</td><td><select class="search" data-action="outlet-store" data-id="${o.id}" aria-label="Store for ${esc(o.name)}">${opts([['', 'No stock deduction'], ...S.stores.map((x) => [x.id, x.name])], o.stock_store_id || '')}</select></td></tr>`))}`;
    else {
      const rec = await GET('/inventory/recipes');
      body = `<p class="muted">Ingredients used per portion. When the POS sells an item, these quantities come out of the outlet's store.</p>${table(['Menu item', 'Category', '#Ingredients', '#Cost per portion', '#Price', '#Cost %', ''], rec.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.category)}</td><td class="num">${r.ingredients}</td><td class="num">${num(r.cost)}</td><td class="num">${num(r.price)}</td>
        <td class="num ${r.price && r.cost / (r.price * 100 / (100 + Number(SETTINGS.vat_rate))) > 0.4 ? 'err' : ''}">${r.price && r.ingredients && r.cost ? Math.round((r.cost / (r.price * 100 / (100 + Number(SETTINGS.vat_rate)))) * 100) + '%' : r.ingredients ? '<span class="small muted">not costed yet</span>' : ''}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="recipe" data-id="${r.id}" data-name="${esc(r.name)}">Edit recipe</button></td></tr>`))}
        <p class="small muted">Cost % compares ingredient cost with the price before VAT. Above 40% is highlighted.</p>`;
    }
    return `<div class="page-head"><div><h1 class="page">Items &amp; recipes</h1><p class="sub">Stock items, suppliers, stores and recipes.</p></div></div>
      ${tabs('si', [['items', 'Stock items'], ['suppliers', 'Suppliers'], ['stores', 'Stores & outlets'], ['recipes', 'Recipes']], 'items')}<div class="card">${body}</div>`;
  };

  VIEWS.invreports = async () => {
    const qs = ui.q.invFrom ? `?from=${ui.q.invFrom}&to=${ui.q.invTo}` : '';
    const d = await GET(`/inventory/reports/summary${qs}`);
    const fc = d.food_cost;
    return `<div class="page-head"><div><h1 class="page">Inventory reports</h1><p class="sub">${fdate(d.from)} to ${fdate(d.to)}</p></div>
      <form class="row no-print" data-form="invrep"><input class="search" type="date" name="from" value="${d.from}" aria-label="From"><input class="search" type="date" name="to" value="${d.to}" aria-label="To"><button class="btn btn-ghost">Show</button><button type="button" class="btn btn-ghost" data-action="print">Print</button></form></div>
      <div class="grid g4">${[['Stock value', num(d.stores.reduce((a, x) => a + x.value, 0)), 'UGX, all stores'], ['F&B sales (net of VAT)', num(fc.revenue_net), 'UGX'], ['Cost of sales', num(fc.cost_of_sales), 'UGX, from recipes'], ['Food & beverage cost', Math.round(fc.food_cost_pct * 100) + '%', 'cost ÷ net sales']].map(([l, v, s]) => `<div class="card kpi"><span>${l}</span><b>${v}</b><small>${s}</small></div>`).join('')}</div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">Stock value by store</h2>${table(['Store', '#UGX'], d.stores.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${num(x.value)}</td></tr>`))}</div>
        <div class="card"><h2 class="sec">Issued to departments</h2>${table(['Department', '#Requisitions', '#Value', '#Expensed'], d.consumption.map((x) => `<tr><td>${esc(x.department)}</td><td class="num">${x.requisitions}</td><td class="num">${num(x.value)}</td><td class="num">${num(x.expensed)}</td></tr>`), 'Nothing issued in this period.')}
        <p class="small muted">“Expensed” is stock used up by the department. The rest was moved into a department store (e.g. the kitchen).</p></div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">To re-order</h2>${table(['Item', '#On hand', '#Re-order at'], d.low_stock.map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${qn(i.qty)} ${esc(i.unit)}</td><td class="num">${qn(i.reorder_level)}</td></tr>`), 'Nothing to re-order.')}</div>
        <div class="card"><h2 class="sec">Below zero (enter missing deliveries)</h2>${table(['Item', 'Store', '#Qty'], d.negative.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.store_name)}</td><td class="num err">${qn(i.qty)} ${esc(i.unit)}</td></tr>`), 'None.')}</div></div>`;
  };


  /* ================= DISTRIBUTION ================= */
  VIEWS.rates = async () => {
    const from = ui.q.rateFrom || SETTINGS.business_date;
    const cal = await GET(`/distribution/calendar?from=${from}&days=14`);
    const days = cal[0]?.nights.map((n) => n.night) || [];
    const canEdit = CAN['distribution.manage'];
    return `<div class="page-head"><div><h1 class="page">Rates &amp; availability</h1><p class="sub">Standard price per night (before rate-plan discounts), rooms left, and restrictions. Changes go to the booking engine and every channel.</p></div>
      <div class="row"><form class="row" data-form="rate-from"><input class="search" type="date" name="from" value="${from}" aria-label="From date"><button class="btn btn-ghost">Show</button></form>${canEdit ? '<button class="btn btn-gold" data-action="rate-edit">Change rates / restrictions</button>' : ''}</div></div>
      <div class="card rates-grid">${table(['Room type', ...days.map(fdate)], cal.map((t) => `<tr><td><b>${esc(t.name)}</b><br><span class="small muted">standard ${num(t.base_rate)}</span></td>${t.nights.map((n) => `<td class="rc ${n.stop_sell ? 'closed' : ''} ${n.free <= 0 ? 'full' : ''}">
        <b class="${n.custom ? 'custom' : ''}">${num(n.rate)}</b><span>${n.free} left</span>${n.min_stay ? `<span>min ${n.min_stay}</span>` : ''}${n.stop_sell ? '<span class="pill bad">closed</span>' : ''}</td>`).join('')}</tr>`))}
      <p class="small muted">Gold price = set for that date. “Closed” = stop-sell (not sold online or on channels; the front desk can still book).</p></div>`;
  };

  VIEWS.plans = async () => {
    const plans = await GET('/distribution/rate-plans');
    return `<div class="page-head"><div><h1 class="page">Rate plans</h1><p class="sub">Ways to sell each room: flexible, non-refundable, long stay… Prices are the standard rate minus the plan discount.</p></div><button class="btn btn-gold" data-action="plan-edit">+ Rate plan</button></div>
      <div class="card">${table(['Code', 'Plan', '#Discount', 'Meals', 'Cancellation', '#Deposit', 'Stay', 'Sold on', 'Active', ''], plans.map((p) => `<tr><td><code>${esc(p.code)}</code></td><td><b>${esc(p.name)}</b><br><span class="small muted">${esc(p.description || '')}${p.valid_from || p.valid_to ? ` · ${p.valid_from ? fdate(String(p.valid_from).slice(0, 10)) : '…'} – ${p.valid_to ? fdate(String(p.valid_to).slice(0, 10)) : '…'}` : ''}</span></td><td class="num">${num(p.discount_pct)}%</td><td>${esc(MEAL_L[p.meal_plan] || '')}</td><td>${p.refundable ? `Free until ${p.cancel_days ?? 0} day${p.cancel_days === 1 ? '' : 's'} before` : pill('Non-refundable', 'warn')}</td><td class="num">${p.deposit_pct ? p.deposit_pct + '%' : '–'}</td><td class="small">${p.min_stay}${p.max_stay ? `–${p.max_stay}` : '+'} nights${(p.arrival_days || []).length < 7 ? `<br>arrive ${(p.arrival_days || []).map((d) => DOW[d]).join(', ')}` : ''}${p.min_advance ? `<br>${p.min_advance}+ days ahead` : ''}</td><td>${[p.on_website && 'Website', p.on_channels && 'Channels'].filter(Boolean).join(', ') || '–'}</td><td>${p.active ? 'Yes' : 'No'}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="plan-edit" data-id="${p.id}">Edit</button></td></tr>`))}</div>`;
  };

  VIEWS.channels = async () => {
    const d = await GET('/distribution/channels');
    return `<div class="page-head"><div><h1 class="page">Channels (OTAs)</h1><p class="sub">Availability and prices are pushed automatically when they change. Bookings from channels arrive in Reservations.</p></div>
      <div class="row"><button class="btn btn-ghost" data-action="sync-now">Push changes now${d.pending_changes ? ` (${d.pending_changes} waiting)` : ''}</button><button class="btn btn-gold" data-action="channel-edit">+ Channel</button></div></div>
      <div class="card">${table(['Channel', 'Connector', '#Commission', 'Mapped', 'Active bookings', 'Last push', 'Status', ''], d.channels.map((c) => `<tr><td><b>${esc(c.name)}</b><br><span class="small muted">${esc(c.code)}</span></td><td>${esc((d.adapters.find((a) => a.id === c.adapter) || {}).label || c.adapter)}</td><td class="num">${num(c.commission_pct)}%</td><td>${c.mappings} rate(s)</td><td>${c.active_bookings}</td><td>${c.last_push_at ? ftime(c.last_push_at) : 'never'}${c.adapter === 'channex' ? `<br><span class="small muted">bookings checked ${c.last_pull_at ? ftime(c.last_pull_at) : 'never'}</span>` : ''}</td>
        <td>${!c.active ? pill('Paused') : c.last_error ? `<span class="pill bad" title="${esc(c.last_error)}">Error</span>` : pill('OK', 'ok')}</td>
        <td class="right nowrap"><button class="btn btn-sm btn-ghost" data-action="channel-map" data-id="${c.id}" data-name="${esc(c.name)}">Mapping</button> <button class="btn btn-sm btn-ghost" data-action="channel-log" data-id="${c.id}" data-name="${esc(c.name)}">Log</button> ${c.adapter === 'channex' ? ` <button class="btn btn-sm" data-action="channel-pull" data-id="${c.id}">Get bookings</button>` : ''} <button class="btn btn-sm btn-ghost" data-action="channel-more" data-id="${c.id}">More</button></td></tr>`), 'No channels yet.')}</div>
      <div class="card mt"><h2 class="sec">Booking.com, Expedia and Agoda through Channex</h2>
        <p>These OTAs only open their systems to certified partners, so Azeli connects to them through <b>Channex</b>, one channel manager certified with all of them (and Airbnb, Trip.com, Hotelbeds and more). Bookings, changes and cancellations arrive in Reservations within a minute, each sold room is taken off every site at once, and prices and stop-sells go out from Rates &amp; availability.</p>
        <ol class="steps-list small"><li>In Channex, create the hotel's property with its room types and rate plans, and connect Booking.com, Expedia and Agoda there.</li><li>Add a channel here with the <b>Channex</b> connector and the property id. Map each room type and rate plan to the Channex ids (Mapping).</li>
        <li>In Channex, add a webhook to <code class="mono">${esc(location.origin)}/api/channels/&lt;code&gt;/channex</code> with the header <code class="mono">X-Azeli-Token</code> set to the channel secret. Bookings are also checked every minute.</li><li>Press <b>Push all</b> (More) once to send every date. Full steps: go-live guide, Part F.</li></ol></div>
      <div class="card mt"><h2 class="sec">How channels connect</h2><p>Booking.com, Expedia and Airbnb only connect through certified partners. Add your provider as a <b>Webhook</b> channel: the PMS sends signed availability and price updates to the provider's address, and the provider sends bookings back to:</p>
        <p><code class="mono">${esc(location.origin)}/api/channels/&lt;channel code&gt;/inbound</code></p><p class="small muted">Every message in both directions is signed with the channel's secret (HMAC-SHA256 in the X-Azeli-Signature header). Use the <b>simulator</b> channel to try everything before going live.</p></div>`;
  };

  const PAYSTATUS = { pending: ['Waiting', 'warn'], paid: ['Paid', 'ok'], failed: ['Failed', 'bad'], expired: ['Replaced', ''] };
  VIEWS.bookingengine = async () => {
    const s = await GET('/settings');
    const op = await GET('/finance/online-payments').catch(() => null);
    const url = `${location.origin}/book/`, js = `${location.origin}/book/widget.js`;
    const snip = {
      bar: `<div id="azeli-booking"></div>\n<script src="${js}" async></script>`,
      button: `<script src="${js}" data-style="button" data-label="Book now" async></script>`,
      floating: `<script src="${js}" data-style="floating" data-color="${s.booking_accent || '#1f5fd1'}" async></script>`,
    };
    const tab = ui.tab.be || 'page';
    const prov = op ? op.providers.find((x) => x.id === op.provider) : null;
    const body = {
      page: `<div class="card"><p>Booking page address: <code class="mono">${esc(url)}</code></p>
        <form class="form" data-form="booking-settings">
          <label class="row"><input type="checkbox" name="booking_enabled" value="1" ${s.booking_enabled ? 'checked' : ''}> Accept online bookings</label>
          <label>Welcome text<input name="booking_intro" value="${esc(s.booking_intro)}" maxlength="500"></label>
          <label>Cancellation policy (shown to guests)<textarea name="cancellation_policy" rows="2" maxlength="1000">${esc(s.cancellation_policy)}</textarea></label>
          <div class="three"><label>Check-in from<input name="check_in_time" value="${String(s.check_in_time).slice(0, 5)}" pattern="\\d{2}:\\d{2}" required></label><label>Check-out by<input name="check_out_time" value="${String(s.check_out_time).slice(0, 5)}" pattern="\\d{2}:\\d{2}" required></label><label>Bookable up to (days ahead)<input name="booking_horizon_days" type="number" min="7" max="730" value="${s.booking_horizon_days}"></label></div>
          <div class="three"><label>Contact phone<input name="contact_phone" value="${esc(s.contact_phone || '')}" maxlength="40"></label><label>Contact email<input name="contact_email" type="email" value="${esc(s.contact_email || '')}" maxlength="120"></label><label>Hotel colour (buttons)<input name="booking_accent" type="color" value="${esc(s.booking_accent || '#1f5fd1')}"></label></div>
          <div class="actions"><button class="btn btn-gold">Save</button></div></form></div>`,
      widget: `<div class="card"><p>Put the booking engine on the hotel's own website (WordPress, Wix, any site). Paste one of these where it should appear: in WordPress use a <b>Custom HTML</b> block, in Wix an <b>Embed code</b> element. Guests choose dates on the hotel's site and land on this hotel's booking page with the rooms and prices for those dates; the booking arrives in Reservations straight away and the room closes on every OTA.</p>
        ${[['bar', 'Search bar (dates and guests)', 'Best on the home page, under the main photo.'], ['button', '“Book now” button', 'For the menu or a rooms page.'], ['floating', 'Floating button on every page', 'Stays in the bottom corner while guests scroll.']].map(([k, l, d]) => `<h2 class="sec mt">${esc(l)}</h2><p class="small muted">${esc(d)}</p>
          <div class="snip"><textarea class="mono" rows="${snip[k].split('\n').length}" readonly id="snip-${k}">${esc(snip[k])}</textarea><button type="button" class="btn btn-ghost" data-action="copy-snip" data-k="${k}">Copy</button></div>`).join('')}
        <p class="small muted mt">Options on the script tag: <code>data-color="#1f5fd1"</code> button colour · <code>data-label="Reserve"</code> button text · <code>data-target="_blank"</code> open in a new tab. Bookings show which website they came from.</p></div>`,
      pay: !op ? '<div class="card"><p class="muted">You cannot see the online payment settings.</p></div>' : `<div class="card"><h2 class="sec">Online payment</h2>
        <form class="form" data-form="online-pay">
          <label class="row"><input type="checkbox" name="enabled" value="1" ${op.enabled ? 'checked' : ''}> Let guests pay online (non-refundable rates in full, other rates the first night)</label>
          <div class="three"><label>Payment provider<select name="provider">${opts(op.providers.map((p) => [p.id, `${p.label}${p.configured ? '' : ' (keys not set)'}`]), op.provider)}</select></label>
          <label>Payment at booking<select name="mode">${opts([['optional', 'Optional: guests may pay online'], ['required', 'Required: pay now or the room is released']], op.mode)}</select></label>
          <label>Hold an unpaid room for (minutes)<input name="hold_minutes" type="number" min="10" max="1440" value="${op.hold_minutes}"></label></div>
          ${op.provider === 'simulator' ? '<p class="note err">The test checkout lets anyone mark a payment as paid. Use it only for testing; switch to Pesapal before guests use it.</p>' : ''}
          ${prov && prov.id === 'pesapal' ? `<p class="note">Pesapal is in <b>${prov.mode === 'live' ? 'live' : 'sandbox (test)'}</b> mode${prov.configured ? '' : ', and its keys are not set yet'}. Payment notifications come to <code class="mono">${esc(op.notify_url)}</code> (registered with Pesapal automatically).${op.public_url ? '' : ' <b>PUBLIC_URL is not set</b>: Pesapal needs the hotel\'s https address.'}</p>` : ''}
          <div class="actions"><button class="btn btn-gold">Save</button></div></form></div>
        <div class="card mt"><h2 class="sec">Recent online payments</h2>${op.attention ? `<p class="err">${op.attention} payment(s) arrived for a booking that had already been released or cancelled: refund the guest or re-book them.</p>` : ''}
        ${table(['When', 'Booking', 'Guest', '#Amount', 'Provider', 'Status', 'Notes'], op.recent.map((x) => `<tr><td class="nowrap">${ftime(x.created_at)}</td><td><a href="#res/${x.reservation_id}">${esc(x.code)}</a></td><td>${esc(x.guest)}</td>
          <td class="num">${ugx(x.amount)}</td><td>${esc(x.provider)}${x.method ? ` · ${esc(x.method.replace('_', ' '))}` : ''}</td><td>${pill(...(PAYSTATUS[x.status] || [x.status]))}${x.status === 'paid' && !x.payment_id ? ' ' + pill('Needs a person', 'bad') : ''}</td><td class="small">${esc(x.note || '')}</td></tr>`), 'No online payments yet.')}</div>`,
    };
    return `<div class="page-head"><div><h1 class="page">Booking engine</h1><p class="sub">The hotel's own booking page, the widget for its website, and online payment.</p></div><a class="btn btn-gold" href="/book/" target="_blank" rel="noopener">Open booking page</a></div>
      ${tabs('be', [['page', 'Booking page'], ['widget', 'Website widget'], ['pay', 'Online payment']], 'page')}${body[tab] || body.page}`;
  };


  /* ================= FINANCE ================= */
  let ACCTS = null;
  const accts = async (force) => (ACCTS && !force ? ACCTS : (ACCTS = await GET('/finance/accounts')));
  const cashOpts = (list, sel) => opts(list.filter((a) => a.is_cash && a.active).map((a) => [a.code, `${a.code} ${a.name}`]), sel);
  const AGE = [['current', 'Not yet due'], ['d30', '1–30 days'], ['d60', '31–60'], ['d90', '61–90'], ['over90', '90+']];
  const rangeForm = (key, from, to, extra = '') => `<form class="row no-print" data-form="range" data-key="${key}"><input class="search" type="date" name="from" value="${from}" aria-label="From"><input class="search" type="date" name="to" value="${to}" aria-label="To">${extra}<button class="btn btn-ghost">Show</button><button type="button" class="btn btn-ghost" data-action="print">Print</button></form>`;
  const monthStart = () => SETTINGS.business_date.slice(0, 8) + '01';

  VIEWS.companies = async () => {
    const [cos, aging] = await Promise.all([GET('/finance/companies'), GET('/finance/ar-aging')]);
    const ag = (id) => aging.rows.find((r) => r.id === id);
    return `<div class="page-head"><div><h1 class="page">Company accounts</h1><p class="sub">Companies that stay on account. Guest bills moved to a company account are invoiced from here.</p></div>${CAN['finance.manage'] ? '<button class="btn btn-gold" data-action="company-edit">+ Company</button>' : ''}</div>
      <div class="card">${table(['Company', '#Not invoiced', ...AGE.map(([, l]) => '#' + l), '#Owed', ''], cos.map((c) => { const a = ag(c.id) || {}; return `<tr><td><a href="#company/${c.id}"><b>${esc(c.name)}</b></a><br><span class="small muted">${c.terms_days} days · limit ${c.credit_limit ? num(c.credit_limit) : 'none'}</span></td>
        <td class="num">${num(a.unbilled)}</td>${AGE.map(([k]) => `<td class="num ${k !== 'current' && a[k] ? 'err' : ''}">${a[k] ? num(a[k]) : ''}</td>`).join('')}<td class="num"><b>${num(a.total)}</b></td><td class="right"><a class="btn btn-sm" href="#company/${c.id}">Open</a></td></tr>`; }), 'No companies yet.')}
      <p class="small muted">Aging is by due date, as at ${fdate(aging.as_at)}. Unallocated payments reduce the amount owed.</p></div>`;
  };

  VIEWS.company = async (id) => {
    const d = await GET(`/finance/companies/${id}`);
    const c = d.company, m = CAN['finance.manage'];
    return `<div class="page-head"><div><p class="sub"><a href="#companies">← Company accounts</a></p><h1 class="page">${esc(c.name)}</h1><p class="sub">${c.tin ? 'TIN ' + esc(c.tin) + ' · ' : ''}${c.terms_days} days credit · owes <b>${ugx(d.balance)}</b></p></div>
      ${m ? `<div class="row"><button class="btn btn-ghost" data-action="company-edit" data-id="${c.id}">Edit</button><button class="btn btn-gold" data-action="receipt" data-id="${c.id}">Record payment received</button></div>` : ''}</div>
      <div class="card"><h2 class="sec">Not invoiced yet</h2>${d.unbilled.length ? `<form class="form" data-form="invoice" data-id="${c.id}">${table(['', 'Stay', 'Guest', 'Dates', '#Amount'], d.unbilled.map((p) => `<tr><td><input type="checkbox" name="p_${p.id}" value="1" checked aria-label="Include ${esc(p.code)}"></td><td>${esc(p.code)}</td><td>${esc(p.first_name)} ${esc(p.last_name)}</td><td>${fdate(p.arrival)} → ${fdate(p.departure)}</td><td class="num">${num(p.amount)}</td></tr>`))}
        ${m ? `<details><summary class="small">Add other charges (e.g. conference, transport)</summary>${[0, 1].map((k) => `<div class="three"><label>Description<input name="xd_${k}" maxlength="200"></label><label>Department<select name="xt_${k}">${opts(Object.entries(DEPT), 'events')}</select></label><label>Amount (VAT incl.)<input name="xa_${k}" type="number" min="1"></label></div>`).join('')}</details>
        <div class="actions"><button class="btn btn-gold">Create invoice</button></div>` : ''}</form>` : `<p class="muted">Nothing waiting.${m ? ' <button class="link" data-action="invoice-extra" data-id="' + c.id + '">Invoice other charges</button>' : ''}</p>`}</div>
      <div class="card mt"><h2 class="sec">Invoices</h2>${table(['Invoice', 'Date', 'Due', '#Total', '#Balance', 'Status', ''], d.invoices.map((i) => `<tr><td><a href="#invoice/${i.id}">${esc(i.number)}</a></td><td>${fdate(i.invoice_date)}</td><td class="${i.status === 'issued' && i.balance > 0 && i.due_date < d.business_date ? 'err' : ''}">${fdate(i.due_date)}</td><td class="num">${num(i.total)}</td><td class="num">${i.status === 'void' ? '' : num(i.balance)}</td>
        <td>${i.status === 'void' ? pill('Void') : i.balance <= 0 ? pill('Paid', 'ok') : i.due_date < d.business_date ? pill('Overdue', 'bad') : pill('Open', 'info')}</td><td class="right"><a class="btn btn-sm btn-ghost" href="#invoice/${i.id}">View</a></td></tr>`), 'No invoices.')}</div>
      <div class="card mt"><h2 class="sec">Payments received</h2>${table(['Receipt', 'Date', 'Into', 'Reference', '#Amount', '#Not allocated'], d.receipts.map((r) => `<tr><td>${esc(r.number)}</td><td>${fdate(r.receipt_date)}</td><td>${esc(r.account_name)}</td><td>${esc(r.reference || '')}</td><td class="num">${num(r.amount)}</td><td class="num">${r.unallocated ? num(r.unallocated) : ''}</td></tr>`), 'No payments yet.')}</div>`;
  };

  VIEWS.invoice = async (id) => {
    const i = await GET(`/finance/invoices/${id}`);
    return `<div class="page-head no-print"><div><p class="sub"><a href="#company/${i.company_id}">← ${esc(i.company_name)}</a></p><h1 class="page">Invoice ${esc(i.number)}</h1></div>
      <div class="row"><button class="btn btn-ghost" data-action="print">Print / PDF</button>${CAN['finance.manage'] && i.status === 'issued' && !i.payments.length ? `<button class="btn btn-bad" data-action="invoice-void" data-id="${i.id}">Void</button>` : ''}</div></div>
      <div class="card"><div class="inv-head"><div><h2>${esc(SETTINGS.property_name)}</h2><p class="muted">Tax invoice ${esc(i.number)}${i.status === 'void' ? ' · <b class="err">VOID</b>' : ''}</p></div>
        <dl class="kv"><dt>Bill to</dt><dd>${esc(i.company_name)}</dd>${i.tin ? `<dt>TIN</dt><dd>${esc(i.tin)}</dd>` : ''}${i.address ? `<dt>Address</dt><dd>${esc(i.address)}</dd>` : ''}<dt>Date</dt><dd>${fdate(i.invoice_date)}</dd><dt>Due</dt><dd>${fdate(i.due_date)}</dd></dl></div>
        ${table(['Description', '#Amount (UGX)'], i.lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="num">${num(l.amount)}</td></tr>`).concat([`<tr class="total"><td>Total (VAT included at ${num(SETTINGS.vat_rate)}%)</td><td class="num">${num(i.total)}</td></tr>`, `<tr><td>of which VAT</td><td class="num">${num(Math.round(i.total * Number(SETTINGS.vat_rate) / (100 + Number(SETTINGS.vat_rate))))}</td></tr>`,
          ...i.payments.map((p) => `<tr><td>Paid ${fdate(p.receipt_date)} (${esc(p.number)})</td><td class="num">(${num(p.amount)})</td></tr>`), `<tr class="total"><td>Balance due</td><td class="num">${num(i.balance)}</td></tr>`]))}
        ${i.notes ? `<p class="note">${esc(i.notes)}</p>` : ''}</div>`;
  };

  VIEWS.payables = async () => {
    const [aging, inv] = await Promise.all([GET('/finance/ap-aging'), GET('/inventory/setup').catch(() => ({ suppliers: [] }))]);
    const ag = (id) => aging.rows.find((r) => r.id === id) || {};
    return `<div class="page-head"><div><h1 class="page">Suppliers &amp; bills</h1><p class="sub">What the hotel owes. Deliveries become bills when the supplier's invoice arrives; then pay them.</p></div></div>
      <div class="card">${table(['Supplier', '#Delivered, not billed', ...AGE.map(([, l]) => '#' + l), '#Owed', ''], inv.suppliers.map((x) => { const a = ag(x.id); return `<tr><td><a href="#supplier/${x.id}"><b>${esc(x.name)}</b></a></td><td class="num">${a.not_billed ? num(a.not_billed) : ''}</td>${AGE.map(([k]) => `<td class="num ${k !== 'current' && a[k] ? 'err' : ''}">${a[k] ? num(a[k]) : ''}</td>`).join('')}<td class="num"><b>${num(a.total || 0)}</b></td><td class="right"><a class="btn btn-sm" href="#supplier/${x.id}">Open</a></td></tr>`; }), 'No suppliers. Add them under Items & recipes.')}
      <p class="small muted">As at ${fdate(aging.as_at)}. Add new suppliers under Stores & purchasing → Items & recipes.</p></div>`;
  };

  VIEWS.supplier = async (id) => {
    const d = await GET(`/finance/suppliers/${id}`);
    const m = CAN['finance.manage'];
    return `<div class="page-head"><div><p class="sub"><a href="#payables">← Suppliers &amp; bills</a></p><h1 class="page">${esc(d.supplier.name)}</h1><p class="sub">Owed: <b>${ugx(d.balance)}</b></p></div>
      ${m ? `<div class="row"><button class="btn btn-ghost" data-action="bill-expense" data-id="${id}">+ Bill (services, utilities…)</button><button class="btn btn-gold" data-action="pay-supplier" data-id="${id}">Pay supplier</button></div>` : ''}</div>
      <div class="card"><h2 class="sec">Delivered, waiting for the supplier's invoice</h2>${d.unbilled_grns.length ? `<form class="form" data-form="bill-stock" data-id="${id}">${table(['', 'Delivery', 'Date', 'Delivery note', '#Value'], d.unbilled_grns.map((g) => `<tr><td><input type="checkbox" name="g_${g.id}" value="1" aria-label="Include ${esc(g.code)}"></td><td>${esc(g.code)}</td><td>${fdate(g.business_date)}</td><td>${esc(g.invoice_ref || '')}</td><td class="num">${num(g.total)}</td></tr>`))}
        ${m ? `<div class="two"><label>Supplier's invoice number<input name="bill_number" required maxlength="60"></label><label>Invoice date<input type="date" name="bill_date" value="${SETTINGS.business_date}" max="${SETTINGS.business_date}"></label></div><div class="actions"><button class="btn btn-gold">Record supplier invoice</button></div>` : ''}</form>` : '<p class="muted">Nothing waiting.</p>'}</div>
      <div class="card mt"><h2 class="sec">Bills</h2>${table(['Invoice no.', 'Type', 'Date', 'Due', '#Total', '#VAT', '#Balance', ''], d.bills.map((b) => `<tr><td>${esc(b.bill_number)}</td><td>${b.kind === 'stock' ? 'Stock' : 'Expense'}</td><td>${fdate(b.bill_date)}</td><td>${fdate(b.due_date)}</td><td class="num">${num(b.total)}</td><td class="num">${b.vat ? num(b.vat) : ''}</td>
        <td class="num">${b.status === 'void' ? pill('Void') : b.balance <= 0 ? pill('Paid', 'ok') : num(b.balance)}</td><td class="right">${m && b.status === 'open' && b.balance === b.total ? `<button class="btn btn-sm btn-ghost" data-action="bill-void" data-id="${b.id}">Void</button>` : ''}</td></tr>`), 'No bills.')}</div>
      <div class="card mt"><h2 class="sec">Payments</h2>${table(['Payment', 'Date', 'From', 'Reference', '#Amount', '#Not allocated'], d.payments.map((p) => `<tr><td>${esc(p.number)}</td><td>${fdate(p.payment_date)}</td><td>${esc(p.account_name)}</td><td>${esc(p.reference || '')}</td><td class="num">${num(p.amount)}</td><td class="num">${p.unallocated ? num(p.unallocated) : ''}</td></tr>`), 'No payments.')}</div>`;
  };

  VIEWS.money = async () => {
    const t = cur('money', 'expenses');
    const from = ui.q.moneyFrom || monthStart(), to = ui.q.moneyTo || SETTINGS.business_date;
    const m = CAN['finance.manage'];
    let body;
    if (t === 'expenses') {
      const list = await GET(`/finance/expenses?from=${from}&to=${to}`);
      body = `<div class="row between mb">${rangeForm('money', from, to)}${m ? '<button class="btn btn-gold" data-action="expense">+ Record payment</button>' : ''}</div>${table(['Date', 'Paid to', 'What for', 'Account', 'From', '#VAT', '#Amount'], list.map((e) => `<tr><td>${fdate(e.date)}</td><td>${esc(e.payee)}</td><td>${esc(e.description)}${e.reference ? `<br><span class="small muted">${esc(e.reference)}</span>` : ''}</td><td>${esc(e.account_name)}</td><td>${esc(e.paid_from_name)}</td><td class="num">${e.vat ? num(e.vat) : ''}</td><td class="num">${num(e.amount)}</td></tr>`).concat(list.length ? [`<tr class="total"><td colspan="6">Total</td><td class="num">${num(list.reduce((a, e) => a + e.amount, 0))}</td></tr>`] : []), 'No payments in this period.')}`;
    } else {
      const list = await GET('/finance/transfers');
      body = `<div class="row between mb"><span class="muted">Moving money between cash, bank and mobile money, e.g. banking the cash takings or a card settlement.</span>${m ? '<button class="btn btn-gold" data-action="transfer">+ Transfer</button>' : ''}</div>${table(['Date', 'From', 'To', '#Amount', '#Fee', 'Note'], list.map((x) => `<tr><td>${fdate(x.date)}</td><td>${esc(x.from_name)}</td><td>${esc(x.to_name)}</td><td class="num">${num(x.amount)}</td><td class="num">${x.fee ? num(x.fee) : ''}</td><td>${esc(x.description || '')}</td></tr>`), 'No transfers.')}`;
    }
    return `<div class="page-head"><div><h1 class="page">Expenses &amp; transfers</h1><p class="sub">Payments made directly (petty cash, fuel, VAT to URA, OTA commission…) and transfers between accounts.</p></div></div>
      ${tabs('money', [['expenses', 'Payments out'], ['transfers', 'Transfers']], 'expenses')}<div class="card">${body}</div>`;
  };

  VIEWS.statements = async () => {
    const t = cur('st', 'pl');
    const from = ui.q.stFrom || monthStart(), to = ui.q.stTo || SETTINGS.business_date;
    const section = (title, rows, total, label) => `<tr><td colspan="2"><b>${title}</b></td></tr>${rows.map((r) => `<tr><td>&nbsp;&nbsp;${esc(r.code)} ${esc(r.name)}</td><td class="num">${num(r.amount)}</td></tr>`).join('')}<tr class="total"><td>${label}</td><td class="num">${num(total)}</td></tr>`;
    let body, head = rangeForm('st', from, to);
    if (t === 'pl') {
      const p = await GET(`/finance/pl?from=${from}&to=${to}`);
      body = `<h2 class="sec">Profit &amp; loss · ${fdate(p.from)} to ${fdate(p.to)}</h2><p class="small muted">Revenue is shown before VAT.</p>${table(['', '#UGX'], [section('Revenue', p.revenue, p.total_revenue, 'Total revenue'), section('Cost of sales', p.cost_of_sales, p.total_cost_of_sales, 'Total cost of sales'), `<tr class="total"><td>Gross profit</td><td class="num">${num(p.gross_profit)}</td></tr>`, section('Operating expenses', p.expenses, p.total_expenses, 'Total expenses'), `<tr class="total"><td>Net profit</td><td class="num ${p.net_profit < 0 ? 'err' : ''}">${num(p.net_profit)}</td></tr>`])}`;
    } else if (t === 'bs') {
      const b = await GET(`/finance/balance-sheet?to=${to}`);
      head = `<form class="row no-print" data-form="range" data-key="st"><input type="hidden" name="from" value="${from}"><label class="row small">As at <input class="search" type="date" name="to" value="${to}"></label><button class="btn btn-ghost">Show</button><button type="button" class="btn btn-ghost" data-action="print">Print</button></form>`;
      body = `<h2 class="sec">Balance sheet as at ${fdate(b.as_at)} ${b.balanced ? pill('Balanced', 'ok') : pill('Out of balance', 'bad')}</h2>${table(['', '#UGX'], [section('Assets', b.assets, b.total_assets, 'Total assets'), section('Liabilities', b.liabilities, b.total_liabilities, 'Total liabilities'), section('Equity', [...b.equity, { code: '', name: 'Profit to date (not yet closed to retained earnings)', amount: b.earnings }], b.total_equity, 'Total equity'), `<tr class="total"><td>Liabilities + equity</td><td class="num">${num(b.total_liabilities + b.total_equity)}</td></tr>`])}`;
    } else if (t === 'vat') {
      const v = await GET(`/finance/vat?from=${from}&to=${to}`);
      body = `<h2 class="sec">VAT summary · ${fdate(v.from)} to ${fdate(v.to)}</h2>${table(['', '#UGX'], [['Output VAT on sales (rooms, F&amp;B, invoices)', v.output_vat], ['Input VAT on supplier bills and expenses', v.input_vat], ['<b>Net VAT for the period</b>', v.net_vat], ['Paid to URA in the period', v.paid_to_ura], ['VAT account balance at the end of the period (owed if positive)', v.vat_account_balance]].map(([l, n]) => `<tr><td>${l}</td><td class="num">${num(n)}</td></tr>`))}
        <p class="note">Use this to prepare the URA VAT return. <a class="btn btn-sm btn-ghost" href="/api/finance/vat-workings?from=${from}&to=${to}" download>Download VAT workings (CSV)</a> lists output VAT by day and input VAT by supplier bill with the supplier's TIN. Input VAT on stock deliveries is not split out yet; record supplier VAT on expense bills.</p>`;
    } else if (t === 'cf') {
      const c = await GET(`/finance/cash-flow?from=${from}&to=${to}`);
      const sec = (title, rows, total) => `<tr><td colspan="2"><b>${title}</b></td></tr>${rows.map((x) => `<tr><td>&nbsp;&nbsp;${esc(x.label)}</td><td class="num">${num(x.amount)}</td></tr>`).join('')}<tr class="total"><td>Net cash from ${title.toLowerCase()}</td><td class="num">${num(total)}</td></tr>`;
      body = `<h2 class="sec">Cash flow · ${fdate(c.from)} to ${fdate(c.to)} ${c.reconciles ? pill('Reconciles', 'ok') : pill('Does not reconcile', 'bad')}</h2><p class="small muted">Direct method: every movement of cash, bank, mobile money and card clearing, grouped by what it was for. Money moved between your own accounts (banking, top-ups) is left out.</p>
        ${table(['', '#UGX'], [`<tr><td>Cash and bank at the start</td><td class="num">${num(c.opening)}</td></tr>`, sec('Operating activities', c.operating, c.net_operating), sec('Investing activities', c.investing, c.net_investing), sec('Financing activities', c.financing, c.net_financing), `<tr class="total"><td>Net change in cash</td><td class="num">${num(c.net_change)}</td></tr>`, `<tr class="total"><td>Cash and bank at the end</td><td class="num">${num(c.closing)}</td></tr>`])}`;
    } else {
      const list = await accts();
      const code = ui.q.glCode || '1030';
      const g = await GET(`/finance/ledger/${code}?from=${from}&to=${to}`);
      head = rangeForm('st', from, to, `<select class="search" name="code" aria-label="Account">${opts(list.map((a) => [a.code, `${a.code} ${a.name}`]), code)}</select>`);
      body = `<h2 class="sec">${esc(g.account.code)} ${esc(g.account.name)} · ${fdate(g.from)} to ${fdate(g.to)}</h2>${table(['Date', 'Description', 'By', '#Debit', '#Credit', '#Balance'], [`<tr><td colspan="5">Opening balance</td><td class="num">${num(g.opening)}</td></tr>`, ...g.lines.map((l) => `<tr><td class="nowrap">${fdate(l.date)}</td><td>${esc(l.description)}</td><td class="small">${esc(l.full_name || '')}</td><td class="num">${l.debit ? num(l.debit) : ''}</td><td class="num">${l.credit ? num(l.credit) : ''}</td><td class="num">${num(l.balance)}</td></tr>`), `<tr class="total"><td colspan="5">Closing balance</td><td class="num">${num(g.closing)}</td></tr>`])}`;
    }
    return `<div class="page-head"><div><h1 class="page">Financial statements</h1><p class="sub">Built live from the books. Every figure traces back to its journal entries.</p></div>${head}</div>
      ${tabs('st', [['pl', 'Profit & loss'], ['bs', 'Balance sheet'], ['cf', 'Cash flow'], ['vat', 'VAT'], ['gl', 'General ledger']], 'pl')}<div class="card">${body}</div>`;
  };

  VIEWS.bankrec = async () => {
    const [list, all] = await Promise.all([GET('/finance/reconciliations'), accts(true)]);
    return `<div class="page-head"><div><h1 class="page">Bank reconciliation</h1><p class="sub">Tick off the books against the bank or mobile money statement until the difference is zero.</p></div></div>
      ${CAN['accounts.journal'] ? `<div class="card mb"><form class="form" data-form="rec-start"><div class="three"><label>Account<select name="account_code">${cashOpts(all, '1030')}</select></label><label>Statement date<input type="date" name="statement_date" value="${SETTINGS.business_date}" required></label><label>Statement closing balance (UGX)<input name="statement_balance" type="number" step="1" required></label></div><div class="actions"><button class="btn btn-gold">Start reconciliation</button></div></form></div>` : ''}
      <div class="card">${table(['Account', 'Statement date', '#Statement balance', 'Status', ''], list.map((r) => `<tr><td>${esc(r.account_name)}</td><td>${fdate(r.sdate)}</td><td class="num">${num(r.statement_balance)}</td><td>${r.status === 'open' ? pill('In progress', 'warn') : pill('Finished', 'ok')}</td><td class="right"><a class="btn btn-sm" href="#rec/${r.id}">${r.status === 'open' ? 'Continue' : 'View'}</a></td></tr>`), 'No reconciliations yet.')}</div>`;
  };

  VIEWS.rec = async (id) => {
    const r = await GET(`/finance/reconciliations/${id}`);
    const open = r.status === 'open' && CAN['accounts.journal'];
    return `<div class="page-head"><div><p class="sub"><a href="#bankrec">← Bank reconciliation</a></p><h1 class="page">${esc(r.account_name)}</h1><p class="sub">Statement ${fdate(r.sdate)}: ${ugx(r.statement_balance)}</p></div></div>
      <div class="grid g3 mb"><div class="card kpi"><span>Cleared balance</span><b>${num(r.cleared_balance)}</b><small>previously cleared ${num(r.opening_cleared)}</small></div><div class="card kpi"><span>Statement balance</span><b>${num(r.statement_balance)}</b><small>UGX</small></div><div class="card kpi"><span>Difference</span><b class="${r.difference ? 'err' : ''}">${num(r.difference)}</b><small>${r.difference ? 'tick items until this is zero' : 'balanced'}</small></div></div>
      <div class="card">${table(['', 'Date', 'Description', '#Money in', '#Money out'], r.items.map((i) => `<tr><td>${open ? `<input type="checkbox" data-action="rec-tick" data-rec="${r.id}" data-line="${i.id}" ${i.cleared ? 'checked' : ''} aria-label="Cleared">` : i.cleared ? '✓' : ''}</td><td class="nowrap">${fdate(i.date)}</td><td>${esc(i.description)}</td><td class="num">${i.debit ? num(i.debit) : ''}</td><td class="num">${i.credit ? num(i.credit) : ''}</td></tr>`), 'Nothing to reconcile up to this date.')}
      ${open ? `<div class="actions mt"><button class="btn btn-gold" data-action="rec-finish" data-id="${r.id}" ${r.difference ? 'disabled' : ''}>Finish reconciliation</button></div><p class="small muted">Bank charges or interest on the statement but not in the books? Record them under Expenses &amp; transfers first.</p>` : ''}</div>`;
  };

  VIEWS.chart = async () => {
    const list = await accts(true);
    const lock = SETTINGS.books_locked_until ? String(SETTINGS.books_locked_until).slice(0, 10) : '';
    return `<div class="page-head"><div><h1 class="page">Chart of accounts</h1><p class="sub">Accounts marked “system” are used automatically and cannot be removed.</p></div><div class="row"><button class="btn btn-ghost" data-action="journal">Manual journal</button><button class="btn btn-gold" data-action="account-edit">+ Account</button></div></div>
      <div class="card mb"><form class="row" data-form="lock"><b>Books closed up to</b><input class="search" type="date" name="until" value="${lock}" max="${addDays(SETTINGS.business_date, -1)}" aria-label="Books closed up to"><button class="btn btn-ghost">Save</button><span class="small muted">Nothing can be posted on or before this date. Only an administrator can reopen a closed date.</span></form></div>
      <div class="card">${table(['Code', 'Account', 'Type', '#Balance', '', ''], list.map((a) => `<tr class="${a.active ? '' : 'void'}"><td>${esc(a.code)}</td><td><b>${esc(a.name)}</b>${a.is_cash ? ' ' + pill('cash/bank', 'info') : ''}</td><td>${esc(a.type)}</td><td class="num">${num(['asset', 'expense'].includes(a.type) ? a.balance : -a.balance)}</td><td>${a.system ? pill('system') : ''}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="account-edit" data-code="${esc(a.code)}">Edit</button></td></tr>`))}</div>`;
  };


  /* ================= PEOPLE (HR & PAYROLL) ================= */
  let HRS = null;
  const hrSetup = async () => (HRS || (HRS = await GET('/hr/setup')));
  const LEAVE_ST = { pending: ['Waiting approval', 'warn'], approved: ['Approved', 'ok'], rejected: ['Rejected', 'bad'], cancelled: ['Cancelled', ''] };
  const PAY_ST = { draft: ['Draft', 'warn'], approved: ['Approved', 'info'], posted: ['Posted', 'ok'], paid: ['Paid', 'ok'] };
  const ATT_ST = { present: ['Present', 'ok'], late: ['Late', 'warn'], absent: ['Absent', 'bad'], leave: ['On leave', 'info'], off: ['Day off', ''], expected: ['Expected', ''], 'not rostered': ['Not rostered', ''] };
  const fmonth = (p) => new Date(p + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const empName = (e) => `${e.first_name} ${e.last_name}`;
  const deptFilter = (key, depts) => `<select class="search" data-action="dept-filter" data-key="${key}" aria-label="Department">${opts([['', 'All departments'], ...depts.map((d) => [d, d])], ui.q[key] || '')}</select>`;
  const weekStart = (d) => { const t = new Date(d + 'T00:00:00Z'); const dow = (t.getUTCDay() + 6) % 7; return addDays(d, -dow); };

  VIEWS.myhr = async () => {
    const [me, setup] = await Promise.all([GET('/hr/me'), hrSetup()]);
    if (!me.linked) return `<div class="page-head"><div><h1 class="page">My HR</h1></div></div><div class="card"><p>Your sign-in is not linked to an employee record yet. Ask HR to link it so you can see your shifts, leave and payslips here.</p></div>`;
    const sh = (id) => setup.shifts.find((x) => x.id === id);
    const att = me.attendance;
    return `<div class="page-head"><div><h1 class="page">Hello, ${esc(me.employee.first_name)}</h1><p class="sub">${esc(me.employee.job_title)} · ${esc(me.employee.department)} · ${esc(me.employee.emp_no)}</p></div></div>
      <div class="grid g3">
        <div class="card kpi"><span>Today</span><b>${att?.clock_out ? 'Signed out' : att?.clock_in ? 'Signed in' : 'Not signed in'}</b><small>${att?.clock_in ? `in ${att.clock_in}` : ''}${att?.clock_out ? ` · out ${att.clock_out}` : ''}</small>
          <div class="row mt">${!att?.clock_in ? '<button class="btn btn-gold" data-action="clock" data-a="in">Sign in</button>' : !att.clock_out ? '<button class="btn" data-action="clock" data-a="out">Sign out</button>' : ''}</div></div>
        <div class="card kpi"><span>Annual leave left (${me.leave_balance.year})</span><b>${me.leave_balance.remaining}</b><small>of ${me.leave_balance.entitlement} days · ${me.leave_balance.pending} waiting approval</small><div class="row mt"><button class="btn btn-ghost" data-action="my-leave">Request leave</button></div></div>
        <div class="card kpi"><span>Latest payslip</span><b>${me.payslips[0] ? num(me.payslips[0].net) : '–'}</b><small>${me.payslips[0] ? 'UGX net, ' + fmonth(me.payslips[0].period) : 'none yet'}</small>${me.payslips[0] ? `<div class="row mt"><a class="btn btn-ghost" href="#payslip/${me.payslips[0].id}">View</a></div>` : ''}</div>
      </div>
      <div class="card mt"><h2 class="sec">My shifts this week</h2>${table(me.week.map((d) => fdate(d.date)), [`<tr>${me.week.map((d) => `<td>${d.leave ? pill('Leave', 'info') : d.shift_id === null ? 'Off' : d.shift_id ? `<b>${esc(sh(d.shift_id)?.name || '')}</b><br><span class="small muted">${sh(d.shift_id)?.start_time}–${sh(d.shift_id)?.end_time}</span>` : '<span class="muted">–</span>'}</td>`).join('')}</tr>`])}</div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">My leave</h2>${table(['Type', 'Dates', '#Days', 'Status', ''], me.leave.map((l) => `<tr><td>${esc(l.type_name)}</td><td>${fdate(l.f)} → ${fdate(l.t)}</td><td class="num">${l.days}</td><td>${pill(...LEAVE_ST[l.status])}</td><td class="right">${l.status === 'pending' ? `<button class="btn btn-sm btn-ghost" data-action="leave-cancel" data-id="${l.id}">Cancel</button>` : ''}</td></tr>`), 'No leave yet.')}</div>
        <div class="card"><h2 class="sec">My payslips</h2>${table(['Month', '#Net pay', ''], me.payslips.map((p) => `<tr><td>${fmonth(p.period)}</td><td class="num">${num(p.net)}</td><td class="right"><a class="btn btn-sm btn-ghost" href="#payslip/${p.id}">View</a></td></tr>`), 'No payslips yet.')}</div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">My appraisals</h2>${table(['Date', 'Period', '#Score', ''], (me.appraisals || []).map((a) => `<tr><td>${fdate(a.d)}</td><td>${esc(a.period)}</td><td class="num">${a.overall ?? '–'}/5</td><td class="right">${a.status === 'shared' ? `<button class="btn btn-sm btn-gold" data-action="my-appraisal" data-id="${a.id}">Read & sign</button>` : `<button class="btn btn-sm btn-ghost" data-action="my-appraisal" data-id="${a.id}">View</button>`}</td></tr>`), 'None yet.')}</div>
        <div class="card"><h2 class="sec">My loans & advances</h2>${table(['Date', '#Amount', '#Still owed', '#Per month'], (me.loans || []).map((l) => `<tr><td>${fdate(l.d)} ${l.kind === 'loan' ? pill('Loan', 'info') : ''}</td><td class="num">${num(l.amount)}</td><td class="num">${num(l.amount - l.recovered)}</td><td class="num">${num(l.monthly_recovery)}</td></tr>`), 'Nothing owed.')}</div></div>`;
  };

  VIEWS.payslip = async (id) => {
    const [run, emp] = String(id).split('-');
    const p = await GET(`/hr/payslip/${run}${emp ? '?employee_id=' + emp : ''}`);
    const row = (l, v, neg) => v ? `<tr><td>${l}</td><td class="num">${neg ? '(' + num(v) + ')' : num(v)}</td></tr>` : '';
    return `<div class="page-head no-print"><div><p class="sub"><a href="${emp ? '#payrun/' + run : '#myhr'}">← Back</a></p><h1 class="page">Payslip</h1></div><button class="btn btn-ghost" data-action="print">Print / PDF</button></div>
      <div class="card payslip"><div class="inv-head"><div><h2>${esc(SETTINGS.property_name)}</h2><p class="muted">Payslip · ${fmonth(p.period)}${p.status === 'draft' || p.status === 'approved' ? ' · <b class="err">DRAFT</b>' : ''}</p></div>
        <dl class="kv"><dt>Employee</dt><dd>${esc(empName(p))} (${esc(p.emp_no)})</dd><dt>Job</dt><dd>${esc(p.job_title)}, ${esc(p.department)}</dd><dt>TIN</dt><dd>${esc(p.tin || '–')}</dd><dt>NSSF no.</dt><dd>${esc(p.nssf_no || '–')}</dd><dt>Paid by</dt><dd>${p.pay_method === 'bank' ? `${esc(p.bank_name || 'Bank')} ${esc(p.bank_account || '')}` : p.pay_method === 'mobile_money' ? `Mobile money ${esc(p.momo_number || '')}` : 'Cash'}</dd></dl></div>
        <div class="grid g2"><div>${table(['Earnings', '#UGX'], [row(`Basic salary (${p.days_worked - p.unpaid_days} of ${p.days_in_month} days)`, p.basic), row('Allowances', p.allowances), row(`Overtime (${p.overtime_hours} h)`, p.overtime), row('Service charge', p.service_charge), row('Other additions', p.other_additions), `<tr class="total"><td>Gross pay</td><td class="num">${num(p.gross)}</td></tr>`])}</div>
          <div>${table(['Deductions', '#UGX'], [row('PAYE', p.paye), row('NSSF (5%)', p.nssf_employee), row('Local Service Tax', p.lst), row('Loan / advance recovery', p.advance_recovery), row('Other deductions', p.other_deductions), `<tr class="total"><td>Total deductions</td><td class="num">${num(p.paye + p.nssf_employee + (p.lst || 0) + p.advance_recovery + p.other_deductions)}</td></tr>`])}</div></div>
        <div class="net-pay"><span>Net pay</span><b>${ugx(p.net)}</b></div><p class="small muted">Employer NSSF contribution (10%): ${ugx(p.nssf_employer)}. ${p.note ? esc(p.note) : ''}</p></div>`;
  };

  VIEWS.employees = async () => {
    const st = cur('emp', 'active');
    if (st === 'cases' || st === 'appraisals' || st === 'alerts') return hrExtraTab(st);
    const [list, setup] = await Promise.all([GET(`/hr/employees?status=${st === 'all' ? 'all' : st}`), hrSetup()]);
    const d = ui.q.empDept || '';
    const shown = list.filter((e) => !d || e.department === d);
    return `<div class="page-head"><div><h1 class="page">Employees</h1><p class="sub">${shown.length} shown · monthly basic pay ${ugx(shown.filter((e) => e.status === 'active').reduce((a, e) => a + Number(e.basic_salary || 0), 0))}</p></div>
      <div class="row">${deptFilter('empDept', setup.departments)}${CAN['hr.manage'] ? '<button class="btn btn-gold" data-action="emp-edit">+ Employee</button>' : ''}</div></div>
      ${empTabs()}
      <div class="card">${table(['Employee', 'Department', 'Job', 'Type', 'Started', '#Basic pay', 'Sign-in', ''], shown.map((e) => `<tr><td><a href="#employee/${e.id}"><b>${esc(empName(e))}</b></a><br><span class="small muted">${esc(e.emp_no)}${e.status === 'left' ? ' · left ' + fdate(String(e.end_date).slice(0, 10)) : ''}</span></td><td>${esc(e.department)}</td><td>${esc(e.job_title)}</td><td>${esc(e.employment_type)}</td><td>${fdate(String(e.start_date).slice(0, 10))}</td><td class="num">${num(e.basic_salary)}</td><td>${e.username ? esc(e.username) : '<span class="muted">–</span>'}</td><td class="right"><a class="btn btn-sm btn-ghost" href="#employee/${e.id}">Open</a></td></tr>`), 'No employees.')}</div>`;
  };

  VIEWS.employee = async (id) => {
    const d = await GET(`/hr/employees/${id}`);
    const e = d.employee, m = CAN['hr.manage'];
    const kv = (pairs) => `<dl class="kv">${pairs.filter(([, v]) => v !== undefined).map(([k, v]) => `<dt>${k}</dt><dd>${v === null || v === '' ? '–' : v}</dd>`).join('')}</dl>`;
    return `<div class="page-head"><div><p class="sub"><a href="#employees">← Employees</a></p><h1 class="page">${esc(empName(e))}</h1><p class="sub">${esc(e.emp_no)} · ${esc(e.job_title)}, ${esc(e.department)} · ${e.status === 'left' ? pill('Left ' + fdate(String(e.end_date).slice(0, 10))) : pill('Current', 'ok')}</p></div>
      ${m && e.status === 'active' ? `<div class="row"><button class="btn btn-ghost" data-action="emp-edit" data-id="${e.id}">Edit</button><button class="btn btn-ghost" data-action="hr-leave" data-id="${e.id}">Record leave</button><button class="btn btn-ghost" data-action="hr-case" data-emp="${e.id}">Disciplinary record</button><button class="btn btn-ghost" data-action="hr-appraisal" data-emp="${e.id}">Appraisal</button><button class="btn btn-bad" data-action="emp-leave" data-id="${e.id}">Leaving the company</button></div>` : ''}</div>
      <div class="grid g3"><div class="card"><h2 class="sec">Personal</h2>${kv([['Gender', esc(e.gender || '')], ['Date of birth', e.date_of_birth ? fdate(String(e.date_of_birth).slice(0, 10)) : ''], ['Phone', esc(e.phone || '')], ['Email', esc(e.email || '')], ['NIN', esc(e.nin || '')], ['TIN', esc(e.tin || '')], ['NSSF no.', esc(e.nssf_no || '')], ['Sign-in', esc(e.username || '')]])}</div>
        <div class="card"><h2 class="sec">Employment & pay</h2>${kv([['Type', esc(e.employment_type)], ['Started', fdate(String(e.start_date).slice(0, 10))], ['Basic (month)', ugx(e.basic_salary)], ['Housing', num(e.housing_allowance)], ['Transport', num(e.transport_allowance)], ['Other allowance', num(e.other_allowance)], ['Paid by', e.pay_method === 'bank' ? `${esc(e.bank_name || 'Bank')} ${esc(e.bank_account || '')}` : e.pay_method === 'mobile_money' ? `Mobile money ${esc(e.momo_number || '')}` : 'Cash'], ['Leaving reason', e.leaving_reason ? esc(e.leaving_reason) : undefined]])}</div>
        <div class="card kpi"><span>Annual leave ${d.leave_balance.year}</span><b>${d.leave_balance.remaining}</b><small>left of ${d.leave_balance.entitlement} · ${d.leave_balance.taken} taken · ${d.leave_balance.pending} pending</small></div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">Leave</h2>${table(['Type', 'Dates', '#Days', 'Status'], d.leave.map((l) => `<tr><td>${esc(l.type_name)}</td><td>${fdate(l.f)} → ${fdate(l.t)}</td><td class="num">${l.days}</td><td>${pill(...LEAVE_ST[l.status])}</td></tr>`), 'None.')}</div>
        <div class="card"><h2 class="sec">Payslips</h2>${table(['Month', '#Gross', '#Net', ''], d.payslips.map((p) => `<tr><td>${fmonth(p.period)}</td><td class="num">${num(p.gross)}</td><td class="num">${num(p.net)}</td><td class="right"><a class="btn btn-sm btn-ghost" href="#payslip/${p.id}-${e.id}">View</a></td></tr>`), 'None yet.')}
        <h2 class="sec mt">Loans & advances</h2>${table(['Date', '#Amount', '#Recovered', '#Per month'], d.advances.map((a) => `<tr><td>${fdate(a.d)} ${a.kind === 'loan' ? pill('Loan', 'info') : ''}</td><td class="num">${num(a.amount)}</td><td class="num">${num(a.recovered)}</td><td class="num">${num(a.monthly_recovery)}</td></tr>`), 'None.')}</div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">Contract & contacts</h2>${kv([['Probation ends', e.probation_end ? fdate(String(e.probation_end).slice(0, 10)) : ''], ['Contract ends', e.contract_end ? fdate(String(e.contract_end).slice(0, 10)) : ''], ['ID / passport expires', e.id_expiry ? fdate(String(e.id_expiry).slice(0, 10)) : ''], ['Address', esc(e.address || '')], ['Marital status', esc(e.marital_status || '')], ['Next of kin', esc([e.next_of_kin_name, e.next_of_kin_relation && `(${e.next_of_kin_relation})`, e.next_of_kin_phone].filter(Boolean).join(' '))], ['Emergency contact', esc([e.emergency_name, e.emergency_phone].filter(Boolean).join(' '))], ['Leave carried forward', `${e.leave_carry_forward || 0} day(s)`], ['Service charge', e.service_charge_share ? 'Shares' : 'Does not share'], ['Local Service Tax', e.lst_exempt ? 'Exempt' : 'Deducted Jul–Oct']])}</div>
        <div class="card"><div class="row between"><h2 class="sec">Documents</h2>${m ? `<button class="btn btn-sm btn-ghost" data-action="hr-doc" data-emp="${e.id}">+ Upload</button>` : ''}</div>${table(['Document', 'Kind', 'Expires', ''], (d.documents || []).map((x) => `<tr><td><a href="/api/hr/documents/${x.id}" target="_blank" rel="noopener">${esc(x.title)}</a><br><span class="small muted">${esc(x.filename)} · ${Math.ceil(x.size / 1024)} KB</span></td><td>${esc(DOCK_L[x.kind] || x.kind)}</td><td>${x.expires_on ? fdate(x.expires_on) : ''}</td><td class="right">${m ? `<button class="btn btn-sm btn-ghost" data-action="hr-doc-del" data-id="${x.id}">Remove</button>` : ''}</td></tr>`), 'No documents yet: ID, CV, contract…')}</div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">Disciplinary record</h2>${table(['Date', 'Type', 'Subject', 'Status', ''], (d.cases || []).map((c) => `<tr><td>${fdate(c.d)}</td><td>${esc(CASE_L[c.kind] || c.kind)}</td><td>${esc(c.subject)}${c.action_taken ? `<br><span class="small muted">${esc(c.action_taken)}</span>` : ''}${c.exp ? `<br><span class="small muted">counts until ${fdate(c.exp)}</span>` : ''}</td><td>${c.status === 'open' ? pill('Open', 'warn') : pill('Closed')}</td><td class="right">${m ? `<button class="btn btn-sm btn-ghost" data-action="hr-case" data-id="${c.id}" data-emp="${e.id}">Edit</button>` : ''}</td></tr>`), 'Clean record.')}</div>
        <div class="card"><h2 class="sec">Appraisals</h2>${table(['Date', 'Period', '#Score', 'Status', ''], (d.appraisals || []).map((a) => `<tr><td>${fdate(a.d)}</td><td>${esc(a.period)}<br><span class="small muted">${esc(a.reviewer_name || '')}</span></td><td class="num">${a.overall ?? '–'}/5</td><td>${pill(...APR_ST[a.status])}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="hr-appraisal" data-id="${a.id}" data-emp="${e.id}">${a.status === 'acknowledged' ? 'View' : 'Open'}</button></td></tr>`), 'No appraisals yet.')}</div></div>
      ${e.notes ? `<p class="note mt">${esc(e.notes)}</p>` : ''}`;
  };

  VIEWS.roster = async () => {
    const from = ui.q.rosterFrom || weekStart(SETTINGS.business_date);
    const setup = await hrSetup();
    const d = ui.q.rosterDept || '';
    const wk = await GET(`/hr/roster?from=${from}${d ? '&department=' + encodeURIComponent(d) : ''}`);
    const edit = CAN['roster.manage'];
    const shiftOpts = (v) => opts([['', '–'], ['off', 'Off'], ...setup.shifts.filter((x) => x.active).map((x) => [x.id, `${x.code} ${x.start_time}`])], v === null ? 'off' : v ?? '');
    return `<div class="page-head"><div><h1 class="page">Rosters</h1><p class="sub">Week of ${fdateLong(wk.from)}. ${setup.shifts.map((x) => `<b>${esc(x.code)}</b> ${esc(x.name)} ${x.start_time}–${x.end_time}`).join(' · ')}</p></div>
      <div class="row">${deptFilter('rosterDept', setup.departments)}<button class="btn btn-ghost" data-action="roster-week" data-d="-7">← Previous</button><button class="btn btn-ghost" data-action="roster-week" data-d="7">Next →</button>${edit ? `<button class="btn btn-ghost" data-action="roster-copy" data-from="${wk.from}">Copy last week</button>` : ''}</div></div>
      <form class="card roster" data-form="roster">${table(['Employee', ...wk.days.map(fdate)], wk.employees.map((e) => `<tr><td><b>${esc(empName(e))}</b><br><span class="small muted">${esc(e.department)}</span></td>${e.days.map((x) => `<td>${x.leave ? pill('Leave', 'info') : edit ? `<select name="r_${e.id}_${x.date}" aria-label="${esc(e.first_name)} ${x.date}">${shiftOpts(x.shift_id)}</select>` : x.shift_id === null ? 'Off' : esc(setup.shifts.find((s) => s.id === x.shift_id)?.code || '–')}</td>`).join('')}</tr>`), 'No employees in this department.')}
      ${edit && wk.employees.length ? '<div class="actions mt"><button class="btn btn-gold">Save roster</button></div>' : ''}</form>`;
  };

  VIEWS.attendance = async () => {
    if (cur('att', 'day') === 'month') return attendanceMonthView();
    const date = ui.q.attDate || SETTINGS.business_date;
    const setup = await hrSetup();
    const d = ui.q.attDept || '';
    const rows = await GET(`/hr/attendance?date=${date}${d ? '&department=' + encodeURIComponent(d) : ''}`);
    const count = (k) => rows.filter((r) => r.status === k).length;
    return `<div class="page-head"><div><h1 class="page">Attendance</h1><p class="sub">${fdateLong(date)} · late = more than 10 minutes after the shift starts</p></div>
      <div class="row"><form class="row" data-form="att-date"><input class="search" type="date" name="date" value="${date}" aria-label="Date"><button class="btn btn-ghost">Show</button></form>${deptFilter('attDept', setup.departments)}</div></div>
      ${tabs('att', [['day', 'Day'], ['month', 'Month summary']], 'day')}
      <div class="grid g4 mb">${[['Present', count('present')], ['Late', count('late')], ['Absent', count('absent')], ['On leave', count('leave')]].map(([l, v]) => `<div class="card kpi"><span>${l}</span><b>${v}</b></div>`).join('')}</div>
      <div class="card">${table(['Employee', 'Shift', 'In', 'Out', '#Hours', 'Status', ''], rows.map((r) => `<tr><td><b>${esc(empName(r))}</b><br><span class="small muted">${esc(r.department)}</span></td><td>${r.shift_name ? `${esc(r.shift_name)} ${r.shift_start}` : r.status === 'off' ? 'Day off' : '–'}</td><td>${r.clock_in || ''}</td><td>${r.clock_out || ''}</td><td class="num">${r.hours ?? ''}</td><td>${pill(...ATT_ST[r.status])}${r.source === 'self' ? ' <span class="small muted">self</span>' : ''}</td>
        <td class="right">${CAN['attendance.record'] ? `<button class="btn btn-sm btn-ghost" data-action="att-edit" data-id="${r.id}" data-name="${esc(empName(r))}" data-date="${date}" data-in="${r.clock_in || ''}" data-out="${r.clock_out || ''}">Record</button>` : ''}</td></tr>`), 'Nobody employed on this date.')}</div>`;
  };

  VIEWS.leave = async () => {
    const v = cur('lv', 'pending');
    if (v === 'setup') return leaveSetupView();
    const list = await GET(`/hr/leave?view=${v}`);
    return `<div class="page-head"><div><h1 class="page">Leave</h1><p class="sub">Managers approve; nobody approves their own leave. Unpaid leave is deducted in payroll automatically.</p></div></div>
      ${tabs('lv', [['pending', 'Waiting approval'], ['upcoming', 'Approved & upcoming'], ['all', 'All'], ...(CAN['hr.manage'] ? [['setup', 'Leave types & public holidays']] : [])], 'pending')}
      <div class="card">${table(['Employee', 'Type', 'Dates', '#Days', 'Reason', 'Status', ''], list.map((l) => `<tr><td><a href="#employee/${l.employee_id}">${esc(empName(l))}</a><br><span class="small muted">${esc(l.department)}</span></td><td>${esc(l.type_name)}</td><td>${fdate(l.f)} → ${fdate(l.t)}</td><td class="num">${l.days}</td><td>${esc(l.reason || '')}${l.decision_note ? `<br><span class="small muted">${esc(l.decision_note)}</span>` : ''}</td><td>${pill(...LEAVE_ST[l.status])}${l.decided_by_name ? `<br><span class="small muted">${esc(l.decided_by_name)}</span>` : ''}</td>
        <td class="right nowrap">${l.status === 'pending' && CAN['hr.approve'] && (l.user_id !== ME.id || ME.role === 'admin') ? `<button class="btn btn-sm btn-ok" data-action="leave-decide" data-id="${l.id}" data-d="approved">Approve</button> <button class="btn btn-sm btn-bad" data-action="leave-decide" data-id="${l.id}" data-d="rejected">Reject</button>` : ''}${CAN['hr.manage'] && ['pending', 'approved'].includes(l.status) && l.f > SETTINGS.business_date ? ` <button class="btn btn-sm btn-ghost" data-action="leave-cancel" data-id="${l.id}">Cancel</button>` : ''}</td></tr>`), 'Nothing here.')}</div>`;
  };

  VIEWS.payroll = async () => {
    const t = cur('pr', 'runs');
    let body;
    if (t === 'runs') {
      const runs = await GET('/hr/payroll');
      body = `${CAN['payroll.manage'] ? `<form class="row mb" data-form="new-run"><input class="search" type="month" name="period" value="${SETTINGS.business_date.slice(0, 7)}" max="${SETTINGS.business_date.slice(0, 7)}" aria-label="Month"><input class="search" type="number" min="0" step="1000" name="service_charge" placeholder="Service charge to share (UGX)" aria-label="Service charge to share"><button class="btn btn-gold">Prepare payroll</button></form>` : ''}
        ${table(['Month', 'Status', '#Staff', '#Gross', '#Net pay', 'Prepared by', ''], runs.map((r) => `<tr><td><b>${fmonth(r.period)}</b></td><td>${pill(...PAY_ST[r.status])}</td><td class="num">${r.employees}</td><td class="num">${num(r.gross)}</td><td class="num">${num(r.net)}</td><td>${esc(r.created_by_name || '')}</td><td class="right"><a class="btn btn-sm" href="#payrun/${r.id}">Open</a></td></tr>`), 'No payrolls yet.')}`;
    } else {
      const [adv, emps] = await Promise.all([GET('/hr/advances'), GET('/hr/employees')]);
      body = `${CAN['payroll.manage'] ? `<div class="row between mb"><span class="muted">Loans and advances are recovered automatically from each payroll until repaid.</span><button class="btn btn-gold" data-action="advance" data-emps='${esc(JSON.stringify(emps.map((e) => [e.id, empName(e)])))}'>+ Loan or advance</button></div>` : ''}
        ${table(['Date', 'Employee', 'Reason', '#Amount', '#Per month', '#Recovered', '#Still owed'], adv.map((a) => `<tr><td>${fdate(a.d)} ${a.kind === 'loan' ? pill('Loan', 'info') : pill('Advance')}</td><td>${esc(empName(a))}</td><td>${esc(a.reason || '')}</td><td class="num">${num(a.amount)}</td><td class="num">${num(a.monthly_recovery)}</td><td class="num">${num(a.recovered)}</td><td class="num">${a.amount - a.recovered ? num(a.amount - a.recovered) : pill('Repaid', 'ok')}</td></tr>`), 'No advances.')}`;
    }
    return `<div class="page-head"><div><h1 class="page">Payroll</h1><p class="sub">Prepare → approve (someone else) → post to the accounts → pay. PAYE and NSSF are calculated automatically.</p></div></div>
      ${tabs('pr', [['runs', 'Monthly payroll'], ['advances', 'Loans & advances']], 'runs')}<div class="card">${body}</div>`;
  };

  VIEWS.payrun = async (id) => {
    const r = await GET(`/hr/payroll/${id}`);
    const t = cur('payrun', 'lines');
    const draft = r.status === 'draft' && CAN['payroll.manage'];
    const acts = [];
    if (draft) acts.push(`<button class="btn btn-ghost" data-action="run-act" data-id="${r.id}" data-a="refresh">Refresh from staff records</button>`);
    if (r.status === 'draft' && CAN['hr.approve'] && (r.created_by !== ME.id || ME.role === 'admin')) acts.push(`<button class="btn btn-gold" data-action="run-act" data-id="${r.id}" data-a="approve">Approve</button>`);
    if (r.status === 'approved' && (CAN['hr.approve'] || CAN['payroll.manage'])) acts.push(`<button class="btn btn-ghost" data-action="run-act" data-id="${r.id}" data-a="reopen">Back to draft</button>`);
    if (r.status === 'approved' && CAN['payroll.manage']) acts.push(`<button class="btn btn-gold" data-action="run-act" data-id="${r.id}" data-a="post">Post to accounts</button>`);
    if (r.status === 'posted' && CAN['payroll.manage']) acts.push(`<button class="btn btn-gold" data-action="run-pay" data-id="${r.id}">Mark salaries paid</button>`);
    if (['draft', 'approved'].includes(r.status) && CAN['payroll.manage']) acts.push(`<button class="btn btn-ghost" data-action="run-act" data-id="${r.id}" data-a="void">Delete</button>`);
    acts.push('<button class="btn btn-ghost" data-action="print">Print</button>');
    const T = r.totals;
    let body;
    if (t === 'lines') body = `${draft ? `<form class="row mb" data-form="svc-charge" data-run="${r.id}"><label class="row small">Service charge to share this month (UGX)<input class="search" type="number" min="0" step="1000" name="amount" value="${r.service_charge_pool || 0}"></label><button class="btn btn-sm btn-ghost">Share among staff</button><span class="small muted">Split by days paid among staff who share in it. Taxed like pay.</span></form>` : r.service_charge_pool ? `<p class="small muted">Service charge shared: ${ugx(r.service_charge_pool)}.</p>` : ''}` + table(['Employee', '#Days', '#Basic', '#Allow.', '#Overtime', '#Svc charge', '#Gross', '#NSSF 5%', '#PAYE', '#LST', '#Loans', '#Other ded.', '#Net', ''], r.lines.map((l) => `<tr><td><b>${esc(empName(l))}</b><br><span class="small muted">${esc(l.department)}${l.unpaid_days ? ` · ${l.unpaid_days} unpaid day(s)` : ''}</span></td><td class="num">${l.days_worked}/${l.days_in_month}</td><td class="num">${num(l.basic)}</td><td class="num">${num(l.allowances)}</td><td class="num">${l.overtime ? num(l.overtime) + `<br><span class="small muted">${l.overtime_hours} h</span>` : ''}${draft && l.ot_from_clock && l.ot_from_clock !== l.overtime_hours ? `<br><button class="link small" data-action="ot-use" data-run="${r.id}" data-emp="${l.employee_id}" data-h="${l.ot_from_clock}" title="Hours beyond rostered shifts, from clock-ins">use ${l.ot_from_clock} h clocked</button>` : ''}</td><td class="num">${l.service_charge ? num(l.service_charge) : ''}</td><td class="num">${num(l.gross)}</td><td class="num">${num(l.nssf_employee)}</td><td class="num">${num(l.paye)}</td><td class="num">${l.lst ? num(l.lst) : ''}</td><td class="num">${l.advance_recovery ? num(l.advance_recovery) : ''}</td><td class="num">${l.other_deductions ? num(l.other_deductions) : ''}${l.other_additions ? `<br><span class="small muted">+${num(l.other_additions)} added</span>` : ''}</td><td class="num"><b>${num(l.net)}</b></td>
        <td class="right nowrap">${draft ? `<button class="btn btn-sm btn-ghost" data-action="line-edit" data-run="${r.id}" data-emp="${l.employee_id}" data-name="${esc(empName(l))}" data-ot="${l.overtime_hours}" data-add="${l.other_additions}" data-ded="${l.other_deductions}" data-note="${esc(l.note || '')}">Adjust</button>` : ''} <a class="btn btn-sm btn-ghost" href="#payslip/${r.id}-${l.employee_id}">Slip</a></td></tr>`).concat([`<tr class="total"><td>Totals (${T.employees})</td><td></td><td></td><td></td><td></td><td class="num">${num(T.service_charge)}</td><td class="num">${num(T.gross)}</td><td class="num">${num(T.nssf_employee)}</td><td class="num">${num(T.paye)}</td><td class="num">${num(T.lst)}</td><td class="num">${num(T.advance_recovery)}</td><td class="num">${num(T.other_deductions)}</td><td class="num">${num(T.net)}</td><td></td></tr>`]));
    else if (t === 'paye') body = `<p class="small muted">PAYE schedule for the URA return.</p>${table(['Employee', 'TIN', '#Gross pay', '#PAYE'], r.lines.map((l) => `<tr><td>${esc(empName(l))}</td><td>${esc(l.tin || '–')}</td><td class="num">${num(l.gross)}</td><td class="num">${num(l.paye)}</td></tr>`).concat([`<tr class="total"><td colspan="2">Total</td><td class="num">${num(T.gross)}</td><td class="num">${num(T.paye)}</td></tr>`]))}`;
    else if (t === 'nssf') body = `<p class="small muted">NSSF schedule: 5% employee + 10% employer.</p>${table(['Employee', 'NSSF no.', '#Gross pay', '#Employee 5%', '#Employer 10%', '#Total'], r.lines.map((l) => `<tr><td>${esc(empName(l))}</td><td>${esc(l.nssf_no || '–')}</td><td class="num">${num(l.gross)}</td><td class="num">${num(l.nssf_employee)}</td><td class="num">${num(l.nssf_employer)}</td><td class="num">${num(l.nssf_employee + l.nssf_employer)}</td></tr>`).concat([`<tr class="total"><td colspan="3">Total</td><td class="num">${num(T.nssf_employee)}</td><td class="num">${num(T.nssf_employer)}</td><td class="num">${num(T.nssf_employee + T.nssf_employer)}</td></tr>`]))}`;
    else if (t === 'lst') body = `<p class="small muted">Local Service Tax for the local authority (KCCA in Kampala): a quarter of each person's yearly LST in July, August, September and October.</p>${table(['Employee', 'NIN', '#Gross pay', '#LST this month'], r.lines.filter((l) => l.lst).map((l) => `<tr><td>${esc(empName(l))}</td><td>${esc(l.nin || '–')}</td><td class="num">${num(l.gross)}</td><td class="num">${num(l.lst)}</td></tr>`).concat([`<tr class="total"><td colspan="3">Total</td><td class="num">${num(T.lst)}</td></tr>`]), 'No LST this month (only July to October).')}`;
    else if (t === 'bank') body = `<p class="small muted">Payment list for the bank and mobile money. <a class="btn btn-sm btn-ghost" href="/api/hr/payroll/${r.id}/file?method=bank" download>Bank file (CSV)</a> <a class="btn btn-sm btn-ghost" href="/api/hr/payroll/${r.id}/file?method=mobile_money" download>Mobile money file (CSV)</a></p>${table(['Employee', 'Method', 'Bank / number', '#Net pay'], r.lines.map((l) => `<tr><td>${esc(empName(l))}</td><td>${{ bank: 'Bank', mobile_money: 'Mobile money', cash: 'Cash' }[l.pay_method]}</td><td>${l.pay_method === 'bank' ? `${esc(l.bank_name || '')} ${esc(l.bank_account || '')}` : esc(l.momo_number || '')}</td><td class="num">${num(l.net)}</td></tr>`).concat([`<tr class="total"><td colspan="3">Total</td><td class="num">${num(T.net)}</td></tr>`]))}`;
    else body = table(['Department', '#Staff', '#Gross pay', '#Cost incl. employer NSSF'], r.departments.map((x) => `<tr><td>${esc(x.department)}</td><td class="num">${x.employees}</td><td class="num">${num(x.gross)}</td><td class="num">${num(x.employer_cost)}</td></tr>`));
    return `<div class="page-head"><div><p class="sub"><a href="#payroll">← Payroll</a></p><h1 class="page">Payroll ${fmonth(r.period)}</h1><p class="sub">${pill(...PAY_ST[r.status])} · prepared by ${esc(r.created_by_name || '')}${r.approved_by_name ? ' · approved by ' + esc(r.approved_by_name) : ''}${r.posted_by_name ? ' · posted by ' + esc(r.posted_by_name) : ''}</p></div><div class="row no-print">${acts.join('')}</div></div>
      <div class="grid g4 mb">${[['Gross pay', T.gross], ['PAYE to URA', T.paye], ['NSSF (15%)', T.nssf_employee + T.nssf_employer], ['Net pay to staff', T.net]].map(([l, v]) => `<div class="card kpi"><span>${l}</span><b>${num(v)}</b><small>UGX</small></div>`).join('')}</div>
      ${tabs('payrun', [['lines', 'Payroll'], ['paye', 'PAYE schedule'], ['nssf', 'NSSF schedule'], ['lst', 'LST schedule'], ['bank', 'Payment list'], ['dept', 'By department']], 'lines')}<div class="card">${body}</div>
      <p class="small muted">PAYE uses the Uganda monthly resident bands, NSSF 5% + 10% of gross, and Local Service Tax by monthly pay (a quarter a month, July to October). Confirm current rates with URA, NSSF and your local authority.</p>`;
  };

  /* ---------- forms & actions ---------- */
  async function checkInForm(id) {
    const [f, ro] = await Promise.all([GET(`/reservations/${id}`), GET(`/reservations/${id}/rooms`)]);
    const r = f.reservation;
    const free = ro.rooms.filter((x) => (x.free || x.current) && x.hk_status !== 'out_of_order');
    const sameType = free.filter((x) => x.same_type), others = free.filter((x) => !x.same_type);
    const label = (x) => `${x.number} · ${x.type_name}${x.current ? ' (held for this booking)' : ''}${x.hk_status === 'dirty' ? ' (not cleaned)' : ''}`;
    const best = free.find((x) => x.current) || sameType.find((x) => x.hk_status === 'clean') || sameType[0] || free[0];
    modal(`Check in · ${guestName(r)}`, `<form class="form" data-form="check-in">
      <dl class="kv"><dt>Stay</dt><dd>${fdate(r.arrival)} → ${fdate(r.departure)}</dd><dt>Booked</dt><dd>${esc(r.room_type_name)} · ${ugx(r.rate)}/night</dd></dl>
      <label>Room<select name="room_id" required>${sameType.length ? `<optgroup label="${esc(r.room_type_name)}">${opts(sameType.map((x) => [x.id, label(x)]), best?.id)}</optgroup>` : ''}${others.length ? `<optgroup label="Other types (upgrade/move)">${opts(others.map((x) => [x.id, label(x)]), best?.id)}</optgroup>` : ''}</select></label>
      ${registrationFields(r)}
      <label class="row"><input type="checkbox" name="allow_dirty" value="1"> Allow a room that has not been cleaned yet</label>
      <div class="actions">${cancelBtn}<button class="btn btn-gold" ${free.length ? '' : 'disabled'}>Check in</button></div></form>`,
      async (v) => { const res = await POST(`/reservations/${id}/check-in`, { room_id: Number(v.room_id), allow_dirty: !!v.allow_dirty, ...regBody(v) }); return `Checked in to room ${esc(res.room)}.`; });
  }

  /* ---------- Phase 7: amenities, events, maintenance, assets ---------- */
  const AM_CAT = { spa: 'Spa', transport: 'Transport', tour: 'Tours', laundry: 'Laundry', leisure: 'Leisure', other: 'Other' };
  const AB_ST = { booked: ['Booked', 'info'], completed: ['Done', 'ok'], cancelled: ['Cancelled', ''], no_show: ['No-show', 'bad'] };
  const SETTLE = { room: 'Charged to room', cash: 'Cash', card: 'Card', mobile_money: 'Mobile money' };
  const EV_ST = { enquiry: ['Enquiry', ''], tentative: ['Tentative', 'warn'], confirmed: ['Confirmed', 'info'], completed: ['Completed', 'ok'], cancelled: ['Cancelled', 'bad'] };
  const EV_TYPE = { conference: 'Conference', meeting: 'Meeting', wedding: 'Wedding', party: 'Party', workshop: 'Workshop', other: 'Other' };
  const HIRE = { none: 'No room hire', half_day: 'Half day', full_day: 'Full day' };
  const BEO = [['kitchen', 'Kitchen'], ['service', 'Service / banqueting'], ['bar', 'Bar'], ['housekeeping', 'Housekeeping'], ['technical', 'Technical / AV'], ['front_office', 'Front office']];
  const WO_ST = { open: ['Open', 'info'], in_progress: ['In progress', 'warn'], on_hold: ['On hold', ''], done: ['Done', 'ok'], cancelled: ['Cancelled', ''] };
  const PRIO = { urgent: ['Urgent', 'bad'], high: ['High', 'warn'], normal: ['Normal', ''], low: ['Low', ''] };
  const AS_CAT = { building: 'Building', furniture: 'Furniture & fittings', equipment: 'Equipment', kitchen: 'Kitchen', vehicle: 'Vehicles', it: 'IT', other: 'Other' };
  const AS_ST = { in_use: ['In use', 'ok'], under_repair: ['Under repair', 'warn'], disposed: ['Disposed', ''] };
  const cashList = (list) => list.map((a) => [a.code, `${a.code} ${a.name}`]);

  VIEWS.amenities = async () => {
    const t = cur('am', 'day');
    const head = `<div class="page-head"><div><h1 class="page">Amenities &amp; services</h1><p class="sub">Spa, transfers, tours, laundry and passes. Charge to the guest's room or take payment on the spot.</p></div>
      <div class="row"><button class="btn btn-gold" data-action="am-book">+ Book a service</button></div></div>
      ${CAN['amenities.manage'] ? tabs('am', [['day', 'Bookings'], ['list', 'Price list']], 'day') : ''}`;
    if (t === 'list' && CAN['amenities.manage']) {
      const list = await GET('/ops/amenities?all=1'); ui.amList = list;
      return head + `<div class="card"><div class="row between"><h2 class="sec">Price list</h2><button class="btn btn-sm" data-action="am-edit">+ Add service</button></div>
        ${table(['Service', 'Category', '#Price (VAT incl.)', 'Duration', 'Status', ''], list.map((a) => `<tr><td>${esc(a.name)}${a.description ? `<br><span class="small muted">${esc(a.description)}</span>` : ''}</td><td>${AM_CAT[a.category]}</td><td class="num">${num(a.price)}</td><td>${a.duration_min ? `${a.duration_min} min` : ''}</td><td>${a.active ? pill('Active', 'ok') : pill('Hidden')}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="am-edit" data-id="${a.id}">Edit</button></td></tr>`))}</div>`;
    }
    const d = await GET(`/ops/amenity-bookings?date=${ui.q.amDate || SETTINGS.business_date}`);
    ui.amDay = d;
    return head + `<div class="card"><form class="form row" data-form="am-date"><label>Date<input type="date" name="date" value="${d.date}"></label><button class="btn btn-ghost">Show</button></form></div>
      <div class="grid g3 mt"><div class="card kpi"><span>Still to deliver</span><b>${num(d.totals.booked)}</b><small>UGX booked</small></div><div class="card kpi"><span>Sold</span><b>${num(d.totals.completed)}</b><small>UGX completed</small></div><div class="card kpi"><span>Charged to rooms</span><b>${num(d.totals.room)}</b><small>UGX on guest bills</small></div></div>
      <div class="card mt">${table(['Time', 'Service', 'Guest', 'Staff', '#Amount', 'Status', ''], d.bookings.map((b) => `<tr><td>${esc(b.time || 'Any time')}</td><td>${esc(b.amenity)}${b.qty > 1 ? ` × ${b.qty}` : ''}<br><span class="small muted">${esc(b.code)}</span></td>
        <td>${esc(b.guest_name)}${b.room ? `<br><span class="small muted">Room ${esc(b.room)}</span>` : ''}</td><td>${esc(b.staff || '')}</td><td class="num">${num(b.amount)}</td>
        <td>${pill(...AB_ST[b.status])}${b.settled_by ? `<br><span class="small muted">${SETTLE[b.settled_by]}</span>` : ''}</td>
        <td class="right nowrap">${b.status === 'booked' ? `<button class="btn btn-sm btn-ok" data-action="am-done" data-id="${b.id}">Done</button> <button class="btn btn-sm btn-ghost" data-action="am-close" data-id="${b.id}" data-s="no_show">No-show</button> <button class="btn btn-sm btn-ghost" data-action="am-close" data-id="${b.id}" data-s="cancelled">Cancel</button>` : ''}</td></tr>`), 'No services booked for this day.')}</div>`;
  };

  VIEWS.events = async () => {
    const t = cur('ev', 'calendar');
    const head = `<div class="page-head"><div><h1 class="page">Events &amp; banqueting</h1><p class="sub">Conferences, weddings and functions: quote, hold the room, take deposits, print the event order and bill.</p></div>
      <div class="row">${CAN['events.manage'] ? '<a class="btn btn-gold" href="#eventedit/new">+ New event</a>' : ''}</div></div>
      ${tabs('ev', [['calendar', 'Calendar'], ['upcoming', 'Upcoming'], ['enquiries', 'Enquiries & tentative'], ['due', 'To bill'], ['past', 'Past'], ['setup', 'Rooms & packages']], 'calendar')}`;
    if (t === 'calendar') return head + await eventCalendar();
    if (t === 'setup') {
      const s = await GET('/ops/events/setup'); ui.evSetup = s;
      const m = CAN['events.manage'];
      return head + `<div class="grid g2"><div class="card"><div class="row between"><h2 class="sec">Function rooms</h2>${m ? '<button class="btn btn-sm" data-action="fr-edit">+ Add</button>' : ''}</div>
        ${table(['Room', '#Capacity', '#Full day', '#Half day', ''], s.rooms.map((r) => `<tr><td>${esc(r.name)}${r.active ? '' : ' ' + pill('Hidden')}</td><td class="num">${r.capacity}</td><td class="num">${num(r.hire_full_day)}</td><td class="num">${num(r.hire_half_day)}</td><td class="right">${m ? `<button class="btn btn-sm btn-ghost" data-action="fr-edit" data-id="${r.id}">Edit</button>` : ''}</td></tr>`))}</div>
        <div class="card"><div class="row between"><h2 class="sec">Packages (per guest)</h2>${m ? '<button class="btn btn-sm" data-action="pk-edit">+ Add</button>' : ''}</div>
        ${table(['Package', '#Per guest', ''], s.packages.map((p) => `<tr><td>${esc(p.name)}${p.active ? '' : ' ' + pill('Hidden')}${p.includes ? `<br><span class="small muted">${esc(p.includes)}</span>` : ''}</td><td class="num">${num(p.per_person)}</td><td class="right">${m ? `<button class="btn btn-sm btn-ghost" data-action="pk-edit" data-id="${p.id}">Edit</button>` : ''}</td></tr>`))}</div></div>`;
    }
    const d = await GET(`/ops/events?filter=${t}`);
    return head + `<div class="card">${table(['Date', 'Event', 'Room', '#Guests', '#Total', '#Deposits', 'Status'], d.events.map((e) => `<tr><td class="nowrap">${fdate(e.d)}<br><span class="small muted">${esc(e.start)}–${esc(e.end)}</span></td>
      <td><a href="#event/${e.id}">${esc(e.title)}</a><br><span class="small muted">${esc(e.code)} · ${esc(e.company_name || e.contact_name)}</span></td><td>${esc(e.room_name)}</td><td class="num">${e.pax}</td><td class="num">${num(e.total)}</td><td class="num">${num(e.deposits)}</td><td>${pill(...EV_ST[e.status])}</td></tr>`), t === 'due' ? 'No confirmed events waiting to be billed.' : 'No events here.')}</div>`;
  };

  /* events calendar: function rooms down the side, the days of the month across; free cells start a booking */
  const calMonthStart = (d) => d.slice(0, 8) + '01';
  const addMonths = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n, 1); return t.toISOString().slice(0, 10); };
  const daysIn = (d) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();
  async function eventCalendar() {
    const from = ui.evMonth || calMonthStart(SETTINGS.business_date), n = daysIn(from);
    const c = await GET(`/ops/events/calendar?from=${from}&days=${n}`);
    const dates = Array.from({ length: n }, (_, i) => addDays(from, i));
    const byCell = new Map();
    for (const e of c.events) { const k = `${e.function_room_id}|${e.d}`; if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(e); }
    const m = CAN['events.manage'], today = String(c.business_date).slice(0, 10);
    const free = c.rooms.length * dates.filter((d) => d >= today).length - new Set(c.events.filter((e) => e.d >= today && e.status !== 'enquiry').map((e) => `${e.function_room_id}|${e.d}`)).size;
    const title = new Date(from + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const cell = (r, d) => {
      const list = byCell.get(`${r.id}|${d}`) || [];
      const wk = [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
      const past = d < today;
      const inner = list.map((e) => `<a class="cal-ev st-${e.status}" href="#event/${e.id}" title="${esc(`${e.title} · ${e.start}–${e.end} · ${e.pax} guests · ${EV_ST[e.status][0]}`)}"><b>${esc(e.start)}</b> ${esc(e.title)}</a>`).join('');
      const add = !list.some((e) => e.status !== 'enquiry') && !past && m ? `<button type="button" class="cal-add" data-action="ev-new-at" data-room="${r.id}" data-date="${d}" aria-label="Book ${esc(r.name)} on ${fdate(d)}">+</button>` : '';
      return `<td class="cal-cell ${wk ? 'wk' : ''} ${past ? 'past' : ''} ${d === today ? 'today' : ''} ${list.some((e) => e.status !== 'enquiry') ? 'busy' : 'free'}">${inner}${add}</td>`;
    };
    return `<div class="card"><div class="row between cal-nav"><div class="row"><button class="btn btn-sm btn-ghost" data-action="ev-month" data-m="-1" aria-label="Previous month">←</button><h2 class="sec m0">${esc(title)}</h2><button class="btn btn-sm btn-ghost" data-action="ev-month" data-m="1" aria-label="Next month">→</button><button class="btn btn-sm btn-ghost" data-action="ev-month" data-m="0">This month</button></div>
        <div class="cal-legend small"><span class="cal-ev st-confirmed">Confirmed</span><span class="cal-ev st-tentative">Tentative (held)</span><span class="cal-ev st-enquiry">Enquiry (not held)</span><span class="cal-ev st-completed">Completed</span><span class="muted">${free} room-days still free this month</span></div></div>
      <div class="cal-wrap"><table class="cal"><thead><tr><th class="cal-room">Room</th>${dates.map((d) => { const x = new Date(d + 'T00:00:00Z'); return `<th class="${d === today ? 'today' : ''} ${[0, 6].includes(x.getUTCDay()) ? 'wk' : ''}"><span>${x.toLocaleDateString('en-GB', { weekday: 'narrow', timeZone: 'UTC' })}</span>${x.getUTCDate()}</th>`; }).join('')}</tr></thead>
        <tbody>${c.rooms.map((r) => `<tr><th class="cal-room">${esc(r.name)}<span class="small muted">up to ${r.capacity}</span></th>${dates.map((d) => cell(r, d)).join('')}</tr>`).join('') || `<tr><td colspan="${n + 1}" class="muted">Add function rooms under “Rooms & packages”.</td></tr>`}</tbody></table></div>
      <p class="small muted">Tentative and confirmed events hold the room; enquiries do not. ${m ? 'Click + in a free day to start a booking for that room.' : ''}</p></div>`;
  }

  VIEWS.eventedit = async (id) => {
    const s = await GET('/ops/events/setup');
    const x = id && id !== 'new' ? await GET(`/ops/events/${id}`) : null;
    const pre = !x && ui.evPrefill ? ui.evPrefill : {}; ui.evPrefill = null;
    const e = x?.event || { event_type: 'conference', status: 'enquiry', d: pre.date || SETTINGS.business_date, start: '09:00', end: '17:00', hire_type: 'full_day', beo_notes: {}, function_room_id: pre.room ? Number(pre.room) : undefined };
    const extras = [...(x?.extras || []), {}, {}, {}].slice(0, Math.max(3, (x?.extras?.length || 0) + 1));
    return `<div class="page-head"><div><h1 class="page">${x ? `Edit ${esc(e.code)}` : 'New event'}</h1><p class="sub">The function room is held once the event is tentative or confirmed. Enquiries do not block the room.</p></div><a class="btn btn-ghost" href="${x ? `#event/${e.id}` : '#events'}">Back</a></div>
      <form class="form" data-form="event" data-id="${x ? e.id : ''}">
      <div class="card"><h2 class="sec">Booking</h2>
        <div class="two"><label>Event name<input name="title" value="${esc(e.title || '')}" required maxlength="150"></label><label>Type<select name="event_type">${opts(Object.entries(EV_TYPE), e.event_type)}</select></label></div>
        <div class="three"><label>Date<input type="date" name="event_date" value="${esc(e.d)}" required></label><label>Starts<input type="time" name="start_time" value="${esc(e.start)}" required></label><label>Ends<input type="time" name="end_time" value="${esc(e.end)}" required></label></div>
        <div class="three"><label>Function room<select name="function_room_id" required>${opts(s.rooms.filter((r) => r.active || r.id === e.function_room_id).map((r) => [r.id, `${r.name} (up to ${r.capacity})`]), e.function_room_id)}</select></label><label>Guests<input type="number" name="pax" min="1" value="${e.pax || ''}" required></label><label>Status<select name="status">${opts([['enquiry', 'Enquiry'], ['tentative', 'Tentative (hold room)'], ['confirmed', 'Confirmed']], e.status)}</select></label></div>
        <label>Set-up<input name="setup_style" value="${esc(e.setup_style || '')}" placeholder="Theatre, classroom, banquet rounds, U-shape, cocktail" maxlength="60"></label></div>
      <div class="card mt"><h2 class="sec">Client</h2>
        <div class="two"><label>Contact person<input name="contact_name" value="${esc(e.contact_name || '')}" required></label><label>Company account (to invoice)<select name="company_id"><option value="">Private client</option>${opts(s.companies.map((c) => [c.id, c.name]), e.company_id)}</select></label></div>
        <div class="two"><label>Phone<input name="contact_phone" value="${esc(e.contact_phone || '')}"></label><label>Email<input type="email" name="contact_email" value="${esc(e.contact_email || '')}"></label></div></div>
      <div class="card mt"><h2 class="sec">Price</h2>
        <div class="three"><label>Package<select name="package_id"><option value="">No package</option>${opts(s.packages.filter((p) => p.active || p.id === e.package_id).map((p) => [p.id, `${p.name} (${num(p.per_person)})`]), e.package_id)}</select></label>
        <label>Price per guest (UGX)<input type="number" name="per_person" min="0" value="${x ? e.per_person : ''}" placeholder="From the package"></label>
        <label>Room hire<select name="hire_type">${opts(Object.entries(HIRE), e.hire_type)}</select></label></div>
        <label>Room hire amount (UGX)<input type="number" name="room_hire" min="0" value="${x ? e.room_hire : ''}" placeholder="From the room's rate"></label>
        <p class="small muted">Extras (décor, equipment, printing). All prices include VAT.</p>
        ${extras.map((ex, i) => `<div class="three"><label>Extra<input name="xd_${i}" value="${esc(ex.description || '')}"></label><label>Qty<input type="number" min="1" name="xq_${i}" value="${ex.qty || 1}"></label><label>Price each<input type="number" min="0" name="xp_${i}" value="${ex.unit_price ?? ''}"></label></div>`).join('')}</div>
      <div class="card mt"><h2 class="sec">Event order: instructions by department</h2><div class="two">${BEO.map(([k, l]) => `<label>${l}<textarea name="beo_${k}" rows="3">${esc(e.beo_notes?.[k] || '')}</textarea></label>`).join('')}</div>
        <label>Internal notes<textarea name="notes" rows="2">${esc(e.notes || '')}</textarea></label>
        <div class="actions"><button class="btn btn-gold">Save event</button></div></div></form>`;
  };

  VIEWS.event = async (id) => {
    const { event: e, totals: t, extras, payments } = await GET(`/ops/events/${id}`);
    const open = ['enquiry', 'tentative', 'confirmed'].includes(e.status), m = CAN['events.manage'];
    const due = e.status === 'confirmed' && e.d <= SETTINGS.business_date;
    return `<div class="page-head"><div><h1 class="page">${esc(e.title)}</h1><p class="sub">${esc(e.code)} · ${fdateLong(e.d)} · ${esc(e.start)}–${esc(e.end)} · ${esc(e.room_name)} ${pill(...EV_ST[e.status])}</p></div>
      <div class="row"><a class="btn btn-ghost" href="#beo/${e.id}">Event order (BEO)</a>${open && m ? `<a class="btn btn-ghost" href="#eventedit/${e.id}">Edit</a><button class="btn" data-action="ev-pay" data-id="${e.id}" data-k="deposit">Take deposit</button>${t.deposits > 0 ? `<button class="btn btn-ghost" data-action="ev-pay" data-id="${e.id}" data-k="refund">Refund</button>` : ''}` : ''}
      ${due && m ? `<button class="btn btn-gold" data-action="ev-complete" data-id="${e.id}" data-bal="${t.balance}" data-co="${e.company_id || ''}">Complete &amp; bill</button>` : ''}${open && m ? `<button class="btn btn-bad" data-action="ev-cancel" data-id="${e.id}" data-dep="${t.deposits}">Cancel event</button>` : ''}</div></div>
      <div class="grid g4"><div class="card kpi"><span>Total</span><b>${num(t.total)}</b><small>UGX incl. VAT</small></div><div class="card kpi"><span>Deposits held</span><b>${num(t.deposits)}</b><small>UGX</small></div><div class="card kpi"><span>Balance</span><b>${num(t.balance)}</b><small>${e.invoice_number ? `Invoiced: ${esc(e.invoice_number)}` : 'UGX'}</small></div><div class="card kpi"><span>Guests</span><b>${e.pax}</b><small>${esc(e.setup_style || '')}</small></div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">Quote</h2>${table(['Item', '#Qty', '#Price', '#Amount'], [
        `<tr><td>${esc(e.package_name || 'Food & beverage per guest')}</td><td class="num">${e.pax}</td><td class="num">${num(e.per_person)}</td><td class="num">${num(t.package)}</td></tr>`,
        ...(e.room_hire ? [`<tr><td>Room hire: ${esc(e.room_name)} (${HIRE[e.hire_type].toLowerCase()})</td><td class="num">1</td><td class="num">${num(e.room_hire)}</td><td class="num">${num(e.room_hire)}</td></tr>`] : []),
        ...extras.map((x) => `<tr><td>${esc(x.description)}</td><td class="num">${x.qty}</td><td class="num">${num(x.unit_price)}</td><td class="num">${num(x.qty * x.unit_price)}</td></tr>`),
        `<tr class="total"><td colspan="3">Total (VAT included)</td><td class="num">${num(t.total)}</td></tr>`])}</div>
      <div class="card"><h2 class="sec">Client</h2><p>${esc(e.contact_name)}${e.company_name ? ` · <b>${esc(e.company_name)}</b>` : ''}<br>${esc(e.contact_phone || '')} ${esc(e.contact_email || '')}</p>
        <h2 class="sec mt">Deposits &amp; refunds</h2>${table(['Date', 'Type', 'Account', '#Amount'], payments.map((p) => `<tr><td>${fdate(p.d)}</td><td>${p.kind === 'deposit' ? 'Deposit' : 'Refund'}${p.reference ? `<br><span class="small muted">${esc(p.reference)}</span>` : ''}</td><td>${esc(p.account_name)}</td><td class="num">${p.kind === 'refund' ? '−' : ''}${num(p.amount)}</td></tr>`), 'No deposits yet.')}
        ${e.cancel_reason ? `<p class="note err">Cancelled: ${esc(e.cancel_reason)}</p>` : ''}${e.notes ? `<p class="small muted">${esc(e.notes)}</p>` : ''}</div></div>`;
  };

  VIEWS.beo = async (id) => {
    const { event: e, extras } = await GET(`/ops/events/${id}`);
    const n = e.beo_notes || {};
    return `<div class="page-head no-print"><div><h1 class="page">Banquet event order</h1><p class="sub">Print and hand to each department.</p></div><div class="row"><a class="btn btn-ghost" href="#event/${e.id}">Back</a><button class="btn btn-gold" data-action="print">Print</button></div></div>
      <div class="card beo"><div class="row between"><div><h2>${esc(SETTINGS.property_name)}</h2><p class="muted mt0">Banquet event order ${esc(e.code)}</p></div><div class="right">${pill(...EV_ST[e.status])}</div></div>
      <dl class="beo-facts"><div><dt>Event</dt><dd>${esc(e.title)} (${EV_TYPE[e.event_type]})</dd></div><div><dt>Date</dt><dd>${fdateLong(e.d)}</dd></div><div><dt>Time</dt><dd>${esc(e.start)}–${esc(e.end)}</dd></div>
        <div><dt>Room</dt><dd>${esc(e.room_name)}</dd></div><div><dt>Guests</dt><dd>${e.pax}</dd></div><div><dt>Set-up</dt><dd>${esc(e.setup_style || '—')}</dd></div>
        <div><dt>Client</dt><dd>${esc(e.company_name || '')} ${esc(e.contact_name)} ${esc(e.contact_phone || '')}</dd></div><div><dt>Package</dt><dd>${esc(e.package_name || '—')}</dd></div></dl>
      ${extras.length ? `<h3>Extras</h3><ul>${extras.map((x) => `<li>${x.qty} × ${esc(x.description)}</li>`).join('')}</ul>` : ''}
      <div class="beo-depts">${BEO.map(([k, l]) => `<section><h3>${l}</h3><p>${esc(n[k] || 'No special instructions.')}</p></section>`).join('')}</div>
      <p class="small muted">Printed ${fdateLong(SETTINGS.business_date)} by ${esc(ME.full_name)}. Prices are on the quote, not on this order.</p></div>`;
  };

  VIEWS.maintenance = async () => {
    const t = cur('wo', 'open'), w = CAN['maintenance.work'];
    if (t === 'blocks') {
      ui.woRooms = await GET('/rooms');
      return `<div class="page-head"><div><h1 class="page">Maintenance</h1><p class="sub">Rooms taken off sale for repairs, renovation or deep cleans. Off-sale nights come off the website and channels automatically.</p></div>
        <div class="row"><button class="btn btn-gold" data-action="wo-report">+ Report a fault</button></div></div>${tabs('wo', [['open', 'Open jobs'], ['blocks', 'Room blocks'], ['closed', 'Closed jobs']], 'open')}` + await blocksTab();
    }
    const d = await GET(`/ops/work-orders?status=${t}`);
    ui.woRooms = d.rooms; ui.woList = d.work_orders;
    if (!ui.woAssets) ui.woAssets = await GET('/ops/assets').catch(() => []);
    const late = (x) => x.due && x.due < d.business_date && !['done', 'cancelled'].includes(x.status);
    return `<div class="page-head"><div><h1 class="page">Maintenance</h1><p class="sub">${w ? 'All jobs, most urgent first. A room taken out of order goes back to housekeeping when the job is done.' : 'Faults you have reported. Maintenance will pick them up.'}</p></div>
      <div class="row"><button class="btn btn-gold" data-action="wo-report">+ Report a fault</button>${w ? '<button class="btn btn-ghost" data-action="wo-schedule">Create due services</button>' : ''}</div></div>
      ${tabs('wo', [['open', 'Open jobs'], ['blocks', 'Room blocks'], ['closed', 'Closed jobs']], 'open')}
      <div class="card">${table(['Job', 'Where', 'Priority', 'Due', 'Assigned', 'Status', ''], d.work_orders.map((x) => `<tr><td>${esc(x.title)}<br><span class="small muted">${esc(x.code)} · ${x.kind === 'repair' ? 'Repair' : x.kind === 'preventive' ? 'Scheduled service' : 'Inspection'} · ${esc(x.reporter || '')}</span>${x.description ? `<br><span class="small">${esc(x.description)}</span>` : ''}${x.completion_notes ? `<br><span class="small muted">Done: ${esc(x.completion_notes)}</span>` : ''}</td>
        <td>${x.room ? `Room ${esc(x.room)}${x.room_out_of_order ? ' ' + pill('Out of order', 'bad') : ''}` : ''}${x.asset_name ? `${x.room ? '<br>' : ''}${esc(x.asset_name)}` : ''}${x.location ? `<br><span class="small muted">${esc(x.location)}</span>` : ''}</td>
        <td>${pill(...PRIO[x.priority])}</td><td class="nowrap ${late(x) ? 'err' : ''}">${x.due ? fdate(x.due) : ''}</td><td>${esc(x.assigned_to || '')}</td><td>${pill(...WO_ST[x.status])}${x.cost ? `<br><span class="small muted">${ugx(x.cost)}</span>` : ''}</td>
        <td class="right">${w && !['done', 'cancelled'].includes(x.status) ? `<button class="btn btn-sm" data-action="wo-update" data-id="${x.id}">Update</button>` : ''}</td></tr>`), t === 'open' ? 'No open jobs.' : 'Nothing closed yet.')}</div>`;
  };

  VIEWS.assets = async () => {
    const t = cur('as', 'register');
    const head = `<div class="page-head"><div><h1 class="page">Assets</h1><p class="sub">The fixed asset register: cost, depreciation and book value, with service history.</p></div>
      <div class="row"><button class="btn btn-gold" data-action="as-new">+ Add asset</button></div></div>${tabs('as', [['register', 'Register'], ['disposed', 'Disposed'], ['dep', 'Depreciation']], 'register')}`;
    if (t === 'dep') {
      const d = await GET('/ops/depreciation');
      return head + `<div class="grid g3"><div class="card kpi"><span>Cost</span><b>${num(d.totals.cost)}</b><small>UGX, assets in use</small></div><div class="card kpi"><span>Depreciated</span><b>${num(d.totals.dep)}</b><small>UGX to date</small></div><div class="card kpi"><span>Book value</span><b>${num(d.totals.cost - d.totals.dep)}</b><small>UGX</small></div></div>
        <div class="card mt"><form class="form row" data-form="dep-run"><label>Month<input type="month" name="period" value="${SETTINGS.business_date.slice(0, 7)}" max="${SETTINGS.business_date.slice(0, 7)}" required></label><button class="btn btn-gold">Post depreciation</button></form>
        <p class="small muted">Straight line over each asset's useful life, down to its residual value. Each month is posted once: Dr 6800 Depreciation, Cr 1590 Accumulated depreciation.</p>
        ${table(['Month', '#Assets', '#Amount', 'Posted by'], d.runs.map((r) => `<tr><td>${esc(r.period)}</td><td class="num">${r.assets}</td><td class="num">${num(r.total)}</td><td>${esc(r.by_name || '')}</td></tr>`), 'No depreciation posted yet.')}</div>`;
    }
    const list = await GET(`/ops/assets${t === 'disposed' ? '?status=disposed' : ''}`);
    return head + `<div class="card">${table(['Asset', 'Category', 'Location', 'Bought', '#Cost', '#Book value', 'Next service', 'Status'], list.map((a) => `<tr><td><a href="#asset/${a.id}">${esc(a.name)}</a><br><span class="small muted">${esc(a.code)}${a.serial_no ? ' · ' + esc(a.serial_no) : ''}</span></td><td>${AS_CAT[a.category]}</td><td>${esc(a.location || '')}</td><td>${fdate(a.bought)}</td>
      <td class="num">${num(a.cost)}</td><td class="num">${num(a.book_value)}</td><td class="nowrap ${a.next_service && a.next_service < SETTINGS.business_date ? 'err' : ''}">${a.next_service ? fdate(a.next_service) : ''}</td><td>${pill(...AS_ST[a.status])}</td></tr>`), 'No assets yet.')}</div>`;
  };

  VIEWS.asset = async (id) => {
    const { asset: a, work_orders: wo } = await GET(`/ops/assets/${id}`);
    ui.asset = a;
    return `<div class="page-head"><div><h1 class="page">${esc(a.name)}</h1><p class="sub">${esc(a.code)} · ${AS_CAT[a.category]} · ${esc(a.location || '')} ${pill(...AS_ST[a.status])}</p></div>
      <div class="row"><a class="btn btn-ghost" href="#assets">Back</a>${a.status !== 'disposed' ? `<button class="btn btn-ghost" data-action="as-edit">Edit</button>${CAN['assets.manage'] ? `<button class="btn btn-bad" data-action="as-dispose" data-id="${a.id}">Dispose / sell</button>` : ''}` : ''}</div></div>
      <div class="grid g4"><div class="card kpi"><span>Cost</span><b>${num(a.cost)}</b><small>bought ${fdate(a.bought)}</small></div><div class="card kpi"><span>Depreciated</span><b>${num(a.accumulated_dep)}</b><small>over ${Math.round(a.useful_life_months / 12 * 10) / 10} years to ${num(a.residual_value)}</small></div>
        <div class="card kpi"><span>Book value</span><b>${num(a.book_value)}</b><small>UGX</small></div><div class="card kpi"><span>Last service</span><b>${a.serviced ? fdate(a.serviced) : '—'}</b><small>${a.service_interval_days ? `every ${a.service_interval_days} days` : 'no schedule'}</small></div></div>
      ${a.status === 'disposed' ? `<p class="note">Disposed ${fdate(a.disposed)} for ${ugx(a.disposal_proceeds)}.</p>` : ''}
      <div class="card mt"><h2 class="sec">Maintenance history</h2>${table(['Reported', 'Job', 'Status', '#Cost'], wo.map((x) => `<tr><td>${fdate(x.reported)}</td><td>${esc(x.title)}<br><span class="small muted">${esc(x.code)}${x.completion_notes ? ' · ' + esc(x.completion_notes) : ''}</span></td><td>${pill(...WO_ST[x.status])}</td><td class="num">${num(x.cost)}</td></tr>`), 'No jobs yet.')}
      ${a.notes ? `<p class="small muted">${esc(a.notes)}</p>` : ''}</div>`;
  };

  const OPS_A = {
    'am-book': async () => {
      const date = ui.q.amDate || SETTINGS.business_date;
      const [list, guests] = await Promise.all([GET('/ops/amenities'), GET(`/ops/amenity-guests?date=${date}`)]);
      modal('Book a service', `<form class="form" data-form="ops-modal"><label>Service<select name="amenity_id" required>${opts(list.map((a) => [a.id, `${a.name} · ${num(a.price)}`]))}</select></label>
        <div class="three"><label>Date<input type="date" name="service_date" value="${date}" min="${SETTINGS.business_date}" required></label><label>Time<input type="time" name="start_time"></label><label>Quantity<input type="number" name="qty" min="1" value="1"></label></div>
        <label>Hotel guest<select name="reservation_id"><option value="">Not staying with us (walk-in)</option>${opts(guests.map((g) => [g.id, `${g.room ? `Room ${g.room} · ` : ''}${g.guest} (${g.code})`]))}</select></label>
        <div class="two"><label>Walk-in name<input name="guest_name" placeholder="If not a hotel guest"></label><label>Phone<input name="phone"></label></div>
        <div class="two"><label>Staff (therapist, driver, guide)<input name="staff"></label><label>Notes<input name="notes"></label></div>
        <p class="small muted">The same staff member cannot be booked twice at overlapping times.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Book</button></div></form>`,
      async (v) => { const b = await POST('/ops/amenity-bookings', { ...v, amenity_id: Number(v.amenity_id), reservation_id: v.reservation_id ? Number(v.reservation_id) : null, qty: Number(v.qty) }); ui.q.amDate = v.service_date; return `Booked ${esc(b.code)}.`; });
    },
    'am-done': (d) => {
      const b = ui.amDay.bookings.find((x) => x.id === Number(d.id));
      const room = b.res_status === 'in_house';
      modal(`Service delivered: ${b.amenity}`, `<form class="form" data-form="ops-modal"><p><b>${ugx(b.amount)}</b> for ${esc(b.guest_name)}${b.room ? `, room ${esc(b.room)}` : ''}.</p>
        <label>How is it paid?<select name="settle_by">${opts([...(room ? [['room', 'Charge to room ' + b.room]] : []), ['cash', 'Cash'], ['card', 'Card'], ['mobile_money', 'Mobile money']], room ? 'room' : 'cash')}</select></label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Confirm</button></div></form>`,
      async (v) => { await POST(`/ops/amenity-bookings/${b.id}/complete`, v); return v.settle_by === 'room' ? 'Charged to the guest\'s bill.' : 'Payment recorded.'; });
    },
    'am-close': async (d) => { if (!confirm(d.s === 'no_show' ? 'Mark as no-show?' : 'Cancel this booking?')) return; await POST(`/ops/amenity-bookings/${d.id}/close`, { status: d.s }); toast('Booking closed.'); render(); },
    'am-edit': (d) => {
      const a = d.id ? ui.amList.find((x) => x.id === Number(d.id)) : null;
      modal(a ? `Edit ${a.name}` : 'New service', `<form class="form" data-form="ops-modal"><label>Name<input name="name" value="${esc(a?.name || '')}" required maxlength="120"></label>
        <div class="three"><label>Category<select name="category">${opts(Object.entries(AM_CAT), a?.category)}</select></label><label>Price (UGX, VAT incl.)<input type="number" name="price" min="0" value="${a?.price ?? ''}" required></label><label>Duration (min)<input type="number" name="duration_min" min="5" value="${a?.duration_min ?? ''}"></label></div>
        <label>Description<input name="description" value="${esc(a?.description || '')}"></label>${a ? `<label class="row"><input type="checkbox" name="active" value="1" ${a.active ? 'checked' : ''}> Available for booking</label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { const body = { ...v, price: Number(v.price), duration_min: v.duration_min ? Number(v.duration_min) : null, active: a ? !!v.active : true }; if (a) await PUT(`/ops/amenities/${a.id}`, body); else await POST('/ops/amenities', body); return 'Price list updated.'; });
    },
    'fr-edit': (d) => {
      const r = d.id ? ui.evSetup.rooms.find((x) => x.id === Number(d.id)) : null;
      modal(r ? `Edit ${r.name}` : 'New function room', `<form class="form" data-form="ops-modal"><label>Name<input name="name" value="${esc(r?.name || '')}" required></label>
        <div class="three"><label>Capacity<input type="number" name="capacity" min="1" value="${r?.capacity ?? ''}" required></label><label>Full-day hire<input type="number" name="hire_full_day" min="0" value="${r?.hire_full_day ?? 0}"></label><label>Half-day hire<input type="number" name="hire_half_day" min="0" value="${r?.hire_half_day ?? 0}"></label></div>
        ${r ? `<label class="row"><input type="checkbox" name="active" value="1" ${r.active ? 'checked' : ''}> In use</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { const body = { ...v, active: r ? !!v.active : true }; if (r) await PUT(`/ops/function-rooms/${r.id}`, body); else await POST('/ops/function-rooms', body); return 'Function room saved.'; });
    },
    'pk-edit': (d) => {
      const p = d.id ? ui.evSetup.packages.find((x) => x.id === Number(d.id)) : null;
      modal(p ? `Edit ${p.name}` : 'New package', `<form class="form" data-form="ops-modal"><div class="two"><label>Name<input name="name" value="${esc(p?.name || '')}" required></label><label>Price per guest (UGX)<input type="number" name="per_person" min="0" value="${p?.per_person ?? ''}" required></label></div>
        <label>Includes<textarea name="includes" rows="3">${esc(p?.includes || '')}</textarea></label>${p ? `<label class="row"><input type="checkbox" name="active" value="1" ${p.active ? 'checked' : ''}> Offered</label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { const body = { ...v, active: p ? !!v.active : true }; if (p) await PUT(`/ops/event-packages/${p.id}`, body); else await POST('/ops/event-packages', body); return 'Package saved.'; });
    },
    'ev-pay': async (d) => {
      const s = await GET('/ops/events/setup');
      const dep = d.k === 'deposit';
      modal(dep ? 'Take a deposit' : 'Refund a deposit', `<form class="form" data-form="ops-modal"><div class="two"><label>Amount (UGX)<input type="number" name="amount" min="1" required></label><label>${dep ? 'Received into' : 'Paid from'}<select name="account_code">${opts(cashList(s.cash_accounts), '1000')}</select></label></div>
        <label>Reference<input name="reference" placeholder="Receipt, transfer or mobile money reference"></label>${dep ? '<p class="small muted">Held as a guest deposit until the event is billed. A deposit confirms a tentative booking.</p>' : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">${dep ? 'Record deposit' : 'Record refund'}</button></div></form>`,
      async (v) => { await POST(`/ops/events/${d.id}/payments`, { ...v, kind: d.k, amount: Number(v.amount) }); return dep ? 'Deposit recorded.' : 'Refund recorded.'; });
    },
    'ev-complete': async (d) => {
      const s = await GET('/ops/events/setup');
      const bal = Number(d.bal);
      modal('Complete & bill event', `<form class="form" data-form="ops-modal"><p>Deposits are applied to the bill. ${bal > 0 ? `Balance due: <b>${ugx(bal)}</b>.` : 'Nothing more to pay.'}</p>
        ${bal > 0 ? `<label>Settle the balance<select name="settle_by">${opts([...(d.co ? [['invoice', 'Invoice the company account']] : []), ['cash', 'Cash'], ['card', 'Card'], ['mobile_money', 'Mobile money']], d.co ? 'invoice' : 'cash')}</select></label>
        <label>Into account (cash or mobile money)<select name="account_code"><option value="">Default for the method</option>${opts(cashList(s.cash_accounts))}</select></label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Complete</button></div></form>`,
      async (v) => { const r = await POST(`/ops/events/${d.id}/complete`, v); return r.invoice_id ? 'Event billed. Invoice sent to the company account.' : 'Event completed and paid.'; });
    },
    'ev-cancel': (d) => {
      const dep = Number(d.dep);
      modal('Cancel event', `<form class="form" data-form="ops-modal"><label>Reason<input name="reason" required maxlength="300"></label>
        ${dep > 0 ? `<p class="note">${ugx(dep)} in deposits is held. Refund it first with <b>Refund</b>, or keep it under your cancellation terms:</p><label class="row"><input type="checkbox" name="forfeit" value="1" required> Keep the deposit (recorded as forfeited deposits income)</label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-bad">Cancel event</button></div></form>`,
      async (v) => { await POST(`/ops/events/${d.id}/cancel`, { reason: v.reason, deposit: v.forfeit ? 'forfeit' : undefined }); return 'Event cancelled. The room is free again.'; });
    },
    'wo-report': () => {
      modal('Report a fault', `<form class="form" data-form="ops-modal"><label>What is wrong?<input name="title" required maxlength="150" placeholder="e.g. Shower leaking, AC not cooling"></label><label>Details<textarea name="description" rows="2"></textarea></label>
        <div class="two"><label>Room<select name="room_id"><option value="">Not a guest room</option>${opts((ui.woRooms || []).map((r) => [r.id, `Room ${r.number}${r.hk_status === 'out_of_order' ? ' (out of order)' : ''}`]))}</select></label><label>Equipment / asset<select name="asset_id"><option value="">—</option>${opts((ui.woAssets || []).map((a) => [a.id, `${a.name}${a.location ? ' · ' + a.location : ''}`]))}</select></label></div>
        <div class="two"><label>Location<input name="location" placeholder="If not a room, e.g. Kitchen, Pool"></label><label>Priority<select name="priority">${opts([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent (now)'], ['low', 'Low']], 'normal')}</select></label></div>
        <label class="row"><input type="checkbox" name="room_out_of_order" value="1"> Take the room out of order until this is fixed</label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Report</button></div></form>`,
      async (v) => { const w = await POST('/ops/work-orders', { ...v, room_id: v.room_id ? Number(v.room_id) : null, asset_id: v.asset_id ? Number(v.asset_id) : null, room_out_of_order: !!v.room_out_of_order }); return `Reported as ${esc(w.code)}.`; });
    },
    'wo-update': (d) => {
      const w = ui.woList.find((x) => x.id === Number(d.id));
      modal(`${w.code}: ${w.title}`, `<form class="form" data-form="ops-modal"><div class="two"><label>Status<select name="status">${opts(Object.entries(WO_ST).map(([k, [l]]) => [k, l]), w.status)}</select></label><label>Priority<select name="priority">${opts(Object.entries(PRIO).map(([k, [l]]) => [k, l]), w.priority)}</select></label></div>
        <div class="three"><label>Assigned to<input name="assigned_to" value="${esc(w.assigned_to || '')}"></label><label>Due<input type="date" name="due_date" value="${esc(w.due || '')}"></label><label>Cost (UGX)<input type="number" name="cost" min="0" value="${w.cost || 0}"></label></div>
        <label>What was done<textarea name="completion_notes" rows="2" placeholder="Required when you mark it done"></textarea></label>
        ${w.room_out_of_order ? '<p class="small muted">When done, the room goes back to housekeeping as dirty.</p>' : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await PUT(`/ops/work-orders/${w.id}`, { ...v, cost: Number(v.cost) }); return 'Job updated.'; });
    },
    'wo-schedule': async () => { const r = await POST('/ops/work-orders/schedule'); toast(r.created ? `${r.created} scheduled service job(s) created.` : 'No services are due in the next 7 days.'); render(); },
    'as-new': async () => {
      const s = await GET('/ops/depreciation');
      modal('Add asset', `<form class="form" data-form="ops-modal"><div class="two"><label>Name<input name="name" required maxlength="120"></label><label>Category<select name="category">${opts(Object.entries(AS_CAT), 'equipment')}</select></label></div>
        <div class="three"><label>Location<input name="location"></label><label>Serial number<input name="serial_no"></label><label>Supplier<input name="supplier"></label></div>
        <div class="three"><label>Purchase date<input type="date" name="purchase_date" max="${SETTINGS.business_date}" required></label><label>Cost (UGX)<input type="number" name="cost" min="0" required></label><label>Residual value<input type="number" name="residual_value" min="0" value="0"></label></div>
        <div class="two"><label>Useful life (years)<input type="number" name="useful_life_years" min="0.1" step="0.1" value="5" required></label><label>Service every (days)<input type="number" name="service_interval_days" min="1" placeholder="Leave empty if none"></label></div>
        <div class="two"><label>In the books<select name="funding">${opts([['paid', 'Bought now: paid from an account'], ['opening', 'Already owned: opening balance'], ['none', 'Register only (no posting)']], 'paid')}</select></label><label>Paid from<select name="paid_from">${opts(cashList(s.cash_accounts), '1030')}</select></label></div>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Add asset</button></div></form>`,
      async (v) => { const a = await POST('/ops/assets', { ...v, cost: Number(v.cost), residual_value: Number(v.residual_value), useful_life_years: Number(v.useful_life_years) }); return `${esc(a.code)} added to the register.`; });
    },
    'as-edit': () => {
      const a = ui.asset;
      modal(`Edit ${a.name}`, `<form class="form" data-form="ops-modal"><label>Name<input name="name" value="${esc(a.name)}" required></label><div class="two"><label>Location<input name="location" value="${esc(a.location || '')}"></label><label>Serial number<input name="serial_no" value="${esc(a.serial_no || '')}"></label></div>
        <div class="two"><label>Service every (days)<input type="number" name="service_interval_days" min="1" value="${a.service_interval_days || ''}"></label><label>Status<select name="status">${opts([['in_use', 'In use'], ['under_repair', 'Under repair']], a.status)}</select></label></div>
        <label>Notes<textarea name="notes" rows="2">${esc(a.notes || '')}</textarea></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await PUT(`/ops/assets/${a.id}`, v); return 'Asset updated.'; });
    },
    'as-dispose': async (d) => {
      const s = await GET('/ops/depreciation');
      modal('Dispose of asset', `<form class="form" data-form="ops-modal"><p>Book value today: <b>${ugx(ui.asset.book_value)}</b>. Any difference from the sale price is booked as a gain or loss.</p>
        <div class="two"><label>Sale proceeds (UGX)<input type="number" name="proceeds" min="0" value="0"></label><label>Received into<select name="account_code">${opts(cashList(s.cash_accounts), '1000')}</select></label></div>
        <label>Reason<input name="reason" placeholder="Sold, scrapped, stolen…"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Dispose</button></div></form>`,
      async (v) => { const r = await POST(`/ops/assets/${d.id}/dispose`, { ...v, proceeds: Number(v.proceeds) }); return r.gain >= 0 ? `Disposed. Gain of ${ugx(r.gain)}.` : `Disposed. Loss of ${ugx(-r.gain)}.`; });
    },
  };
  const OPS_FORMS = {
    'am-date': (v) => { ui.q.amDate = v.date; render(); },
    'dep-run': async (v) => { if (!confirm(`Post depreciation for ${v.period}?`)) return; const r = await POST('/ops/depreciation', { period: v.period }); toast(`Depreciation ${esc(r.period)}: ${ugx(r.total)} on ${r.assets} asset(s).`); render(); },
    event: async (v, form) => {
      const extras = Object.keys(v).filter((k) => k.startsWith('xd_')).map((k) => k.slice(3)).map((i) => ({ description: v['xd_' + i], qty: Number(v['xq_' + i]) || 1, unit_price: Number(v['xp_' + i]) || 0 })).filter((x) => x.description);
      const body = { title: v.title, event_type: v.event_type, status: v.status, event_date: v.event_date, start_time: v.start_time, end_time: v.end_time, function_room_id: Number(v.function_room_id), pax: Number(v.pax),
        contact_name: v.contact_name, contact_phone: v.contact_phone, contact_email: v.contact_email, company_id: v.company_id ? Number(v.company_id) : null,
        package_id: v.package_id ? Number(v.package_id) : null, per_person: v.per_person === '' ? undefined : Number(v.per_person), hire_type: v.hire_type, room_hire: v.room_hire === '' ? undefined : Number(v.room_hire),
        setup_style: v.setup_style, notes: v.notes, beo_notes: Object.fromEntries(BEO.map(([k]) => [k, v['beo_' + k] || ''])), extras };
      const id = form.dataset.id;
      const e = id ? await PUT(`/ops/events/${id}`, body) : await POST('/ops/events', body);
      toast(id ? 'Event saved.' : `Event ${esc(e.code)} created.`); location.hash = `#event/${e.id}`;
    },
  };

  /* ---------- Phase 8: scheduled reports & group dashboard ---------- */
  const MAIL_ST = { queued: ['Waiting', 'info'], sent: ['Sent', 'ok'], test: ['Test mode', 'warn'], failed: ['Failed', 'bad'] };
  const pctF = (v) => `${(Math.round((Number(v) || 0) * 1000) / 10).toFixed(1)}%`;
  const reportBody = (d) => `<div class="grid g4">${d.kpis.map(([l, v, n]) => `<div class="card kpi"><span>${esc(l)}</span><b>${esc(v)}</b>${n ? `<small>${esc(n)}</small>` : ''}</div>`).join('')}</div>
    <div class="grid g2 mt">${d.sections.map((s) => `<div class="card"><h2 class="sec">${esc(s.title)}</h2>${table(s.head.map((h) => h || ' '), s.rows.map((r) => `<tr>${r.map((c, i) => `<td class="${s.head[i]?.startsWith('#') ? 'num' : ''}">${esc(c)}</td>`).join('')}</tr>`), s.empty || 'Nothing to show.')}</div>`).join('')}</div>`;

  VIEWS.schedules = async () => {
    const setup = await GET('/reporting/setup'); ui.repSetup = setup;
    const sch = CAN['reports.schedule'];
    const t = cur('rs', 'run');
    const head = `<div class="page-head"><div><h1 class="page">Department reports</h1><p class="sub">Run any report for any period, and have reports emailed automatically after each night audit.</p></div></div>
      ${sch && setup.email.mode === 'test' ? '<p class="note">Email is in <b>test mode</b>: reports are produced and kept under <b>Emails</b>, but not sent. To send real email, set <code>EMAIL_TRANSPORT=smtp</code>, <code>SMTP_URL</code> and <code>EMAIL_FROM</code> on the server.</p>' : ''}
      ${tabs('rs', [['run', 'Run a report'], ['history', 'History'], ...(sch ? [['subs', 'Schedules'], ['outbox', 'Emails']] : [])], 'run')}`;
    const repOpts = Object.entries(setup.reports);
    if (t === 'history') {
      const runs = await GET('/reporting/runs');
      return head + `<div class="card">${table(['Report', 'Period', 'How', '#Emails', 'Produced'], runs.map((r) => `<tr><td><a href="#reportrun/${r.id}">${esc(setup.reports[r.report] || r.report)}</a></td><td>${r.f === r.t ? fdate(r.f) : `${fdate(r.f)} → ${fdate(r.t)}`}</td>
        <td>${r.frequency === 'manual' ? `By ${esc(r.by_name || '')}` : esc(setup.frequencies[r.frequency] || r.frequency)}</td><td class="num">${r.emails}</td><td>${ftime(r.created_at)}</td></tr>`), 'No reports produced yet.')}</div>`;
    }
    if (t === 'subs' && sch) {
      return head + `<div class="card"><div class="row between"><h2 class="sec">Who gets what</h2><button class="btn btn-sm" data-action="sub-edit">+ Add schedule</button></div>
        <p class="small muted">Daily reports cover the day just closed by the night audit. Weekly reports go out after Sunday's audit (Monday to Sunday); monthly after the last day of the month.</p>
        ${table(['Report', 'How often', 'Recipients', 'Status', ''], setup.subscriptions.map((s) => `<tr><td>${esc(setup.reports[s.report])}</td><td>${esc(setup.frequencies[s.frequency])}</td><td>${s.recipients.map(esc).join('<br>')}</td>
          <td>${s.active ? pill('On', 'ok') : pill('Paused')}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="sub-edit" data-id="${s.id}">Edit</button></td></tr>`), 'No schedules yet. Add one to start receiving reports by email.')}</div>`;
    }
    if (t === 'outbox' && sch) {
      const box = await GET('/reporting/outbox');
      return head + `<div class="card"><div class="row between"><h2 class="sec">Emails</h2><button class="btn btn-sm" data-action="mail-send">Send waiting emails now</button></div>
        ${table(['To', 'Subject', 'Status', 'Queued', ''], box.map((m) => `<tr><td>${esc(m.to_address)}<br><span class="small muted">${esc(KIND[m.kind] || '')}</span></td><td><a href="#" data-action="mail-view" data-id="${m.id}">${esc(m.subject)}</a></td>
          <td>${pill(...MAIL_ST[m.status])}${m.last_error ? `<br><span class="small err">${esc(m.last_error)}</span>` : ''}${m.attempts > 1 ? `<br><span class="small muted">${m.attempts} attempts</span>` : ''}</td><td>${ftime(m.created_at)}</td>
          <td class="right">${m.status === 'failed' ? `<button class="btn btn-sm" data-action="mail-retry" data-id="${m.id}">Retry</button>` : ''}</td></tr>`), 'No emails yet.')}</div>`;
    }
    const y = addDays(SETTINGS.business_date, -1);
    return head + `<div class="card"><form class="form" data-form="rep-run"><div class="three"><label>Report<select name="report">${opts(repOpts, ui.q.repRun || repOpts[0]?.[0])}</select></label>
      <label>From<input type="date" name="from" value="${y}" max="${SETTINGS.business_date}" required></label><label>To<input type="date" name="to" value="${y}" max="${SETTINGS.business_date}" required></label></div>
      ${sch ? '<label>Also email to (optional)<input name="recipients" placeholder="owner@hotel.com, gm@hotel.com"></label>' : ''}
      <div class="actions"><button class="btn btn-gold">Run report</button></div></form></div>
      <div class="grid g4 mt">${repOpts.map(([k, l]) => `<div class="card"><b>${esc(l)}</b><p class="small muted mt0">${esc(REP_HELP[k] || '')}</p></div>`).join('')}</div>`;
  };
  const REP_HELP = {
    manager: 'Occupancy, ADR, RevPAR, revenue by department, money collected, tomorrow and key balances.',
    front_office: 'Arrivals, departures, no-shows, new bookings by source and the next 7 nights.',
    fnb: 'Sales and covers by outlet, top items, voids and food & drink cost %.',
    stores: 'Stock value, deliveries, issues, items to re-order and what is waiting for approval.',
    finance: 'Revenue, expenses, result, overdue invoices, cash/bank and VAT.',
    hr: 'Staff by department, sign-ins, leave and payroll status.',
    events: 'Amenity sales, events held and revenue, the next 14 days of events.',
    maintenance: 'Open and overdue jobs, work done and cost, rooms out of order, services due.',
  };

  VIEWS.reportrun = async (id) => {
    const run = await GET(`/reporting/runs/${id}`);
    const d = run.data;
    return `<div class="page-head"><div><h1 class="page">${esc(d.report_name)} report</h1><p class="sub">${esc(d.property)} · ${esc(d.period)}</p></div>
      <div class="row no-print"><a class="btn btn-ghost" href="#schedules">Back</a><button class="btn btn-gold" data-action="print">Print</button></div></div>${reportBody(d)}
      <p class="small muted mt">Produced ${ftime(d.generated_at)} from the live system.</p>`;
  };

  VIEWS.group = async () => {
    const q = `${ui.q.grpFrom ? `from=${ui.q.grpFrom}&to=${ui.q.grpTo}` : ''}`;
    const g = await GET(`/reporting/group?${q}`);
    const t = g.total, admin = CAN['settings.manage'];
    let setupCard = '';
    if (admin) {
      const [props, setup] = await Promise.all([GET('/reporting/group/properties'), GET('/reporting/setup')]);
      ui.grpProps = props;
      setupCard = `<div class="grid g2 mt"><div class="card"><div class="row between"><h2 class="sec">Linked properties</h2><button class="btn btn-sm" data-action="grp-edit">+ Link a property</button></div>
        ${table(['Property', 'Address', 'Last check', ''], props.map((p) => `<tr><td>${esc(p.name)}${p.active ? '' : ' ' + pill('Off')}</td><td class="small">${esc(p.base_url)}</td><td>${p.last_status ? (p.last_status === 'ok' ? pill('OK', 'ok') : `<span class="small err">${esc(p.last_status)}</span>`) : ''}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="grp-edit" data-id="${p.id}">Edit</button></td></tr>`), 'No other properties linked yet.')}</div>
        <div class="card"><h2 class="sec">This property's group access key</h2><p class="small muted">A group office uses this key to read this property's totals (occupancy, revenue, cash). It never gives access to guest details or to sign in.</p>
          <p>${setup.group_token_hint ? `Active key ending in <code class="mono">…${esc(setup.group_token_hint)}</code>` : 'No key issued.'}</p>
          <div class="row"><button class="btn" data-action="grp-token">${setup.group_token_hint ? 'Replace key' : 'Create key'}</button>${setup.group_token_hint ? '<button class="btn btn-ghost" data-action="grp-revoke">Revoke</button>' : ''}</div></div></div>`;
    }
    const money = (v) => num(v);
    return `<div class="page-head"><div><h1 class="page">Group dashboard</h1><p class="sub">All your properties side by side. ${fdate(g.from)} → ${fdate(g.to)}</p></div></div>
      <div class="card"><form class="form row" data-form="range" data-key="grp"><label>From<input type="date" name="from" value="${g.from}" required></label><label>To<input type="date" name="to" value="${g.to}" required></label><button class="btn btn-ghost">Show</button></form></div>
      <div class="grid g4 mt"><div class="card kpi"><span>Group occupancy</span><b>${pctF(t.occupancy)}</b><small>${num(t.occupied)} of ${num(t.available)} room nights</small></div><div class="card kpi"><span>Revenue</span><b>${money(t.revenue_total)}</b><small>UGX excl. VAT</small></div>
        <div class="card kpi"><span>ADR / RevPAR</span><b>${money(t.adr)}</b><small>RevPAR ${money(t.revpar)}</small></div><div class="card kpi"><span>Cash &amp; bank</span><b>${money(t.cash)}</b><small>${t.properties} of ${g.properties.length} properties reporting</small></div></div>
      <div class="card mt">${table(['Property', '#Occupancy', '#ADR', '#RevPAR', '#Rooms', '#F&B', '#Other', '#Revenue', '#Expenses', '#Collected', '#Cash & bank', '#Receivable', '#Urgent jobs'],
        [...g.properties.map((p) => p.status !== 'ok' ? `<tr><td>${esc(p.name)}</td><td colspan="12" class="err small">${esc(p.status)}</td></tr>`
          : `<tr><td>${esc(p.name)}${p.self ? ' ' + pill('This property') : ''}<br><span class="small muted">Business date ${fdate(p.business_date)}</span></td><td class="num">${pctF(p.occupancy)}</td><td class="num">${money(p.adr)}</td><td class="num">${money(p.revpar)}</td>
            <td class="num">${money(p.revenue.rooms)}</td><td class="num">${money(p.revenue.fnb)}</td><td class="num">${money(p.revenue.amenities + p.revenue.events + p.revenue.other)}</td><td class="num">${money(p.revenue_total)}</td><td class="num">${money(p.expenses)}</td>
            <td class="num">${money(p.collected)}</td><td class="num">${money(p.cash)}</td><td class="num">${money(p.receivable)}</td><td class="num">${p.urgent_jobs}</td></tr>`),
        `<tr class="total"><td>Group total</td><td class="num">${pctF(t.occupancy)}</td><td class="num">${money(t.adr)}</td><td class="num">${money(t.revpar)}</td><td class="num">${money(t.revenue.rooms)}</td><td class="num">${money(t.revenue.fnb)}</td>
          <td class="num">${money(t.revenue.amenities + t.revenue.events + t.revenue.other)}</td><td class="num">${money(t.revenue_total)}</td><td class="num">${money(t.expenses)}</td><td class="num">${money(t.collected)}</td><td class="num">${money(t.cash)}</td><td class="num">${money(t.receivable)}</td><td class="num">${t.urgent_jobs}</td></tr>`])}
        <p class="small muted">Revenue and expenses exclude VAT. Each property is read live with its group access key. A property that cannot be reached is left out of the totals.</p></div>${setupCard}`;
  };

  Object.assign(OPS_A, {
    'sub-edit': (d) => {
      const s = d.id ? ui.repSetup.subscriptions.find((x) => x.id === Number(d.id)) : null;
      modal(s ? 'Edit schedule' : 'New schedule', `<form class="form" data-form="ops-modal"><div class="two"><label>Report<select name="report">${opts(Object.entries(ui.repSetup.reports), s?.report)}</select></label>
        <label>How often<select name="frequency">${opts(Object.entries(ui.repSetup.frequencies), s?.frequency || 'daily')}</select></label></div>
        <label>Send to (email addresses, separated by commas)<textarea name="recipients" rows="2" required>${esc(s?.recipients.join(', ') || '')}</textarea></label>
        ${s ? `<label class="row"><input type="checkbox" name="active" value="1" ${s.active ? 'checked' : ''}> Sending</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { const body = { ...v, active: s ? !!v.active : true }; if (s) await PUT(`/reporting/subscriptions/${s.id}`, body); else await POST('/reporting/subscriptions', body); return 'Schedule saved.'; });
    },
    'mail-send': async () => { const r = await POST('/reporting/outbox/send'); toast(`${r.sent} sent${r.failed ? `, ${r.failed} failed (will retry)` : ''}.`); render(); },
    'mail-retry': async (d) => { await POST(`/reporting/outbox/${d.id}/retry`); toast('Queued again.'); render(); },
    'mail-view': async (d) => { const m = await GET(`/reporting/outbox/${d.id}`); modal(m.subject, `<p class="small muted">To ${esc(m.to_address)}</p><pre class="mail-text">${esc(m.text_body)}</pre><div class="actions"><button class="btn btn-gold" data-action="close-modal">Close</button></div>`); },
    'grp-edit': (d) => {
      const p = d.id ? ui.grpProps.find((x) => x.id === Number(d.id)) : null;
      modal(p ? `Edit ${p.name}` : 'Link a property', `<form class="form" data-form="ops-modal"><label>Property name<input name="name" value="${esc(p?.name || '')}" required></label>
        <label>Address of its Azeli PMS<input name="base_url" value="${esc(p?.base_url || '')}" placeholder="https://pms.otherhotel.com" required></label>
        <label>Group access key${p ? ' (leave empty to keep the current one)' : ''}<input name="token" ${p ? '' : 'required'} placeholder="azg_…" autocomplete="off"></label>
        <p class="small muted">Ask the other property's administrator to create a key under Group dashboard, then paste it here.</p>
        ${p ? `<label class="row"><input type="checkbox" name="active" value="1" ${p.active ? 'checked' : ''}> Show on the dashboard</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { const body = { ...v, active: p ? !!v.active : true }; if (p) await PUT(`/reporting/group/properties/${p.id}`, body); else await POST('/reporting/group/properties', body); return 'Property linked.'; });
    },
    'grp-token': async () => {
      if (!confirm('Create a new group access key? Any existing key stops working.')) return;
      const { token } = await POST('/reporting/group/token');
      modal('Group access key', `<p>Give this key to your group office. <b>It is shown only once.</b></p><p><code class="mono">${esc(token)}</code></p><p>Property address to give with it:<br><code class="mono">${esc(location.origin)}</code></p><div class="actions"><button class="btn btn-gold" data-action="close-modal">Done</button></div>`);
      render();
    },
    'grp-revoke': async () => { if (!confirm('Revoke the key? The group office will no longer see this property.')) return; await POST('/reporting/group/token/revoke'); toast('Key revoked.'); render(); },
  });
  Object.assign(OPS_FORMS, {
    'rep-run': async (v) => { ui.q.repRun = v.report; const r = await POST('/reporting/run', v); if (r.emailed) toast(`Report emailed to ${r.emailed} address(es).`); location.hash = `#reportrun/${r.id}`; },
  });

  /* ---------- Phase 9: guest CRM & marketing ---------- */
  const KIND = { report: 'Report', campaign: 'Campaign', pre_arrival: 'Pre-arrival', post_stay: 'Thank-you', test: 'Test' };
  const consentPill = (g) => (g.marketing_consent && !g.unsubscribed_at ? pill('Agreed to marketing', 'ok') : g.unsubscribed_at ? pill('Unsubscribed', 'bad') : pill('No marketing'));
  const SEG_FIELDS = (s = {}) => `<div class="three"><label>VIP only<select name="vip">${opts([['', 'Any'], ['yes', 'VIP only']], s.vip)}</select></label><label>Tag<input name="tag" value="${esc(s.tag || '')}" placeholder="e.g. corporate"></label><label>Booked through<input name="source" value="${esc(s.source || '')}" placeholder="Website, Direct, Booking.com…"></label></div>
    <div class="three"><label>At least … stays<input type="number" min="0" name="min_stays" value="${esc(s.min_stays ?? '')}"></label><label>At most … stays<input type="number" min="0" name="max_stays" value="${esc(s.max_stays ?? '')}"></label><label>Spent at least (UGX)<input type="number" min="0" name="min_spend" value="${esc(s.min_spend ?? '')}"></label></div>
    <div class="three"><label>Last stay on or after<input type="date" name="stayed_since" value="${esc(s.stayed_since || '')}"></label><label>Not stayed since<input type="date" name="not_since" value="${esc(s.not_since || '')}"></label><label>Birthday month<select name="birth_month">${opts([['', 'Any'], ...['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => [String(i + 1), m])], s.birth_month)}</select></label></div>
    <label>Nationality<input name="nationality" value="${esc(s.nationality || '')}"></label>`;
  const segFrom = (v) => Object.fromEntries(['vip', 'tag', 'source', 'min_stays', 'max_stays', 'min_spend', 'stayed_since', 'not_since', 'birth_month', 'nationality'].map((k) => [k, v[k]]).filter(([, x]) => x !== '' && x != null));

  VIEWS.guests = async () => {
    const f = ui.q.gf || {};
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const d = await GET(`/crm/guests?${qs}`);
    return `<div class="page-head"><div><h1 class="page">Guest profiles</h1><p class="sub">Every guest once, with their stays, spend, preferences and marketing consent. Returning guests are matched by email.</p></div></div>
      <div class="card"><form class="form" data-form="guest-filter"><div class="three"><label>Search<input name="q" value="${esc(f.q || '')}" placeholder="Name, email or phone"></label>
        <label>Show<select name="vip">${opts([['', 'All guests'], ['yes', 'VIP only']], f.vip)}</select></label><label>Marketing<select name="consent">${opts([['', 'Any'], ['yes', 'Agreed'], ['no', 'Not agreed']], f.consent)}</select></label></div>
        <div class="three"><label>Tag<input name="tag" value="${esc(f.tag || '')}"></label><label>At least … stays<input type="number" min="0" name="min_stays" value="${esc(f.min_stays || '')}"></label><label>Sort by<select name="sort">${opts([['recent', 'Most recent stay'], ['spend', 'Highest spend'], ['stays', 'Most stays'], ['name', 'Name']], f.sort)}</select></label></div>
        <div class="actions"><button class="btn btn-gold">Show</button></div></form></div>
      <div class="card mt"><p class="small muted">${num(d.total)} guest${d.total === 1 ? '' : 's'}${d.total > d.guests.length ? `, showing the first ${d.guests.length}` : ''}</p>
      ${table(['Guest', 'Contact', '#Stays', '#Nights', '#Spend (UGX)', 'Last stay', 'Marketing'], d.guests.map((g) => `<tr><td><a href="#guest/${g.id}">${esc(guestName(g))}</a>${g.vip ? ' ' + pill('VIP', 'warn') : ''}${g.in_house ? ' ' + pill('In-house', 'ink') : ''}${g.tags.length ? `<br><span class="small muted">${g.tags.map(esc).join(', ')}</span>` : ''}</td>
        <td class="small">${esc(g.email || '')}<br>${esc(g.phone || '')}</td><td class="num">${g.stays}</td><td class="num">${g.nights}</td><td class="num">${num(g.spend)}</td><td>${g.last_stay ? fdate(g.last_stay) : g.next_arrival ? `Arrives ${fdate(g.next_arrival)}` : ''}</td><td>${consentPill(g)}</td></tr>`), 'No guests match.')}</div>`;
  };

  VIEWS.guest = async (id) => {
    const p = await GET(`/crm/guests/${id}`);
    if (p.redirect) { location.replace(`#guest/${p.redirect}`); return ''; }
    const g = p.guest; ui.guest = p;
    const m = CAN['guests.manage'], mk = CAN['marketing.manage'];
    return `<div class="page-head"><div><p class="sub"><a href="#guests">← Guest profiles</a></p><h1 class="page">${esc(guestName(g))} ${g.vip ? pill('VIP', 'warn') : ''}</h1><p class="sub">${consentPill(g)} ${waPill(g)} ${g.consent_at && g.marketing_consent ? `<span class="small muted">since ${fdate(g.consent_at)} (${esc(String(g.consent_source || '').replace('_', ' '))})</span>` : ''}</p></div>
      <div class="row">${m && !g.erased_at ? `<button class="btn btn-ghost" data-action="guest-edit">Edit</button>${g.marketing_consent && !g.unsubscribed_at ? '<button class="btn btn-ghost" data-action="guest-consent" data-c="0">Withdraw consent</button>' : '<button class="btn btn-ghost" data-action="guest-consent" data-c="1">Record consent</button>'}` : ''}${CAN['messages.use'] && g.phone && !g.erased_at ? `<button class="btn" data-action="wa-open" data-guest="${g.id}">WhatsApp</button>` : ''}
        ${mk && !g.erased_at ? `<a class="btn btn-ghost" href="/api/crm/guests/${g.id}/export" download>Export data</a><button class="btn btn-bad" data-action="guest-erase">Erase</button>` : ''}</div></div>
      <div class="grid g4"><div class="card kpi"><span>Stays</span><b>${g.stays}</b><small>${g.nights} nights</small></div><div class="card kpi"><span>Spend</span><b>${num(g.spend)}</b><small>UGX on their bills</small></div>
        <div class="card kpi"><span>Last stay</span><b>${g.in_house ? 'In-house now' : g.last_stay ? fdate(g.last_stay) : '—'}</b><small>${g.next_arrival ? `next arrival ${fdate(g.next_arrival)}` : ''}</small></div><div class="card kpi"><span>Average per stay</span><b>${g.stays ? num(g.spend / g.stays) : '—'}</b><small>UGX</small></div></div>
      <div class="grid g2 mt"><div class="card"><h2 class="sec">Details</h2>${g.allergies ? `<p class="note err"><b>Allergies:</b> ${esc(g.allergies)}</p>` : ''}<dl class="kv"><dt>Name</dt><dd>${esc([g.title, g.first_name, g.last_name].filter(Boolean).join(' '))}</dd><dt>Email</dt><dd>${esc(g.email || '–')}</dd><dt>Phone</dt><dd>${esc([g.phone, g.phone2].filter(Boolean).join(' · ') || '–')}</dd>
        <dt>Address</dt><dd>${esc([g.address, g.city, g.country].filter(Boolean).join(', ') || '–')}</dd><dt>Work</dt><dd>${esc([g.occupation, g.employer].filter(Boolean).join(', ') || '–')}</dd><dt>Language</dt><dd>${esc(g.language || '–')}</dd>
        <dt>Contact by</dt><dd>${(g.contact_prefs || []).map((k) => CONTACT_L[k]).join(', ') || '–'}</dd><dt>Stay preferences</dt><dd>${esc(prefSummary(g) || '–')}</dd><dt>Anniversary</dt><dd>${g.anniversary ? fdate(g.anniversary) : '–'}</dd><dt>Nationality</dt><dd>${esc(g.nationality || '–')}</dd>
        <dt>Birthday</dt><dd>${g.birth_date ? fdate(g.birth_date) : '–'}</dd><dt>Tags</dt><dd>${g.tags.length ? g.tags.map(esc).join(', ') : '–'}</dd><dt>Notes</dt><dd>${esc(g.notes || '–')}</dd></dl></div>
        <div class="card"><h2 class="sec">Stays</h2>${table(['Booking', 'Dates', 'Room', '#Spend'], p.stays.map((s) => `<tr><td><a href="#res/${s.id}">${esc(s.code)}</a><br>${statusPill(s.status)} <span class="small muted">${esc(s.source)}</span></td><td>${fdate(s.arrival)} → ${fdate(s.departure)}</td><td>${esc(s.room ? `${s.room} · ` : '')}${esc(s.room_type)}</td><td class="num">${num(s.spend)}</td></tr>`), 'No stays yet.')}</div></div>
      ${p.possible_duplicates.length && m ? `<div class="card mt"><h2 class="sec">Possible duplicates</h2><p class="small muted">Same name, email or phone. Merging moves their stays and missing details into this profile.</p>
        ${table(['Profile', 'Email', 'Phone', ''], p.possible_duplicates.map((d) => `<tr><td><a href="#guest/${d.id}">${esc(guestName(d))}</a></td><td>${esc(d.email || '')}</td><td>${esc(d.phone || '')}</td><td class="right"><button class="btn btn-sm" data-action="guest-merge" data-id="${d.id}">Merge into this profile</button></td></tr>`))}</div>` : ''}
      <div class="card mt"><h2 class="sec">Emails sent</h2>${table(['Date', 'Type', 'Subject', 'Status'], p.emails.map((e) => `<tr><td>${ftime(e.created_at)}</td><td>${esc(KIND[e.kind] || e.kind)}</td><td>${esc(e.subject)}</td><td>${pill(...MAIL_ST[e.status])}</td></tr>`), 'None yet.')}</div>`;
  };

  VIEWS.campaigns = async () => {
    const list = await GET('/crm/campaigns');
    return `<div class="page-head"><div><h1 class="page">Campaigns</h1><p class="sub">Email offers and news to past guests. Only guests who agreed to marketing receive them, and every email has an unsubscribe link.</p></div><a class="btn btn-gold" href="#campaign/new">+ New campaign</a></div>
      <div class="card">${table(['Campaign', 'Status', '#Recipients', '#Delivered', '#Failed', '#Unsubscribed'], list.map((c) => `<tr><td><a href="#campaign/${c.id}">${esc(c.name)}</a><br><span class="small muted">${esc(c.subject)}</span></td>
        <td>${c.status === 'sent' ? `${pill('Sent', 'ok')}<br><span class="small muted">${ftime(c.sent_at)} · ${esc(c.sent_by_name || '')}</span>` : pill('Draft')}</td><td class="num">${c.recipients ?? ''}</td><td class="num">${c.status === 'sent' ? c.delivered : ''}</td><td class="num">${c.status === 'sent' ? c.failed : ''}</td><td class="num">${c.status === 'sent' ? c.unsubscribed : ''}</td></tr>`), 'No campaigns yet.')}</div>`;
  };
  VIEWS.campaign = async (id) => {
    const x = id && id !== 'new' ? await GET(`/crm/campaigns/${id}`) : null;
    const c = x?.campaign || { name: '', subject: '', body: 'Dear {first_name},\n\n\n\nWith warm regards,\n{property}', segment: {}, status: 'draft' };
    const sent = c.status === 'sent';
    const aud = ui.audience && ui.audience.id === (x ? c.id : 'new') ? ui.audience.a : x?.audience;
    return `<div class="page-head"><div><p class="sub"><a href="#campaigns">← Campaigns</a></p><h1 class="page">${x ? esc(c.name) : 'New campaign'}</h1><p class="sub">${sent ? `Sent ${ftime(c.sent_at)} to ${c.recipients} guests` : 'Draft'}</p></div></div>
      <form class="form" data-form="campaign" data-id="${x ? c.id : ''}"><fieldset ${sent ? 'disabled' : ''} class="plain">
      <div class="grid g2"><div class="card"><h2 class="sec">Message</h2><label>Campaign name (for you)<input name="name" value="${esc(c.name)}" required maxlength="120"></label>
        <label>Subject<input name="subject" value="${esc(c.subject)}" required maxlength="200"></label><label>Message<textarea name="body" rows="12" required>${esc(c.body)}</textarea></label>
        <p class="small muted">Placeholders: {first_name} {last_name} {property} {review_link}. Web addresses become links. The unsubscribe link is added automatically.</p></div>
      <div class="card"><h2 class="sec">Who receives it</h2>${SEG_FIELDS(c.segment)}
        ${aud ? `<p class="note"><b>${aud.recipients}</b> guest${aud.recipients === 1 ? '' : 's'} will receive it (${aud.matching} match, the rest have not agreed to marketing or have no email).${aud.sample.length ? `<br><span class="small">${aud.sample.map(esc).join(', ')}${aud.recipients > aud.sample.length ? '…' : ''}</span>` : ''}</p>` : ''}
        ${sent ? '' : '<div class="actions"><button class="btn btn-ghost" name="act" value="audience">Check audience</button><button class="btn btn-gold" name="act" value="save">Save draft</button></div>'}</div></div></fieldset></form>
      ${x && !sent ? `<div class="card mt"><h2 class="sec">Send</h2><form class="form row" data-form="campaign-test" data-id="${c.id}"><label>Send a test to<input type="email" name="to" required placeholder="you@hotel.com"></label><button class="btn btn-ghost">Send test</button></form>
        <div class="actions"><button class="btn btn-gold" data-action="campaign-send" data-id="${c.id}">Send to ${aud ? aud.recipients : ''} guests</button></div></div>` : ''}`;
  };

  VIEWS.guestemails = async () => {
    const d = await GET('/crm/settings');
    const tpl = (t) => `<div class="card"><form class="form" data-form="guest-template" data-key="${t.key}"><div class="row between"><h2 class="sec">${t.key === 'pre_arrival' ? 'Before arrival' : 'After the stay (thank you & review)'}</h2>${t.enabled ? pill('On', 'ok') : pill('Off')}</div>
      <div class="two"><label class="row"><input type="checkbox" name="enabled" value="1" ${t.enabled ? 'checked' : ''}> Send automatically</label><label>${t.key === 'pre_arrival' ? 'Days before arrival' : 'Days after departure'}<input type="number" name="days" min="0" max="30" value="${t.days}"></label></div>
      <label>Subject<input name="subject" value="${esc(t.subject)}" required></label><label>Message<textarea name="body" rows="10" required>${esc(t.body)}</textarea></label>
      <p class="small muted">Placeholders: {first_name} {last_name} {property} {arrival} {departure} {code} {check_in_time} {review_link}.${t.key === 'post_stay' ? ' Guests who unsubscribed do not receive it.' : ' Sent to every guest with an email: it is about their booking.'}</p>
      <div class="actions"><button class="btn btn-gold">Save</button></div></form></div>`;
    return `<div class="page-head"><div><h1 class="page">Automatic guest emails</h1><p class="sub">Sent once per stay, after each night audit. Use them to sell extras before arrival and to collect reviews after.</p></div></div>
      <div class="card"><form class="form" data-form="crm-settings"><div class="two"><label>Public web address of this system<input name="public_url" value="${esc(d.settings.public_url || '')}" placeholder="https://pms.yourhotel.com"></label>
        <label>Review page<input name="review_url" value="${esc(d.settings.review_url || '')}" placeholder="Your Google, TripAdvisor or Booking.com review link"></label></div>
        <p class="small muted">The web address is used for unsubscribe links, which marketing emails must carry. The review page fills {review_link}.</p><div class="actions"><button class="btn btn-gold">Save</button></div></form></div>
      <div class="grid g2 mt">${d.templates.map(tpl).join('')}</div>`;
  };

  Object.assign(OPS_A, {
    'guest-edit': () => {
      const g = ui.guest.guest;
      modal(`Edit ${guestName(g)}`, `<form class="form" data-form="ops-modal"><div class="two"><label>First name<input name="first_name" value="${esc(g.first_name)}" required></label><label>Last name<input name="last_name" value="${esc(g.last_name)}"></label></div>
        <div class="two"><label>Email<input type="email" name="email" value="${esc(g.email || '')}"></label><label>Phone<input name="phone" value="${esc(g.phone || '')}"></label></div>
        <div class="three"><label>Nationality<input name="nationality" value="${esc(g.nationality || '')}"></label><label>Birthday<input type="date" name="birth_date" value="${esc(g.birth_date || '')}"></label><label class="row"><input type="checkbox" name="vip" value="1" ${g.vip ? 'checked' : ''}> VIP</label></div>
        <label>Tags (comma separated)<input name="tags" value="${esc(g.tags.join(', '))}" placeholder="corporate, honeymoon, repeat"></label>
        <label>Preferences<textarea name="preferences" rows="2" placeholder="Room, pillows, dietary needs…">${esc(g.preferences || '')}</textarea></label><label>Notes<textarea name="notes" rows="2">${esc(g.notes || '')}</textarea></label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await PUT(`/crm/guests/${g.id}`, { ...v, vip: !!v.vip }); return 'Profile saved.'; });
    },
    'guest-consent': async (d) => {
      const yes = d.c === '1';
      if (!confirm(yes ? 'Record that this guest agreed to receive marketing emails?' : 'Record that this guest no longer wants marketing emails?')) return;
      await POST(`/crm/guests/${ui.guest.guest.id}/consent`, { consent: yes }); toast(yes ? 'Consent recorded.' : 'Consent withdrawn.'); render();
    },
    'guest-merge': async (d) => { if (!confirm('Merge that profile into this one? Its stays and details move here. This cannot be undone.')) return; await POST(`/crm/guests/${ui.guest.guest.id}/merge`, { duplicate_id: Number(d.id) }); toast('Profiles merged.'); render(); },
    'guest-erase': async () => {
      if (!confirm('Erase this guest\'s personal details? Name, contacts, ID and preferences are removed for good. Bills and accounts are kept as the law requires.')) return;
      await POST(`/crm/guests/${ui.guest.guest.id}/erase`); toast('Personal details erased.'); render();
    },
    'campaign-send': async (d) => { if (!confirm('Send this campaign now? It cannot be recalled.')) return; const r = await POST(`/crm/campaigns/${d.id}/send`); toast(`Sending to ${r.recipients} guests.`); render(); },
  });
  Object.assign(OPS_FORMS, {
    'guest-filter': (v) => { ui.q.gf = v; render(); },
    campaign: async (v, form, sub) => {
      const id = form.dataset.id, segment = segFrom(v);
      if (sub?.value === 'audience') { ui.audience = { id: id ? Number(id) : 'new', a: await POST('/crm/audience', { segment }) }; ui.campaignDraft = v; const html = await VIEWS.campaign(id || 'new'); $('#view').innerHTML = html; restoreDraft(v); return; }
      const c = id ? await PUT(`/crm/campaigns/${id}`, { name: v.name, subject: v.subject, body: v.body, segment }) : await POST('/crm/campaigns', { name: v.name, subject: v.subject, body: v.body, segment });
      ui.audience = null; toast('Draft saved.'); if (!id) location.hash = `#campaign/${c.id}`; else render();
    },
    'campaign-test': async (v, form) => { await POST(`/crm/campaigns/${form.dataset.id}/test`, { to: v.to }); toast('Test queued. It goes out within a minute (or press Send waiting emails now under Department reports).'); },
    'crm-settings': async (v) => { await PUT('/crm/settings', v); toast('Saved.'); render(); },
    'guest-template': async (v, form) => { await PUT(`/crm/templates/${form.dataset.key}`, { ...v, enabled: !!v.enabled, days: Number(v.days) }); toast('Saved.'); render(); },
  });
  // keep what was typed when the audience is re-checked on an unsaved campaign
  function restoreDraft(v) { const f = $('form[data-form=campaign]'); if (!f) return; for (const [k, val] of Object.entries(v)) { const el = f.elements[k]; if (el && el.type !== 'submit') el.value = val; } }

  /* ---------- Phase 10: analytics, registration, room moves, letterhead printing, sample data ---------- */
  // validated categorical palette (fixed order) — revenue arms always keep their colour
  const VZ = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4'];
  const ARM_COLOR = { rooms: VZ[0], fnb: VZ[1], amenities: VZ[2], events: VZ[3], other: VZ[4] };
  const pct1 = (v) => `${(Math.round((Number(v) || 0) * 1000) / 10).toFixed(1)}%`;
  const shortUgx = (n) => { const a = Math.abs(n); return (n < 0 ? '−' : '') + (a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M` : a >= 1e3 ? `${Math.round(a / 1e3)}k` : String(Math.round(a))); };
  const CHARTS = {};
  let chartSeq = 0;
  const niceMax = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };

  /** Line chart (one y-axis), crosshair tooltip on hover, legend above and the last value labelled. */
  function lineChart({ labels, series, fmt = shortUgx, fmtFull = (v) => ugx(v), max: fixedMax, height = 220, width = 640 }) {
    const id = `c${++chartSeq}`, W = width, H = height, L = 52, Rm = 60, T = 12, B = 26;
    const vals = series.flatMap((s) => s.values.filter((v) => v != null));
    const max = fixedMax ?? niceMax(Math.max(0, ...vals)), n = labels.length;
    const x = (i) => L + (n <= 1 ? (W - L - Rm) / 2 : (i * (W - L - Rm)) / (n - 1)), y = (v) => T + (H - T - B) * (1 - v / max);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
    const every = Math.max(1, Math.ceil(n / 7));
    let svg = `<svg class="viz" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.name).join(' and '))} per day">`;
    svg += ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - Rm}" y1="${y(t)}" y2="${y(t)}"/><text class="ax" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('');
    svg += labels.map((l, i) => (i % every === 0 || i === n - 1 ? `<text class="ax" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(fdate(l).replace(/^\w+ /, ''))}</text>` : '')).join('');
    for (const s of series) {
      const pts = s.values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`));
      const segs = []; let cur = [];
      for (const p of pts) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }
      if (cur.length) segs.push(cur);
      svg += segs.map((sg) => (sg.length > 1 ? `<polyline class="ln" points="${sg.join(' ')}" stroke="${s.color}"/>` : `<circle cx="${sg[0].split(',')[0]}" cy="${sg[0].split(',')[1]}" r="4" fill="${s.color}"/>`)).join('');
      const li = s.values.map((v, i) => [v, i]).filter(([v]) => v != null).pop();
      if (li) svg += `<circle cx="${x(li[1])}" cy="${y(li[0])}" r="4" fill="${s.color}" class="ring"/><text class="lbl" x="${x(li[1]) + 8}" y="${y(li[0]) + 4}">${esc(fmt(li[0]))}</text>`;
    }
    svg += `<line class="xh" id="${id}-xh" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>`;
    svg += `<rect class="hit" data-chart="${id}" x="${L}" y="${T}" width="${W - L - Rm}" height="${H - T - B}" fill="transparent"/></svg>`;
    CHARTS[id] = { labels, series, n, L, W, Rm, fmtFull, x };
    const legend = series.length > 1 ? `<div class="legend viz-legend">${series.map((s) => `<span><i class="sw" data-c="${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
    return `${legend}<div class="viz-wrap">${svg}</div>`;
  }
  /** Horizontal bars with the value written beside every bar. */
  function hBars(rows, { fmt = (v) => num(v), max: fixedMax } = {}) {
    const W = 640, rowH = 34, L = 150, Rm = 120, H = rows.length * rowH + 4;
    const max = fixedMax ?? Math.max(1, ...rows.map((r) => r.value));
    const svg = rows.map((r, i) => {
      const w = Math.max(0, ((W - L - Rm) * r.value) / max), yy = i * rowH + 6;
      return `<text class="cat" x="${L - 10}" y="${yy + 15}" text-anchor="end">${esc(r.label)}</text>
        <rect x="${L}" y="${yy + 2}" width="${W - L - Rm}" height="18" rx="4" class="track"/>${w > 0 ? `<rect x="${L}" y="${yy + 2}" width="${Math.max(4, w)}" height="18" rx="4" fill="${r.color}"/>` : ''}
        <text class="val" x="${L + Math.max(4, w) + 8}" y="${yy + 15}">${esc(r.display ?? fmt(r.value))}</text>`;
    }).join('');
    return `<div class="viz-wrap"><svg class="viz" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(rows.map((r) => `${r.label} ${r.display ?? fmt(r.value)}`).join(', '))}">${svg}</svg></div>`;
  }
  // hover: crosshair + tooltip for line charts
  document.addEventListener('mousemove', (e) => {
    const hit = e.target.closest?.('rect.hit');
    const tip = $('#viz-tip');
    if (!hit) { if (tip && !tip.hidden) { tip.hidden = true; document.querySelectorAll('line.xh').forEach((l) => l.setAttribute('visibility', 'hidden')); } return; }
    const c = CHARTS[hit.dataset.chart]; if (!c) return;
    const svg = hit.ownerSVGElement, box = svg.getBoundingClientRect(), vx = ((e.clientX - box.left) / box.width) * c.W;
    const i = Math.max(0, Math.min(c.n - 1, Math.round(((vx - c.L) / (c.W - c.L - c.Rm)) * (c.n - 1))));
    const xh = svg.querySelector('line.xh'); xh.setAttribute('x1', c.x(i)); xh.setAttribute('x2', c.x(i)); xh.setAttribute('visibility', 'visible');
    let t = tip; if (!t) { t = document.createElement('div'); t.id = 'viz-tip'; t.className = 'viz-tip'; document.body.append(t); }
    t.innerHTML = `<b>${esc(fdate(c.labels[i]))}</b>${c.series.map((s) => `<div><i class="sw" data-c="${s.color}"></i>${esc(s.name)}: <b>${s.values[i] == null ? '—' : esc(c.fmtFull(s.values[i]))}</b></div>`).join('')}`;
    t.querySelectorAll('i.sw').forEach((sw) => { sw.style.background = sw.dataset.c; });
    t.hidden = false;
    t.style.left = `${Math.min(window.innerWidth - t.offsetWidth - 8, e.clientX + 14)}px`; t.style.top = `${e.clientY + 14}px`;
  });
  // legend swatches take their colour from data-c (inline style attributes are blocked by the page's security policy)
  const paintSwatches = () => document.querySelectorAll('#view i.sw[data-c]').forEach((sw) => { sw.style.background = sw.dataset.c; });

  async function analyticsSection() {
    const p = cur('an', '30');
    const bd = SETTINGS.business_date, to = addDays(bd, -1), from = addDays(to, -(Number(p) - 1));
    const a = await GET(`/analytics?from=${from}&to=${to}`);
    const t = a.totals, armsTotal = a.arms.reduce((s, x) => s + x.amount, 0) || 1;
    const lvl = (o) => (o >= 0.85 ? 4 : o >= 0.65 ? 3 : o >= 0.45 ? 2 : o >= 0.2 ? 1 : 0);
    return `<div class="row between mt"><h2 class="sec mt0">Performance: ${fdate(a.from)} → ${fdate(a.to)}</h2>${tabs('an', [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']], '30')}</div>
      ${!a.audited_days ? '<p class="note">No night audit has closed a day in this period yet, so there is nothing to show. Run the night audit, or add sample data under Settings to explore.</p>' : ''}
      <div class="grid g4">
        <div class="card kpi"><span>Revenue</span><b>${shortUgx(t.income)}</b><small>UGX ${num(t.income)} excl. VAT</small></div>
        <div class="card kpi"><span>Expenses</span><b>${shortUgx(t.expenses)}</b><small>UGX ${num(t.expenses)}</small></div>
        <div class="card kpi"><span>Result</span><b class="${t.net < 0 ? 'err' : ''}">${shortUgx(t.net)}</b><small>${t.income ? `${pct1(t.net / t.income)} of revenue` : 'UGX'}</small></div>
        <div class="card kpi"><span>Money collected</span><b>${shortUgx(t.collected)}</b><small>cash, cards, mobile money, transfers</small></div>
        <div class="card kpi"><span>Occupancy</span><b>${pct1(t.occupancy)}</b><small>${num(t.rooms_sold)} of ${num(t.available)} room nights</small></div>
        <div class="card kpi"><span>Average room rate</span><b>${shortUgx(t.adr)}</b><small>RevPAR UGX ${num(t.revpar)}</small></div>
        <div class="card kpi"><span>Average stay</span><b>${t.avg_stay}</b><small>nights · ${t.stays} stays, ${t.no_shows} no-shows</small></div>
        <div class="card kpi"><span>Restaurant & bar</span><b>${shortUgx(t.fnb_avg_check)}</b><small>average bill · ${num(t.fnb_checks)} bills, ${num(t.fnb_covers)} covers</small></div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h2 class="sec">Revenue by department</h2>${hBars(a.arms.map((x) => ({ label: x.label, value: x.amount, color: ARM_COLOR[x.key], display: `${shortUgx(x.amount)} · ${pct1(x.amount / armsTotal)}` })))}
          <p class="small muted">Excluding VAT, from the accounts.</p></div>
        <div class="card"><h2 class="sec">Rooms today</h2>
          <div class="grid g4 mini"><div><b>${a.today.occupied}</b><span>Occupied</span></div><div><b>${a.today.vacant_clean}</b><span>Vacant, clean</span></div><div><b>${a.today.vacant_dirty}</b><span>Vacant, to clean</span></div><div><b>${a.today.ooo}</b><span>Out of order</span></div></div>
          <p class="small">${pct1(a.today.occupancy)} occupied tonight · ${a.today.guests} guests in-house</p>
          <h3 class="sub3">Next 7 nights (booked so far)</h3>${hBars(a.forecast.map((f) => ({ label: fdate(f.date), value: f.occupancy, color: VZ[0], display: `${pct1(f.occupancy)} · ${f.rooms} rooms` })), { max: 1 })}</div>
      </div>
      <div class="card mt"><h2 class="sec">Income and expenses per day</h2>
        ${lineChart({ labels: a.daily.map((d) => d.date), series: [{ name: 'Income', color: VZ[0], values: a.daily.map((d) => d.income) }, { name: 'Expenses', color: VZ[1], values: a.daily.map((d) => d.expenses) }], width: 1200, height: 300 })}
        <details class="no-print"><summary class="small">Show as a table</summary>${table(['Day', '#Income', '#Expenses', '#Result', '#Collected'], a.daily.slice().reverse().map((d) => `<tr><td>${fdate(d.date)}</td><td class="num">${num(d.income)}</td><td class="num">${num(d.expenses)}</td><td class="num ${d.net < 0 ? 'err' : ''}">${num(d.net)}</td><td class="num">${num(d.collected)}</td></tr>`))}</details>
        <p class="small muted">Salaries, rent and similar monthly costs show on the day they are paid.</p></div>
      <div class="grid g2 mt">
        <div class="card"><h2 class="sec">Occupancy per night</h2>${lineChart({ labels: a.daily.map((d) => d.date), series: [{ name: 'Occupancy', color: VZ[0], values: a.daily.map((d) => d.occupancy) }], fmt: (v) => `${Math.round(v * 100)}%`, fmtFull: pct1, max: 1, height: 200 })}</div>
        <div class="card"><h2 class="sec">Occupancy by room type</h2>${hBars(a.room_types.map((rt) => ({ label: rt.name, value: rt.occupancy, color: VZ[0], display: `${pct1(rt.occupancy)} · ${rt.nights} nights · ${shortUgx(rt.revenue)}` })), { max: 1 })}</div>
      </div>
      <div class="card mt"><h2 class="sec">Room by room</h2><p class="small muted">Share of nights each room was sold in the period. Darker = busier.</p>
        <div class="room-heat">${a.rooms.map((r) => `<div class="rh l${lvl(r.occupancy)}" title="Room ${esc(r.number)}: ${r.nights} nights, UGX ${num(r.revenue)}"><b>${esc(r.number)}</b><span>${Math.round(r.occupancy * 100)}%</span></div>`).join('')}</div>
        <div class="legend heat-legend small"><span class="rh l0"></span>under 20% <span class="rh l1"></span>20–45% <span class="rh l2"></span>45–65% <span class="rh l3"></span>65–85% <span class="rh l4"></span>85%+</div></div>
      <div class="grid g3 mt">
        <div class="card"><h2 class="sec">Where bookings come from</h2>${table(['Source', '#Stays', '#Nights'], a.sources.map((s) => `<tr><td>${esc(s.source)}</td><td class="num">${s.bookings}</td><td class="num">${s.nights}</td></tr>`))}</div>
        <div class="card"><h2 class="sec">How guests pay</h2>${table(['Method', '#UGX'], a.methods.map((m) => `<tr><td>${esc(METHOD[m.method] || (m.method === 'room' ? 'Charged to room' : m.method))}</td><td class="num">${num(m.amount)}</td></tr>`))}</div>
        <div class="card"><h2 class="sec">Biggest costs</h2>${table(['Account', '#UGX'], a.expenses_by_account.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${num(x.amount)}</td></tr>`))}</div>
      </div>`;
  }

  /* ---------- letterhead for printing ---------- */
  function letterhead(title, meta = []) {
    const s = SETTINGS;
    const contacts = [s.contact_phone, s.contact_email, s.website].filter(Boolean).map(esc).join(' · ');
    return `<div class="only-print letterhead"><div class="lh-left">${s.logo ? `<img class="lh-logo" src="${esc(s.logo)}" alt="">` : ''}<div><div class="lh-name">${esc(s.property_name)}</div>
      ${s.legal_name ? `<div class="lh-legal">${esc(s.legal_name)}</div>` : ''}${s.address ? `<div class="lh-addr">${esc(s.address)}</div>` : ''}${contacts ? `<div class="lh-addr">${contacts}</div>` : ''}${s.tin ? `<div class="lh-addr">TIN ${esc(s.tin)}</div>` : ''}</div></div>
      <div class="lh-right"><div class="lh-title">${esc(title)}</div>${meta.map(([k, v]) => `<div><span>${esc(k)}</span> ${esc(v)}</div>`).join('')}<div><span>Printed</span> ${esc(new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))} by ${esc(ME.full_name)}</div></div></div>`;
  }
  // views that print a report: every page except the ones that are only for working (POS, set-up forms…)
  const NO_PRINT = new Set(['assistant', 'cards', 'library', 'spa', 'club', 'check', 'inbox', 'whatsapp', 'pos', 'check', 'kitchen', 'menu', 'settings', 'users', 'plans', 'channels', 'bookingengine', 'eventedit', 'campaign', 'guestemails', 'beo', 'payslip', 'res']);
  function addPrinting(view) {
    if (NO_PRINT.has(view)) return;
    const head = $('#view .page-head');
    if (!head) return;
    if (!head.querySelector('[data-action=print]')) {
      let row = head.querySelector(':scope > .row');
      if (!row) { row = document.createElement('div'); row.className = 'row'; head.append(row); }
      row.insertAdjacentHTML('beforeend', '<button class="btn btn-ghost" data-action="print">Print</button>');
    }
    if (!$('#view .letterhead')) $('#view').insertAdjacentHTML('afterbegin', letterhead($('#view h1.page')?.textContent?.trim() || '', [['Business date', fdateLong(SETTINGS.business_date)]]));
  }

  /* ---------- guest registration, moves, extensions ---------- */
  const PURPOSE = { business: 'Business', leisure: 'Leisure / holiday', conference: 'Conference / event', transit: 'Transit', other: 'Other' };
  const GENDER = { female: 'Female', male: 'Male', other: 'Other' };
  const ID_TYPES = ['National ID', 'Passport', 'Driving permit', 'Refugee ID', 'Other'];
  function registrationFields(r) {
    return `<fieldset class="plain"><legend class="sub3">Guest</legend>
      <div class="three"><label>First name<input name="first_name" value="${esc(r.first_name || '')}" required maxlength="80"></label><label>Last name<input name="last_name" value="${esc(r.last_name || '')}" maxlength="80"></label><label>Gender<select name="gender">${opts([['', '–'], ...Object.entries(GENDER)], r.gender || '')}</select></label></div>
      <div class="three"><label>Phone<input name="phone" value="${esc(r.phone || '')}" maxlength="40"></label><label>Email<input name="email" type="email" value="${esc(r.email || '')}" maxlength="120"></label><label>Date of birth<input name="birth_date" type="date" value="${esc(r.birth_date || '')}"></label></div>
      <div class="two"><label>Nationality<input name="nationality" value="${esc(r.nationality || '')}" maxlength="60"></label><label>Home address<input name="address" value="${esc(r.address || '')}" maxlength="300"></label></div>
      <label class="row small"><input type="checkbox" name="whatsapp_opt_in" value="1" ${r.whatsapp_opt_in ? 'checked' : ''}> The guest agrees to receive WhatsApp messages about their stay on this number${r.whatsapp_opt_out_at ? ' <span class="muted">(they replied STOP earlier)</span>' : ''}</label></fieldset>
      <fieldset class="plain"><legend class="sub3">Identification</legend>
      <div class="two"><label>ID type<select name="id_type">${opts([['', '–'], ...ID_TYPES.map((x) => [x, x])], r.id_type || '')}</select></label><label>ID / passport number<input name="id_number" value="${esc(r.id_number || '')}" maxlength="60"></label></div>
      <div class="two"><label>Issued by (country / authority)<input name="id_issued_by" value="${esc(r.id_issued_by || '')}" maxlength="60"></label><label>Expiry date<input name="id_expiry" type="date" value="${esc(r.id_expiry || '')}"></label></div></fieldset>
      <fieldset class="plain"><legend class="sub3">This stay</legend>
      <div class="two"><label>Purpose of visit<select name="purpose">${opts([['', '–'], ...Object.entries(PURPOSE)], r.purpose || '')}</select></label><label>Vehicle registration<input name="vehicle_reg" value="${esc(r.vehicle_reg || '')}" maxlength="80"></label></div>
      <div class="two"><label>Coming from<input name="coming_from" value="${esc(r.coming_from || '')}" maxlength="80"></label><label>Going to<input name="going_to" value="${esc(r.going_to || '')}" maxlength="80"></label></div></fieldset>`;
  }
  const regBody = (v) => ({
    guest: { ...Object.fromEntries(['first_name', 'last_name', 'gender', 'phone', 'email', 'birth_date', 'nationality', 'address', 'id_type', 'id_number', 'id_issued_by', 'id_expiry'].map((k) => [k, v[k] || null])), whatsapp_opt_in: !!v.whatsapp_opt_in },
    stay: Object.fromEntries(['purpose', 'vehicle_reg', 'coming_from', 'going_to'].map((k) => [k, v[k] || null])),
  });

  Object.assign(OPS_A, {
    'reg-edit': async (d) => {
      const f = await GET(`/reservations/${d.id}`);
      modal(`Registration card · ${guestName(f.reservation)}`, `<form class="form" data-form="ops-modal">${registrationFields(f.reservation)}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { await PUT(`/reservations/${d.id}/registration`, regBody(v)); return 'Registration saved.'; });
    },
    'move-room': async (d) => {
      const [f, ro] = await Promise.all([GET(`/reservations/${d.id}`), GET(`/reservations/${d.id}/rooms`)]);
      const r = f.reservation;
      const free = ro.rooms.filter((x) => x.free && !x.current && x.hk_status !== 'out_of_order');
      const label = (x) => `${x.number} · ${x.type_name}${x.hk_status === 'dirty' ? ' (not cleaned)' : ''}`;
      modal(`Move ${guestName(r)} from room ${r.room_number}`, `<form class="form" data-form="ops-modal">
        <label>New room<select name="room_id" required>${opts(free.map((x) => [x.id, label(x)]))}</select></label>
        <label>Reason for the move<input name="reason" required maxlength="300" placeholder="e.g. AC not working, guest asked for a quieter room, upgrade"></label>
        <label>Nightly rate if the room type changes (UGX)<input name="rate" type="number" min="0" placeholder="Leave empty to keep ${num(r.rate)} (free upgrade)"></label>
        <label class="row"><input type="checkbox" name="allow_dirty" value="1"> Allow a room that has not been cleaned yet</label>
        <p class="small muted">Room ${esc(r.room_number)} goes to housekeeping to be cleaned. The move and reason are kept on the guest's bill history.</p>
        <div class="actions">${cancelBtn}<button class="btn btn-gold" ${free.length ? '' : 'disabled'}>Move guest</button></div></form>`,
      async (v) => { const x = await POST(`/reservations/${d.id}/move`, { room_id: Number(v.room_id), reason: v.reason, rate: v.rate === '' ? undefined : Number(v.rate), allow_dirty: !!v.allow_dirty }); return `Moved from room ${esc(x.from)} to room ${esc(x.to)}.`; });
    },
    'extend-stay': async (d) => {
      const f = await GET(`/reservations/${d.id}`);
      const r = f.reservation;
      modal(`Extend stay · ${guestName(r)}`, `<form class="form" data-form="ops-modal"><p>Now leaving <b>${fdateLong(r.departure)}</b> (${nights(r.arrival, r.departure)} nights).</p>
        <div class="two"><label>New departure date<input type="date" name="departure" min="${addDays(r.departure, 1)}" value="${addDays(r.departure, 1)}" required></label><label>Note (optional)<input name="note" maxlength="200" placeholder="e.g. meeting extended"></label></div>
        <p class="small muted">The extra nights are charged at ${ugx(r.rate)} per night by the night audit. Availability is checked for the extra nights.</p>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Extend</button></div></form>`,
      async (v) => { const notes = v.note ? [r.notes, `Extended to ${v.departure}: ${v.note}`].filter(Boolean).join('\n') : undefined; await PUT(`/reservations/${d.id}`, { departure: v.departure, ...(notes ? { notes } : {}) }); return `Stay extended to ${fdate(v.departure)}.`; });
    },
    'print-reg': () => { document.body.classList.add('print-reg'); window.print(); setTimeout(() => document.body.classList.remove('print-reg'), 500); },
    'demo-add': async () => {
      if (!confirm('Add 45 days of sample bookings, sales and expenses so you can explore the system? Only possible on a new system. You can remove it all later.')) return;
      await POST('/demo', { days: 45 }); toast('Creating sample data. This takes about a minute.'); pollDemo();
    },
    'demo-mark-test': () => modal('Mark as a test period', `<form class="form" data-form="ops-modal"><p>Everything already entered, and everything you enter from now on, counts as <b>test data</b>. When testing is over, Settings → Sample data → <b>Remove</b> deletes it all and starts fresh on today's date. Rooms, rates, menus, users and settings are kept.</p>
      <label>Type the property name to confirm: <b>${esc(SETTINGS.property_name)}</b><input name="confirm" required autocomplete="off"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Mark as test period</button></div></form>`,
    async (v) => { await POST('/demo/mark-test', { confirm: v.confirm }); await refreshSettings(); return 'Marked as a test period. Remove the test data from Settings → Sample data when you are done.'; }),
    'demo-remove': () => modal('Remove sample data and start fresh', `<form class="form" data-form="ops-modal"><p class="note err">This deletes <b>all</b> bookings, guests, bills, payments, restaurant sales, stock movements, accounts entries, events and expenses. Rooms, rates, menus, users and settings are kept. It cannot be undone.</p>
      <label>Type the property name to confirm: <b>${esc(SETTINGS.property_name)}</b><input name="confirm" required autocomplete="off"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Delete everything and start fresh</button></div></form>`,
    async (v) => { const r = await POST('/demo/remove', { confirm: v.confirm }); await refreshSettings(); return `Sample data removed. The system starts fresh on ${fdate(r.business_date)}.`; }),
  });
  async function pollDemo() {
    const s = await GET('/demo').catch(() => null);
    const el = $('#demo-progress');
    if (s && el) el.textContent = s.running ? `${s.step} (${Math.round((s.done / Math.max(1, s.total)) * 100)}%)…` : s.error ? `Stopped: ${s.error}` : '';
    if (s?.running) setTimeout(pollDemo, 2000);
    else if (s && !s.error) { await refreshSettings(); if (route().r === 'settings') render(); toast('Sample data ready. Open the Dashboard.'); }
    else if (s?.error) toast(s.error, true);
  }
  Object.assign(OPS_FORMS, {
    security: async (v) => { await PUT('/settings/security', { mfa_required_roles: Object.keys(v).filter((k) => k.startsWith('r_')).map((k) => k.slice(2)) }); await refreshSettings(); toast('Saved. These roles set up two-step sign-in at their next sign-in.'); render(); },
    letterhead: async (v, form) => {
      let logo;
      const file = form.querySelector('input[name=logo_file]').files[0];
      if (v.remove_logo) logo = null;
      else if (file) logo = await shrinkImage(file);
      await PUT('/settings/letterhead', { ...v, ...(logo !== undefined ? { logo } : {}) });
      await refreshSettings(); toast('Letterhead saved.'); render();
    },
  });
  // logos are resized in the browser so the stored image stays small
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { reject(new Error('Choose a PNG, JPG or WebP image.')); return; }
      const img = new Image(), reader = new FileReader();
      reader.onload = () => { img.src = reader.result; };
      reader.onerror = () => reject(new Error('That file could not be read.'));
      img.onload = () => {
        const scale = Math.min(1, 600 / img.width, 300 / img.height), c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let data = c.toDataURL('image/png');
        if (data.length > 380000) data = c.toDataURL('image/webp', 0.85);
        if (data.length > 380000) reject(new Error('That image is too large even after resizing. Use a simpler logo.')); else resolve(data);
      };
      img.onerror = () => reject(new Error('That file could not be read as an image.'));
      reader.readAsDataURL(file);
    });
  }

  // the dashboard: today at the front desk, then performance for managers
  const dashToday = VIEWS.dashboard;
  VIEWS.dashboard = async () => (await dashToday()) + (CAN['reports.view'] ? await analyticsSection() : '');

  const A = {

    clock: async (d) => { await POST('/hr/me/clock', { action: d.a }); toast(d.a === 'in' ? 'Signed in.' : 'Signed out.'); render(); },
    'my-leave': async () => {
      const setup = await hrSetup();
      modal('Request leave', `<form class="form" data-form="my-leave"><label>Type<select name="type">${opts(setup.leave_types.map((t) => [t.code, t.name]), 'annual')}</select></label>
        <div class="two"><label>From<input type="date" name="from_date" required min="${SETTINGS.business_date}"></label><label>To<input type="date" name="to_date" required min="${SETTINGS.business_date}"></label></div><label>Reason<input name="reason" maxlength="300"></label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Send request</button></div></form>`, async (v) => { await POST('/hr/me/leave', v); return 'Leave requested. Your manager will be asked to approve it.'; });
    },
    'hr-leave': async (d) => {
      const setup = await hrSetup();
      modal('Record leave', `<form class="form" data-form="hr-leave"><label>Type<select name="type">${opts(setup.leave_types.map((t) => [t.code, t.name]), 'annual')}</select></label>
        <div class="two"><label>From<input type="date" name="from_date" required></label><label>To<input type="date" name="to_date" required></label></div><label>Reason<input name="reason" maxlength="300"></label>
        <p class="note">A manager still approves it under People → Leave.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`, async (v) => { await POST('/hr/leave', { ...v, employee_id: Number(d.id) }); return 'Leave recorded for approval.'; });
    },
    'leave-cancel': async (d) => { if (!confirm('Cancel this leave request?')) return; await POST(`/hr/leave/${d.id}/cancel`); toast('Leave cancelled.'); render(); },
    'leave-decide': (d) => {
      if (d.d === 'approved') return POST(`/hr/leave/${d.id}/decide`, { decision: 'approved' }).then(() => { toast('Leave approved.'); render(); });
      modal('Reject leave', `<form class="form" data-form="leave-reject"><label>Reason (shown to the employee)<input name="note" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Reject</button></div></form>`, async (v) => { await POST(`/hr/leave/${d.id}/decide`, { decision: 'rejected', note: v.note }); return 'Leave rejected.'; });
    },
    'emp-edit': async (d) => {
      const [setup, unlinked] = await Promise.all([hrSetup(), GET('/hr/users-unlinked').catch(() => [])]);
      const e = d.id ? (await GET(`/hr/employees/${d.id}`)).employee : null;
      const users = e?.user_id ? [[e.user_id, e.username], ...unlinked.map((u) => [u.id, `${u.full_name} (${u.username})`])] : unlinked.map((u) => [u.id, `${u.full_name} (${u.username})`]);
      const sd = (x) => (x ? String(x).slice(0, 10) : '');
      modal(e ? `Edit ${empName(e)}` : 'New employee', `<form class="form" data-form="emp"><div class="three"><label>First name<input name="first_name" value="${esc(e?.first_name || '')}" required></label><label>Last name<input name="last_name" value="${esc(e?.last_name || '')}" required></label><label>Gender<select name="gender">${opts([['', '–'], ['female', 'Female'], ['male', 'Male']], e?.gender || '')}</select></label></div>
        <div class="three"><label>Date of birth<input type="date" name="date_of_birth" value="${sd(e?.date_of_birth)}"></label><label>Phone<input name="phone" value="${esc(e?.phone || '')}"></label><label>Email<input name="email" type="email" value="${esc(e?.email || '')}"></label></div>
        <div class="three"><label>National ID (NIN)<input name="nin" value="${esc(e?.nin || '')}"></label><label>TIN<input name="tin" value="${esc(e?.tin || '')}"></label><label>NSSF number<input name="nssf_no" value="${esc(e?.nssf_no || '')}"></label></div>
        <div class="three"><label>Department<select name="department">${opts(setup.departments.map((x) => [x, x]), e?.department)}</select></label><label>Job title<input name="job_title" value="${esc(e?.job_title || '')}" required></label><label>Type<select name="employment_type">${opts([['permanent', 'Permanent'], ['contract', 'Contract'], ['casual', 'Casual'], ['intern', 'Intern']], e?.employment_type)}</select></label></div>
        <div class="three"><label>Start date<input type="date" name="start_date" value="${sd(e?.start_date)}" required></label><label>Basic salary / month (UGX)<input name="basic_salary" type="number" min="0" value="${e?.basic_salary ?? ''}" required></label><label>Annual leave days<input name="annual_leave_days" type="number" min="0" max="60" value="${e?.annual_leave_days ?? 21}"></label></div>
        <div class="three"><label>Housing allowance<input name="housing_allowance" type="number" min="0" value="${e?.housing_allowance ?? 0}"></label><label>Transport allowance<input name="transport_allowance" type="number" min="0" value="${e?.transport_allowance ?? 0}"></label><label>Other allowance<input name="other_allowance" type="number" min="0" value="${e?.other_allowance ?? 0}"></label></div>
        <div class="three"><label>Paid by<select name="pay_method">${opts([['bank', 'Bank'], ['mobile_money', 'Mobile money'], ['cash', 'Cash']], e?.pay_method)}</select></label><label>Bank / account no.<span class="row"><input name="bank_name" value="${esc(e?.bank_name || '')}" placeholder="Bank"><input name="bank_account" value="${esc(e?.bank_account || '')}" placeholder="Account"></span></label><label>Mobile money number<input name="momo_number" value="${esc(e?.momo_number || '')}"></label></div>
        <div class="three"><label>End of probation<input type="date" name="probation_end" value="${sd(e?.probation_end)}"></label><label>Contract ends<input type="date" name="contract_end" value="${sd(e?.contract_end)}"></label><label>ID / passport expires<input type="date" name="id_expiry" value="${sd(e?.id_expiry)}"></label></div>
        <div class="two"><label>Home address<input name="address" value="${esc(e?.address || '')}" maxlength="300"></label><label>Marital status<select name="marital_status">${opts([['', '–'], ['single', 'Single'], ['married', 'Married'], ['divorced', 'Divorced'], ['widowed', 'Widowed']], e?.marital_status || '')}</select></label></div>
        <div class="three"><label>Next of kin<input name="next_of_kin_name" value="${esc(e?.next_of_kin_name || '')}" maxlength="120"></label><label>Relationship<input name="next_of_kin_relation" value="${esc(e?.next_of_kin_relation || '')}" maxlength="40" placeholder="Spouse, parent…"></label><label>Next of kin phone<input name="next_of_kin_phone" value="${esc(e?.next_of_kin_phone || '')}" maxlength="40"></label></div>
        <div class="two"><label>Emergency contact<input name="emergency_name" value="${esc(e?.emergency_name || '')}" maxlength="120"></label><label>Emergency phone<input name="emergency_phone" value="${esc(e?.emergency_phone || '')}" maxlength="40"></label></div>
        <div class="three"><label>Leave carried forward (days)<input name="leave_carry_forward" type="number" min="0" max="60" value="${e?.leave_carry_forward ?? 0}"></label><label class="row"><input type="checkbox" name="service_charge_share" value="1" ${e?.service_charge_share === false ? '' : 'checked'}> Shares in the service charge</label><label class="row"><input type="checkbox" name="lst_exempt" value="1" ${e?.lst_exempt ? 'checked' : ''}> No Local Service Tax (paid elsewhere)</label></div>
        <label>Sign-in for self-service<select name="user_id">${opts([['', 'None'], ...users], e?.user_id || '')}</select></label><label>Notes<textarea name="notes" rows="2">${esc(e?.notes || '')}</textarea></label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const b = { ...v, service_charge_share: !!v.service_charge_share, lst_exempt: !!v.lst_exempt, leave_carry_forward: Number(v.leave_carry_forward || 0), user_id: v.user_id ? Number(v.user_id) : null, basic_salary: Number(v.basic_salary), housing_allowance: Number(v.housing_allowance || 0), transport_allowance: Number(v.transport_allowance || 0), other_allowance: Number(v.other_allowance || 0), annual_leave_days: Number(v.annual_leave_days) };
          if (e) await PUT(`/hr/employees/${e.id}`, b); else { const n = await POST('/hr/employees', b); location.hash = `#employee/${n.id}`; } return 'Employee saved.'; });
    },
    'emp-leave': (d) => modal('Leaving the company', `<form class="form" data-form="emp-leave"><p class="note">Their roster after the leaving date is cleared and their sign-in is switched off. Payroll pays them up to the leaving date.</p><div class="two"><label>Last working day<input type="date" name="end_date" required value="${SETTINGS.business_date}"></label><label>Reason<input name="reason" required maxlength="300"></label></div><div class="actions">${cancelBtn}<button class="btn btn-bad">Confirm</button></div></form>`,
      async (v) => { await POST(`/hr/employees/${d.id}/leave-company`, v); return 'Employment ended.'; }),
    'roster-week': (d) => { ui.q.rosterFrom = addDays(ui.q.rosterFrom || weekStart(SETTINGS.business_date), Number(d.d)); render(); },
    'roster-copy': async (d) => { const r = await POST('/hr/roster/copy', { from: d.from, department: ui.q.rosterDept || undefined }); toast(`${r.copied} shift(s) copied from last week. Existing entries were kept.`); render(); },
    'att-edit': (d) => modal(`Attendance · ${d.name}`, `<form class="form" data-form="att"><p class="muted">${fdateLong(d.date)}</p><div class="two"><label>Signed in<input type="time" name="clock_in" value="${d.in}"></label><label>Signed out<input type="time" name="clock_out" value="${d.out}"></label></div><label>Note<input name="note" maxlength="200"></label><p class="small muted">A sign-out earlier than the sign-in counts as the next morning (night shift).</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await POST('/hr/attendance', { employee_id: Number(d.id), date: d.date, clock_in: v.clock_in, clock_out: v.clock_out, note: v.note }); return 'Attendance saved.'; }),
    'line-edit': (d) => modal(`Adjust · ${d.name}`, `<form class="form" data-form="line"><div class="three"><label>Overtime hours (paid at 1.5×)<input name="overtime_hours" type="number" min="0" step="0.5" value="${d.ot}"></label><label>Other additions (bonus, tips…)<input name="other_additions" type="number" min="0" value="${d.add}"></label><label>Other deductions<input name="other_deductions" type="number" min="0" value="${d.ded}"></label></div><label>Note on payslip<input name="note" value="${esc(d.note)}" maxlength="200"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Recalculate</button></div></form>`,
      async (v) => { await PUT(`/hr/payroll/${d.run}/lines/${d.emp}`, { overtime_hours: Number(v.overtime_hours || 0), other_additions: Number(v.other_additions || 0), other_deductions: Number(v.other_deductions || 0), note: v.note }); return 'Recalculated.'; }),
    'run-act': async (d) => {
      const msg = { approve: 'Approve this payroll?', post: 'Post this payroll to the accounts? It cannot be changed afterwards.', void: 'Delete this payroll?', reopen: 'Send back to draft?', refresh: 'Refresh from staff records? Overtime and adjustments are kept.' }[d.a];
      if (msg && !confirm(msg)) return;
      await POST(`/hr/payroll/${d.id}/${d.a}`); toast({ approve: 'Payroll approved.', post: 'Payroll posted to the accounts.', void: 'Payroll deleted.', reopen: 'Back to draft.', refresh: 'Payroll refreshed.' }[d.a]);
      if (d.a === 'void') location.hash = '#payroll'; else render();
    },
    'run-pay': async (d) => {
      const all = await accts(true);
      modal('Salaries paid', `<form class="form" data-form="run-pay"><label>Paid from<select name="paid_from">${cashOpts(all, '1030')}</select></label><p class="note">Use the Payment list tab for the bank and mobile money transfers. PAYE and NSSF are paid to URA and NSSF under Finance → Expenses & transfers (accounts 2400 and 2410).</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Confirm</button></div></form>`,
        async (v) => { await POST(`/hr/payroll/${d.id}/pay`, v); return 'Salaries marked as paid.'; });
    },
    advance: async (d) => {
      const all = await accts(true); const emps = JSON.parse(d.emps);
      modal('Staff loan or advance', `<form class="form" data-form="advance"><div class="two"><label>Employee<select name="employee_id">${opts(emps)}</select></label><label>Type<select name="kind"><option value="advance">Salary advance</option><option value="loan">Staff loan</option></select></label></div><div class="three"><label>Amount (UGX)<input name="amount" type="number" min="1" required></label><label>Recover per month<input name="monthly_recovery" type="number" min="1" required></label><label>Paid from<select name="paid_from">${cashOpts(all, '1000')}</select></label></div><label>Reason<input name="reason" maxlength="200"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Record</button></div></form>`,
        async (v) => { await POST('/hr/advances', { ...v, kind: v.kind, employee_id: Number(v.employee_id), amount: Number(v.amount), monthly_recovery: Number(v.monthly_recovery) }); return 'Advance recorded.'; });
    },

    'company-edit': async (d) => {
      const c = d.id ? (await GET('/finance/companies')).find((x) => String(x.id) === d.id) : null;
      modal(c ? `Edit ${c.name}` : 'New company account', `<form class="form" data-form="company"><div class="two"><label>Company name<input name="name" value="${esc(c?.name || '')}" required maxlength="120"></label><label>TIN<input name="tin" value="${esc(c?.tin || '')}" maxlength="30"></label></div>
        <div class="three"><label>Contact person<input name="contact" value="${esc(c?.contact || '')}"></label><label>Phone<input name="phone" value="${esc(c?.phone || '')}"></label><label>Email<input name="email" type="email" value="${esc(c?.email || '')}"></label></div>
        <label>Address<input name="address" value="${esc(c?.address || '')}" maxlength="300"></label>
        <div class="two"><label>Credit limit (UGX, 0 = none)<input name="credit_limit" type="number" min="0" value="${c?.credit_limit ?? 0}"></label><label>Payment terms (days)<input name="terms_days" type="number" min="0" max="180" value="${c?.terms_days ?? 30}"></label></div>
        ${c ? `<label class="row"><input type="checkbox" name="active" value="1" ${c.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const b = { ...v, credit_limit: Number(v.credit_limit), terms_days: Number(v.terms_days), active: c ? !!v.active : true }; if (c) await PUT(`/finance/companies/${c.id}`, b); else await POST('/finance/companies', b); return 'Company saved.'; });
    },
    'invoice-extra': (d) => modal('Invoice other charges', `<form class="form" data-form="invoice-x">${[0, 1, 2].map((k) => `<div class="three"><label>${k ? '' : 'Description'}<input name="xd_${k}" maxlength="200"></label><label>${k ? '' : 'Department'}<select name="xt_${k}">${opts(Object.entries(DEPT), 'events')}</select></label><label>${k ? '' : 'Amount (VAT incl.)'}<input name="xa_${k}" type="number" min="1"></label></div>`).join('')}<div class="actions">${cancelBtn}<button class="btn btn-gold">Create invoice</button></div></form>`,
      async (v) => { const extra = [0, 1, 2].map((k) => ({ description: v['xd_' + k], department: v['xt_' + k], amount: Number(v['xa_' + k]) })).filter((x) => x.description && x.amount); const inv = await POST('/finance/invoices', { company_id: Number(d.id), extra_lines: extra }); location.hash = `#invoice/${inv.id}`; return `Invoice ${esc(inv.number)} created.`; }),
    'invoice-void': (d) => modal('Void invoice', `<form class="form" data-form="void-inv"><p class="note">Stays on the invoice go back to “not invoiced”. Extra charges are reversed in the accounts.</p><label>Reason<input name="reason" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Void invoice</button></div></form>`,
      async (v) => { await POST(`/finance/invoices/${d.id}/void`, v); return 'Invoice voided.'; }),
    receipt: async (d) => {
      const [co, all] = await Promise.all([GET(`/finance/companies/${d.id}`), accts(true)]);
      const open = co.invoices.filter((i) => i.status === 'issued' && i.balance > 0);
      modal(`Payment from ${co.company.name}`, `<form class="form" data-form="receipt"><div class="three"><label>Amount (UGX)<input name="amount" type="number" min="1" required></label><label>Received into<select name="account_code">${cashOpts(all, '1030')}</select></label><label>Reference<input name="reference" maxlength="80" placeholder="EFT / cheque no."></label></div>
        ${open.length ? `<p class="small muted">Allocate to invoices (anything left stays as a credit on the account):</p>${table(['Invoice', 'Due', '#Balance', 'Allocate'], open.map((i) => `<tr><td>${esc(i.number)}</td><td>${fdate(i.due_date)}</td><td class="num">${num(i.balance)}</td><td><input class="search" type="number" min="0" name="a_${i.id}" value="" aria-label="Allocate to ${esc(i.number)}"></td></tr>`))}` : '<p class="note">No open invoices: the payment will sit on the account as a credit.</p>'}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Record payment</button></div></form>`,
        async (v) => { const allocations = Object.keys(v).filter((k) => k.startsWith('a_') && Number(v[k]) > 0).map((k) => ({ invoice_id: Number(k.slice(2)), amount: Number(v[k]) })); await POST('/finance/receipts', { company_id: Number(d.id), amount: Number(v.amount), account_code: v.account_code, reference: v.reference, allocations }); return 'Payment recorded.'; });
    },
    'bill-expense': async (d) => {
      const all = (await accts(true)).filter((a) => a.active && a.type === 'expense');
      modal('Supplier bill (services, utilities, repairs…)', `<form class="form" data-form="bill-x"><div class="three"><label>Supplier's invoice number<input name="bill_number" required maxlength="60"></label><label>Invoice date<input type="date" name="bill_date" value="${SETTINGS.business_date}" max="${SETTINGS.business_date}"></label><label>Due date<input type="date" name="due_date"></label></div>
        ${[0, 1, 2].map((k) => `<div class="three"><label>${k ? '' : 'Expense account'}<select name="ac_${k}">${opts([['', '–'], ...all.map((a) => [a.code, `${a.code} ${a.name}`])])}</select></label><label>${k ? '' : 'Description / amount before VAT'}<span class="row"><input name="de_${k}" maxlength="200" placeholder="Description"><input name="am_${k}" type="number" min="1" placeholder="Amount"></span></label><label>${k ? '' : 'VAT'}<input name="va_${k}" type="number" min="0" placeholder="0"></label></div>`).join('')}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save bill</button></div></form>`,
        async (v) => { const lines = [0, 1, 2].map((k) => ({ account_code: v['ac_' + k], description: v['de_' + k], amount: Number(v['am_' + k]), vat: Number(v['va_' + k] || 0) })).filter((l) => l.account_code && l.amount);
          await POST('/finance/bills', { supplier_id: Number(d.id), kind: 'expense', bill_number: v.bill_number, bill_date: v.bill_date, due_date: v.due_date || undefined, lines }); return 'Bill recorded.'; });
    },
    'bill-void': (d) => modal('Void bill', `<form class="form" data-form="void-bill"><label>Reason<input name="reason" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Void bill</button></div></form>`, async (v) => { await POST(`/finance/bills/${d.id}/void`, v); return 'Bill voided.'; }),
    'pay-supplier': async (d) => {
      const [s, all] = await Promise.all([GET(`/finance/suppliers/${d.id}`), accts(true)]);
      const open = s.bills.filter((b) => b.status === 'open' && b.balance > 0);
      modal(`Pay ${s.supplier.name}`, `<form class="form" data-form="pay-sup"><div class="three"><label>Amount (UGX)<input name="amount" type="number" min="1" required value="${open.reduce((a, b) => a + b.balance, 0) || ''}"></label><label>Paid from<select name="account_code">${cashOpts(all, '1030')}</select></label><label>Reference<input name="reference" maxlength="80" placeholder="Cheque / transfer no."></label></div>
        ${open.length ? table(['Bill', 'Due', '#Balance', 'Pay'], open.map((b) => `<tr><td>${esc(b.bill_number)}</td><td>${fdate(b.due_date)}</td><td class="num">${num(b.balance)}</td><td><input class="search" type="number" min="0" name="b_${b.id}" value="${b.balance}" aria-label="Pay ${esc(b.bill_number)}"></td></tr>`)) : '<p class="note">No open bills: this will be an advance payment.</p>'}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Record payment</button></div></form>`,
        async (v) => { const allocations = Object.keys(v).filter((k) => k.startsWith('b_') && Number(v[k]) > 0).map((k) => ({ bill_id: Number(k.slice(2)), amount: Number(v[k]) })); await POST('/finance/supplier-payments', { supplier_id: Number(d.id), amount: Number(v.amount), account_code: v.account_code, reference: v.reference, allocations }); return 'Payment recorded.'; });
    },
    expense: async () => {
      const all = await accts(true);
      const targets = all.filter((a) => a.active && (a.type === 'expense' || (a.type === 'liability' && !['2000'].includes(a.code))));
      modal('Record a payment', `<form class="form" data-form="expense"><div class="two"><label>Paid to<input name="payee" required maxlength="120"></label><label>What for<input name="description" required maxlength="200"></label></div>
        <div class="three"><label>Account<select name="account_code">${opts(targets.map((a) => [a.code, `${a.code} ${a.name}`]), '6900')}</select></label><label>Paid from<select name="paid_from">${cashOpts(all, '1000')}</select></label><label>Date<input type="date" name="expense_date" value="${SETTINGS.business_date}" max="${SETTINGS.business_date}"></label></div>
        <div class="three"><label>Total paid (UGX)<input name="amount" type="number" min="1" required></label><label>VAT included (if any)<input name="vat" type="number" min="0" value="0"></label><label>Receipt / reference<input name="reference" maxlength="80"></label></div>
        <p class="small muted">To pay VAT to URA choose 2100 VAT payable; to pay an OTA its commission choose 2300.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { await POST('/finance/expenses', { ...v, amount: Number(v.amount), vat: Number(v.vat || 0) }); ACCTS = null; return 'Payment recorded.'; });
    },
    transfer: async () => {
      const all = await accts(true);
      const from = all.filter((a) => a.active && (a.is_cash || a.code === '1010'));
      modal('Transfer between accounts', `<form class="form" data-form="transfer"><div class="three"><label>From<select name="from_account">${opts(from.map((a) => [a.code, `${a.code} ${a.name}`]), '1000')}</select></label><label>To<select name="to_account">${cashOpts(all, '1030')}</select></label><label>Date<input type="date" name="transfer_date" value="${SETTINGS.business_date}" max="${SETTINGS.business_date}"></label></div>
        <div class="three"><label>Amount (UGX)<input name="amount" type="number" min="1" required></label><label>Fee deducted (bank / card / mobile money)<input name="fee" type="number" min="0" value="0"></label><label>Note<input name="description" maxlength="200" placeholder="e.g. Banking cash takings"></label></div>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save transfer</button></div></form>`,
        async (v) => { await POST('/finance/transfers', { ...v, amount: Number(v.amount), fee: Number(v.fee || 0) }); return 'Transfer recorded.'; });
    },
    'account-edit': async (d) => {
      const a = d.code ? (await accts(true)).find((x) => x.code === d.code) : null;
      modal(a ? `Edit ${a.code}` : 'New account', `<form class="form" data-form="account"><div class="three"><label>Code<input name="code" value="${esc(a?.code || '')}" ${a ? 'disabled' : 'required'} pattern="\\d{4}"></label><label>Name<input name="name" value="${esc(a?.name || '')}" required maxlength="100"></label><label>Type<select name="type" ${a ? 'disabled' : ''}>${opts([['expense', 'Expense'], ['revenue', 'Revenue'], ['asset', 'Asset'], ['liability', 'Liability'], ['equity', 'Equity']], a?.type)}</select></label></div>
        ${!a?.system ? `<label class="row"><input type="checkbox" name="is_cash" value="1" ${a?.is_cash ? 'checked' : ''}> Cash, bank or mobile money account (assets only)</label>` : ''}${a && !a.system ? `<label class="row"><input type="checkbox" name="active" value="1" ${a.active ? 'checked' : ''}> Active</label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { if (a) await PUT(`/finance/accounts/${a.code}`, { name: v.name, is_cash: !!v.is_cash, active: a.system ? true : !!v.active }); else await POST('/finance/accounts', { code: v.code, name: v.name, type: v.type, is_cash: !!v.is_cash }); ACCTS = null; return 'Account saved.'; });
    },
    journal: async () => {
      const all = (await accts(true)).filter((a) => a.active && !['1100', '1200', '1300', '2000'].includes(a.code));
      modal('Manual journal', `<form class="form" data-form="journal"><div class="two"><label>Description<input name="description" required maxlength="200"></label><label>Date<input type="date" name="date" value="${SETTINGS.business_date}" max="${SETTINGS.business_date}"></label></div>
        ${[0, 1, 2, 3].map((k) => `<div class="three"><label>${k ? '' : 'Account'}<select name="ac_${k}">${opts([['', '–'], ...all.map((a) => [a.code, `${a.code} ${a.name}`])])}</select></label><label>${k ? '' : 'Debit'}<input name="dr_${k}" type="number" min="0"></label><label>${k ? '' : 'Credit'}<input name="cr_${k}" type="number" min="0"></label></div>`).join('')}
        <p class="small muted">Guest ledger, company accounts, inventory and supplier balances are kept by the system and are not listed. Debits must equal credits.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Post journal</button></div></form>`,
        async (v) => { const lines = [0, 1, 2, 3].map((k) => ({ account_code: v['ac_' + k], debit: Number(v['dr_' + k] || 0), credit: Number(v['cr_' + k] || 0) })).filter((l) => l.account_code); await POST('/finance/journals', { description: v.description, date: v.date, lines }); ACCTS = null; return 'Journal posted.'; });
    },
    'rec-finish': async (d) => { await POST(`/finance/reconciliations/${d.id}/finish`); toast('Reconciliation finished.'); render(); },

    'rate-edit': async () => {
      const types = (await GET('/room-types')).filter((t) => t.active);
      const from = ui.q.rateFrom || SETTINGS.business_date;
      modal('Change rates & restrictions', `<form class="form" data-form="rate-edit"><fieldset class="row"><legend class="small">Room types</legend>${types.map((t) => `<label class="row"><input type="checkbox" name="rt_${t.id}" value="1" checked> ${esc(t.name)}</label>`).join('')}</fieldset>
        <div class="two"><label>From<input type="date" name="from" value="${from}" required></label><label>To (inclusive)<input type="date" name="to" value="${from}" required></label></div>
        <div class="three"><label>Price per night (UGX)<input name="rate" type="number" min="0" step="100" placeholder="no change"></label><label>Minimum stay<select name="min_stay">${opts([['', 'No change'], ['clear', 'No minimum'], ...[2, 3, 4, 5, 7].map((n) => [n, n + ' nights'])])}</select></label>
          <label>Sales<select name="stop_sell">${opts([['', 'No change'], ['open', 'Open'], ['close', 'Close (stop-sell)']])}</select></label></div>
        <label class="row"><input type="checkbox" name="clear_rate" value="1"> Go back to the standard price for these dates</label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Apply</button></div></form>`,
        async (v) => {
          const body = { room_type_ids: Object.keys(v).filter((k) => k.startsWith('rt_')).map((k) => Number(k.slice(3))), from: v.from, to: v.to };
          if (v.clear_rate) body.rate = null; else if (v.rate !== '') body.rate = Number(v.rate);
          if (v.min_stay === 'clear') body.min_stay = null; else if (v.min_stay) body.min_stay = Number(v.min_stay);
          if (v.stop_sell) body.stop_sell = v.stop_sell === 'close';
          await PUT('/distribution/calendar', body); return 'Rates updated. Channels will be updated automatically.';
        });
    },
    'plan-edit': async (d) => {
      const p = d.id ? (await GET('/distribution/rate-plans')).find((x) => String(x.id) === d.id) : null;
      modal(p ? `Edit ${p.name}` : 'New rate plan', `<form class="form" data-form="plan"><div class="two"><label>Code<input name="code" value="${esc(p?.code || '')}" ${p ? 'disabled' : 'required'} maxlength="20"></label><label>Name<input name="name" value="${esc(p?.name || '')}" required></label></div>
        <label>Description for guests<input name="description" value="${esc(p?.description || '')}" maxlength="300"></label>
        <div class="three"><label>Discount (%)<input name="discount_pct" type="number" min="0" max="99" step="0.5" value="${p?.discount_pct ?? 0}"></label><label>Minimum stay<input name="min_stay" type="number" min="1" value="${p?.min_stay ?? 1}"></label><label>Display order<input name="sort" type="number" value="${p?.sort ?? 0}"></label></div>
        <div class="row">${[['breakfast', 'Breakfast included', p ? p.breakfast : true], ['refundable', 'Free cancellation', p ? p.refundable : true], ['on_website', 'Sell on website', p ? p.on_website : true], ['on_channels', 'Sell on channels', p ? p.on_channels : true], ['active', 'Active', p ? p.active : true]].map(([k, l, c]) => `<label class="row"><input type="checkbox" name="${k}" value="1" ${c ? 'checked' : ''}> ${l}</label>`).join('')}</div>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const b = { code: v.code, name: v.name, description: v.description, discount_pct: Number(v.discount_pct), min_stay: Number(v.min_stay), sort: Number(v.sort), breakfast: !!v.breakfast, refundable: !!v.refundable, on_website: !!v.on_website, on_channels: !!v.on_channels, active: !!v.active };
          if (p) await PUT(`/distribution/rate-plans/${p.id}`, b); else await POST('/distribution/rate-plans', b); return 'Rate plan saved.'; });
    },
    'channel-pull': async (d) => { const r = await POST(`/distribution/channels/${d.id}/pull`); const x = r[0] || {}; toast(x.error ? `Could not get bookings: ${esc(x.error)}` : `${x.saved || 0} booking update${x.saved === 1 ? '' : 's'} saved${x.failed ? `, ${x.failed} need attention (see Log)` : ''}.`, !!(x.error || x.failed)); render(); },
    'sync-now': async () => { const r = await POST('/distribution/sync'); toast(r.results ? r.results.map((x) => `${esc(x.channel)}: ${x.error ? 'error' : x.pushed + ' updates'}`).join(' · ') || 'Nothing to push.' : 'Nothing waiting.'); render(); },
    'channel-edit': async (d) => {
      const all = await GET('/distribution/channels'); const c = d.id ? all.channels.find((x) => String(x.id) === d.id) : null;
      modal(c ? `Edit ${c.name}` : 'New channel', `<form class="form" data-form="channel"><div class="two"><label>Code (used in the inbound address)<input name="code" value="${esc(c?.code || '')}" ${c ? 'disabled' : 'required'} pattern="[a-z0-9\\-]{2,30}"></label><label>Name<input name="name" value="${esc(c?.name || '')}" required placeholder="Booking.com"></label></div>
        <div class="two"><label>Connector<select name="adapter">${opts(all.adapters.map((a) => [a.id, a.label]), c?.adapter || 'webhook')}</select></label><label>Commission (%)<input name="commission_pct" type="number" min="0" max="99" step="0.5" value="${c?.commission_pct ?? 15}"></label></div>
        <label>Endpoint URL (webhook connector)<input name="endpoint_url" value="${esc(c?.endpoint_url || '')}" placeholder="https://provider.example.com/ari"></label>
        <label>Channex property id (Channex connector)<input name="external_property_id" value="${esc(c?.external_property_id || '')}" placeholder="e.g. 716305c4-561a-4561-a187-7f5b8aeb5920" maxlength="64"></label>
        ${c ? `<label class="row"><input type="checkbox" name="active" value="1" ${c.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => {
          const b = { name: v.name, adapter: v.adapter, commission_pct: Number(v.commission_pct), endpoint_url: v.endpoint_url || null, external_property_id: v.external_property_id || null, active: c ? !!v.active : true };
          if (c) { await PUT(`/distribution/channels/${c.id}`, b); return 'Channel saved.'; }
          const r = await POST('/distribution/channels', { ...b, code: v.code });
          setTimeout(() => showSecret(r.code, r.secret), 50); return null;
        });
    },
    'channel-more': async (d) => {
      const all = await GET('/distribution/channels'); const c = all.channels.find((x) => String(x.id) === d.id);
      modal(c.name, `<p>${c.last_error ? `<span class="err">Last error: ${esc(c.last_error)}</span>` : 'No errors.'}</p><div class="row">
        <button class="btn btn-ghost" data-action="channel-edit" data-id="${c.id}">Edit</button><button class="btn btn-ghost" data-action="channel-full" data-id="${c.id}">Full re-sync</button>
        <button class="btn btn-ghost" data-action="channel-secret" data-id="${c.id}" data-code="${esc(c.code)}">New secret</button>${c.adapter === 'simulator' ? `<button class="btn btn-gold" data-action="channel-test" data-id="${c.id}">Send a test booking</button>` : ''}</div>`);
    },
    'channel-full': async (d) => { const r = await POST(`/distribution/channels/${d.id}/full-sync`); closeModal(); toast(r.error ? `Failed: ${esc(r.error)}` : `${r.pushed} updates sent.`, !!r.error); render(); },
    'channel-secret': async (d) => { if (!confirm('Create a new secret? The provider must be updated with it, or messages will be rejected.')) return; const r = await POST(`/distribution/channels/${d.id}/secret`); showSecret(d.code, r.secret); },
    'channel-test': async (d) => { const r = await POST(`/distribution/channels/${d.id}/test-booking`, {}); closeModal(); toast(`Test booking ${esc(r.reservation_code)} received${r.overbooked ? ' (overbooked)' : ''}.`); render(); },
    'channel-log': async (d) => {
      const log = await GET(`/distribution/channels/${d.id}/log`);
      modal(`${d.name}: activity`, table(['When', 'Direction', 'What', 'Result'], log.map((l) => `<tr><td class="nowrap">${ftime(l.created_at)}</td><td>${l.direction === 'out' ? 'Sent' : 'Received'}</td><td>${esc(l.kind)}<br><span class="small muted">${esc(l.summary || '')}</span></td><td>${l.status === 'ok' ? pill('OK', 'ok') : pill('Error', 'bad')}</td></tr>`), 'No activity yet.'));
    },
    'channel-map': async (d) => {
      const [types, plans, maps] = await Promise.all([GET('/room-types'), GET('/distribution/rate-plans'), GET(`/distribution/channels/${d.id}/mappings`)]);
      const m = (t, p) => maps.find((x) => x.room_type_id === t && x.rate_plan_id === p) || {};
      modal(`${d.name}: room & rate codes`, `<form class="form" data-form="channel-map"><p class="note">Enter the channel's own codes for each room type and rate plan you sell there. Leave blank to not sell that combination.</p>
        ${table(['Room type', 'Rate plan', 'Channel room code', 'Channel rate code'], types.filter((t) => t.active).flatMap((t) => plans.filter((p) => p.active && p.on_channels).map((p) => `<tr><td>${esc(t.name)}</td><td>${esc(p.name)}</td><td><input class="search" name="r_${t.id}_${p.id}" value="${esc(m(t.id, p.id).external_room_code || '')}" maxlength="40"></td><td><input class="search" name="p_${t.id}_${p.id}" value="${esc(m(t.id, p.id).external_rate_code || '')}" maxlength="40"></td></tr>`)))}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save mapping</button></div></form>`,
        async (v) => {
          const mappings = Object.keys(v).filter((k) => k.startsWith('r_')).map((k) => { const [, t, p] = k.split('_'); return { room_type_id: Number(t), rate_plan_id: Number(p), external_room_code: v[k], external_rate_code: v[`p_${t}_${p}`] }; }).filter((x) => x.external_room_code && x.external_rate_code);
          await PUT(`/distribution/channels/${d.id}/mappings`, { mappings }); return 'Mapping saved. Run a full re-sync to send everything to the channel.';
        });
    },

    'new-req': async () => {
      const S = await invSetup(true);
      const main = S.stores.find((x) => x.kind === 'main') || S.stores[0];
      modal('New requisition', `<form class="form" data-form="new-req"><div class="three"><label>Department<select name="department">${opts(S.departments.map((x) => [x, x]))}</select></label>
        <label>From store<select name="from_store_id">${opts(S.stores.filter((x) => x.active).map((x) => [x.id, x.name]), main?.id)}</select></label>
        <label>Send to<select name="to_store_id">${opts([['', 'Used by the department'], ...S.stores.filter((x) => x.active).map((x) => [x.id, x.name + ' store'])])}</select></label></div>
        ${lineRows(6, S.items)}<label>Notes<input name="notes" maxlength="500"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Submit for approval</button></div></form>`,
        async (v) => { const lines = readLines(v, 6); const r = await POST('/inventory/requisitions', { department: v.department, from_store_id: Number(v.from_store_id), to_store_id: v.to_store_id ? Number(v.to_store_id) : null, notes: v.notes, lines }); return `Requisition ${esc(r.code)} sent for approval.`; });
    },
    'open-req': async (d) => {
      const r = await GET(`/inventory/requisitions/${d.id}`);
      const canApprove = r.status === 'pending' && CAN['requisition.approve'] && (r.requested_by !== ME.id || ME.role === 'admin');
      const canIssue = r.status === 'approved' && CAN['requisition.issue'];
      const editCol = canApprove ? 'Approve qty' : canIssue ? 'Issue qty' : null;
      modal(`${r.code} · ${r.department}`, `<form class="form" data-form="req-act" data-id="${r.id}">
        <dl class="kv"><dt>From</dt><dd>${esc(r.from_store)}</dd><dt>To</dt><dd>${esc(r.to_store || 'Used by the department (expensed)')}</dd><dt>Requested by</dt><dd>${esc(r.requested_by_name || '')}, ${ftime(r.requested_at)}</dd>${r.approved_by_name ? `<dt>${r.status === 'rejected' ? 'Rejected' : 'Approved'} by</dt><dd>${esc(r.approved_by_name)}</dd>` : ''}${r.issued_by_name ? `<dt>Issued by</dt><dd>${esc(r.issued_by_name)}, cost ${ugx(r.total_cost)}</dd>` : ''}<dt>Status</dt><dd>${pill(...RQ_STATUS[r.status])}</dd></dl>
        ${r.notes ? `<p class="note">${esc(r.notes)}</p>` : ''}${r.reject_reason ? `<p class="note err">Rejected: ${esc(r.reject_reason)}</p>` : ''}
        ${table(['Item', '#Requested', '#Approved', '#Issued', '#In store', ...(editCol ? [editCol] : [])], r.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${qn(l.qty_requested)} ${esc(l.unit)}</td><td class="num">${l.qty_approved != null ? qn(l.qty_approved) : ''}</td><td class="num">${l.qty_issued != null ? qn(l.qty_issued) : ''}</td><td class="num ${l.in_store < (l.qty_approved ?? l.qty_requested) ? 'err' : ''}">${qn(l.in_store)}</td>
          ${editCol ? `<td><input class="search" type="number" min="0" step="0.001" name="l_${l.id}" value="${canApprove ? l.qty_requested : l.qty_approved}" aria-label="${editCol} ${esc(l.name)}"></td>` : ''}</tr>`))}
        ${canApprove ? `<label>Reason (only if rejecting)<input name="reason" maxlength="300"></label>` : ''}
        <div class="actions">${canApprove ? '<button type="submit" class="btn btn-bad" name="do" value="reject">Reject</button><button type="submit" class="btn btn-gold" name="do" value="approve">Approve</button>' : ''}
          ${canIssue ? '<button type="submit" class="btn btn-gold" name="do" value="issue">Issue from store</button>' : ''}
          ${r.status === 'pending' && (r.requested_by === ME.id || CAN['requisition.approve']) ? '<button type="submit" class="btn btn-ghost" name="do" value="cancel">Cancel requisition</button>' : ''}
          ${!canApprove && !canIssue ? cancelBtn : ''}</div></form>`, null);
    },
    'new-po': async () => {
      const S = await invSetup(true);
      modal('New purchase order', `<form class="form" data-form="new-po"><div class="three"><label>Supplier<select name="supplier_id">${opts(S.suppliers.filter((x) => x.active).map((x) => [x.id, x.name]))}</select></label>
        <label>Deliver to<select name="store_id">${opts(S.stores.filter((x) => x.active).map((x) => [x.id, x.name]), (S.stores.find((x) => x.kind === 'main') || {}).id)}</select></label><label>Expected<input type="date" name="expected_date"></label></div>
        ${lineRows(6, S.items, { cost: true })}<label>Notes<input name="notes" maxlength="500"></label><p class="note">A manager approves the order before it can be received.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Save order</button></div></form>`,
        async (v) => { const po = await POST('/inventory/purchase-orders', { supplier_id: Number(v.supplier_id), store_id: Number(v.store_id), expected_date: v.expected_date || null, notes: v.notes, lines: readLines(v, 6, true) }); return `Order ${esc(po.code)} saved and waiting for approval.`; });
    },
    'open-po': async (d) => {
      const p = await GET(`/inventory/purchase-orders/${d.id}`);
      const canApprove = p.status === 'draft' && CAN['purchase.approve'] && (p.created_by !== ME.id || ME.role === 'admin');
      const canReceive = ['approved', 'partly_received'].includes(p.status) && CAN['inventory.receive'];
      modal(`${p.code} · ${p.supplier_name}`, `<form class="form" data-form="po-act" data-id="${p.id}">
        <dl class="kv"><dt>Deliver to</dt><dd>${esc(p.store_name)}</dd><dt>Raised by</dt><dd>${esc(p.created_by_name || '')}, ${ftime(p.created_at)}</dd>${p.approved_by_name ? `<dt>Approved by</dt><dd>${esc(p.approved_by_name)}</dd>` : ''}<dt>Status</dt><dd>${pill(...PO_STATUS[p.status])}</dd><dt>Value</dt><dd>${ugx(p.total)}</dd></dl>
        ${table(['Item', '#Ordered', '#Received', '#Unit cost', ...(canReceive ? ['Receiving now', 'Actual unit cost'] : [])], p.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${qn(l.qty)} ${esc(l.unit)}</td><td class="num">${qn(l.received_qty)}</td><td class="num">${num(l.unit_cost)}</td>
          ${canReceive ? `<td><input class="search" type="number" min="0" step="0.001" name="q_${l.item_id}" value="${Math.max(0, Math.round((l.qty - l.received_qty) * 1000) / 1000)}"></td><td><input class="search" type="number" min="0" step="1" name="c_${l.item_id}" value="${l.unit_cost}"></td>` : ''}</tr>`))}
        ${canReceive ? '<label>Supplier invoice / delivery note number<input name="invoice_ref" maxlength="60"></label>' : ''}
        <div class="actions">${canApprove ? '<button class="btn btn-gold" name="do" value="approve">Approve order</button>' : ''}${canReceive ? '<button class="btn btn-gold" name="do" value="receive">Receive delivery</button>' : ''}
          ${['draft', 'approved'].includes(p.status) ? '<button class="btn btn-ghost" name="do" value="cancel">Cancel order</button>' : ''}${!canApprove && !canReceive ? cancelBtn : ''}</div></form>`, null);
    },
    receive: async (d) => {
      const S = await invSetup(true); const opening = d.mode === 'opening';
      modal(opening ? 'Opening stock' : 'Delivery without an order', `<form class="form" data-form="receive" data-opening="${opening ? 1 : ''}"><div class="two">
        <label>Into store<select name="store_id">${opts(S.stores.filter((x) => x.active).map((x) => [x.id, x.name]), (S.stores.find((x) => x.kind === 'main') || {}).id)}</select></label>
        ${opening ? '<span></span>' : `<label>Supplier<select name="supplier_id">${opts(S.suppliers.filter((x) => x.active).map((x) => [x.id, x.name]))}</select></label>`}</div>
        ${lineRows(8, S.items, { cost: true })}${opening ? '<p class="note">Use this once at go-live to record what is already on the shelves. It is credited to owner\'s equity, not to a supplier.</p>' : '<label>Supplier invoice / delivery note number<input name="invoice_ref" maxlength="60"></label>'}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Receive</button></div></form>`,
        async (v) => { const g = await POST('/inventory/receipts', { is_opening: opening, store_id: Number(v.store_id), supplier_id: v.supplier_id ? Number(v.supplier_id) : null, invoice_ref: v.invoice_ref, lines: readLines(v, 8, true) }); INVS = null; return `${esc(g.code)} recorded: ${ugx(g.total)}.`; });
    },
    'write-off': async () => {
      const S = await invSetup(true);
      modal('Write off stock', `<form class="form" data-form="wo"><div class="two"><label>Store<select name="store_id">${opts(S.stores.filter((x) => x.active).map((x) => [x.id, x.name]))}</select></label><label>Item<select name="item_id">${itemOpts(S.items)}</select></label></div>
        <div class="two"><label>Quantity<input name="qty" type="number" min="0" step="0.001" required></label><label>Reason<input name="reason" required maxlength="300" placeholder="Broken, expired, spoiled…"></label></div><div class="actions">${cancelBtn}<button class="btn btn-bad">Write off</button></div></form>`,
        async (v) => { const r = await POST('/inventory/write-offs', { store_id: Number(v.store_id), item_id: Number(v.item_id), qty: Number(v.qty), reason: v.reason }); return `Written off: ${ugx(r.value)}.`; });
    },
    movements: async (d) => {
      const [mv, bal] = await Promise.all([GET(`/inventory/items/${d.id}/movements`), GET(`/inventory/items/${d.id}/balances`)]);
      modal(`${d.name}: history`, `<p>${bal.map((b) => `${esc(b.name)}: <b>${qn(b.qty)}</b>`).join(' · ') || 'No stock anywhere.'}</p>${table(['Date', 'What', 'Store', '#Qty', '#Unit cost', 'By'], mv.map((m) => `<tr><td class="nowrap">${fdate(m.business_date)}</td><td>${MV[m.kind]}${m.note ? `<br><span class="small muted">${esc(m.note)}</span>` : ''}</td><td>${esc(m.store_name)}</td><td class="num ${m.qty < 0 ? 'err' : ''}">${m.qty > 0 ? '+' : ''}${qn(m.qty)}</td><td class="num">${num(m.unit_cost)}</td><td>${esc(m.user_name || '')}</td></tr>`), 'No movements yet.')}`);
    },
    'cancel-count': async (d) => { if (!confirm('Cancel this count? Nothing will be adjusted.')) return; await POST(`/inventory/counts/${d.id}/cancel`); location.hash = '#counts'; },
    'stock-item': async (d) => {
      const S = await invSetup(true); const i = d.id ? S.items.find((x) => String(x.id) === d.id) : null;
      modal(i ? `Edit ${i.name}` : 'New stock item', `<form class="form" data-form="si"><div class="two"><label>Code<input name="code" value="${esc(i?.code || '')}" ${i ? 'disabled' : 'required'} maxlength="20"></label><label>Name<input name="name" value="${esc(i?.name || '')}" required maxlength="120"></label></div>
        <div class="three"><label>Unit<input name="unit" value="${esc(i?.unit || '')}" required maxlength="20" placeholder="kg, litre, bottle…"></label><label>Category<input name="category" value="${esc(i?.category || '')}" maxlength="60"></label><label>Re-order level<input name="reorder_level" type="number" min="0" step="0.001" value="${i?.reorder_level ?? 0}"></label></div>
        ${i ? `<label class="row"><input type="checkbox" name="active" value="1" ${i.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const b = { code: v.code, name: v.name, unit: v.unit, category: v.category, reorder_level: Number(v.reorder_level), active: i ? !!v.active : true }; if (i) await PUT(`/inventory/items/${i.id}`, b); else await POST('/inventory/items', b); INVS = null; return 'Item saved.'; });
    },
    supplier: async (d) => {
      const S = await invSetup(true); const x = d.id ? S.suppliers.find((y) => String(y.id) === d.id) : null;
      modal(x ? `Edit ${x.name}` : 'New supplier', `<form class="form" data-form="sup"><label>Name<input name="name" value="${esc(x?.name || '')}" required></label><div class="two"><label>Contact person<input name="contact" value="${esc(x?.contact || '')}"></label><label>Phone<input name="phone" value="${esc(x?.phone || '')}"></label></div>
        <div class="two"><label>Email<input name="email" type="email" value="${esc(x?.email || '')}"></label><label>TIN<input name="tin" value="${esc(x?.tin || '')}"></label></div>${x ? `<label class="row"><input type="checkbox" name="active" value="1" ${x.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const b = { ...v, active: x ? !!v.active : true }; if (x) await PUT(`/inventory/suppliers/${x.id}`, b); else await POST('/inventory/suppliers', b); INVS = null; return 'Supplier saved.'; });
    },
    'store-edit': async (d) => {
      const S = await invSetup(true); const x = d.id ? S.stores.find((y) => String(y.id) === d.id) : null;
      modal(x ? `Edit ${x.name}` : 'New store', `<form class="form" data-form="store"><label>Name<input name="name" value="${esc(x?.name || '')}" required></label>${x ? `<label class="row"><input type="checkbox" name="active" value="1" ${x.active ? 'checked' : ''}> Active</label>` : `<label>Type<select name="kind">${opts([['other', 'Other'], ['main', 'Main store'], ['kitchen', 'Kitchen'], ['bar', 'Bar'], ['housekeeping', 'Housekeeping'], ['maintenance', 'Maintenance']])}</select></label>`}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { if (x) await PUT(`/inventory/stores/${x.id}`, { name: v.name, active: !!v.active }); else await POST('/inventory/stores', v); INVS = null; return 'Store saved.'; });
    },
    recipe: async (d) => {
      const [S, lines] = await Promise.all([invSetup(true), GET(`/inventory/recipes/${d.id}`)]);
      modal(`Recipe: ${d.name}`, `<form class="form" data-form="recipe"><p class="note">Quantity of each ingredient used for one portion, in the item's stock unit (e.g. 0.25 kg).</p>${lineRows(6, S.items, { pre: lines })}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save recipe</button></div></form>`,
        async (v) => { await PUT(`/inventory/recipes/${d.id}`, { lines: readLines(v, 6) }); return 'Recipe saved.'; });
    },

    'pos-outlet': (d) => { ui.posOutlet = Number(d.id); render(); },
    'pos-cat': (d) => { ui.posCat = Number(d.id); render(); },
    'new-check': (d) => modal(`Open ${d.name}`, `<form class="form" data-form="new-check"><label>Number of guests<input name="covers" type="number" min="1" value="2" required></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Open bill</button></div></form>`,
      async (v) => { const c = await POST('/pos/checks', { outlet_id: ui.posOutlet || undefined, table_id: Number(d.table), covers: Number(v.covers) }); location.hash = `#check/${c.id}`; return null; }),
    'quick-check': async () => { const c = await POST('/pos/checks', { outlet_id: ui.posOutlet || undefined, covers: 1 }); location.hash = `#check/${c.id}`; },
    'room-service': async () => {
      const [rooms, setup] = await Promise.all([GET('/pos/rooms'), posSetup()]);
      const rsOutlet = setup.outlets.find((o) => o.kind === 'room_service' && o.active);
      modal('Room service', `<form class="form" data-form="room-service"><label>Guest room<select name="res" required>${opts(rooms.map((r) => [r.reservation_id, `Room ${r.room_number} · ${guestName(r)}`]))}</select></label>${rooms.length ? '' : '<p class="note">No guests are in-house.</p>'}<div class="actions">${cancelBtn}<button class="btn btn-gold" ${rooms.length ? '' : 'disabled'}>Open bill</button></div></form>`,
        async (v) => { const c = await POST('/pos/checks', { outlet_id: (rsOutlet || {}).id || ui.posOutlet || undefined, reservation_id: Number(v.res) }); location.hash = `#check/${c.id}`; return null; });
    },
    'close-shift': async () => {
      const s = await GET('/pos/shift');
      modal('Close shift', `<form class="form" data-form="close-shift"><dl class="kv"><dt>Opening float</dt><dd>${ugx(s.opening_float)}</dd><dt>Cash sales</dt><dd>${ugx(s.takings.cash)}</dd><dt>Card</dt><dd>${ugx(s.takings.card)}</dd><dt>Mobile money</dt><dd>${ugx(s.takings.mobile_money)}</dd><dt>Charged to rooms</dt><dd>${ugx(s.takings.room)}</dd></dl>
        <label>Cash counted in the drawer (UGX)<input name="counted_cash" type="number" min="0" step="1" required></label><label>Notes<input name="notes" maxlength="500"></label>
        <p class="note">Count the cash before you look at the expected amount. The difference is recorded on the shift report.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Close shift</button></div></form>`,
        async (v) => { const r = await POST('/pos/shift/close', { counted_cash: Number(v.counted_cash), notes: v.notes }); return `Shift closed. Expected ${ugx(r.expected_cash)}, counted ${ugx(r.counted_cash)}, difference ${ugx(r.variance)}.`; });
    },
    'add-item': async (d, e) => {
      let note = null;
      if (e.shiftKey) { note = prompt('Note for the kitchen/bar (e.g. no onions):'); if (note === null) return; }
      await POST(`/pos/checks/${d.check}/lines`, { item_id: Number(d.id), qty: 1, note }); render();
    },
    'line-note': (d) => modal('Note for the kitchen / bar', `<form class="form" data-form="line-note"><label>Note<input name="note" value="${esc(d.note)}" maxlength="200" placeholder="e.g. no onions, well done"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Save note</button></div></form>`,
      async (v) => { await PATCH(`/pos/lines/${d.id}`, { note: v.note }); return null; }),
    'line-qty': async (d) => { await PATCH(`/pos/lines/${d.id}`, { qty: Number(d.qty) }); render(); },
    'line-void': (d) => modal('Void item', `<form class="form" data-form="line-void"><p class="note">This item was already sent to the kitchen or bar. The void is recorded with your name.</p><label>Reason<input name="reason" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Void item</button></div></form>`,
      async (v) => { await PATCH(`/pos/lines/${d.id}`, { qty: 0, reason: v.reason }); return 'Item voided.'; }),
    'send-check': async (d) => { const r = await POST(`/pos/checks/${d.id}/send`); toast(`Sent to ${r.tickets.map((t) => t.station).join(' and ')}.`); render(); },
    'pay-check': (d) => payForm(d.id, Number(d.total), d.res ? Number(d.res) : ''),
    'move-check': async (d) => {
      const [c, setup] = await Promise.all([GET(`/pos/checks/${d.id}`), posSetup()]);
      const floor = await GET(`/pos/floor?outlet_id=${c.check.outlet_id}`);
      modal('Move to table', `<form class="form" data-form="move"><label>Table<select name="table_id">${opts(floor.tables.filter((t) => !t.check_id).map((t) => [t.id, `${t.name} (${t.seats} seats)`]))}</select></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Move</button></div></form>`,
        async (v) => { await POST(`/pos/checks/${d.id}/move`, { table_id: Number(v.table_id) }); return 'Bill moved.'; });
    },
    'void-check': (d) => modal('Void bill', `<form class="form" data-form="void-check"><label>Reason<input name="reason" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Void bill</button></div></form>`,
      async (v) => { await POST(`/pos/checks/${d.id}/void`, v); location.hash = '#pos'; return 'Bill voided.'; }),
    ticket: async (d) => { await POST(`/pos/tickets/${d.id}/status`, { status: d.status }); render(); },
    'item-edit': async (d) => {
      const setup = await posSetup(true); const i = d.id ? setup.items.find((x) => String(x.id) === d.id) : null;
      modal(i ? `Edit ${i.name}` : 'New menu item', `<form class="form" data-form="item"><label>Name<input name="name" value="${esc(i?.name || '')}" required maxlength="120"></label>
        <div class="two"><label>Category<select name="category_id">${opts(setup.categories.map((c) => [c.id, c.name]), i?.category_id)}</select></label><label>Price (UGX, VAT included)<input name="price" type="number" min="0" step="1" value="${i?.price ?? ''}" required></label></div>
        ${i ? `<label class="row"><input type="checkbox" name="active" value="1" ${i.active ? 'checked' : ''}> On sale</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const body = { name: v.name, category_id: Number(v.category_id), price: Number(v.price), active: i ? !!v.active : true }; if (i) await PUT(`/pos/items/${i.id}`, body); else await POST('/pos/items', body); POS = null; return 'Menu saved.'; });
    },
    'cat-edit': async (d) => {
      const setup = await posSetup(true); const c = d.id ? setup.categories.find((x) => String(x.id) === d.id) : null;
      modal(c ? `Edit ${c.name}` : 'New category', `<form class="form" data-form="cat"><label>Name<input name="name" value="${esc(c?.name || '')}" required></label>
        <div class="two"><label>Tickets go to<select name="station">${opts([['kitchen', 'Kitchen'], ['bar', 'Bar']], c?.station)}</select></label><label>Display order<input name="sort" type="number" value="${c?.sort ?? 0}"></label></div>
        ${c ? `<label class="row"><input type="checkbox" name="active" value="1" ${c.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const body = { name: v.name, station: v.station, sort: Number(v.sort), active: c ? !!v.active : true }; if (c) await PUT(`/pos/categories/${c.id}`, body); else await POST('/pos/categories', body); POS = null; return 'Category saved.'; });
    },
    'table-edit': async (d) => {
      const setup = await posSetup(true); const t = d.id ? setup.tables.find((x) => String(x.id) === d.id) : null;
      modal(t ? `Edit table ${t.name}` : 'New table', `<form class="form" data-form="table"><div class="two"><label>Table name<input name="name" value="${esc(t?.name || '')}" required maxlength="20"></label><label>Seats<input name="seats" type="number" min="1" value="${t?.seats ?? 4}"></label></div>
        ${t ? `<label class="row"><input type="checkbox" name="active" value="1" ${t.active ? 'checked' : ''}> In use</label>` : `<label>Outlet<select name="outlet_id">${opts(setup.outlets.map((o) => [o.id, o.name]))}</select></label>`}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { if (t) await PUT(`/pos/tables/${t.id}`, { name: v.name, seats: Number(v.seats), active: !!v.active }); else await POST('/pos/tables', { name: v.name, seats: Number(v.seats), outlet_id: Number(v.outlet_id) }); POS = null; return 'Table saved.'; });
    },
    'outlet-edit': async (d) => {
      const setup = await posSetup(true); const o = d.id ? setup.outlets.find((x) => String(x.id) === d.id) : null;
      modal(o ? `Edit ${o.name}` : 'New outlet', `<form class="form" data-form="outlet"><label>Name<input name="name" value="${esc(o?.name || '')}" required></label>
        ${o ? `<label class="row"><input type="checkbox" name="active" value="1" ${o.active ? 'checked' : ''}> Active</label>` : `<label>Type<select name="kind">${opts([['restaurant', 'Restaurant'], ['bar', 'Bar'], ['room_service', 'Room service'], ['other', 'Other']])}</select></label>`}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { if (o) await PUT(`/pos/outlets/${o.id}`, { name: v.name, active: !!v.active }); else await POST('/pos/outlets', { name: v.name, kind: v.kind }); POS = null; return 'Outlet saved.'; });
    },
    'close-modal': closeModal,
    'toggle-nav': () => document.body.classList.toggle('nav-open'),
    tab: (d) => { ui.tab[d.key] = d.val; render(); },
    print: () => window.print(),
    logout: async () => { await POST('/auth/logout'); ME = null; renderLogin(); },
    'back-to-login': () => renderLogin(),
    'mfa-done': async () => { closeModal(); document.body.classList.remove('printing-modal'); toast('Two-step sign-in is ready.'); await boot(); },
    'mfa-manage': async () => {
      const me = await GET('/auth/me'); MFA = me.mfa || {};
      if (!MFA.enabled) { modal('Two-step sign-in', '<p>Loading…</p>'); $('#modal-body').innerHTML = await mfaSetupHtml(false); return; }
      modal('Two-step sign-in', `<p>${pill('On', 'ok')} You sign in with your password and a code from your authenticator app. ${MFA.recovery_codes_left} recovery code${MFA.recovery_codes_left === 1 ? '' : 's'} left.</p>
        <form class="form" data-form="ops-modal" data-mfa="new-codes"><label>New recovery codes: enter the current code from your app<input name="code" inputmode="numeric" maxlength="6" required class="code-input"></label><div class="actions"><button class="btn">Make new recovery codes</button></div></form>
        ${MFA.required ? '<p class="small muted">Your role requires two-step sign-in, so it cannot be turned off.</p>' : `<form class="form mt" data-form="mfa-off"><label>Turn off: enter your password<input type="password" name="password" required autocomplete="current-password"></label><div class="actions"><button class="btn btn-bad">Turn off two-step sign-in</button></div></form>`}`,
      async (v) => { const r = await POST('/auth/mfa/recovery-codes', { code: v.code }); setTimeout(() => showRecoveryCodes(r.recovery_codes, false), 0); return ''; });
    },
    'mfa-reset': async (d) => { if (!confirm(`Reset two-step sign-in for ${d.name}? They will be signed out and set it up again at their next sign-in (if their role requires it) with a new phone.`)) return; await POST(`/users/${d.id}/mfa-reset`); toast('Two-step sign-in reset.'); render(); },
    'backup-now': async () => { toast('Backing up…'); const r = await POST('/backups'); toast(`Backup stored: ${Math.round(r.size / 1024)} KB, ${num(r.rows)} records.`); render(); },
    'change-password': () => modal('Change password', `<form class="form" data-form="pw"><label>Current password<input type="password" name="current_password" required autocomplete="current-password"></label><label>New password (8+ characters)<input type="password" name="new_password" minlength="8" required autocomplete="new-password"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Change</button></div></form>`,
      async (v) => { await POST('/auth/change-password', v); return 'Password changed.'; }),
    'new-res': () => newReservation(),
    'check-in': (d) => checkInForm(d.id),
    'check-out': async (d) => {
      if (Number(d.bal) > 0) { toast(`Balance of ${ugx(d.bal)} is still due. Take payment first.`, true); return; }
      if (!confirm('Check this guest out?')) return;
      await POST(`/reservations/${d.id}/check-out`); toast('Checked out. Room sent to housekeeping.'); refresh();
    },
    'post-charge': (d) => modal('Post charge', `<form class="form" data-form="charge"><label>Description<input name="description" required maxlength="200" placeholder="e.g. Dinner, Laundry, Minibar"></label>
      <div class="two"><label>Department<select name="department">${opts(Object.entries(DEPT), 'fnb')}</select></label><label>Amount (UGX, VAT included)<input name="amount" type="number" min="1" step="1" required></label></div>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Post to bill</button></div></form>`,
      async (v) => { await POST(`/reservations/${d.id}/charges`, { description: v.description, department: v.department, amount: Number(v.amount) }); return 'Charge posted.'; }),
    'take-payment': (d) => paymentForm(d.id, Number(d.bal), d.company),
    'edit-res': async (d) => {
      const [{ reservation: r }, types] = await Promise.all([GET(`/reservations/${d.id}`), GET('/room-types')]);
      const inHouse = r.status === 'in_house';
      modal('Edit stay', `<form class="form" data-form="edit-res"><div class="two"><label>Arrival<input type="date" name="arrival" value="${r.arrival}" ${inHouse ? 'disabled' : ''} required></label><label>Departure<input type="date" name="departure" value="${r.departure}" required></label></div>
        <div class="two"><label>Room type<select name="room_type_id" ${inHouse ? 'disabled' : ''}>${opts(types.map((t) => [t.id, t.name]), r.room_type_id)}</select></label><label>Nightly rate<input name="rate" type="number" min="0" value="${r.rate}" ${inHouse ? 'disabled' : ''}></label></div>
        <label>Company<input name="company_name" value="${esc(r.company_name || '')}"></label>
        <div class="three"><label>Arrival time<input type="time" name="eta" value="${esc(r.eta || '')}"></label><label>Market segment<select name="market_segment">${opts([['', '–'], ...Object.entries(SEG_L)], r.market_segment || '')}</select></label><label>Guarantee<select name="guarantee">${opts(Object.entries(GUAR_L), r.guarantee || 'none')}</select></label></div>
        <div class="two"><label>Booking / LPO reference<input name="booker_reference" value="${esc(r.booker_reference || '')}" maxlength="60"></label><label>Travel agent / booker<input name="travel_agent" value="${esc(r.travel_agent || '')}" maxlength="120"></label></div>
        <label>Guest's special requests<textarea name="special_requests" rows="2" maxlength="1000">${esc(r.special_requests || '')}</textarea></label><label>Internal notes<textarea name="notes" rows="2">${esc(r.notes || '')}</textarea></label>
        ${inHouse ? '<p class="note">Guest is in-house: only the departure date, company and notes can change.</p>' : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const body = { departure: v.departure, notes: v.notes, company_name: v.company_name, eta: v.eta || null, market_segment: v.market_segment || null, guarantee: v.guarantee, booker_reference: v.booker_reference, travel_agent: v.travel_agent, special_requests: v.special_requests }; if (!inHouse) Object.assign(body, { arrival: v.arrival, room_type_id: Number(v.room_type_id), rate: Number(v.rate) }); await PUT(`/reservations/${d.id}`, body); return 'Stay updated.'; });
    },
    'cancel-res': (d) => modal('Cancel booking', `<form class="form" data-form="cancel"><label>Reason<input name="reason" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Cancel booking</button></div></form>`,
      async (v) => { await POST(`/reservations/${d.id}/cancel`, v); return 'Booking cancelled.'; }),
    void: (d) => modal(`Void ${d.kind}`, `<form class="form" data-form="void"><p class="note">The original entry stays on record and a reversing entry is posted to the accounts.</p><label>Reason<input name="reason" required maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Void</button></div></form>`,
      async (v) => { await POST(`/${d.kind === 'charge' ? 'charges' : 'payments'}/${d.id}/void`, v); return `${d.kind === 'charge' ? 'Charge' : 'Payment'} voided.`; }),
    room: (d) => {
      if (d.res) { location.hash = `#res/${d.res}`; return; }
      const hkBtns = CAN['housekeeping.update'] ? ['clean', 'dirty'].filter((h) => h !== d.hk).map((h) => `<button class="btn btn-ghost" data-action="hk" data-id="${d.id}" data-hk="${h}">${d.hk === 'out_of_order' ? 'Fixed: mark' : 'Mark'} ${HK[h].toLowerCase()}</button>`).join('') : '';
      const blk = canBlock() && d.hk !== 'out_of_order' ? `<button class="btn btn-bad" data-action="room-block" data-id="${d.id}">Block room…</button>` : '';
      modal(`Room ${d.number}`, `<p>Status: <b>${HK[d.hk]}</b>. Vacant.</p><div class="row">${hkBtns}${blk}${hkBtns || blk ? '' : '<span class="muted">No actions available.</span>'}</div>${d.hk === 'out_of_order' ? '<p class="small muted mt">Marking it clean or dirty ends today\'s block and puts the room back on sale. Details are in Maintenance › Room blocks.</p>' : ''}`);
    },
    hk: async (d) => { await PATCH(`/rooms/${d.id}/housekeeping`, { hk_status: d.hk }); closeModal(); toast('Room updated.'); render(); },
    'run-audit': async () => {
      if (!confirm(`Run the night audit for ${fdateLong(SETTINGS.business_date)}? This cannot be undone.`)) return;
      const r = await POST('/night-audit'); toast(`Night audit complete: ${r.room_charges_posted} room charges (${ugx(r.room_revenue)}), ${r.no_shows} no-show(s). Business date is now ${fdate(r.new_business_date)}.`); refresh();
    },
    'room-type': async (d) => {
      const t = d.id ? (await GET('/room-types')).find((x) => String(x.id) === d.id) : null;
      modal(t ? `Edit ${t.name}` : 'New room type', `<form class="form" data-form="rt"><div class="two"><label>Code<input name="code" value="${esc(t?.code || '')}" ${t ? 'disabled' : 'required'} maxlength="10"></label><label>Name<input name="name" value="${esc(t?.name || '')}" required></label></div>
        <div class="two"><label>Standard rate (UGX)<input name="base_rate" type="number" min="0" value="${t?.base_rate ?? ''}" required></label><label>Max guests<input name="max_occupancy" type="number" min="1" value="${t?.max_occupancy ?? 2}"></label></div>
        ${t ? `<label class="row"><input type="checkbox" name="active" value="1" ${t.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { const body = { name: v.name, base_rate: Number(v.base_rate), max_occupancy: Number(v.max_occupancy), code: v.code }; if (t) { body.active = !!v.active; await PUT(`/room-types/${t.id}`, body); } else await POST('/room-types', body); return 'Room type saved.'; });
    },
    'room-edit': async (d) => {
      const [types, rooms] = await Promise.all([GET('/room-types'), GET('/rooms')]); const r = d.id ? rooms.find((x) => String(x.id) === d.id) : null;
      modal(r ? `Edit room ${r.number}` : 'New room', `<form class="form" data-form="room"><div class="two"><label>Room number<input name="number" value="${esc(r?.number || '')}" ${r ? 'disabled' : 'required'} maxlength="10"></label><label>Floor<input name="floor" value="${esc(r?.floor || '')}" maxlength="10"></label></div>
        <label>Building / wing<input name="building" value="${esc(r?.building || '')}" maxlength="60" list="bld-list" placeholder="e.g. Hotel, Apartments"></label><datalist id="bld-list">${[...new Set(rooms.map((x) => x.building).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <label>Room type<select name="room_type_id">${opts(types.map((t) => [t.id, t.name]), r?.room_type_id)}</select></label>${r ? `<label>Notes<input name="notes" value="${esc(r.notes || '')}"></label><label class="row"><input type="checkbox" name="active" value="1" ${r.active ? 'checked' : ''}> Active (in service)</label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { if (r) await PUT(`/rooms/${r.id}`, { room_type_id: Number(v.room_type_id), floor: v.floor, notes: v.notes, active: !!v.active }); else await POST('/rooms', { number: v.number, floor: v.floor, room_type_id: Number(v.room_type_id) }); return 'Room saved.'; });
    },
    'user-edit': async (d) => {
      const u = d.id ? (await GET('/users')).find((x) => String(x.id) === d.id) : null;
      modal(u ? `Edit ${u.full_name}` : 'New user', `<form class="form" data-form="user"><div class="two"><label>Full name<input name="full_name" value="${esc(u?.full_name || '')}" required></label><label>Username<input name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'} pattern="[a-z0-9._\\-]{3,40}" title="3–40 lowercase letters, numbers, dots, dashes or underscores"></label></div>
        <div class="two"><label>Role<select name="role">${opts(Object.entries(ROLE), u?.role || 'front_office')}</select></label><label>${u ? 'Reset password (optional)' : 'Password (8+ characters)'}<input name="password" type="password" minlength="8" ${u ? '' : 'required'} autocomplete="new-password"></label></div>
        ${u ? `<label class="row"><input type="checkbox" name="active" value="1" ${u.active ? 'checked' : ''}> Account active</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
        async (v) => { if (u) await PUT(`/users/${u.id}`, { full_name: v.full_name, role: v.role, active: !!v.active, password: v.password || undefined }); else await POST('/users', v); return 'User saved.'; });
    },
  };

  const FORMS = {
    'att-date': (v) => { ui.q.attDate = v.date; render(); },
    'new-run': async (v) => { const r = await POST('/hr/payroll', { period: v.period, service_charge: Number(v.service_charge || 0) }); location.hash = `#payrun/${r.id}`; },
    roster: async (v) => {
      const entries = Object.entries(v).filter(([k]) => k.startsWith('r_')).map(([k, val]) => { const [, emp, date] = k.split('_'); return { employee_id: Number(emp), date, shift_id: val === '' ? undefined : val === 'off' ? null : Number(val) }; });
      await PUT('/hr/roster', { entries: entries.map((x) => (x.shift_id === undefined ? { ...x, shift_id: '' } : x)) }); toast('Roster saved.'); render();
    },
    range: (v, form) => { const k = form.dataset.key; ui.q[k + 'From'] = v.from; ui.q[k + 'To'] = v.to; if (v.code) ui.q.glCode = v.code; render(); },
    invoice: async (v, form) => {
      const payment_ids = Object.keys(v).filter((k) => k.startsWith('p_')).map((k) => Number(k.slice(2)));
      const extra_lines = [0, 1].map((k) => ({ description: v['xd_' + k], department: v['xt_' + k], amount: Number(v['xa_' + k]) })).filter((x) => x.description && x.amount);
      const inv = await POST('/finance/invoices', { company_id: Number(form.dataset.id), payment_ids, extra_lines }); toast(`Invoice ${esc(inv.number)} created.`); location.hash = `#invoice/${inv.id}`;
    },
    'bill-stock': async (v, form) => {
      const grn_ids = Object.keys(v).filter((k) => k.startsWith('g_')).map((k) => Number(k.slice(2)));
      if (!grn_ids.length) throw new Error('Tick the deliveries this invoice covers.');
      await POST('/finance/bills', { supplier_id: Number(form.dataset.id), kind: 'stock', grn_ids, bill_number: v.bill_number, bill_date: v.bill_date }); toast('Supplier invoice recorded.'); render();
    },
    'rec-start': async (v) => { const r = await POST('/finance/reconciliations', { ...v, statement_balance: Number(v.statement_balance) }); location.hash = `#rec/${r.id}`; },
    lock: async (v) => { await PUT('/finance/lock', { until: v.until || null }); await refreshSettings(); toast(v.until ? `Books closed up to ${fdate(v.until)}.` : 'Books reopened.'); render(); },
    'online-pay': async (v) => { await PUT('/finance/online-payments', { enabled: !!v.enabled, provider: v.provider, mode: v.mode, hold_minutes: Number(v.hold_minutes) }); toast('Online payment settings saved.'); render(); },
    'rate-from': (v) => { ui.q.rateFrom = v.from; render(); },
    'booking-settings': async (v) => { await PUT('/distribution/booking-settings', { ...v, booking_enabled: !!v.booking_enabled, booking_horizon_days: Number(v.booking_horizon_days) }); toast('Booking engine settings saved.'); render(); },

    invrep: (v) => { ui.q.invFrom = v.from; ui.q.invTo = v.to; render(); },
    'start-count': async (v) => { const c = await POST('/inventory/counts', { store_id: Number(v.store_id) }); location.hash = `#count/${c.id}`; },
    'count-sheet': async (v, form, submitter) => {
      const id = form.dataset.id;
      const lines = Object.entries(v).filter(([k]) => k.startsWith('c_')).map(([k, val]) => ({ item_id: Number(k.slice(2)), counted_qty: val === '' ? null : Number(val) }));
      await PUT(`/inventory/counts/${id}/lines`, { lines });
      if (submitter?.value === 'post') {
        if (!confirm('Post this count? Stock will be adjusted to the counted quantities and the differences posted to the accounts.')) { toast('Progress saved.'); return; }
        const r = await POST(`/inventory/counts/${id}/post`); toast(`Count posted. Losses ${ugx(r.loss)}, gains ${ugx(r.gain)}.`);
      } else toast('Progress saved.');
      render();
    },
    'req-act': async (v, form, submitter) => {
      const id = form.dataset.id, act = submitter?.value;
      const lines = Object.entries(v).filter(([k]) => k.startsWith('l_')).map(([k, val]) => ({ id: Number(k.slice(2)), qty: Number(val) }));
      if (act === 'approve') await POST(`/inventory/requisitions/${id}/approve`, { lines: lines.map((l) => ({ id: l.id, qty_approved: l.qty })) });
      else if (act === 'reject') await POST(`/inventory/requisitions/${id}/reject`, { reason: v.reason });
      else if (act === 'issue') { const r = await POST(`/inventory/requisitions/${id}/issue`, { lines: lines.map((l) => ({ id: l.id, qty_issued: l.qty })) }); toast(`Issued. Cost ${ugx(r.total)}.`); }
      else if (act === 'cancel') await POST(`/inventory/requisitions/${id}/cancel`);
      closeModal(); if (act !== 'issue') toast({ approve: 'Approved.', reject: 'Rejected.', cancel: 'Cancelled.' }[act] || 'Done.'); render();
    },
    'po-act': async (v, form, submitter) => {
      const id = form.dataset.id, act = submitter?.value;
      if (act === 'approve') await POST(`/inventory/purchase-orders/${id}/approve`);
      else if (act === 'cancel') { if (!confirm('Cancel this order?')) return; await POST(`/inventory/purchase-orders/${id}/cancel`); }
      else if (act === 'receive') {
        const lines = Object.entries(v).filter(([k]) => k.startsWith('q_')).map(([k, q]) => ({ item_id: Number(k.slice(2)), qty: Number(q), unit_cost: Number(v['c_' + k.slice(2)]) })).filter((l) => l.qty > 0);
        const g = await POST('/inventory/receipts', { po_id: Number(id), invoice_ref: v.invoice_ref, lines }); toast(`${esc(g.code)} received: ${ugx(g.total)}.`);
      }
      closeModal(); if (act !== 'receive') toast(act === 'approve' ? 'Order approved.' : 'Order cancelled.'); render();
    },
    login: async (v) => {
      try {
        const r = await POST('/auth/login', v);
        if (r.mfa_required) { renderMfaStep(r.challenge); return; }
        ME = r.user; await boot();
      } catch (e) { renderLogin(e.message); }
    },
    'mfa-off': async (v) => { await POST('/auth/mfa/disable', { password: v.password }); closeModal(); toast('Two-step sign-in is off.'); },
    'login-mfa': async (v, form) => {
      try {
        const r = await POST('/auth/mfa', { challenge: form.dataset.challenge, code: v.code });
        ME = r.user;
        if (r.recovery_codes_left !== undefined) toast(`Signed in with a recovery code. ${r.recovery_codes_left} left. Make new ones under Two-step.`, r.recovery_codes_left < 3);
        await boot();
      } catch (e) { if (/expired|password again/.test(e.message)) renderLogin(e.message); else renderMfaStep(form.dataset.challenge, e.message); }
    },
    'mfa-enable': async (v) => {
      const r = await POST('/auth/mfa/enable', { code: v.code });
      showRecoveryCodes(r.recovery_codes, true);
    },
    'res-search': (v) => { ui.q.res = v.q; render(); },
    avail: (v) => { ui.q.availFrom = v.from; render(); },
    rep: (v) => { ui.q.repDate = v.date; render(); },
    possales: (v) => { ui.q.posDate = v.date; render(); },
    'open-shift': async (v) => { await POST('/pos/shift/open', { outlet_id: Number(v.outlet_id), opening_float: Number(v.opening_float) }); ui.posOutlet = Number(v.outlet_id); toast('Shift opened.'); render(); },
    settings: async (v) => { await PUT('/settings', { property_name: v.property_name, vat_rate: Number(v.vat_rate) }); toast('Settings saved.'); refresh(); },
  };

  /* ---------- Phase 12: WhatsApp inbox, phone book, set-up ---------- */
  const WA_MODE = { live: ['Connected', 'ok'], practice: ['Practice mode', 'warn'], off: ['Not connected', 'bad'] };
  const WA_TICK = { queued: ['Sending…', ''], sent: ['Sent ✓', ''], delivered: ['Delivered ✓✓', ''], read: ['Read ✓✓', 'read'], failed: ['Not delivered', 'err'], received: ['', ''] };
  const WA_PARAM = { first_name: 'First name', last_name: 'Last name', property: 'Hotel name', code: 'Booking number', arrival: 'Arrival date', departure: 'Departure date', nights: 'Nights', room: 'Room number', room_type: 'Room type', check_in_time: 'Check-in time', check_out_time: 'Check-out time', review_link: 'Review page' };
  const WA_FILTERS = [['open', 'Open'], ['hot', 'Hot leads'], ['unread', 'Unread'], ['in_house', 'In-house'], ['done', 'Done'], ['all', 'All']];
  const STAGE = { explorer: ['Explorer', ''], interested: ['Interested', 'info'], buyer: ['Buyer', 'warn'], ready: ['Ready to book', 'bad'] };
  const intentPill = (c) => (c.intent_stage ? pill(`${STAGE[c.intent_stage][0]} ${c.intent_score}%`, STAGE[c.intent_stage][1]) : '');
  const PB_KIND = { all: 'Everyone', guests: 'Guests', in_house: 'In-house guests', contacts: 'Other contacts', supplier: 'Suppliers', transport: 'Transport / drivers', partner: 'Partners / tour operators', staff: 'Staff', emergency: 'Emergency', other: 'Other' };
  const PB_CAT = { supplier: 'Supplier', transport: 'Transport / driver', partner: 'Partner / tour operator', staff: 'Staff', emergency: 'Emergency', other: 'Other' };
  const linkify = (t) => esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`).replace(/\n/g, '<br>');
  const waPill = (g) => (g.whatsapp_opt_out_at ? pill('WhatsApp: replied STOP', 'bad') : g.whatsapp_opt_in ? pill('WhatsApp: agreed', 'ok') : pill('WhatsApp: not asked'));
  const hoursLeft = (iso) => Math.max(0, Math.round((new Date(iso) - Date.now()) / 36e5));
  const modeNote = (mode) => (mode === 'practice' ? '<p class="note">Practice mode: messages are kept in the system and not sent to anyone. Use “Reply as the guest” to try conversations. An administrator connects WhatsApp in WhatsApp set-up.</p>'
    : mode === 'off' ? '<p class="note err">WhatsApp is not connected yet, so nothing can be sent. An administrator connects it in WhatsApp set-up.</p>' : '');

  function waListHtml(list, openId) {
    if (!list.length) return '<p class="muted small pad">No conversations here.</p>';
    return list.map((c) => `<a class="wa-item ${String(c.id) === String(openId) ? 'on' : ''}" href="#inbox/${c.id}">
      <span class="wa-top"><b>${esc(c.display_name)}</b><span class="small muted">${c.last ? ftime(c.last.created_at) : ''}</span></span>
      <span class="wa-sub"><span class="small muted wa-prev">${c.last ? (c.last.direction === 'out' ? 'You: ' : '') + esc(String(c.last.body || '').slice(0, 80)) : 'No messages yet'}</span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</span>
      <span class="small">${intentPill(c)} ${c.room ? pill('Room ' + c.room, 'ink') + ' ' : ''}${c.vip ? pill('VIP', 'warn') + ' ' : ''}${c.opted_out_at ? pill('STOP', 'bad') : c.window_open ? pill('Can reply', 'ok') : ''}${c.assigned_name ? ` <span class="muted">· ${esc(c.assigned_name)}</span>` : ''}</span></a>`).join('');
  }
  function waMsgsHtml(msgs) {
    if (!msgs.length) return '<p class="muted small center pad">No messages yet. Send a template to start the conversation.</p>';
    let day = '';
    return msgs.map((m) => {
      const d = new Date(m.created_at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      const sep = d !== day ? `<div class="wa-day">${esc((day = d))}</div>` : '';
      const [tick, cls] = WA_TICK[m.status] || ['', ''];
      const who = m.direction === 'out' ? (m.automation_name ? `Automation · ${esc(m.automation_name)}` : m.sent_by_name ? esc(m.sent_by_name) : 'System') : '';
      return `${sep}<div class="wa-msg ${m.direction}"><div class="wa-bubble">${m.template_name ? `<span class="wa-tpl">Template · ${esc(m.template_name)}</span>` : ''}${linkify(m.body || '')}
        <span class="wa-meta">${who ? who + ' · ' : ''}${new Date(m.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${tick ? ` · <span class="${cls}">${tick}</span>` : ''}</span>
        ${m.status === 'failed' && m.error ? `<span class="wa-err">${esc(m.error)}</span>` : ''}</div></div>`;
    }).join('');
  }
  function tplFields(t) {
    return t ? `${t.body.match(/\{\{\d+\}\}/g) ? [...new Set(t.body.match(/\{\{(\d+)\}\}/g))].map((ph, i) => `<label>${esc(ph)} ${t.params[i] ? `<span class="muted">${esc(WA_PARAM[t.params[i]] || t.params[i])}</span>` : ''}<input name="p_${i}" value="${esc(t.values[i] || '')}" required maxlength="300"></label>`).join('') : ''}
      <p class="small muted">Preview</p><div class="wa-msg out"><div class="wa-bubble" id="wa-preview">${linkify(t.body.replace(/\{\{(\d+)\}\}/g, (m, n) => t.values[Number(n) - 1] || m))}</div></div>` : '';
  }
  function waComposer(d) {
    const c = d.conversation;
    if (d.mode === 'off') return '';
    if (c.opted_out_at) return '<p class="note err">This person replied STOP and does not want WhatsApp messages. They can send START to allow them again.</p>';
    const tpls = d.templates;
    const tplForm = tpls.length ? `<form class="form wa-tpl-form" data-form="wa-template" data-id="${c.id}"><label>Template<select name="template_id">${opts(tpls.map((t) => [t.id, `${t.name}${t.category === 'marketing' ? ' (promotional)' : ''}`]), ui.waTpl || tpls[0].id)}</select></label>
        <div id="wa-tpl-fields">${tplFields(tpls.find((t) => String(t.id) === String(ui.waTpl)) || tpls[0])}</div><div class="actions"><button class="btn btn-gold">Send template</button></div></form>`
      : `<p class="note">No approved templates yet.${CAN['messages.manage'] ? ' <a href="#whatsapp">Set them up</a>.' : ' Ask a manager to set them up.'}</p>`;
    if (!c.window_open) {
      return `<div class="wa-compose"><p class="small muted">${c.last_inbound_at ? `More than 24 hours since ${esc(c.display_name)} last wrote` : `${esc(c.display_name)} has not written yet`}: WhatsApp only allows an approved template until they reply.${d.guest && !d.guest.whatsapp_opt_in ? ' <b>The guest has not agreed to WhatsApp messages</b>: record it on the registration card first.' : ''}</p>${tplForm}</div>`;
    }
    return `<div class="wa-compose"><form class="form" data-form="wa-send" data-id="${c.id}"><label class="sr">Message<textarea name="text" rows="3" maxlength="4096" placeholder="Type a message… (Enter to send, Shift+Enter for a new line)" required></textarea></label>
        <div class="row between"><span class="small muted">Free replies allowed for ${hoursLeft(c.window_ends)} more hour${hoursLeft(c.window_ends) === 1 ? '' : 's'}.</span><span class="row">${CAN['assistant.use'] && ui.aiStatus?.ai_enabled ? `<button type="button" class="btn btn-ghost" data-action="wa-suggest" data-id="${c.id}">Suggest a reply</button>` : ''}<button class="btn btn-gold">Send</button></span></div></form>
      ${tpls.length ? `<details class="mt"><summary class="small">Send a template instead</summary>${tplForm}</details>` : ''}</div>`;
  }
  function intentCard(c) {
    if (!c.intent_stage) return '';
    const sig = c.intent_signals || [];
    const bar = (label, v) => `<div class="meter"><span>${label}</span><div class="hk-mini"><span class="w-${Math.round(v / 5) * 5}"></span></div><b>${v}%</b></div>`;
    return `<div class="intent st-${c.intent_stage}"><h3 class="sub3">Buying signals</h3><p>${pill(STAGE[c.intent_stage][0], STAGE[c.intent_stage][1])}</p>${bar('Likely to book', c.intent_score)}${bar('Confidence', c.intent_confidence)}${bar('Interest depth', c.intent_depth)}
      ${c.first_purchase_signal_at ? `<p class="small"><b>First asked to book or pay:</b> ${ftime(c.first_purchase_signal_at)}</p>` : ''}
      <ul class="sig">${sig.map((x) => `<li class="${x.weight < 0 ? 'neg' : ''}"><b>${x.weight > 0 ? '+' : ''}${x.weight}</b> ${esc(x.label)}${x.quote ? `<br><span class="small muted">“${esc(x.quote)}”</span>` : ''}</li>`).join('')}</ul>
      <p class="small muted">${c.intent_stage === 'ready' ? 'Send the price and how to pay now: they are asking to book.' : c.intent_stage === 'buyer' ? 'Specific questions: give a clear price for their dates and offer to hold the room.' : c.intent_stage === 'interested' ? 'Interested: answer, then ask for their dates and how many guests.' : 'Just looking: share the website and a photo or two; ask when they plan to travel.'}</p></div>`;
  }
  function waGuestHtml(d) {
    const c = d.conversation, g = d.guest;
    const assign = `<div class="row mt"><button class="btn btn-sm btn-ghost" data-action="wa-assign" data-id="${c.id}">${c.assigned_to === ME.id ? 'Unassign me' : 'Assign to me'}</button><button class="btn btn-sm btn-ghost" data-action="wa-status" data-id="${c.id}" data-s="${c.status === 'done' ? 'open' : 'done'}">${c.status === 'done' ? 'Reopen' : 'Mark done'}</button></div>`;
    if (!g) {
      return `${intentCard(c)}<h2 class="sec">${esc(c.display_name)}</h2><p class="small">${esc(c.phone)}${c.contact_company ? ` · ${esc(c.contact_company)}` : ''}</p>
        ${c.contact_id ? '<p class="small muted">From the phone book.</p>' : `<p class="small muted">Not linked to a guest profile.</p><form class="form" data-form="wa-link" data-id="${c.id}"><label>Link to a guest (search)<input name="q" placeholder="Name or phone" required></label><button class="btn btn-sm btn-ghost">Find</button></form><div id="wa-link-results"></div>`}${assign}`;
    }
    return `${intentCard(c)}<h2 class="sec"><a href="#guest/${g.id}">${esc(guestName(g))}</a> ${g.vip ? pill('VIP', 'warn') : ''}</h2><p class="small">${esc(c.phone)}${g.email ? `<br>${esc(g.email)}` : ''}</p><p>${waPill(g)}</p>
      ${CAN['guests.manage'] && !g.whatsapp_opt_out_at ? `<button class="btn btn-sm btn-ghost" data-action="wa-optin" data-id="${g.id}" data-c="${g.whatsapp_opt_in ? 0 : 1}">${g.whatsapp_opt_in ? 'Withdraw WhatsApp permission' : 'Guest agreed to WhatsApp'}</button>` : ''}
      ${d.stays.length ? `<h3 class="sub3 mt">Stays</h3>${d.stays.map((s) => `<p class="small"><a href="#res/${s.id}">${esc(s.code)}</a> ${statusPill(s.status)}<br>${fdate(s.arrival)} → ${fdate(s.departure)}${s.room ? ` · room ${esc(s.room)}` : ` · ${esc(s.room_type)}`}</p>`).join('')}` : '<p class="small muted">No stays yet.</p>'}
      ${g.preferences ? `<h3 class="sub3">Preferences</h3><p class="small">${esc(g.preferences)}</p>` : ''}${g.notes ? `<h3 class="sub3">Notes</h3><p class="small">${esc(g.notes)}</p>` : ''}${assign}`;
  }

  VIEWS.inbox = async (id) => {
    const f = ui.waFilter || 'open';
    const list = await GET(`/messages/conversations?filter=${f}&q=${encodeURIComponent(ui.waQ || '')}`);
    if (CAN['assistant.use'] && !ui.aiStatus) ui.aiStatus = await GET('/assistant/status').catch(() => ({}));
    const d = id ? await GET(`/messages/conversations/${id}`) : null;
    ui.waOpen = d ? { id: d.conversation.id, sig: waSig(d) } : null;
    ui.waTplList = d?.templates || [];
    updateWaBadge();
    return `<div class="page-head"><div><h1 class="page">WhatsApp inbox</h1><p class="sub">Guests' WhatsApp messages, answered by the front desk from here. ${pill(...WA_MODE[list.mode])}</p></div>
      <div class="row"><button class="btn btn-gold" data-action="wa-new">+ New chat</button><a class="btn btn-ghost" href="#phonebook">Phone book</a></div></div>${modeNote(list.mode)}
      <div class="wa ${d ? 'has-open' : ''}"><aside class="card wa-list"><form class="form" data-form="wa-search"><input name="q" value="${esc(ui.waQ || '')}" placeholder="Search name or number" aria-label="Search conversations"></form>
        <div class="wa-filters">${WA_FILTERS.map(([k, l]) => `<button type="button" class="${k === f ? 'on' : ''}" data-action="wa-filter" data-f="${k}">${l}</button>`).join('')}</div>
        <div id="wa-items">${waListHtml(list.conversations, id)}</div></aside>
      ${d ? `<section class="card wa-thread"><div class="wa-head"><a class="wa-back" href="#inbox">←</a><div><b>${esc(d.conversation.display_name)}</b><br><span class="small muted">${esc(d.conversation.phone)}${d.conversation.room ? ` · room ${esc(d.conversation.room)}` : ''}</span></div>
          <span>${d.conversation.opted_out_at ? pill('Replied STOP', 'bad') : d.conversation.window_open ? pill(`Reply window: ${hoursLeft(d.conversation.window_ends)} h`, 'ok') : pill('Template only')}</span></div>
          <div class="wa-msgs" id="wa-msgs">${waMsgsHtml(d.messages)}</div>${waComposer(d)}
          ${d.mode === 'practice' ? `<form class="form row wa-practice" data-form="wa-practice" data-id="${d.conversation.id}"><input name="text" placeholder="Reply as the guest (practice)" aria-label="Reply as the guest" required><button class="btn btn-sm btn-ghost">Reply as guest</button></form>` : ''}</section>
        <aside class="card wa-guest">${waGuestHtml(d)}</aside>`
        : '<section class="card wa-thread wa-empty"><p class="muted center">Choose a conversation, or start a new chat with a guest from the phone book.</p></section>'}</div>`;
  };
  const waSig = (d) => d.messages.map((m) => m.id + m.status).join(',') + '|' + d.conversation.window_open + d.conversation.opted_out_at;
  function scrollWa() { const m = $('#wa-msgs'); if (m) m.scrollTop = m.scrollHeight; }
  async function refreshInbox() {
    if (route().r !== 'inbox' || !$('#modal').hidden || !$('#wa-items')) return;
    try {
      const list = await GET(`/messages/conversations?filter=${ui.waFilter || 'open'}&q=${encodeURIComponent(ui.waQ || '')}`);
      $('#wa-items').innerHTML = waListHtml(list.conversations, route().id);
      if (ui.waOpen && String(ui.waOpen.id) === route().id) {
        const d = await GET(`/messages/conversations/${ui.waOpen.id}`);
        const sig = waSig(d);
        // a new message or a change in the reply window redraws the thread; the text being typed is kept
        if (sig !== ui.waOpen.sig) {
          const windowChanged = sig.split('|')[1] !== ui.waOpen.sig.split('|')[1];
          ui.waOpen.sig = sig;
          if (windowChanged) { const draft = $('form[data-form=wa-send] textarea')?.value; await render(); const t = $('form[data-form=wa-send] textarea'); if (t && draft) t.value = draft; }
          else { $('#wa-msgs').innerHTML = waMsgsHtml(d.messages); scrollWa(); }
        }
      }
      updateWaBadge(list.conversations);
    } catch { /* the next refresh tries again */ }
  }
  async function updateWaBadge(list) {
    if (!CAN['messages.use'] || !$('#side-nav')) return;
    const n = list ? list.reduce((a, c) => a + (c.status === 'open' ? c.unread : 0), 0) : (await GET('/messages/unread').catch(() => ({ unread: 0 }))).unread;
    const a = $('#side-nav a[href="#inbox"]'); if (!a) return;
    let b = a.querySelector('.badge'); if (!b) { b = document.createElement('span'); b.className = 'badge'; a.appendChild(b); }
    b.textContent = n || ''; b.hidden = !n;
    const t = $('#tab-wa'); if (t) { t.textContent = n || ''; t.hidden = !n; }
  }

  VIEWS.phonebook = async () => {
    const f = ui.pb || { kind: 'all', q: '' };
    const rows = await GET(`/messages/phonebook?kind=${f.kind}&q=${encodeURIComponent(f.q)}`);
    const qs = `kind=${encodeURIComponent(f.kind)}&q=${encodeURIComponent(f.q)}`;
    const waCell = (r) => (r.type !== 'guest' ? '' : r.whatsapp === 'yes' ? pill('Agreed', 'ok') : r.whatsapp === 'stopped' ? pill('STOP', 'bad') : pill('Not asked'));
    return `<div class="page-head"><div><h1 class="page">Phone book</h1><p class="sub">Every guest's contacts from their profiles, plus suppliers, drivers and partners. Call or WhatsApp in one tap.</p></div>
      <div class="row"><button class="btn btn-gold" data-action="pb-add">+ Add contact</button><a class="btn btn-ghost" href="/api/messages/phonebook/export?format=vcf&${qs}" download>Export to phone (vCard)</a><a class="btn btn-ghost" href="/api/messages/phonebook/export?format=csv&${qs}" download>Export CSV</a></div></div>
      <div class="card"><form class="form" data-form="pb-filter"><div class="two"><label>Search<input name="q" value="${esc(f.q)}" placeholder="Name, company, email or number"></label><label>Show<select name="kind">${opts(Object.entries(PB_KIND), f.kind)}</select></label></div><div class="actions"><button class="btn btn-gold">Show</button></div></form>
        <p class="small muted">To put these contacts on the front-desk phone: tap <b>Export to phone</b>, open the file on the phone (or import it at contacts.google.com) and they appear in the phone's contacts and in WhatsApp. Guests are labelled “(${esc(SETTINGS.property_name)} guest)”.</p></div>
      <div class="card mt"><p class="small muted">${rows.length} contact${rows.length === 1 ? '' : 's'}</p>${table(['Name', 'Type', 'Phone', 'Email', 'WhatsApp', ''], rows.map((r) => `<tr>
        <td>${r.type === 'guest' ? `<a href="#guest/${r.id}">${esc(r.name)}</a>${r.vip ? ' ' + pill('VIP', 'warn') : ''}${r.in_house ? ' ' + pill('Room ' + (r.room || ''), 'ink') : ''}` : `<b>${esc(r.name)}</b>${r.company ? `<br><span class="small muted">${esc(r.company)}</span>` : ''}`}</td>
        <td class="small">${r.type === 'guest' ? `Guest${r.stays ? ` · ${r.stays} stay${r.stays === 1 ? '' : 's'}` : ''}` : esc(PB_CAT[r.category] || 'Other')}</td>
        <td class="nowrap">${r.phone_intl ? `<a href="tel:${esc(r.phone_intl)}">${esc(r.phone_intl)}</a>` : esc(r.phone || '–')}${r.phone2 ? `<br><a class="small" href="tel:${esc(r.phone2)}">${esc(r.phone2)}</a>` : ''}</td>
        <td class="small">${r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ''}</td><td>${waCell(r)}</td>
        <td class="right nowrap">${r.wa_id ? `<button class="btn btn-sm" data-action="wa-open" data-${r.type}="${r.id}" data-conv="${r.conversation_id || ''}">WhatsApp</button> ` : ''}${r.type === 'contact' ? `<button class="btn btn-sm btn-ghost" data-action="pb-edit" data-id="${r.id}">Edit</button>` : ''}</td></tr>`), 'Nobody matches.')}</div>`;
  };
  const contactForm = (k = {}) => `<form class="form" data-form="ops-modal"><div class="two"><label>Name<input name="name" value="${esc(k.name || '')}" required maxlength="120"></label><label>Company<input name="company" value="${esc(k.company || '')}" maxlength="120"></label></div>
    <div class="two"><label>Category<select name="category">${opts(Object.entries(PB_CAT), k.category || 'supplier')}</select></label><label>Email<input name="email" type="email" value="${esc(k.email || '')}" maxlength="120"></label></div>
    <div class="two"><label>Phone (mobile / WhatsApp)<input name="phone" value="${esc(k.phone || '')}" maxlength="40" placeholder="0772 123456 or +254 712 345678"></label><label>Second phone<input name="phone2" value="${esc(k.phone2 || '')}" maxlength="40"></label></div>
    <label>Notes<input name="notes" value="${esc(k.notes || '')}" maxlength="500"></label>
    <div class="actions">${k.id ? `<button type="button" class="btn btn-bad" data-action="pb-delete" data-id="${k.id}">Delete</button>` : ''}${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`;

  VIEWS.whatsapp = async () => {
    const d = await GET('/messages/setup');
    ui.waSetup = d;
    const when = (a) => (a.trigger === 'pre_arrival' ? `${a.days} day${a.days === 1 ? '' : 's'} before arrival` : a.trigger === 'mid_stay' ? `${Math.max(1, a.days)} day${Math.max(1, a.days) === 1 ? '' : 's'} after arrival` : a.trigger === 'pre_departure' ? (a.days ? `${a.days} day${a.days === 1 ? '' : 's'} before departure` : 'On departure day') : a.trigger === 'post_stay' ? `${a.days} day${a.days === 1 ? '' : 's'} after check-out` : d.triggers[a.trigger]);
    const steps = d.connected ? '' : `<ol class="steps-list small"><li>Create a Meta Business account and a WhatsApp Business app at developers.facebook.com, and add the hotel's phone number.</li>
      <li>In the hosting dashboard (Render → azeli-pms → Environment) add <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_APP_SECRET</code>, <code>WHATSAPP_VERIFY_TOKEN</code> and <code>WHATSAPP_DISPLAY_NUMBER</code>.</li>
      <li>In the Meta app, under WhatsApp → Configuration, paste the webhook address below and the same verify token, then subscribe to <b>messages</b>.</li><li>Submit the templates below in WhatsApp Manager with the same name and wording; tick “approved” here once they show as Active.</li></ol><p class="small muted">The go-live guide (docs/GO-LIVE.md, Part D) has every click.</p>`;
    return `<div class="page-head"><div><h1 class="page">WhatsApp set-up</h1><p class="sub">Connection, message templates and the automations that follow guests through their stay.</p></div></div>
      <div class="grid g2"><div class="card"><div class="row between"><h2 class="sec">Connection</h2>${pill(...WA_MODE[d.mode])}</div>
        <dl class="kv"><dt>Number</dt><dd>${esc(d.display_number || (d.connected ? 'Connected' : '–'))}</dd><dt>Webhook address</dt><dd><code class="mono">${esc(d.webhook_url)}</code></dd>
        <dt>Verify token</dt><dd>${d.has_verify_token ? pill('Set', 'ok') : pill('Missing', 'bad')}</dd><dt>App secret</dt><dd>${d.has_app_secret ? pill('Set', 'ok') : pill('Missing', 'bad')} <span class="small muted">needed to accept incoming messages</span></dd><dt>API version</dt><dd>${esc(d.api_version)}</dd></dl>${modeNote(d.mode)}
        <div class="row mt"><button class="btn btn-sm" data-action="wa-check">Check the connection</button>${d.connected ? '<button class="btn btn-sm btn-ghost" data-action="wa-test-msg">Send a test message</button>' : ''}</div><div id="wa-check-out"></div>${steps}</div>
      <div class="card"><h2 class="sec">Numbers and quiet hours</h2><form class="form" data-form="wa-settings"><label>Country code for local numbers<input name="phone_country_code" value="${esc(d.settings.phone_country_code)}" inputmode="numeric" maxlength="4" required></label>
        <p class="small muted">A number written as 0772 123456 becomes +${esc(d.settings.phone_country_code)} 772 123456. Foreign guests' numbers need their own code (+44 …).</p>
        <div class="two"><label>Automations wait from (hour)<input type="number" name="wa_quiet_from" min="0" max="23" value="${d.settings.wa_quiet_from}" required></label><label>until (hour)<input type="number" name="wa_quiet_to" min="0" max="23" value="${d.settings.wa_quiet_to}" required></label></div>
        <p class="small muted">Hotel time (${esc(d.settings.timezone)}). Nothing automatic goes out at night; it waits until the morning.</p><div class="actions"><button class="btn btn-gold">Save</button></div></form></div></div>
      <div class="card mt"><div class="row between"><h2 class="sec">Automations</h2><button class="btn btn-sm btn-ghost" data-action="wa-run">Run now</button></div>
        <p class="small muted">Each one sends its template once per stay, only to guests who agreed to WhatsApp messages (promotional ones also need marketing consent). Checked every minute.</p>
        ${table(['Automation', 'When', 'Template', 'Status', '#Sent', 'Skipped', ''], d.automations.map((a) => { const st = d.stats[a.id] || {}; return `<tr><td><b>${esc(a.name)}</b></td><td class="small">${esc(when(a))}</td><td class="small">${esc(a.template_name)}${a.approved ? '' : ' ' + pill('not approved', 'warn')}</td>
          <td>${a.enabled ? pill('On', 'ok') : pill('Off')}</td><td class="num">${st.sent || 0}</td><td class="small">${st.skipped ? `${st.skipped}: ${(st.reasons || []).map((r) => `${esc(r.reason)} (${r.n})`).join('; ')}` : ''}</td>
          <td class="right"><button class="btn btn-sm btn-ghost" data-action="wa-auto" data-id="${a.id}">Edit</button></td></tr>`; }))}
        <div class="actions"><button class="btn btn-ghost" data-action="wa-auto">+ New automation</button></div></div>
      <div class="card mt"><div class="row between"><h2 class="sec">Message templates</h2><button class="btn btn-sm btn-ghost" data-action="wa-tpl">+ New template</button></div>
        <p class="small muted">WhatsApp only lets a business start a conversation (or write after 24 hours of silence) with a template it approved. Create each one in WhatsApp Manager with exactly this name, language and wording, then tick “approved”. Utility templates are about the guest's booking; promotional ones are marketing.</p>
        ${table(['Name', 'Type', 'Wording', 'Status', ''], d.templates.map((t) => `<tr><td><code class="mono nowrap">${esc(t.name)}</code><br><span class="small muted">${esc(t.language)}</span></td><td class="small">${t.category === 'marketing' ? 'Promotional' : 'Utility'}</td>
          <td class="small">${esc(t.body)}<br><span class="muted">${t.params.map((p, i) => `{{${i + 1}}} = ${esc(d.param_keys[p] || '?')}`).join(' · ')}</span></td><td>${t.approved ? pill('Approved', 'ok') : pill('Not approved')}</td>
          <td class="right"><button class="btn btn-sm btn-ghost" data-action="wa-tpl" data-id="${t.id}">Edit</button></td></tr>`))}</div>
`;
  };

  Object.assign(OPS_A, {
    'wa-filter': (d) => { ui.waFilter = d.f; render(); },
    'wa-new': () => modal('New WhatsApp chat', `<form class="form" data-form="ops-modal"><label>Phone number<input name="phone" required maxlength="40" placeholder="0772 123456 or +44 7700 900123"></label>
      <p class="small muted">Tip: open a guest from the <a href="#phonebook">phone book</a> or their profile to link the chat to them. A new chat starts with a template; free messages are allowed once they reply.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Open chat</button></div></form>`,
    async (v) => { const r = await POST('/messages/conversations', { phone: v.phone }); location.hash = `#inbox/${r.id}`; }),
    'wa-open': async (d) => {
      if (d.conv) { location.hash = `#inbox/${d.conv}`; return; }
      const r = await POST('/messages/conversations', d.guest ? { guest_id: Number(d.guest) } : { contact_id: Number(d.contact) });
      location.hash = `#inbox/${r.id}`;
    },
    'wa-assign': async (d) => { const c = (await GET(`/messages/conversations/${d.id}?peek=1`)).conversation; await PUT(`/messages/conversations/${d.id}`, { assigned_to: c.assigned_to === ME.id ? null : ME.id }); render(); },
    'wa-status': async (d) => { await PUT(`/messages/conversations/${d.id}`, { status: d.s }); toast(d.s === 'done' ? 'Marked done. It reopens when the guest writes again.' : 'Reopened.'); render(); },
    'wa-optin': async (d) => { await PUT(`/messages/guests/${d.id}/whatsapp`, { opt_in: d.c === '1' }); toast(d.c === '1' ? 'Recorded: the guest agreed to WhatsApp messages.' : 'WhatsApp permission withdrawn.'); render(); },
    'wa-link-guest': async (d) => { await PUT(`/messages/conversations/${d.conv}`, { guest_id: Number(d.id) }); toast('Linked to the guest profile.'); render(); },
    'wa-run': async () => { const r = await POST('/messages/automations/run'); toast(`${r.queued} message${r.queued === 1 ? '' : 's'} sent${r.skipped ? `, ${r.skipped} skipped` : ''}.`); render(); },
    'pb-add': () => modal('Add contact', contactForm(), async (v) => { await POST('/messages/contacts', v); return 'Contact saved.'; }),
    'pb-edit': async (d) => {
      const k = (await GET(`/messages/phonebook?kind=contacts`)).find((x) => String(x.id) === d.id);
      modal(`Edit ${k.name}`, contactForm(k), async (v) => { await PUT(`/messages/contacts/${k.id}`, v); return 'Contact saved.'; });
    },
    'pb-delete': async (d) => { if (!confirm('Delete this contact?')) return; await POST(`/messages/contacts/${d.id}/delete`); closeModal(); toast('Contact deleted.'); render(); },
    'wa-tpl': (d) => {
      const s = ui.waSetup, t = s.templates.find((x) => String(x.id) === d.id) || { name: '', language: 'en', category: 'utility', body: '', params: [], approved: false };
      const n = Math.max(3, (t.body.match(/\{\{\d+\}\}/g) || []).length);
      modal(t.id ? `Template ${t.name}` : 'New template', `<form class="form" data-form="ops-modal"><div class="three"><label>Name (as in WhatsApp Manager)<input name="name" value="${esc(t.name)}" required pattern="[a-z0-9_]+" maxlength="100" placeholder="spa_offer"></label>
        <label>Language<input name="language" value="${esc(t.language)}" required maxlength="6"></label><label>Type<select name="category">${opts([['utility', 'Utility (about their booking)'], ['marketing', 'Promotional (marketing)']], t.category)}</select></label></div>
        <label>Wording, with {{1}}, {{2}} … for the parts that change<textarea name="body" rows="4" required maxlength="1024">${esc(t.body)}</textarea></label>
        <div class="three">${Array.from({ length: Math.min(8, n + 1) }, (_, i) => `<label>{{${i + 1}}} is<select name="param_${i}">${opts([['', '–'], ...Object.entries(s.param_keys)], t.params[i] || '')}</select></label>`).join('')}</div>
        <p class="small muted">Only as many as the wording uses are kept.</p><label class="row"><input type="checkbox" name="approved" value="1" ${t.approved ? 'checked' : ''}> Approved: WhatsApp Manager shows this template as Active</label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => {
        const body = { name: v.name, language: v.language, category: v.category, body: v.body, approved: !!v.approved, params: Object.keys(v).filter((k) => k.startsWith('param_')).sort((a, b) => a.slice(6) - b.slice(6)).map((k) => v[k]) };
        if (t.id) await PUT(`/messages/templates/${t.id}`, body); else await POST('/messages/templates', body);
        return 'Template saved.';
      });
    },
    'wa-auto': (d) => {
      const s = ui.waSetup, a = s.automations.find((x) => String(x.id) === d.id) || { name: '', trigger: 'pre_arrival', days: 1, template_id: s.templates[0]?.id, enabled: false };
      modal(a.id ? a.name : 'New automation', `<form class="form" data-form="ops-modal"><label>Name<input name="name" value="${esc(a.name)}" required maxlength="80"></label>
        <div class="two"><label>When<select name="trigger">${opts(Object.entries(s.triggers), a.trigger)}</select></label><label>Days<input type="number" name="days" min="0" max="60" value="${a.days}"></label></div>
        <label>Template<select name="template_id">${opts(s.templates.map((t) => [t.id, `${t.name}${t.approved ? '' : ' (not approved yet)'}`]), a.template_id)}</select></label>
        <label class="row"><input type="checkbox" name="enabled" value="1" ${a.enabled ? 'checked' : ''}> On</label><p class="small muted">When switched on, it does not write to bookings made before that moment (booking confirmations) and never at night.</p>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { const body = { name: v.name, trigger: v.trigger, days: Number(v.days || 0), template_id: Number(v.template_id), enabled: !!v.enabled }; if (a.id) await PUT(`/messages/automations/${a.id}`, body); else await POST('/messages/automations', body); return 'Automation saved.'; });
    },
  });
  Object.assign(OPS_FORMS, {
    'wa-search': (v) => { ui.waQ = v.q; render(); },
    'wa-send': async (v, form) => { await POST(`/messages/conversations/${form.dataset.id}/messages`, { text: v.text }); form.reset(); await render(); scrollWa(); $('form[data-form=wa-send] textarea')?.focus(); },
    'wa-template': async (v, form) => {
      const params = Object.keys(v).filter((k) => k.startsWith('p_')).sort((a, b) => a.slice(2) - b.slice(2)).map((k) => v[k]);
      await POST(`/messages/conversations/${form.dataset.id}/messages`, { template_id: Number(v.template_id), params }); toast('Template sent.'); await render(); scrollWa();
    },
    'wa-practice': async (v, form) => { await POST(`/messages/conversations/${form.dataset.id}/practice-reply`, { text: v.text }); await render(); scrollWa(); $('form[data-form=wa-practice] input')?.focus(); },
    'wa-settings': async (v) => { await PUT('/messages/settings', { phone_country_code: v.phone_country_code, wa_quiet_from: Number(v.wa_quiet_from), wa_quiet_to: Number(v.wa_quiet_to) }); toast('Saved.'); render(); },
    'pb-filter': (v) => { ui.pb = { q: v.q, kind: v.kind }; render(); },
    'wa-link': async (v, form) => {
      const rows = (await GET(`/messages/phonebook?kind=guests&q=${encodeURIComponent(v.q)}`)).slice(0, 8);
      $('#wa-link-results').innerHTML = rows.length ? rows.map((g) => `<p class="small"><button class="btn btn-sm btn-ghost" data-action="wa-link-guest" data-conv="${form.dataset.id}" data-id="${g.id}">Link</button> ${esc(g.name)} <span class="muted">${esc(g.phone || '')}</span></p>`).join('') : '<p class="small muted">No guest found.</p>';
    },
  });
  // template picker: choosing a template shows its values; typing updates the preview
  document.addEventListener('change', (e) => {
    if (e.target.name !== 'template_id' || !e.target.closest('form[data-form=wa-template]')) return;
    ui.waTpl = e.target.value;
    const t = (ui.waTplList || []).find((x) => String(x.id) === e.target.value);
    if (t) e.target.closest('form').querySelector('#wa-tpl-fields').innerHTML = tplFields(t);
  });
  document.addEventListener('input', (e) => {
    const form = e.target.closest('form[data-form=wa-template]'); if (!form) return;
    const t = (ui.waTplList || []).find((x) => String(x.id) === form.querySelector('[name=template_id]').value); if (!t) return;
    const vals = [...form.querySelectorAll('[name^=p_]')].map((i) => i.value);
    form.querySelector('#wa-preview').innerHTML = linkify(t.body.replace(/\{\{(\d+)\}\}/g, (m, n) => vals[Number(n) - 1] || m));
  });
  // Enter sends, Shift+Enter makes a new line
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || !e.target.closest('form[data-form=wa-send]') || e.target.tagName !== 'TEXTAREA') return;
    e.preventDefault(); e.target.closest('form').requestSubmit();
  });

  Object.assign(OPS_A, {
    'ev-month': (d) => { ui.evMonth = d.m === '0' ? null : addMonths(ui.evMonth || calMonthStart(SETTINGS.business_date), Number(d.m)); render(); },
    'ev-new-at': (d) => { ui.evPrefill = { room: d.room, date: d.date }; location.hash = '#eventedit/new'; },
  });
  /* ---------- Phase 13: front-desk assistant ---------- */
  const PRI = { urgent: ['Now', 'bad'], high: ['Soon', 'warn'], normal: ['Today', ''], low: ['When you can', ''] };
  const KIND_ICON = { management: '◆', front_office: '⇤', finance: '≡', procurement: '▤', marketing: '↗', housekeeping: '✦', fnb: '☕', hr: '☺', checkout: '⇥', payment: '◎', arrivals: '⇤', housekeeping: '✦', overbooking: '!', reconcile: '≡', pos: '☕', whatsapp: '✉', event: '◆', audit: '☾', plan: '▦' };
  const todoList = (tasks) => (tasks.length ? `<ul class="todo">${tasks.map((t) => `<li class="todo-${t.priority}"><span class="todo-ic" aria-hidden="true">${KIND_ICON[t.kind] || '•'}</span><div><a href="${esc(t.link || '#assistant')}"><b>${esc(t.title)}</b></a> ${pill(...PRI[t.priority])}<br><span class="small muted">${esc(t.detail)}</span></div></li>`).join('')}</ul>`
    : '<p class="muted">Nothing needs attention here right now.</p>');
  async function todoCard(limit) {
    const d = await GET('/assistant/tasks').catch(() => null); if (!d) return '';
    const urgent = d.tasks.filter((t) => t.priority === 'urgent').length;
    return `<div class="card"><div class="row between"><h2 class="sec m0">To do now ${urgent ? pill(`${urgent} urgent`, 'bad') : ''}</h2><a class="btn btn-sm btn-ghost" href="#assistant">All ${d.tasks.length} · Ask the assistant</a></div>${todoList(d.tasks.slice(0, limit))}</div>`;
  }
  const fcChart = (fc) => {
    const W = 1200, H = 170, pad = 28, bw = (W - pad * 2) / fc.length;
    const bars = fc.map((d, i) => { const h = Math.round((d.occupancy / 100) * (H - 46)), x = pad + i * bw, y = H - 26 - h, c = d.occupancy >= 85 ? '#eb6834' : '#2a78d6';
      return `<g><title>${esc(fdate(d.date))}: ${d.occupancy}% (${d.sold}/${d.rooms} rooms), ${d.arrivals} arrivals, ${d.departures} departures${d.events ? ', ' + d.events : ''}</title><rect x="${x + 4}" y="${y}" width="${bw - 8}" height="${h}" rx="3" fill="${c}"/>
        <text x="${x + bw / 2}" y="${y - 5}" text-anchor="middle" font-size="13" fill="currentColor">${d.occupancy}%</text><text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="currentColor" opacity=".7">${esc(fdate(d.date).split(' ').slice(0, 2).join(' '))}</text></g>`; }).join('');
    return `<svg class="fc-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Occupancy forecast for the next ${fc.length} days"><line x1="${pad}" x2="${W - pad}" y1="${H - 26 - (H - 46) * 0.85}" y2="${H - 26 - (H - 46) * 0.85}" stroke="#eb6834" stroke-dasharray="4 4" opacity=".6"/>${bars}</svg>`;
  };
  VIEWS.assistant = async () => {
    const [d, st, ins] = await Promise.all([GET('/assistant/tasks'), GET('/assistant/status'), GET('/assistant/insights')]);
    const deptKey = cur('dept', ins.departments.some((x) => x.key === 'front_office') ? 'front_office' : ins.departments[0]?.key);
    const dept = ins.departments.find((x) => x.key === deptKey) || ins.departments[0];
    const deptTabs = tabs('dept', ins.departments.map((x) => { const u = x.items.filter((i) => i.priority === 'urgent').length; return [x.key, `${x.name}${x.items.length ? ` (${x.items.length})` : ''}${u ? ' ●' : ''}`]; }), deptKey);
    ui.aiStatus = st; ui.aiChat = ui.aiChat || [];
    const chat = st.ai_enabled ? `<div class="ai-log" id="ai-log">${aiLogHtml()}</div>
        <form class="form ai-ask" data-form="ai-ask"><label class="sr" for="ai-q">Ask the assistant</label><textarea id="ai-q" name="q" rows="2" maxlength="2000" placeholder="e.g. Who still owes money today?  ·  Plan Friday for me  ·  Draft a reply to the latest WhatsApp" required></textarea>
          <div class="row between"><span class="small muted">It reads the system but never changes anything: drafts wait for you to send.</span><span class="row">${ui.aiChat.length ? '<button type="button" class="btn btn-sm btn-ghost" data-action="ai-clear">New chat</button>' : ''}<button class="btn btn-gold">Ask</button></span></div></form>
        <div class="ai-chips">${['What should I do first?', 'What is not balancing in the accounts?', 'What is running out in the stores?', 'Which WhatsApp leads are ready to book?', 'Whose staff details are missing?', 'How busy is the next week? Plan staffing.'].map((q) => `<button type="button" class="btn btn-sm btn-ghost" data-action="ai-quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>`
      : `<p class="note">The AI part of the assistant is not connected yet. The to-do list works without it.${CAN['settings.manage'] ? ' To switch it on, add an Anthropic API key (ANTHROPIC_API_KEY) in Render → azeli-pms → Environment; see the go-live guide, Part E.' : ' Ask an administrator to connect it.'}</p>`;
    const aiTest = CAN['settings.manage'] ? `<div class="ai-test"><button type="button" class="btn btn-sm btn-ghost" data-action="ai-test">Test the AI connection</button><span class="small muted">${st.ai_enabled ? `Model ${esc(st.model)}` : ''}</span><div id="ai-test-out"></div></div>` : '';
    return `<div class="page-head"><div><h1 class="page">Assistant</h1><p class="sub">What each department needs to do, worked out from the system: what is due, what does not balance, what is running out, what is missing. Plus an AI helper that answers questions and drafts WhatsApp replies.</p></div><button class="btn btn-ghost" data-action="refresh-view">Refresh</button></div>
      ${deptTabs}<div class="grid ai-grid"><div class="card"><h2 class="sec">${esc(dept?.name || 'To do')} · ${esc(fdate(d.business_date))}, ${esc(d.local_time)}</h2>${todoList((dept?.items || []).map((i) => ({ ...i, kind: i.dept })))}</div>
        <div class="card"><h2 class="sec">Ask the assistant</h2>${chat}${aiTest}</div></div>
      <div class="card mt"><h2 class="sec">Next 14 days</h2>${fcChart(d.forecast)}<p class="small muted">Bars above the dashed line (85%) are busy days. Hover a bar for arrivals, departures and events.</p>
        ${table(['Date', '#Rooms sold', '#Occupancy', '#Arrivals', '#Departures', 'Events'], d.forecast.map((x) => `<tr><td>${fdate(x.date)}</td><td class="num">${x.sold}/${x.rooms}</td><td class="num">${x.occupancy}%</td><td class="num">${x.arrivals}</td><td class="num">${x.departures}</td><td class="small">${esc(x.events || '')}</td></tr>`))}</div>
      ${st.usage ? `<div class="card mt"><h2 class="sec">Assistant use, last 30 days</h2>${table(['Staff', '#Questions', '#Tokens in', '#Tokens out', '#From cache'], st.usage.map((u) => `<tr><td>${esc(u.full_name || '')}</td><td class="num">${u.requests}</td><td class="num">${num(u.input_tokens)}</td><td class="num">${num(u.output_tokens)}</td><td class="num">${num(u.cached_tokens)}</td></tr>`), 'Not used yet.')}<p class="small muted">Model: ${esc(st.model)} · limit ${st.hourly_limit} questions per person per hour.</p></div>` : ''}`;
  };
  function aiLogHtml() {
    if (!ui.aiChat.length) return '<p class="muted small">Ask about today’s arrivals and departures, balances, WhatsApps or the week ahead.</p>';
    return ui.aiChat.map((m) => `<div class="ai-msg ${m.role}">${m.role === 'assistant' ? aiFormat(m.text) : esc(m.text)}${(m.drafts || []).map((dr, i) => `<div class="ai-draft"><span class="small muted">WhatsApp draft to ${esc(dr.to)}</span><p>${esc(dr.text)}</p><button class="btn btn-sm btn-gold" data-action="ai-use-draft" data-m="${ui.aiChat.indexOf(m)}" data-i="${i}">Review &amp; send</button></div>`).join('')}</div>`).join('') + (ui.aiBusy ? '<div class="ai-msg assistant muted">Thinking…</div>' : '');
  }
  // light formatting for the assistant's answers: paragraphs, bullet lists, **bold**
  function aiFormat(t) {
    return esc(t).split(/\n{2,}/).map((p) => (/^\s*([-*•]|\d+\.)\s/m.test(p) ? `<ul>${p.split('\n').filter((l) => l.trim()).map((l) => `<li>${l.replace(/^\s*([-*•]|\d+\.)\s*/, '')}</li>`).join('')}</ul>` : `<p>${p.replace(/\n/g, '<br>')}</p>`)).join('').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  }
  async function aiAsk(q) {
    ui.aiChat.push({ role: 'user', text: q }); ui.aiBusy = true; $('#ai-log').innerHTML = aiLogHtml();
    try { const r = await POST('/assistant/chat', { messages: ui.aiChat.map((m) => ({ role: m.role, text: m.text })) }); ui.aiChat.push({ role: 'assistant', text: r.reply, drafts: r.drafts }); }
    catch (e) { ui.aiChat.pop(); if (e.message !== 'Signed out') toast(esc(e.message), true); }
    finally { ui.aiBusy = false; if ($('#ai-log')) { $('#ai-log').innerHTML = aiLogHtml(); $('#ai-log').scrollTop = $('#ai-log').scrollHeight; } }
  }
  Object.assign(OPS_A, {
    'refresh-view': () => render(),
    'ai-clear': () => { ui.aiChat = []; render(); },
    'ai-quick': (d) => { if (!ui.aiBusy) aiAsk(d.q); },
    'ai-use-draft': (d) => { const dr = ui.aiChat[Number(d.m)].drafts[Number(d.i)]; ui.waDraft = { id: String(dr.conversation_id), text: dr.text }; location.hash = `#inbox/${dr.conversation_id}`; },
    'wa-suggest': async (d, e) => {
      const btn = e.target.closest('button'); btn.disabled = true; btn.textContent = 'Drafting…';
      try { const r = await POST(`/assistant/whatsapp-draft/${d.id}`); const t = $('form[data-form=wa-send] textarea'); if (t) { t.value = r.text; t.focus(); } }
      finally { btn.disabled = false; btn.textContent = 'Suggest a reply'; }
    },
  });
  Object.assign(OPS_FORMS, {
    'ai-ask': async (v, form) => { if (ui.aiBusy) return; form.reset(); await aiAsk(v.q.trim()); $('#ai-q')?.focus(); },
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.target.id !== 'ai-q') return;
    e.preventDefault(); e.target.closest('form').requestSubmit();
  });

  /* ---------- Phase 14: global search, full booking form, fuller money forms ---------- */
  const SEG_L = { leisure: 'Leisure', corporate: 'Corporate', government: 'Government', ngo: 'NGO / development', group: 'Group / tour', wholesale: 'Wholesale / tour operator', long_stay: 'Long stay', complimentary: 'Complimentary', other: 'Other' };
  const GUAR_L = { none: 'Not guaranteed', deposit: 'Deposit paid', card: 'Card on file', company: 'Company guarantee (LPO)', prepaid: 'Prepaid (OTA / agent)', voucher: 'Agent voucher' };
  const SOURCES = ['Phone', 'Walk-in', 'Email', 'WhatsApp', 'Website', 'Booking.com', 'Expedia', 'Agoda', 'Airbnb', 'Corporate', 'Travel agent', 'Repeat guest'];
  const NETWORKS = ['MTN', 'Airtel'];
  let BKOPT = null;
  const bookingOptions = async () => (BKOPT ||= await GET('/booking-options'));

  /* global search (top bar): bookings, rooms, guests */
  let gTimer = null, gSel = -1;
  async function gSearch(q) {
    const box = $('#gres'); if (!box) return;
    if (q.trim().length < 2) { box.hidden = true; return; }
    const r = await GET(`/search?q=${encodeURIComponent(q.trim())}`).catch(() => null); if (!r || $('#gq')?.value !== q) return;
    const sec = (title, rows) => (rows.length ? `<div class="gh">${title}</div>${rows.join('')}` : '');
    const html = sec('Bookings', r.reservations.map((x) => `<a href="#res/${x.id}"><code>${esc(x.code)}</code><span>${esc(x.name)}${x.room ? ` · ${esc(x.room)}` : ''}</span>${statusPill(x.status)}</a>`))
      + sec('Rooms', r.rooms.map((x) => `<a href="${x.reservation_id ? `#res/${x.reservation_id}` : '#board'}"><code>${esc(x.number)}</code><span>${esc(x.type_name)}${x.guest ? ` · ${esc(x.guest)}` : ''}</span>${pill(HK[x.hk_status] || x.hk_status)}</a>`))
      + sec('Guests', r.guests.map((x) => `<a href="#guest/${x.id}"><code>${x.stays} stay${x.stays === 1 ? '' : 's'}</code><span>${esc(guestName(x))}${x.phone ? ` · ${esc(x.phone)}` : ''}</span>${x.vip ? pill('VIP', 'warn') : '<span></span>'}</a>`));
    box.innerHTML = html || '<div class="none">Nothing found.</div>'; box.hidden = false; gSel = -1;
  }
  document.addEventListener('input', (e) => { if (e.target.id !== 'gq') return; clearTimeout(gTimer); gTimer = setTimeout(() => gSearch(e.target.value), 180); });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') && $('#modal').hidden)) { const q = $('#gq'); if (q) { e.preventDefault(); q.focus(); q.select(); } return; }
    if (e.target.id !== 'gq') return;
    const links = [...document.querySelectorAll('#gres a')];
    if (e.key === 'Escape') { $('#gres').hidden = true; e.target.blur(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!links.length) return; gSel = (gSel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length; links.forEach((a, i) => a.classList.toggle('sel', i === gSel)); }
    if (e.key === 'Enter') { e.preventDefault(); const a = links[gSel] || links[0]; if (a) { location.hash = a.getAttribute('href'); $('#gres').hidden = true; e.target.value = ''; e.target.blur(); } }
  });
  document.addEventListener('click', (e) => { const g = $('#gres'); if (!g || g.hidden) return; if (e.target.closest('#gres a')) { g.hidden = true; $('#gq').value = ''; return; } if (!e.target.closest('.gsearch')) g.hidden = true; });

  /* payment method details: shown for the chosen method */
  function payDetails(method, p = '') {
    const f = (n) => `${p}${n}`;
    if (method === 'card') return `<div class="three"><label>Card type<select name="${f('card_brand')}">${opts([['', '–'], ...BKOPT.card_brands.map((x) => [x, x])])}</select></label><label>Last 4 digits<input name="${f('card_last4')}" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="4242"></label><label>Approval code<input name="${f('auth_code')}" maxlength="20"></label></div>`;
    if (method === 'mobile_money') return `<div class="two"><label>Network<select name="${f('network')}">${opts(NETWORKS.map((x) => [x, x]))}</select></label><label>Paying number<input name="${f('momo_number')}" maxlength="30" placeholder="0772 123456"></label></div>`;
    if (method === 'bank_transfer') return `<div class="two"><label>Bank<input name="${f('bank')}" maxlength="60" placeholder="Stanbic, Centenary, Absa…"></label><label>Transfer date<input type="date" name="${f('bank_date')}" value="${SETTINGS.business_date}"></label></div>`;
    if (method === 'cash') return `<div class="two"><label>Cash received (UGX)<input name="${f('tendered')}" type="number" min="0" step="1" placeholder="optional"></label><label>Change to give<input data-change readonly tabindex="-1" placeholder="–"></label></div>`;
    return '';
  }
  const REF_LABEL = { cash: 'Receipt book no. (optional)', card: 'POS terminal slip no.', mobile_money: 'Transaction ID', bank_transfer: 'Bank reference', company_account: 'Company order / LPO no.' };
  const detailsFrom = (v, p = '') => Object.fromEntries(['card_brand', 'card_last4', 'auth_code', 'network', 'momo_number', 'bank', 'bank_date', 'tendered'].map((k) => [k, v[p + k]]).filter(([, x]) => x !== undefined && x !== ''));
  document.addEventListener('change', (e) => {
    if (e.target.dataset.paymethod === undefined) return;
    const form = e.target.closest('form'), p = e.target.dataset.paymethod;
    form.querySelector(`[data-paydet="${p}"]`).innerHTML = payDetails(e.target.value, p);
    const ref = form.querySelector(`[data-reflabel="${p}"]`); if (ref) ref.firstChild.textContent = REF_LABEL[e.target.value] || 'Reference';
    const co = form.querySelector('[data-company-row]'); if (co) co.hidden = e.target.value !== 'company_account';
  });
  document.addEventListener('input', (e) => {
    if (!/tendered$/.test(e.target.name || '')) return;
    const form = e.target.closest('form'), amt = Number(form.querySelector('[name=amount], [name=dep_amount]')?.value || 0), t = Number(e.target.value || 0);
    const out = form.querySelector('[data-change]'); if (out) out.value = t ? (t >= amt ? ugx(t - amt) : 'Less than the amount') : '';
  });

  /* ---- the booking form ---- */
  const bk = { quote: null, rooms: [], guest: null, seq: 0 };
  function bkRowHtml(r, i) {
    const q = bk.quote, t = q?.room_types.find((x) => x.id === Number(r.type));
    const plans = t?.plans || [];
    const p = plans.find((x) => String(x.id) === String(r.plan)) || plans[0];
    const price = r.rate !== '' && r.rate != null ? Number(r.rate) * (q?.nights || 0) : p?.total ?? 0;
    return `<tr><td><select name="r${i}_type" aria-label="Room ${i + 1} type">${opts((q?.room_types || []).map((x) => [x.id, `${x.name} (${x.available} free)`]), r.type)}</select></td>
      <td><select name="r${i}_plan" aria-label="Room ${i + 1} rate plan">${opts(plans.map((x) => [x.id, `${x.name}${x.warning ? ' ⚠' : ''}`]), r.plan)}</select></td>
      <td class="n"><input name="r${i}_adults" type="number" min="1" max="20" value="${r.adults}" aria-label="Room ${i + 1} adults"></td><td class="n"><input name="r${i}_children" type="number" min="0" max="20" value="${r.children}" aria-label="Room ${i + 1} children"></td>
      <td><input name="r${i}_rate" type="number" min="0" step="1000" value="${esc(r.rate ?? '')}" placeholder="${p ? num(p.nightly[0]?.rate) : ''}" aria-label="Room ${i + 1} fixed nightly rate"></td>
      <td class="price">${num(price)}</td><td>${bk.rooms.length > 1 ? `<button type="button" class="btn btn-sm btn-ghost" data-action="bk-del" data-i="${i}" aria-label="Remove room ${i + 1}">×</button>` : ''}</td></tr>`;
  }
  function bkTotals() {
    const q = bk.quote; if (!q) return { lines: [], total: 0 };
    const lines = bk.rooms.map((r, i) => {
      const t = q.room_types.find((x) => x.id === Number(r.type)), p = t?.plans.find((x) => String(x.id) === String(r.plan)) || t?.plans[0];
      const fixed = r.rate !== '' && r.rate != null;
      return { label: `Room ${i + 1} · ${t?.name || ''}`, total: fixed ? Number(r.rate) * q.nights : p?.total || 0, warn: !fixed && p?.warning };
    });
    return { lines, total: lines.reduce((a, l) => a + l.total, 0) };
  }
  function bkPaint() {
    const f = $('form[data-form=booking]'); if (!f) return;
    f.querySelector('#bk-rows').innerHTML = bk.rooms.map(bkRowHtml).join('');
    const q = bk.quote, t = bkTotals(), dep = Number(f.querySelector('[name=dep_amount]').value || 0);
    const need = new Map(); bk.rooms.forEach((r) => need.set(Number(r.type), (need.get(Number(r.type)) || 0) + 1));
    const short = q ? [...need].map(([id, n]) => { const x = q.room_types.find((y) => y.id === id); return x && n > x.available ? (x.available ? `Only ${x.available} ${x.name}${x.available === 1 ? '' : 's'} left for these dates` : `No ${x.name} left for these dates`) : null; }).filter(Boolean) : [];
    f.querySelector('#bk-sum').innerHTML = q ? `<dl><dt>Nights</dt><dd>${q.nights}</dd>${t.lines.map((l) => `<dt>${esc(l.label)}${l.warn ? ` <span class="pill warn">${esc(l.warn)}</span>` : ''}</dt><dd>${num(l.total)}</dd>`).join('')}
        ${q.company?.discount_pct ? `<dt class="small muted">${esc(q.company.name)}: ${num(q.company.discount_pct)}% off plan rates</dt><dd></dd>` : ''}
        <dt class="tot">Total (UGX)</dt><dd class="tot">${num(t.total)}</dd>${dep ? `<dt>Deposit now</dt><dd>− ${num(dep)}</dd><dt>Balance on arrival</dt><dd>${num(t.total - dep)}</dd>` : ''}</dl>
        ${short.length ? `<p class="note err mt">${short.map(esc).join('. ')}.</p>` : ''}
        <p class="bk-avail mt">${q.room_types.map((x) => `${esc(x.name)}: <b>${x.available}</b>`).join(' · ')} free for these dates</p>` : '<p class="muted small">Choose dates to see prices.</p>';
  }
  async function bkQuote() {
    const f = $('form[data-form=booking]'); if (!f) return;
    const a = f.arrival.value, d = f.departure.value, co = f.company_id.value;
    f.querySelector('#bk-nights').textContent = a && d && d > a ? `${nights(a, d)} night${nights(a, d) === 1 ? '' : 's'}` : '';
    if (!a || !d || d <= a) { bk.quote = null; bkPaint(); return; }
    const seq = ++bk.seq;
    try { const q = await GET(`/reservations/quote?arrival=${a}&departure=${d}${co ? `&company_id=${co}` : ''}`); if (seq !== bk.seq) return; bk.quote = q; }
    catch (e) { bk.quote = null; formErr(f, e.message); }
    for (const r of bk.rooms) { const t = bk.quote?.room_types.find((x) => x.id === Number(r.type)) || bk.quote?.room_types[0]; if (t) { r.type = t.id; if (!t.plans.some((p) => String(p.id) === String(r.plan))) r.plan = t.plans[0]?.id; } }
    bkPaint();
  }
  function bkGuestHtml() {
    if (bk.guest) {
      const g = bk.guest;
      return `<div class="picked"><span><b>${esc([g.title, g.first_name, g.last_name].filter(Boolean).join(' '))}</b>${g.vip ? ' ' + pill('VIP', 'warn') : ''}<br><span class="small muted">${esc([g.phone, g.email].filter(Boolean).join(' · '))} · ${g.stays} stay${g.stays === 1 ? '' : 's'}${g.last_stay ? `, last ${fdate(g.last_stay)}` : ''}</span>${g.preferences ? `<br><span class="small">Prefers: ${esc(g.preferences)}</span>` : ''}</span><button type="button" class="btn btn-sm btn-ghost" data-action="bk-unpick">Change</button></div>`;
    }
    return `<label>Find a returning guest<input id="bk-find" autocomplete="off" placeholder="Name, phone or email"></label><div class="guest-hits" id="bk-hits" hidden></div>
      <div class="three mt"><label>Title<select name="title">${opts([['', '–'], ...BKOPT.titles.map((x) => [x, x])])}</select></label><label>First name *<input name="first_name" maxlength="80" required></label><label>Last name *<input name="last_name" maxlength="80" required></label></div>
      <div class="three"><label>Mobile / WhatsApp *<input name="phone" maxlength="40" required placeholder="0772 123456"></label><label>Email<input name="email" type="email" maxlength="120"></label><label>Nationality<input name="nationality" maxlength="60" list="nat-list"></label></div>
      <datalist id="nat-list">${['Ugandan', 'Kenyan', 'Tanzanian', 'Rwandan', 'South Sudanese', 'Congolese', 'Burundian', 'British', 'American', 'German', 'Indian', 'Chinese', 'Nigerian', 'South African'].map((n) => `<option value="${n}">`).join('')}</datalist>`;
  }
  async function newReservation(pre = {}) {
    await bookingOptions();
    const bd = SETTINGS.business_date;
    Object.assign(bk, { quote: null, guest: null, rooms: [{ type: pre.room_type_id || '', plan: '', adults: 2, children: 0, rate: '' }] });
    modal('New booking', `<form class="form" data-form="booking"><div class="bk"><div>
      <section class="bk-sec"><h3>Guest</h3><div id="bk-guest">${bkGuestHtml()}</div></section>
      <section class="bk-sec"><h3>Stay <span id="bk-nights" class="small"></span></h3>
        <div class="three"><label>Arrival *<input type="date" name="arrival" value="${pre.arrival || bd}" min="${bd}" required></label><label>Departure *<input type="date" name="departure" value="${pre.departure || addDays(pre.arrival || bd, 1)}" min="${addDays(bd, 1)}" required></label><label>Arrival time<input type="time" name="eta" step="900"></label></div>
        <div class="three"><label>Source *<select name="source">${opts(SOURCES.map((s) => [s, s]), 'Phone')}</select></label><label>Market segment<select name="market_segment">${opts([['', '–'], ...BKOPT.segments.map((s) => [s, SEG_L[s] || s])])}</select></label><label>Purpose of visit<select name="purpose">${opts([['', '–'], ...Object.entries(PURPOSE)])}</select></label></div></section>
      <section class="bk-sec"><h3>Rooms <button type="button" class="btn btn-sm btn-ghost" data-action="bk-add">+ Add room</button></h3>
        <div class="tbl-wrap"><table class="bk-rooms"><thead><tr><th>Room type</th><th>Rate plan</th><th>Adults</th><th>Children</th><th>Fixed rate / night</th><th class="num">Stay</th><th></th></tr></thead><tbody id="bk-rows"></tbody></table></div>
        <p class="small muted">Leave “fixed rate” empty to use the plan's price for each night (season prices included). Several rooms share one booking group.</p></section>
      <section class="bk-sec"><h3>Billing and guarantee</h3>
        <div class="three"><label>Bill to company<select name="company_id">${opts([['', 'Guest pays'], ...BKOPT.companies.map((c) => [c.id, `${c.name}${Number(c.discount_pct) ? ` (−${num(c.discount_pct)}%)` : ''}`])])}</select></label><label>Guarantee<select name="guarantee">${opts(BKOPT.guarantees.map((g) => [g, GUAR_L[g]]), 'none')}</select></label><label>Booking / LPO reference<input name="booker_reference" maxlength="60" placeholder="OTA no., voucher, order no."></label></div>
        <label>Travel agent / booker<input name="travel_agent" maxlength="120" placeholder="Agency or person who made the booking, if not the guest"></label></section>
      <section class="bk-sec"><h3>Requests and notes</h3><div class="two"><label>Guest's special requests<textarea name="special_requests" rows="2" maxlength="1000" placeholder="High floor, twin beds, airport pickup at 14:20, cot…"></textarea></label><label>Internal notes (staff only)<textarea name="notes" rows="2" maxlength="1000"></textarea></label></div></section>
      ${CAN['payments.post'] ? `<section class="bk-sec"><h3>Deposit</h3><div class="three"><label>Amount (UGX)<input name="dep_amount" type="number" min="0" step="1000" placeholder="0"></label><label>Method<select name="dep_method" data-paymethod="dep_">${opts(Object.entries(METHOD).filter(([k]) => k !== 'company_account'), 'mobile_money')}</select></label><label data-reflabel="dep_">${REF_LABEL.mobile_money}<input name="dep_reference" maxlength="80"></label></div>
        <div data-paydet="dep_">${payDetails('mobile_money', 'dep_')}</div><label>Paid by (if not the guest)<input name="dep_payer" maxlength="120"></label></section>` : '<input type="hidden" name="dep_amount" value="">'}
      </div><aside class="bk-sec bk-sum"><h3>Summary</h3><div id="bk-sum"></div>
        <div class="actions"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button class="btn btn-gold">Create booking</button></div></aside></div></form>`);
    $('#modal .modal').classList.add('wide');
    await bkQuote();
    $('#bk-find')?.focus();
  }
  let bkFindT = null;
  document.addEventListener('input', (e) => {
    if (e.target.id === 'bk-find') {
      clearTimeout(bkFindT);
      bkFindT = setTimeout(async () => {
        const q = e.target.value.trim(), box = $('#bk-hits'); if (!box) return;
        if (q.length < 2) { box.hidden = true; return; }
        const rows = await GET(`/guests/search?q=${encodeURIComponent(q)}`).catch(() => []);
        ui.bkHits = rows;
        box.innerHTML = rows.length ? rows.map((g, i) => `<button type="button" data-action="bk-pick" data-i="${i}"><b>${esc(guestName(g))}</b>${g.vip ? ' ' + pill('VIP', 'warn') : ''} <span class="muted">${esc([g.phone, g.email].filter(Boolean).join(' · '))} · ${g.stays} stay${g.stays === 1 ? '' : 's'}</span></button>`).join('') : '<p class="small muted pad">No match: fill in a new guest below.</p>';
        box.hidden = false;
      }, 200);
      return;
    }
    const f = e.target.closest('form[data-form=booking]'); if (!f) return;
    const m = /^r(\d+)_(type|plan|adults|children|rate)$/.exec(e.target.name || '');
    if (m) {
      const r = bk.rooms[Number(m[1])]; r[m[2]] = e.target.value;
      if (m[2] === 'type') { const t = bk.quote?.room_types.find((x) => String(x.id) === e.target.value); r.plan = t?.plans[0]?.id; }
      if (e.type === 'input' && ['adults', 'children', 'rate'].includes(m[2])) { const keep = document.activeElement?.name; bkPaint(); const el = f.querySelector(`[name="${keep}"]`); if (el) { el.focus(); const v = el.value; el.value = ''; el.value = v; } } else bkPaint();
    } else if (e.target.name === 'dep_amount') bkPaint();
  });
  document.addEventListener('change', (e) => {
    const f = e.target.closest('form[data-form=booking]'); if (!f) return;
    if (['arrival', 'departure', 'company_id'].includes(e.target.name)) {
      if (e.target.name === 'arrival' && f.departure.value <= f.arrival.value) f.departure.value = addDays(f.arrival.value, 1);
      if (e.target.name === 'company_id' && e.target.value && f.guarantee.value === 'none') { f.guarantee.value = 'company'; f.market_segment.value ||= 'corporate'; }
      bkQuote();
    } else if (/^r\d+_(type|plan)$/.test(e.target.name)) bkPaint();
  });
  Object.assign(OPS_A, {
    'bk-add': () => { const last = bk.rooms[bk.rooms.length - 1]; bk.rooms.push({ ...last, rate: '' }); bkPaint(); },
    'bk-del': (d) => { bk.rooms.splice(Number(d.i), 1); bkPaint(); },
    'bk-pick': (d) => {
      bk.guest = ui.bkHits[Number(d.i)]; $('#bk-guest').innerHTML = bkGuestHtml();
      const f = $('form[data-form=booking]');
      if (bk.guest.company_id && !f.company_id.value && BKOPT.companies.some((c) => c.id === bk.guest.company_id)) { f.company_id.value = bk.guest.company_id; f.company_id.dispatchEvent(new Event('change', { bubbles: true })); }
      if (bk.guest.stays) f.source.value = 'Repeat guest';
    },
    'bk-unpick': () => { bk.guest = null; $('#bk-guest').innerHTML = bkGuestHtml(); $('#bk-find')?.focus(); },
  });
  Object.assign(OPS_FORMS, {
    gsearch: () => {},
    booking: async (v) => {
      if (!bk.quote) throw new Error('Choose valid dates first.');
      const body = {
        arrival: v.arrival, departure: v.departure, eta: v.eta || null, source: v.source, market_segment: v.market_segment || null, company_id: v.company_id ? Number(v.company_id) : null,
        guarantee: v.guarantee, booker_reference: v.booker_reference, travel_agent: v.travel_agent, special_requests: v.special_requests, notes: v.notes,
        rooms: bk.rooms.map((r) => ({ room_type_id: Number(r.type), rate_plan_id: r.plan ? Number(r.plan) : null, adults: Number(r.adults) || 1, children: Number(r.children) || 0, rate: r.rate === '' || r.rate == null ? null : Number(r.rate) })),
        ...(bk.guest ? { guest_id: bk.guest.id } : { guest: { title: v.title || null, first_name: v.first_name, last_name: v.last_name, phone: v.phone, email: v.email, nationality: v.nationality } }),
      };
      if (Number(v.dep_amount) > 0) body.deposit = { amount: Number(v.dep_amount), method: v.dep_method, reference: v.dep_reference, payer_name: v.dep_payer, details: detailsFrom(v, 'dep_') };
      const r = await POST('/bookings', body);
      if (v.purpose) await PUT(`/reservations/${r.reservations[0].id}/registration`, { guest: {}, stay: { purpose: v.purpose } }).catch(() => {});
      closeModal();
      toast(`${r.reservations.length > 1 ? `Booking ${esc(r.group_code)}: ${r.reservations.length} rooms` : `Booking ${esc(r.reservations[0].code)}`} saved · ${ugx(r.total)}${r.deposit ? ` · deposit ${ugx(r.deposit.amount)}` : ''}.`);
      location.hash = `#res/${r.reservations[0].id}`;
      if (r.deposit) setTimeout(() => showReceipt(r.reservations[0].id, r.deposit.id), 400);
    },
  });

  /* ---- take payment, with a receipt ---- */
  async function paymentForm(id, bal, company) {
    await bookingOptions();
    const cos = (await GET('/finance/companies').catch(() => [])).filter((c) => c.active);
    const pre = cos.find((c) => c.name === company);
    const rateNow = (await GET('/finance/rates').catch(() => null))?.today;
    PAY_RATE = rateNow && rateNow.date === SETTINGS.business_date ? rateNow.rate : null;
    modal('Take payment', `<form class="form" data-form="pay-full">
      <div class="three"><label>Amount (UGX) *<input name="amount" type="number" min="1" step="1" value="${Math.max(0, bal)}" required></label><label>Method *<select name="method" data-paymethod="">${opts(Object.entries(METHOD), 'cash')}</select></label><label data-reflabel="">${REF_LABEL.cash}<input name="reference" maxlength="80"></label></div>
      <div class="two"><label>Currency<select name="currency" data-change="pay-ccy"><option value="UGX">Uganda shillings</option><option value="USD">US dollars (cash)</option></select></label><label data-usdbox hidden>US dollars received<input name="fx_amount" type="number" min="0.01" step="0.01" data-change="pay-fx"></label></div>
      <p class="small muted" data-usdnote hidden>${rateNow ? `Today's rate: <b>1 USD = ${num(rateNow.rate)} UGX</b>. The bill is settled in shillings at this rate.` : '<span class="err">No US dollar rate set for today. Set it under Finance → Daily cash → Exchange rate.</span>'}</p>
      <div data-paydet="">${payDetails('cash')}</div>
      <div class="two"><label>Paid by (if not the guest)<input name="payer_name" maxlength="120" placeholder="e.g. the company, a relative"></label><label data-company-row hidden>Company account<select name="company_id">${opts([['', '–'], ...cos.map((c) => [c.id, c.name])], pre?.id || '')}</select></label></div>
      <p class="small muted">Balance on the bill: <b>${ugx(bal)}</b>. Card payments keep only the last 4 digits. “Company account” moves the amount to the company to invoice later.</p>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Record payment</button></div></form>`,
      async (v) => {
        const usd = v.currency === 'USD';
        const p = await POST(`/reservations/${id}/payments`, usd ? { method: 'cash', currency: 'USD', fx_amount: Number(v.fx_amount), reference: v.reference, payer_name: v.payer_name }
          : { amount: Number(v.amount), method: v.method, reference: v.reference, payer_name: v.payer_name, company_id: v.company_id ? Number(v.company_id) : undefined, details: detailsFrom(v) });
        if (usd) return `USD ${num(v.fx_amount)} = ${ugx(p.amount)} recorded.`;
        setTimeout(() => showReceipt(id, p.id), 300);
        return `${ugx(v.amount)} recorded.`;
      });
  }
  async function showReceipt(resId, payId) {
    const f = await GET(`/reservations/${resId}`), p = f.payments.find((x) => String(x.id) === String(payId)); if (!p) return;
    const d = p.details || {}, r = f.reservation;
    const line = (a, b) => (b == null || b === '' ? '' : `<div class="row2"><span>${esc(a)}</span><span>${esc(b)}</span></div>`);
    modal('Payment receipt', `<div class="receipt" id="receipt"><h3>${esc(SETTINGS.legal_name || SETTINGS.property_name)}</h3>${SETTINGS.address ? `<p class="center small">${esc(SETTINGS.address)}${SETTINGS.tin ? ` · TIN ${esc(SETTINGS.tin)}` : ''}</p>` : ''}
      <p class="center"><b>RECEIPT No. ${esc(String(p.id).padStart(6, '0'))}</b></p>
      ${line('Date', ftime(p.posted_at))}${line('Booking', r.code)}${line('Guest', guestName(r))}${line('Room', r.room_number)}${line('Paid by', p.payer_name)}
      <hr>${line('Method', METHOD[p.method])}${line('Card', d.card_brand ? `${d.card_brand} •••• ${d.card_last4 || ''}` : null)}${line('Approval', d.auth_code)}${line('Network', d.network)}${line('From', d.momo_number)}${line('Bank', d.bank)}${line('Reference', p.reference)}
      <hr>${line('AMOUNT (UGX)', num(p.amount))}${d.tendered ? line('Cash received', num(d.tendered)) + line('Change', num(d.change)) : ''}${f.totals.balance >= 0 ? line('Balance on bill', num(f.totals.balance)) : line('In credit (paid ahead)', num(-f.totals.balance))}
      <hr>${line('Received by', p.posted_by_name)}<p class="center small">Thank you.</p></div>
      <div class="actions mt">${cancelBtn.replace('Cancel', 'Close')}<button type="button" class="btn btn-gold" data-action="print-receipt">Print receipt</button></div>`);
  }
  Object.assign(OPS_A, {
    'print-receipt': () => { document.body.classList.add('printing-receipt'); window.print(); setTimeout(() => document.body.classList.remove('printing-receipt'), 500); },
    'show-receipt': (d) => showReceipt(d.res, d.id),
  });

  /* ---- company and supplier forms ---- */
  const INDUSTRIES = ['Banking & finance', 'Telecoms', 'Government', 'NGO / development', 'Health', 'Education', 'Oil & gas', 'Manufacturing', 'Construction', 'Tourism', 'Embassy / mission', 'Other'];
  Object.assign(OPS_A, {
    'company-edit': async (d) => {
      const c = d.id ? (await GET('/finance/companies')).find((x) => String(x.id) === d.id) : null;
      modal(c ? `Company · ${c.name}` : 'New company account', `<form class="form" data-form="company-form">
        <div class="bk"><div><section class="bk-sec"><h3>Company</h3><div class="two"><label>Registered name *<input name="name" value="${esc(c?.name || '')}" required maxlength="120"></label><label>Industry<select name="industry">${opts([['', '–'], ...INDUSTRIES.map((x) => [x, x])], c?.industry || '')}</select></label></div>
          <div class="three"><label>TIN (10 digits)<input name="tin" value="${esc(c?.tin || '')}" inputmode="numeric" pattern="\\d{10}" maxlength="10"></label><label>Website<input name="website" value="${esc(c?.website || '')}" maxlength="200"></label><label>Main phone<input name="phone2" value="${esc(c?.phone2 || '')}" maxlength="40"></label></div>
          <label>Physical / billing address<textarea name="address" rows="2" maxlength="300">${esc(c?.address || '')}</textarea></label></section>
        <section class="bk-sec"><h3>Contact person</h3><div class="two"><label>Name<input name="contact" value="${esc(c?.contact || '')}" maxlength="80"></label><label>Role<input name="contact_role" value="${esc(c?.contact_role || '')}" maxlength="80" placeholder="Travel desk, Admin officer…"></label></div>
          <div class="three"><label>Mobile<input name="phone" value="${esc(c?.phone || '')}" maxlength="40"></label><label>Email<input name="email" type="email" value="${esc(c?.email || '')}" maxlength="120"></label><label>Invoices to (email)<input name="billing_email" type="email" value="${esc(c?.billing_email || '')}" maxlength="120" placeholder="accounts@…"></label></div></section></div>
        <aside><section class="bk-sec"><h3>Terms</h3><label>Credit limit (UGX, 0 = none)<input name="credit_limit" type="number" min="0" step="100000" value="${c?.credit_limit ?? 0}"></label><label>Pay within (days)<input name="terms_days" type="number" min="0" max="180" value="${c?.terms_days ?? 30}"></label>
          <label>Negotiated room discount (%)<input name="discount_pct" type="number" min="0" max="99" step="0.5" value="${c ? Number(c.discount_pct) : 0}"></label><p class="small muted">Taken off plan prices when a booking is billed to this company.</p></section>
          <section class="bk-sec"><h3>Notes</h3><textarea name="notes" rows="4" maxlength="1000" aria-label="Notes">${esc(c?.notes || '')}</textarea>${c ? `<label class="row mt"><input type="checkbox" name="active" value="1" ${c.active ? 'checked' : ''}> Active</label>` : ''}</section>
          <div class="actions">${cancelBtn}<button class="btn btn-gold">Save company</button></div></aside></div></form>`,
      async (v) => { const b = { ...v, credit_limit: Number(v.credit_limit), terms_days: Number(v.terms_days), discount_pct: Number(v.discount_pct || 0), active: c ? !!v.active : true }; if (c) await PUT(`/finance/companies/${c.id}`, b); else await POST('/finance/companies', b); BKOPT = null; return 'Company saved.'; });
    },
    supplier: async (d) => {
      const S = await invSetup(true); const x = d.id ? S.suppliers.find((y) => String(y.id) === d.id) : null;
      const CATS = ['Food', 'Beverages', 'Housekeeping & laundry', 'Maintenance & repairs', 'Utilities', 'Equipment', 'Services', 'Other'];
      modal(x ? `Supplier · ${x.name}` : 'New supplier', `<form class="form" data-form="supplier-form"><div class="bk"><div>
        <section class="bk-sec"><h3>Supplier</h3><div class="two"><label>Business name *<input name="name" value="${esc(x?.name || '')}" required maxlength="120"></label><label>Category<select name="category">${opts([['', '–'], ...CATS.map((c) => [c, c])], x?.category || '')}</select></label></div>
          <div class="two"><label>TIN (10 digits)<input name="tin" value="${esc(x?.tin || '')}" inputmode="numeric" pattern="\\d{10}" maxlength="10"></label><label>Office phone<input name="phone2" value="${esc(x?.phone2 || '')}" maxlength="40"></label></div>
          <label>Address<input name="address" value="${esc(x?.address || '')}" maxlength="300"></label></section>
        <section class="bk-sec"><h3>Contact person</h3><div class="three"><label>Name<input name="contact" value="${esc(x?.contact || '')}" maxlength="80"></label><label>Role<input name="contact_role" value="${esc(x?.contact_role || '')}" maxlength="80"></label><label>Mobile<input name="phone" value="${esc(x?.phone || '')}" maxlength="40"></label></div>
          <label>Email<input name="email" type="email" value="${esc(x?.email || '')}" maxlength="120"></label></section>
        <section class="bk-sec"><h3>How we pay them</h3><div class="two"><label>Bank<input name="bank_name" value="${esc(x?.bank_name || '')}" maxlength="80" placeholder="Stanbic, Centenary, dfcu…"></label><label>Branch<input name="bank_branch" value="${esc(x?.bank_branch || '')}" maxlength="80"></label></div>
          <div class="two"><label>Account name<input name="bank_account_name" value="${esc(x?.bank_account_name || '')}" maxlength="120"></label><label>Account number<input name="bank_account_no" value="${esc(x?.bank_account_no || '')}" maxlength="40" inputmode="numeric"></label></div>
          <div class="two"><label>Mobile money network<select name="momo_network">${opts([['', '–'], ...NETWORKS.map((n) => [n, n])], x?.momo_network || '')}</select></label><label>Mobile money number<input name="momo_number" value="${esc(x?.momo_number || '')}" maxlength="30"></label></div></section></div>
        <aside><section class="bk-sec"><h3>Terms</h3><label>Pay within (days)<input name="terms_days" type="number" min="0" max="180" value="${x?.terms_days ?? 30}"></label></section>
          <section class="bk-sec"><h3>Notes</h3><textarea name="notes" rows="5" maxlength="1000" aria-label="Notes" placeholder="Delivery days, minimum order…">${esc(x?.notes || '')}</textarea>${x ? `<label class="row mt"><input type="checkbox" name="active" value="1" ${x.active ? 'checked' : ''}> Active</label>` : ''}</section>
          <div class="actions">${cancelBtn}<button class="btn btn-gold">Save supplier</button></div></aside></div></form>`,
      async (v) => { const b = { ...v, terms_days: Number(v.terms_days), active: x ? !!v.active : true }; if (x) await PUT(`/inventory/suppliers/${x.id}`, b); else await POST('/inventory/suppliers', b); INVS = null; return 'Supplier saved.'; });
    },
  });

  /* ---------- Phase 15: fuller guest profile and set-up forms ---------- */
  const PREF_L = { high_floor: 'High floor', low_floor: 'Low floor', quiet: 'Quiet room', near_lift: 'Near the lift', away_from_lift: 'Away from the lift', twin_beds: 'Twin beds', king_bed: 'King bed', extra_pillows: 'Extra pillows', feather_free: 'Feather-free bedding', non_smoking: 'Non-smoking', accessible: 'Accessible room', connecting: 'Connecting rooms', early_checkin: 'Early check-in', late_checkout: 'Late check-out' };
  const CONTACT_L = { whatsapp: 'WhatsApp', email: 'Email', sms: 'SMS', phone: 'Phone call' };
  const AMEN_L = { wifi: 'Wi-Fi', ac: 'Air conditioning', tv: 'TV', minibar: 'Minibar', safe: 'Safe', kettle: 'Tea & coffee', desk: 'Desk', balcony: 'Balcony', bathtub: 'Bathtub', rain_shower: 'Rain shower', hairdryer: 'Hairdryer', iron: 'Iron', kitchenette: 'Kitchenette', sofa: 'Sofa', bathrobes: 'Bathrobes' };
  const FEAT_L = { balcony: 'Balcony', bathtub: 'Bathtub', connecting: 'Connecting', accessible: 'Accessible', smoking: 'Smoking allowed', quiet: 'Quiet side', near_lift: 'Near lift', corner: 'Corner room', renovated: 'Recently renovated' };
  const VIEW_L = { garden: 'Garden', pool: 'Pool', city: 'City', lake: 'Lake', mountain: 'Mountain', courtyard: 'Courtyard', none: 'No view' };
  const BED_L = { king: 'King', queen: 'Queen', double: 'Double', twin: 'Twin', single: 'Single', triple: 'Triple', family: 'Family' };
  const MEAL_L = { room_only: 'Room only', bb: 'Bed & breakfast', hb: 'Half board', fb: 'Full board', ai: 'All inclusive' };
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DEPTS = ['Front office', 'Housekeeping', 'Food & beverage', 'Kitchen', 'Finance', 'Stores', 'Maintenance', 'Sales & marketing', 'Management', 'Security', 'HR'];
  const TITLE_L = ['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof', 'Rev', 'Hon', 'Eng', 'Sir', 'Madam'];
  // a set of tick boxes laid out as chips; values come back as name=on for each ticked one
  const chips = (name, labels, chosen = []) => `<div class="chipset">${Object.entries(labels).map(([k, l]) => `<label class="chip"><input type="checkbox" name="${name}__${k}" value="1" ${chosen.includes(k) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  const chipsFrom = (v, name) => Object.keys(v).filter((k) => k.startsWith(name + '__')).map((k) => k.slice(name.length + 2));
  const prefSummary = (g) => [...(g.room_prefs || []).map((k) => PREF_L[k] || k), g.dietary ? `Diet: ${g.dietary}` : '', g.preferences || ''].filter(Boolean).join(' · ');

  Object.assign(OPS_A, {
    'guest-edit': () => {
      const g = ui.guest.guest;
      modal(`Guest · ${guestName(g)}`, `<form class="form" data-form="guest-form"><div class="bk"><div>
        <section class="bk-sec"><h3>Person</h3><div class="three"><label>Title<select name="title">${opts([['', '–'], ...TITLE_L.map((t) => [t, t])], g.title || '')}</select></label><label>First name *<input name="first_name" value="${esc(g.first_name)}" required maxlength="80"></label><label>Last name<input name="last_name" value="${esc(g.last_name)}" maxlength="80"></label></div>
          <div class="three"><label>Gender<select name="gender">${opts([['', '–'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']], g.gender || '')}</select></label><label>Date of birth<input type="date" name="birth_date" value="${esc(g.birth_date || '')}"></label><label>Anniversary<input type="date" name="anniversary" value="${esc(g.anniversary || '')}"></label></div>
          <div class="three"><label>Nationality<input name="nationality" value="${esc(g.nationality || '')}" maxlength="60"></label><label>Language<input name="language" value="${esc(g.language || '')}" maxlength="40" list="lang-list" placeholder="English"></label><label class="row"><input type="checkbox" name="vip" value="1" ${g.vip ? 'checked' : ''}> VIP</label></div>
          <datalist id="lang-list">${['English', 'Luganda', 'Swahili', 'French', 'Arabic', 'German', 'Chinese', 'Kinyarwanda', 'Runyankole', 'Acholi'].map((x) => `<option value="${x}">`).join('')}</datalist></section>
        <section class="bk-sec"><h3>Contact</h3><div class="three"><label>Mobile / WhatsApp<input name="phone" value="${esc(g.phone || '')}" maxlength="40"></label><label>Other phone<input name="phone2" value="${esc(g.phone2 || '')}" maxlength="40"></label><label>Email<input type="email" name="email" value="${esc(g.email || '')}" maxlength="120"></label></div>
          <label>Address<input name="address" value="${esc(g.address || '')}" maxlength="300" placeholder="Plot, street, P.O. Box"></label><div class="two"><label>City / town<input name="city" value="${esc(g.city || '')}" maxlength="80"></label><label>Country<input name="country" value="${esc(g.country || '')}" maxlength="80"></label></div>
          <label>Prefers to be contacted by</label>${chips('contact_prefs', CONTACT_L, g.contact_prefs)}</section>
        <section class="bk-sec"><h3>Work</h3><div class="two"><label>Employer / company<input name="employer" value="${esc(g.employer || '')}" maxlength="120"></label><label>Occupation<input name="occupation" value="${esc(g.occupation || '')}" maxlength="80"></label></div></section></div>
        <aside><section class="bk-sec"><h3>Stay preferences</h3>${chips('room_prefs', PREF_L, g.room_prefs)}
          <label class="mt">Dietary needs<input name="dietary" value="${esc(g.dietary || '')}" maxlength="200" placeholder="Vegetarian, halal, no pork…"></label>
          <label>Allergies (shown as a warning at the desk)<input name="allergies" value="${esc(g.allergies || '')}" maxlength="300" placeholder="Peanuts, penicillin…"></label>
          <label>Other preferences<textarea name="preferences" rows="2" maxlength="1000">${esc(g.preferences || '')}</textarea></label></section>
        <section class="bk-sec"><h3>For staff</h3><label>Tags (comma separated)<input name="tags" value="${esc(g.tags.join(', '))}" placeholder="corporate, honeymoon, repeat"></label><label>Internal notes<textarea name="notes" rows="3" maxlength="1000">${esc(g.notes || '')}</textarea></label></section>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save profile</button></div></aside></div></form>`,
      async (v) => { await PUT(`/crm/guests/${g.id}`, { ...v, vip: !!v.vip, room_prefs: chipsFrom(v, 'room_prefs'), contact_prefs: chipsFrom(v, 'contact_prefs') }); return 'Profile saved.'; });
      $('#modal .modal').classList.add('wide');
    },
    'room-type': async (d) => {
      const t = d.id ? (await GET('/room-types')).find((x) => String(x.id) === d.id) : null;
      modal(t ? `Room type · ${t.name}` : 'New room type', `<form class="form" data-form="rt-form"><div class="bk"><div>
        <section class="bk-sec"><h3>Room type</h3><div class="three"><label>Code *<input name="code" value="${esc(t?.code || '')}" ${t ? 'disabled' : 'required'} maxlength="10" placeholder="DLX"></label><label>Name *<input name="name" value="${esc(t?.name || '')}" required maxlength="80"></label><label>Display order<input name="sort" type="number" value="${t?.sort ?? 0}"></label></div>
          <label>Group<input name="category" value="${esc(t?.category || '')}" maxlength="60" list="rtgrp-list" placeholder="e.g. Hotel rooms, Serviced apartments"></label><datalist id="rtgrp-list"><option value="Hotel rooms"><option value="Serviced apartments"><option value="Suites"><option value="Villas"></datalist>
          <label>Description (website and booking confirmations)<textarea name="description" rows="3" maxlength="1000" placeholder="Spacious room with a lake view, king bed and rain shower.">${esc(t?.description || '')}</textarea></label>
          <div class="three"><label>Bed<select name="bed_type">${opts([['', '–'], ...Object.entries(BED_L)], t?.bed_type || '')}</select></label><label>Size (m²)<input name="size_sqm" type="number" min="5" max="1000" value="${t?.size_sqm ?? ''}"></label><label>Standard rate (UGX) *<input name="base_rate" type="number" min="0" step="1000" value="${t?.base_rate ?? ''}" required></label></div></section>
        <section class="bk-sec"><h3>In the room</h3>${chips('amenities', AMEN_L, t?.amenities || [])}</section></div>
        <aside><section class="bk-sec"><h3>Occupancy</h3><label>Max guests in total *<input name="max_occupancy" type="number" min="1" max="20" value="${t?.max_occupancy ?? 2}" required></label><div class="two"><label>Max adults<input name="max_adults" type="number" min="1" max="20" value="${t?.max_adults ?? ''}"></label><label>Max children<input name="max_children" type="number" min="0" max="20" value="${t?.max_children ?? ''}"></label></div>
          <label>Extra bed (UGX / night)<input name="extra_bed_rate" type="number" min="0" step="1000" value="${t?.extra_bed_rate ?? ''}" placeholder="Not offered"></label>${t ? `<label class="row mt"><input type="checkbox" name="active" value="1" ${t.active ? 'checked' : ''}> On sale</label>` : ''}</section>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save room type</button></div></aside></div></form>`,
      async (v) => {
        const body = { category: v.category, code: v.code, name: v.name, base_rate: Number(v.base_rate), max_occupancy: Number(v.max_occupancy), description: v.description, bed_type: v.bed_type, size_sqm: v.size_sqm, max_adults: v.max_adults, max_children: v.max_children, extra_bed_rate: v.extra_bed_rate, sort: v.sort, amenities: chipsFrom(v, 'amenities') };
        if (t) { body.active = !!v.active; await PUT(`/room-types/${t.id}`, body); } else await POST('/room-types', body); return 'Room type saved.';
      });
      $('#modal .modal').classList.add('wide');
    },
    'room-edit': async (d) => {
      const [types, rooms] = await Promise.all([GET('/room-types'), GET('/rooms')]); const r = d.id ? rooms.find((x) => String(x.id) === d.id) : null;
      modal(r ? `Room ${r.number}` : 'New room', `<form class="form" data-form="room-form">
        <div class="three"><label>Room number *<input name="number" value="${esc(r?.number || '')}" ${r ? 'disabled' : 'required'} maxlength="10"></label><label>Room type *<select name="room_type_id">${opts(types.map((t) => [t.id, t.name]), r?.room_type_id)}</select></label><label>Floor<input name="floor" value="${esc(r?.floor || '')}" maxlength="10"></label></div>
        <div class="three"><label>View<select name="view">${opts([['', '–'], ...Object.entries(VIEW_L)], r?.view || '')}</select></label><label>Bed set-up<select name="bed_setup">${opts([['', 'As the room type'], ...Object.entries(BED_L)], r?.bed_setup || '')}</select></label><label>Connects to room<select name="connects_to">${opts([['', '–'], ...rooms.filter((x) => x.id !== r?.id).map((x) => [x.number, x.number])], r?.connects_to || '')}</select></label></div>
        <label>Features</label>${chips('features', FEAT_L, r?.features || [])}
        <label>Notes for staff<input name="notes" value="${esc(r?.notes || '')}" maxlength="500" placeholder="e.g. door sticks, AC remote kept at reception"></label>
        ${r ? `<label class="row"><input type="checkbox" name="active" value="1" ${r.active ? 'checked' : ''}> In service</label>` : ''}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save room</button></div></form>`,
      async (v) => {
        const body = { room_type_id: Number(v.room_type_id), floor: v.floor, building: v.building, view: v.view, bed_setup: v.bed_setup, connects_to: v.connects_to, notes: v.notes, features: chipsFrom(v, 'features') };
        if (r) await PUT(`/rooms/${r.id}`, { ...body, active: !!v.active }); else await POST('/rooms', { ...body, number: v.number }); return 'Room saved.';
      });
    },
    'plan-edit': async (d) => {
      const p = d.id ? (await GET('/distribution/rate-plans')).find((x) => String(x.id) === d.id) : null;
      const ymd = (x) => (x ? String(x).slice(0, 10) : '');
      const days = p?.arrival_days || [0, 1, 2, 3, 4, 5, 6];
      modal(p ? `Rate plan · ${p.name}` : 'New rate plan', `<form class="form" data-form="plan-form"><div class="bk"><div>
        <section class="bk-sec"><h3>Plan</h3><div class="three"><label>Code *<input name="code" value="${esc(p?.code || '')}" ${p ? 'disabled' : 'required'} maxlength="20" placeholder="BB-FLEX"></label><label>Name *<input name="name" value="${esc(p?.name || '')}" required maxlength="80"></label><label>Display order<input name="sort" type="number" value="${p?.sort ?? 0}"></label></div>
          <label>Description for guests<input name="description" value="${esc(p?.description || '')}" maxlength="300" placeholder="Breakfast included, free cancellation until 3 days before arrival."></label>
          <div class="three"><label>Meals<select name="meal_plan">${opts(Object.entries(MEAL_L), p?.meal_plan || 'bb')}</select></label><label>Discount off standard rate (%)<input name="discount_pct" type="number" min="0" max="99" step="0.5" value="${p?.discount_pct ?? 0}"></label><label>Deposit to confirm (%)<input name="deposit_pct" type="number" min="0" max="100" value="${p?.deposit_pct ?? 0}"></label></div></section>
        <section class="bk-sec"><h3>Cancellation</h3><div class="two"><label>Policy<select name="cancel_mode"><option value="free" ${!p || p.refundable ? 'selected' : ''}>Free cancellation until…</option><option value="nonref" ${p && !p.refundable ? 'selected' : ''}>Non-refundable</option></select></label><label>Days before arrival<input name="cancel_days" type="number" min="0" max="365" value="${p?.cancel_days ?? 1}"></label></div></section>
        <section class="bk-sec"><h3>When it can be sold</h3><div class="two"><label>Valid for arrivals from<input type="date" name="valid_from" value="${ymd(p?.valid_from)}"></label><label>to<input type="date" name="valid_to" value="${ymd(p?.valid_to)}"></label></div>
          <label>Arrival days</label><div class="chipset">${DOW.map((n, i) => `<label class="chip"><input type="checkbox" name="dow__${i}" value="1" ${days.includes(i) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
          <div class="three mt"><label>Minimum stay (nights)<input name="min_stay" type="number" min="1" value="${p?.min_stay ?? 1}"></label><label>Maximum stay (nights)<input name="max_stay" type="number" min="1" value="${p?.max_stay ?? ''}" placeholder="No limit"></label><label>Book at least … days ahead<input name="min_advance" type="number" min="0" max="365" value="${p?.min_advance ?? 0}"></label></div></section></div>
        <aside><section class="bk-sec"><h3>Where it is sold</h3>${[['on_website', 'Website booking engine', p ? p.on_website : true], ['on_channels', 'Channels (OTAs)', p ? p.on_channels : true], ['active', 'Active', p ? p.active : true]].map(([k, l, c]) => `<label class="row"><input type="checkbox" name="${k}" value="1" ${c ? 'checked' : ''}> ${l}</label>`).join('')}
          <p class="small muted mt">The front desk can always use active plans. Outside these rules the booking form shows a warning; the website and channels do not offer the plan.</p></section>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Save rate plan</button></div></aside></div></form>`,
      async (v) => {
        const free = v.cancel_mode === 'free';
        const b = { code: v.code, name: v.name, description: v.description, sort: Number(v.sort), meal_plan: v.meal_plan, discount_pct: Number(v.discount_pct), deposit_pct: Number(v.deposit_pct || 0),
          refundable: free, cancel_days: free ? Number(v.cancel_days || 0) : null, valid_from: v.valid_from || null, valid_to: v.valid_to || null,
          arrival_days: chipsFrom(v, 'dow').map(Number), min_stay: Number(v.min_stay), max_stay: v.max_stay || null, min_advance: Number(v.min_advance || 0), on_website: !!v.on_website, on_channels: !!v.on_channels, active: !!v.active };
        if (p) await PUT(`/distribution/rate-plans/${p.id}`, b); else await POST('/distribution/rate-plans', b); return 'Rate plan saved.';
      });
      $('#modal .modal').classList.add('wide');
    },
    'user-edit': async (d) => {
      const u = d.id ? (await GET('/users')).find((x) => String(x.id) === d.id) : null;
      modal(u ? `Staff account · ${u.full_name}` : 'New staff account', `<form class="form" data-form="user-form">
        <div class="two"><label>Full name *<input name="full_name" value="${esc(u?.full_name || '')}" required maxlength="120"></label><label>Username *<input name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'} pattern="[a-z0-9._\\-]{3,40}" title="3–40 lowercase letters, numbers, dots, dashes or underscores" autocomplete="off"></label></div>
        <div class="three"><label>Department<select name="department">${opts([['', '–'], ...DEPTS.map((x) => [x, x])], u?.department || '')}</select></label><label>Job title<input name="job_title" value="${esc(u?.job_title || '')}" maxlength="80" placeholder="Receptionist"></label><label>Role (what they can do) *<select name="role">${opts(ui.access ? ui.access.roles.map((r) => [r.key, `${r.name}${r.department ? ` · ${r.department}` : ''}`]) : Object.entries(ROLE), u?.role || 'front_office')}</select></label></div>
        <div class="two"><label>Work email<input name="email" type="email" value="${esc(u?.email || '')}" maxlength="120"></label><label>Phone<input name="phone" value="${esc(u?.phone || '')}" maxlength="40"></label></div>
        <label>${u ? 'Reset password (optional)' : 'Password (8+ characters) *'}<input name="password" type="password" minlength="8" ${u ? '' : 'required'} autocomplete="new-password"></label>
        ${u ? `<label class="row"><input type="checkbox" name="active" value="1" ${u.active ? 'checked' : ''}> Account active</label>` : ''}
        <label class="row"><input type="checkbox" name="network_exempt" value="1" ${u?.network_exempt ? 'checked' : ''}> Can use the system away from the hotel network (e.g. a manager working from home)</label><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => {
        const extra = { email: v.email, phone: v.phone, department: v.department, job_title: v.job_title, network_exempt: !!v.network_exempt };
        if (u) await PUT(`/users/${u.id}`, { full_name: v.full_name, role: v.role, active: !!v.active, password: v.password || undefined, ...extra }); else await POST('/users', v); return 'Staff account saved.';
      });
    },
  });

  /* ---------- Phase 16: room blocks and the housekeeping board ---------- */
  const BLK_CAT = { plumbing: 'Plumbing', electrical: 'Electrical', air_conditioning: 'Air conditioning', furniture: 'Furniture', appliance: 'Appliance / TV / fridge', structure: 'Walls, doors, windows', painting: 'Painting', pest_control: 'Pest control', deep_clean: 'Deep clean', renovation: 'Renovation', other: 'Other' };
  const BLK_KIND = { out_of_order: ['Out of order', 'bad'], out_of_service: ['Out of service', 'warn'] };
  const HKT_KIND = { departure: ['Departure', 'bad'], stayover: ['Stayover', 'info'], vacant_dirty: ['Vacant dirty', 'warn'], touch_up: ['Touch-up', ''] };
  const HKT_ST = { pending: ['To do', ''], in_progress: ['Cleaning', 'info'], done: ['Done', 'ok'], inspected: ['Inspected', 'ok'], skipped: ['Not done', 'warn'] };
  const SKIP_L = { dnd: 'Do not disturb', declined: 'Guest declined service', no_access: 'Could not get in', later: 'Guest asked for later' };
  const canBlock = () => CAN['housekeeping.update'] || CAN['maintenance.work'];
  const blockUntil = (b) => (b.date_to ? `back ${fdate(b.date_to)}` : 'until fixed');

  async function blockForm(pre = {}) {
    const rooms = ui.woRooms || await GET('/rooms');
    modal('Block a room', `<form class="form" data-form="block-form">
      <div class="two"><label>Room *<select name="room_id" required>${opts([['', 'Choose…'], ...rooms.filter((r) => r.active !== false).map((r) => [r.id, `Room ${r.number}${r.type_name ? ` · ${r.type_name}` : ''}`])], pre.room_id || '')}</select></label>
        <label>Type of block<select name="kind">${opts([['out_of_order', 'Out of order: off sale'], ['out_of_service', 'Out of service: still sold, small issue']], 'out_of_order')}</select></label></div>
      <div class="two"><label>What is wrong? *<input name="reason" required maxlength="300" placeholder="e.g. Toilet cistern cracked, ceiling stain"></label><label>Category<select name="category">${opts(Object.entries(BLK_CAT), pre.category || 'other')}</select></label></div>
      <div class="three"><label>From *<input type="date" name="date_from" value="${SETTINGS.business_date}" min="${SETTINGS.business_date}" required></label><label>Back on sale<input type="date" name="date_to" min="${addDays(SETTINGS.business_date, 1)}"></label><label>Repair priority<select name="priority">${opts([['high', 'High'], ['urgent', 'Urgent'], ['normal', 'Normal'], ['low', 'Low']], 'high')}</select></label></div>
      <p class="small muted">Leave “back on sale” empty to keep the room off sale until the repair is marked done. Out-of-order nights come off the website and the channels at once.</p>
      <label class="row"><input type="checkbox" name="create_work_order" value="1" checked> Send a repair job to maintenance</label>
      <label>Details for maintenance<textarea name="details" rows="2" maxlength="1000"></textarea></label>
      <div class="actions">${cancelBtn}<button class="btn btn-bad">Block room</button></div></form>`,
    async (v) => {
      const body = { ...v, room_id: Number(v.room_id), date_to: v.date_to || null, create_work_order: !!v.create_work_order };
      try { await POST('/room-blocks', body); }
      catch (e) {
        if (!e.details?.overbooked_nights || !confirm(`${e.message}\n\nBlock it anyway? The bookings will show as overbooked.`)) throw e;
        await POST('/room-blocks', { ...body, force: true });
      }
      return 'Room blocked.';
    });
  }
  const blocksTable = (list, scope) => table(['Room', 'Problem', 'Block', 'Dates', 'Repair job', 'By', ''], list.map((b) => `<tr><td><code>${esc(b.room)}</code><br><span class="small muted">${esc(b.room_type)}</span></td>
      <td>${esc(b.reason)}<br><span class="small muted">${esc(BLK_CAT[b.category] || b.category)}</span></td><td>${pill(...BLK_KIND[b.kind])}</td>
      <td class="nowrap">${fdate(b.date_from)} → ${b.date_to ? fdate(b.date_to) : '<b>until fixed</b>'}${b.released_at ? `<br><span class="small muted">released ${ftime(b.released_at)}${b.release_notes ? ` · ${esc(b.release_notes)}` : ''}</span>` : ''}</td>
      <td>${b.work_order_code ? `${esc(b.work_order_code)} ${pill(...WO_ST[b.work_order_status])}${b.assigned_to ? `<br><span class="small muted">${esc(b.assigned_to)}</span>` : ''}` : '–'}</td><td class="small">${esc(b.created_by_name || '')}<br>${ftime(b.created_at)}</td>
      <td class="right nowrap">${scope !== 'past' && canBlock() ? `<button class="btn btn-sm btn-ghost" data-action="blk-extend" data-id="${b.id}" data-to="${b.date_to || ''}">Change end</button> <button class="btn btn-sm" data-action="blk-release" data-id="${b.id}" data-room="${esc(b.room)}" data-future="${b.date_from > SETTINGS.business_date ? 1 : ''}">${b.date_from > SETTINGS.business_date ? 'Cancel' : 'Room fixed'}</button>` : ''}</td></tr>`), scope === 'current' ? 'No rooms are blocked today.' : scope === 'upcoming' ? 'Nothing planned.' : 'No past blocks.');
  async function blocksTab() {
    const [cur, up, past] = await Promise.all(['current', 'upcoming', 'past'].map((s) => GET(`/room-blocks?scope=${s}`)));
    const ooo = cur.blocks.filter((b) => b.kind === 'out_of_order').length;
    return `<div class="grid g3"><div class="card kpi"><span>Off sale today</span><b>${ooo}</b><small>rooms out of order</small></div><div class="card kpi"><span>Out of service</span><b>${cur.blocks.length - ooo}</b><small>sold, with a known issue</small></div><div class="card kpi"><span>Planned</span><b>${up.blocks.length}</b><small>blocks starting later</small></div></div>
      <div class="card mt"><div class="row between"><h2 class="sec m0">Blocked now</h2>${canBlock() ? '<button class="btn btn-sm btn-bad" data-action="blk-new">+ Block a room</button>' : ''}</div>${blocksTable(cur.blocks, 'current')}</div>
      <div class="card mt"><h2 class="sec">Planned (renovation, painting, deep cleans)</h2>${blocksTable(up.blocks, 'upcoming')}</div>
      <div class="card mt"><h2 class="sec">History</h2>${blocksTable(past.blocks.slice(0, 50), 'past')}</div>`;
  }

  /* housekeeping board: supervisors see everyone, attendants see their own rooms as big phone cards */
  const hkCard = (t, sup) => `<article class="hk-card st-${t.status} ${t.priority === 'high' ? 'hi' : ''}">
      <header><b class="hk-no">${esc(t.number)}</b>${pill(...HKT_KIND[t.kind])}${t.priority === 'high' ? pill('Arrival today', 'bad') : ''}<span class="hk-st">${pill(...HKT_ST[t.status])}</span></header>
      <p class="small">${esc(t.room_type)}${t.floor ? ` · floor ${esc(t.floor)}` : ''}${t.guest ? ` · <b>${esc(t.guest)}</b>${t.vip ? ' ' + pill('VIP', 'warn') : ''}${t.departure ? `, leaves ${fdate(t.departure)}` : ''}` : ''}${t.arriving ? `<br>Next: <b>${esc(t.arriving)}</b> arrives today` : ''}</p>
      ${t.allergies ? `<p class="note err small">Allergy: ${esc(t.allergies)}</p>` : ''}${(t.room_prefs || []).length ? `<p class="small muted">Likes: ${t.room_prefs.map((k) => PREF_L[k] || k).join(', ')}</p>` : ''}
      ${t.skip_reason ? `<p class="small">${pill(SKIP_L[t.skip_reason] || t.skip_reason, 'warn')}</p>` : ''}${t.notes ? `<p class="small"><b>Note:</b> ${esc(t.notes)}</p>` : ''}
      ${sup ? `<p class="small muted">${t.assigned_name ? esc(t.assigned_name) : '<b class="err">Not assigned</b>'}${t.done_at ? ` · done ${new Date(t.done_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}${t.inspected_by_name ? ` · inspected by ${esc(t.inspected_by_name)}` : ''}</p>` : ''}
      <footer>${['pending', 'skipped'].includes(t.status) ? `<button class="btn btn-gold" data-action="hk-act" data-id="${t.id}" data-a="start">Start</button>` : ''}
        ${['pending', 'in_progress', 'skipped'].includes(t.status) ? `<button class="btn btn-ok" data-action="hk-act" data-id="${t.id}" data-a="done">Done</button>` : ''}
        ${['pending', 'in_progress'].includes(t.status) ? `<button class="btn btn-ghost" data-action="hk-skip" data-id="${t.id}">Not now</button>` : ''}
        ${sup && t.status === 'done' ? `<button class="btn btn-ok" data-action="hk-act" data-id="${t.id}" data-a="inspect">Passed</button>` : ''}
        ${sup && ['done', 'inspected'].includes(t.status) ? `<button class="btn btn-ghost" data-action="hk-redo" data-id="${t.id}" data-n="${esc(t.number)}">Redo</button>` : ''}
        <button class="btn btn-ghost" data-action="hk-fault" data-room="${t.room_id}" data-n="${esc(t.number)}">Report fault</button>
        ${sup && !['done', 'inspected'].includes(t.status) ? `<select class="hk-assign" data-task="${t.id}" aria-label="Assign room ${esc(t.number)}">${opts([['', 'Unassigned'], ...(ui.hk?.attendants || []).map((p) => [p.id, p.name])], t.assigned_to || '')}</select>` : ''}</footer></article>`;
  VIEWS.housekeeping = async () => {
    const view = cur('hk', 'board');
    const d = await GET(`/housekeeping/board${view === 'mine' ? '?mine=1' : ''}`); ui.hk = d;
    const sup = d.supervisor && view !== 'mine';
    const tt = d.totals, pct = tt.total ? Math.round(((tt.done + tt.inspected) / tt.total) * 100) : 0;
    const head = `<div class="page-head"><div><h1 class="page">${sup ? 'Housekeeping' : 'My rooms'}</h1><p class="sub">${fdateLong(d.business_date)} · ${tt.done + tt.inspected} of ${tt.total} rooms finished${tt.skipped ? `, ${tt.skipped} not done` : ''}</p></div>
      <div class="row">${d.supervisor ? `<button class="btn btn-ghost" data-action="hk-generate">Refresh room list</button><button class="btn btn-gold" data-action="hk-assign-all">Share out rooms${tt.unassigned ? ` (${tt.unassigned})` : ''}</button>` : ''}<button class="btn btn-ghost" data-action="hk-fault">Report fault</button></div></div>
      <div class="hk-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Rooms finished"><span class="w-${Math.round(pct / 5) * 5}"></span></div>
      ${d.supervisor ? tabs('hk', [['board', 'Everyone'], ['mine', 'My rooms']], 'board') : ''}`;
    if (!d.tasks.length) return head + `<div class="card"><p class="muted">${d.supervisor ? 'No rooms on the list yet. Press “Refresh room list” to build today\'s list from departures, stayovers and dirty rooms.' : 'No rooms for you yet. Your supervisor shares out the rooms each morning.'}</p></div>`;
    const people = sup ? `<div class="card mt"><h2 class="sec">Attendants</h2>${table(['Name', '#Rooms', '#Finished', '#Workload', ''], d.attendants.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.total}</td><td class="num">${p.finished}</td><td class="num">${p.credits}</td><td><div class="hk-mini"><span class="w-${p.total ? Math.round((p.finished / p.total) * 20) * 5 : 0}"></span></div></td></tr>`), 'No staff with the Housekeeping role yet: add them under Users.')}<p class="small muted">Workload: a departure counts 2, a stayover or vacant dirty room 1.</p></div>` : '';
    return head + `<div class="hk-grid">${d.tasks.map((t) => hkCard(t, sup)).join('')}</div>` + people;
  };

  Object.assign(OPS_A, {
    'blk-new': () => blockForm(),
    'blk-release': async (d) => {
      const fut = d.future === '1';
      modal(fut ? `Cancel block on room ${d.room}` : `Room ${d.room} is fixed`, `<form class="form" data-form="ops-modal"><p>${fut ? 'The room stays on sale for those dates.' : 'The room goes back on sale now and to housekeeping for cleaning.'}</p><label>Note<input name="notes" maxlength="500" placeholder="${fut ? 'Why it was cancelled' : 'What was done'}"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">${fut ? 'Cancel block' : 'Back in service'}</button></div></form>`,
        async (v) => { await POST(`/room-blocks/${d.id}/release`, v); return fut ? 'Block cancelled.' : `Room ${esc(d.room)} back in service.`; });
    },
    'blk-extend': (d) => modal('Change when the room is back', `<form class="form" data-form="ops-modal"><label>Back on sale<input type="date" name="date_to" value="${esc(d.to)}" min="${addDays(SETTINGS.business_date, 1)}"></label><p class="small muted">Empty = until the repair is done.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await PUT(`/room-blocks/${d.id}`, { date_to: v.date_to || null }); return 'Block changed.'; }),
    'room-block': (d) => { closeModal(); blockForm({ room_id: d.id }); },
    'hk-generate': async () => { const r = await POST('/housekeeping/generate'); toast(`${r.added} room${r.added === 1 ? '' : 's'} added${r.updated ? `, ${r.updated} updated` : ''}${r.removed ? `, ${r.removed} no longer needed` : ''}.`); render(); },
    'hk-assign-all': async () => { const r = await POST('/housekeeping/assign'); toast(`${r.assigned} room${r.assigned === 1 ? '' : 's'} shared out.`); render(); },
    'hk-act': async (d) => { await POST(`/housekeeping/tasks/${d.id}/${d.a}`); toast({ start: 'Started.', done: 'Room clean.', inspect: 'Room passed.' }[d.a]); render(); },
    'hk-skip': (d) => modal('Room not done', `<form class="form" data-form="ops-modal"><label>Why?<select name="reason">${opts(Object.entries(SKIP_L), 'dnd')}</select></label><label>Note<input name="notes" maxlength="300"></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await POST(`/housekeeping/tasks/${d.id}/skip`, v); return 'Noted.'; }),
    'hk-redo': (d) => modal(`Send room ${d.n} back`, `<form class="form" data-form="ops-modal"><label>What needs doing again? *<input name="notes" required maxlength="300" placeholder="e.g. Bathroom mirror smeared, bin not emptied"></label><div class="actions">${cancelBtn}<button class="btn btn-bad">Send back</button></div></form>`,
      async (v) => { await POST(`/housekeeping/tasks/${d.id}/redo`, v); return `Room ${esc(d.n)} sent back.`; }),
    'wo-report': (d) => A['hk-fault'](d || {}),
    'hk-fault': async (d) => {
      ui.woRooms = ui.woRooms || await GET('/rooms');
      modal(d.n ? `Fault in room ${d.n}` : 'Report a fault', `<form class="form" data-form="ops-modal"><label>Room<select name="room_id">${opts([['', 'Not a guest room'], ...ui.woRooms.map((r) => [r.id, `Room ${r.number}`])], d.room || '')}</select></label>
        <div class="two"><label>What is wrong? *<input name="title" required maxlength="150" placeholder="e.g. AC not cooling"></label><label>Category<select name="category">${opts(Object.entries(BLK_CAT), 'other')}</select></label></div>
        <label>Details<textarea name="description" rows="2" maxlength="1000"></textarea></label><label>Priority<select name="priority">${opts([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent'], ['low', 'Low']], 'high')}</select></label>
        <label class="row"><input type="checkbox" name="room_out_of_order" value="1"> The room cannot be sold until this is fixed (take it off sale)</label>
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Report</button></div></form>`,
      async (v) => {
        const body = { ...v, room_id: v.room_id ? Number(v.room_id) : null, room_out_of_order: !!v.room_out_of_order };
        let w;
        try { w = await POST('/ops/work-orders', body); }
        catch (e) { if (!e.details?.overbooked_nights || !confirm(`${e.message}\n\nTake it off sale anyway?`)) throw e; w = await POST('/ops/work-orders', { ...body, force: true }); }
        return `Reported as ${esc(w.code)}${body.room_out_of_order ? '; the room is off sale' : ''}.`;
      });
    },
  });
  document.addEventListener('change', async (e) => {
    if (!e.target.matches('select.hk-assign')) return;
    try { await PUT(`/housekeeping/tasks/${e.target.dataset.task}/assign`, { user_id: e.target.value ? Number(e.target.value) : null }); toast('Reassigned.'); render(); } catch (err) { toast(esc(err.message), true); }
  });

  /* ---------- Phase 17: staff accounts, roles and each person's rights ---------- */
  const MODULE_ORDER = ['Management', 'Front office', 'Housekeeping', 'Guests & marketing', 'Distribution', 'Food & beverage', 'Stores', 'Finance', 'HR', 'Operations', 'Reports', 'Other'];
  function permMatrix(cat, checked, { base = null, disabled = false } = {}) {
    // base: the role's rights, to show what a person gets extra (+) or has taken away (−)
    const mods = MODULE_ORDER.filter((m) => cat.some((p) => p.module === m));
    return `<div class="perm-grid">${mods.map((m) => `<fieldset class="perm-mod"><legend>${esc(m)} <button type="button" class="link small" data-action="perm-all" data-mod="${esc(m)}">all</button> · <button type="button" class="link small" data-action="perm-none" data-mod="${esc(m)}">none</button></legend>
      ${cat.filter((p) => p.module === m).map((p) => {
        const on = checked.has(p.key), inRole = base ? base.has(p.key) : null;
        const tag = base ? (on && !inRole ? '<span class="pill ok">extra</span>' : !on && inRole ? '<span class="pill bad">removed</span>' : '') : '';
        return `<label class="perm" data-mod="${esc(m)}"><input type="checkbox" name="p__${esc(p.key)}" value="1" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${esc(p.label)} ${tag}</span></label>`;
      }).join('')}</fieldset>`).join('')}</div>`;
  }
  const checkedPerms = (v) => Object.keys(v).filter((k) => k.startsWith('p__')).map((k) => k.slice(3));
  const roleLabel = (key) => ui.access?.roles.find((r) => r.key === key)?.name || ROLE[key] || key;

  VIEWS.users = async () => {
    const t = cur('usr', 'staff');
    const [users, acc] = await Promise.all([GET('/users'), GET('/access')]);
    ui.access = acc; ui.users = users;
    for (const r of acc.roles) ROLE[r.key] = r.name;
    const head = `<div class="page-head"><div><h1 class="page">Staff & access</h1><p class="sub">Each person has their own sign-in. A role gives them a set of rights; you can add or take away rights for one person.</p></div>
      <div class="row">${t === 'roles' ? '<button class="btn btn-gold" data-action="role-new">+ New role</button>' : '<button class="btn btn-gold" data-action="user-edit">+ New staff account</button>'}</div></div>
      ${tabs('usr', [['staff', `Staff (${users.filter((u) => u.active).length})`], ['roles', `Roles (${acc.roles.length})`]], 'staff')}`;
    if (t === 'roles') {
      const depts = [...new Set(acc.roles.map((r) => r.department || 'Other'))];
      return head + depts.map((d) => `<div class="card mt"><h2 class="sec">${esc(d)}</h2>${table(['Role', 'What it is for', '#People', 'Rights', ''], acc.roles.filter((r) => (r.department || 'Other') === d).map((r) => `<tr>
        <td><b>${esc(r.name)}</b>${r.builtin ? '' : ' ' + pill('custom', 'info')}<br><code class="small">${esc(r.key)}</code></td><td class="small">${esc(r.description || '')}</td><td class="num">${r.people}</td>
        <td>${r.perms.includes('*') ? pill('Full access', 'ok') : `${r.perms.length} of ${acc.catalogue.length}`}</td>
        <td class="right nowrap">${r.key === 'admin' ? '' : `<button class="btn btn-sm btn-ghost" data-action="role-edit" data-key="${esc(r.key)}">Edit rights</button>`}</td></tr>`))}</div>`).join('');
    }
    const ov = (uid) => { const o = acc.overrides.filter((x) => x.user_id === uid); return { plus: o.filter((x) => x.allow).length, minus: o.filter((x) => !x.allow).length }; };
    const byDept = [...new Set(users.map((u) => u.department || 'No department'))].sort();
    return head + byDept.map((d) => `<div class="card mt"><h2 class="sec">${esc(d)}</h2>${table(['Name', 'Role', 'Own rights', 'Contact', 'Sign-in', 'Status', 'Two-step', ''], users.filter((u) => (u.department || 'No department') === d).map((u) => { const o = ov(u.id); return `<tr>
      <td><b>${esc(u.full_name)}</b>${u.job_title ? `<br><span class="small muted">${esc(u.job_title)}</span>` : ''}</td><td>${esc(roleLabel(u.role))}</td>
      <td>${o.plus ? pill(`+${o.plus} extra`, 'ok') : ''} ${o.minus ? pill(`−${o.minus} removed`, 'bad') : ''}${!o.plus && !o.minus ? '<span class="muted small">as role</span>' : ''}</td>
      <td class="small">${esc([u.phone, u.email].filter(Boolean).join(' · '))}</td><td><code>${esc(u.username)}</code></td><td>${u.active ? pill('Active', 'ok') : pill('Disabled', 'bad')}</td>
      <td>${u.mfa_enabled ? pill('On', 'ok') : (SETTINGS.mfa_required_roles || []).includes(u.role) ? pill('Required', 'warn') : pill('Off')}</td>
      <td class="right nowrap">${u.mfa_enabled ? `<button class="btn btn-sm btn-ghost" data-action="mfa-reset" data-id="${u.id}" data-name="${esc(u.full_name)}">Reset two-step</button> ` : ''}${u.role === 'admin' ? '' : `<button class="btn btn-sm btn-ghost" data-action="user-rights" data-id="${u.id}">Rights</button> `}<button class="btn btn-sm btn-ghost" data-action="user-edit" data-id="${u.id}">Edit</button></td></tr>`; }))}</div>`).join('');
  };

  Object.assign(OPS_A, {
    'perm-all': (d, e) => e.target.closest('form').querySelectorAll(`label.perm[data-mod="${CSS.escape(d.mod)}"] input`).forEach((i) => { if (!i.disabled) i.checked = true; }),
    'perm-none': (d, e) => e.target.closest('form').querySelectorAll(`label.perm[data-mod="${CSS.escape(d.mod)}"] input`).forEach((i) => { if (!i.disabled) i.checked = false; }),
    'user-rights': (d) => {
      const u = ui.users.find((x) => String(x.id) === d.id), acc = ui.access, role = acc.roles.find((r) => r.key === u.role);
      const base = new Set(role.perms.includes('*') ? acc.catalogue.map((p) => p.key) : role.perms);
      const mine = acc.overrides.filter((x) => x.user_id === u.id);
      const checked = new Set([...base].filter((p) => !mine.some((x) => x.perm === p && !x.allow)));
      mine.filter((x) => x.allow).forEach((x) => checked.add(x.perm));
      modal(`Rights · ${u.full_name}`, `<form class="form" data-form="rights-form"><p class="small">Role: <b>${esc(role.name)}</b>. Ticks start from the role; tick or untick to give <b>${esc(u.full_name.split(' ')[0])}</b> extra rights or take some away. Changing the role later keeps these differences.</p>
        ${permMatrix(acc.catalogue, checked, { base })}
        <div class="actions"><button type="button" class="btn btn-ghost" data-action="rights-reset" data-id="${u.id}">Same as role</button>${cancelBtn}<button class="btn btn-gold">Save rights</button></div></form>`,
      async (v) => {
        const now = new Set(checkedPerms(v));
        await PUT(`/users/${u.id}/permissions`, { grants: [...now].filter((p) => !base.has(p)), removals: [...base].filter((p) => !now.has(p)) });
        return `Rights saved for ${esc(u.full_name)}.`;
      });
      $('#modal .modal').classList.add('wide');
    },
    'rights-reset': async (d) => { await PUT(`/users/${d.id}/permissions`, { grants: [], removals: [] }); closeModal(); toast('Back to the role\'s rights.'); render(); },
    'role-edit': (d) => {
      const acc = ui.access, r = acc.roles.find((x) => x.key === d.key), full = r.perms.includes('*');
      modal(`Role · ${r.name}`, `<form class="form" data-form="role-form"><div class="two"><label>Name<input name="name" value="${esc(r.name)}" required maxlength="60"></label><label>What it is for<input name="description" value="${esc(r.description || '')}" maxlength="200"></label></div>
        <label class="row"><input type="checkbox" name="full_access" value="1" ${full ? 'checked' : ''} data-full> <b>Full access</b>: everything, now and in future modules (general manager level)</label>
        <div id="role-perms" ${full ? 'hidden' : ''}>${permMatrix(acc.catalogue, new Set(full ? [] : r.perms))}</div>
        <p class="small muted">Changes apply to everyone with this role (${r.people}) at their next page load.</p>
        <div class="actions">${r.builtin ? `<button type="button" class="btn btn-ghost" data-action="role-reset" data-key="${esc(r.key)}">Reset to default</button>` : `<button type="button" class="btn btn-bad" data-action="role-delete" data-key="${esc(r.key)}">Delete role</button>`}${cancelBtn}<button class="btn btn-gold">Save role</button></div></form>`,
      async (v) => { await PUT(`/roles/${r.key}`, { name: v.name, description: v.description, full_access: !!v.full_access, perms: checkedPerms(v) }); return 'Role saved.'; });
      $('#modal .modal').classList.add('wide');
    },
    'role-new': () => {
      modal('New role', `<form class="form" data-form="role-form"><div class="three"><label>Name *<input name="name" required maxlength="60" placeholder="e.g. Spa manager"></label><label>Department<input name="department" maxlength="60" list="dept-list"></label><label>What it is for<input name="description" maxlength="200"></label></div>
        <datalist id="dept-list">${DEPTS.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>${permMatrix(ui.access.catalogue, new Set(['staff.self', 'maintenance.report']))}
        <div class="actions">${cancelBtn}<button class="btn btn-gold">Create role</button></div></form>`,
      async (v) => { await POST('/roles', { key: v.name, name: v.name, department: v.department, description: v.description, perms: checkedPerms(v) }); BKOPT = null; return 'Role created.'; });
      $('#modal .modal').classList.add('wide');
    },
    'role-reset': async (d) => { if (!confirm('Put this role back to its original rights?')) return; await POST(`/roles/${d.key}/reset`); closeModal(); toast('Role reset.'); render(); },
    'role-delete': async (d) => { if (!confirm('Delete this role?')) return; await POST(`/roles/${d.key}/delete`); closeModal(); toast('Role deleted.'); render(); },
  });
  document.addEventListener('change', (e) => { if (e.target.dataset.full !== undefined) $('#role-perms').hidden = e.target.checked; });

  OPS_A['demo-enter'] = async () => { await POST('/auth/demo'); location.hash = '#dashboard'; await boot(); };
  /* ---------- OTA virtual cards ---------- */
  const CARDSTATUS = { to_charge: ['To charge', 'warn'], charged: ['Charged', 'ok'], failed: ['Failed', 'bad'], not_needed: ['Not needed', ''] };
  VIEWS.cards = async () => {
    const f = ui.cardFilter || 'to_charge';
    const d = await GET(`/finance/cards?status=${f}`);
    ui.cardList = d.cards;
    const ready = d.cards.filter((c) => c.ready).length;
    return `<div class="page-head"><div><h1 class="page">OTA virtual cards</h1><p class="sub">Bookings the OTA collected for (Expedia, Agoda, Booking.com Payments): the OTA pays the hotel with a virtual card. Charge it in the secure card store once it is active, then record the charge here.</p></div></div>
      <div class="card note-card"><p class="small">The PMS never stores card numbers. Open the full card in the channel manager's secure card view (Channex → Bookings → the booking → card), charge it on the hotel's card terminal or payment provider, then press <b>Record charge</b>. ${ready ? `<b>${ready} ready to charge now.</b>` : ''}</p></div>
      <div class="wa-filters mt">${[['to_charge', 'To charge'], ['done', 'Done'], ['all', 'All']].map(([k, l]) => `<button type="button" class="${k === f ? 'on' : ''}" data-action="card-filter" data-f="${k}">${l}</button>`).join('')}</div>
      <div class="card mt">${table(['Booking', 'Guest', 'OTA', 'Stay', 'Card', 'Charge window', '#Card amount', '#Bill balance', 'Status', ''], d.cards.map((c) => `<tr class="${c.ready ? 'row-hot' : ''}">
        <td><a href="#res/${c.reservation_id}">${esc(c.code)}</a>${c.ota_ref ? `<br><span class="small muted">${esc(c.ota_ref)}</span>` : ''}</td><td>${esc(c.guest)}</td>
        <td>${esc(c.ota || '')}<br><span class="small muted">${c.collect === 'ota' ? 'OTA collects' : c.collect === 'property' ? 'Hotel collects' : ''}</span></td>
        <td class="small">${fdate(c.arrival)} →<br>${fdate(c.departure)}</td>
        <td>${c.is_virtual ? pill('Virtual') + '<br>' : ''}${esc(c.card_type || '')} ${c.last4 ? `<span class="nowrap">•••• ${esc(c.last4)}</span>` : ''}${c.expiry ? `<br><span class="small muted">exp ${esc(c.expiry)}</span>` : ''}</td>
        <td class="small">${c.charge_from ? `from ${fdate(c.charge_from)}` : '<span class="muted">at check-out</span>'}${c.charge_until ? `<br>until ${fdate(c.charge_until)}` : ''}</td>
        <td class="num">${c.amount ? `${Number(c.amount).toLocaleString('en-US')} ${esc(c.currency || '')}` : ''}</td><td class="num">${ugx(c.balance)}</td>
        <td>${pill(...(CARDSTATUS[c.status] || [c.status]))}${c.ready ? ' ' + pill('Ready', 'ok') : ''}${c.note ? `<br><span class="small muted">${esc(c.note)}</span>` : ''}</td>
        <td class="right card-acts">${c.status === 'to_charge' || c.status === 'failed' ? `<button class="btn btn-sm" data-action="card-charge" data-id="${c.reservation_id}">Record charge</button> <button class="btn btn-sm btn-ghost" data-action="card-fail" data-id="${c.reservation_id}">Failed</button>` : ''}${c.status !== 'charged' && c.status !== 'not_needed' ? ` <button class="btn btn-sm btn-ghost" data-action="card-skip" data-id="${c.reservation_id}">Not needed</button>` : ''}</td></tr>`), f === 'to_charge' ? 'No virtual cards waiting.' : 'Nothing here.')}</div>`;
  };
  OPS_A['card-filter'] = async (d) => { ui.cardFilter = d.f; render(); };
  OPS_A['copy-snip'] = async (d) => { const t = $(`#snip-${d.k}`); t.select(); try { await navigator.clipboard.writeText(t.value); } catch { document.execCommand('copy'); } toast('Copied. Paste it into the hotel website.'); };
  OPS_A['card-charge'] = async (d) => {
    const c = (ui.cardList || []).find((x) => x.reservation_id === Number(d.id)); if (!c) return;
    const guess = c.currency === 'UGX' && c.amount ? Math.round(Number(c.amount)) : Math.max(0, Number(c.balance));
    modal(`Record charge · ${c.code}`, `<form class="form" data-form="ops-modal">
      <p class="small">${esc(c.ota || 'OTA')} ${c.is_virtual ? 'virtual card' : 'card'} ${c.last4 ? `•••• ${esc(c.last4)}` : ''}. Bill balance <b>${ugx(c.balance)}</b>${c.amount ? ` · card amount ${Number(c.amount).toLocaleString('en-US')} ${esc(c.currency || '')}` : ''}.</p>
      <div class="two"><label>Amount charged (UGX)<input name="amount" type="number" min="1" step="1" value="${guess || ''}" required></label><label>Approval code<input name="auth_code" maxlength="20" required></label></div>
      <label>Card type<select name="card_brand">${opts([['Visa', 'Visa'], ['Mastercard', 'Mastercard'], ['Amex', 'Amex'], ['UnionPay', 'UnionPay'], ['Other', 'Other']], /master/i.test(c.card_type || '') ? 'Mastercard' : /amex|american/i.test(c.card_type || '') ? 'Amex' : 'Visa')}</select></label>
      ${c.collect === 'ota' ? `<label class="row"><input type="checkbox" name="settle_commission" value="1" checked> The OTA paid the net amount: settle what is left on the bill as the OTA's commission</label>` : ''}
      <label>Note (optional)<input name="note" maxlength="300"></label>
      <div class="actions"><button class="btn btn-gold">Record charge</button></div></form>`,
    async (v) => { const r = await POST(`/finance/cards/${c.reservation_id}/charge`, { amount: Number(v.amount), auth_code: v.auth_code, card_brand: v.card_brand, settle_commission: !!v.settle_commission, note: v.note });
      return `Charge recorded on ${c.code}.${r.settled_commission ? ` ${ugx(r.settled_commission)} settled as OTA commission.` : ''}`; });
  };
  OPS_A['card-fail'] = async (d) => {
    modal('Charge failed', `<form class="form" data-form="ops-modal"><label>What happened?<input name="note" maxlength="300" required placeholder="Declined / not active yet / amount differs"></label>
      <p class="small muted">The card stays on the list so you can try again or chase the OTA.</p><div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { await POST(`/finance/cards/${d.id}/status`, { status: 'failed', note: v.note }); return 'Marked as failed.'; });
  };
  OPS_A['card-skip'] = async (d) => {
    modal('No charge needed', `<form class="form" data-form="ops-modal"><label>Why?<input name="note" maxlength="300" placeholder="e.g. OTA pays by bank transfer"></label><div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await POST(`/finance/cards/${d.id}/status`, { status: 'not_needed', note: v.note }); return 'Updated.'; });
  };
  /* ---------- the app: install, updates, connection, error reports ---------- */
  function labelTables() {
    for (const t of document.querySelectorAll('#view table.list, #modal-body table.list')) {
      const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      for (const tr of t.querySelectorAll('tbody tr')) {
        let i = 0;
        for (const td of tr.children) { if (heads[i]) td.setAttribute('data-label', heads[i]); i += Number(td.getAttribute('colspan') || 1); }
      }
    }
  }
  const APP = {
    installEvent: null, version: null, sentErrors: 0,
    isIos: /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream,
    standalone: () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    showInstall() {
      const can = !APP.standalone() && (APP.installEvent || APP.isIos);
      document.querySelectorAll('[data-action=install-app]').forEach((b) => { b.hidden = !can; });
    },
    offlineScreen() {
      $('#root').innerHTML = `<div class="login-wrap"><div class="login form"><div class="brand login-brand"><img class="mark" src="/brand/azeli-mark.svg" alt="" width="48" height="48"><span>Azeli<small>Property Management Software</small></span></div>
        <h1>No connection</h1><p>Azeli PMS needs the internet to show live bookings and rooms. Check the Wi-Fi or mobile data.</p><button class="btn btn-gold" type="button" data-action="reload-app">Try again</button></div></div>`;
    },
    net(online) {
      const st = $('#net-strip'); if (!st) return;
      st.hidden = online; st.className = 'net-strip';
      if (!online) st.innerHTML = '<b>No connection.</b> You can look around, but nothing can be saved until the connection is back.';
    },
    updateReady(worker) {
      const st = $('#net-strip'); if (!st) return;
      st.hidden = false; st.className = 'net-strip update';
      st.innerHTML = '<span><b>A new version of Azeli PMS is ready.</b> Save what you are doing, then reload.</span><button type="button" class="btn btn-sm btn-gold" data-action="apply-update">Reload</button>';
      APP.waiting = worker;
    },
    reportError(message, source, stack) {
      if (APP.sentErrors >= 10 || !message || /Signed out|ResizeObserver|Script error\.?$|extension:\/\//.test(String(message) + String(source || ''))) return;
      APP.sentErrors++;
      fetch('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: String(message).slice(0, 500), source: String(source || '').slice(0, 300), stack: String(stack || '').slice(0, 4000), page: location.hash.slice(0, 200) }) }).catch(() => {});
    },
  };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); APP.installEvent = e; APP.showInstall(); });
  window.addEventListener('appinstalled', () => { APP.installEvent = null; APP.showInstall(); toast('Azeli PMS is installed. Open it from your home screen or app list.'); });
  window.addEventListener('online', () => APP.net(true));
  window.addEventListener('offline', () => APP.net(false));
  window.addEventListener('error', (e) => APP.reportError(e.message, `${e.filename || ''}:${e.lineno || ''}`, e.error?.stack));
  window.addEventListener('unhandledrejection', (e) => { const r = e.reason; if (r && r.message && !/^(Signed out|Failed to fetch)$/.test(r.message) && !r.status) APP.reportError(r.message, 'promise', r.stack); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
      const watch = (w) => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) APP.updateReady(w); });
      if (reg.waiting && navigator.serviceWorker.controller) APP.updateReady(reg.waiting);
      reg.addEventListener('updatefound', () => watch(reg.installing));
      setInterval(() => reg.update().catch(() => {}), 30 * 60e3); // look for a new version every half hour
    }).catch(() => {});
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (APP.updating && !reloading) { reloading = true; location.reload(); } });
  }
  OPS_A['apply-update'] = async () => { APP.updating = true; if (APP.waiting) APP.waiting.postMessage('activate-now'); else location.reload(); };
  OPS_A['reload-app'] = async () => location.reload();
  OPS_A['install-app'] = async () => {
    if (APP.installEvent) { APP.installEvent.prompt(); const c = await APP.installEvent.userChoice.catch(() => null); if (c?.outcome === 'accepted') APP.installEvent = null; APP.showInstall(); return; }
    modal('Install Azeli PMS', `<div class="form"><p>On iPhone or iPad, in <b>Safari</b>:</p><ol class="steps"><li>Tap the <b>Share</b> button (the square with an arrow).</li><li>Choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Azeli PMS opens from the home screen like any other app.</li></ol>
      <p class="small muted">On Android (Chrome) and on computers (Chrome or Edge), use <b>Install app</b> in the browser menu.</p></div>`);
  };
  OPS_A.feedback = async () => {
    modal('Report a problem or an idea', `<form class="form" data-form="ops-modal">
      <p class="small">Azeli PMS is in <b>beta</b>. Tell us what went wrong, what is confusing, or what would help. It goes to the hotel's administrator${APP.version ? '' : ''} and to the Azeli team.</p>
      <label>What is it?<select name="kind">${opts([['problem', 'Something is not working'], ['idea', 'An idea or something missing'], ['question', 'A question']], 'problem')}</select></label>
      <label>Tell us more<textarea name="message" rows="5" maxlength="4000" required placeholder="What were you doing, what did you expect, what happened instead?"></textarea></label>
      <p class="small muted">We add the page you are on (${esc(location.hash || '#dashboard')}) and the app version. No guest details are sent unless you type them.</p>
      <div class="actions"><button class="btn btn-gold">Send</button></div></form>`,
    async (v) => { await POST('/feedback', { kind: v.kind, message: v.message, page: location.hash }); return 'Thank you. Your report has been sent.'; });
  };

  /* ---------- go-live checklist ---------- */
  VIEWS.golive = async () => {
    const g = await GET('/system/golive');
    const groups = [...new Set(g.items.map((i) => i.group))];
    const pct = Math.round((g.required_done / g.required_total) * 100);
    return `<div class="page-head"><div><h1 class="page">Go-live checklist</h1><p class="sub">What this hotel needs before real guests are entered, and the paid services to switch on when you are ready.</p></div></div>
      <div class="card"><div class="golive-bar"><div><b>${g.required_done} of ${g.required_total}</b> essentials done</div><progress max="100" value="${pct}" aria-label="Essentials done">${pct}%</progress></div>
      <p class="small muted">${g.required_done === g.required_total ? 'Ready for real guests. Paid services can be switched on one at a time.' : 'Work down the list; each line links to the page where it is done.'}</p></div>
      ${groups.map((grp) => `<div class="card mt"><h2 class="sec">${esc(grp)}</h2><ul class="checklist">${g.items.filter((i) => i.group === grp).map((i) => `<li class="${i.done ? 'done' : i.required ? 'todo' : 'opt'}">
        <span class="tick" aria-hidden="true">${i.done ? '✓' : i.required ? '!' : '○'}</span><div><b>${esc(i.title)}</b>${i.required ? '' : ' <span class="pill">optional</span>'}<br><span class="small muted">${esc(i.detail || '')}</span>${i.paid ? `<br><span class="small">Cost: ${esc(i.paid)}</span>` : ''}</div>
        ${i.link && !i.done ? `<a class="btn btn-sm btn-ghost" href="${esc(i.link)}">Open</a>` : ''}</li>`).join('')}</ul></div>`).join('')}`;
  };

  /* ---------- system health & feedback ---------- */
  const STATE = { live: ['Live', 'ok'], test: ['Test / practice', 'warn'], off: ['Off', ''] };
  const bytes = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
  VIEWS.health = async () => {
    const [h, fb] = await Promise.all([GET('/system/health'), GET(`/feedback?status=${ui.fbFilter || 'open'}`)]);
    ui.fbList = fb;
    const up = h.uptime_s > 86400 ? `${Math.floor(h.uptime_s / 86400)} days` : `${Math.floor(h.uptime_s / 3600)} h ${Math.floor((h.uptime_s % 3600) / 60)} min`;
    return `<div class="page-head"><div><h1 class="page">System health &amp; feedback</h1><p class="sub">Version ${esc(h.version.label)} (beta) · running ${up} · ${esc(h.public_url || 'no public address set')}</p></div><button class="btn btn-ghost" data-action="refresh-view">Refresh</button></div>
      <div class="kpis">
        <div class="kpi"><span>Night audit</span><b>${h.night_audit.last ? fdate(h.night_audit.last) : 'never'}</b><small>${h.night_audit.days_behind > 1 ? `${h.night_audit.days_behind} days behind` : 'up to date'}</small></div>
        <div class="kpi"><span>Last backup</span><b>${h.backup ? pill(h.backup.status, h.backup.status === 'ok' ? 'ok' : 'bad') : 'none'}</b><small>${h.backup?.finished_at ? ftime(h.backup.finished_at) : ''}${h.backup?.size_bytes ? ' · ' + bytes(h.backup.size_bytes) : ''}</small></div>
        <div class="kpi"><span>Errors (24 h)</span><b>${h.errors_24h}</b><small>${h.errors.length} kinds kept</small></div>
        <div class="kpi"><span>Feedback open</span><b>${h.feedback.open}</b><small>${h.feedback.new} new</small></div>
        <div class="kpi"><span>Database</span><b>${bytes(h.database.bytes)}</b><small>${h.users.active} staff · ${h.users.week} signed in this week</small></div>
      </div>
      <div class="card mt"><h2 class="sec">Connected services</h2>${table(['Service', 'Status', 'Details', 'Paid'], h.integrations.map((i) => `<tr><td>${esc(i.name)}</td><td>${pill(...(STATE[i.state] || [i.state]))}</td><td class="small">${esc(i.note)}</td><td class="small">${i.paid ? 'yes' : 'free'}</td></tr>`))}
        ${h.email.failed || h.email.queued > 20 ? `<p class="err small">Email: ${h.email.queued} waiting, ${h.email.failed} failed.</p>` : ''}${h.ari.pending > 50 ? `<p class="err small">${h.ari.pending} availability updates waiting to go to the channels.</p>` : ''}
        ${h.channel_errors.map((c) => `<p class="err small">${esc(c.name)}: ${esc(c.last_error)}</p>`).join('')}</div>
      <div class="card mt"><div class="row between"><h2 class="sec">Feedback from staff</h2><div class="wa-filters">${[['open', 'Open'], ['done', 'Done'], ['all', 'All']].map(([k, l]) => `<button type="button" class="${k === (ui.fbFilter || 'open') ? 'on' : ''}" data-action="fb-filter" data-f="${k}">${l}</button>`).join('')}</div></div>
        ${table(['When', 'From', 'Kind', 'Message', 'Page', 'Status', ''], fb.map((f) => `<tr><td class="nowrap small">${ftime(f.created_at)}</td><td>${esc(f.full_name || '')}<br><span class="small muted">${esc(ROLE[f.role] || f.role || '')}</span></td>
          <td>${pill(f.kind, f.kind === 'problem' ? 'bad' : f.kind === 'idea' ? 'ok' : '')}</td><td class="pre-wrap">${esc(f.message)}${f.reply ? `<br><span class="small muted">Reply: ${esc(f.reply)}</span>` : ''}</td><td class="small mono">${esc(f.page || '')}</td>
          <td>${pill(f.status, f.status === 'new' ? 'warn' : f.status === 'done' ? 'ok' : '')}</td><td class="right nowrap">${f.status !== 'done' ? `<button class="btn btn-sm" data-action="fb-done" data-id="${f.id}">Done</button>` : ''}${f.status === 'new' ? ` <button class="btn btn-sm btn-ghost" data-action="fb-seen" data-id="${f.id}">Seen</button>` : ''}</td></tr>`), 'No feedback here.')}</div>
      <div class="card mt"><div class="row between"><h2 class="sec">Errors</h2>${h.errors.length ? '<button class="btn btn-sm btn-ghost" data-action="errors-clear">Clear the list</button>' : ''}</div>
        <p class="small muted">Errors seen by the app on someone's screen or by the server, each kept once with a count. Send the list to Azeli support if something keeps failing.</p>
        ${table(['Last seen', 'Where', 'Error', 'Page', '#Times', 'Version'], h.errors.map((e) => `<tr><td class="nowrap small">${ftime(e.last_at)}</td><td>${pill(e.kind === 'server' ? 'Server' : 'Screen', e.kind === 'server' ? 'bad' : 'warn')}</td><td class="small">${esc(e.message)}${e.source ? `<br><span class="muted mono">${esc(e.source)}</span>` : ''}</td><td class="small mono">${esc(e.page || '')}</td><td class="num">${e.count}</td><td class="small mono">${esc(e.version || '')}</td></tr>`), 'No errors recorded.')}</div>`;
  };
  OPS_A['fb-filter'] = async (d) => { ui.fbFilter = d.f; render(); };
  OPS_A['fb-done'] = async (d) => {
    modal('Mark as done', `<form class="form" data-form="ops-modal"><label>Reply or what was done (optional)<textarea name="reply" rows="3" maxlength="2000"></textarea></label><div class="actions"><button class="btn btn-gold">Mark done</button></div></form>`,
      async (v) => { await PUT(`/feedback/${d.id}`, { status: 'done', reply: v.reply }); return 'Marked as done.'; });
  };
  OPS_A['fb-seen'] = async (d) => { await PUT(`/feedback/${d.id}`, { status: 'seen' }); render(); };
  OPS_A['errors-clear'] = async () => { if (!confirm('Clear the error list?')) return; await POST('/system/errors/clear', {}); render(); };

  /* ================= Phase 20: hotel network only ================= */
  async function fillNetwork() {
    const n = await GET('/settings/network').catch(() => null); const el = $('#network-card'); if (!n || !el) return;
    ui.net = n;
    el.innerHTML = `<h2 class="sec">Hotel network only</h2>
      <p class="small">When this is on, staff can only use Azeli PMS from the hotel's own internet (the hotel Wi-Fi and office network). The roles ticked below, and anyone you exempt on their staff account, can still sign in from anywhere.</p>
      <p class="small">You are connecting from <b class="mono">${esc(n.your_address)}</b> ${n.on_allowed ? pill('a hotel network', 'ok') : pill('not on the list', 'warn')}</p>
      <form class="form" data-form="ops-network">
        <label class="row"><input type="checkbox" name="network_lock" value="1" ${n.network_lock ? 'checked' : ''}> Only allow staff on the hotel network</label>
        <label>Hotel network addresses (one per line; an address like 41.210.140.17 or a range like 41.210.140.0/28)<textarea name="allowed_networks" rows="3" class="mono">${esc((n.allowed_networks || []).join('\n'))}</textarea></label>
        <div class="row"><button type="button" class="btn btn-sm btn-ghost" data-action="net-add-mine">Add this network (${esc(n.your_address)})</button></div>
        <p class="small muted">Do this while connected to the hotel Wi-Fi. Ask the internet provider for a <b>fixed (static) address</b>; if it changes, staff are locked out until the new address is added here by someone exempt.</p>
        <div><b class="small">Can sign in from anywhere</b><div class="chips-row">${Object.entries(ROLE).map(([k, l]) => `<label class="row small"><input type="checkbox" name="x_${k}" value="1" ${(n.network_exempt_roles || []).includes(k) || k === 'admin' ? 'checked' : ''} ${k === 'admin' ? 'disabled' : ''}> ${esc(l)}</label>`).join('')}</div></div>
        ${n.exempt_people.length ? `<p class="small">Also exempt (on their staff account): ${n.exempt_people.map((u) => esc(u.full_name)).join(', ')}</p>` : ''}
        <div class="actions"><button class="btn btn-gold">Save</button></div></form>`;
  }
  OPS_A['net-add-mine'] = async () => { const t = $('form[data-form=ops-network] textarea[name=allowed_networks]'); if (!t || !ui.net) return; const list = t.value.split(/\s+/).filter(Boolean); if (!list.includes(ui.net.your_address)) list.push(ui.net.your_address); t.value = list.join('\n'); };
  OPS_FORMS['ops-network'] = async (v) => {
    const roles = Object.keys(v).filter((k) => k.startsWith('x_')).map((k) => k.slice(2));
    if (!roles.includes('admin')) roles.push('admin');
    if (v.network_lock && !confirm('Staff not on the hotel network will be signed out on their next click. Continue?')) return;
    await PUT('/settings/network', { network_lock: !!v.network_lock, allowed_networks: v.allowed_networks.split(/\s+/).filter(Boolean), network_exempt_roles: roles });
    toast(v.network_lock ? 'Saved. Staff can now only use the system on the hotel network.' : 'Saved.'); fillNetwork();
  };

  /* ================= Phase 20: printing (80 mm slips) ================= */
  function printSlip(html) {
    let el = $('#print-slip'); if (!el) { el = document.createElement('div'); el.id = 'print-slip'; document.body.appendChild(el); }
    el.innerHTML = html;
    document.body.classList.add('printing-slip');
    const done = () => { document.body.classList.remove('printing-slip'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 2000);
  }
  const slipDate = (t) => new Date(t || Date.now()).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const slipHead = (title, copy) => `<div class="slip-h"><b>${esc(SETTINGS.legal_name || SETTINGS.property_name)}</b>${SETTINGS.address ? `<br>${esc(SETTINGS.address)}` : ''}${SETTINGS.contact_phone ? `<br>Tel ${esc(SETTINGS.contact_phone)}` : ''}${SETTINGS.tin ? `<br>TIN ${esc(SETTINGS.tin)}` : ''}</div>
    <div class="slip-title">${esc(title)}${copy ? ' · COPY' : ''}</div>`;
  const slipWho = (c) => c.table_name ? `Table ${esc(c.table_name)}` : c.room_number ? `Room ${esc(c.room_number)} · ${esc(c.last_name || '')}` : esc(c.guest_name || 'Walk-in');
  function billSlip(d, kind, copy) {
    const c = d.check, live = d.lines.filter((l) => l.status !== 'voided');
    return `${slipHead(kind === 'receipt' ? 'RECEIPT' : 'BILL', copy)}
      <div class="slip-meta"><span>${esc(c.outlet_name)} · ${esc(c.code)}</span><span>${slipWho(c)} · ${c.covers} pax</span><span>${c.waiter_name ? 'Served by ' + esc(c.waiter_name) : ''}</span><span>${slipDate(kind === 'receipt' ? c.settled_at : null)}</span></div>
      <table class="slip-lines">${live.map((l) => `<tr><td>${l.qty}</td><td>${esc(l.name)}${l.option ? ` (${esc(l.option)})` : ''}</td><td>${num(l.unit_price * l.qty)}</td></tr>`).join('')}</table>
      <div class="slip-tot">${d.discount ? `<div><span>Subtotal</span><span>${num(d.gross)}</span></div><div><span>Discount</span><span>-${num(d.discount)}</span></div>` : ''}
        <div class="big"><span>TOTAL UGX</span><span>${num(d.total)}</span></div><div class="small"><span>VAT included</span><span>${num(d.vat)}</span></div></div>
      ${kind === 'receipt' ? `<div class="slip-pay">${c.settle_kind !== 'sale' ? `<div><b>${c.settle_kind === 'complimentary' ? 'COMPLIMENTARY' : 'HOUSE USE'}</b></div>` : d.payments.map((p) => `<div><span>${PMETHOD[p.method]}${p.room_number ? ' ' + esc(p.room_number) : ''}${p.reference ? ' · ' + esc(p.reference) : ''}</span><span>${num(p.amount)}</span></div>`).join('')}
        <div class="small">Cashier: ${esc(c.settled_by_name || '')}</div></div>${c.reservation_id && d.payments.some((p) => p.method === 'room') ? '<div class="slip-sign">Guest signature ______________________</div>' : ''}`
        : '<div class="slip-note">This is not a receipt. Please pay the cashier.</div>'}
      <div class="slip-foot">${esc(c.receipt_footer || 'Thank you!')}</div>`;
  }
  function kotSlip(t, copy) {
    const station = t.station === 'bar' ? 'BAR' : 'KITCHEN';
    const byCourse = {};
    for (const i of t.items) (byCourse[i.course || 1] = byCourse[i.course || 1] || []).push(i);
    return `<div class="slip-title kot">${station} ORDER${copy ? ' · COPY' : ''}</div>
      <div class="kot-who">${t.table_name ? 'TABLE ' + esc(t.table_name) : t.room_number ? 'ROOM ' + esc(t.room_number) : 'WALK-IN'}</div>
      <div class="slip-meta"><span>${esc(t.code)} · ${esc(t.outlet_name)} · ${t.covers || ''} pax</span><span>${esc(t.waiter_name || '')}</span><span>${slipDate(t.created_at)}</span></div>
      ${Object.entries(byCourse).map(([crs, items]) => `${Object.keys(byCourse).length > 1 || Number(crs) > 1 ? `<div class="kot-course">${COURSE[crs] || 'Course ' + crs}</div>` : ''}
        <ul class="kot-items">${items.map((i) => `<li class="${i.voided ? 'void' : ''}"><b>${i.qty} ×</b> ${esc(i.name)}${i.option ? `<div class="kot-opt">${esc(i.option)}</div>` : ''}${i.note ? `<div class="kot-note">** ${esc(i.note)} **</div>` : ''}${i.voided ? ' <b>VOID</b>' : ''}</li>`).join('')}</ul>`).join('')}`;
  }
  async function printKot(t) { const r = await POST('/pos/prints', { ticket_id: t.id, kind: 'kot' }); printSlip(kotSlip(t, r.copy)); }
  OPS_A['print-bill'] = async (d) => { const c = await GET(`/pos/checks/${d.id}`); const r = await POST('/pos/prints', { check_id: Number(d.id), kind: d.kind }); printSlip(billSlip(c, d.kind, r.copy)); if (r.copy) toast(`Printed as COPY (print ${r.n}).`); };
  OPS_A['print-kot'] = async (d) => { const t = (ui.tickets || []).find((x) => x.id === Number(d.id)); if (t) await printKot(t); };

  /* ================= Phase 20: the bill screen ================= */
  const COURSE = { 1: 'Starters & drinks', 2: 'Mains', 3: 'Desserts', 4: 'Later' };
  const KIND_L = { restaurant: 'Restaurant', bar: 'Bar', room_service: 'Room service', spa: 'Spa', health_club: 'Health club', pool_bar: 'Pool bar', other: 'Other' };
  VIEWS.check = async (id) => {
    const [d, setup] = await Promise.all([GET(`/pos/checks/${id}`), posSetup()]);
    ui.checkData = d;
    const c = d.check, open = c.status === 'open';
    const cats = setup.categories.filter((x) => x.active && (!x.outlet_ids?.length || x.outlet_ids.includes(c.outlet_id)));
    const cat = cats.find((x) => x.id === ui.posCat) || cats[0];
    const items = setup.items.filter((i) => i.active && i.category_id === cat?.id);
    const pending = d.lines.filter((l) => l.status === 'pending' && !l.held).length, held = d.lines.filter((l) => l.status === 'pending' && l.held);
    const course = ui.posCourse || 1, hold = !!ui.posHold;
    const lineRow = (l) => `<div class="cart-line ${l.status === 'voided' ? 'void-line' : ''} ${l.held ? 'held-line' : ''}"><span>${esc(l.name)}${l.option ? ` <span class="pill">${esc(l.option)}</span>` : ''}${l.happy ? ' <span class="pill ok">happy hour</span>' : ''}${l.note ? `<br><small class="muted">${esc(l.note)}</small>` : ''}
        <br><small class="muted">${l.station === 'none' ? (l.status === 'pending' ? 'not yet added' : 'added') : { pending: l.held ? `waiting · ${COURSE[l.course] || ''}` : 'not sent', sent: l.station === 'bar' ? 'sent to bar' : 'sent to kitchen', voided: 'void: ' + esc(l.void_reason || '') }[l.status]}</small></span>
      ${open && l.status === 'pending' ? `<span class="qty">${l.station !== 'none' ? `<button class="link small" data-action="line-hold" data-id="${l.id}" data-hold="${l.held ? 0 : 1}">${l.held ? 'release' : 'hold'}</button> ` : ''}<button class="link small" data-action="line-note" data-id="${l.id}" data-note="${esc(l.note || '')}">note</button> <button data-action="line-qty" data-id="${l.id}" data-qty="${l.qty - 1}" aria-label="Less">−</button>${l.qty}<button data-action="line-qty" data-id="${l.id}" data-qty="${l.qty + 1}" aria-label="More">+</button></span>`
        : `<span class="qty">${l.qty}${open && l.status === 'sent' && CAN['pos.void'] ? ` <button class="link small" data-action="line-void" data-id="${l.id}">void</button>` : ''}</span>`}
      <b>${num(l.unit_price * l.qty)}</b></div>`;
    const kindL = c.settle_kind === 'complimentary' ? pill('Complimentary', 'info') : c.settle_kind === 'house_use' ? pill('House use', 'info') : '';
    return `<div class="page-head"><div><p class="sub"><a href="#pos">← Floor</a>${c.parent_code ? ` · split from <a href="#check/${c.parent_id}">${esc(c.parent_code)}</a>` : ''}</p><h1 class="page">${slipWho(c)}</h1>
        <p class="sub">${esc(c.code)} · ${esc(c.outlet_name)} · ${c.covers} guest(s) · waiter ${esc(c.waiter_name || '—')}${open ? ` <button class="link small" data-action="check-waiter" data-id="${c.id}">change</button>` : ''} · ${open ? 'open ' + since(c.opened_at) : statusPillPos(c.status) + ' ' + kindL}</p></div>
        ${open ? `<div class="row">${c.table_id ? `<button class="btn btn-ghost" data-action="move-check" data-id="${c.id}">Move table</button>` : ''}<button class="btn btn-ghost" data-action="check-split" data-id="${c.id}">Split bill</button><button class="btn btn-ghost" data-action="check-merge" data-id="${c.id}">Merge</button>
          <button class="btn btn-ghost" data-action="check-discount" data-id="${c.id}">Discount</button><button class="btn btn-ghost" data-action="print-bill" data-id="${c.id}" data-kind="bill">Print bill${c.bill_prints ? ` (${c.bill_prints})` : ''}</button><button class="btn btn-ghost" data-action="void-check" data-id="${c.id}">Void</button></div>` : ''}</div>
      ${d.splits.length ? `<p class="note">Split bills: ${d.splits.map((x) => `<a href="#check/${x.id}">${esc(x.code)}</a> ${statusPillPos(x.status)}`).join(' · ')}</p>` : ''}
      <div class="pos">
        <div>${open ? `<div class="pos-course"><span class="small muted">Adding to</span>${[1, 2, 3].map((n) => `<button type="button" class="${course === n ? 'on' : ''}" data-action="pos-course" data-n="${n}">${COURSE[n]}</button>`).join('')}
            <label class="row small hold-tog"><input type="checkbox" data-change="pos-hold" ${hold ? 'checked' : ''}> Hold until fired</label></div>
          <div class="tabs">${cats.map((x) => `<button class="${x.id === cat?.id ? 'on' : ''}" data-action="pos-cat" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>
          <div class="items">${items.map((i) => `<button class="item" data-action="add-item2" data-check="${c.id}" data-id="${i.id}"><b>${esc(i.name)}</b><span>${num(i.price)}${i.happy_price != null ? `<small class="happy"> HH ${num(i.happy_price)}</small>` : ''}</span>${i.options?.length ? '<small class="muted">choose…</small>' : ''}${i.duration_min ? `<small class="muted">${i.duration_min} min</small>` : ''}</button>`).join('') || '<p class="muted">No items in this category.</p>'}</div>
          <p class="small muted mt">Pick the course, then tap items. Tick “Hold” for mains you will fire later. Tap “note” on a line for the kitchen (e.g. no onions).</p>`
          : `<div class="card">${c.settle_kind !== 'sale' ? `<p><b>${c.settle_kind === 'complimentary' ? 'Complimentary' : 'House use'}</b>: ${esc(c.settle_reason || '')} (approved by ${esc(c.settled_by_name || '')})</p>` : table(['Paid by', 'Reference', '#Amount'], d.payments.map((p) => `<tr><td>${PMETHOD[p.method]}${p.room_number ? ' · room ' + esc(p.room_number) : ''}</td><td>${esc(p.reference || '')}</td><td class="num">${num(p.amount)}</td></tr>`), 'No payments.')}</div>`}</div>
        <div class="card cart"><h2 class="sec">Bill ${esc(c.code)}</h2>
          ${d.lines.length ? d.lines.map(lineRow).join('') : '<p class="empty">Tap items to add them.</p>'}
          ${d.discount ? `<div class="cart-sub"><span>Items</span><span>${ugx(d.gross)}</span></div><div class="cart-sub"><span>Discount${c.discount_reason ? ` (${esc(c.discount_reason)})` : ''}</span><span>−${ugx(d.discount)}</span></div>` : ''}
          <div class="cart-total"><span>Total</span><span>${ugx(d.total)}</span></div><p class="small muted right">VAT included ${ugx(d.vat)}</p>
          ${open ? `<div class="pay-btns"><button class="btn" data-action="send-check" data-id="${c.id}" ${pending ? '' : 'disabled'}>Send ${pending ? `(${pending})` : ''}</button>
            ${held.length ? `<button class="btn" data-action="fire-check" data-id="${c.id}">Fire held (${held.length})</button>` : ''}
            <button class="btn btn-gold" data-action="pay-check" data-id="${c.id}" data-total="${d.total}" data-res="${c.reservation_id || ''}" ${d.total ? '' : 'disabled'}>Pay</button></div>
            ${CAN['pos.void'] ? `<p class="small right mt"><button class="link small" data-action="check-comp" data-id="${c.id}">Complimentary / house use…</button></p>` : ''}`
          : `<div class="row"><button class="btn btn-gold" data-action="print-bill" data-id="${c.id}" data-kind="receipt">${c.receipt_prints ? `Reprint receipt (COPY)` : 'Print receipt'}</button></div>`}
        </div></div>`;
  };
  OPS_A['pos-course'] = (d) => { ui.posCourse = Number(d.n); render(); };
  OPS_A['pos-hold'] = (_d, e) => { ui.posHold = !!e.target.checked; };
  OPS_A['add-item2'] = async (d, e) => {
    const setup = await posSetup(); const item = setup.items.find((i) => i.id === Number(d.id)); if (!item) return;
    const add = async (option, note) => { const r = await POST(`/pos/checks/${d.check}/lines`, { item_id: item.id, qty: 1, option, note, course: ui.posCourse || item.course || 1, hold: !!ui.posHold }); if (r.happy) toast(`${item.name} at the happy-hour price.`); render(); };
    if (item.options?.length) {
      modal(item.name, `<form class="form" data-form="ops-modal"><p class="small">Choose one:</p><div class="opt-grid">${item.options.map((o, i) => `<label class="opt"><input type="radio" name="option" value="${esc(o)}" ${i === 0 ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>
        <label>Note for the kitchen / bar (optional)<input name="note" maxlength="200"></label><div class="actions"><button class="btn btn-gold">Add</button></div></form>`, async (v) => { await add(v.option, v.note); return null; });
      return;
    }
    let note = null;
    if (e.shiftKey) { note = prompt('Note for the kitchen/bar (e.g. no onions):'); if (note === null) return; }
    await add(undefined, note);
  };
  OPS_A['line-hold'] = async (d) => { await POST(`/pos/lines/${d.id}/hold`, { hold: d.hold === '1' }); render(); };
  OPS_A['fire-check'] = async (d) => { const r = await POST(`/pos/checks/${d.id}/fire`, {}); toast(`Fired to ${r.tickets.map((t) => t.station).join(' and ') || 'the stations'}.`); render(); };
  OPS_A['check-discount'] = async (d) => {
    const c = ui.checkData?.check;
    modal('Discount the bill', `<form class="form" data-form="ops-modal"><p class="small">Items total ${ugx(ui.checkData?.gross || 0)}. Up to ${c?.discount_limit_pct ?? 10}% you can give yourself; more needs a manager.</p>
      <div class="two"><label>Percent<input name="pct" type="number" min="0" max="99" step="0.5" placeholder="e.g. 10"></label><label>or amount (UGX)<input name="amount" type="number" min="0" step="1"></label></div>
      <label>Reason *<input name="reason" maxlength="200" placeholder="e.g. Loyal guest, complaint about wait" value="${esc(c?.discount_reason || '')}"></label>
      <div class="actions">${c?.discount_amount ? '<button type="button" class="btn btn-ghost" data-action="check-discount-remove">Remove discount</button>' : ''}<button class="btn btn-gold">Apply</button></div></form>`,
    async (v) => { await POST(`/pos/checks/${d.id}/discount`, v.pct ? { pct: Number(v.pct), reason: v.reason } : { amount: Number(v.amount || 0), reason: v.reason }); return 'Discount applied.'; });
  };
  OPS_A['check-discount-remove'] = async () => { const c = ui.checkData.check; await POST(`/pos/checks/${c.id}/discount`, { amount: 0 }); closeModal(); render(); };
  OPS_A['check-split'] = async (d) => {
    const lines = (ui.checkData?.lines || []).filter((l) => l.status !== 'voided');
    modal('Split the bill', `<form class="form" data-form="ops-modal"><p class="small">Tick the items that go on the new bill (e.g. what one guest had). The new bill stays on the same table.</p>
      <div class="split-list">${lines.map((l) => `<label class="row"><input type="checkbox" name="l_${l.id}" value="1"> ${l.qty} × ${esc(l.name)}${l.option ? ` (${esc(l.option)})` : ''} <span class="muted">${num(l.unit_price * l.qty)}</span></label>`).join('')}</div>
      <div class="actions"><button class="btn btn-gold">Move to a new bill</button></div></form>`,
    async (v) => { const ids = Object.keys(v).filter((k) => k.startsWith('l_')).map((k) => Number(k.slice(2))); const n = await POST(`/pos/checks/${d.id}/split`, { line_ids: ids }); location.hash = `#check/${n.id}`; return `New bill ${n.code}.`; });
  };
  OPS_A['check-merge'] = async (d) => {
    const c = ui.checkData.check; const floor = await GET(`/pos/floor?outlet_id=${c.outlet_id}`);
    const others = [...floor.tables.filter((t) => t.check_id && t.check_id !== c.id).map((t) => [t.check_id, `Table ${t.name} · ${t.code} · ${num(t.total)}`]), ...floor.other.filter((o) => o.check_id !== c.id).map((o) => [o.check_id, `${o.code} · ${o.table_name ? 'table ' + o.table_name : o.room_number ? 'room ' + o.room_number : 'walk-in'} · ${num(o.total)}`])];
    modal('Merge another bill into this one', `<form class="form" data-form="ops-modal"><label>Bill to bring here<select name="from_id">${opts(others)}</select></label>${others.length ? '' : '<p class="note">No other open bills in this outlet.</p>'}<div class="actions"><button class="btn btn-gold" ${others.length ? '' : 'disabled'}>Merge</button></div></form>`,
      async (v) => { await POST(`/pos/checks/${d.id}/merge`, { from_id: Number(v.from_id) }); return 'Bills merged.'; });
  };
  OPS_A['check-waiter'] = async (d) => {
    const staff = await GET('/pos/staff');
    modal('Waiter for this bill', `<form class="form" data-form="ops-modal"><label>Waiter<select name="waiter_id">${opts(staff.map((u) => [u.id, u.full_name]), ui.checkData?.check?.waiter_id)}</select></label><div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
      async (v) => { await POST(`/pos/checks/${d.id}/waiter`, { waiter_id: Number(v.waiter_id) }); return null; });
  };
  OPS_A['check-comp'] = async (d) => {
    modal('Close without payment', `<form class="form" data-form="ops-modal"><p class="small">No money is taken and no sale is recorded; the stock and its cost are still booked. Both appear in the complimentary and house use reports.</p>
      <label>Type<select name="kind">${opts([['complimentary', 'Complimentary: on the house for a guest'], ['house_use', 'House use: staff meal, tasting, owner']])}</select></label>
      <label>Reason *<input name="reason" required maxlength="300"></label><div class="actions"><button class="btn btn-gold">Close bill</button></div></form>`,
    async (v) => { await POST(`/pos/checks/${d.id}/settle`, { kind: v.kind, reason: v.reason }); return 'Bill closed.'; });
  };
  // opening a bill: waiter and number of guests
  OPS_A['new-check'] = async (d) => {
    const staff = await GET('/pos/staff').catch(() => []);
    modal(`Open ${d.name}`, `<form class="form" data-form="ops-modal"><div class="two"><label>Number of guests<input name="covers" type="number" min="1" value="2" required></label><label>Waiter<select name="waiter_id">${opts(staff.map((u) => [u.id, u.full_name]), ME.id)}</select></label></div><div class="actions"><button class="btn btn-gold">Open bill</button></div></form>`,
      async (v) => { const c = await POST('/pos/checks', { outlet_id: ui.posOutlet || undefined, table_id: Number(d.table), covers: Number(v.covers), waiter_id: Number(v.waiter_id) }); location.hash = `#check/${c.id}`; return null; });
  };
  OPS_A['quick-check'] = async () => {
    modal('Bill without a table', `<form class="form" data-form="ops-modal"><label>Name on the bill (optional)<input name="guest_name" maxlength="80" placeholder="e.g. takeaway for Sarah, spa client"></label><div class="actions"><button class="btn btn-gold">Open bill</button></div></form>`,
      async (v) => { const c = await POST('/pos/checks', { outlet_id: ui.posOutlet || undefined, covers: 1, guest_name: v.guest_name }); location.hash = `#check/${c.id}`; return null; });
  };

  /* ================= Phase 20: kitchen & bar screen ================= */
  const autoKey = (st) => `azeli-autoprint-${st}`;
  const getAuto = (st) => { try { return localStorage.getItem(autoKey(st)) === '1'; } catch { return false; } };
  VIEWS.kitchen = async () => {
    const station = cur('station', 'kitchen');
    const list = await GET(`/pos/tickets?station=${station}`);
    ui.tickets = list;
    const now = Date.now(), mins = (t) => Math.floor((now - new Date(t).getTime()) / 60000);
    const allDay = {};
    for (const t of list.filter((x) => x.status === 'new')) for (const i of t.items.filter((x) => !x.voided)) allDay[i.name + (i.option ? ` (${i.option})` : '')] = (allDay[i.name + (i.option ? ` (${i.option})` : '')] || 0) + i.qty;
    const auto = getAuto(station);
    // print new tickets automatically on this screen's printer, once each
    if (auto) { const next = list.find((t) => t.status === 'new' && !t.prints && !(ui.kotPrinted || new Set()).has(t.id)); if (next) { (ui.kotPrinted = ui.kotPrinted || new Set()).add(next.id); setTimeout(() => printKot(next).catch(() => {}), 300); } }
    return `<div class="page-head"><div><h1 class="page">${station === 'bar' ? 'Bar' : 'Kitchen'} orders</h1><p class="sub">Refreshes every 15 seconds. Oldest first. Amber after 15 minutes, red after 25.</p></div>
        <label class="row small"><input type="checkbox" data-change="kot-auto" data-station="${station}" ${auto ? 'checked' : ''}> Print new orders automatically on this screen</label></div>
      ${tabs('station', [['kitchen', 'Kitchen'], ['bar', 'Bar']], 'kitchen')}
      ${Object.keys(allDay).length ? `<div class="card allday"><b>To make now:</b> ${Object.entries(allDay).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<span class="pill">${q} × ${esc(n)}</span>`).join(' ')}</div>` : ''}
      <div class="tickets">${list.map((t) => { const m = mins(t.created_at); const age = t.status === 'new' ? (m >= 25 ? 'late' : m >= 15 ? 'warn' : '') : ''; return `<div class="card ticket t-${t.status} ${age ? 'age-' + age : ''}">
        <div class="row between"><b class="tk-who">${t.table_name ? 'Table ' + esc(t.table_name) : t.room_number ? 'Room ' + esc(t.room_number) : 'Walk-in'}</b><span class="tk-min">${t.status === 'new' ? `${m} min` : t.status}</span></div>
        <p class="small muted mt0">${esc(t.code)} · ${esc(t.outlet_name)} · ${esc(t.waiter_name || '')}${t.covers ? ` · ${t.covers} pax` : ''}${t.course > 1 ? ` · <b>${COURSE[t.course]}</b>` : ''}</p>
        <ul class="ticket-items">${t.items.map((i) => `<li class="${i.voided ? 'void-line' : ''}"><b>${i.qty}×</b> ${esc(i.name)}${i.option ? ` <span class="pill">${esc(i.option)}</span>` : ''}${i.note ? `<br><em>${esc(i.note)}</em>` : ''}${i.voided ? ' <span class="pill bad">VOID</span>' : ''}</li>`).join('')}</ul>
        <div class="row">${t.status === 'new' ? `<button class="btn btn-gold" data-action="ticket" data-id="${t.id}" data-status="ready">Ready</button>` : t.status === 'ready' ? `<button class="btn" data-action="ticket" data-id="${t.id}" data-status="served">Served</button>` : '<span class="pill ok">Served</span>'}
          <button class="btn btn-ghost btn-sm" data-action="print-kot" data-id="${t.id}">${t.prints ? 'Reprint' : 'Print'}</button></div></div>`; }).join('') || '<div class="card"><p class="empty">No orders right now.</p></div>'}</div>`;
  };
  OPS_A['kot-auto'] = (d, e) => { try { localStorage.setItem(autoKey(d.station), e.target.checked ? '1' : '0'); } catch { /* private window */ } toast(e.target.checked ? 'New orders will print on this screen. For printing without the print window, see the printing guide.' : 'Automatic printing off.'); };

  /* ================= Phase 20: menu set-up ================= */
  OPS_A['item-edit'] = async (d) => {
    const setup = await posSetup(true); const i = d.id ? setup.items.find((x) => String(x.id) === d.id) : null;
    modal(i ? `Edit ${i.name}` : 'New menu item', `<form class="form" data-form="ops-modal"><label>Name *<input name="name" value="${esc(i?.name || '')}" required maxlength="120"></label>
      <div class="three"><label>Category<select name="category_id">${opts(setup.categories.map((c) => [c.id, c.name]), i?.category_id)}</select></label><label>Price (UGX, VAT incl.) *<input name="price" type="number" min="0" step="1" value="${i?.price ?? ''}" required></label><label>Happy-hour price<input name="happy_price" type="number" min="0" step="1" value="${i?.happy_price ?? ''}" placeholder="none"></label></div>
      <div class="three"><label>Usually served as<select name="course">${opts(Object.entries(COURSE), String(i?.course || 1))}</select></label><label>Duration (spa, minutes)<input name="duration_min" type="number" min="1" max="600" value="${i?.duration_min ?? ''}"></label><label>&nbsp;${i ? `<span class="row"><input type="checkbox" name="active" value="1" ${i.active ? 'checked' : ''}> On sale</span>` : ''}</label></div>
      <label>Choices the waiter must pick (comma-separated)<input name="options" value="${esc((i?.options || []).join(', '))}" maxlength="400" placeholder="e.g. Rare, Medium, Well done  ·  With ice, No ice"></label>
      <div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const body = { name: v.name, category_id: Number(v.category_id), price: Number(v.price), happy_price: v.happy_price, options: v.options, duration_min: v.duration_min, course: Number(v.course), active: i ? !!v.active : true }; if (i) await PUT(`/pos/items/${i.id}`, body); else await POST('/pos/items', body); POS = null; return 'Menu saved.'; });
  };
  OPS_A['cat-edit'] = async (d) => {
    const setup = await posSetup(true); const c = d.id ? setup.categories.find((x) => String(x.id) === d.id) : null;
    modal(c ? `Edit ${c.name}` : 'New category', `<form class="form" data-form="ops-modal"><label>Name *<input name="name" value="${esc(c?.name || '')}" required></label>
      <div class="two"><label>Orders go to<select name="station">${opts([['kitchen', 'Kitchen'], ['bar', 'Bar'], ['none', 'No ticket (spa treatments, retail, day passes)']], c?.station)}</select></label><label>Display order<input name="sort" type="number" value="${c?.sort ?? 0}"></label></div>
      <div><b class="small">Sold in (none ticked = every outlet)</b><div class="chips-row">${setup.outlets.map((o) => `<label class="row small"><input type="checkbox" name="o_${o.id}" value="1" ${(c?.outlet_ids || []).includes(o.id) ? 'checked' : ''}> ${esc(o.name)}</label>`).join('')}</div></div>
      ${c ? `<label class="row"><input type="checkbox" name="active" value="1" ${c.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const body = { name: v.name, station: v.station, sort: Number(v.sort), active: c ? !!v.active : true, outlet_ids: Object.keys(v).filter((k) => k.startsWith('o_')).map((k) => Number(k.slice(2))) }; if (c) await PUT(`/pos/categories/${c.id}`, body); else await POST('/pos/categories', body); POS = null; return 'Category saved.'; });
  };
  OPS_A['outlet-edit'] = async (d) => {
    const setup = await posSetup(true); const o = d.id ? setup.outlets.find((x) => String(x.id) === d.id) : null;
    modal(o ? `Edit ${o.name}` : 'New outlet', `<form class="form" data-form="ops-modal"><div class="two"><label>Name *<input name="name" value="${esc(o?.name || '')}" required></label><label>Type<select name="kind">${opts(Object.entries(KIND_L), o?.kind || 'restaurant')}</select></label></div>
      <div class="three"><label>Happy hour from<input name="happy_from" type="time" value="${esc(String(o?.happy_from || '').slice(0, 5))}"></label><label>to<input name="happy_to" type="time" value="${esc(String(o?.happy_to || '').slice(0, 5))}"></label><label>Discount without a manager (%)<input name="discount_limit_pct" type="number" min="0" max="100" value="${o?.discount_limit_pct ?? 10}"></label></div>
      <label>Receipt footer<input name="receipt_footer" value="${esc(o?.receipt_footer || '')}" maxlength="300" placeholder="Thank you! Wi-Fi: Amaya-Guest · Follow us @amayahotel"></label>
      ${o ? `<label class="row"><input type="checkbox" name="active" value="1" ${o.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const body = { name: v.name, kind: v.kind, happy_from: v.happy_from, happy_to: v.happy_to, receipt_footer: v.receipt_footer, discount_limit_pct: Number(v.discount_limit_pct), active: o ? !!v.active : true }; if (o) await PUT(`/pos/outlets/${o.id}`, body); else await POST('/pos/outlets', body); POS = null; return 'Outlet saved.'; });
  };

  /* ================= Phase 20: spa ================= */
  const SPA_ST = { booked: ['Booked', ''], arrived: ['Arrived', 'info'], in_progress: ['In treatment', 'warn'], completed: ['Done', 'ok'], cancelled: ['Cancelled', 'bad'], no_show: ['No-show', 'bad'] };
  VIEWS.spa = async () => {
    const date = ui.spaDate || SETTINGS.business_date;
    const d = await GET(`/wellness/spa?date=${date}`); ui.spa = d;
    const t = cur('spa', 'day');
    const card = (b) => `<div class="spa-bk st-${b.status}"><div class="row between"><b>${esc(b.start || '')}${b.end ? '–' + esc(b.end) : ''}</b>${pill(...(SPA_ST[b.status] || [b.status]))}</div>
      <div>${esc(b.treatment)}</div><div class="small">${esc(b.guest_name)}${b.room_number ? ` · room ${esc(b.room_number)}` : ''}</div><div class="small muted">${esc(d.rooms.find((r) => r.id === b.spa_room_id)?.name || '')}${b.notes ? ' · ' + esc(b.notes) : ''}</div>
      ${['booked', 'arrived', 'in_progress'].includes(b.status) ? `<div class="row mt">${b.status === 'booked' ? `<button class="btn btn-sm" data-action="spa-st" data-id="${b.id}" data-st="arrived">Arrived</button>` : ''}${b.status !== 'in_progress' ? `<button class="btn btn-sm" data-action="spa-st" data-id="${b.id}" data-st="in_progress">Start</button>` : ''}
        <button class="btn btn-sm btn-gold" data-action="spa-done" data-id="${b.id}" data-res="${b.reservation_id || ''}" data-amount="${b.amount}">Done &amp; pay</button>${b.status === 'booked' ? `<button class="btn btn-sm btn-ghost" data-action="spa-st" data-id="${b.id}" data-st="no_show">No-show</button><button class="btn btn-sm btn-ghost" data-action="spa-st" data-id="${b.id}" data-st="cancelled">Cancel</button>` : ''}</div>` : b.settled_by ? `<div class="small muted">Paid: ${esc(PMETHOD[b.settled_by] || b.settled_by)} · ${num(b.amount)}</div>` : ''}</div>`;
    const ther = d.therapists.filter((x) => x.active);
    const body = t === 'setup' ? `<div class="g2"><div class="card"><div class="row between"><h2 class="sec">Therapists</h2>${CAN['amenities.manage'] ? '<button class="btn btn-sm btn-gold" data-action="spa-setup" data-list="therapists">+ Therapist</button>' : ''}</div>
        ${table(['Name', 'Skills', 'Active', ''], d.therapists.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td class="small">${esc(x.skills || '')}</td><td>${x.active ? 'Yes' : 'No'}</td><td class="right">${CAN['amenities.manage'] ? `<button class="btn btn-sm btn-ghost" data-action="spa-setup" data-list="therapists" data-id="${x.id}">Edit</button>` : ''}</td></tr>`))}</div>
      <div class="card"><div class="row between"><h2 class="sec">Treatment rooms</h2>${CAN['amenities.manage'] ? '<button class="btn btn-sm btn-gold" data-action="spa-setup" data-list="spa-rooms">+ Room</button>' : ''}</div>
        ${table(['Room', 'Beds', 'Active', ''], d.rooms.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${x.beds}</td><td>${x.active ? 'Yes' : 'No'}</td><td class="right">${CAN['amenities.manage'] ? `<button class="btn btn-sm btn-ghost" data-action="spa-setup" data-list="spa-rooms" data-id="${x.id}">Edit</button>` : ''}</td></tr>`))}
        <p class="small muted mt">Treatments and prices are set under Amenities &amp; services (category Spa, with a duration).</p></div></div>`
      : `<div class="spa-board">${[...ther, { id: null, name: 'No therapist' }].map((th) => { const list = d.bookings.filter((b) => (b.therapist_id || null) === th.id); return th.id || list.length ? `<div class="spa-col"><h3>${esc(th.name)}</h3>${list.map(card).join('') || '<p class="small muted">Free all day</p>'}</div>` : ''; }).join('')}</div>`;
    return `<div class="page-head"><div><h1 class="page">Spa</h1><p class="sub">${fdateLong(d.date)} · ${d.bookings.filter((b) => !['cancelled', 'no_show'].includes(b.status)).length} treatments</p></div>
      <div class="row"><input class="search" type="date" value="${d.date}" data-change="spa-date" aria-label="Date"><button class="btn btn-gold" data-action="spa-book">+ Book treatment</button></div></div>
      ${tabs('spa', [['day', 'Day by therapist'], ['setup', 'Therapists & rooms']], 'day')}${body}`;
  };
  OPS_A['spa-date'] = (_d, e) => { ui.spaDate = e.target.value; render(); };
  OPS_A['spa-setup'] = (d) => {
    const list = d.list, row = d.id ? (list === 'therapists' ? ui.spa.therapists : ui.spa.rooms).find((x) => String(x.id) === d.id) : null;
    modal(list === 'therapists' ? (row ? 'Edit therapist' : 'New therapist') : (row ? 'Edit treatment room' : 'New treatment room'), `<form class="form" data-form="ops-modal"><label>Name *<input name="name" value="${esc(row?.name || '')}" required maxlength="80"></label>
      ${list === 'therapists' ? `<label>Skills<input name="skills" value="${esc(row?.skills || '')}" maxlength="200" placeholder="Massage, facials, nails"></label>` : `<label>Beds (treatments at the same time)<input name="beds" type="number" min="1" max="10" value="${row?.beds ?? 1}"></label>`}
      ${row ? `<label class="row"><input type="checkbox" name="active" value="1" ${row.active ? 'checked' : ''}> Active</label>` : ''}<div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const body = { ...v, active: row ? !!v.active : true }; if (row) await PUT(`/wellness/setup/${list}/${row.id}`, body); else await POST(`/wellness/setup/${list}`, body); return 'Saved.'; });
  };
  OPS_A['spa-book'] = async () => {
    const d = ui.spa, guests = await GET(`/ops/amenity-guests?date=${d.date}`);
    modal('Book a treatment', `<form class="form" data-form="ops-modal"><div class="two"><label>Treatment *<select name="amenity_id" required>${opts(d.treatments.map((x) => [x.id, `${x.name} · ${x.duration_min || 60} min · ${num(x.price)}`]))}</select></label><label>Time *<input name="start_time" type="time" required step="900"></label></div>
      <div class="two"><label>Therapist<select name="therapist_id">${opts([['', 'Any / later'], ...d.therapists.filter((x) => x.active).map((x) => [x.id, x.name])])}</select></label><label>Treatment room<select name="spa_room_id">${opts([['', '–'], ...d.rooms.filter((x) => x.active).map((x) => [x.id, x.name])])}</select></label></div>
      <label>Hotel guest<select name="reservation_id">${opts([['', 'Not staying (walk-in)'], ...guests.map((g) => [g.id, `${g.room ? 'Room ' + g.room + ' · ' : ''}${g.guest}`])])}</select></label>
      <div class="two"><label>Name (walk-in)<input name="guest_name" maxlength="120"></label><label>Phone<input name="phone" maxlength="40"></label></div>
      <label>Notes (allergies, pressure, preferences)<input name="notes" maxlength="300"></label>${d.treatments.length ? '' : '<p class="note err">Add spa treatments under Amenities &amp; services first.</p>'}
      <div class="actions"><button class="btn btn-gold">Book</button></div></form>`,
    async (v) => { await POST('/ops/amenity-bookings', { ...v, service_date: d.date, reservation_id: v.reservation_id || undefined, therapist_id: v.therapist_id || undefined, spa_room_id: v.spa_room_id || undefined }); return 'Treatment booked.'; });
  };
  OPS_A['spa-st'] = async (d) => { if (['cancelled', 'no_show'].includes(d.st) && !confirm('Are you sure?')) return; await POST(`/ops/amenity-bookings/${d.id}/close`, { status: d.st }); render(); };
  OPS_A['spa-done'] = (d) => modal(`Treatment done · ${ugx(d.amount)}`, `<form class="form" data-form="ops-modal"><label>Paid by<select name="settle_by">${opts([...(d.res ? [['room', 'Charge to the guest\'s room']] : []), ['cash', 'Cash'], ['card', 'Card'], ['mobile_money', 'Mobile money']])}</select></label><div class="actions"><button class="btn btn-gold">Complete</button></div></form>`,
    async (v) => { await POST(`/ops/amenity-bookings/${d.id}/complete`, { settle_by: v.settle_by }); return 'Treatment completed.'; });

  /* ================= Phase 20: health club ================= */
  const CLUB_ST = { active: ['Active', 'ok'], expiring: ['Ends soon', 'warn'], expired: ['Expired', 'bad'], no_plan: ['Not paid', 'bad'], frozen: ['Frozen', 'info'], cancelled: ['Cancelled', ''] };
  VIEWS.club = async () => {
    const f = ui.clubFilter || 'current';
    const [d, visits] = await Promise.all([GET(`/wellness/club/members?filter=${f}&q=${encodeURIComponent(ui.clubQ || '')}`), GET('/wellness/club/visits')]); ui.club = d;
    const t = cur('club', 'members');
    const body = t === 'visits' ? table(['Time', 'Who', 'Type', 'Checked in by'], visits.map((v) => `<tr><td>${ftime(v.visited_at)}</td><td>${esc(v.guest_name || '')}${v.code ? ` <span class="muted">${esc(v.code)}</span>` : ''}</td><td>${{ member: 'Member', hotel_guest: 'Hotel guest', day_pass: 'Day pass' }[v.kind]}</td><td>${esc(v.recorded_by_name || '')}</td></tr>`), 'No visits yet today.')
      : t === 'plans' ? `<div class="row between mb"><span class="muted">Membership plans and prices (VAT included).</span>${CAN['amenities.manage'] ? '<button class="btn btn-sm btn-gold" data-action="club-plan">+ Plan</button>' : ''}</div>${table(['Plan', 'Months', '#Price', 'Includes', 'Active', ''], d.plans.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${p.months}</td><td class="num">${num(p.price)}</td><td class="small">${esc(p.includes || '')}</td><td>${p.active ? 'Yes' : 'No'}</td><td class="right">${CAN['amenities.manage'] ? `<button class="btn btn-sm btn-ghost" data-action="club-plan" data-id="${p.id}">Edit</button>` : ''}</td></tr>`))}`
      : `<div class="row between mb"><div class="wa-filters">${[['current', 'Current'], ['expiring', `Ending soon (${d.counts.expiring})`], ['expired', `Expired (${d.counts.expired})`], ['all', 'All']].map(([k, l]) => `<button type="button" class="${k === f ? 'on' : ''}" data-action="club-filter" data-f="${k}">${l}</button>`).join('')}</div>
          <form class="row" data-form="ops-club-search"><input class="search" name="q" value="${esc(ui.clubQ || '')}" placeholder="Name, number or phone"><button class="btn btn-ghost">Find</button></form></div>
        ${table(['Member', 'Name', 'Phone', 'Plan', 'Ends', 'Status', '#Visits (30 d)', ''], d.members.map((m) => `<tr><td><code>${esc(m.code)}</code></td><td><b>${esc(m.first_name)} ${esc(m.last_name)}</b></td><td>${esc(m.phone || '')}</td><td>${esc(m.plan_name || '')}</td><td>${m.ends_on ? fdate(m.ends_on) : ''}</td><td>${pill(...(CLUB_ST[m.state] || [m.state]))}</td><td class="num">${m.visits_30d}</td>
          <td class="right nowrap"><button class="btn btn-sm btn-gold" data-action="club-renew" data-id="${m.id}">${m.ends_on ? 'Renew' : 'Sell plan'}</button> <button class="btn btn-sm btn-ghost" data-action="club-member" data-id="${m.id}">Edit</button></td></tr>`), 'No members here.')}`;
    return `<div class="page-head"><div><h1 class="page">Health club</h1><p class="sub">${d.counts.active} active members · ${d.visits_today} visits today</p></div><button class="btn btn-gold" data-action="club-member">+ New member</button></div>
      <div class="card club-door"><form class="row" data-form="ops-club-in"><label class="grow">Check in at the door<input name="member" placeholder="Member number (M1001) or phone" autocomplete="off" required></label><button class="btn btn-gold">Check in</button>
        <button type="button" class="btn btn-ghost" data-action="club-guest">Hotel guest</button><button type="button" class="btn btn-ghost" data-action="club-daypass">Day pass</button></form><div id="club-result"></div></div>
      ${tabs('club', [['members', 'Members'], ['visits', 'Visits today'], ['plans', 'Plans']], 'members')}<div class="card">${body}</div>`;
  };
  const clubResult = (ok, html) => { const el = $('#club-result'); if (el) el.innerHTML = `<div class="club-res ${ok ? 'ok' : 'bad'}">${html}</div>`; };
  OPS_FORMS['ops-club-in'] = async (v, form) => {
    try { const r = await POST('/wellness/club/checkin', { member: v.member }); clubResult(true, `<b>Welcome, ${esc(r.name)}</b> (${esc(r.code)}) · membership until ${fdate(r.ends_on)}${r.days_left <= 7 ? ` <b>· ends in ${r.days_left} day(s): offer a renewal</b>` : ''}${r.health_notes ? `<br>Health note: ${esc(r.health_notes)}` : ''}${r.already ? '<br><span class="small">Already checked in within the last 2 hours.</span>' : ''}`); form.reset(); }
    catch (e) { clubResult(false, esc(e.message)); }
  };
  OPS_FORMS['ops-club-search'] = async (v) => { ui.clubQ = v.q; render(); };
  OPS_A['club-filter'] = (d) => { ui.clubFilter = d.f; render(); };
  OPS_A['club-guest'] = async () => {
    const guests = await GET(`/ops/amenity-guests?date=${SETTINGS.business_date}`);
    modal('Hotel guest using the club', `<form class="form" data-form="ops-modal"><label>Guest<select name="reservation_id">${opts(guests.filter((g) => g.status === 'in_house').map((g) => [g.id, `Room ${g.room || '?'} · ${g.guest}`]))}</select></label><div class="actions"><button class="btn btn-gold">Check in</button></div></form>`,
      async (v) => { const r = await POST('/wellness/club/checkin', { kind: 'hotel_guest', reservation_id: Number(v.reservation_id) }); return `${r.name} checked in.`; });
  };
  OPS_A['club-daypass'] = () => modal('Day pass', `<form class="form" data-form="ops-modal"><label>Name<input name="guest_name" required maxlength="80"></label><p class="small muted">Sell the day pass at the club's point of sale, then check the person in here.</p><div class="actions"><button class="btn btn-gold">Check in</button></div></form>`,
    async (v) => { await POST('/wellness/club/checkin', { kind: 'day_pass', guest_name: v.guest_name }); return 'Checked in.'; });
  OPS_A['club-member'] = (d) => {
    const m = d.id ? ui.club.members.find((x) => String(x.id) === d.id) : null;
    modal(m ? `Member ${m.code}` : 'New member', `<form class="form" data-form="ops-modal"><div class="two"><label>First name *<input name="first_name" value="${esc(m?.first_name || '')}" required></label><label>Last name *<input name="last_name" value="${esc(m?.last_name || '')}" required></label></div>
      <div class="two"><label>Phone<input name="phone" value="${esc(m?.phone || '')}"></label><label>Email<input name="email" type="email" value="${esc(m?.email || '')}"></label></div>
      <label>Emergency contact<input name="emergency_contact" value="${esc(m?.emergency_contact || '')}" maxlength="120"></label><label>Health notes (shown at check-in)<input name="health_notes" value="${esc(m?.health_notes || '')}" maxlength="500" placeholder="e.g. asthma, knee injury"></label>
      <label>Notes<input name="notes" value="${esc(m?.notes || '')}" maxlength="500"></label>
      ${m && CAN['amenities.manage'] ? `<div class="row"><button type="button" class="btn btn-sm btn-ghost" data-action="club-status" data-id="${m.id}" data-st="${m.status === 'frozen' ? 'active' : 'frozen'}">${m.status === 'frozen' ? 'Unfreeze' : 'Freeze'}</button><button type="button" class="btn btn-sm btn-ghost" data-action="club-status" data-id="${m.id}" data-st="${m.status === 'cancelled' ? 'active' : 'cancelled'}">${m.status === 'cancelled' ? 'Reactivate' : 'Cancel membership'}</button></div>` : ''}
      <div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { if (m) await PUT(`/wellness/club/members/${m.id}`, v); else { const n = await POST('/wellness/club/members', v); return `Member ${n.code} added. Now sell them a plan.`; } return 'Saved.'; });
  };
  OPS_A['club-status'] = async (d) => { await POST(`/wellness/club/members/${d.id}/status`, { status: d.st }); closeModal(); render(); };
  OPS_A['club-renew'] = async (d) => {
    const m = ui.club.members.find((x) => String(x.id) === d.id), guests = await GET(`/ops/amenity-guests?date=${SETTINGS.business_date}`);
    modal(`${m.ends_on ? 'Renew' : 'Sell a plan'} · ${m.first_name} ${m.last_name}`, `<form class="form" data-form="ops-modal"><label>Plan<select name="plan_id">${opts(ui.club.plans.filter((p) => p.active).map((p) => [p.id, `${p.name} · ${p.months} month(s) · ${num(p.price)}`]), m.plan_id)}</select></label>
      <div class="two"><label>Paid by<select name="method">${opts([['cash', 'Cash'], ['card', 'Card'], ['mobile_money', 'Mobile money'], ['bank_transfer', 'Bank transfer'], ['room', 'Charge to a hotel room']])}</select></label><label>Reference<input name="reference" maxlength="80"></label></div>
      <label>Room (if charged to a room)<select name="reservation_id">${opts([['', '–'], ...guests.filter((g) => g.status === 'in_house').map((g) => [g.id, `Room ${g.room || '?'} · ${g.guest}`])])}</select></label>
      <p class="small muted">${m.ends_on && m.ends_on >= SETTINGS.business_date ? `The new period starts the day after the current one ends (${fdate(m.ends_on)}).` : 'The new period starts today.'}</p>
      <div class="actions"><button class="btn btn-gold">Take payment</button></div></form>`,
    async (v) => { const r = await POST(`/wellness/club/members/${m.id}/renew`, { ...v, reservation_id: v.reservation_id || undefined }); return `Paid ${ugx(r.amount)}. Membership ${fdate(r.from)} to ${fdate(r.to)}.`; });
  };
  OPS_A['club-plan'] = (d) => {
    const p = d.id ? ui.club.plans.find((x) => String(x.id) === d.id) : null;
    modal(p ? `Edit ${p.name}` : 'New plan', `<form class="form" data-form="ops-modal"><label>Name *<input name="name" value="${esc(p?.name || '')}" required placeholder="Monthly, Quarterly, Annual couple"></label>
      <div class="two"><label>Months *<input name="months" type="number" min="1" max="36" value="${p?.months ?? 1}" required></label><label>Price (UGX) *<input name="price" type="number" min="0" step="1" value="${p?.price ?? ''}" required></label></div>
      <label>Includes<input name="includes" value="${esc(p?.includes || '')}" maxlength="300" placeholder="Gym, pool, sauna, 1 massage a month"></label>${p ? `<label class="row"><input type="checkbox" name="active" value="1" ${p.active ? 'checked' : ''}> On sale</label>` : ''}
      <div class="actions"><button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const body = { name: v.name, months: Number(v.months), price: Number(v.price), includes: v.includes, active: p ? !!v.active : true }; if (p) await PUT(`/wellness/setup/plans/${p.id}`, body); else await POST('/wellness/setup/plans', body); return 'Plan saved.'; });
  };

  /* ================= Phase 20: reports library ================= */
  const fmtCell = (v, type) => {
    if (v == null || v === '') return '';
    if (type === 'money') return num(v);
    if (type === 'int') return Number(v).toLocaleString('en-US');
    if (type === 'num') return Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (type === 'pct') return `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
    if (type === 'date') return fdate(String(v).slice(0, 10));
    if (type === 'ts') return ftime(v);
    if (type === 'time') return esc(String(v).slice(0, 5));
    return esc(v);
  };
  VIEWS.library = async (key) => {
    const lib = ui.lib || (ui.lib = await GET('/library'));
    const q = (ui.libQ || '').toLowerCase();
    const tree = lib.departments.map((dpt) => { const reps = dpt.reports.filter((r) => !q || (r.name + ' ' + r.desc).toLowerCase().includes(q)); return reps.length ? `<details class="lib-dept" ${q || reps.some((r) => r.key === key) || (!key && dpt === lib.departments[0]) ? 'open' : ''}><summary>${esc(dpt.name)} <span class="muted">${reps.length}</span></summary>${reps.map((r) => `<a href="#library/${r.key}" class="${r.key === key ? 'on' : ''}">${esc(r.name)}</a>`).join('')}</details>` : ''; }).join('');
    let main = `<div class="card"><h2 class="sec">Choose a report</h2><p class="muted">${lib.departments.reduce((a, d) => a + d.reports.length, 0)} reports in ${lib.departments.length} departments. Search on the left, or open a department.</p></div>`;
    if (key) {
      const info = lib.departments.flatMap((x) => x.reports).find((r) => r.key === key);
      if (info) {
        const f = ui.libF || {}; const qs = new URLSearchParams(); if (f.from) qs.set('from', f.from); if (f.to) qs.set('to', f.to); if (info.outlet && f.outlet) qs.set('outlet', f.outlet);
        const r = await GET(`/library/${key}?${qs}`);
        ui.libLast = { key, qs: qs.toString() };
        main = `<div class="card lib-head"><div class="row between"><div><p class="eyebrow-s">${esc(r.dept)}</p><h2 class="sec">${esc(r.name)}</h2><p class="small muted">${esc(r.desc)}</p></div>
            <div class="row no-print"><button class="btn btn-ghost btn-sm" data-action="lib-csv">Excel (CSV)</button><button class="btn btn-ghost btn-sm" data-action="print">Print</button></div></div>
          ${info.range || info.outlet ? `<form class="row no-print mt" data-form="ops-lib">${info.range ? `<label class="small">From <input class="search" type="date" name="from" value="${r.from}"></label><label class="small">To <input class="search" type="date" name="to" value="${r.to}"></label>` : ''}
            ${info.outlet ? `<label class="small">Outlet <select name="outlet">${opts([['', 'All outlets'], ...lib.outlets.map((o) => [o.id, o.name])], f.outlet || '')}</select></label>` : ''}<button class="btn btn-gold btn-sm">Show</button>
            ${info.range ? `<span class="lib-quick">${[['today', 'Today'], ['yesterday', 'Yesterday'], ['month', 'This month'], ['last', 'Last month']].map(([k, l]) => `<button type="button" class="link small" data-action="lib-range" data-r="${k}">${l}</button>`).join(' ')}</span>` : ''}</form>` : ''}
          <div class="only-print small">${esc(r.property)} · ${r.from ? `${fdate(r.from)} to ${fdate(r.to)}` : 'as at ' + fdate(SETTINGS.business_date)}${r.outlet ? ' · ' + esc(r.outlet) : ''}</div></div>
          <div class="card mt">${r.rows.length ? `<div class="tbl-wrap"><table class="list lib-table"><thead><tr>${r.cols.map(([, l, t]) => `<th class="${['money', 'int', 'num', 'pct'].includes(t) ? 'num' : ''}">${esc(l)}</th>`).join('')}</tr></thead>
            <tbody>${r.rows.map((row) => `<tr>${r.cols.map(([k, , t]) => `<td class="${['money', 'int', 'num', 'pct'].includes(t) ? 'num' : ''}">${fmtCell(row[k], t)}</td>`).join('')}</tr>`).join('')}</tbody>
            ${r.totals ? `<tfoot><tr>${r.cols.map(([k, , t], i) => `<td class="${['money', 'int', 'num', 'pct'].includes(t) ? 'num' : ''}">${i === 0 ? '<b>Total</b>' : k in r.totals ? `<b>${fmtCell(r.totals[k], t)}</b>` : ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div>
            <p class="small muted mt">${r.rows.length} row(s)${r.truncated ? ' · showing the first 5,000: narrow the dates or export' : ''}</p>` : '<p class="empty">Nothing for these dates.</p>'}</div>`;
      }
    }
    return `<div class="page-head no-print"><div><h1 class="page">Reports library</h1><p class="sub">Every department's reports. Print them or open them in Excel.</p></div></div>
      <div class="lib"><aside class="card lib-tree no-print"><form data-form="ops-lib-search"><input class="search" name="q" value="${esc(ui.libQ || '')}" placeholder="Search reports…" aria-label="Search reports"></form>${tree || '<p class="small muted">No report matches.</p>'}</aside><div class="lib-main">${main}</div></div>`;
  };
  OPS_FORMS['ops-lib'] = async (v) => { ui.libF = { from: v.from, to: v.to, outlet: v.outlet }; render(); };
  OPS_FORMS['ops-lib-search'] = async (v) => { ui.libQ = v.q; render(); };
  OPS_A['lib-range'] = (d) => {
    const bd = SETTINGS.business_date, first = bd.slice(0, 8) + '01';
    const prevEnd = addDays(first, -1);
    ui.libF = { ...(ui.libF || {}), ...{ today: { from: bd, to: bd }, yesterday: { from: addDays(bd, -1), to: addDays(bd, -1) }, month: { from: first, to: bd }, last: { from: prevEnd.slice(0, 8) + '01', to: prevEnd } }[d.r] };
    render();
  };
  OPS_A['lib-csv'] = () => { if (ui.libLast) location.href = `/api/library/${ui.libLast.key}?${ui.libLast.qs}${ui.libLast.qs ? '&' : ''}format=csv`; };

  /* ================= Phase 21: checking the WhatsApp and AI connections ================= */
  OPS_A['wa-check'] = async () => {
    const out = $('#wa-check-out'); if (out) out.innerHTML = '<p class="small muted">Checking with Meta…</p>';
    const r = await POST('/messages/setup/check', {});
    if (!out) return;
    out.innerHTML = `<ul class="conn-steps">${r.steps.map((x) => `<li class="${x.ok ? 'ok' : 'bad'}"><span aria-hidden="true">${x.ok ? '✓' : '✗'}</span>${esc(x.label)}</li>`).join('')}</ul>
      ${r.number ? `<p class="small"><b>${esc(r.number.name || '')}</b> ${esc(r.number.display || '')} · quality ${esc(r.number.quality || '–')}${r.number.limit ? ` · limit ${esc(String(r.number.limit).replace('TIER_', '').toLowerCase())} people a day` : ''}${r.number.name_status && r.number.name_status !== 'APPROVED' ? ` · display name ${esc(r.number.name_status.toLowerCase().replace(/_/g, ' '))}` : ''}</p>` : ''}
      ${r.last_webhook_at ? `<p class="small">Last message from Meta: ${ftime(r.last_webhook_at)}</p>` : '<p class="small muted">No message from Meta has arrived yet. Once the webhook is connected, send the hotel number a WhatsApp from your phone and check again.</p>'}
      ${r.error ? `<p class="err small">${esc(r.error)}</p>` : ''}`;
  };
  OPS_A['wa-test-msg'] = () => modal('Send a test message', `<form class="form" data-form="ops-modal"><p class="small">Sends WhatsApp's sample message "Hello World" to the number below. Use your own phone. While the Meta app is in development mode, the number must be on its test list.</p>
      <label>Phone number<input name="to" required placeholder="0772 123456 or +256 772 123456"></label><div class="actions"><button class="btn btn-gold">Send</button></div></form>`,
    async (v) => { const r = await POST('/messages/setup/test-message', { to: v.to }); return `Sent to ${r.to}. It should arrive on that phone within a minute.`; });
  OPS_A['ai-test'] = async () => {
    const out = $('#ai-test-out'); if (out) out.innerHTML = '<p class="small muted">Asking Claude…</p>';
    const r = await POST('/assistant/test', {});
    if (out) out.innerHTML = r.ok ? `<p class="ok-note small">✓ Connected: ${esc(r.model)} answered “${esc(r.reply)}” in ${(r.ms / 1000).toFixed(1)} s (${r.input_tokens + r.output_tokens} tokens, a fraction of a US cent).</p>` : `<p class="err small">✗ ${esc(r.error)}</p>`;
  };

  /* ================= Phase 22: rooms held for bookings, room layout import ================= */
  OPS_A['assign-room'] = async (d) => {
    const o = await GET(`/reservations/${d.id}/rooms`), r = o.reservation;
    const same = o.rooms.filter((x) => x.same_type);
    const label = (x) => `${x.number}${x.building ? ' · ' + x.building : ''}${x.floor ? ' · floor ' + x.floor : ''}${x.view ? ' · ' + (VIEW_L[x.view] || x.view) : ''}${x.current ? ' (current)' : ''}`;
    const free = same.filter((x) => x.free || x.current), busy = same.filter((x) => !x.free && !x.current);
    modal(`${r.room_id ? 'Change room' : 'Assign a room'} · ${r.code}`, `<form class="form" data-form="ops-modal">
      <p class="small">${esc(r.room_type_name)} · ${fdate(r.arrival)} → ${fdate(r.departure)}. The room is held for this booking: nobody else can be given it for these nights, and it is ready at check-in.</p>
      <label>Room<select name="room_id">${free.length ? opts(free.map((x) => [x.id, label(x)]), r.room_id || free.find((x) => x.hk_status === 'clean')?.id) : '<option value="">No free room of this type</option>'}</select></label>
      ${busy.length ? `<details class="small"><summary>Not free for these nights (${busy.length})</summary><ul>${busy.map((x) => `<li><b>${esc(x.number)}</b>: ${esc(x.reason)}</li>`).join('')}</ul></details>` : ''}
      <p class="small muted">To give a room of another type, change the room type with Edit stay first (that checks the price and availability).</p>
      <div class="actions">${r.room_id ? '<button type="button" class="btn btn-ghost" data-action="release-room" data-id="' + r.id + '">Release the room</button>' : ''}${cancelBtn}<button class="btn btn-gold" ${free.length ? '' : 'disabled'}>Hold this room</button></div></form>`,
    async (v) => { const x = await POST(`/reservations/${d.id}/assign-room`, { room_id: Number(v.room_id) }); return `Room ${esc(x.room)} is held for this booking.`; });
  };
  OPS_A['release-room'] = async (d) => { await POST(`/reservations/${d.id}/assign-room`, { room_id: null }); closeModal(); toast('Room released.'); refresh(); };
  OPS_A['auto-assign'] = async () => {
    const x = await POST('/reservations/auto-assign', {});
    toast(`${x.assigned.length ? `Rooms given: ${x.assigned.map((a) => `${a.code} → ${a.room}`).join(', ')}.` : 'No rooms given.'}${x.without_room.length ? ` No free room of the booked type for ${x.without_room.join(', ')}.` : ''}`, !!x.without_room.length);
    refresh();
  };
  OPS_A['rooms-import'] = () => {
    const amaya = /amaya/i.test(SETTINGS.property_name || '');
    modal('Set up many rooms at once', `<form class="form" data-form="ops-modal">
      <p class="small">One room per line: <code>room, room type code, room type name, group, building, floor, view</code>. New room types are created; rooms already set up are updated. Set each room type's price afterwards.</p>
      ${amaya ? '<p><button type="button" class="btn btn-sm" data-action="rooms-preset" data-name="amaya">Fill in Amaya Hotel &amp; Luxury Suites (36 rooms, 7 types)</button></p>' : ''}
      <textarea name="text" rows="14" class="mono" required placeholder="101,SPV,Studio (Pool view),Serviced apartments,Apartments,1,pool"></textarea>
      <label class="row"><input type="checkbox" name="replace" value="1"> This is the full list: take rooms and room types that are not in it out of service</label>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Save rooms</button></div></form>`,
    async (v) => { const x = await POST('/rooms/import', { text: v.text, replace: !!v.replace }); return `${x.rooms} rooms saved: ${x.rooms_created} new, ${x.rooms_updated} updated, ${x.types_created} new room type(s)${x.rooms_retired ? `, ${x.rooms_retired} room(s) and ${x.types_retired} type(s) taken out of service` : ''}. Now set each room type's price.`; });
    $('#modal .modal').classList.add('wide');
  };
  OPS_A['rooms-preset'] = async (d) => { const t = await (await fetch(`/api/rooms/presets/${encodeURIComponent(d.name)}`, { credentials: 'same-origin' })).text(); const ta = $('#modal-body textarea[name=text]'); if (ta) ta.value = t; };

  /* ================= Phase 23: fuller HR ================= */
  const DOCK_L = { national_id: 'National ID', passport: 'Passport', cv: 'CV', contract: 'Contract', certificate: 'Certificate', medical: 'Medical', letter: 'Letter', other: 'Other' };
  const CASE_L = { counselling: 'Counselling', verbal_warning: 'Verbal warning', written_warning: 'Written warning', final_warning: 'Final warning', suspension: 'Suspension', dismissal: 'Dismissal', other: 'Other' };
  const APR_ST = { draft: ['Draft', 'warn'], shared: ['Waiting for employee', 'info'], acknowledged: ['Signed off', 'ok'] };
  const REC_L = { confirm: 'Confirm in post', extend_probation: 'Extend probation', increment: 'Salary increment', promotion: 'Promotion', training: 'Training', pip: 'Improvement plan', none: 'No change' };
  const empTabs = () => tabs('emp', [['active', 'Current staff'], ['left', 'Former staff'], ['all', 'All'], ...(CAN['hr.view'] ? [['alerts', 'Alerts'], ['cases', 'Discipline'], ['appraisals', 'Appraisals']] : [])], 'active');
  async function hrExtraTab(st) {
    const head = `<div class="page-head"><div><h1 class="page">Employees</h1><p class="sub">${st === 'alerts' ? 'Contracts, probation, IDs and documents to act on, and this week\'s birthdays.' : st === 'cases' ? 'Open cases and warnings that still count.' : 'Performance reviews.'}</p></div></div>${empTabs()}`;
    if (st === 'alerts') {
      const a = await GET('/hr/alerts');
      return head + `<div class="card">${a.leave_waiting ? `<p class="note"><a href="#leave">${a.leave_waiting} leave request(s) waiting for approval</a></p>` : ''}${table(['Employee', 'What', ''], a.alerts.map((x) => `<tr><td><a href="#employee/${x.id}"><b>${esc(x.name)}</b></a></td><td>${pill(x.kind, x.level)} ${esc(x.text)}</td><td class="right"><a class="btn btn-sm btn-ghost" href="#employee/${x.id}">Open</a></td></tr>`), 'Nothing needs attention.')}</div>`;
    }
    if (st === 'cases') {
      const list = await GET(`/hr/cases?view=${ui.q.caseAll ? 'all' : 'current'}`);
      return head + `<div class="card"><div class="row between"><label class="row small"><input type="checkbox" data-change="case-all" ${ui.q.caseAll ? 'checked' : ''}> Show closed and expired too</label></div>${table(['Date', 'Employee', 'Type', 'Subject', 'Counts until', 'Status'], list.map((c) => `<tr><td>${fdate(c.d)}</td><td><a href="#employee/${c.employee_id}">${esc(empName(c))}</a><br><span class="small muted">${esc(c.department)}</span></td><td>${esc(CASE_L[c.kind])}</td><td>${esc(c.subject)}</td><td>${c.exp ? fdate(c.exp) : ''}</td><td>${c.status === 'open' ? pill('Open', 'warn') : pill('Closed')}</td></tr>`), 'No current cases.')}</div>`;
    }
    const list = await GET('/hr/appraisals');
    return head + `<div class="card">${table(['Date', 'Employee', 'Period', '#Score', 'Recommendation', 'Reviewer', 'Status'], list.map((a) => `<tr><td>${fdate(a.d)}</td><td><a href="#employee/${a.employee_id}">${esc(empName(a))}</a><br><span class="small muted">${esc(a.department)}</span></td><td>${esc(a.period)}</td><td class="num">${a.overall ?? '–'}</td><td>${esc(REC_L[a.recommendation] || '')}</td><td>${esc(a.reviewer_name || '')}</td><td>${pill(...APR_ST[a.status])}</td></tr>`), 'No appraisals yet. Open an employee and press Appraisal.')}</div>`;
  }
  OPS_A['case-all'] = (_d, e) => { ui.q.caseAll = e.target.checked; render(); };
  async function attendanceMonthView() {
    const setup = await hrSetup();
    const period = ui.q.attMonth || SETTINGS.business_date.slice(0, 7), d = ui.q.attDept || '';
    const m = await GET(`/hr/attendance-month?period=${period}${d ? '&department=' + encodeURIComponent(d) : ''}`);
    return `<div class="page-head"><div><h1 class="page">Attendance</h1><p class="sub">${fmonth(period)} · overtime = hours beyond each rostered shift, from clock-ins</p></div>
      <div class="row"><form class="row" data-form="att-month"><input class="search" type="month" name="period" value="${period}" aria-label="Month"><button class="btn btn-ghost">Show</button></form>${deptFilter('attDept', setup.departments)}</div></div>
      ${tabs('att', [['day', 'Day'], ['month', 'Month summary']], 'day')}
      <div class="card">${table(['Employee', '#Rostered', '#Present', '#Late', '#Absent', '#Leave', '#Holidays worked', '#Hours', '#Overtime h'], m.employees.map((x) => `<tr><td><a href="#employee/${x.id}"><b>${esc(empName(x))}</b></a><br><span class="small muted">${esc(x.department)}</span></td><td class="num">${x.rostered}</td><td class="num">${x.present}</td><td class="num">${x.late ? `<b class="err">${x.late}</b>` : 0}</td><td class="num">${x.absent ? `<b class="err">${x.absent}</b>` : 0}</td><td class="num">${x.leave_days}</td><td class="num">${x.holidays_worked}</td><td class="num">${x.hours}</td><td class="num">${x.overtime}</td></tr>`), 'Nobody employed in this month.')}</div>`;
  }
  OPS_FORMS['att-month'] = (v) => { ui.q.attMonth = v.period; render(); };
  async function leaveSetupView() {
    const setup = await (HRS = null, hrSetup());
    return `<div class="page-head"><div><h1 class="page">Leave</h1><p class="sub">Public holidays inside a leave request are not counted as leave days.</p></div></div>
      ${tabs('lv', [['pending', 'Waiting approval'], ['upcoming', 'Approved & upcoming'], ['all', 'All'], ['setup', 'Leave types & public holidays']], 'pending')}
      <div class="grid g2"><div class="card"><div class="row between"><h2 class="sec">Leave types</h2><button class="btn btn-sm btn-gold" data-action="lt-edit">+ Leave type</button></div>
        ${table(['Leave', 'Paid', 'From annual balance', '#Max days / year', 'In use', ''], setup.leave_types.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td>${t.paid ? 'Yes' : 'No'}</td><td>${t.uses_balance ? 'Yes' : 'No'}</td><td class="num">${t.max_days_year ?? ''}</td><td>${t.active === false ? pill('No') : pill('Yes', 'ok')}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="lt-edit" data-code="${esc(t.code)}">Edit</button></td></tr>`))}</div>
      <div class="card"><div class="row between"><h2 class="sec">Public holidays</h2><button class="btn btn-sm btn-gold" data-action="hol-edit">+ Holiday</button></div><p class="small muted">Eid al-Fitr and Eid al-Adha move each year: add them when the dates are announced.</p>
        ${table(['Date', 'Holiday', ''], setup.holidays.map((h) => `<tr><td class="nowrap">${fdate(h.date)}</td><td>${esc(h.name)}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="hol-del" data-date="${h.date}">Remove</button></td></tr>`), 'None.')}</div></div>`;
  }
  OPS_A['lt-edit'] = async (d) => {
    const t = d.code ? (await hrSetup()).leave_types.find((x) => x.code === d.code) : null;
    modal(t ? `Leave type · ${t.name}` : 'New leave type', `<form class="form" data-form="ops-modal"><div class="two"><label>Name<input name="name" value="${esc(t?.name || '')}" required maxlength="60"></label><label>Most days a year (empty = no limit)<input name="max_days_year" type="number" min="1" max="365" value="${t?.max_days_year ?? ''}"></label></div>
      <label class="row"><input type="checkbox" name="paid" value="1" ${!t || t.paid ? 'checked' : ''}> Paid (unpaid leave is deducted in payroll)</label>
      <label class="row"><input type="checkbox" name="uses_balance" value="1" ${t?.uses_balance ? 'checked' : ''}> Taken from the annual leave balance</label>
      ${t ? `<label class="row"><input type="checkbox" name="active" value="1" ${t.active !== false ? 'checked' : ''}> In use</label>` : ''}<div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const b = { name: v.name, max_days_year: v.max_days_year, paid: !!v.paid, uses_balance: !!v.uses_balance, active: t ? !!v.active : true, sort: t?.sort ?? 100 }; if (t) await PUT(`/hr/leave-types/${t.code}`, b); else await POST('/hr/leave-types', b); HRS = null; return 'Leave type saved.'; });
  };
  OPS_A['hol-edit'] = () => modal('Public holiday', `<form class="form" data-form="ops-modal"><div class="two"><label>Date<input type="date" name="date" required></label><label>Name<input name="name" required maxlength="80" placeholder="e.g. Eid al-Fitr"></label></div><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { await PUT('/hr/holidays', v); HRS = null; return 'Holiday saved.'; });
  OPS_A['hol-del'] = async (d) => { if (!confirm('Remove this public holiday?')) return; await DEL(`/hr/holidays/${d.date}`); HRS = null; toast('Removed.'); render(); };
  OPS_A['hr-doc'] = async (d) => {
    const setup = await hrSetup();
    modal('Upload a document', `<form class="form" data-form="ops-modal"><div class="two"><label>Kind<select name="kind">${opts(setup.doc_kinds.map((k) => [k, DOCK_L[k] || k]))}</select></label><label>Title<input name="title" maxlength="120" placeholder="e.g. Employment contract 2026"></label></div>
      <div class="two"><label>File (PDF or photo, up to 3 MB)<input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" required></label><label>Expires (if it does)<input type="date" name="expires_on"></label></div>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Upload</button></div></form>`,
    async () => {
      const f = $('#modal-body input[name=file]').files[0]; if (!f) throw new Error('Choose a file.');
      if (f.size > 3 * 1024 * 1024) throw new Error('Files can be up to 3 MB.');
      const data = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(new Error('Could not read the file.')); r.readAsDataURL(f); });
      const form = $('#modal-body form');
      await POST(`/hr/employees/${d.emp}/documents`, { kind: form.kind.value, title: form.title.value, expires_on: form.expires_on.value, filename: f.name, file: data });
      return 'Document uploaded.';
    });
  };
  OPS_A['hr-doc-del'] = async (d) => { if (!confirm('Remove this document? It cannot be recovered.')) return; await DEL(`/hr/documents/${d.id}`); toast('Removed.'); render(); };
  OPS_A['hr-case'] = async (d) => {
    const setup = await hrSetup();
    const c = d.id ? (await GET(`/hr/employees/${d.emp}`)).cases.find((x) => String(x.id) === d.id) : null;
    modal(c ? 'Disciplinary record' : 'New disciplinary record', `<form class="form" data-form="ops-modal"><div class="three"><label>Date<input type="date" name="case_date" value="${c?.d || SETTINGS.business_date}" required></label><label>Type<select name="kind">${opts(setup.case_kinds.map((k) => [k, CASE_L[k]]), c?.kind || 'verbal_warning')}</select></label><label>Counts until<input type="date" name="expires_on" value="${c?.exp || ''}" placeholder="auto"></label></div>
      <label>Subject<input name="subject" value="${esc(c?.subject || '')}" required maxlength="150" placeholder="e.g. Late for shift three times in a week"></label>
      <label>What happened<textarea name="details" rows="3" maxlength="3000">${esc(c?.details || '')}</textarea></label>
      <label>Action taken / employee's response<textarea name="action_taken" rows="2" maxlength="1000">${esc(c?.action_taken || '')}</textarea></label>
      <label class="row"><input type="checkbox" name="closed" value="1" ${c?.status === 'closed' ? 'checked' : ''}> Closed</label>
      <p class="small muted">Warnings count for 6 months (verbal) or 12 months (written and final) unless you set a date. Follow your disciplinary procedure and the Employment Act: hear the employee before deciding.</p>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { const b = { ...v, employee_id: Number(d.emp), status: v.closed ? 'closed' : 'open' }; if (c) await PUT(`/hr/cases/${c.id}`, b); else await POST('/hr/cases', b); return 'Saved.'; });
  };
  OPS_A['hr-appraisal'] = async (d) => {
    const setup = await hrSetup();
    const a = d.id ? (await GET(`/hr/employees/${d.emp}`)).appraisals.find((x) => String(x.id) === d.id) : null;
    const ro = a?.status === 'acknowledged';
    const scoreSel = (k) => `<select name="s_${k}" ${ro ? 'disabled' : ''}>${opts([['', '–'], [5, '5 Excellent'], [4, '4 Good'], [3, '3 Meets'], [2, '2 Below'], [1, '1 Poor']], a?.scores?.[k] ?? '')}</select>`;
    modal(a ? `Appraisal · ${a.period}` : 'New appraisal', `<form class="form" data-form="ops-modal"><div class="two"><label>Period<input name="period" value="${esc(a?.period || '')}" required maxlength="60" placeholder="e.g. 2026 second half, Probation review" ${ro ? 'disabled' : ''}></label><label>Review date<input type="date" name="review_date" value="${a?.d || SETTINGS.business_date}" required ${ro ? 'disabled' : ''}></label></div>
      <div class="three">${setup.criteria.map(([k, l]) => `<label>${esc(l)}${scoreSel(k)}</label>`).join('')}</div>
      <label>Strengths<textarea name="strengths" rows="2" ${ro ? 'disabled' : ''}>${esc(a?.strengths || '')}</textarea></label>
      <label>To improve<textarea name="improvements" rows="2" ${ro ? 'disabled' : ''}>${esc(a?.improvements || '')}</textarea></label>
      <label>Goals for the next period<textarea name="goals" rows="2" ${ro ? 'disabled' : ''}>${esc(a?.goals || '')}</textarea></label>
      <label>Recommendation<select name="recommendation" ${ro ? 'disabled' : ''}>${opts([['', '–'], ...Object.entries(REC_L)], a?.recommendation || '')}</select></label>
      ${a?.employee_comment ? `<p class="note"><b>Employee's comment:</b> ${esc(a.employee_comment)}</p>` : ''}
      ${ro ? '' : `<label class="row"><input type="checkbox" name="share" value="1" ${a?.status === 'shared' ? 'checked' : ''}> Share with the employee (they read it in My HR and sign it off)</label>`}
      <div class="actions">${cancelBtn}${ro ? '' : '<button class="btn btn-gold">Save</button>'}</div></form>`,
    async (v) => { const scores = Object.fromEntries(setup.criteria.map(([k]) => [k, v['s_' + k] ? Number(v['s_' + k]) : null])); const b = { employee_id: Number(d.emp), period: v.period, review_date: v.review_date, scores, strengths: v.strengths, improvements: v.improvements, goals: v.goals, recommendation: v.recommendation || null, status: v.share ? 'shared' : 'draft' };
      if (a) await PUT(`/hr/appraisals/${a.id}`, b); else await POST('/hr/appraisals', b); return 'Appraisal saved.'; });
    $('#modal .modal').classList.add('wide');
  };
  OPS_A['my-appraisal'] = async (d) => {
    const [me, setup] = await Promise.all([GET('/hr/me'), hrSetup()]);
    const a = me.appraisals.find((x) => String(x.id) === d.id);
    modal(`Appraisal · ${a.period}`, `<form class="form" data-form="ops-modal"><p class="small muted">${fdate(a.d)} · by ${esc(a.reviewer_name || '')} · overall ${a.overall ?? '–'}/5</p>
      ${table(['', '#Score'], setup.criteria.filter(([k]) => a.scores?.[k]).map(([k, l]) => `<tr><td>${esc(l)}</td><td class="num">${a.scores[k]}/5</td></tr>`))}
      ${a.strengths ? `<p><b>Strengths:</b> ${esc(a.strengths)}</p>` : ''}${a.improvements ? `<p><b>To improve:</b> ${esc(a.improvements)}</p>` : ''}${a.goals ? `<p><b>Goals:</b> ${esc(a.goals)}</p>` : ''}
      ${a.status === 'shared' ? `<label>Your comment (optional)<textarea name="comment" rows="2" maxlength="2000"></textarea></label><div class="actions">${cancelBtn}<button class="btn btn-gold">I have read this</button></div>` : `${a.employee_comment ? `<p class="note"><b>Your comment:</b> ${esc(a.employee_comment)}</p>` : ''}<div class="actions"><button type="button" class="btn" data-action="close-modal">Close</button></div>`}</form>`,
    async (v) => { await POST(`/hr/me/appraisals/${a.id}/acknowledge`, { comment: v.comment }); return 'Signed off. Thank you.'; });
  };
  OPS_FORMS['svc-charge'] = async (v, form) => { await PUT(`/hr/payroll/${form.dataset.run}/service-charge`, { amount: Number(v.amount || 0) }); toast('Service charge shared.'); render(); };
  OPS_A['ot-use'] = async (d) => { await PUT(`/hr/payroll/${d.run}/lines/${d.emp}`, { overtime_hours: Number(d.h) }); toast(`Overtime set to ${d.h} h.`); render(); };

  OPS_A['room-del'] = async (d) => { if (!confirm(`Delete room ${d.name}? This cannot be undone.`)) return; await DEL(`/rooms/${d.id}`); toast(`Room ${esc(d.name)} deleted.`); render(); };
  OPS_A['room-type-del'] = async (d) => { if (!confirm(`Delete the room type "${d.name}"? This cannot be undone.`)) return; await DEL(`/room-types/${d.id}`); toast(`${esc(d.name)} deleted.`); render(); };
  /* ================= Phase 24: daily cash control ================= */
  let PAY_RATE = null;
  OPS_A['pay-ccy'] = (_d, e) => {
    const f = e.target.closest('form'), usd = e.target.value === 'USD';
    f.querySelector('[data-usdbox]').hidden = !usd; f.querySelector('[data-usdnote]').hidden = !usd;
    f.amount.readOnly = usd; f.amount.required = !usd; if (usd) { f.method.value = 'cash'; f.method.dispatchEvent(new Event('change', { bubbles: true })); }
    f.fx_amount.required = usd; f.method.disabled = usd;
  };
  OPS_A['pay-fx'] = (_d, e) => { const f = e.target.closest('form'); if (PAY_RATE) f.amount.value = Math.round(Number(e.target.value || 0) * PAY_RATE); };
  const CU_ST = { submitted: ['Waiting to be checked', 'warn'], verified: ['Checked', 'ok'] };
  const usd = (v) => `USD ${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  VIEWS.cash = async () => {
    const sup = CAN['finance.view'] || CAN['audit.run'];
    const list = [...(sup || CAN['reports.view'] ? [['report', 'Daily report']] : []), ['cashup', 'Cash-ups'], ...(sup ? [['banking', 'Banking']] : []), ...(CAN['finance.view'] ? [['petty', 'Petty cash']] : []), ['rates', 'Exchange rate']];
    const t = list.some(([k]) => k === cur('cash', list[0][0])) ? cur('cash', list[0][0]) : list[0][0];
    const date = ui.q.cashDate || SETTINGS.business_date;
    const dateForm = `<form class="row no-print" data-form="cash-date"><input class="search" type="date" name="date" value="${date}" max="${SETTINGS.business_date}" aria-label="Date"><button class="btn btn-ghost">Show</button><button type="button" class="btn btn-ghost" data-action="print">Print</button></form>`;
    const head = (sub, extra = '') => `<div class="page-head"><div><h1 class="page">Daily cash</h1><p class="sub">${sub}</p></div>${extra}</div>${tabs('cash', list, list[0][0])}`;
    if (t === 'report') {
      const d = await GET(`/finance/daily?date=${date}`);
      const R = d.rooms;
      const tk = d.takings.map((x) => `<tr><td>${esc(x.source)}</td><td>${esc(METHOD[x.method] || PMETHOD[x.method] || x.method)}${x.currency === 'USD' ? ` <span class="small muted">(${usd(x.usd)})</span>` : ''}</td><td class="num">${num(x.ugx)}</td></tr>`);
      const acct = (a) => `<tr><td>${esc(a.name)}</td><td class="num">${num(a.opening)}</td><td class="num">${num(a.in)}</td><td class="num">${num(a.out)}</td><td class="num"><b>${num(a.closing)}</b></td></tr>`;
      return head(`Daily cash & revenue report for ${fdateLong(d.date)}${d.audited ? '' : ' · <b>night audit not yet run</b>: room figures are projected'}${d.rate ? ` · 1 USD = ${num(d.rate.rate)} UGX` : ''}`, dateForm) + `
        ${letterhead('Daily cash & revenue report', [['Business date', fdateLong(d.date)]])}
        <div class="grid g4 mb">${[['Occupancy', `${d.rooms.occupancy}%`, `${R.sold} of ${R.sellable} rooms`], ['ADR', num(R.adr), 'UGX, before VAT'], ['RevPAR', num(R.revpar), 'UGX, before VAT'], ['Revenue', num(d.revenue_gross), `UGX incl. VAT ${num(d.vat)}`]].map(([l, v, sm]) => `<div class="card kpi"><span>${l}</span><b>${v}</b><small>${sm}</small></div>`).join('')}</div>
        <div class="grid g2"><div class="card"><h2 class="sec">Revenue by department</h2>${table(['Account', '#Net (UGX)'], d.revenue.map((r) => `<tr><td>${esc(r.code)} ${esc(r.name)}</td><td class="num">${num(r.net)}</td></tr>`).concat([`<tr class="total"><td>Total before VAT</td><td class="num">${num(d.revenue_net)}</td></tr>`, `<tr><td>VAT</td><td class="num">${num(d.vat)}</td></tr>`, `<tr class="total"><td>Total with VAT</td><td class="num">${num(d.revenue_gross)}</td></tr>`]), 'No revenue posted.')}
          <p class="small muted">Arrivals ${R.arrivals} · departures ${R.departures} · no-shows ${R.no_shows} · out of order ${R.out_of_order}</p></div>
          <div class="card"><h2 class="sec">Money taken</h2>${table(['Where', 'How', '#UGX'], tk.concat([`<tr class="total"><td colspan="2">Total taken</td><td class="num">${num(d.takings_total)}</td></tr>`]), 'Nothing taken.')}${d.city_ledger_charges ? `<p class="small muted">Charged to company accounts (to invoice): ${ugx(d.city_ledger_charges)}</p>` : ''}</div></div>
        <div class="card mt"><h2 class="sec">Cash and bank</h2>${table(['Account', '#Opening', '#In', '#Out', '#Closing'], d.cash.map(acct))}</div>
        <div class="grid g2 mt"><div class="card"><h2 class="sec">Cashiers</h2>${table(['Cashier', '#Expected cash', '#Counted', '#Difference', 'Status'], d.cashups.map((c) => `<tr><td>${esc(c.full_name)}</td><td class="num">${num(c.expected_ugx)}${c.expected_usd ? `<br><span class="small muted">${usd(c.expected_usd)}</span>` : ''}</td><td class="num">${num(c.counted_ugx)}${c.counted_usd ? `<br><span class="small muted">${usd(c.counted_usd)}</span>` : ''}</td><td class="num ${c.variance_ugx ? 'err' : ''}">${num(c.variance_ugx)}</td><td>${pill(...CU_ST[c.status])}</td></tr>`).concat(d.not_cashed_up.map((u) => `<tr><td>${esc(u.full_name)}</td><td colspan="3" class="err">Took money but has not cashed up</td><td>${pill('Missing', 'bad')}</td></tr>`)), 'No cash-ups.')}
          ${d.pos_shifts.length ? `<h2 class="sec mt">Restaurant, bar &amp; spa tills</h2>${table(['Cashier', 'Outlet', '#Expected', '#Counted', '#Difference'], d.pos_shifts.map((x) => `<tr><td>${esc(x.full_name)}</td><td>${esc(x.outlet)}</td><td class="num">${x.expected_cash == null ? 'open' : num(x.expected_cash)}</td><td class="num">${x.counted_cash == null ? '' : num(x.counted_cash)}</td><td class="num ${x.variance ? 'err' : ''}">${x.variance == null ? '' : num(x.variance)}</td></tr>`))}` : ''}</div>
          <div class="card"><h2 class="sec">Guest and company ledgers</h2>${table(['', '#Opening', '#Charged', '#Paid', '#Closing'], [['Guests in house (guest ledger)', d.ledger.guest], ['Companies (city ledger)', d.ledger.city]].map(([l, a]) => `<tr><td>${l}</td><td class="num">${num(a.opening)}</td><td class="num">${num(a.in)}</td><td class="num">${num(a.out)}</td><td class="num"><b>${num(a.closing)}</b></td></tr>`))}
            <p class="small muted">Deposits held for future stays: ${ugx(d.ledger.deposits.closing)}</p>
            <h2 class="sec mt">Banked today</h2>${table(['Slip', 'Into', '#UGX', 'Dollars'], d.bankings.map((b) => `<tr><td><a href="#bankslip/${b.id}">${esc(b.slip_no)}</a></td><td>${esc(b.account_name)}</td><td class="num">${num(b.ugx_amount)}</td><td>${b.usd_amount ? `${usd(b.usd_amount)} @ ${num(b.usd_rate)}` : ''}</td></tr>`), 'Nothing banked.')}</div></div>`;
    }
    if (t === 'cashup') {
      const c = await GET(`/finance/cashups?date=${date}`);
      const m = c.mine, e = m.expected, done = m.cashup;
      const mineCard = e.cash_ugx || e.cash_usd || e.card || e.mobile_money || e.bank_transfer || done ? `<div class="card"><h2 class="sec">My cash-up · ${fdate(c.date)}</h2>
        ${table(['', '#Expected'], [['Cash (UGX)', num(e.cash_ugx)], ['Cash (US dollars)', e.cash_usd ? usd(e.cash_usd) : '0'], ['Card', num(e.card)], ['Mobile money', num(e.mobile_money)], ['Bank transfer', num(e.bank_transfer)]].map(([l, v]) => `<tr><td>${l}</td><td class="num">${v}</td></tr>`))}
        ${done ? `<p class="note ${done.variance_ugx ? 'err' : ''}">Counted ${ugx(done.counted_ugx)}${done.counted_usd ? ` and ${usd(done.counted_usd)}` : ''}: ${done.variance_ugx ? `${done.variance_ugx > 0 ? 'over' : 'short'} by ${ugx(Math.abs(done.variance_ugx))}` : 'exact'}. ${pill(...CU_ST[done.status])}</p>` : ''}
        ${done?.status === 'verified' ? '' : `<form class="form" data-form="cashup-submit"><input type="hidden" name="date" value="${c.date}"><p class="small">Count the shillings by note and coin:</p>
          <div class="denoms">${m.notes.map((v) => `<label>${num(v)} ×<input type="number" min="0" name="d_${v}" value="${done?.denominations?.[v] || ''}" data-change="cu-sum"></label>`).join('')}</div>
          <p>Total counted: <b data-cu-total>${num(done?.counted_ugx || 0)}</b></p>
          <div class="two"><label>US dollars counted<input type="number" min="0" step="0.01" name="counted_usd" value="${done?.counted_usd || ''}"></label><label>Notes<input name="notes" maxlength="500" value="${esc(done?.notes || '')}"></label></div>
          <div class="actions"><button class="btn btn-gold">${done ? 'Recount and submit again' : 'Submit cash-up'}</button></div></form>`}</div>` : `<div class="card"><p class="muted">You have not taken any money on ${fdate(c.date)}.</p></div>`;
      const all = c.supervisor || CAN['finance.view'] ? `<div class="card mt"><h2 class="sec">All cashiers · ${fdate(c.date)}</h2>${table(['Cashier', '#Expected cash', '#Counted', '#Difference', 'Card / MoMo / bank', 'Status', ''], c.cashups.map((x) => `<tr><td>${esc(x.full_name)}${x.notes ? `<br><span class="small muted">${esc(x.notes)}</span>` : ''}</td><td class="num">${num(x.expected_ugx)}${x.expected_usd ? `<br><span class="small muted">${usd(x.expected_usd)}</span>` : ''}</td><td class="num">${num(x.counted_ugx)}${x.counted_usd ? `<br><span class="small muted">${usd(x.counted_usd)}</span>` : ''}</td><td class="num ${x.variance_ugx ? 'err' : ''}">${num(x.variance_ugx)}</td><td class="small">${num(x.card_total)} / ${num(x.momo_total)} / ${num(x.bank_total)}</td><td>${pill(...CU_ST[x.status])}${x.verified_by_name ? `<br><span class="small muted">${esc(x.verified_by_name)}${x.verify_note ? ': ' + esc(x.verify_note) : ''}</span>` : ''}</td>
          <td class="right">${c.supervisor && x.user_id !== ME.id ? (x.status === 'submitted' ? `<button class="btn btn-sm btn-gold" data-action="cu-verify" data-id="${x.id}" data-var="${x.variance_ugx}">Check</button>` : `<button class="btn btn-sm btn-ghost" data-action="cu-reopen" data-id="${x.id}">Reopen</button>`) : ''}</td></tr>`).concat(c.not_cashed_up.map((u) => `<tr><td>${esc(u.full_name)}</td><td colspan="5" class="err">Took money but has not cashed up yet</td><td></td></tr>`)), 'No cash-ups yet.')}</div>` : '';
      return head('Each cashier counts their drawer at the end of the shift. Differences go to "Cash over & short"; a supervisor checks each cash-up.', dateForm) + mineCard + all;
    }
    if (t === 'banking') {
      const b = await GET('/finance/bankings');
      const P = b.position;
      return head('Cash taken to the bank, with the deposit slip. Dollars are credited at the bank\'s rate; the difference is an exchange gain or loss.', CAN['finance.manage'] || CAN['audit.run'] ? `<button class="btn btn-gold" data-action="bank-new">+ Record banking</button>` : '') + `
        <div class="grid g3 mb"><div class="card kpi"><span>Shillings to bank</span><b>${num(P.cash_ugx)}</b><small>cash on hand in the books</small></div><div class="card kpi"><span>Dollars in the safe</span><b>${usd(P.usd.usd)}</b><small>${P.usd.usd ? `worth ${ugx(P.usd.book_value)} (avg ${num(P.usd.average_rate)})` : ''}</small></div><div class="card kpi"><span>Petty cash</span><b>${num(P.petty)}</b><small>UGX</small></div></div>
        <div class="card">${table(['Date', 'Slip', 'Into', '#Shillings', 'Dollars', '#Exchange +/−', 'Deposited by', ''], b.list.map((x) => `<tr><td>${fdate(x.d)}</td><td><b>${esc(x.slip_no)}</b></td><td>${esc(x.account_name)}</td><td class="num">${num(x.ugx_amount)}</td><td>${x.usd_amount ? `${usd(x.usd_amount)} @ ${num(x.usd_rate)}` : ''}</td><td class="num ${x.fx_difference < 0 ? 'err' : ''}">${x.fx_difference ? num(x.fx_difference) : ''}</td><td>${esc(x.deposited_by || '')}</td><td class="right"><a class="btn btn-sm btn-ghost" href="#bankslip/${x.id}">Slip</a></td></tr>`), 'Nothing banked yet.')}</div>`;
    }
    if (t === 'petty') {
      const p = await GET('/finance/petty');
      return head('A fixed float. Each payment gets a voucher; when it runs low it is topped back up by exactly what was spent.', CAN['finance.manage'] ? `<div class="row"><button class="btn btn-ghost" data-action="petty-float" data-f="${p.float}">Set float</button><button class="btn btn-ghost" data-action="petty-topup" ${p.top_up_needed ? '' : 'disabled'}>Top up ${p.top_up_needed ? ugx(p.top_up_needed) : ''}</button><button class="btn btn-gold" data-action="petty-voucher">+ Voucher</button></div>` : '') + `
        <div class="grid g4 mb">${[['Float', p.float], ['In the box (books)', p.balance], ['Spent since top-up', p.spent_since_top_up], ['Top-up needed', p.top_up_needed]].map(([l, v]) => `<div class="card kpi"><span>${l}</span><b>${num(v)}</b><small>UGX</small></div>`).join('')}</div>
        <div class="card">${p.last_top_up ? `<p class="small muted">Last topped up ${fdate(p.last_top_up.d)} with ${ugx(p.last_top_up.amount)}.</p>` : ''}${table(['Voucher', 'Date', 'Paid to', 'For', 'Account', '#Amount', ''], p.vouchers.map((v) => `<tr><td><b>${esc(v.voucher_no || '')}</b></td><td>${fdate(v.d)}</td><td>${esc(v.payee)}</td><td>${esc(v.description)}</td><td>${esc(v.account_name)}</td><td class="num">${num(v.amount)}</td><td class="right"><button class="btn btn-sm btn-ghost" data-action="petty-print" data-v='${esc(JSON.stringify(v))}'>Print</button></td></tr>`), 'No vouchers since the last top-up.')}</div>`;
    }
    const r = await GET('/finance/rates');
    return head('The US dollar rate for guests paying cash in dollars. Set it each morning; until then dollar payments are refused.') + `
      <div class="card"><form class="form row" data-form="rate-set"><label>1 US dollar = <input class="search" type="number" min="100" step="0.01" name="rate" value="${r.today && r.today.date === SETTINGS.business_date ? r.today.rate : ''}" required> UGX for ${fdate(SETTINGS.business_date)}</label><button class="btn btn-gold">Save rate</button></form>
        ${r.today && r.today.date !== SETTINGS.business_date ? `<p class="small err">Today's rate is not set yet (last: ${num(r.today.rate)} on ${fdate(r.today.date)}).</p>` : ''}</div>
      <div class="card mt">${table(['Date', 'Rate (UGX per USD)', 'Set by'], r.history.map((x) => `<tr><td>${fdate(x.date)}</td><td class="num">${num(x.rate)}</td><td>${esc(x.set_by || '')}</td></tr>`), 'No rates yet.')}</div>`;
  };
  VIEWS.bankslip = async (id) => {
    const b = await GET(`/finance/bankings/${id}`);
    return `<div class="page-head no-print"><div><p class="sub"><a href="#cash">← Daily cash</a></p><h1 class="page">Banking slip ${esc(b.slip_no)}</h1></div><button class="btn btn-ghost" data-action="print">Print</button></div>
      ${letterhead('Cash banking', [['Slip', b.slip_no], ['Date', fdateLong(b.d)]])}
      <div class="card invoice">${table(['', '#Amount'], [`<tr><td>Uganda shillings</td><td class="num">${num(b.ugx_amount)}</td></tr>`, ...(b.usd_amount ? [`<tr><td>US dollars ${usd(b.usd_amount)} at the bank's rate of ${num(b.usd_rate)}</td><td class="num">${num(Math.round(b.usd_amount * b.usd_rate))}</td></tr>`, `<tr><td class="small muted">Exchange ${b.fx_difference >= 0 ? 'gain' : 'loss'} against the rates taken from guests</td><td class="num small muted">${num(b.fx_difference)}</td></tr>`] : []), `<tr class="total"><td>Credited to ${esc(b.account_name)}</td><td class="num">${num(b.ugx_amount + Math.round(b.usd_amount * (b.usd_rate || 0)))}</td></tr>`])}
        <dl class="kv mt"><dt>Deposited by</dt><dd>${esc(b.deposited_by || '')}</dd><dt>Recorded by</dt><dd>${esc(b.created_by_name || '')}</dd>${b.notes ? `<dt>Notes</dt><dd>${esc(b.notes)}</dd>` : ''}</dl>
        <div class="bank-sign"><span>Deposited by: ____________________</span><span>Checked by: ____________________</span></div></div>`;
  };
  OPS_FORMS['cash-date'] = (v) => { ui.q.cashDate = v.date; render(); };
  OPS_A['cu-sum'] = (_d, e) => { const f = e.target.closest('form'); let t = 0; for (const el of f.querySelectorAll('[name^=d_]')) t += Number(el.name.slice(2)) * Number(el.value || 0); f.querySelector('[data-cu-total]').textContent = num(t); };
  OPS_FORMS['cashup-submit'] = async (v) => {
    const denominations = Object.fromEntries(Object.entries(v).filter(([k, x]) => k.startsWith('d_') && Number(x)).map(([k, x]) => [k.slice(2), Number(x)]));
    if (!Object.keys(denominations).length && !Number(v.counted_usd) && !confirm('No cash counted. Submit a cash-up of zero?')) return;
    const r = await POST('/finance/cashups', { date: v.date, denominations: Object.keys(denominations).length ? denominations : undefined, counted_ugx: Object.keys(denominations).length ? undefined : 0, counted_usd: Number(v.counted_usd || 0), notes: v.notes });
    toast(r.variance_ugx ? `Cash-up submitted: ${r.variance_ugx > 0 ? 'over' : 'short'} by ${ugx(Math.abs(r.variance_ugx))}.` : 'Cash-up submitted: exact.', !!r.variance_ugx); render();
  };
  OPS_A['cu-verify'] = (d) => modal('Check cash-up', `<form class="form" data-form="ops-modal"><p>${Number(d.var) ? `Difference of <b>${ugx(Number(d.var))}</b>. Explain it before accepting.` : 'The count matches.'}</p><label>Note<input name="note" maxlength="300" ${Number(d.var) ? 'required' : ''}></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Mark as checked</button></div></form>`,
    async (v) => { await POST(`/finance/cashups/${d.id}/verify`, { note: v.note }); return 'Cash-up checked.'; });
  OPS_A['cu-reopen'] = async (d) => { const note = prompt('Why reopen this cash-up?'); if (note === null) return; await POST(`/finance/cashups/${d.id}/verify`, { reopen: true, note }); toast('Reopened.'); render(); };
  OPS_A['bank-new'] = async () => {
    const [b, all] = await Promise.all([GET('/finance/bankings'), accts(true)]);
    const P = b.position;
    modal('Record banking', `<form class="form" data-form="ops-modal"><p class="small muted">In the books: ${ugx(P.cash_ugx)} cash${P.usd.usd ? ` and ${usd(P.usd.usd)}` : ''}.</p>
      <div class="three"><label>Deposit slip number *<input name="slip_no" required maxlength="40"></label><label>Into<select name="to_account">${cashOpts(all.filter((a) => !['1000', '1001', '1005'].includes(a.code)), '1030')}</select></label><label>Date<input type="date" name="date" value="${SETTINGS.business_date}" max="${SETTINGS.business_date}"></label></div>
      <div class="three"><label>Shillings banked<input type="number" min="0" step="1" name="ugx_amount" value="${P.cash_ugx > 0 ? P.cash_ugx : ''}"></label><label>Dollars banked<input type="number" min="0" step="0.01" name="usd_amount" value="${P.usd.usd || ''}"></label><label>Bank's rate for the dollars<input type="number" min="0" step="0.01" name="usd_rate"></label></div>
      <div class="two"><label>Deposited by<input name="deposited_by" maxlength="80" value="${esc(ME.full_name)}"></label><label>Notes<input name="notes" maxlength="300"></label></div>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Record banking</button></div></form>`,
    async (v) => { const x = await POST('/finance/bankings', { ...v, ugx_amount: Number(v.ugx_amount || 0), usd_amount: Number(v.usd_amount || 0), usd_rate: Number(v.usd_rate || 0) }); location.hash = `#bankslip/${x.id}`; return 'Banking recorded.'; });
  };
  OPS_A['petty-float'] = (d) => modal('Petty cash float', `<form class="form" data-form="ops-modal"><label>Float (UGX)<input type="number" min="0" step="1000" name="float" value="${d.f}" required></label><p class="small muted">The amount kept in the petty cash box when it is full.</p><div class="actions">${cancelBtn}<button class="btn btn-gold">Save</button></div></form>`,
    async (v) => { await PUT('/finance/petty/float', { float: Number(v.float) }); return 'Float saved.'; });
  OPS_A['petty-topup'] = async () => {
    const all = await accts(true);
    modal('Top up petty cash', `<form class="form" data-form="ops-modal"><label>From<select name="from_account">${cashOpts(all.filter((a) => a.code !== '1005' && a.code !== '1001'), '1030')}</select></label><div class="actions">${cancelBtn}<button class="btn btn-gold">Top up to the float</button></div></form>`,
      async (v) => { const t = await POST('/finance/petty/top-up', v); return `Topped up with ${ugx(t.amount)}.`; });
  };
  OPS_A['petty-voucher'] = async () => {
    const all = await accts();
    const exp = all.filter((a) => a.type === 'expense' && a.active !== false);
    modal('Petty cash voucher', `<form class="form" data-form="ops-modal"><div class="two"><label>Paid to *<input name="payee" required maxlength="120"></label><label>Amount (UGX) *<input type="number" min="1" name="amount" required></label></div>
      <label>What for *<input name="description" required maxlength="200" placeholder="e.g. Bread for breakfast, taxi for laundry pickup"></label>
      <div class="three"><label>Expense account<select name="account_code">${opts(exp.map((a) => [a.code, `${a.code} ${a.name}`]), '6900')}</select></label><label>VAT on the receipt<input type="number" min="0" name="vat" value="0"></label><label>Receipt number<input name="reference" maxlength="80"></label></div>
      <div class="actions">${cancelBtn}<button class="btn btn-gold">Pay from petty cash</button></div></form>`,
    async (v) => { const e = await POST('/finance/expenses', { ...v, paid_from: '1005', amount: Number(v.amount), vat: Number(v.vat || 0) }); return `Voucher ${esc(e.voucher_no)} recorded.`; });
  };
  OPS_A['petty-print'] = (d) => { const v = JSON.parse(d.v); modal(`Petty cash voucher ${v.voucher_no}`, `<div class="receipt" id="receipt"><h3>${esc(SETTINGS.legal_name || SETTINGS.property_name)}</h3><p class="center"><b>PETTY CASH VOUCHER ${esc(v.voucher_no)}</b></p>
    <div class="row2"><span>Date</span><span>${fdate(v.d)}</span></div><div class="row2"><span>Paid to</span><span>${esc(v.payee)}</span></div><div class="row2"><span>For</span><span>${esc(v.description)}</span></div><div class="row2"><span>Account</span><span>${esc(v.account_name)}</span></div><hr><div class="row2"><span>AMOUNT (UGX)</span><span>${num(v.amount)}</span></div><hr>
    <p>Received by: ______________</p><p>Approved by: ______________</p></div><div class="actions mt">${cancelBtn.replace('Cancel', 'Close')}<button type="button" class="btn btn-gold" data-action="print-receipt">Print</button></div>`); };
  OPS_FORMS['rate-set'] = async (v) => { await PUT('/finance/rates', { rate: Number(v.rate) }); toast('Rate saved.'); render(); };

  Object.assign(A, OPS_A); Object.assign(FORMS, OPS_FORMS);

  function showSecret(code, secret) {
    modal('Channel secret', `<p>Give this secret to the channel provider. It signs every message in both directions. <b>It is shown only once.</b></p>
      <p><code class="mono">${esc(secret)}</code></p><p>Bookings address for the provider:<br><code class="mono">${esc(location.origin)}/api/channels/${esc(code)}/inbound</code></p><div class="actions"><button class="btn btn-gold" data-action="close-modal">Done</button></div>`);
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]'); if (!el) return;
    const fn = A[el.dataset.action]; if (!fn) return;
    e.preventDefault();
    try { await fn(el.dataset, e); } catch (err) { if (err.message !== 'Signed out') toast(esc(err.message), true); }
  });
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-form]'); if (!form) return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('button:not([type=button])'); if (btn) btn.disabled = true;
    try {
      if (FORMS[form.dataset.form]) await FORMS[form.dataset.form](v, form, e.submitter);
      else if (modalSubmit) { const msg = await modalSubmit(v); closeModal(); if (msg) toast(msg); await refresh(); }
    } catch (err) { if (err.message !== 'Signed out') formErr(form, err.message); } finally { if (btn && document.contains(btn)) btn.disabled = false; }
  });
  document.addEventListener('change', (e) => { const k = e.target.dataset?.change; if (k && A[k]) Promise.resolve(A[k](e.target.dataset, e)).catch((err) => toast(esc(err.message), true)); });
  document.addEventListener('change', async (e) => {
    if (e.target.dataset.action !== 'outlet-store') return;
    try { await PUT(`/inventory/outlets/${e.target.dataset.id}/store`, { store_id: e.target.value ? Number(e.target.value) : null }); toast('Outlet updated.'); INVS = null; } catch (err) { toast(esc(err.message), true); }
  });
  document.addEventListener('change', async (e) => {
    if (e.target.dataset.action !== 'rec-tick') return;
    try { await PUT(`/finance/reconciliations/${e.target.dataset.rec}/lines`, { line_ids: [Number(e.target.dataset.line)], cleared: e.target.checked }); render(); } catch (err) { toast(esc(err.message), true); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.dataset.action !== 'dept-filter') return;
    ui.q[e.target.dataset.key] = e.target.value; render();
  });
  document.addEventListener('input', (e) => { if (e.target.dataset.calc === 'tender' || e.target.closest('form[data-form=pay-check]')) updatePayCalc(); });
  document.addEventListener('change', (e) => { if (e.target.closest('form[data-form=pay-check]')) updatePayCalc(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  window.addEventListener('hashchange', () => { closeModal(); render().then(() => $('#view')?.focus({ preventScroll: true })); window.scrollTo(0, 0); });

  async function boot() {
    try {
      const me = await GET('/auth/me'); ME = me.user; SETTINGS = me.settings; MFA = me.mfa || {};
      const meta = await GET('/meta'); CAN = meta.can; for (const r of meta.role_list || []) ROLE[r.key] = r.name;
      CAN['cash.view'] = ['payments.post', 'amenities.sell', 'events.manage', 'finance.view', 'audit.run'].some((p) => CAN[p]);
      CAN['reports.library'] = ['reservations.view', 'finance.view', 'accounts.view', 'inventory.view', 'events.view', 'reports.view', 'pos.manage', 'amenities.sell', 'amenities.manage', 'hr.view', 'marketing.manage', 'maintenance.report', 'assets.manage'].some((p) => CAN[p]);
      if (MFA.setup_needed) { await renderForcedSetup(); return; }
      if (ME.role === 'housekeeping' && !location.hash) history.replaceState(null, '', '#housekeeping');
      if (!DEMO) DEMO = await GET('/demo-info').catch(() => ({}));
      shell(); await render();
      clearInterval(ui.badgeTimer); if (CAN['messages.use']) ui.badgeTimer = setInterval(() => { if (ME && route().r !== 'inbox') updateWaBadge(); }, 30000);
    } catch (e) { if (e.message !== 'Signed out') renderLogin(); }
  }
  // initial load: show login if not signed in
  fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => (r.ok ? boot() : renderLogin())).catch(() => APP.offlineScreen());
})();

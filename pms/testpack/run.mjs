// Plays December 2026 at Amaya Hotel & Luxury Suites through the real system and records it (see december.mjs).
import {
  as, S, newDay, days, results, L, R, G, ugx, fmt, addDays, D, book, checkIn, settleAndCheckOut, cleanRooms, charge, bill, shift, closeShift, balanceOf,
  STAFF, EXTRA_EMPLOYEES, COMPANIES, NEW_SUPPLIERS, SUPPLIER_TIN, RATES, PASSWORD, HOTEL, startSystem, fs, path, here,
} from './december.mjs';

const { pool, server } = await startSystem();
const out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const takers = new Set(); // front-office people who took money today (they cash up)
const departedToday = [];
const takeNote = (who) => takers.add(who);

try {
  /* ================================================================== */
  /*  DAY 0: SET-UP (Monday 30 November 2026)                           */
  /* ================================================================== */
  newDay('2026-11-30', 'Set-up: the hotel as it is before December starts');
  const admin = await as('admin');
  await admin.post('/demo/mark-test', { confirm: HOTEL });
  S('admin', 'Settings → Sample data', 'Mark the system as a test period', [['Type to confirm', HOTEL]], 'Everything you enter in this pack can be removed in one step afterwards (Settings → Sample data → Remove). Rooms, rates, menus, users and settings stay.');
  await admin.put('/settings/letterhead', { legal_name: 'Amaya Hotels Ltd (TEST)', tin: '1009876543', address: 'Plot 10, Kampala (test address)', contact_phone: '+256 700 000 000', contact_email: 'reservations@amaya.example', website: 'amaya.azelitech.com', invoice_footer: 'Payments: Test Bank Uganda, account 0000000000 (test details)' });
  S('admin', 'Settings → Property & letterhead', 'Letterhead for invoices', [['Registered name', 'Amaya Hotels Ltd (TEST)'], ['TIN', '1009876543'], ['Address', 'Plot 10, Kampala (test address)'], ['Phone', '+256 700 000 000'], ['Email', 'reservations@amaya.example'], ['Website', 'amaya.azelitech.com'], ['Invoice note', 'Payments: Test Bank Uganda, account 0000000000 (test details)']]);

  // rooms: Amaya's layout, then remove the starter rooms and types
  const csv = fs.readFileSync(path.join(here, '../src/presets/amaya-rooms.csv'), 'utf8');
  const imp = await admin.post('/rooms/import', { text: csv, replace: true });
  S('admin', 'Settings → Room types & rooms → Set up many rooms at once', 'Load Amaya\'s 36 rooms', [['Button', 'Fill in Amaya Hotel & Luxury Suites'], ['Tick', 'This is the full list'], ['Then', 'Save rooms']]).result = `${imp.rooms} rooms saved`;
  for (const r of (await admin.get('/rooms')).filter((x) => !x.active)) await admin.del(`/rooms/${r.id}`);
  for (const t of (await admin.get('/room-types')).filter((x) => !x.active)) await admin.del(`/room-types/${t.id}`);
  S('admin', 'Settings → Room types & rooms', 'Delete the old starter rooms and room types', [['Rooms', 'every room showing "In service: No" → Delete'], ['Room types', 'every room type showing "On sale: No" → Delete']], 'If the system started with sample rooms 106–110 and 206–210 and the types Standard Room / Executive Suite, these are what you delete.');
  const OCC = { SCV: 2, SPV: 2, SSP: 3, DLX: 2, EXE: 2, TWN: 2, PH: 4 };
  for (const t of await admin.get('/room-types')) {
    L.types[t.code] = t;
    await admin.put(`/room-types/${t.id}`, { name: t.name, base_rate: RATES[t.code], max_occupancy: OCC[t.code], active: true, category: t.category, bed_type: t.code === 'TWN' ? 'twin' : t.code === 'PH' ? 'king' : undefined, sort: t.sort });
  }
  for (const t of await admin.get('/room-types')) L.types[t.code] = t;
  S('admin', 'Settings → Room types & rooms → Edit each room type', 'Test nightly rates (VAT included)', Object.entries(RATES).map(([c, r]) => [L.types[c].name, `${ugx(r)} · max guests ${OCC[c]}`]), 'These are test prices. Put in Amaya\'s real prices before going live.');
  for (const r of await admin.get('/rooms')) L.rooms[r.number] = r.id;
  const plans = await admin.get('/distribution/rate-plans');
  L.plans = Object.fromEntries(plans.map((p) => [p.code, p.id])); L.planNames = Object.fromEntries(plans.map((p) => [p.code, `${p.name}${Number(p.discount_pct) ? ` (${Number(p.discount_pct)}% off)` : ''}`]));
  S('admin', 'Rate plans', 'Check the starter rate plans are there', plans.map((p) => [p.code, `${p.name}${Number(p.discount_pct) ? `, ${Number(p.discount_pct)}% off` : ''}${p.min_stay > 1 ? `, at least ${p.min_stay} nights` : ''}`]));

  // users
  const UDEPT = { Management: 'Management', 'Front Office': 'Front office', Finance: 'Finance', 'HR & Administration': 'HR', Kitchen: 'Kitchen', Restaurant: 'Food & beverage', Bar: 'Food & beverage', Housekeeping: 'Housekeeping', Maintenance: 'Maintenance' };
  for (const [username, full, role, dept, job] of STAFF) await admin.post('/users', { username, full_name: full, role, password: PASSWORD, department: username === 'store.peter' ? 'Stores' : UDEPT[dept], job_title: job });
  S('admin', 'Users → + New user (one per person)', `Create ${STAFF.length} staff sign-ins`, STAFF.map(([u, n, r]) => [u, `${n} · role ${r.replace(/_/g, ' ')}`]), `Password for every test user: ${PASSWORD}. Department and job title as shown on each person in the Employees step below.`);
  const users = await admin.get('/users');
  const uid = Object.fromEntries(users.map((u) => [u.username, u.id]));

  // HR: employees
  const hr = await as('hr.agnes');
  const nok = ['Spouse', 'Mother', 'Father', 'Brother', 'Sister'];
  let n = 0;
  for (const [username, full, , dept, job, salary, pay, start] of STAFF) {
    const [first, ...rest] = full.split(' ');
    const e = await hr.post('/hr/employees', { first_name: first, last_name: rest.join(' '), gender: ['Claire', 'Joan', 'Ruth', 'Agnes', 'Sharon', 'Florence', 'Betty'].includes(first) ? 'female' : 'male', date_of_birth: `19${88 + (n % 10)}-0${1 + (n % 9)}-1${n % 9}`,
      phone: `+256 77${n} 100 ${String(100 + n).slice(-3)}`, department: dept, job_title: job, employment_type: 'permanent', start_date: start, basic_salary: salary, housing_allowance: salary >= 1400000 ? 200000 : 0, transport_allowance: 100000,
      pay_method: pay, bank_name: pay === 'bank' ? 'Test Bank Uganda' : null, bank_account: pay === 'bank' ? `01${String(1000000 + n * 7351)}` : null, momo_number: pay === 'mobile_money' ? `077${String(2000000 + n * 1111).slice(-7)}` : null,
      tin: `10${String(20000000 + n * 1371)}`, nssf_no: `NS${String(100000 + n * 77)}`, nin: `C${n % 2 ? 'F' : 'M'}9${n}0${String(100000 + n * 13)}TEST`.slice(0, 14),
      user_id: uid[username], next_of_kin_name: `Relative of ${first}`, next_of_kin_relation: nok[n % 5], next_of_kin_phone: `+256 70${n % 10} 555 ${String(200 + n)}`,
      probation_end: username === 'fo.brian' ? '2026-12-31' : null, contract_end: username === 'wait.eric' ? '2026-12-20' : null, annual_leave_days: 21 });
    L.employees[username] = e.id; n++;
  }
  for (const [first, last, dept, job, salary, pay, start] of EXTRA_EMPLOYEES) {
    const e = await hr.post('/hr/employees', { first_name: first, last_name: last, gender: first === 'Grace' ? 'female' : 'male', department: dept, job_title: job, employment_type: dept === 'Security' ? 'contract' : 'permanent', start_date: start, basic_salary: salary, transport_allowance: 50000, pay_method: pay, momo_number: pay === 'mobile_money' ? '0772333444' : null, contract_end: dept === 'Security' ? '2027-06-30' : null, probation_end: start > '2026-09-01' ? '2027-02-02' : null });
    L.employees[`${first} ${last}`] = e.id;
  }
  S('hr.agnes', 'Employees → + Employee', `Enter ${STAFF.length + EXTRA_EMPLOYEES.length} employees`, [
    ...STAFF.map(([u, nm, , dept, job, sal, pay, start]) => [nm, `${dept} · ${job} · basic ${ugx(sal)}${sal >= 1400000 ? ' + housing 200,000' : ''} + transport 100,000 · paid by ${pay.replace('_', ' ')} · started ${start} · sign-in ${u}`]),
    ...EXTRA_EMPLOYEES.map(([f, l, dept, job, sal, pay, start]) => [`${f} ${l}`, `${dept} · ${job} · basic ${ugx(sal)} + transport 50,000 · paid by ${pay.replace('_', ' ')} · started ${start}${dept === 'Security' ? ' · contract until 30 Jun 2027' : ''}`]),
  ], 'Also fill in: NSSF number, TIN, next of kin (any test values). Brian Okello: end of probation 31 Dec 2026. Eric Lubega: contract ends 20 Dec 2026 (the Alerts tab will warn you).');

  // roster: front office and F&B for the first week
  const shifts = (await hr.get('/hr/setup')).shifts;
  const SH = Object.fromEntries(shifts.map((s) => [s.code, s.id]));
  const week = (from) => [...Array(7)].map((_, i) => addDays(from, i));
  const pattern = { 'fom.claire': ['D', 'D', 'D', 'D', 'D', 'off', 'off'], 'fo.brian': ['M', 'M', 'M', 'M', 'off', 'M', 'M'], 'fo.joan': ['E', 'E', 'off', 'E', 'E', 'E', 'E'], 'night.moses': ['N', 'N', 'N', 'off', 'N', 'N', 'N'], 'wait.sharon': ['E', 'E', 'E', 'E', 'off', 'E', 'E'], 'wait.eric': ['E', 'off', 'E', 'E', 'E', 'E', 'E'] };
  const entries = [];
  for (const [u, pat] of Object.entries(pattern)) week('2026-11-30').forEach((d, i) => entries.push({ employee_id: L.employees[u], date: d, shift_id: pat[i] === 'off' ? 'off' : SH[pat[i]] }));
  await hr.put('/hr/roster', { entries });
  S('hr.agnes', 'Rosters (week of 30 Nov)', 'Roster the front office and F&B team', Object.entries(pattern).map(([u, p]) => [STAFF.find((s) => s[0] === u)[1], p.map((x, i) => `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]} ${x}`).join(' · ')]), 'Shifts: M Morning 07–15, E Evening 15–23, N Night 23–07, D Day (office) 08–17. Each Monday this month: Rosters → Copy last week.');

  // companies
  const acc = await as('acc.ruth');
  for (const c of COMPANIES) { const x = await acc.post('/finance/companies', { ...c, address: 'Kampala (test)' }); L.companies[c.name] = x; }
  S('acc.ruth', 'Company accounts → + Company', 'Open 4 company (city ledger) accounts', COMPANIES.map((c) => [c.name, `TIN ${c.tin} · ${c.industry} · credit limit ${ugx(c.credit_limit)} · ${c.terms_days} days · discount ${c.discount_pct}% · ${c.contact}, ${c.phone}, ${c.email}`]));

  // suppliers
  const store = await as('store.peter');
  for (const s of (await store.get('/inventory/setup')).suppliers) { if (SUPPLIER_TIN[s.name]) await store.put(`/inventory/suppliers/${s.id}`, { ...s, tin: SUPPLIER_TIN[s.name] }); }
  for (const s of NEW_SUPPLIERS) await store.post('/inventory/suppliers', s);
  for (const s of (await store.get('/inventory/setup')).suppliers) L.suppliers[s.name] = s.id;
  S('store.peter', 'Purchasing → Suppliers', 'Add supplier TINs and 4 new suppliers', [...Object.entries(SUPPLIER_TIN).map(([nm, tin]) => [nm, `existing: add TIN ${tin}`]), ...NEW_SUPPLIERS.map((s) => [s.name, `new: ${s.contact}, ${s.phone}, TIN ${s.tin}`])]);

  // opening balances
  await acc.post('/finance/journals', { description: 'Opening balances: bank and cash float (test)', lines: [{ account_code: '1030', debit: 80000000 }, { account_code: '1000', debit: 1500000 }, { account_code: '3000', credit: 81500000 }] });
  S('acc.ruth', 'Trial balance & journal → + Journal', 'Opening balances', [['Debit 1030 Bank', '80,000,000'], ['Debit 1000 Cash on hand', '1,500,000 (cash float)'], ['Credit 3000 Owner\'s equity', '81,500,000'], ['Description', 'Opening balances: bank and cash float (test)']]);

  // stores and opening stock
  const invSetup = await store.get('/inventory/setup');
  for (const st of invSetup.stores) L.stores[st.name] = st.id;
  for (const it of invSetup.items) L.items[it.code] = it.id;
  const OPEN = { CHK: [20, 17000], BEEF: [8, 30000], GOAT: [10, 21000], TIL: [20, 8500], RICE: [50, 4200], FLOUR: [25, 3500], EGG: [300, 450], MATOKE: [10, 24000], VEG: [30, 3800], POT: [50, 2800], FRUIT: [20, 4800], OIL: [20, 9000], COFFEE: [5, 38000],
    LAGER: [120, 4100], SODA: [96, 1400], WATER: [120, 850], WINE: [24, 36000], WARAGI: [6, 27000], TONIC: [48, 1900], SOAP: [200, 600], TISSUE: [200, 1200], DETERG: [20, 7500], BULB: [30, 9000] };
  await store.post('/inventory/receipts', { is_opening: true, store_id: L.stores['Main store'], invoice_ref: 'Opening stock 30 Nov', lines: Object.entries(OPEN).map(([code, [qty, cost]]) => ({ item_id: L.items[code], qty, unit_cost: cost })) });
  S('store.peter', 'Purchasing → Receive goods → Opening stock (Main store)', 'Opening stock count', Object.entries(OPEN).map(([code, [q, c]]) => [code, `${q} @ ${ugx(c)}`]), 'Quantities and costs per unit in UGX. Reference: "Opening stock 30 Nov".');

  // fixed assets
  const gm = await as('gm.daniel');
  const ASSETS = [['Hotel van (Toyota Hiace)', 'vehicle', '2025-01-15', 95000000, 5, 'Car park'], ['Kitchen equipment', 'kitchen', '2025-01-10', 48000000, 8, 'Kitchen'], ['Standby generator 100 kVA', 'equipment', '2025-01-10', 62000000, 10, 'Generator house'], ['Room furniture (36 rooms)', 'furniture', '2025-01-05', 180000000, 10, 'Rooms'], ['Computers & front office equipment', 'it', '2025-02-01', 14000000, 3, 'Front office']];
  for (const [name, category, date, cost, years, loc] of ASSETS) await gm.post('/ops/assets', { name, category, purchase_date: date, cost, useful_life_years: years, residual_value: 0, location: loc, funding: 'opening' });
  S('gm.daniel', 'Assets → + Asset', 'Register 5 fixed assets (opening balances)', ASSETS.map(([nm, cat, d, c, y, loc]) => [nm, `${cat} · bought ${d} · cost ${ugx(c)} · ${y} years · ${loc} · "Already owned (opening balance)"`]));

  // petty cash, exchange rate
  await acc.put('/finance/petty/float', { float: 500000 });
  await acc.post('/finance/petty/top-up', { from_account: '1030' });
  S('acc.ruth', 'Daily cash → Petty cash', 'Petty cash float', [['Set float', '500,000'], ['Top up', 'from 1030 Bank']]);
  await (await as('fom.claire')).put('/finance/rates', { rate: 3725 });
  S('fom.claire', 'Daily cash → Exchange rate', 'US dollar rate', [['1 USD', '3,725 UGX']], 'Set the rate every Monday and on any day a guest pays in dollars.');
  await (await as('night.moses')).post('/night-audit');
  S('night.moses', 'Night audit', 'Run the night audit', [], 'With no guests it finishes at once. The business date becomes Tue 1 Dec 2026.');
  results.setup = { rooms: imp.rooms, users: STAFF.length, employees: STAFF.length + EXTRA_EMPLOYEES.length, companies: COMPANIES.length };

  /* ================================================================== */
  /*  THE MONTH                                                         */
  /* ================================================================== */
  const fo = (d) => (d % 2 ? 'fo.brian' : 'fo.joan'); // who is on the desk
  const cashUp = async (date) => {
    const night = await as('night.moses');
    for (const who of takers) {
      const c = await as(who);
      const m = (await c.get('/finance/cashups')).mine;
      const e = m.expected;
      if (!e.cash_ugx && !e.cash_usd && !e.card && !e.mobile_money && !e.bank_transfer) continue;
      const short = date === D(12) && who === 'fo.joan' ? 10000 : 0;
      const counted = e.cash_ugx - short;
      const cu = await c.post('/finance/cashups', { counted_ugx: counted, counted_usd: e.cash_usd, notes: short ? 'Counted twice' : undefined });
      S(who, 'Daily cash → Cash-ups → My cash-up', 'End-of-shift cash-up', [['Cash counted (UGX)', ugx(counted)], e.cash_usd && ['US dollars counted', `USD ${e.cash_usd}`]], short ? 'This one is 10,000 short on purpose: the supervisor must give a reason to accept it.' : 'Count the drawer: it should match what the system expects.').result = cu.variance_ugx ? `Short ${ugx(-cu.variance_ugx)}` : 'Exact';
      await night.post(`/finance/cashups/${cu.id}/verify`, { note: cu.variance_ugx ? 'Shortage deducted from the cashier per policy' : undefined });
      S('night.moses', 'Daily cash → Cash-ups → All cashiers → Check', `Check ${who}'s cash-up`, cu.variance_ugx ? [['Note', 'Shortage deducted from the cashier per policy']] : []);
    }
    takers.clear();
  };
  const audit = async (date) => {
    for (const who of ['wait.sharon', 'wait.eric']) await closeShift(who, { short: date === D(13) && who === 'wait.eric' ? 2000 : 0 });
    await cashUp(date);
    const night = await as('night.moses');
    await night.post('/night-audit');
    S('night.moses', 'Night audit', 'Run the night audit', [], 'Posts tonight\'s room charges, marks no-shows and moves the business date to the next day.');
    const d = await (await as('acc.ruth')).get(`/finance/daily?date=${date}`);
    const rev = (code) => d.revenue.find((r) => r.code === code)?.net || 0;
    days[days.length - 1].checks = [['Rooms sold', `${d.rooms.sold} of ${d.rooms.sellable} (${d.rooms.occupancy}%)`], ['Room revenue (before VAT)', ugx(rev('4000'))], ['F&B revenue (before VAT)', ugx(rev('4100'))], ['All revenue incl. VAT', ugx(d.revenue_gross)], ['Money taken', ugx(d.takings_total)], ['Cash on hand (UGX) at close', ugx(d.cash.find((c) => c.code === '1000').closing)]];
    results.daily.push({ date, rooms_sold: d.rooms.sold, occupancy: d.rooms.occupancy, adr: d.rooms.adr, room_revenue: rev('4000'), fnb_revenue: rev('4100'), revenue_gross: d.revenue_gross, takings: d.takings_total });
  };
  const pay = async (who, key, method, amount, extra = {}) => {
    const c = await as(who);
    await c.post(`/reservations/${R[key].id}/payments`, { method, amount, ...extra });
    takeNote(who);
    S(who, 'Reservation → Take payment', `Payment from ${G[R[key].guest].first_name} ${G[R[key].guest].last_name}`, [['Amount', ugx(amount)], ['Method', method.replace('_', ' ')], extra.reference && ['Reference', extra.reference]]);
  };
  const out_ = async (who, key, method, extra) => { const room = await settleAndCheckOut(who, key, method, extra); if (!['company_account'].includes(method)) takeNote(who); departedToday.push(room); };
  const rateDay = async (rate) => { await (await as('fom.claire')).put('/finance/rates', { rate }); S('fom.claire', 'Daily cash → Exchange rate', 'Today\'s US dollar rate', [['1 USD', `${ugx(rate)} UGX`]]); };
  const bank = async (date, { usd = false, rate } = {}) => {
    const c = await as('acc.ruth');
    const pos = (await c.get('/finance/bankings')).position;
    const ugxAmt = Math.max(0, pos.cash_ugx - 1500000); // keep the float
    if (ugxAmt < 50000 && !usd) return;
    const slip = `TB-${date.slice(5).replace('-', '')}`;
    const b = await c.post('/finance/bankings', { slip_no: slip, ugx_amount: ugxAmt, usd_amount: usd ? pos.usd.usd : 0, usd_rate: usd ? rate : 0, deposited_by: 'Ruth Namubiru' });
    S('acc.ruth', 'Daily cash → Banking → + Record banking', 'Bank the cash takings (keep the 1,500,000 float)', [['Slip number', slip], ['Shillings banked', ugx(ugxAmt)], usd && ['Dollars banked', `USD ${pos.usd.usd} at the bank's rate ${ugx(rate)}`]]).result = usd ? `Exchange ${b.fx_difference >= 0 ? 'gain' : 'loss'} ${ugx(Math.abs(b.fx_difference))}` : 'Banked';
  };
  const settleCards = async () => {
    const c = await as('acc.ruth');
    const a = (await c.get('/finance/accounts')).find((x) => x.code === '1010');
    const amt = Number(a.balance);
    if (amt <= 0) return;
    const fee = Math.round(amt * 0.03);
    await c.post('/finance/transfers', { from_account: '1010', to_account: '1030', amount: amt, fee, description: 'Card settlement from the bank (3% fee)' });
    S('acc.ruth', 'Expenses & transfers → Transfers → + Transfer', 'Card settlement received in the bank', [['From', '1010 Card clearing'], ['To', '1030 Bank'], ['Amount', ugx(amt)], ['Fee', `${ugx(fee)} (3%)`]]);
  };
  const sweepMomo = async () => {
    const c = await as('acc.ruth');
    const a = (await c.get('/finance/accounts')).find((x) => x.code === '1020');
    const amt = Number(a.balance) - 500000; // keep 500,000 on the merchant wallet for refunds and ads
    if (amt <= 0) return;
    const fee = Math.round(amt * 0.01);
    await c.post('/finance/transfers', { from_account: '1020', to_account: '1030', amount: amt, fee, description: 'Mobile money to bank (1% fee)' });
    S('acc.ruth', 'Expenses & transfers → Transfers → + Transfer', 'Move mobile money to the bank (keep 500,000 on the wallet)', [['From', '1020 Mobile money'], ['To', '1030 Bank'], ['Amount', ugx(amt)], ['Fee', `${ugx(fee)} (1%)`]]);
  };
  const reqn = async (who, dept, from, to, lines, approver = 'fnb.ivan') => {
    const c = await as(who);
    const rq = await c.post('/inventory/requisitions', { department: dept, from_store_id: L.stores[from], to_store_id: to ? L.stores[to] : undefined, lines: lines.map(([code, qty]) => ({ item_id: L.items[code], qty })) });
    await (await as(approver)).post(`/inventory/requisitions/${rq.id}/approve`);
    await (await as('store.peter')).post(`/inventory/requisitions/${rq.id}/issue`);
    S(who, 'Requisitions → + Requisition', `${dept} requisition`, [['From → to', `${from} → ${to || 'used by the department'}`], ['Items', lines.map(([c2, q]) => `${q} ${c2}`).join(', ')], ['Approve', approver], ['Issue', 'store.peter']]);
  };
  const purchase = async (supplier, lines, ref) => {
    const st = await as('store.peter');
    const po = await st.post('/inventory/purchase-orders', { supplier_id: L.suppliers[supplier], store_id: L.stores['Main store'], lines: lines.map(([code, qty, cost]) => ({ item_id: L.items[code], qty, unit_cost: cost })) });
    await (await as('gm.daniel')).post(`/inventory/purchase-orders/${po.id}/approve`);
    S('store.peter', 'Purchasing → + Purchase order (gm.daniel approves)', `Order from ${supplier}`, [['Items', lines.map(([c2, q, p]) => `${q} ${c2} @ ${ugx(p)}`).join(', ')], ['Total', ugx(lines.reduce((a, [, q, p]) => a + q * p, 0))]]);
    return { po, lines, ref, supplier };
  };
  const receive = async (p) => {
    const st = await as('store.peter');
    const grn = await st.post('/inventory/receipts', { po_id: p.po.id, invoice_ref: p.ref, lines: p.lines.map(([code, qty, cost]) => ({ item_id: L.items[code], qty, unit_cost: cost })) });
    S('store.peter', 'Purchasing → Receive goods (against the order)', `Receive the ${p.supplier} delivery`, [['Delivery note / invoice', p.ref], ['Quantities', 'as ordered']]);
    const a = await as('acc.ruth');
    const bill_ = await a.post('/finance/bills', { supplier_id: L.suppliers[p.supplier], bill_number: p.ref, kind: 'stock', grn_ids: [grn.id] });
    S('acc.ruth', 'Suppliers & bills → + Bill → Stock delivery', `Bill from ${p.supplier}`, [['Bill number', p.ref], ['Delivery', 'tick the delivery just received']]).result = `Owed ${ugx(bill_.total)}`;
    p.bill = bill_;
    return p;
  };
  const expenseBill = async (supplier, number, account, desc, net, vat) => {
    const a = await as('acc.ruth');
    const b = await a.post('/finance/bills', { supplier_id: L.suppliers[supplier], bill_number: number, kind: 'expense', lines: [{ account_code: account, description: desc, amount: net + vat, vat }] });
    S('acc.ruth', 'Suppliers & bills → + Bill → Expense', `Bill from ${supplier}`, [['Bill number', number], ['Account', account], ['What for', desc], ['Amount incl. VAT', ugx(net + vat)], ['VAT', ugx(vat)]]);
    return b;
  };
  const paySupplier = async (supplier, bills, account = '1030', reference, part = 1) => {
    const a = await as('acc.ruth');
    const allocations = bills.map((b) => ({ bill_id: b.id, amount: Math.round(Number(b.total) * part) }));
    const amount = allocations.reduce((s, x) => s + x.amount, 0);
    await a.post('/finance/supplier-payments', { supplier_id: L.suppliers[supplier], account_code: account, amount, reference, allocations });
    S('acc.ruth', 'Suppliers & bills → supplier → + Payment', `Pay ${supplier}${part < 1 ? ' (half)' : ''}`, [['From', account === '1030' ? '1030 Bank' : account], ['Amount', ugx(amount)], ['Reference', reference], ['Against', bills.map((b) => b.bill_number).join(', ')]]);
  };
  const expense = async (who, account, from, amount, payee, description, vat = 0) => {
    const a = await as(who);
    const e = await a.post('/finance/expenses', { account_code: account, paid_from: from, amount, payee, description, vat });
    S(who, from === '1005' ? 'Daily cash → Petty cash → + Voucher' : 'Expenses & transfers → + Record payment', from === '1005' ? `Petty cash voucher ${e.voucher_no}` : `Pay ${payee}`, [['Paid to', payee], ['What for', description], ['Account', account], ['From', from], ['Amount', ugx(amount)], vat && ['VAT', ugx(vat)]]);
    return e;
  };
  const spa = async (who, amenity, key, { therapist, room, qty = 1, time = '10:00', settle = 'room', guest }) => {
    const c = await as(who);
    const body = { amenity_id: L.amenities[amenity], qty, start_time: time, reservation_id: key ? R[key].id : undefined, guest_name: guest, therapist_id: therapist ? L.therapists[therapist] : undefined, spa_room_id: room ? L.spaRooms[room] : undefined };
    const ab = await c.post('/ops/amenity-bookings', body);
    await c.post(`/ops/amenity-bookings/${ab.id}/complete`, { settle_by: settle });
    S(who, 'Amenities & services → + Book a service, then Done', `${amenity}${key ? ` for ${G[R[key].guest].first_name} ${G[R[key].guest].last_name}` : ` for ${guest}`}`, [['Quantity', qty], ['Time', time], therapist && ['Therapist', therapist], room && ['Room', room], ['Settle', settle === 'room' ? 'Charge to room' : settle.replace('_', ' ')]]);
  };

  const ops = await as('gm.daniel');
  const q = async (sql) => (await pool.query(sql)).rows;
  for (const a of await q('SELECT id, name FROM amenities')) L.amenities[a.name] = a.id;
  for (const t of await q('SELECT id, name FROM spa_therapists')) L.therapists[t.name] = t.id;
  for (const r of await q('SELECT id, name FROM spa_rooms')) L.spaRooms[r.name] = r.id;
  for (const p of await q('SELECT id, name FROM club_plans')) L.clubPlans[p.name] = p.id;
  for (const f of await q('SELECT id, name FROM function_rooms')) L.functionRooms[f.name] = f.id;
  for (const p of await q('SELECT id, name FROM event_packages')) L.packages[p.name] = p.id;
  const posSetup = await (await as('wait.sharon')).get('/pos/setup');
  for (const o of posSetup.outlets) L.outlets[o.name] = o.id;
  for (const i of posSetup.items) L.menu[i.name] = i.id;
  for (const t of posSetup.tables) L.tables[`${posSetup.outlets.find((o) => o.id === t.outlet_id).name}/${t.name}`] = t.id;

  /* ---------------- Tuesday 1 December ---------------- */
  newDay(D(1), 'Tuesday: first guests, first requisitions');
  await book('fo.brian', 'b01', { guest: 'sarah', type: 'EXE', arrival: D(1), nights: 3, source: 'Booking.com', eta: '14:00' });
  await book('fo.brian', 'b02', { guest: 'patrick', type: 'DLX', arrival: D(1), nights: 2, deposit: { amount: 200000, method: 'mobile_money', reference: 'MP231201', details: { network: 'MTN' } } });
  takeNote('fo.brian');
  await book('fo.brian', 'b03', { guest: 'allan', type: 'EXE', arrival: D(1), nights: 4, source: 'Direct', company: 'Kampala Telecom Ltd', segment: 'corporate' });
  await book('fo.brian', 'b06', { guest: 'peterb', arrival: D(3), nights: 3, company: 'Rwenzori Construction Ltd', rooms: [{ type: 'TWN', adults: 2 }, { type: 'TWN', adults: 2 }, { type: 'DLX', adults: 1 }], segment: 'corporate', requests: 'Three rooms near each other; early breakfast 6:30' });
  for (const k of ['b01', 'b02', 'b03']) await checkIn('fo.brian', k);
  await reqn('chef.robert', 'Kitchen', 'Main store', 'Kitchen', [['CHK', 10], ['RICE', 10], ['VEG', 8], ['EGG', 90], ['POT', 15], ['OIL', 4], ['MATOKE', 4], ['FRUIT', 6], ['COFFEE', 1], ['FLOUR', 5], ['TIL', 8], ['BEEF', 3], ['GOAT', 4]]);
  await reqn('fnb.ivan', 'Bar', 'Main store', 'Bar', [['LAGER', 48], ['SODA', 24], ['WATER', 36], ['WINE', 8], ['WARAGI', 2], ['TONIC', 12]], 'gm.daniel');
  await bill('wait.sharon', 'Restaurant', { room: 'b03', items: [['Chicken luwombo', 1], ['Local lager (500ml)', 1], ['Fresh passion juice', 1]], pay: 'room' });
  await bill('wait.sharon', 'Restaurant', { table: 'T3', items: [['Whole grilled tilapia & chips', 2], ['Soda', 2]], pay: 'cash' });
  await audit(D(1));

  /* ---------------- Wednesday 2 December ---------------- */
  newDay(D(2), 'Wednesday: a long stay, a walk-in, the first utility bill');
  await book('fo.joan', 'b04', { guest: 'linda', type: 'SPV', arrival: D(2), nights: 5, plan: 'LONG', source: 'Expedia' });
  await book('fo.joan', 'b05', { guest: 'denis', type: 'SCV', arrival: D(2), nights: 1, source: 'Walk-in' });
  await checkIn('fo.joan', 'b04'); await checkIn('fo.joan', 'b05');
  await pay('fo.joan', 'b05', 'cash', await balanceOf('b05') + 220000);
  await bill('wait.sharon', 'Room Service', { room: 'b01', items: [['Beef fillet steak', 1, 'Medium'], ['Glass of house wine', 1]], pay: 'room' });
  await bill('wait.eric', 'Bar', { table: 'B2', items: [['Local lager (500ml)', 4], ['Waragi & tonic', 2, 'With ice']], pay: 'mobile_money' });
  await expenseBill('UMEME Ltd (electricity)', 'UMEME-NOV-2026', '6100', 'Electricity, November 2026', 5900000, 1062000);
  await expense('acc.ruth', '6900', '1005', 30000, 'Daily Monitor vendor', 'Newspapers for the lobby (December)');
  const joanLeave = await hr.post('/hr/leave', { employee_id: L.employees['fo.joan'], type: 'annual', from_date: D(21), to_date: D(23), reason: 'Family visit for Christmas' });
  await (await as('gm.daniel')).post(`/hr/leave/${joanLeave.id}/decide`, { decision: 'approved' });
  S('hr.agnes', 'Leave → record leave (gm.daniel approves under Leave → Waiting approval)', 'Annual leave for Joan Atim', [['Dates', '21–23 Dec (3 days)'], ['Reason', 'Family visit for Christmas']]);
  await audit(D(2));

  /* ---------------- Thursday 3 December ---------------- */
  newDay(D(3), 'Thursday: a group arrives, the walk-in and the first guest leave');
  await out_('fo.brian', 'b05', 'cash'); // already paid
  await out_('fo.brian', 'b02', 'cash');
  await cleanRooms(departedToday.splice(0));
  for (const k of ['b06', 'b062', 'b063']) await checkIn('fo.brian', k);
  await book('fo.brian', 'b15', { guest: 'jean', type: 'SPV', arrival: D(9), nights: 2, source: 'Website' });
  await bill('wait.sharon', 'Restaurant', { room: 'b06', covers: 5, items: [['Goat stew with matoke', 3], ['Chicken luwombo', 2], ['Soda', 5]], pay: 'room', note: 'The Rwenzori team dinner, charged to Peter Bamwine\'s room' });
  await reqn('hk.florence', 'Housekeeping', 'Main store', null, [['SOAP', 60], ['TISSUE', 60], ['DETERG', 5]], 'gm.daniel');
  await expenseBill('NWSC (water)', 'NWSC-NOV-2026', '6100', 'Water, November 2026', 1600000, 288000);
  const club1 = await ops.post('/wellness/club/members', { first_name: 'Brenda', last_name: 'Kyomuhendo', phone: '+256 772 888 999', health_notes: 'None' });
  await ops.post(`/wellness/club/members/${club1.id}/renew`, { plan_id: L.clubPlans.Monthly, method: 'mobile_money', reference: 'MTN-CLUB-01' });
  S('gm.daniel', 'Health club → + Member', 'New gym member Brenda Kyomuhendo', [['Plan', 'Monthly (250,000)'], ['Paid', 'mobile money, ref MTN-CLUB-01'], ['Phone', '+256 772 888 999']]).result = `Member ${club1.code || ''}`;
  await bank(D(3));
  await audit(D(3));

  /* ---------------- Friday 4 December ---------------- */
  newDay(D(4), 'Friday: dollars, a prepaid booking, fresh produce ordered');
  await out_('fo.joan', 'b01', 'card', { details: { card_brand: 'Visa', card_last4: '4417', auth_code: 'A12345' } });
  await cleanRooms(departedToday.splice(0));
  await book('fo.joan', 'b07', { guest: 'amina', type: 'SSP', arrival: D(4), nights: 2 });
  await book('fo.joan', 'b08', { guest: 'thomas', type: 'DLX', arrival: D(4), nights: 3, plan: 'NRF', source: 'Booking.com', deposit: { amount: 3 * Math.round(RATES.DLX * 0.9), method: 'card', details: { card_brand: 'Mastercard', card_last4: '5100' } } });
  takeNote('fo.joan');
  await checkIn('fo.joan', 'b07'); await checkIn('fo.joan', 'b08');
  const pFresh = await purchase('Kampala Fresh Produce Ltd', [['VEG', 30, 4000], ['FRUIT', 20, 5000], ['MATOKE', 10, 25000], ['POT', 40, 3000]], 'KFP-1205');
  await expenseBill('Fibre Net Uganda (internet)', 'FNU-DEC-2026', '6100', 'Internet, December 2026', 1000000, 180000);
  await expense('acc.ruth', '6500', '1005', 15000, 'Boda rider', 'Deliver invoices to Kampala Telecom');
  await bill('wait.sharon', 'Restaurant', { table: 'T2', items: [['Vegetable curry & rice', 1], ['Bottled water', 1]], pay: 'card' });
  await audit(D(4));

  /* ---------------- Saturday 5 December ---------------- */
  newDay(D(5), 'Saturday: the penthouse, a couples massage');
  await out_('fo.brian', 'b03', 'company_account', { company: 'Kampala Telecom Ltd' });
  await cleanRooms(departedToday.splice(0));
  await book('fo.brian', 'b09', { guest: 'okello', type: 'PH', arrival: D(5), nights: 2, adults: 2, requests: 'Anniversary: flowers in the room', deposit: { amount: 500000, method: 'card', details: { card_brand: 'Visa', card_last4: '7788' } } });
  await book('fo.brian', 'b10', { guest: 'grace', type: 'SCV', arrival: D(5), nights: 2, source: 'Website' });
  takeNote('fo.brian');
  await checkIn('fo.brian', 'b09'); await checkIn('fo.brian', 'b10');
  await receive(pFresh);
  await spa('gm.daniel', 'Full body massage (60 min)', 'b09', { therapist: 'Grace', room: 'Couples suite', time: '16:00' });
  await spa('gm.daniel', 'Full body massage (60 min)', 'b09', { therapist: 'Brian', room: 'Couples suite', time: '16:00' });
  await bill('wait.sharon', 'Restaurant', { room: 'b09', items: [['Bottle of house wine', 1], ['Beef fillet steak', 1, 'Rare'], ['Beef fillet steak', 1, 'Well done'], ['Chocolate cake', 2]], pay: 'room' });
  await audit(D(5));

  /* ---------------- Sunday 6 December ---------------- */
  newDay(D(6), 'Sunday: a guest pays in dollars, the group leaves on account');
  await rateDay(3718);
  await out_('fo.joan', 'b07', 'usd');
  for (const k of ['b06', 'b062', 'b063']) await out_('fo.joan', k, 'company_account', { company: 'Rwenzori Construction Ltd' });
  await cleanRooms(departedToday.splice(0));
  await expense('acc.ruth', '6500', '1000', 350000, 'Total Energies', 'Fuel for the hotel van');
  await bill('wait.eric', 'Bar', { table: 'B1', items: [['Local lager (500ml)', 6], ['Soda', 2]], pay: 'cash' });
  await audit(D(6));

  /* ---------------- Monday 7 December ---------------- */
  newDay(D(7), 'Monday: new week, card settlement, a 14-night apartment guest');
  await hr.post('/hr/roster/copy', { from: D(7) });
  S('hr.agnes', 'Rosters → week of 7 Dec → Copy last week', 'Roster for the week', []);
  await rateDay(3720);
  for (const k of ['b04', 'b08', 'b09', 'b10']) await out_('fo.brian', k, { b04: 'card', b08: 'card', b09: 'card', b10: 'mobile_money' }[k], { b04: { details: { card_brand: 'UnionPay', card_last4: '6201' } }, b08: {}, b09: { details: { card_brand: 'Visa', card_last4: '7788' } }, b10: { details: { network: 'Airtel' } } }[k]);
  await cleanRooms(departedToday.splice(0));
  await book('fo.brian', 'b11', { guest: 'david', type: 'EXE', arrival: D(7), nights: 4, source: 'Booking.com' });
  await book('fo.brian', 'b12', { guest: 'fatuma', type: 'SCV', arrival: D(7), nights: 14, plan: 'LONG', requests: 'Serviced apartment, weekly cleaning is fine', deposit: { amount: 1000000, method: 'mobile_money', reference: 'MP071201', details: { network: 'MTN' } } });
  takeNote('fo.brian');
  await checkIn('fo.brian', 'b11'); await checkIn('fo.brian', 'b12');
  const pMeat = await purchase('Kampala Meat Packers Ltd', [['CHK', 30, 18000], ['BEEF', 10, 32000], ['GOAT', 12, 22000]], 'KMP-0712');
  await bill('wait.sharon', 'Restaurant', { table: 'T5', items: [['Katogo (matoke & offals)', 2], ['Ugandan coffee', 2]], pay: 'mobile_money' });
  await settleCards();
  await bank(D(7));
  await audit(D(7));

  /* ---------------- Tuesday 8 December ---------------- */
  newDay(D(8), 'Tuesday: a cancellation, meat delivered, attendance');
  await receive(pMeat);
  await reqn('chef.robert', 'Kitchen', 'Main store', 'Kitchen', [['CHK', 12], ['RICE', 8], ['VEG', 12], ['EGG', 90], ['POT', 15], ['FRUIT', 8], ['MATOKE', 4], ['OIL', 3]]);
  await book('fo.joan', 'b13', { guest: 'kwame', type: 'DLX', arrival: D(8), nights: 3, source: 'Expedia' });
  await book('fo.joan', 'b14', { guest: 'ritah', type: 'EXE', arrival: D(8), nights: 2, company: 'Kampala Telecom Ltd', segment: 'corporate' });
  await checkIn('fo.joan', 'b13'); await checkIn('fo.joan', 'b14');
  await (await as('fo.joan')).post(`/reservations/${R.b15.id}/cancel`, { reason: 'Guest\'s flight from Kigali cancelled' });
  S('fo.joan', 'Reservation → Cancel booking', 'Cancel Jean-Paul Habimana\'s booking (9–11 Dec)', [['Reason', 'Guest\'s flight from Kigali cancelled']]);
  const pBev = await purchase('Nile Beverages Distributors', [['LAGER', 96, 4200], ['SODA', 48, 1500], ['WATER', 96, 900], ['WINE', 12, 38000], ['WARAGI', 6, 28000], ['TONIC', 48, 2000]], 'NBD-55012');
  for (const [u, inT, outT] of [['fo.brian', '07:25', '15:05'], ['fo.joan', '15:00', '23:30']]) await hr.post('/hr/attendance', { employee_id: L.employees[u], date: D(8), clock_in: inT, clock_out: outT });
  S('hr.agnes', 'Attendance → Record', 'Attendance for 8 Dec', [['Brian Okello', 'in 07:25 (late), out 15:05'], ['Joan Atim', 'in 15:00, out 23:30']]);
  await expense('acc.ruth', '5100', '1005', 45000, 'Bread Masters bakery', 'Extra bread for breakfast');
  await bill('wait.sharon', 'Room Service', { room: 'b13', items: [['Chicken luwombo', 1], ['Soda', 1]], pay: 'room' });
  await audit(D(8));

  /* ---------------- Wednesday 9 December ---------------- */
  newDay(D(9), 'Wednesday: beverages delivered, sick leave, a facial');
  await receive(pBev);
  await reqn('fnb.ivan', 'Bar', 'Main store', 'Bar', [['LAGER', 48], ['SODA', 24], ['WATER', 24], ['WINE', 6], ['TONIC', 12]], 'gm.daniel');
  await book('fo.brian', 'b16', { guest: 'emma', type: 'SSP', arrival: D(9), nights: 3, source: 'Booking.com' });
  await checkIn('fo.brian', 'b16');
  await book('fo.brian', 'b17', { guest: 'raj', type: 'DLX', arrival: D(10), nights: 2, source: 'Booking.com' });
  await book('fo.brian', 'b18', { guest: 'miriam', type: 'EXE', arrival: D(10), nights: 5, company: 'Nile Health Initiative', segment: 'corporate' });
  const sick = await hr.post('/hr/leave', { employee_id: L.employees['wait.eric'], type: 'sick', from_date: D(10), to_date: D(11), reason: 'Malaria (medical form seen)' });
  await (await as('gm.daniel')).post(`/hr/leave/${sick.id}/decide`, { decision: 'approved' });
  S('hr.agnes', 'Leave → record leave (gm.daniel approves)', 'Sick leave for Eric Lubega', [['Dates', '10–11 Dec'], ['Reason', 'Malaria (medical form seen)']]);
  await hr.post('/hr/attendance', { employee_id: L.employees['fo.brian'], date: D(9), clock_in: '06:55', clock_out: '17:00' });
  S('hr.agnes', 'Attendance → Record', 'Attendance for 9 Dec', [['Brian Okello', 'in 06:55, out 17:00 (2 hours overtime)']]);
  await spa('gm.daniel', 'Facial (45 min)', 'b16', { therapist: 'Esther', room: 'Treatment room 1', time: '11:00', settle: 'card' });
  await bill('wait.sharon', 'Restaurant', { table: 'T1', items: [['Whole grilled tilapia & chips', 1], ['Glass of house wine', 1]], pay: 'card' });
  await audit(D(9));

  /* ---------------- Thursday 10 December ---------------- */
  newDay(D(10), 'Thursday: a no-show, the AC breaks in a guest\'s room, a staff advance');
  await out_('fo.joan', 'b14', 'company_account', { company: 'Kampala Telecom Ltd' });
  await cleanRooms(departedToday.splice(0));
  await checkIn('fo.joan', 'b18');
  S('fo.joan', 'Dashboard → Arrivals', 'Raj Patel does not arrive', [], 'Leave his booking as it is: the night audit marks it a no-show.');
  await paySupplier('UMEME Ltd (electricity)', [await billByNumber('UMEME-NOV-2026')], '1030', 'EFT 10-12-UMEME');
  await acc.post('/hr/advances', { employee_id: L.employees['fo.brian'], kind: 'advance', amount: 300000, monthly_recovery: 150000, paid_from: '1000', reason: 'School fees' });
  S('acc.ruth', 'Payroll → Loans & advances → + Loan or advance', 'Salary advance for Brian Okello', [['Type', 'Salary advance'], ['Amount', '300,000'], ['Recover per month', '150,000'], ['Paid from', '1000 Cash on hand'], ['Reason', 'School fees']]);
  const ev = await ops.post('/ops/events', { title: 'Nile Health: data quality workshop', event_type: 'workshop', status: 'tentative', event_date: D(15), start_time: '08:30', end_time: '17:00', function_room_id: L.functionRooms.Boardroom, company_id: L.companies['Nile Health Initiative'].id, contact_name: 'Dr. Miriam Auma', contact_phone: '+256 393 220 221', pax: 14, package_id: L.packages['Full-day conference'], hire_type: 'full_day', setup_style: 'boardroom' });
  await ops.post(`/ops/events/${ev.id}/payments`, { kind: 'deposit', account_code: '1030', amount: 600000, reference: 'NHI EFT 101' });
  results.event = ev.id;
  S('gm.daniel', 'Events & banqueting → + Event, then + Deposit', 'Book the Nile Health workshop (15 Dec)', [['Room', 'Boardroom, full day hire'], ['Package', 'Full-day conference × 14 people'], ['Company', 'Nile Health Initiative'], ['Time', '08:30–17:00'], ['Deposit', '600,000 into 1030 Bank, ref NHI EFT 101 (confirms the event)']]);
  await bill('wait.sharon', 'Bar', { table: 'B3', items: [['Cocktail of the day', 3], ['Bottled water', 3]], pay: 'card', note: 'Eric is on sick leave: Sharon serves the bar from her shift' });
  // David's room: the AC breaks; he moves first, then the room goes out of order with a work order
  const davidRoom = R.b11.room;
  const claire = await as('fom.claire');
  const target = (await claire.get(`/reservations/${R.b11.id}/rooms`)).rooms.find((x) => x.same_type && x.free && !x.current && x.hk_status === 'clean');
  await claire.post(`/reservations/${R.b11.id}/move`, { room_id: target.id, reason: 'Air conditioning broken' });
  S('fom.claire', 'Reservation → Move room', `Move David Smith from ${davidRoom} to ${target.number}`, [['Reason', 'Air conditioning broken'], ['Rate', 'unchanged (leave empty)']]);
  R.b11.room = target.number;
  const wo = await claire.post('/ops/work-orders', { title: `Air conditioning not cooling in room ${davidRoom}`, room_id: L.rooms[davidRoom], priority: 'high', room_out_of_order: true, block_until: D(14), category: 'other' });
  results.workOrder = wo.id; results.woRoom = davidRoom;
  S('fom.claire', 'Maintenance → + Report a problem', `AC broken in room ${davidRoom}`, [['Priority', 'High'], ['Room', davidRoom], ['Tick', 'Take the room out of order'], ['Back in service', '14 Dec']]);
  await bank(D(10));
  await audit(D(10));

  /* ---------------- Friday 11 December ---------------- */
  newDay(D(11), 'Friday: David leaves from his new room, two arrivals');
  await out_('fo.brian', 'b13', 'card', { details: { card_brand: 'Visa', card_last4: '9034' } });
  await cleanRooms(departedToday.splice(0));
  // John extends by two nights
  await book('fo.brian', 'b19', { guest: 'esther', type: 'SCV', arrival: D(11), nights: 2 });
  await book('fo.brian', 'b20', { guest: 'john', type: 'EXE', arrival: D(11), nights: 3, plan: 'NRF', source: 'Expedia', deposit: { amount: 3 * Math.round(RATES.EXE * 0.9), method: 'card', details: { card_brand: 'Visa', card_last4: '3311' } } });
  takeNote('fo.brian');
  await checkIn('fo.brian', 'b19'); await checkIn('fo.brian', 'b20');
  await out_('fo.brian', 'b11', 'card', { details: { card_brand: 'American Express', card_last4: '1009' } });
  await cleanRooms(departedToday.splice(0));
  await expense('acc.ruth', '6200', '1005', 60000, 'Kikuubo electrical shop', '4 LED bulbs for the corridor');
  await audit(D(11));

  /* ---------------- Saturday 12 December ---------------- */
  newDay(D(12), 'Saturday: a staff loan, a short cash-up, Pearl Bank arrives');
  await out_('fo.joan', 'b16', 'card', { details: { card_brand: 'Mastercard', card_last4: '2210' } });
  await cleanRooms(departedToday.splice(0));
  await book('fo.joan', 'b21', { guest: 'andrew', type: 'DLX', arrival: D(12), nights: 2, company: 'Pearl Bank Uganda Ltd', segment: 'corporate' });
  await checkIn('fo.joan', 'b21');
  await pay('fo.joan', 'b19', 'cash', 2 * RATES.SCV);
  await acc.post('/hr/advances', { employee_id: L.employees['hk.florence'], kind: 'loan', amount: 1200000, monthly_recovery: 200000, paid_from: '1030', reason: 'Home repairs' });
  S('acc.ruth', 'Payroll → Loans & advances → + Loan or advance', 'Staff loan for Florence Namutebi', [['Type', 'Staff loan'], ['Amount', '1,200,000'], ['Recover per month', '200,000'], ['Paid from', '1030 Bank'], ['Reason', 'Home repairs']]);
  await expense('acc.ruth', '6100', '1030', 1250000, 'Shell Uganda', 'Diesel for the standby generator (power cuts)');
  await bill('wait.sharon', 'Restaurant', { room: 'b21', covers: 3, items: [['Goat stew with matoke', 3], ['Fresh passion juice', 3]], pay: 'room', note: 'Business dinner, charged to Andrew Kizza\'s room (Pearl Bank pays the bill)' });
  await audit(D(12));

  /* ---------------- Sunday 13 December ---------------- */
  newDay(D(13), 'Sunday: an extension, laundry, a short bar till');
  await out_('fo.brian', 'b19', 'cash');
  await cleanRooms(departedToday.splice(0));
  await (await as('fo.brian')).put(`/reservations/${R.b20.id}`, { departure: D(16) });
  S('fo.brian', 'Reservation → Extend stay', 'John Kamau stays two more nights', [['New departure', 'Wed 16 Dec']], 'The extra nights are charged at the same rate; he pays them at check-out.');
  await spa('fo.brian', 'Laundry: wash & fold (per kg)', 'b20', { qty: 3, time: '09:00' });
  await bill('wait.eric', 'Bar', { table: 'B4', items: [['Local lager (500ml)', 8], ['Waragi & tonic', 2, 'No ice']], pay: 'cash' });
  await audit(D(13));

  /* ---------------- Monday 14 December ---------------- */
  newDay(D(14), 'Monday: the AC is fixed, a mid-stay payment, mobile money to bank');
  await hr.post('/hr/roster/copy', { from: D(14) });
  S('hr.agnes', 'Rosters → week of 14 Dec → Copy last week', 'Roster for the week', []);
  await rateDay(3712);
  await out_('fo.joan', 'b21', 'company_account', { company: 'Pearl Bank Uganda Ltd' });
  await cleanRooms(departedToday.splice(0));
  await pay('fo.joan', 'b12', 'mobile_money', 1000000, { reference: 'MP141201', details: { network: 'MTN' } });
  await (await as('maint.james')).put(`/ops/work-orders/${results.workOrder}`, { status: 'done', completion_notes: 'Compressor replaced and tested' });
  S('maint.james', 'Maintenance → the job → Done', `Room ${results.woRoom}: AC repaired`, [['What was done', 'Compressor replaced and tested']], 'The room goes back into service.');
  await cleanRooms([results.woRoom]).catch(() => {});
  const pFish = await purchase('Lake Victoria Fish Suppliers', [['TIL', 40, 9000]], 'LVF-3390');
  await expense('acc.ruth', '6300', '1020', 400000, 'Meta Platforms (Facebook ads)', 'December advertising campaign');
  await bill('wait.sharon', 'Restaurant', { table: 'T4', items: [['Rolex (chapati & egg roll)', 2], ['Ugandan coffee', 2]], pay: 'cash' });
  await settleCards();
  await sweepMomo();
  await bank(D(14));
  await audit(D(14));

  /* ---------------- Tuesday 15 December ---------------- */
  newDay(D(15), 'Tuesday: the workshop, invoices to companies');
  await receive(pFish);
  await paySupplier('Kampala Fresh Produce Ltd', [pFresh.bill], '1030', 'EFT 15-12-KFP');
  await out_('fo.brian', 'b18', 'company_account', { company: 'Nile Health Initiative' });
  await cleanRooms(departedToday.splice(0));
  await ops.post(`/ops/events/${results.event}/complete`, { settle_by: 'invoice' });
  S('gm.daniel', 'Events & banqueting → the workshop → Complete', 'Close the Nile Health workshop', [['Settle', 'Invoice the company (the deposit is deducted)']]);
  for (const co of ['Kampala Telecom Ltd', 'Rwenzori Construction Ltd']) {
    const ca = await acc.get(`/finance/companies/${L.companies[co].id}`);
    if (!ca.unbilled.length) continue;
    const inv = await acc.post('/finance/invoices', { company_id: L.companies[co].id, payment_ids: ca.unbilled.map((x) => x.id) });
    S('acc.ruth', `Company accounts → ${co} → Create invoice`, `Invoice ${co}`, [['Include', 'every stay charged to the account']]).result = `Invoice ${inv.number || ''} ${ugx(inv.total)}`;
  }
  await book('fo.brian', 'b22', { guest: 'sophie', type: 'SPV', arrival: D(15), nights: 4, source: 'Booking.com' });
  await book('fo.brian', 'b23', { guest: 'moses', type: 'SCV', arrival: D(15), nights: 1, source: 'Walk-in' });
  await checkIn('fo.brian', 'b22'); await checkIn('fo.brian', 'b23');
  await pay('fo.brian', 'b23', 'cash', RATES.SCV);
  await expense('acc.ruth', '6900', '1005', 85000, 'Capital Shoppers', 'Tea, sugar and milk for staff');
  await reqn('chef.robert', 'Kitchen', 'Main store', 'Kitchen', [['CHK', 12], ['TIL', 15], ['BEEF', 4], ['GOAT', 5], ['RICE', 8], ['VEG', 10], ['EGG', 60], ['POT', 15]]);
  await audit(D(15));

  /* ---------------- Wednesday 16 December ---------------- */
  newDay(D(16), 'Wednesday: John pays for his extra nights, a warning, petty cash top-up');
  await out_('fo.joan', 'b20', 'card', { details: { card_brand: 'Visa', card_last4: '3311' } });
  await out_('fo.joan', 'b23', 'cash');
  await cleanRooms(departedToday.splice(0));
  await reqn('fnb.ivan', 'Bar', 'Main store', 'Bar', [['LAGER', 48], ['SODA', 24], ['WATER', 24], ['WINE', 6], ['WARAGI', 2], ['TONIC', 12]], 'gm.daniel');
  await hr.post('/hr/cases', { employee_id: L.employees['wait.eric'], case_date: D(16), kind: 'verbal_warning', subject: 'Late for the bar shift twice this month', details: 'Arrived 40 and 25 minutes late on 2 and 13 Dec.', action_taken: 'Talked through; agreed to come on time' });
  S('hr.agnes', 'Employees → Eric Lubega → Disciplinary record', 'Verbal warning', [['Subject', 'Late for the bar shift twice this month'], ['What happened', 'Arrived 40 and 25 minutes late on 2 and 13 Dec.'], ['Action', 'Talked through; agreed to come on time']], 'It counts for 6 months.');
  await acc.post('/finance/petty/top-up', { from_account: '1030' });
  S('acc.ruth', 'Daily cash → Petty cash → Top up', 'Top petty cash back up to its float', [['From', '1030 Bank']]);
  await bill('wait.sharon', 'Restaurant', { table: 'T2', items: [['Vegetable curry & rice', 1], ['Tropical fruit platter', 1], ['Bottled water', 1]], pay: 'card', note: 'Sophie Martin, paying by card at the table' });
  await audit(D(16));

  /* ---------------- Thursday 17 December ---------------- */
  newDay(D(17), 'Thursday: an airport transfer, housekeeping stock');
  await book('fo.brian', 'b24', { guest: 'olivia', type: 'EXE', arrival: D(17), nights: 3, source: 'Website' });
  await checkIn('fo.brian', 'b24');
  await spa('fo.brian', 'Airport transfer (Entebbe)', 'b22', { time: '07:00' });
  await reqn('hk.florence', 'Housekeeping', 'Main store', null, [['SOAP', 50], ['TISSUE', 50], ['DETERG', 4]], 'gm.daniel');
  await bank(D(17));
  await audit(D(17));

  /* ---------------- Friday 18 December ---------------- */
  newDay(D(18), 'Friday: utilities paid, an appraisal');
  await paySupplier('NWSC (water)', [await billByNumber('NWSC-NOV-2026')], '1030', 'EFT 18-12-NWSC');
  await paySupplier('Fibre Net Uganda (internet)', [await billByNumber('FNU-DEC-2026')], '1030', 'EFT 18-12-FNU');
  await book('fo.joan', 'b25', { guest: 'ibrahim', type: 'DLX', arrival: D(18), nights: 2 });
  await checkIn('fo.joan', 'b25');
  await bill('wait.sharon', 'Room Service', { room: 'b25', items: [['Chicken luwombo', 1], ['Soda', 1]], pay: 'room' });
  const ap = await (await as('gm.daniel')).post('/hr/appraisals', { employee_id: L.employees['fo.brian'], period: 'Probation review', review_date: D(18), scores: { quality: 4, guest_service: 5, teamwork: 4, attendance: 3, initiative: 4, grooming: 5 }, strengths: 'Warm with guests; fast at check-in', improvements: 'Punctuality (late on 8 Dec)', goals: 'Learn the night audit', recommendation: 'confirm', status: 'shared' });
  S('gm.daniel', 'Employees → Brian Okello → Appraisal', 'Probation review for Brian Okello', [['Scores', 'Quality 4, Guest service 5, Teamwork 4, Attendance 3, Initiative 4, Grooming 5'], ['Strengths', 'Warm with guests; fast at check-in'], ['To improve', 'Punctuality (late on 8 Dec)'], ['Goals', 'Learn the night audit'], ['Recommendation', 'Confirm in post'], ['Tick', 'Share with the employee']]);
  await expense('acc.ruth', '6900', '1005', 40000, 'DHL Uganda', 'Courier: contracts to the owner');
  await audit(D(18));

  /* ---------------- Saturday 19 December ---------------- */
  newDay(D(19), 'Saturday: Brian signs his appraisal, a plumber');
  await (await as('fo.brian')).post(`/hr/me/appraisals/${ap.id}/acknowledge`, { comment: 'Thank you. I will work on punctuality.' });
  S('fo.brian', 'My HR → My appraisals → Read & sign', 'Brian reads and signs his appraisal', [['Comment', 'Thank you. I will work on punctuality.']]);
  await out_('fo.brian', 'b22', 'card', { details: { card_brand: 'Visa', card_last4: '4480' } });
  await cleanRooms(departedToday.splice(0));
  await book('fo.brian', 'b26', { guest: 'naomi', type: 'SSP', arrival: D(19), nights: 2 });
  await checkIn('fo.brian', 'b26');
  await expense('acc.ruth', '6200', '1000', 280000, 'Kato plumbing works', 'Fix leaking shower in room 203');
  await bill('wait.sharon', 'Restaurant', { table: 'T3', items: [['Whole grilled tilapia & chips', 2], ['Glass of house wine', 2]], pay: 'card' });
  await audit(D(19));

  /* ---------------- Sunday 20 December ---------------- */
  newDay(D(20), 'Sunday: another dollar payment, a busy bar');
  await rateDay(3702);
  await out_('fo.joan', 'b24', 'usd');
  await out_('fo.joan', 'b25', 'mobile_money', { details: { network: 'MTN' } });
  await cleanRooms(departedToday.splice(0));
  await bill('wait.eric', 'Bar', { table: 'B2', items: [['Local lager (500ml)', 4], ['Cocktail of the day', 2]], pay: 'mobile_money' });
  await audit(D(20));

  /* ---------------- Monday 21 December ---------------- */
  newDay(D(21), 'Monday: the apartment guest leaves, Joan on leave, card settlement');
  await hr.post('/hr/roster/copy', { from: D(21) });
  S('hr.agnes', 'Rosters → week of 21 Dec → Copy last week', 'Roster for the week', [], 'Joan Atim shows "Leave" on 21–23 Dec automatically.');
  await rateDay(3705);
  await out_('fo.brian', 'b12', 'cash');
  await out_('fo.brian', 'b26', 'card', { details: { card_brand: 'Mastercard', card_last4: '8821' } });
  await cleanRooms(departedToday.splice(0));
  await book('fo.brian', 'b27', { guest: 'henry', type: 'EXE', arrival: D(21), nights: 2, company: 'Kampala Telecom Ltd', segment: 'corporate' });
  await checkIn('fo.brian', 'b27');
  await expense('acc.ruth', '6300', '1030', 650000, 'Nakasero decorations', 'Christmas decorations for the lobby and restaurant');
  await settleCards();
  await bank(D(21));
  await audit(D(21));

  /* ---------------- Tuesday 22 December ---------------- */
  newDay(D(22), 'Tuesday: Kampala Telecom pays, a long Christmas stay');
  const kt = await acc.get(`/finance/companies/${L.companies['Kampala Telecom Ltd'].id}`);
  const ktOpen = (kt.invoices || []).filter((i) => i.status === 'issued' && Number(i.balance) > 0);
  if (ktOpen.length) {
    const amt = ktOpen.reduce((a, i) => a + Number(i.balance), 0);
    await acc.post('/finance/receipts', { company_id: L.companies['Kampala Telecom Ltd'].id, account_code: '1030', amount: amt, reference: 'KTL EFT 2212', allocations: ktOpen.map((i) => ({ invoice_id: i.id, amount: Number(i.balance) })) });
    S('acc.ruth', 'Company accounts → Kampala Telecom Ltd → + Payment received', 'Kampala Telecom pays its invoice', [['Into', '1030 Bank'], ['Amount', ugx(amt)], ['Reference', 'KTL EFT 2212'], ['Against', 'the invoice of 15 Dec']]);
  }
  await paySupplier('Kampala Meat Packers Ltd', [pMeat.bill], '1030', 'EFT 22-12-KMP');
  results.pMeat2 = await purchase('Kampala Meat Packers Ltd', [['CHK', 25, 18000], ['BEEF', 8, 32000], ['GOAT', 10, 22000]], 'KMP-2312');
  results.pFresh2 = await purchase('Kampala Fresh Produce Ltd', [['EGG', 300, 450], ['VEG', 25, 4000], ['FRUIT', 15, 5000]], 'KFP-2312');
  await book('fo.brian', 'b28', { guest: 'lucy', type: 'SPV', arrival: D(22), nights: 4, plan: 'LONG', source: 'Expedia' });
  await checkIn('fo.brian', 'b28');
  await reqn('chef.robert', 'Kitchen', 'Main store', 'Kitchen', [['CHK', 10], ['TIL', 12], ['BEEF', 4], ['GOAT', 4], ['RICE', 8], ['VEG', 10], ['EGG', 60], ['POT', 12], ['FRUIT', 6]]);
  await expense('acc.ruth', '6300', '1005', 120000, 'City Market florist', 'Flowers for the lobby');
  await bill('wait.sharon', 'Restaurant', { room: 'b28', items: [['Beef fillet steak', 1, 'Well done'], ['Fresh passion juice', 1]], pay: 'room' });
  await audit(D(22));

  /* ---------------- Wednesday 23 December ---------------- */
  newDay(D(23), 'Wednesday: Christmas arrivals, the penthouse again');
  await out_('fo.brian', 'b27', 'company_account', { company: 'Kampala Telecom Ltd' });
  await cleanRooms(departedToday.splice(0));
  await book('fo.brian', 'b29', { guest: 'mark', type: 'PH', arrival: D(23), nights: 4, adults: 2, source: 'Booking.com', deposit: { amount: 1000000, method: 'card', details: { card_brand: 'Visa', card_last4: '6612' } } });
  await book('fo.brian', 'b30', { guest: 'beatrice', type: 'SCV', arrival: D(23), nights: 3 });
  takeNote('fo.brian');
  await checkIn('fo.brian', 'b29'); await checkIn('fo.brian', 'b30');
  await reqn('fnb.ivan', 'Bar', 'Main store', 'Bar', [['LAGER', 48], ['SODA', 24], ['WATER', 24], ['WINE', 6], ['WARAGI', 2], ['TONIC', 12]], 'gm.daniel');
  await receive(results.pMeat2);
  await receive(results.pFresh2);
  await audit(D(23));

  /* ---------------- Thursday 24 December ---------------- */
  newDay(D(24), 'Christmas Eve: families, a day tour, a busy restaurant');
  await rateDay(3700);
  await book('fo.joan', 'b31', { guest: 'carlos', type: 'EXE', arrival: D(24), nights: 3, source: 'Booking.com' });
  await book('fo.joan', 'b32', { guest: 'agatha', type: 'TWN', arrival: D(24), nights: 3, adults: 2, requests: 'Family with two children: extra towels' });
  await checkIn('fo.joan', 'b31'); await checkIn('fo.joan', 'b32');
  await spa('fo.joan', 'Jinja day tour', 'b29', { qty: 2, time: '08:00' });
  await bill('wait.sharon', 'Restaurant', { room: 'b29', items: [['Bottle of house wine', 1], ['Beef fillet steak', 2, 'Medium'], ['Chocolate cake', 2]], pay: 'room' });
  await bill('wait.sharon', 'Restaurant', { table: 'T8', covers: 4, items: [['Chicken luwombo', 2], ['Goat stew with matoke', 2], ['Soda', 4]], pay: 'cash', note: 'Agatha Namirembe\'s family, paying cash at the table' });
  await bank(D(24));
  await audit(D(24));

  /* ---------------- Friday 25 December ---------------- */
  newDay(D(25), 'Christmas Day: the bar, split payment');
  await bill('wait.eric', 'Bar', { table: 'B1', covers: 6, items: [['Local lager (500ml)', 10], ['Waragi & tonic', 4, 'With ice'], ['Cocktail of the day', 4]], pay: [['cash', 150000], ['card', 'rest']] });
  await audit(D(25));

  /* ---------------- Saturday 26 December ---------------- */
  newDay(D(26), 'Boxing Day: departures, the Lucy and Beatrice bills');
  await out_('fo.joan', 'b28', 'card', { details: { card_brand: 'Visa', card_last4: '1188' } });
  await out_('fo.joan', 'b30', 'mobile_money', { details: { network: 'Airtel' } });
  await cleanRooms(departedToday.splice(0));
  await bill('wait.sharon', 'Restaurant', { table: 'T5', items: [['Whole grilled tilapia & chips', 1], ['Local lager (500ml)', 1]], pay: 'card', note: 'Carlos Garcia, paying by card' });
  await audit(D(26));

  /* ---------------- Sunday 27 December ---------------- */
  newDay(D(27), 'Sunday: Christmas guests leave');
  await out_('fo.brian', 'b29', 'card', { details: { card_brand: 'Visa', card_last4: '6612' } });
  await out_('fo.brian', 'b31', 'card', { details: { card_brand: 'Mastercard', card_last4: '4040' } });
  await out_('fo.brian', 'b32', 'cash');
  await cleanRooms(departedToday.splice(0));
  await audit(D(27));

  /* ---------------- Monday 28 December ---------------- */
  newDay(D(28), 'Monday: dollars to the bank, supplier payments, a repeat guest');
  await hr.post('/hr/roster/copy', { from: D(28) });
  S('hr.agnes', 'Rosters → week of 28 Dec → Copy last week', 'Roster for the week', []);
  await rateDay(3698);
  await book('fo.joan', 'b33', { guest: 'patrick', type: 'DLX', arrival: D(28), nights: 3, repeat: true });
  await checkIn('fo.joan', 'b33');
  await paySupplier('Nile Beverages Distributors', [pBev.bill], '1030', 'EFT 28-12-NBD', 0.5);
  await settleCards();
  await sweepMomo();
  await bank(D(28), { usd: true, rate: 3690 });
  await bill('wait.sharon', 'Restaurant', { table: 'T2', items: [['Katogo (matoke & offals)', 1], ['Ugandan coffee', 1]], pay: 'cash', note: 'Patrick Mugabi, back for a second stay' });
  await audit(D(28));

  /* ---------------- Tuesday 29 December ---------------- */
  newDay(D(29), 'Tuesday: year-end bookings, fish supplier paid');
  await paySupplier('Lake Victoria Fish Suppliers', [pFish.bill], '1030', 'EFT 29-12-LVF');
  await book('fo.brian', 'b34', { guest: 'jean', type: 'SPV', arrival: D(29), nights: 3, source: 'Website', repeat: true });
  await checkIn('fo.brian', 'b34');
  await reqn('chef.robert', 'Kitchen', 'Main store', 'Kitchen', [['CHK', 8], ['TIL', 8], ['RICE', 6], ['VEG', 8], ['EGG', 60], ['POT', 10]]);
  const pb = await acc.get(`/finance/companies/${L.companies['Pearl Bank Uganda Ltd'].id}`);
  if (pb.unbilled.length) {
    const inv = await acc.post('/finance/invoices', { company_id: L.companies['Pearl Bank Uganda Ltd'].id, payment_ids: pb.unbilled.map((x) => x.id) });
    await acc.post('/finance/receipts', { company_id: L.companies['Pearl Bank Uganda Ltd'].id, account_code: '1030', amount: Number(inv.total), reference: 'PBU CHQ 004512', allocations: [{ invoice_id: inv.id, amount: Number(inv.total) }] });
    S('acc.ruth', 'Company accounts → Pearl Bank Uganda Ltd', 'Invoice Pearl Bank and record its cheque', [['Invoice', `Andrew Kizza's stay and dinner: ${ugx(inv.total)}`], ['Payment received', `${ugx(inv.total)} into 1030 Bank, ref PBU CHQ 004512`]]);
  }
  await audit(D(29));

  /* ---------------- Wednesday 30 December ---------------- */
  newDay(D(30), 'Wednesday: Rwenzori pays half, Nile Health is back');
  const rw = await acc.get(`/finance/companies/${L.companies['Rwenzori Construction Ltd'].id}`);
  const rwOpen = (rw.invoices || []).filter((i) => i.status === 'issued' && Number(i.balance) > 0);
  if (rwOpen.length) {
    const half = Math.round(Number(rwOpen[0].balance) / 2);
    await acc.post('/finance/receipts', { company_id: L.companies['Rwenzori Construction Ltd'].id, account_code: '1030', amount: half, reference: 'RCL EFT 3012', allocations: [{ invoice_id: rwOpen[0].id, amount: half }] });
    S('acc.ruth', 'Company accounts → Rwenzori Construction Ltd → + Payment received', 'Rwenzori pays half its invoice', [['Into', '1030 Bank'], ['Amount', ugx(half)], ['Reference', 'RCL EFT 3012']], 'The other half stays owed: it shows in the aged receivables.');
  }
  await book('fo.joan', 'b35', { guest: 'miriam', type: 'EXE', arrival: D(30), nights: 2, company: 'Nile Health Initiative', segment: 'corporate', repeat: true });
  await checkIn('fo.joan', 'b35');
  await acc.post('/finance/petty/top-up', { from_account: '1030' });
  S('acc.ruth', 'Daily cash → Petty cash → Top up', 'Top petty cash up before the year end', [['From', '1030 Bank']]);
  await audit(D(30));

  /* ---------------- Thursday 31 December ---------------- */
  newDay(D(31), 'New Year\'s Eve: month-end close, payroll, stock count');
  await out_('fo.brian', 'b33', 'cash');
  await cleanRooms(departedToday.splice(0));
  await bill('wait.eric', 'Bar', { table: 'B5', covers: 8, items: [['Local lager (500ml)', 12], ['Cocktail of the day', 6], ['Bottle of house wine', 2]], pay: [['card', 250000], ['mobile_money', 150000], ['cash', 'rest']] });
  await bill('wait.sharon', 'Restaurant', { room: 'b34', items: [['Chicken luwombo', 1], ['Glass of house wine', 1]], pay: 'room' });
  // month end
  await (await as('gm.daniel')).post('/ops/depreciation', { period: '2026-12' });
  S('gm.daniel', 'Assets → Depreciation → December 2026', 'Post December depreciation', []);
  await expense('acc.ruth', '5800', '1030', 38500, 'Test Bank Uganda', 'Bank charges for December (from the bank statement)');
  // stock count: main store, two small differences
  const cnt = await (await as('store.peter')).post('/inventory/counts', { store_id: L.stores['Main store'] });
  const full = await (await as('store.peter')).get(`/inventory/counts/${cnt.id}`);
  const lines = (full.lines || []).map((l) => ({ item_id: l.item_id, counted_qty: l.code === 'CHK' ? Math.max(0, Number(l.current_qty) - 1.5) : l.code === 'LAGER' ? Math.max(0, Number(l.current_qty) - 2) : Number(l.current_qty) }));
  results.stockCount = (full.lines || []).map((l) => ({ code: l.code, name: l.name, unit: l.unit, qty: Number(l.current_qty), counted: l.code === 'CHK' ? Math.max(0, Number(l.current_qty) - 1.5) : l.code === 'LAGER' ? Math.max(0, Number(l.current_qty) - 2) : Number(l.current_qty) }));
  await (await as('store.peter')).put(`/inventory/counts/${cnt.id}/lines`, { lines });
  await (await as('gm.daniel')).post(`/inventory/counts/${cnt.id}/post`);
  S('store.peter', 'Stock counts → + Count (Main store), then gm.daniel posts it', 'Month-end stock count', [['Count', 'every item as the system expects, except: Chicken 1.5 kg less, Local lager 2 bottles less']], 'Posting the count writes the differences off as stock variances.');
  // payroll
  const run = await hr.post('/hr/payroll', { period: '2026-12', service_charge: 1500000 });
  const pr = await hr.get(`/hr/payroll/${run.id}`);
  const brian = pr.lines.find((l) => l.employee_id === L.employees['fo.brian']);
  if (brian?.ot_from_clock) await hr.put(`/hr/payroll/${run.id}/lines/${L.employees['fo.brian']}`, { overtime_hours: brian.ot_from_clock });
  await (await as('gm.daniel')).post(`/hr/payroll/${run.id}/approve`);
  const posted = await acc.post(`/hr/payroll/${run.id}/post`);
  await acc.post(`/hr/payroll/${run.id}/pay`, { paid_from: '1030' });
  S('hr.agnes', 'Payroll → December 2026 → Prepare payroll', 'December payroll', [['Service charge to share', '1,500,000'], ['Brian Okello', `use the ${brian?.ot_from_clock || 0} h overtime clocked`], ['Approve', 'gm.daniel'], ['Post to accounts', 'acc.ruth'], ['Mark salaries paid', 'acc.ruth, from 1030 Bank']]).result = `Gross ${ugx(posted.gross)} · PAYE ${ugx(posted.paye)} · NSSF ${ugx(posted.nssf_employee + posted.nssf_employer)} · net ${ugx(posted.net)}`;
  results.payroll = { ...posted, run: run.id };
  results.payrollLines = (await hr.get(`/hr/payroll/${run.id}`)).lines.map((l) => ({ name: `${l.first_name} ${l.last_name}`, department: l.department, basic: l.basic, allowances: l.allowances, overtime: l.overtime, service_charge: l.service_charge, gross: l.gross, paye: l.paye, nssf: l.nssf_employee, lst: l.lst, loans: l.advance_recovery, net: l.net }));
  await audit(D(31));

  /* ---------------- month-end results ---------------- */
  const a = await as('acc.ruth');
  const pl = await a.get('/finance/pl?from=2026-12-01&to=2026-12-31');
  const bs = await a.get('/finance/balance-sheet?to=2026-12-31');
  const cf = await a.get('/finance/cash-flow?from=2026-12-01&to=2026-12-31');
  const vat = await a.get('/finance/vat?from=2026-12-01&to=2026-12-31');
  const ar = await a.get('/finance/ar-aging');
  const ap_ = await a.get('/finance/ap-aging');
  const tb = await a.get('/accounts/trial-balance');
  results.month = { pl, bs, cf, vat, ar, ap: ap_, tb: { debit: tb.total_debit, credit: tb.total_credit }, bankBalance: (await a.get('/finance/accounts')).find((x) => x.code === '1030').balance };
  // bank statement for the reconciliation: every bank line of December except the last banking (in transit)
  const gl = await a.get('/finance/ledger/1030?from=2026-12-01&to=2026-12-31');
  results.month.bankLines = gl.lines.map((l) => ({ date: l.date, description: l.description, debit: l.debit, credit: l.credit }));
  results.month.bankOpening = gl.opening; results.month.bankClosing = gl.closing;
  console.log('OK', days.length, 'days', days.reduce((s, d) => s + d.steps.length, 0), 'steps');
} catch (e) {
  const last = days[days.length - 1];
  console.error('FAILED on', last?.date, last?.title, '\n', e.stack || e);
  process.exitCode = 1;
} finally {
  fs.writeFileSync(path.join(out, 'pack.json'), JSON.stringify({ days, results, L: { types: L.types, planNames: L.planNames } }, null, 1));
  server.close(); await pool.end();
}

async function billByNumber(number) {
  const { rows: [b] } = await pool.query('SELECT * FROM supplier_bills WHERE bill_number=$1', [number]);
  return b;
}

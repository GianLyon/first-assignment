// The December 2026 test pack for Amaya Hotel & Luxury Suites.
//
// Plays a whole month of made-up hotel activity through the real Azeli PMS (its HTTP API, with the real
// permissions of each staff role), day by day with the night audit, on a fresh database set up exactly like a
// newly installed system. Every step is recorded as an instruction a person can repeat in the app, and the
// figures the system produced are kept as the expected results. build-pdf.mjs turns that into the PDF.
//
// Run: PACK_DATABASE_URL=postgres://… node testpack/december.mjs   (the database is wiped first)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, migrate } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seedAll } from '../src/seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DB = process.env.PACK_DATABASE_URL || 'postgres://hk:hk_dev_pw@localhost:5432/hk_pack';
const PASSWORD = 'Amaya-Test-2026';
const HOTEL = 'Amaya Hotel & Luxury Suites';

/* ------------------------------------------------------------------ */
/*  the recorder: every action becomes an instruction                  */
/* ------------------------------------------------------------------ */
const days = []; // [{ date, title, steps: [{ who, where, what, fields, note, result }], checks }]
let today = null;
const newDay = (date, title) => { today = { date, title, steps: [], checks: [] }; days.push(today); };
const S = (who, where, what, fields = [], note = '') => { const s = { who, where, what, fields: fields.filter(Boolean), note, result: '' }; today.steps.push(s); return s; };
const ugx = (n) => Number(n).toLocaleString('en-US');

/* ------------------------------------------------------------------ */
/*  the system                                                         */
/* ------------------------------------------------------------------ */
let base = '';
function client(username) {
  let cookie = '';
  const call = async (method, p, body) => {
    const res = await fetch(base + '/api' + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${username}: ${method} ${p} → ${res.status} ${data?.error || ''}`);
    return data;
  };
  return { username, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p),
    login: (pw) => call('POST', '/auth/login', { username, password: pw }) };
}
const U = {}; // username → client
async function as(username) { if (!U[username]) { U[username] = client(username); await U[username].login(username === 'admin' ? 'admin-pass-123' : PASSWORD); } return U[username]; }

/* ------------------------------------------------------------------ */
/*  people                                                             */
/* ------------------------------------------------------------------ */
const STAFF = [
  // username, full name, role, department (HR), job title, salary, pay method, start date
  ['gm.daniel', 'Daniel Ssemanda', 'general_manager', 'Management', 'General Manager', 4500000, 'bank', '2025-01-06'],
  ['fom.claire', 'Claire Nakato', 'fo_supervisor', 'Front Office', 'Front Office Supervisor', 1500000, 'bank', '2025-02-01'],
  ['fo.brian', 'Brian Okello', 'front_office', 'Front Office', 'Receptionist', 900000, 'mobile_money', '2026-09-01'],
  ['fo.joan', 'Joan Atim', 'front_office', 'Front Office', 'Receptionist', 900000, 'mobile_money', '2025-06-15'],
  ['night.moses', 'Moses Kato', 'night_auditor', 'Front Office', 'Night Auditor', 1000000, 'bank', '2025-03-01'],
  ['acc.ruth', 'Ruth Namubiru', 'accountant', 'Finance', 'Accountant', 1800000, 'bank', '2025-01-20'],
  ['hr.agnes', 'Agnes Achieng', 'hr_officer', 'HR & Administration', 'HR Officer', 1400000, 'bank', '2025-04-01'],
  ['store.peter', 'Peter Mugisha', 'storekeeper', 'Kitchen', 'Storekeeper', 900000, 'mobile_money', '2025-05-10'],
  ['fnb.ivan', 'Ivan Tumusiime', 'fnb_manager', 'Restaurant', 'Food & Beverage Manager', 1600000, 'bank', '2025-02-15'],
  ['wait.sharon', 'Sharon Nabirye', 'waiter', 'Restaurant', 'Waitress', 600000, 'mobile_money', '2025-07-01'],
  ['wait.eric', 'Eric Lubega', 'waiter', 'Bar', 'Barman', 600000, 'mobile_money', '2025-08-01'],
  ['chef.robert', 'Robert Kiggundu', 'kitchen', 'Kitchen', 'Head Chef', 1400000, 'bank', '2025-01-10'],
  ['hk.florence', 'Florence Namutebi', 'hk_supervisor', 'Housekeeping', 'Housekeeping Supervisor', 900000, 'mobile_money', '2025-03-15'],
  ['hk.betty', 'Betty Akello', 'housekeeping', 'Housekeeping', 'Room Attendant', 500000, 'mobile_money', '2025-09-01'],
  ['maint.james', 'James Opio', 'maintenance', 'Maintenance', 'Maintenance Technician', 800000, 'mobile_money', '2025-04-20'],
];
const EXTRA_EMPLOYEES = [ // staff without a sign-in
  ['Grace', 'Nambi', 'Spa', 'Spa Therapist', 700000, 'mobile_money', '2025-10-01'],
  ['Samuel', 'Wanyama', 'Security', 'Security Guard', 450000, 'cash', '2025-05-01'],
  ['Ronald', 'Ochieng', 'Security', 'Security Guard', 450000, 'cash', '2026-11-02'],
];
const COMPANIES = [
  { name: 'Kampala Telecom Ltd', tin: '1000245871', industry: 'Telecoms', contact: 'Ritah Nansubuga', phone: '+256 414 300 100', email: 'travel@kampalatelecom.example', credit_limit: 20000000, terms_days: 30, discount_pct: 10 },
  { name: 'Pearl Bank Uganda Ltd', tin: '1000398222', industry: 'Banking & finance', contact: 'Andrew Kizza', phone: '+256 414 250 250', email: 'admin@pearlbank.example', credit_limit: 15000000, terms_days: 30, discount_pct: 10 },
  { name: 'Rwenzori Construction Ltd', tin: '1001145036', industry: 'Construction', contact: 'Peter Bamwine', phone: '+256 772 410 410', email: 'accounts@rwenzoricon.example', credit_limit: 12000000, terms_days: 30, discount_pct: 5 },
  { name: 'Nile Health Initiative', tin: '1002876540', industry: 'NGO / development', contact: 'Dr. Miriam Auma', phone: '+256 393 220 220', email: 'finance@nilehealth.example', credit_limit: 10000000, terms_days: 15, discount_pct: 0 },
];
const NEW_SUPPLIERS = [
  { name: 'Kampala Meat Packers Ltd', contact: 'Hassan Mutyaba', phone: '+256 701 555 010', tin: '1003300451' },
  { name: 'UMEME Ltd (electricity)', contact: 'Customer care', phone: '+256 312 360 600', tin: '1000027562' },
  { name: 'NWSC (water)', contact: 'Customer care', phone: '+256 313 315 000', tin: '1000037510' },
  { name: 'Fibre Net Uganda (internet)', contact: 'Support desk', phone: '+256 200 900 900', tin: '1004558123' },
];
const SUPPLIER_TIN = { 'Kampala Fresh Produce Ltd': '1002200118', 'Lake Victoria Fish Suppliers': '1002900447', 'Nile Beverages Distributors': '1000781936', 'City Hotel Supplies': '1003112458' };
// test prices (UGX a night, VAT included). Replace with Amaya's real prices before going live.
const RATES = { SCV: 220000, SPV: 260000, SSP: 320000, DLX: 280000, EXE: 350000, TWN: 300000, PH: 900000 };

const G = {}; // guests by key
for (const [key, title, first, last, gender, nat, phone, email, idType, idNo, from] of [
  ['sarah', 'Ms', 'Sarah', 'Johnson', 'female', 'British', '+44 7700 900 123', 'sarah.johnson@example.com', 'Passport', 'GB5521873', 'London'],
  ['patrick', 'Mr', 'Patrick', 'Mugabi', 'male', 'Ugandan', '+256 772 101 202', 'patrick.mugabi@example.com', 'National ID', 'CM85012345ABCD', 'Mbarara'],
  ['allan', 'Mr', 'Allan', 'Mwesigwa', 'male', 'Ugandan', '+256 701 303 404', 'allan.mwesigwa@kampalatelecom.example', 'National ID', 'CM88023456BCDE', 'Gulu'],
  ['linda', 'Ms', 'Linda', 'Chen', 'female', 'Chinese', '+86 138 0013 8000', 'linda.chen@example.com', 'Passport', 'E81234567', 'Shanghai'],
  ['denis', 'Mr', 'Denis', 'Okot', 'male', 'Ugandan', '+256 782 505 606', 'denis.okot@example.com', 'Driving permit', 'DP4471020', 'Lira'],
  ['peterb', 'Eng', 'Peter', 'Bamwine', 'male', 'Ugandan', '+256 772 410 411', 'peter.bamwine@rwenzoricon.example', 'National ID', 'CM79034567CDEF', 'Fort Portal'],
  ['amina', 'Ms', 'Amina', 'Hassan', 'female', 'Kenyan', '+254 722 123 456', 'amina.hassan@example.com', 'Passport', 'AK0459812', 'Nairobi'],
  ['thomas', 'Mr', 'Thomas', 'Müller', 'male', 'German', '+49 151 2345 6789', 'thomas.mueller@example.com', 'Passport', 'C4F7J2L91', 'Munich'],
  ['okello', 'Mr', 'James', 'Okello', 'male', 'Ugandan', '+256 772 707 808', 'james.okello@example.com', 'National ID', 'CM82045678DEFG', 'Kampala'],
  ['grace', 'Ms', 'Grace', 'Atieno', 'female', 'Kenyan', '+254 711 987 654', 'grace.atieno@example.com', 'Passport', 'AK0712233', 'Kisumu'],
  ['david', 'Mr', 'David', 'Smith', 'male', 'American', '+1 202 555 0147', 'david.smith@example.com', 'Passport', '567812349', 'Washington'],
  ['fatuma', 'Mrs', 'Fatuma', 'Nakimuli', 'female', 'Ugandan', '+256 703 909 101', 'fatuma.nakimuli@example.com', 'National ID', 'CF90056789EFGH', 'Jinja'],
  ['kwame', 'Mr', 'Kwame', 'Mensah', 'male', 'Ghanaian', '+233 24 555 1234', 'kwame.mensah@example.com', 'Passport', 'G2345678', 'Accra'],
  ['ritah', 'Ms', 'Ritah', 'Nansubuga', 'female', 'Ugandan', '+256 414 300 101', 'ritah.nansubuga@kampalatelecom.example', 'National ID', 'CF86067890FGHI', 'Entebbe'],
  ['jean', 'Mr', 'Jean-Paul', 'Habimana', 'male', 'Rwandan', '+250 788 123 456', 'jp.habimana@example.com', 'Passport', 'PC1239876', 'Kigali'],
  ['emma', 'Ms', 'Emma', 'Wilson', 'female', 'British', '+44 7700 900 456', 'emma.wilson@example.com', 'Passport', 'GB6634210', 'Manchester'],
  ['miriam', 'Dr', 'Miriam', 'Auma', 'female', 'Ugandan', '+256 393 220 221', 'miriam.auma@nilehealth.example', 'National ID', 'CF81078901GHIJ', 'Tororo'],
  ['raj', 'Mr', 'Raj', 'Patel', 'male', 'Indian', '+91 98200 12345', 'raj.patel@example.com', 'Passport', 'Z4567123', 'Mumbai'],
  ['esther', 'Mrs', 'Esther', 'Kemigisha', 'female', 'Ugandan', '+256 772 121 314', 'esther.kemigisha@example.com', 'National ID', 'CF84089012HIJK', 'Kabale'],
  ['john', 'Mr', 'John', 'Kamau', 'male', 'Kenyan', '+254 733 445 566', 'john.kamau@example.com', 'Passport', 'AK0934571', 'Mombasa'],
  ['andrew', 'Mr', 'Andrew', 'Kizza', 'male', 'Ugandan', '+256 414 250 251', 'andrew.kizza@pearlbank.example', 'National ID', 'CM87090123IJKL', 'Masaka'],
  ['sophie', 'Ms', 'Sophie', 'Martin', 'female', 'French', '+33 6 12 34 56 78', 'sophie.martin@example.com', 'Passport', '18AB34567', 'Lyon'],
  ['moses', 'Mr', 'Moses', 'Wekesa', 'male', 'Ugandan', '+256 752 333 444', 'moses.wekesa@example.com', 'National ID', 'CM91001234JKLM', 'Mbale'],
  ['olivia', 'Ms', 'Olivia', 'Brown', 'female', 'American', '+1 415 555 0199', 'olivia.brown@example.com', 'Passport', '678923451', 'San Francisco'],
  ['ibrahim', 'Mr', 'Ibrahim', 'Ssali', 'male', 'Ugandan', '+256 776 555 666', 'ibrahim.ssali@example.com', 'National ID', 'CM83012345KLMN', 'Kampala'],
  ['naomi', 'Mrs', 'Naomi', 'Tusiime', 'female', 'Ugandan', '+256 783 777 888', 'naomi.tusiime@example.com', 'National ID', 'CF88023456LMNO', 'Mbarara'],
  ['henry', 'Mr', 'Henry', 'Lukwago', 'male', 'Ugandan', '+256 701 999 000', 'henry.lukwago@example.com', 'National ID', 'CM80034567MNOP', 'Entebbe'],
  ['lucy', 'Ms', 'Lucy', 'Wanjiru', 'female', 'Kenyan', '+254 720 111 222', 'lucy.wanjiru@example.com', 'Passport', 'AK1045678', 'Nakuru'],
  ['mark', 'Mr', 'Mark', 'Taylor', 'male', 'Australian', '+61 412 345 678', 'mark.taylor@example.com', 'Passport', 'PA7654321', 'Sydney'],
  ['beatrice', 'Ms', 'Beatrice', 'Nalwoga', 'female', 'Ugandan', '+256 772 222 333', 'beatrice.nalwoga@example.com', 'National ID', 'CF92045678NOPQ', 'Mukono'],
  ['carlos', 'Mr', 'Carlos', 'Garcia', 'male', 'Spanish', '+34 612 345 678', 'carlos.garcia@example.com', 'Passport', 'PAB123456', 'Madrid'],
  ['agatha', 'Mrs', 'Agatha', 'Namirembe', 'female', 'Ugandan', '+256 704 444 555', 'agatha.namirembe@example.com', 'National ID', 'CF85056789OPQR', 'Kampala'],
]) G[key] = { title, first_name: first, last_name: last, gender, nationality: nat, phone, email, id_type: idType, id_number: idNo, coming_from: from };

/* ------------------------------------------------------------------ */
/*  lookups filled during set-up                                       */
/* ------------------------------------------------------------------ */
const L = { types: {}, rooms: {}, plans: {}, companies: {}, suppliers: {}, items: {}, stores: {}, outlets: {}, menu: {}, tables: {}, employees: {}, amenities: {}, therapists: {}, spaRooms: {}, clubPlans: {}, functionRooms: {}, packages: {}, assets: {} };
const R = {}; // bookings by key → { id, code, guest, room }
const results = { setup: {}, daily: [], month: {} };

/* ------------------------------------------------------------------ */
/*  front office helpers                                               */
/* ------------------------------------------------------------------ */
const ADDR_FO = 'Reservations → + New reservation';
async function book(who, key, { guest, type, arrival, nights, plan = 'BAR', source = 'Direct', company, adults = 1, deposit, eta, requests, segment, rooms, repeat = false }) {
  const c = await as(who);
  const g = G[guest];
  const departure = addDays(arrival, nights);
  const roomList = rooms || [{ type, adults }];
  let guestId;
  if (repeat) { const found = await c.get(`/guests?q=${encodeURIComponent(g.last_name)}`); guestId = (found.guests || found).find((x) => x.first_name === g.first_name && x.last_name === g.last_name)?.id; }
  const body = { arrival, departure, source, guest_id: guestId, guest: guestId ? undefined : { ...g }, rooms: roomList.map((r) => ({ room_type_id: L.types[r.type].id, adults: r.adults || 1, rate_plan_id: L.plans[plan] })),
    company_id: company ? L.companies[company].id : undefined, company_name: company || undefined, eta, special_requests: requests, market_segment: segment,
    deposit: deposit ? { amount: deposit.amount, method: deposit.method, reference: deposit.reference, details: deposit.details } : undefined };
  const out = await c.post('/bookings', body);
  out.reservations.forEach((r, i) => { R[i ? `${key}${i + 1}` : key] = { id: r.id, code: r.code, guest, type: roomList[i].type }; });
  const typeText = roomList.map((r) => L.types[r.type].name).join(' + ');
  S(who, ADDR_FO, `Book ${g.first_name} ${g.last_name}${roomList.length > 1 ? ` (${roomList.length} rooms)` : ''}${repeat ? ' (returning guest)' : ''}`, [
    ['Guest', repeat ? `Search and pick the existing guest ${g.first_name} ${g.last_name}` : `${g.title} ${g.first_name} ${g.last_name}, ${g.nationality}, ${g.phone}, ${g.email}`],
    ['ID', `${g.id_type} ${g.id_number}`],
    ['Stay', `${fmt(arrival)} → ${fmt(departure)} (${nights} night${nights > 1 ? 's' : ''})`],
    ['Room(s)', `${typeText}, ${roomList.map((r) => `${r.adults || 1} adult${(r.adults || 1) > 1 ? 's' : ''}`).join(' / ')}`],
    ['Rate plan', L.planNames[plan]],
    ['Source', source], company && ['Company', `${company} (company discount applies)`], segment && ['Segment', segment], eta && ['Arrival time', eta], requests && ['Requests', requests],
    deposit && ['Deposit', `${ugx(deposit.amount)} by ${deposit.method.replace('_', ' ')}${deposit.reference ? `, ref ${deposit.reference}` : ''}`],
  ]).result = `Total ${ugx(out.total)}`;
  return out;
}
async function freeRoom(who, key, { prefer } = {}) {
  const c = await as(who);
  const o = await c.get(`/reservations/${R[key].id}/rooms`);
  const ok = o.rooms.filter((x) => x.same_type && (x.free || x.current) && x.hk_status === 'clean');
  const pick = (prefer && ok.find((x) => x.number === prefer)) || ok[0];
  if (!pick) throw new Error(`No clean free room for ${key}`);
  return pick;
}
async function checkIn(who, key, { prefer, guestExtra } = {}) {
  const c = await as(who);
  const room = await freeRoom(who, key, { prefer });
  await c.post(`/reservations/${R[key].id}/check-in`, { room_id: room.id, guest: guestExtra || {} });
  R[key].room = room.number; L.rooms[room.number] = room.id;
  const g = G[R[key].guest];
  S(who, 'Dashboard → Arrivals → Check in', `Check in ${g.first_name} ${g.last_name}`, [['Room', room.number], ['Registration card', 'Fill in ID, nationality and coming from as on the booking']]).result = `In house in ${room.number}`;
}
async function assignRoom(who, key, { prefer } = {}) {
  const c = await as(who);
  const room = await freeRoom(who, key, { prefer });
  await c.post(`/reservations/${R[key].id}/assign-room`, { room_id: room.id });
  R[key].room = room.number;
  const g = G[R[key].guest];
  S(who, 'Reservation → Assign room', `Hold a room for ${g.first_name} ${g.last_name}`, [['Room', room.number]]);
}
async function balanceOf(key) { const f = await (await as('fom.claire')).get(`/reservations/${R[key].id}`); return f.totals.balance; }
async function settleAndCheckOut(who, key, method, extra = {}) {
  const c = await as(who);
  const bal = await balanceOf(key);
  const g = G[R[key].guest];
  const fields = [['Room', R[key].room]];
  if (bal > 0) {
    if (method === 'usd') {
      const rate = (await c.get('/finance/rates')).today.rate;
      const usd = Math.floor((bal / rate) * 100) / 100;
      const p = await c.post(`/reservations/${R[key].id}/payments`, { method: 'cash', currency: 'USD', fx_amount: usd });
      fields.push(['Payment', `Cash in US dollars: USD ${usd} (Currency → US dollars) = ${ugx(p.amount)}`]);
      const left = await balanceOf(key);
      if (left > 0) { await c.post(`/reservations/${R[key].id}/payments`, { method: 'cash', amount: left }); fields.push(['Then', `the last ${ugx(left)} in shillings (cash)`]); }
    } else {
      const body = { method, amount: bal, ...extra };
      if (method === 'company_account') body.company_id = L.companies[extra.company].id;
      await c.post(`/reservations/${R[key].id}/payments`, body);
      fields.push(['Payment', `${ugx(bal)} by ${({ cash: 'cash (UGX)', card: 'card', mobile_money: 'mobile money', bank_transfer: 'bank transfer', company_account: `company account (${extra.company})` })[method]}${extra.reference ? `, ref ${extra.reference}` : ''}${extra.details?.card_last4 ? `, card ${extra.details.card_brand || ''} ****${extra.details.card_last4}` : ''}${extra.details?.network ? `, ${extra.details.network}` : ''}`]);
    }
  } else fields.push(['Payment', bal === 0 ? 'Nothing to pay (already settled)' : `In credit by ${ugx(-bal)}: nothing to collect`]);
  await c.post(`/reservations/${R[key].id}/check-out`);
  S(who, 'Reservation → Take payment, then Check out', `Check out ${g.first_name} ${g.last_name}`, fields).result = bal > 0 ? `Paid ${ugx(bal)}; checked out` : 'Checked out';
  return R[key].room;
}
async function cleanRooms(numbers) {
  if (!numbers.length) return;
  const c = await as('hk.betty');
  for (const n of numbers) await c.patch(`/rooms/${L.rooms[n]}/housekeeping`, { hk_status: 'clean' });
  S('hk.betty', 'Room board → click the room → Clean', `Clean the rooms guests left today`, [['Rooms', numbers.join(', ')]]).result = 'Vacant clean';
}
async function charge(who, key, department, amount, description) {
  const c = await as(who);
  await c.post(`/reservations/${R[key].id}/charges`, { department, amount, description });
  const g = G[R[key].guest];
  S(who, 'Reservation → Post charge', `Charge ${g.first_name} ${g.last_name}: ${description}`, [['Department', department], ['Amount', ugx(amount)]]);
}

/* ------------------------------------------------------------------ */
/*  POS helpers                                                        */
/* ------------------------------------------------------------------ */
const openShifts = new Set();
async function shift(who, outlet, float = 50000) {
  if (openShifts.has(who)) return;
  const c = await as(who);
  await c.post('/pos/shift/open', { outlet_id: L.outlets[outlet], opening_float: float });
  openShifts.add(who);
  S(who, 'Point of sale → Open shift', `Open the ${outlet} shift`, [['Opening float', ugx(float)]]);
}
async function closeShift(who, { short = 0 } = {}) {
  if (!openShifts.has(who)) return;
  const c = await as(who);
  const s = await c.get('/pos/shift');
  const expected = Number(s.expected_cash);
  const counted = expected - short;
  const out = await c.post('/pos/shift/close', { counted_cash: counted, notes: short ? `Short ${ugx(short)}` : undefined });
  openShifts.delete(who);
  S(who, 'Point of sale → Close shift', 'Count the till and close the shift', [['Cash counted', ugx(counted)], short && ['Note', `Short ${ugx(short)}`]]).result = `Expected ${ugx(out.expected_cash ?? expected)}${short ? `, short ${ugx(short)}` : ''}`;
}
async function bill(who, outlet, { table, room, covers = 2, items, pay, note }) {
  const c = await as(who);
  await shift(who, outlet);
  const body = { outlet_id: L.outlets[outlet], covers };
  if (table) body.table_id = L.tables[`${outlet}/${table}`];
  if (room) body.reservation_id = R[room].id;
  const ch = await c.post('/pos/checks', body);
  for (const [name, qty, option] of items) await c.post(`/pos/checks/${ch.id}/lines`, { item_id: L.menu[name], qty, option });
  await c.post(`/pos/checks/${ch.id}/send`);
  const full = await c.get(`/pos/checks/${ch.id}`);
  const total = full.total;
  let payments;
  if (pay === 'room') payments = [{ method: 'room', amount: total, reservation_id: R[room].id }];
  else if (Array.isArray(pay)) payments = pay.map(([m, a]) => ({ method: m, amount: a === 'rest' ? total - pay.filter((x) => x[1] !== 'rest').reduce((s, x) => s + x[1], 0) : a }));
  else payments = [{ method: pay, amount: total }];
  await c.post(`/pos/checks/${ch.id}/settle`, { payments });
  const where = room ? `room ${R[room].room} (${G[R[room].guest].first_name} ${G[R[room].guest].last_name})` : `table ${table}`;
  S(who, `Point of sale → ${outlet}`, `${outlet} bill for ${where}`, [
    ['Items', items.map(([n, q, o]) => `${q} × ${n}${o ? ` (${o})` : ''}`).join(', ')],
    ['Send', 'Send to kitchen / bar'],
    ['Settle', pay === 'room' ? 'Charge to room' : Array.isArray(pay) ? payments.map((p) => `${ugx(p.amount)} ${p.method.replace('_', ' ')}`).join(' + ') : `${pay.replace('_', ' ')}`],
    note && ['Note', note],
  ]).result = `Bill total ${ugx(total)}`;
  return total;
}

/* ------------------------------------------------------------------ */
/*  date helpers                                                       */
/* ------------------------------------------------------------------ */
function addDays(d, n) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function fmt(d) { return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
const D = (n) => `2026-12-${String(n).padStart(2, '0')}`;

export { as, S, newDay, days, results, L, R, G, U, ugx, fmt, addDays, D, book, checkIn, assignRoom, settleAndCheckOut, cleanRooms, charge, bill, shift, closeShift, balanceOf,
  STAFF, EXTRA_EMPLOYEES, COMPANIES, NEW_SUPPLIERS, SUPPLIER_TIN, RATES, PASSWORD, HOTEL, DB, here };
export function setBase(b) { base = b; }
export async function startSystem() {
  const pool = createPool(DB);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(pool);
  await seedAll(pool, { PROPERTY_NAME: HOTEL, ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-pass-123', BUSINESS_DATE: '2026-11-30' }, () => {});
  const server = createApp(pool).listen(0);
  setBase(`http://127.0.0.1:${server.address().port}`);
  return { pool, server };
}
export { fs, path };

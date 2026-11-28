// Phase 24: daily cash control. US dollars at the day's rate, cashier cash-ups with over/short,
// banking with deposit slips (and the exchange difference on dollars), petty cash on a float,
// the daily cash & revenue report, the cash-flow statement, VAT workings and marking a test period.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, stopTestServer, client, ok, book, typeId, roomId, DAY0 } from './helpers.js';

let admin, fd, fd2, acc, mgr, night, res1, res2;
const users = {};
const bal = async (code) => (ok(await admin.get('/api/finance/accounts'))).find((a) => a.code === code).balance;

before(async () => {
  await startTestServer({});
  admin = client(); await admin.login('admin', 'admin-pass-123');
  for (const [username, role] of [['fd1', 'front_office'], ['fd2', 'front_office'], ['acc1', 'accountant'], ['mgr1', 'manager'], ['night1', 'night_auditor']]) {
    users[username] = ok(await admin.post('/api/users', { username, full_name: username.toUpperCase(), role, password: 'password-123' }));
  }
  fd = client(); await fd.login('fd1', 'password-123');
  fd2 = client(); await fd2.login('fd2', 'password-123');
  acc = client(); await acc.login('acc1', 'password-123');
  mgr = client(); await mgr.login('mgr1', 'password-123');
  night = client(); await night.login('night1', 'password-123');
  res1 = ok(await book(fd, await typeId(fd, 'STD'), DAY0, '2026-11-12', 'Dollar'));
  ok(await fd.post(`/api/reservations/${res1.id}/check-in`, { room_id: await roomId(fd, '101') }));
  res2 = ok(await book(fd, await typeId(fd, 'DLX'), DAY0, '2026-11-11', 'Shilling'));
  ok(await fd.post(`/api/reservations/${res2.id}/check-in`, { room_id: await roomId(fd, '201') }));
});
after(stopTestServer);

test('US dollar cash is taken at the day\'s rate and kept in its own cash account', async () => {
  const no = await fd.post(`/api/reservations/${res1.id}/payments`, { method: 'cash', currency: 'USD', fx_amount: 100 });
  assert.equal(no.status, 409); assert.match(no.data.error, /rate/);
  assert.equal((await fd.put('/api/finance/rates', { rate: 5 })).status, 400);
  ok(await fd.put('/api/finance/rates', { rate: 3700 }));
  const p = ok(await fd.post(`/api/reservations/${res1.id}/payments`, { method: 'cash', currency: 'USD', fx_amount: 100, amount: 1 }));
  assert.equal(p.amount, 370000); assert.equal(p.currency, 'USD'); assert.equal(Number(p.fx_amount), 100);
  assert.equal((await fd.post(`/api/reservations/${res1.id}/payments`, { method: 'card', currency: 'USD', fx_amount: 10 })).status, 400); // only cash
  assert.equal(await bal('1001'), 370000);
  ok(await fd.post(`/api/reservations/${res2.id}/payments`, { method: 'cash', amount: 250000 }));
  ok(await fd.post(`/api/reservations/${res2.id}/payments`, { method: 'mobile_money', amount: 100000, details: { network: 'MTN' } }));
  ok(await fd2.post(`/api/reservations/${res2.id}/payments`, { method: 'cash', amount: 50000 }));
});

test('cash-ups: expected vs counted, over/short posted, a recount replaces it, someone else checks it', async () => {
  let c = ok(await fd.get('/api/finance/cashups'));
  assert.deepEqual([c.mine.expected.cash_ugx, c.mine.expected.cash_usd, c.mine.expected.mobile_money], [250000, 100, 100000]);
  assert.equal(c.cashups.length, 0); assert.equal(c.supervisor, false);
  // count by notes: 4 × 50,000 + 2 × 20,000 + 1 × 5,000 = 245,000 (5,000 short), and the 100 dollars
  let cu = ok(await fd.post('/api/finance/cashups', { denominations: { 50000: 4, 20000: 2, 5000: 1 }, counted_usd: 100 }));
  assert.equal(cu.variance_ugx, -5000);
  assert.equal(await bal('6950'), 5000);
  // a recount: the 5,000 note was in the drawer after all
  cu = ok(await fd.post('/api/finance/cashups', { counted_ugx: 250000, counted_usd: 100 }));
  assert.equal(cu.variance_ugx, 0); assert.equal(await bal('6950'), 0);
  // fd2 has not cashed up yet: the supervisor sees that
  c = ok(await night.get('/api/finance/cashups'));
  assert.ok(c.not_cashed_up.some((u) => u.full_name === 'FD2'));
  assert.equal((await fd.post(`/api/finance/cashups/${cu.id}/verify`, {})).status, 403); // not your own
  ok(await night.post(`/api/finance/cashups/${cu.id}/verify`, {}));
  assert.equal((await fd.post('/api/finance/cashups', { counted_ugx: 1 })).status, 409); // checked: locked
  // fd2 is 2,000 over: the supervisor must explain it to accept
  const c2 = ok(await fd2.post('/api/finance/cashups', { counted_ugx: 52000 }));
  assert.equal(c2.variance_ugx, 2000);
  assert.equal((await night.post(`/api/finance/cashups/${c2.id}/verify`, {})).status, 400);
  ok(await night.post(`/api/finance/cashups/${c2.id}/verify`, { note: 'Guest left change' }));
  assert.equal(await bal('6950'), -2000);
});

test('banking: shillings to the bank with a slip; dollars at the bank rate with the exchange difference', async () => {
  const before = ok(await acc.get('/api/finance/bankings')).position;
  assert.equal(before.cash_ugx, 302000); assert.equal(before.usd.usd, 100); assert.equal(before.usd.book_value, 370000);
  assert.equal((await fd.post('/api/finance/bankings', { ugx_amount: 1000, slip_no: 'X' })).status, 403); // front desk cannot bank; accountants and night auditors can
  assert.equal((await night.post('/api/finance/bankings', { ugx_amount: 999999999, slip_no: 'S1' })).status, 409);
  assert.equal((await night.post('/api/finance/bankings', { ugx_amount: 1000 })).status, 400); // slip number required
  const b = ok(await night.post('/api/finance/bankings', { slip_no: 'STB-00451', ugx_amount: 300000, usd_amount: 100, usd_rate: 3650, deposited_by: 'Night auditor' }));
  assert.equal(b.fx_difference, -5000); // banked at 3,650, taken at 3,700
  assert.equal(await bal('1000'), 2000); assert.equal(await bal('1001'), 0);
  assert.equal(await bal('1030'), 300000 + 365000);
  assert.equal(await bal('4950'), 5000); // a loss: debit balance on a revenue account
  const slip = ok(await acc.get(`/api/finance/bankings/${b.id}`));
  assert.equal(slip.slip_no, 'STB-00451'); assert.equal(slip.usd_amount, 100);
});

test('petty cash: float, vouchers numbered, cannot overspend, top-up back to the float', async () => {
  ok(await acc.put('/api/finance/petty/float', { float: 200000 }));
  let p = ok(await acc.get('/api/finance/petty'));
  assert.equal(p.top_up_needed, 200000);
  ok(await acc.post('/api/finance/petty/top-up', { from_account: '1030' }));
  const v = ok(await acc.post('/api/finance/expenses', { account_code: '6500', paid_from: '1005', amount: 45000, payee: 'Total Energies', description: 'Fuel for the hotel van' }));
  assert.equal(v.voucher_no, 'PV0001');
  assert.equal((await acc.post('/api/finance/expenses', { account_code: '6900', paid_from: '1005', amount: 500000, payee: 'X', description: 'Too much' })).status, 409);
  p = ok(await acc.get('/api/finance/petty'));
  assert.deepEqual([p.balance, p.spent_since_top_up, p.top_up_needed, p.vouchers.length], [155000, 45000, 45000, 1]);
  ok(await acc.post('/api/finance/petty/top-up', {}));
  p = ok(await acc.get('/api/finance/petty'));
  assert.deepEqual([p.balance, p.top_up_needed, p.vouchers.length], [200000, 0, 0]);
  assert.equal((await acc.post('/api/finance/petty/top-up', {})).status, 409);
});

test('daily report, cash flow and VAT workings add up', async () => {
  const d = ok(await acc.get('/api/finance/daily'));
  assert.equal(d.date, DAY0);
  assert.equal(d.rooms.sold, 2); assert.equal(d.audited, false);
  assert.equal(d.takings_total, 370000 + 250000 + 100000 + 50000);
  assert.ok(d.takings.some((t) => t.method === 'cash' && t.currency === 'USD' && t.usd === 100));
  assert.equal(d.cashups.length, 2);
  assert.equal(d.bankings.length, 1);
  const cash = d.cash.find((x) => x.code === '1000');
  assert.equal(cash.opening + cash.in - cash.out, cash.closing);
  assert.equal(d.ledger.guest.closing, -770000); // paid ahead of the room charges
  // night audit posts room charges; the report then shows audited figures
  for (const r of [res2]) { const f = ok(await fd.get(`/api/reservations/${r.id}`)); assert.ok(f); }
  ok(await fd.put(`/api/reservations/${res2.id}`, { departure: '2026-11-12' })); // nobody due out tonight
  ok(await night.post('/api/night-audit'));
  const d2 = ok(await acc.get(`/api/finance/daily?date=${DAY0}`));
  assert.equal(d2.audited, true); assert.equal(d2.rooms.sold, 2);
  assert.ok(d2.revenue.find((r) => r.code === '4000').net > 0);
  assert.equal(d2.revenue_gross, d2.revenue_net + d2.vat);
  const cf = ok(await acc.get(`/api/finance/cash-flow?from=${DAY0}&to=2026-11-11`));
  assert.equal(cf.reconciles, true);
  assert.equal(cf.opening + cf.net_change, cf.closing);
  assert.ok(cf.operating.find((x) => x.key === 'guests').amount >= 770000);
  assert.ok(cf.operating.find((x) => x.key === 'expenses').amount < 0);
  const vatRes = await acc.raw(`/api/finance/vat-workings?from=${DAY0}&to=2026-11-11`);
  assert.equal(vatRes.status, 200);
  assert.match(await vatRes.text(), /^"Section","Date","Supplier \/ description","Supplier TIN"/);
});

test('a live system can be marked as a test period, then cleared like sample data', async () => {
  assert.equal((await mgr.post('/api/demo/mark-test', { confirm: 'Test Hotel' })).status, 403);
  assert.equal((await admin.post('/api/demo/mark-test', { confirm: 'wrong' })).status, 400);
  ok(await admin.post('/api/demo/mark-test', { confirm: 'Test Hotel' }));
  assert.equal((await admin.post('/api/demo/mark-test', { confirm: 'Test Hotel' })).status, 409);
  ok(await admin.post('/api/demo/remove', { confirm: 'Test Hotel' }));
  assert.equal(await bal('1030'), 0);
  assert.equal(ok(await acc.get('/api/finance/bankings')).list.length, 0);
});

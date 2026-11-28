// Phase 24: daily cash control and more statements.
// Exchange rates, cashier cash-ups, banking with deposit slips, petty cash on an imprest float,
// the daily cash & revenue report, the cash-flow statement and the VAT workings for URA.
import { HttpError, audit } from '../auth.js';
import { postJournal } from '../ledger.js';
import { getSettings } from './frontoffice.js';
import { recordTransfer } from './finance.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (d) => typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
const text = (v, field, { required = false, max = 200 } = {}) => {
  const s = v == null ? '' : String(v).trim();
  if (required && !s) throw new HttpError(400, `${field} is required.`);
  if (s.length > max) throw new HttpError(400, `${field} is too long.`);
  return s || null;
};
const int0 = (v, field) => { const n = Number(v || 0); if (!Number.isInteger(n) || n < 0) throw new HttpError(400, `${field} must be a whole number of shillings.`); return n; };
const usd0 = (v, field) => { const n = Math.round(Number(v || 0) * 100) / 100; if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `${field} must be an amount in US dollars.`); return n; };
const n = (v) => Number(v || 0);
export const CASH = '1000', CASH_USD = '1001', PETTY = '1005', BANK = '1030', FX = '4950', OVER_SHORT = '6950';
export const UGX_NOTES = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];

/* ---------------- exchange rates ---------------- */
export async function setRate(db, user, b) {
  const s = await getSettings(db);
  const date = b.date && isDate(b.date) ? b.date : s.business_date;
  const rate = Math.round(Number(b.rate) * 10000) / 10000;
  if (!(rate >= 100 && rate <= 100000)) throw new HttpError(400, 'Enter the rate in shillings for one US dollar, e.g. 3700.');
  await db.query(`INSERT INTO exchange_rates (rate_date, currency, rate, set_by) VALUES ($1,'USD',$2,$3)
    ON CONFLICT (rate_date, currency) DO UPDATE SET rate=EXCLUDED.rate, set_by=EXCLUDED.set_by, set_at=now()`, [date, rate, user.id]);
  await audit(db, user, 'finance.fx_rate', 'exchange_rate', null, { date, currency: 'USD', rate });
  return { date, currency: 'USD', rate };
}
/** The US dollar rate for a business date (the latest one set on or before it), or null. */
export async function rateFor(db, date) {
  const { rows: [r] } = await db.query("SELECT rate, to_char(rate_date,'YYYY-MM-DD') AS date FROM exchange_rates WHERE currency='USD' AND rate_date <= $1 ORDER BY rate_date DESC LIMIT 1", [date]);
  return r ? { rate: n(r.rate), date: r.date } : null;
}
/** A payment taken in US dollars: settled in UGX at today's rate. Used by front-desk payments. */
export async function usdToUgx(db, date, fxAmount) {
  const fx = Math.round(Number(fxAmount) * 100) / 100;
  if (!(fx > 0)) throw new HttpError(400, 'Enter the US dollars received.');
  const r = await rateFor(db, date);
  if (!r || r.date !== date) throw new HttpError(409, "Set today's US dollar rate first (Finance → Daily cash → Exchange rate).");
  return { fx_amount: fx, fx_rate: r.rate, amount: Math.round(fx * r.rate) };
}

/* ---------------- cash-ups ---------------- */
/** What a cashier should have, from everything they took that business date outside a restaurant/bar till shift. */
export async function expectedFor(db, userId, date) {
  const q = async (sql) => (await db.query(sql, [userId, date])).rows;
  const fd = await q(`SELECT method, currency, SUM(amount)::bigint AS ugx, COALESCE(SUM(fx_amount),0) AS fx FROM payments
    WHERE posted_by=$1 AND business_date=$2 AND NOT voided AND method IN ('cash','card','mobile_money','bank_transfer') GROUP BY method, currency`);
  const club = await q("SELECT method, SUM(amount)::bigint AS ugx FROM club_payments WHERE created_by=$1 AND business_date=$2 AND method <> 'room' GROUP BY method");
  const ev = await q(`SELECT account_code, SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END)::bigint AS ugx FROM event_payments WHERE created_by=$1 AND business_date=$2 GROUP BY account_code`);
  const out = { cash_ugx: 0, cash_usd: 0, cash_usd_ugx: 0, card: 0, mobile_money: 0, bank_transfer: 0, lines: [] };
  for (const r of fd) {
    if (r.method === 'cash' && r.currency === 'USD') { out.cash_usd += n(r.fx); out.cash_usd_ugx += n(r.ugx); } else if (r.method === 'cash') out.cash_ugx += n(r.ugx); else out[r.method] += n(r.ugx);
    out.lines.push({ source: 'Guest bills', method: r.method, currency: r.currency, ugx: n(r.ugx), usd: r.currency === 'USD' ? n(r.fx) : null });
  }
  for (const r of club) { out[r.method === 'cash' ? 'cash_ugx' : r.method] += n(r.ugx); out.lines.push({ source: 'Health club', method: r.method, currency: 'UGX', ugx: n(r.ugx) }); }
  const byAcct = { 1000: 'cash', 1010: 'card', 1020: 'mobile_money', 1030: 'bank_transfer' };
  for (const r of ev) { const m = byAcct[r.account_code]; if (!m) continue; out[m === 'cash' ? 'cash_ugx' : m] += n(r.ugx); out.lines.push({ source: 'Events', method: m, currency: 'UGX', ugx: n(r.ugx) }); }
  out.cash_usd = Math.round(out.cash_usd * 100) / 100;
  return out;
}
async function cashupFor(db, userId, date) {
  const { rows: [c] } = await db.query('SELECT * FROM cashups WHERE user_id=$1 AND business_date=$2 FOR UPDATE', [userId, date]);
  return c || null;
}
/** The cashier counts the drawer. The difference against what they took goes to cash over & short. */
export async function submitCashup(db, user, b) {
  const s = await getSettings(db);
  const date = b.date && isDate(b.date) ? b.date : s.business_date;
  if (date > s.business_date) throw new HttpError(400, 'You cannot cash up a future day.');
  const old = await cashupFor(db, user.id, date);
  if (old?.status === 'verified') throw new HttpError(409, 'This cash-up has already been checked by a supervisor. Ask them to reopen it.');
  const exp = await expectedFor(db, user.id, date);
  const den = {};
  let counted;
  if (b.denominations && typeof b.denominations === 'object' && Object.keys(b.denominations).length) {
    counted = 0;
    for (const v of UGX_NOTES) {
      const k = Number(b.denominations[v] || 0);
      if (!Number.isInteger(k) || k < 0 || k > 100000) throw new HttpError(400, 'Enter how many of each note and coin.');
      if (k) { den[v] = k; counted += k * v; }
    }
  } else counted = int0(b.counted_ugx, 'Cash counted');
  const countedUsd = usd0(b.counted_usd, 'Dollars counted');
  const rate = exp.cash_usd || countedUsd ? (await rateFor(db, date))?.rate : null;
  if ((exp.cash_usd || countedUsd) && !rate) throw new HttpError(409, 'Set the US dollar rate for this day first.');
  const varUgx = counted - exp.cash_ugx;
  const varUsd = Math.round((countedUsd - exp.cash_usd) * 100) / 100;
  const varUsdUgx = varUsd ? Math.round(varUsd * rate) : 0;
  if (old?.journal_entry_id) { // a recount replaces the earlier one
    const { rows: lines } = await db.query('SELECT account_code AS account, debit, credit FROM journal_lines WHERE entry_id=$1', [old.journal_entry_id]);
    await postJournal(db, { date, description: `Cash-up recount: earlier difference reversed (${user.full_name || user.username})`, refType: 'cashup', refId: old.id, userId: user.id, lines: lines.map((l) => ({ account: l.account, debit: n(l.credit), credit: n(l.debit) })) });
  }
  const jl = [];
  const diff = (acct, v) => { if (v > 0) jl.push({ account: acct, debit: v }, { account: OVER_SHORT, credit: v }); if (v < 0) jl.push({ account: OVER_SHORT, debit: -v }, { account: acct, credit: -v }); };
  diff(CASH, varUgx); diff(CASH_USD, varUsdUgx);
  const vals = [exp.cash_ugx, counted, exp.cash_usd, countedUsd, rate, exp.card, exp.mobile_money, exp.bank_transfer, den, varUgx + varUsdUgx, text(b.notes, 'Notes', { max: 500 })];
  let c;
  if (old) ({ rows: [c] } = await db.query(`UPDATE cashups SET expected_ugx=$2, counted_ugx=$3, expected_usd=$4, counted_usd=$5, usd_rate=$6, card_total=$7, momo_total=$8, bank_total=$9, denominations=$10, variance_ugx=$11, notes=$12, submitted_at=now(), journal_entry_id=NULL WHERE id=$1 RETURNING *`, [old.id, ...vals]));
  else ({ rows: [c] } = await db.query(`INSERT INTO cashups (user_id, business_date, expected_ugx, counted_ugx, expected_usd, counted_usd, usd_rate, card_total, momo_total, bank_total, denominations, variance_ugx, notes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`, [user.id, date, ...vals]));
  if (jl.length) {
    const entry = await postJournal(db, { date, description: `Cash-up ${date}: ${varUgx + varUsdUgx > 0 ? 'over' : 'short'} (${user.full_name || user.username})`, refType: 'cashup', refId: c.id, userId: user.id, lines: jl });
    await db.query('UPDATE cashups SET journal_entry_id=$2 WHERE id=$1', [c.id, entry]);
  }
  await audit(db, user, 'finance.cashup', 'cashup', c.id, { date, expected: exp.cash_ugx, counted, expected_usd: exp.cash_usd, counted_usd: countedUsd, variance: varUgx + varUsdUgx });
  return { ...c, variance_ugx: n(c.variance_ugx) };
}
export async function verifyCashup(db, user, id, { note, reopen = false } = {}) {
  const { rows: [c] } = await db.query('SELECT * FROM cashups WHERE id=$1 FOR UPDATE', [id]);
  if (!c) throw new HttpError(404, 'Cash-up not found.');
  if (c.user_id === user.id) throw new HttpError(403, 'Someone else must check your cash-up.');
  if (reopen) {
    if (c.status !== 'verified') throw new HttpError(409, 'This cash-up is not checked yet.');
    await db.query("UPDATE cashups SET status='submitted', verified_by=NULL, verified_at=NULL, verify_note=$2 WHERE id=$1", [id, text(note, 'Note', { max: 300 })]);
  } else {
    if (c.status === 'verified') throw new HttpError(409, 'Already checked.');
    if (n(c.variance_ugx) !== 0 && !String(note || '').trim()) throw new HttpError(400, 'Explain the difference before accepting it.');
    await db.query("UPDATE cashups SET status='verified', verified_by=$2, verified_at=now(), verify_note=$3 WHERE id=$1", [id, user.id, text(note, 'Note', { max: 300 })]);
  }
  await audit(db, user, reopen ? 'finance.cashup_reopen' : 'finance.cashup_verify', 'cashup', id, { variance: n(c.variance_ugx) });
}
export async function listCashups(db, date) {
  const { rows } = await db.query(`SELECT c.*, to_char(c.business_date,'YYYY-MM-DD') AS d, u.full_name, u.username, v.full_name AS verified_by_name FROM cashups c JOIN users u ON u.id=c.user_id LEFT JOIN users v ON v.id=c.verified_by
    WHERE c.business_date=$1 ORDER BY u.full_name`, [date]);
  // people who took money that day but have not cashed up yet
  const { rows: missing } = await db.query(`SELECT DISTINCT u.id, u.full_name FROM users u WHERE u.id IN (
      SELECT posted_by FROM payments WHERE business_date=$1 AND NOT voided AND method IN ('cash','card','mobile_money','bank_transfer')
      UNION SELECT created_by FROM club_payments WHERE business_date=$1 AND method <> 'room'
      UNION SELECT created_by FROM event_payments WHERE business_date=$1)
    AND NOT EXISTS (SELECT 1 FROM cashups c WHERE c.user_id=u.id AND c.business_date=$1) ORDER BY u.full_name`, [date]);
  return { date, cashups: rows.map((c) => ({ ...c, expected_usd: n(c.expected_usd), counted_usd: n(c.counted_usd), usd_rate: c.usd_rate ? n(c.usd_rate) : null, variance_ugx: n(c.variance_ugx) })), not_cashed_up: missing };
}

/* ---------------- banking ---------------- */
async function balance(db, code) { const { rows: [b] } = await db.query('SELECT COALESCE(SUM(debit - credit),0) AS b FROM journal_lines WHERE account_code=$1', [code]); return n(b.b); }
/** US dollars that should be in the safe, and what they are worth in the books. */
export async function usdOnHand(db) {
  const { rows: [u] } = await db.query(`SELECT
      COALESCE((SELECT SUM(fx_amount) FROM payments WHERE currency='USD' AND method='cash' AND NOT voided),0)
    + COALESCE((SELECT SUM(counted_usd - expected_usd) FROM cashups),0)
    - COALESCE((SELECT SUM(usd_amount) FROM bankings),0) AS usd`);
  const usd = Math.round(n(u.usd) * 100) / 100, book = await balance(db, CASH_USD);
  return { usd, book_value: book, average_rate: usd > 0 ? Math.round((book / usd) * 100) / 100 : null };
}
export async function cashPosition(db) {
  return { cash_ugx: await balance(db, CASH), usd: await usdOnHand(db), petty: await balance(db, PETTY) };
}
export async function createBanking(db, user, b) {
  const s = await getSettings(db);
  const date = b.date && isDate(b.date) ? b.date : s.business_date;
  if (date > s.business_date) throw new HttpError(400, 'The banking date cannot be after the business date.');
  const { rows: [to] } = await db.query('SELECT * FROM accounts WHERE code=$1 AND active AND is_cash', [String(b.to_account || BANK)]);
  if (!to || [CASH, CASH_USD, PETTY].includes(to.code)) throw new HttpError(400, 'Choose the bank account the money went into.');
  const slip = text(b.slip_no, 'Deposit slip number', { required: true, max: 40 });
  const ugx = int0(b.ugx_amount, 'Shillings banked'), usd = usd0(b.usd_amount, 'Dollars banked');
  if (!ugx && !usd) throw new HttpError(400, 'Enter the shillings and/or dollars banked.');
  const cash = await balance(db, CASH);
  if (ugx > cash) throw new HttpError(409, `Cash on hand in the books is only UGX ${cash.toLocaleString('en-US')}.`);
  const jl = [];
  let bookValue = 0, gain = 0, rate = null;
  if (usd) {
    rate = Math.round(Number(b.usd_rate) * 10000) / 10000;
    if (!(rate >= 100)) throw new HttpError(400, "Enter the bank's rate for the dollars.");
    const on = await usdOnHand(db);
    if (usd > on.usd + 0.001) throw new HttpError(409, `Only USD ${on.usd} should be in the safe.`);
    bookValue = Math.abs(usd - on.usd) < 0.001 ? on.book_value : Math.round(usd * on.average_rate);
    const credited = Math.round(usd * rate);
    gain = credited - bookValue;
    jl.push({ account: to.code, debit: credited }, { account: CASH_USD, credit: bookValue });
    if (gain > 0) jl.push({ account: FX, credit: gain }); if (gain < 0) jl.push({ account: FX, debit: -gain });
  }
  if (ugx) jl.push({ account: to.code, debit: ugx }, { account: CASH, credit: ugx });
  const { rows: [bk] } = await db.query(`INSERT INTO bankings (banking_date, to_account, slip_no, ugx_amount, usd_amount, usd_rate, usd_book_value, fx_difference, deposited_by, notes, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [date, to.code, slip, ugx, usd, rate, bookValue, gain, text(b.deposited_by, 'Deposited by', { max: 80 }) || user.full_name, text(b.notes, 'Notes', { max: 300 }), user.id]);
  const entry = await postJournal(db, { date, description: `Banking, slip ${slip}`, refType: 'banking', refId: bk.id, userId: user.id, lines: jl });
  await db.query('UPDATE bankings SET journal_entry_id=$2 WHERE id=$1', [bk.id, entry]);
  await audit(db, user, 'finance.banking', 'banking', bk.id, { slip, ugx, usd, rate, gain });
  return { ...bk, usd_amount: n(bk.usd_amount) };
}
export async function getBanking(db, id) {
  const { rows: [b] } = await db.query(`SELECT b.*, to_char(b.banking_date,'YYYY-MM-DD') AS d, a.name AS account_name, u.full_name AS created_by_name FROM bankings b JOIN accounts a ON a.code=b.to_account LEFT JOIN users u ON u.id=b.created_by WHERE b.id=$1`, [id]);
  if (!b) throw new HttpError(404, 'Banking not found.');
  return { ...b, usd_amount: n(b.usd_amount), usd_rate: b.usd_rate ? n(b.usd_rate) : null };
}

/* ---------------- petty cash ---------------- */
export async function pettyCash(db) {
  const s = await getSettings(db);
  const { rows: [last] } = await db.query(`SELECT id, to_char(transfer_date,'YYYY-MM-DD') AS d, amount, created_at FROM transfers WHERE to_account=$1 ORDER BY id DESC LIMIT 1`, [PETTY]);
  const { rows: vouchers } = await db.query(`SELECT e.id, e.voucher_no, to_char(e.expense_date,'YYYY-MM-DD') AS d, e.payee, e.description, e.amount, e.vat, a.name AS account_name, u.full_name AS by_name
    FROM expenses e JOIN accounts a ON a.code=e.account_code LEFT JOIN users u ON u.id=e.created_by
    WHERE e.paid_from=$1 AND ($2::timestamptz IS NULL OR e.created_at > $2) ORDER BY e.id DESC LIMIT 200`, [PETTY, last?.created_at ?? null]);
  const bal = await balance(db, PETTY), float = n(s.petty_cash_float);
  return { float, balance: bal, spent_since_top_up: vouchers.reduce((a, v) => a + n(v.amount), 0), top_up_needed: Math.max(0, float - bal), last_top_up: last ? { d: last.d, amount: n(last.amount) } : null, vouchers: vouchers.map((v) => ({ ...v, amount: n(v.amount), vat: n(v.vat) })) };
}
export async function setPettyFloat(db, user, amount) {
  const f = int0(amount, 'Float');
  await db.query('UPDATE settings SET petty_cash_float=$1 WHERE id=1', [f]);
  await audit(db, user, 'finance.petty_float', 'settings', 1, { float: f });
  return { float: f };
}
/** Bring petty cash back up to its float, from the bank or the main cash. */
export async function topUpPetty(db, user, { from_account } = {}) {
  const p = await pettyCash(db);
  if (!p.float) throw new HttpError(400, 'Set the petty cash float first.');
  if (p.top_up_needed <= 0) throw new HttpError(409, 'Petty cash is already at its float.');
  return recordTransfer(db, user, { from_account: from_account || BANK, to_account: PETTY, amount: p.top_up_needed, description: `Petty cash top-up to its float of UGX ${p.float.toLocaleString('en-US')}` });
}

/* ---------------- daily cash & revenue report ---------------- */
export async function dailyReport(db, date) {
  const s = await getSettings(db);
  if (!isDate(date)) date = s.business_date;
  const q = async (sql, p = [date]) => (await db.query(sql, p)).rows;
  const [rooms] = await q(`SELECT (SELECT count(*) FROM rooms WHERE active)::int AS total,
      (SELECT count(*) FROM rooms rm WHERE rm.active AND EXISTS (SELECT 1 FROM room_blocks b WHERE b.room_id=rm.id AND b.kind='out_of_order' AND b.released_at IS NULL AND b.date_from <= $1 AND (b.date_to IS NULL OR b.date_to > $1)))::int AS ooo,
      (SELECT count(*) FROM folio_charges WHERE department='rooms' AND business_date=$1 AND NOT voided AND description LIKE 'Room charge, night of%')::int AS sold_audited,
      (SELECT COALESCE(SUM(amount),0) FROM folio_charges WHERE department='rooms' AND business_date=$1 AND NOT voided AND description LIKE 'Room charge, night of%')::bigint AS room_gross,
      (SELECT count(*) FROM reservations WHERE status='in_house')::int AS in_house_now,
      (SELECT count(*) FROM reservations WHERE arrival=$1 AND status IN ('in_house','checked_out'))::int AS arrivals,
      (SELECT count(*) FROM reservations WHERE departure=$1 AND status='checked_out')::int AS departures,
      (SELECT count(*) FROM reservations WHERE arrival=$1 AND status='no_show')::int AS no_shows,
      (SELECT count(*) FROM night_audits WHERE business_date=$1)::int AS audited`);
  const audited = rooms.audited > 0;
  const sold = audited ? rooms.sold_audited : rooms.in_house_now;
  const sellable = Math.max(0, rooms.total - rooms.ooo);
  const revenue = (await q(`SELECT a.code, a.name, SUM(l.credit - l.debit)::bigint AS net FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.code=l.account_code
      WHERE e.business_date=$1 AND a.type='revenue' AND a.code NOT IN ('4950') GROUP BY a.code, a.name HAVING SUM(l.credit - l.debit) <> 0 ORDER BY a.code`)).map((r) => ({ ...r, net: n(r.net) }));
  const [vat] = await q(`SELECT COALESCE(SUM(l.credit - l.debit),0)::bigint AS v FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id
      WHERE l.account_code='2100' AND e.business_date=$1 AND e.ref_type IN ('charge','charge_void','pos_check','invoice','invoice_void')`);
  const takings = (await q(`WITH x AS (
        SELECT 'Guest bills' AS source, method, currency, amount, fx_amount FROM payments WHERE business_date=$1 AND NOT voided AND method NOT IN ('company_account','ota_commission')
        UNION ALL SELECT 'Restaurant, bar & spa tills', method, 'UGX', amount, NULL FROM pos_payments WHERE business_date=$1 AND method <> 'room'
        UNION ALL SELECT 'Health club', method, 'UGX', amount, NULL FROM club_payments WHERE business_date=$1 AND method <> 'room'
        UNION ALL SELECT 'Events', CASE account_code WHEN '1000' THEN 'cash' WHEN '1010' THEN 'card' WHEN '1020' THEN 'mobile_money' ELSE 'bank_transfer' END, 'UGX', CASE WHEN kind='refund' THEN -amount ELSE amount END, NULL FROM event_payments WHERE business_date=$1)
      SELECT source, method, currency, SUM(amount)::bigint AS ugx, SUM(fx_amount) AS usd FROM x GROUP BY source, method, currency ORDER BY source, method`)).map((r) => ({ ...r, ugx: n(r.ugx), usd: r.usd == null ? null : n(r.usd) }));
  const [city] = await q("SELECT COALESCE(SUM(amount),0)::bigint AS v FROM payments WHERE business_date=$1 AND NOT voided AND method='company_account'");
  const acct = async (code) => {
    const [r] = await q(`SELECT COALESCE(SUM(CASE WHEN e.business_date < $1 THEN l.debit - l.credit END),0)::bigint AS opening,
        COALESCE(SUM(CASE WHEN e.business_date = $1 THEN l.debit END),0)::bigint AS debits, COALESCE(SUM(CASE WHEN e.business_date = $1 THEN l.credit END),0)::bigint AS credits
      FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_code=$2 AND e.business_date <= $1`, [date, code]);
    const o = n(r.opening), d = n(r.debits), c = n(r.credits);
    return { code, opening: o, in: d, out: c, closing: o + d - c };
  };
  const cash = [];
  for (const [code, name] of [[CASH, 'Cash on hand (UGX)'], [CASH_USD, 'Cash on hand (US dollars, at book value)'], [PETTY, 'Petty cash'], ['1010', 'Card clearing'], ['1020', 'Mobile money'], [BANK, 'Bank']]) cash.push({ name, ...(await acct(code)) });
  const ledger = { guest: await acct('1100'), city: await acct('1200'), deposits: await acct('2200') };
  ledger.deposits = { ...ledger.deposits, opening: -ledger.deposits.opening, closing: -ledger.deposits.closing }; // a liability: shown as a positive amount held
  const cu = await listCashups(db, date);
  const shifts = (await q(`SELECT sh.id, u.full_name, o.name AS outlet, sh.opening_float, sh.expected_cash, sh.counted_cash, sh.closed_at FROM pos_shifts sh JOIN users u ON u.id=sh.user_id JOIN outlets o ON o.id=sh.outlet_id WHERE sh.business_date=$1 ORDER BY o.name, u.full_name`))
    .map((x) => ({ ...x, variance: x.counted_cash == null || x.expected_cash == null ? null : n(x.counted_cash) - n(x.expected_cash) }));
  const bankings = (await q(`SELECT b.id, b.slip_no, b.ugx_amount, b.usd_amount, b.usd_rate, b.fx_difference, b.deposited_by, a.name AS account_name FROM bankings b JOIN accounts a ON a.code=b.to_account WHERE b.banking_date=$1 ORDER BY b.id`))
    .map((b) => ({ ...b, usd_amount: n(b.usd_amount), usd_rate: b.usd_rate ? n(b.usd_rate) : null }));
  const totalNet = revenue.reduce((a, r) => a + r.net, 0);
  const roomNet = revenue.find((r) => r.code === '4000')?.net || 0;
  return {
    date, business_date: s.business_date, audited, rate: await rateFor(db, date),
    rooms: { total: rooms.total, out_of_order: rooms.ooo, sellable, sold, occupancy: sellable ? Math.round((sold / sellable) * 1000) / 10 : 0, adr: sold ? Math.round(roomNet / sold) : 0, revpar: sellable ? Math.round(roomNet / sellable) : 0, arrivals: rooms.arrivals, departures: rooms.departures, no_shows: rooms.no_shows },
    revenue, revenue_net: totalNet, vat: n(vat.v), revenue_gross: totalNet + n(vat.v),
    takings, takings_total: takings.reduce((a, t) => a + t.ugx, 0), city_ledger_charges: n(city.v),
    cash, ledger, cashups: cu.cashups, not_cashed_up: cu.not_cashed_up, pos_shifts: shifts, bankings,
  };
}

/* ---------------- cash-flow statement (direct method) ---------------- */
const FLOW = [
  ['guests', 'Received from guests (bills, deposits and till sales)', 'operating'],
  ['companies', 'Received from company accounts', 'operating'],
  ['suppliers', 'Paid to suppliers', 'operating'],
  ['staff', 'Paid to and for staff (salaries, PAYE, NSSF, LST, advances)', 'operating'],
  ['vat', 'VAT paid to URA', 'operating'],
  ['commissions', 'OTA commissions paid', 'operating'],
  ['expenses', 'Operating expenses paid', 'operating'],
  ['differences', 'Cash differences and exchange', 'operating'],
  ['other', 'Other', 'operating'],
  ['assets', 'Property and equipment bought or sold', 'investing'],
  ['owner', 'Owner\'s capital and drawings', 'financing'],
];
function classify(line) {
  const c = line.code, t = line.type;
  if (['1500', '1590', '4910', '6810'].includes(c)) return 'assets';
  if (t === 'equity') return 'owner';
  if (['1100', '2200', '4920'].includes(c) || (t === 'revenue' && c !== '4950')) return 'guests';
  if (c === '1200') return 'companies';
  if (c === '2000' || c === '1300') return 'suppliers';
  if (['2400', '2410', '2420', '2430', '2440', '1250', '6000', '6010'].includes(c)) return 'staff';
  if (c === '2100') return 'vat';
  if (c === '2300') return 'commissions';
  if (['4950', '6950'].includes(c)) return 'differences';
  if (t === 'expense') return 'expenses';
  return 'other';
}
export async function cashFlow(db, from, to) {
  const { rows: cashAccts } = await db.query("SELECT code FROM accounts WHERE is_cash OR code='1010'");
  const cashSet = new Set(cashAccts.map((a) => a.code));
  const bal = async (op, d) => n((await db.query(`SELECT COALESCE(SUM(l.debit - l.credit),0) AS b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_code = ANY($1) AND e.business_date ${op} $2`, [[...cashSet], d])).rows[0].b);
  const opening = await bal('<', from), closing = await bal('<=', to);
  const { rows } = await db.query(`SELECT l.entry_id, l.account_code AS code, a.type, l.debit, l.credit FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.code=l.account_code
    WHERE e.business_date BETWEEN $1 AND $2 AND l.entry_id IN (SELECT entry_id FROM journal_lines WHERE account_code = ANY($3)) ORDER BY l.entry_id`, [from, to, [...cashSet]]);
  const byEntry = new Map();
  for (const r of rows) { if (!byEntry.has(r.entry_id)) byEntry.set(r.entry_id, []); byEntry.get(r.entry_id).push({ ...r, debit: n(r.debit), credit: n(r.credit) }); }
  const sums = Object.fromEntries(FLOW.map(([k]) => [k, 0]));
  for (const lines of byEntry.values()) {
    const net = lines.filter((l) => cashSet.has(l.code)).reduce((a, l) => a + l.debit - l.credit, 0);
    if (!net) continue; // money moved between cash, bank and mobile money
    const others = lines.filter((l) => !cashSet.has(l.code));
    // the cash movement belongs to the other side of the entry; split in proportion when there are several
    const weight = others.reduce((a, l) => a + Math.abs(l.debit - l.credit), 0);
    if (!weight) { sums.other += net; continue; }
    let given = 0;
    others.forEach((l, i) => { const part = i === others.length - 1 ? net - given : Math.round((net * Math.abs(l.debit - l.credit)) / weight); given += part; sums[classify(l)] += part; });
  }
  const section = (kind) => FLOW.filter(([, , k]) => k === kind).map(([key, label]) => ({ key, label, amount: sums[key] })).filter((x) => x.amount);
  const operating = section('operating'), investing = section('investing'), financing = section('financing');
  const sum = (l) => l.reduce((a, x) => a + x.amount, 0);
  const net = sum(operating) + sum(investing) + sum(financing);
  return { from, to, opening, closing, operating, investing, financing, net_operating: sum(operating), net_investing: sum(investing), net_financing: sum(financing), net_change: net, reconciles: opening + net === closing };
}

/* ---------------- VAT workings for the URA return ---------------- */
export async function vatWorkings(db, from, to) {
  const { rows: output } = await db.query(`SELECT to_char(e.business_date,'YYYY-MM-DD') AS d,
      SUM(CASE WHEN a.type='revenue' THEN l.credit - l.debit ELSE 0 END)::bigint AS net, SUM(CASE WHEN l.account_code='2100' THEN l.credit - l.debit ELSE 0 END)::bigint AS vat
    FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.code=l.account_code
    WHERE e.business_date BETWEEN $1 AND $2 AND e.ref_type IN ('charge','charge_void','pos_check','invoice','invoice_void') GROUP BY e.business_date ORDER BY e.business_date`, [from, to]);
  const { rows: input } = await db.query(`SELECT * FROM (
      SELECT to_char(b.bill_date,'YYYY-MM-DD') AS d, s.name AS party, s.tin, b.bill_number AS ref, (b.total - b.vat)::bigint AS net, b.vat::bigint AS vat, b.total::bigint AS gross FROM supplier_bills b JOIN suppliers s ON s.id=b.supplier_id WHERE b.status='open' AND b.vat > 0 AND b.bill_date BETWEEN $1 AND $2
      UNION ALL SELECT to_char(e.expense_date,'YYYY-MM-DD'), e.payee, NULL, COALESCE(e.reference, e.voucher_no, 'Expense ' || e.id), (e.amount - e.vat)::bigint, e.vat::bigint, e.amount::bigint FROM expenses e WHERE e.vat > 0 AND e.expense_date BETWEEN $1 AND $2) x ORDER BY d`, [from, to]);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Section', 'Date', 'Supplier / description', 'Supplier TIN', 'Reference', 'Net (UGX)', 'VAT (UGX)', 'Gross (UGX)'].map(q).join(',')];
  for (const o of output) lines.push(['Output VAT (sales)', o.d, 'Sales of the day (rooms, F&B, invoices)', '', '', n(o.net), n(o.vat), n(o.net) + n(o.vat)].map(q).join(','));
  for (const i of input) lines.push(['Input VAT (purchases)', i.d, i.party, i.tin, i.ref, n(i.net), n(i.vat), n(i.gross)].map(q).join(','));
  const outVat = output.reduce((a, o) => a + n(o.vat), 0), inVat = input.reduce((a, i) => a + n(i.vat), 0);
  lines.push(['Total', '', '', '', '', '', outVat - inVat, ''].map(q).join(','));
  return { csv: lines.join('\r\n') + '\r\n', output_vat: outVat, input_vat: inVat, missing_tin: input.filter((i) => i.vat && !i.tin).length };
}

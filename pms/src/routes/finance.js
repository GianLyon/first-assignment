import express from 'express';
import { tx } from '../db.js';
import { HttpError, requirePerm, can, audit } from '../auth.js';
import * as fin from '../services/finance.js';
import { getSettings } from '../services/frontoffice.js';
import { providers } from '../payments/index.js';
import * as cards from '../services/otacards.js';
import * as cc from '../services/cashcontrol.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function financeRouter(pool) {
  const r = express.Router();
  const inTx = (fn) => async (req, res) => res.json(await tx(pool, (db) => fn(db, req, res)));
  const id = (req) => { const n = Number(req.params.id); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id.'); return n; };
  const view = requirePerm('finance.view'), manage = requirePerm('finance.manage'), books = requirePerm('accounts.journal');
  const q = async (sql, p = []) => (await pool.query(sql, p)).rows;
  const range = async (req) => {
    const s = await getSettings(pool);
    const to = DATE_RE.test(req.query.to || '') ? req.query.to : s.business_date;
    const from = DATE_RE.test(req.query.from || '') ? req.query.from : to.slice(0, 8) + '01';
    if (from > to) throw new HttpError(400, 'The start date is after the end date.');
    return { from, to };
  };

  /* ---------- lists used by forms ---------- */
  r.get('/accounts', (req, _res, next) => { if (!['finance.view', 'accounts.view', 'payments.post', 'payroll.manage'].some((p) => can(req.user, p))) throw new HttpError(403, 'You do not have permission to do this.'); next(); },
    async (_req, res) => res.json(await q(`SELECT a.*, COALESCE((SELECT SUM(debit - credit) FROM journal_lines WHERE account_code=a.code),0) AS balance FROM accounts a ORDER BY code`)));
  r.get('/companies', (req, _res, next) => { if (!['finance.view', 'payments.post'].some((p) => can(req.user, p))) throw new HttpError(403, 'You do not have permission to do this.'); next(); },
    async (_req, res) => res.json(await q('SELECT id, name, tin, contact, phone, email, address, credit_limit, terms_days, active FROM companies ORDER BY name')));

  /* ---------- receivables ---------- */
  r.post('/companies', manage, inTx((db, req) => fin.saveCompany(db, req.user, null, req.body || {})));
  r.put('/companies/:id', manage, inTx((db, req) => fin.saveCompany(db, req.user, id(req), req.body || {})));
  r.get('/companies/:id', view, async (req, res) => res.json(await fin.companyAccount(pool, id(req))));
  r.post('/invoices', manage, inTx((db, req) => fin.createInvoice(db, req.user, req.body || {})));
  r.get('/invoices/:id', view, async (req, res) => res.json(await fin.getInvoice(pool, id(req))));
  r.post('/invoices/:id/void', manage, inTx(async (db, req) => { await fin.voidInvoice(db, req.user, id(req), req.body?.reason); return { ok: true }; }));
  r.post('/receipts', manage, inTx((db, req) => fin.createReceipt(db, req.user, req.body || {})));
  r.post('/receipts/:id/allocate', manage, inTx(async (db, req) => { await fin.allocateReceipt(db, req.user, id(req), req.body?.allocations); return { ok: true }; }));
  r.get('/ar-aging', view, async (_req, res) => res.json(await fin.arAging(pool)));

  /* ---------- payables ---------- */
  r.get('/suppliers/:id', view, async (req, res) => res.json(await fin.supplierAccount(pool, id(req))));
  r.post('/bills', manage, inTx((db, req) => fin.createBill(db, req.user, req.body || {})));
  r.post('/bills/:id/void', manage, inTx(async (db, req) => { await fin.voidBill(db, req.user, id(req), req.body?.reason); return { ok: true }; }));
  r.post('/supplier-payments', manage, inTx((db, req) => fin.supplierPayment(db, req.user, req.body || {})));
  r.get('/ap-aging', view, async (_req, res) => res.json(await fin.apAging(pool)));

  /* ---------- money out & transfers ---------- */
  r.get('/expenses', view, async (req, res) => { const { from, to } = await range(req); res.json(await q(`SELECT e.*, to_char(e.expense_date,'YYYY-MM-DD') AS date, a.name AS account_name, f.name AS paid_from_name, u.full_name AS created_by_name FROM expenses e JOIN accounts a ON a.code=e.account_code JOIN accounts f ON f.code=e.paid_from LEFT JOIN users u ON u.id=e.created_by WHERE e.expense_date BETWEEN $1 AND $2 ORDER BY e.expense_date DESC, e.id DESC`, [from, to])); });
  r.post('/expenses', manage, inTx((db, req) => fin.recordExpense(db, req.user, req.body || {})));
  r.get('/transfers', view, async (_req, res) => res.json(await q(`SELECT t.*, to_char(t.transfer_date,'YYYY-MM-DD') AS date, fa.name AS from_name, ta.name AS to_name FROM transfers t JOIN accounts fa ON fa.code=t.from_account JOIN accounts ta ON ta.code=t.to_account ORDER BY t.id DESC LIMIT 100`)));
  r.post('/transfers', manage, inTx((db, req) => fin.recordTransfer(db, req.user, req.body || {})));

  /* ---------- books ---------- */
  r.post('/accounts', books, inTx((db, req) => fin.saveAccount(db, req.user, null, req.body || {})));
  r.put('/accounts/:code', books, inTx((db, req) => fin.saveAccount(db, req.user, String(req.params.code), req.body || {})));
  r.post('/journals', books, inTx((db, req) => fin.manualJournal(db, req.user, req.body || {})));
  r.put('/lock', books, inTx((db, req) => fin.setLock(db, req.user, req.body?.until || null)));

  /* ---------- statements ---------- */
  r.get('/pl', view, async (req, res) => { const { from, to } = await range(req); res.json(await fin.profitAndLoss(pool, from, to)); });
  r.get('/balance-sheet', view, async (req, res) => { const { to } = await range(req); res.json(await fin.balanceSheet(pool, to)); });
  r.get('/ledger/:code', view, async (req, res) => { const { from, to } = await range(req); res.json(await fin.generalLedger(pool, String(req.params.code), from, to)); });
  r.get('/vat', view, async (req, res) => { const { from, to } = await range(req); res.json(await fin.vatSummary(pool, from, to)); });

  /* ---------- bank reconciliation ---------- */
  r.get('/reconciliations', view, async (_req, res) => res.json(await q("SELECT r.*, to_char(r.statement_date,'YYYY-MM-DD') AS sdate, a.name AS account_name FROM bank_reconciliations r JOIN accounts a ON a.code=r.account_code ORDER BY r.id DESC LIMIT 50")));
  r.post('/reconciliations', books, inTx((db, req) => fin.startReconciliation(db, req.user, req.body || {})));
  r.get('/reconciliations/:id', view, async (req, res) => res.json(await fin.getReconciliation(pool, id(req))));
  r.put('/reconciliations/:id/lines', books, inTx((db, req) => fin.markCleared(db, req.user, id(req), req.body?.line_ids, !!req.body?.cleared)));
  r.post('/reconciliations/:id/finish', books, inTx((db, req) => fin.finishReconciliation(db, req.user, id(req))));

  /* ---------- Phase 24: daily cash control ---------- */
  const anyOf = (...p) => (req, _res, next) => { if (!p.some((x) => can(req.user, x))) throw new HttpError(403, 'You do not have permission to do this.'); next(); };
  const takesMoney = anyOf('payments.post', 'amenities.sell', 'events.manage', 'finance.manage');
  const supervise = anyOf('finance.manage', 'audit.run');
  const seesAll = (req) => ['finance.view', 'audit.run'].some((p) => can(req.user, p));
  const day = async (req) => (DATE_RE.test(req.query.date || '') ? req.query.date : (await getSettings(pool)).business_date);
  r.get('/rates', anyOf('payments.post', 'finance.view'), async (req, res) => {
    const d = await day(req);
    res.json({ date: d, today: await cc.rateFor(pool, d), history: await q("SELECT to_char(r.rate_date,'YYYY-MM-DD') AS date, r.currency, r.rate::float AS rate, u.full_name AS set_by FROM exchange_rates r LEFT JOIN users u ON u.id=r.set_by ORDER BY r.rate_date DESC LIMIT 60") });
  });
  r.put('/rates', anyOf('payments.post', 'finance.manage'), inTx((db, req) => cc.setRate(db, req.user, req.body || {})));
  r.get('/cashups', takesMoney, async (req, res) => {
    const d = await day(req);
    const all = await cc.listCashups(pool, d);
    const mine = { expected: await cc.expectedFor(pool, req.user.id, d), cashup: all.cashups.find((c) => c.user_id === req.user.id) || null, rate: await cc.rateFor(pool, d), notes: cc.UGX_NOTES };
    res.json(seesAll(req) ? { ...all, mine, supervisor: can(req.user, 'finance.manage') || can(req.user, 'audit.run') } : { date: d, cashups: all.cashups.filter((c) => c.user_id === req.user.id), not_cashed_up: [], mine, supervisor: false });
  });
  r.post('/cashups', takesMoney, inTx((db, req) => cc.submitCashup(db, req.user, req.body || {})));
  r.post('/cashups/:id/verify', supervise, inTx(async (db, req) => { await cc.verifyCashup(db, req.user, id(req), req.body || {}); return { ok: true }; }));
  r.get('/bankings', anyOf('finance.view', 'audit.run'), async (req, res) => res.json({ position: await cc.cashPosition(pool),
    list: await q("SELECT b.*, b.usd_amount::float AS usd_amount, b.usd_rate::float AS usd_rate, to_char(b.banking_date,'YYYY-MM-DD') AS d, a.name AS account_name FROM bankings b JOIN accounts a ON a.code=b.to_account ORDER BY b.id DESC LIMIT 200") }));
  r.get('/bankings/:id', anyOf('finance.view', 'audit.run'), async (req, res) => res.json(await cc.getBanking(pool, id(req))));
  r.post('/bankings', supervise, inTx((db, req) => cc.createBanking(db, req.user, req.body || {})));
  r.get('/petty', view, async (_req, res) => res.json(await cc.pettyCash(pool)));
  r.put('/petty/float', manage, inTx((db, req) => cc.setPettyFloat(db, req.user, req.body?.float)));
  r.post('/petty/top-up', manage, inTx((db, req) => cc.topUpPetty(db, req.user, req.body || {})));
  r.get('/daily', anyOf('finance.view', 'audit.run', 'reports.view'), async (req, res) => res.json(await cc.dailyReport(pool, await day(req))));
  r.get('/cash-flow', view, async (req, res) => { const { from, to } = await range(req); res.json(await cc.cashFlow(pool, from, to)); });
  r.get('/vat-workings', view, async (req, res) => {
    const { from, to } = await range(req);
    const w = await cc.vatWorkings(pool, from, to);
    res.set('content-type', 'text/csv; charset=utf-8').set('content-disposition', `attachment; filename="vat-workings-${from}-to-${to}.csv"`).send(w.csv);
  });

  /* ---------- OTA virtual cards ---------- */
  const takePay = requirePerm('payments.post');
  r.get('/cards', takePay, async (req, res) => res.json(await cards.listCards(pool, { status: String(req.query.status || 'to_charge') })));
  r.post('/cards/:id/charge', takePay, inTx((db, req) => cards.recordCharge(db, req.user, id(req), req.body || {})));
  r.post('/cards/:id/status', takePay, inTx((db, req) => cards.setCardStatus(db, req.user, id(req), req.body || {})));

  /* ---------- online payment settings ---------- */
  r.get('/online-payments', view, async (_req, res) => {
    const s = await getSettings(pool);
    const { rows: recent } = await pool.query(`SELECT i.id, i.amount, i.currency, i.provider, i.status, i.method, i.provider_ref, i.note, i.created_at, i.paid_at, i.payment_id, r.id AS reservation_id, r.code, r.status AS booking_status,
        trim(g.first_name || ' ' || g.last_name) AS guest
      FROM payment_intents i JOIN reservations r ON r.id=i.reservation_id JOIN guests g ON g.id=r.guest_id ORDER BY i.id DESC LIMIT 40`);
    res.json({ enabled: s.online_payments, provider: s.payment_provider, mode: s.online_payment_mode, hold_minutes: s.payment_hold_minutes,
      notify_url: `${(process.env.PUBLIC_URL || '').replace(/\/+$/, '')}/api/payments/pesapal/ipn`, public_url: process.env.PUBLIC_URL || null,
      providers: Object.entries(providers).map(([k, p]) => ({ id: k, label: p.label, configured: p.configured ? p.configured() : true, mode: p.mode ? p.mode() : null })),
      recent, attention: recent.filter((x) => x.status === 'paid' && !x.payment_id).length });
  });
  r.put('/online-payments', requirePerm('settings.manage'), inTx(async (db, req) => {
    const b = req.body || {};
    const p = String(b.provider || 'simulator'); if (!providers[p]) throw new HttpError(400, 'Unknown provider.');
    if (b.enabled && providers[p].configured && !providers[p].configured()) throw new HttpError(400, `${providers[p].label}: the keys are not set in the hosting settings yet (see the go-live guide).`);
    const mode = b.mode === 'required' ? 'required' : 'optional';
    const hold = b.hold_minutes === undefined ? 30 : Number(b.hold_minutes);
    if (!(Number.isInteger(hold) && hold >= 10 && hold <= 1440)) throw new HttpError(400, 'Hold time must be 10–1440 minutes.');
    await db.query('UPDATE settings SET online_payments=$1, payment_provider=$2, online_payment_mode=$3, payment_hold_minutes=$4 WHERE id=1', [!!b.enabled, p, mode, hold]);
    await audit(db, req.user, 'finance.online_payments', 'settings', 1, { enabled: !!b.enabled, provider: p, mode, hold });
    return { ok: true };
  }));
  return r;
}

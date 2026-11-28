// Turns testpack/out/pack.json (written by run.mjs) into the printable test pack PDF.
// Run: node testpack/build-pdf.mjs [output.pdf]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { STAFF, EXTRA_EMPLOYEES, COMPANIES, NEW_SUPPLIERS, PASSWORD, HOTEL, RATES } from './december.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const pack = JSON.parse(fs.readFileSync(path.join(here, 'out/pack.json'), 'utf8'));
const outFile = process.argv[2] || path.join(here, 'out/Amaya-December-2026-test-pack.pdf');
const { days, results } = pack;
const R = results, M = R.month;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const n = (v) => Number(v || 0).toLocaleString('en-US');
const fdate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const fshort = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const NAME = Object.fromEntries([...STAFF.map(([u, nm, role]) => [u, { nm, role }]), ['admin', { nm: 'Administrator', role: 'admin' }]]);
const who = (u) => `<b>${esc(u)}</b><br><span class="sm">${esc(NAME[u]?.nm || '')}</span>`;
const totalSteps = days.reduce((a, d) => a + d.steps.length, 0);

const ROLE_DOES = {
  admin: 'Set-up only: settings, rooms, users', general_manager: 'Approves purchases, payroll, leave; assets; events; spa bookings', fo_supervisor: 'Exchange rate, room moves, maintenance reports',
  front_office: 'Bookings, check-in/out, payments, own cash-up', night_auditor: 'Checks cash-ups, runs the night audit', accountant: 'Bills, payments, expenses, banking, invoices, petty cash',
  hr_officer: 'Employees, rosters, attendance, leave, payroll', storekeeper: 'Suppliers, stock, deliveries, issuing requisitions', fnb_manager: 'Bar requisitions; approves kitchen requisitions',
  waiter: 'Restaurant / bar bills, till shift', kitchen: 'Kitchen requisitions', hk_supervisor: 'Housekeeping requisitions', housekeeping: 'Marks rooms clean', maintenance: 'Closes repair jobs',
};

const stepRows = (d) => d.steps.map((s, i) => `<tr><td class="no"><span class="box"></span>${i + 1}</td><td class="who">${who(s.who)}</td>
  <td><div class="what">${esc(s.what)}</div><div class="where">${esc(s.where)}</div>${s.fields.length ? `<table class="kv">${s.fields.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}</td>
  <td class="exp">${esc(s.result || '')}</td></tr>`).join('');

const dayBlocks = days.map((d, i) => `<section class="day ${i ? '' : 'setup'}">
  <h2><span class="dd">${i ? `Day ${i}` : 'Day 0'}</span> ${esc(fdate(d.date))}</h2><p class="lead">${esc(d.title)}</p>
  <table class="steps"><thead><tr><th>#</th><th>Sign in as</th><th>Do this</th><th>The system should show</th></tr></thead><tbody>${stepRows(d)}</tbody></table>
  ${d.checks?.length ? `<div class="check"><b>End-of-day check</b> (Daily cash → Daily report for ${esc(fshort(d.date))}, after the night audit)<table class="kv">${d.checks.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td><td class="tick">☐ matches</td></tr>`).join('')}</table></div>` : ''}
</section>`).join('');

const sec = (title, rows, total, label) => `<tr class="sh"><td colspan="2">${title}</td></tr>${rows.map((r) => `<tr><td>&nbsp;&nbsp;${esc(r.code || '')} ${esc(r.name || r.label)}</td><td class="r">${n(r.amount)}</td></tr>`).join('')}<tr class="tot"><td>${label}</td><td class="r">${n(total)}</td></tr>`;
const pl = M.pl, bs = M.bs, cf = M.cf;
// the bank statement: every December line except the salary payment of 31 Dec (not yet through the bank)
const inTransit = M.bankLines.filter((l) => /Salaries paid/.test(l.description));
const stmt = M.bankLines.filter((l) => !/Salaries paid/.test(l.description));
let run = M.bankOpening;
const stmtRows = stmt.map((l) => { run += l.debit - l.credit; return `<tr><td>${esc(fshort(l.date))}</td><td>${esc(l.description)}</td><td class="r">${l.debit ? n(l.debit) : ''}</td><td class="r">${l.credit ? n(l.credit) : ''}</td><td class="r">${n(run)}</td></tr>`; }).join('');
const stmtClosing = run;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(HOTEL)}: December 2026 test pack</title><style>
@page { size: A4; margin: 14mm 12mm 16mm 12mm; }
* { box-sizing: border-box; }
body { font-family: 'IBM Plex Sans', 'Segoe UI', Helvetica, Arial, sans-serif; color: #18212d; font-size: 9.3pt; line-height: 1.38; margin: 0; }
h1 { font-size: 26pt; line-height: 1.1; margin: 0 0 8px; color: #142133; letter-spacing: -0.4px; }
h2 { font-size: 13.5pt; color: #142133; margin: 0 0 2px; border-bottom: 2px solid #1f5fd1; padding-bottom: 4px; }
h2 .dd { display: inline-block; background: #1f5fd1; color: #fff; font-size: 9pt; padding: 2px 8px; border-radius: 4px; margin-right: 8px; vertical-align: 2px; }
h3 { font-size: 11pt; color: #142133; margin: 16px 0 6px; }
.lead { color: #5b6878; margin: 4px 0 8px; }
.sm { font-size: 7.6pt; color: #5b6878; font-weight: 400; }
.cover { height: 265mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; }
.cover .band { background: #142133; color: #fff; padding: 34px 32px 30px; border-radius: 10px; }
.cover .band h1 { color: #fff; font-size: 30pt; }
.cover .band p { color: #c9d4e4; font-size: 11pt; margin: 4px 0 0; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 18px 0; }
.kpi { border: 1px solid #dde3ea; border-radius: 8px; padding: 12px 14px; }
.kpi b { display: block; font-size: 18pt; color: #1f5fd1; } .kpi span { color: #5b6878; font-size: 8.5pt; }
.mono { font-family: 'IBM Plex Mono', Consolas, monospace; }
.pb { page-break-before: always; }
table { width: 100%; border-collapse: collapse; }
.grid th, .grid td, .steps th, .steps > tbody > tr > td { border-bottom: 1px solid #dde3ea; padding: 5px 6px; vertical-align: top; text-align: left; }
.grid th, .steps th { font-size: 7.5pt; text-transform: uppercase; letter-spacing: .5px; color: #5b6878; background: #f3f5f8; }
.steps { margin-top: 6px; } .steps > tbody > tr { page-break-inside: avoid; }
.steps td.no { width: 34px; white-space: nowrap; color: #5b6878; } .steps td.who { width: 98px; } .steps td.exp { width: 118px; color: #1f5fd1; font-weight: 600; font-size: 8.4pt; }
.box { display: inline-block; width: 10px; height: 10px; border: 1.3px solid #5b6878; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
.what { font-weight: 600; color: #142133; } .where { color: #1f5fd1; font-size: 8.2pt; margin: 1px 0 3px; }
.kv td { padding: 1px 6px 1px 0; border: 0; vertical-align: top; font-size: 8.5pt; } .kv td:first-child { color: #5b6878; white-space: nowrap; width: 1%; padding-right: 10px; }
.note { background: #f3f5f8; border-left: 3px solid #1f5fd1; padding: 3px 7px; margin-top: 4px; font-size: 8.3pt; color: #3b4757; }
.check { border: 1.5px solid #142133; border-radius: 8px; padding: 8px 12px; margin: 10px 0 0; page-break-inside: avoid; background: #fbfcfe; }
.check .tick { color: #5b6878; text-align: right; white-space: nowrap; }
.day { page-break-before: always; } .day.setup { page-break-before: always; }
.r { text-align: right; } .sh td { font-weight: 700; padding-top: 8px; } .tot td { font-weight: 700; border-top: 1.5px solid #142133; }
.fin td { padding: 3px 6px; border-bottom: 1px solid #eef1f5; }
ul { margin: 4px 0 8px; padding-left: 18px; } li { margin: 2px 0; }
.cols { columns: 2; column-gap: 22px; } .cols li { break-inside: avoid; }
.callout { border: 1px solid #c9dafa; background: #eef4fd; border-radius: 8px; padding: 10px 12px; margin: 10px 0; }
.small-table td, .small-table th { font-size: 8.2pt; }
</style></head><body>

<section class="cover">
  <div>
    <div class="band"><p class="mono" style="letter-spacing:2px;color:#9fbaf0;">AZELI PMS · TEST PACK</p><h1>${esc(HOTEL)}<br>December 2026</h1><p>A whole month of hotel activity to enter by hand: front office, restaurant and bar, spa and club, events, stores, finance, HR and payroll. With the result the system should show after every step.</p></div>
    <div class="kpis">
      <div class="kpi"><b>31</b><span>days, plus a set-up day</span></div>
      <div class="kpi"><b>${totalSteps}</b><span>steps, each with a tick box</span></div>
      <div class="kpi"><b>${Object.keys(pack.results.daily).length ? R.daily.reduce((a, d) => a + d.rooms_sold, 0) : 0}</b><span>room nights sold</span></div>
      <div class="kpi"><b>${STAFF.length}</b><span>staff sign-ins, each role tested</span></div>
    </div>
    <div class="callout"><b>Every step in this pack was carried out in Azeli PMS before it was printed.</b> The figures in "The system should show" and in the end-of-day checks are what the system produced. If your screen shows something different, either a step was entered differently, or you have found a problem: note the day and step number and send it with a screenshot.</div>
  </div>
  <p class="sm">Test data only: names, companies, phone numbers, ID numbers and prices are made up (prices are test prices, not Amaya's). Prepared by Azeli Technologies · support@azelitech.com · +27 78 709 4814.</p>
</section>

<section>
  <h2>How to use this pack</h2>
  <ul>
    <li><b>Work through the days in order.</b> Each day starts on a new page. Tick each step's box when done. Steps within a day can be done in the order printed.</li>
    <li><b>Sign in as the person named</b> for each step (top right → Sign out, then sign in as the next person). This tests that each role can do its job and nothing more. Password for every test user: <b class="mono">${PASSWORD}</b>.</li>
    <li><b>Enter exactly what is printed:</b> names, amounts, rooms and references. Later figures (balances, payroll, the bank statement) depend on earlier ones.</li>
    <li><b>Each day ends with the cash-ups and the night audit.</b> Then open <i>Daily cash → Daily report</i> for that date and compare it with the end-of-day check box. Rooms the system chooses at check-in are printed: if it offers a different room, pick the printed one.</li>
    <li><b>When you are finished,</b> remove everything with <i>Settings → Sample data → Remove</i> (the first set-up step marks the period as test data). Rooms, rates, menus, users and settings stay.</li>
  </ul>
  <h3>Before you start</h3>
  <ul>
    <li><b>Version:</b> Azeli PMS includes the December 2026 updates (the left menu has <i>Daily cash</i> under Finance).</li>
    <li><b>Sample data:</b> remove it first: <i>Settings → Sample data → Remove</i>.</li>
    <li><b>Business date:</b> for Day 0 it should be <b>Monday 30 November 2026</b>. If it is earlier (for example 28 November), do Day 0, then run the night audit until it reaches 30 November before the last Day 0 step. If it is already past 1 December, read "Day 1" as your first business date and shift every date by the same number of days.</li>
  </ul>
  <h3>Who's who</h3>
  <table class="grid small-table"><thead><tr><th>Sign in as</th><th>Name</th><th>Role</th><th>In this pack they…</th></tr></thead><tbody>
    ${[['admin', 'Administrator', 'admin'], ...STAFF].map(([u, nm, role]) => `<tr><td class="mono">${esc(u)}</td><td>${esc(nm)}</td><td>${esc(role.replace(/_/g, ' '))}</td><td>${esc(ROLE_DOES[role] || '')}</td></tr>`).join('')}
  </tbody></table>
  <h3>What this pack tests</h3>
  <ul class="cols">
    <li>Bookings: direct, walk-in, website, Booking.com, Expedia, corporate, a 3-room group, returning guests</li>
    <li>Rate plans: flexible, non-refundable (prepaid), long stay</li>
    <li>Deposits; payments by cash, card, mobile money, US dollars and company account</li>
    <li>Check-in with room choice, check-out, extend stay, room move, cancellation, no-show</li>
    <li>A room out of order through a maintenance job, and back in service</li>
    <li>Housekeeping: rooms dirty after departures, cleaned the same day</li>
    <li>Restaurant, bar and room service bills: kitchen tickets, charge to room, split payments, till shifts (one short)</li>
    <li>Spa (couples massage, facial), laundry, airport transfer, day tour, a gym membership</li>
    <li>A conference with deposit, completed and invoiced to the client</li>
    <li>Stores: opening stock, purchase orders, deliveries, requisitions (kitchen, bar, housekeeping), month-end stock count with variances</li>
    <li>Suppliers: stock and expense bills with VAT, part and full payments</li>
    <li>Company accounts: invoices, payments, a part-paid invoice, credit limits</li>
    <li>Daily cash: exchange rate, cash-ups (one short), banking with slips, dollars banked at the bank's rate, petty cash vouchers and top-ups, card and mobile money settlements</li>
    <li>HR: employees, rosters copied weekly, attendance (late, overtime), annual and sick leave, a salary advance, a staff loan, a verbal warning, a probation appraisal signed by the employee</li>
    <li>Payroll with service charge, PAYE, NSSF, loan recovery; approve, post, pay</li>
    <li>Month end: depreciation, bank charges, bank reconciliation, P&amp;L, balance sheet, cash flow, VAT</li>
  </ul>
</section>

${dayBlocks}

<section class="pb">
  <h2>Month end: what December should look like</h2>
  <p class="lead">After Day 31's night audit, open <i>Financial statements</i> for 1–31 December 2026 and compare.</p>
  <h3>Every day at a glance</h3>
  <table class="grid small-table"><thead><tr><th>Day</th><th class="r">Rooms sold</th><th class="r">Occupancy</th><th class="r">Room revenue</th><th class="r">F&amp;B revenue</th><th class="r">All revenue incl. VAT</th><th class="r">Money taken</th></tr></thead><tbody>
    ${R.daily.map((d) => `<tr><td>${esc(fshort(d.date))}</td><td class="r">${d.rooms_sold}</td><td class="r">${d.occupancy}%</td><td class="r">${n(d.room_revenue)}</td><td class="r">${n(d.fnb_revenue)}</td><td class="r">${n(d.revenue_gross)}</td><td class="r">${n(d.takings)}</td></tr>`).join('')}
    <tr class="tot"><td>December</td><td class="r">${R.daily.reduce((a, d) => a + d.rooms_sold, 0)}</td><td></td><td class="r">${n(R.daily.reduce((a, d) => a + d.room_revenue, 0))}</td><td class="r">${n(R.daily.reduce((a, d) => a + d.fnb_revenue, 0))}</td><td class="r">${n(R.daily.reduce((a, d) => a + d.revenue_gross, 0))}</td><td class="r">${n(R.daily.reduce((a, d) => a + d.takings, 0))}</td></tr>
  </tbody></table>
</section>

<section class="pb">
  <h3>Profit &amp; loss, December 2026</h3>
  <table class="fin">${sec('Revenue (before VAT)', pl.revenue, pl.total_revenue, 'Total revenue')}${sec('Cost of sales', pl.cost_of_sales, pl.total_cost_of_sales, 'Total cost of sales')}<tr class="tot"><td>Gross profit</td><td class="r">${n(pl.gross_profit)}</td></tr>${sec('Operating expenses', pl.expenses, pl.total_expenses, 'Total expenses')}<tr class="tot"><td>Net profit (loss)</td><td class="r">${n(pl.net_profit)}</td></tr></table>
  <p class="sm">A quiet test month with a full payroll and depreciation, so a loss is expected.</p>
  <h3>Balance sheet at 31 December 2026</h3>
  <table class="fin">${sec('Assets', bs.assets, bs.total_assets, 'Total assets')}${sec('Liabilities', bs.liabilities, bs.total_liabilities, 'Total liabilities')}${sec('Equity', [...bs.equity, { code: '', name: 'Profit (loss) to date', amount: bs.earnings }], bs.total_equity, 'Total equity')}<tr class="tot"><td>Liabilities + equity</td><td class="r">${n(bs.total_liabilities + bs.total_equity)}</td></tr></table>
  <p class="sm">The trial balance should show debits = credits = ${n(M.tb.debit)}. The balance sheet should say <b>Balanced</b>.</p>
</section>

<section class="pb">
  <h3>Cash flow, December 2026</h3>
  <table class="fin"><tr><td>Cash and bank at 1 December</td><td class="r">${n(cf.opening)}</td></tr>${sec('Operating activities', cf.operating, cf.net_operating, 'Net cash from operating activities')}${cf.investing.length ? sec('Investing activities', cf.investing, cf.net_investing, 'Net cash from investing activities') : ''}${cf.financing.length ? sec('Financing activities', cf.financing, cf.net_financing, 'Net cash from financing activities') : ''}<tr class="tot"><td>Net change in cash</td><td class="r">${n(cf.net_change)}</td></tr><tr class="tot"><td>Cash and bank at 31 December</td><td class="r">${n(cf.closing)}</td></tr></table>
  <h3>VAT, December 2026</h3>
  <table class="fin"><tr><td>Output VAT on sales</td><td class="r">${n(M.vat.output_vat)}</td></tr><tr><td>Input VAT on supplier bills and expenses</td><td class="r">${n(M.vat.input_vat)}</td></tr><tr class="tot"><td>Net VAT for December (due to URA by 15 January)</td><td class="r">${n(M.vat.net_vat)}</td></tr></table>
  <p class="sm">Financial statements → VAT → Download VAT workings (CSV) lists the same figures by day and by supplier bill.</p>
  <h3>Owed to the hotel (Company accounts → Aged receivables)</h3>
  <table class="grid small-table"><thead><tr><th>Company</th><th class="r">Not yet invoiced</th><th class="r">Invoiced, not due</th><th class="r">Overdue 1–30 days</th><th class="r">Total</th></tr></thead><tbody>${M.ar.rows.map((x) => `<tr><td>${esc(x.name)}</td><td class="r">${n(x.unbilled)}</td><td class="r">${n(x.current)}</td><td class="r">${n(x.d30)}</td><td class="r"><b>${n(x.total)}</b></td></tr>`).join('')}</tbody></table>
  <h3>Owed by the hotel (Suppliers &amp; bills → Aged payables)</h3>
  <table class="grid small-table"><thead><tr><th>Supplier</th><th class="r">Not due</th><th class="r">Overdue 1–30 days</th><th class="r">Total</th></tr></thead><tbody>${M.ap.rows.map((x) => `<tr><td>${esc(x.name)}</td><td class="r">${n(x.current)}</td><td class="r">${n(x.d30)}</td><td class="r"><b>${n(x.total)}</b></td></tr>`).join('')}</tbody></table>
</section>

<section class="pb">
  <h3>December payroll (Payroll → December 2026)</h3>
  <table class="grid small-table"><thead><tr><th>Employee</th><th class="r">Basic</th><th class="r">Allow.</th><th class="r">Overtime</th><th class="r">Svc charge</th><th class="r">Gross</th><th class="r">PAYE</th><th class="r">NSSF 5%</th><th class="r">Loans</th><th class="r">Net</th></tr></thead><tbody>
    ${R.payrollLines.map((l) => `<tr><td>${esc(l.name)}<br><span class="sm">${esc(l.department)}</span></td><td class="r">${n(l.basic)}</td><td class="r">${n(l.allowances)}</td><td class="r">${l.overtime ? n(l.overtime) : ''}</td><td class="r">${n(l.service_charge)}</td><td class="r">${n(l.gross)}</td><td class="r">${n(l.paye)}</td><td class="r">${n(l.nssf)}</td><td class="r">${l.loans ? n(l.loans) : ''}</td><td class="r"><b>${n(l.net)}</b></td></tr>`).join('')}
    <tr class="tot"><td>Total</td><td></td><td></td><td></td><td class="r">${n(R.payroll.service_charge)}</td><td class="r">${n(R.payroll.gross)}</td><td class="r">${n(R.payroll.paye)}</td><td class="r">${n(R.payroll.nssf_employee)}</td><td class="r">${n(R.payroll.advance_recovery)}</td><td class="r">${n(R.payroll.net)}</td></tr>
  </tbody></table>
  <p class="sm">Employer NSSF (10%): ${n(R.payroll.nssf_employer)}. No Local Service Tax in December (it is deducted July to October only).</p>
  <h3>Month-end stock count (Main store)</h3>
  <table class="grid small-table"><thead><tr><th>Item</th><th class="r">System says</th><th class="r">Counted</th><th class="r">Difference</th></tr></thead><tbody>${R.stockCount.map((x) => `<tr><td>${esc(x.name)} <span class="sm">(${esc(x.unit)})</span></td><td class="r">${x.qty}</td><td class="r">${x.counted}</td><td class="r">${x.counted !== x.qty ? `<b>${(x.counted - x.qty).toFixed(1).replace('.0', '')}</b>` : ''}</td></tr>`).join('')}</tbody></table>
</section>

<section class="pb">
  <h2>Last step: the bank reconciliation</h2>
  <p>Sign in as <b>acc.ruth</b> → <i>Bank reconciliation</i> → account <b>1030 Bank</b>, statement date <b>31 Dec 2026</b>, statement closing balance <b>${n(stmtClosing)}</b> → <b>Start</b>. Tick every line that appears on the statement below. The one line not ticked is the salary payment of 31 December, which has not gone through the bank yet:</p>
  <ul>${inTransit.map((l) => `<li>${esc(fshort(l.date))} · ${esc(l.description)} · ${n(l.credit)}</li>`).join('')}</ul>
  <p>The difference should then be <b>0</b>. Press <b>Finish</b>.</p>
  <h3>Test Bank Uganda: statement for account 0000000000, December 2026</h3>
  <table class="grid small-table"><thead><tr><th>Date</th><th>Description</th><th class="r">Money in</th><th class="r">Money out</th><th class="r">Balance</th></tr></thead><tbody>
    <tr><td>1 Dec</td><td>Opening balance</td><td></td><td></td><td class="r">${n(M.bankOpening)}</td></tr>${stmtRows}
    <tr class="tot"><td colspan="4">Closing balance, 31 December 2026</td><td class="r">${n(stmtClosing)}</td></tr>
  </tbody></table>
  <div class="callout"><b>Then remove the test data.</b> Settings → Sample data → <b>Remove</b>, and type ${esc(HOTEL)}. Every booking, guest, bill, payment, sale, stock movement, employee and journal from this pack is deleted, and the business date moves to today. Rooms, room types, rates, menus, users and settings stay. Replace the test room prices with Amaya's real ones before going live.</div>
</section>
</body></html>`;

fs.writeFileSync(path.join(here, 'out/pack.html'), html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.pdf({ path: outFile, format: 'A4', printBackground: true, displayHeaderFooter: true,
  headerTemplate: '<div></div>',
  footerTemplate: `<div style="width:100%;font-size:7px;color:#5b6878;padding:0 12mm;display:flex;justify-content:space-between;font-family:Helvetica,Arial,sans-serif"><span>${HOTEL} · December 2026 test pack · Azeli PMS</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
  margin: { top: '14mm', bottom: '16mm', left: '12mm', right: '12mm' } });
await browser.close();
console.log('PDF written:', outFile, fs.statSync(outFile).size, 'bytes');
void COMPANIES; void NEW_SUPPLIERS; void EXTRA_EMPLOYEES; void RATES;

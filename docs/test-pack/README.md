# Test pack: Amaya Hotel & Luxury Suites, December 2026

`Amaya-December-2026-test-pack.pdf` is a month of made-up hotel activity to enter by hand in Azeli PMS, to test every department before going live. It has 74 pages covering a set-up day and 31 days, 399 steps in all. Each step says who signs in, where to go, what to enter and what the system should show. Each day ends with an end-of-day check box. At the end, the expected month-end figures are listed: P&L, balance sheet, cash flow, VAT, receivables, payables, payroll and stock count, plus a bank statement for the reconciliation.

## How the pack was made

The pack is not written by hand. `pms/testpack/run.mjs` plays the whole month through the real system:

- It uses the HTTP API with each staff role's own permissions.
- It runs the night audit every day, on a fresh database set up like a new installation.
- It records every action as an instruction, and the system's own figures as the expected results.

`pms/testpack/build-pdf.mjs` then prints the PDF.

## Rebuilding after the system changes

```
cd pms
PACK_DATABASE_URL=postgres://hk:hk_dev_pw@localhost:5432/hk_pack npm run testpack
```

The run stops at the first step the system refuses, which makes it a full-month end-to-end test as well. Building it found and fixed one bug: a guest due out today was shown as freeing their room before they had checked out.

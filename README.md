# Arus Kas UMKM

Responsive cash flow prototype for UMKM owners and authorized managers. It records transactions and obligations, shows period balances and rule-based alerts, and projects cash over 7, 14, or 30 days. The interface is in Bahasa Indonesia.

This is a capstone prototype. The cash difference is not accounting profit, and projections are not guarantees or financial advice.

## Accounting expansion

[PRD v2](PRD_ACCOUNTING_V2.md) describes the general-purpose UMKM accounting system. The accounting UI includes a chart of accounts, opening balances with customer/supplier details, cash and credit transactions, contacts, products and services, stock with moving-average HPP, fixed assets and monthly depreciation, a trial balance, general ledger, monthly closing, audited corrections, and draft financial statements. The cash dashboard now reads posted journals after a business begins accounting; earlier cash records remain in a read-only archive. A manager can post cash sales, paid stock purchases, and physical stock counts through restricted database functions. The production demo business has reconciled accounting data starting 30 October 2026. See [DEMO_GUIDE.md](DEMO_GUIDE.md) for the account and walkthrough. These accounting reports remain drafts pending business-specific review and final SAK EMKM assessment.

The `/accounting/statements` route shows draft income and financial-position statements with prior-year comparisons and concise notes. It checks journal balance and note reconciliation. PDF and Excel exports identify the business, period, generation time, currency, and draft status. `/accounting/cash-flow` shows actual cash flows from journals and reconciles its closing balance to the trial balance. `/accounting/sales` groups stock sales by product and credit sales by customer, including audited correction effects. The credit page includes aging buckets for receivables and payables. The demo accounting opening balance reconciles its cash position at 30 October 2026. The sidebar groups summaries, daily work, reports, and settings; the balance equation explains the financial-position report.

The dedicated `/cashier` route searches the existing product catalog and posts itemized stock and service sales. Cash stock sales reduce inventory and post HPP in the same database transaction; both owners and managers may perform them. Only owners can create credit sales or optionally assign an existing customer contact to a cash sale. Cash sales produce 58/80 mm receipts; credit sales produce printable bon/invoices and customer receivables. Stock and service transactions use the same accounts, cash book, and reports as the rest of the app.

The cashier supports up to 30 distinct catalog items in one cash sale or credit invoice. Each stock line posts its own inventory movement and moving-average HPP in one database transaction; services have no stock movement. Receipts and invoices show itemized amounts. Stock purchases likewise accept up to 30 distinct products in one cash or credit document and one journal. Managers use **Input stok** for paid purchases and stock counts; credit purchases, stock valuation, reports, and account settings remain owner-only. The owner can cancel an entire retail sale or stock purchase in an open accounting month before any later stock movement for its products; credit documents must have no payments or revisions, and cash documents require confirmation that the money has been returned. Cancellation atomically posts a reversing journal, restores all affected stock, and marks the original receipt or invoice as canceled. A single line of a multi-item document cannot be corrected independently. The sales analysis includes stock items, itemized services, credit customers, and cash customers explicitly selected by the owner, with PDF and Excel exports. The new current-stock valuation report reconciles its total to the inventory ledger and exports to PDF and Excel. Asset depreciation can be scheduled for completed months after the owner enables it; the daily 07:10 WIB job retries failures and marks automated journals. Thermal layouts use browser printing, and PDF sharing remains manual. Final business-specific SAK EMKM review remains outstanding; the app should not be presented as a certified accounting system.

## Stack

Next.js 16, React 19, Tailwind CSS 4, Supabase Auth and PostgreSQL with Row Level Security. The production application is at [www.arus-kas.online](https://www.arus-kas.online).

The **Tanya Arus** assistant appears in authenticated workspaces. It answers owner-only questions about profit, revenue, expenses and the largest expense, cash movements and recent transactions, inventory value and low stock, receivables, payables, due obligations, cash projections, and top products or customers from the signed-in business's records, including common relative and named-month periods. It also supports short follow-up questions such as “kalau bulan lalu?”. General questions can be answered by Gemini, but only after a conservative check for obvious identifiers or private details; business records are never added to Gemini prompts. Sensitive-looking questions are answered locally when supported or must be rephrased. Each login can save its own assistant name, response style, and broad business type in `assistant_preferences`; RLS isolates those preferences. Conversation messages remain in browser memory for the current session. Set `GEMINI_API_KEY` as a server-only Secret in production to enable Gemini responses. If Gemini is unavailable, the assistant returns a local guide for recognized topics.

## Local setup

1. Install dependencies: `npm ci`.
2. Copy `.env.example` to `.env.local` and enter the Supabase project URL and publishable key. Keep `.env.local` out of Git.
3. Apply the migrations in `supabase/migrations` to the intended Supabase project. The optional automated-depreciation scheduler uses the Supabase `pg_cron` extension. See [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for the Auth and project setup.
4. Start the app: `npm run dev` and open `http://localhost:3000`.

Without Supabase environment variables, the app opens in demo mode with sample data.

For accounting development on this checkout, run `npm run dev:accounting`. It reads the Git-ignored `.env.accounting-dev.local` file and refuses to start if its project ref equals the production project currently linked to the CLI. It supplies only the development URL and publishable key to Next.js; `.env.local` remains the production configuration. Open **Data & pengaturan → Daftar akun** after signing in as a development business owner, then visit **Saldo pembuka**, **Kas & bank → Catat transaksi**, **Pelanggan & pemasok**, **Tagihan tempo**, **Produk & stok**, **Aset tetap**, and **Jurnal & buku besar**. Before the first stock or asset event, reconcile the respective opening register with its general-ledger accounts. Monthly depreciation is calculated and posted when the owner runs that month from **Aset tetap**. Use `npm run build:accounting` for a local build with development settings. If Turbopack cannot bind a port in a restricted environment, use `npm run build:accounting -- --webpack`.

## Project documents

- [prd.md](prd.md): submitted product requirements and acceptance targets.
- [PRD_ACCOUNTING_V2.md](PRD_ACCOUNTING_V2.md): accounting expansion requirements and implementation sequence.
- [ACCOUNTING_EXAMPLES.md](ACCOUNTING_EXAMPLES.md): hand-calculated journal and report reference case.
- [DEMO_GUIDE.md](DEMO_GUIDE.md): production demo account and feature walkthrough.
- [ARCHITECTURE.md](ARCHITECTURE.md): implementation structure and design decisions.
- [CASH_RULES.md](CASH_RULES.md): balance, obligation, and projection rules.
- [PHASE6_REVIEW.md](PHASE6_REVIEW.md): internal checks and remaining PRD evidence.
- [PERFORMANCE_REVIEW.md](PERFORMANCE_REVIEW.md): deployed speed measurement and raw samples.
- [AVAILABILITY_MONITOR.md](AVAILABILITY_MONITOR.md): seven-day hourly measurement window and method.
- [USABILITY_REVIEW.md](USABILITY_REVIEW.md): usability test tasks.

## Checks

Run `npm run build:accounting`, `npm run lint`, and `node --test tests/*.test.cjs`. The accounting test covers journal balance, account roles, opening balances, a restaurant example, and a service example. `tests/accounting_database_smoke.sql` checks posting, balances, reports, permissions, and cleanup inside a rolled-back transaction on the development database. `tests/accounting_api_smoke.mjs` checks the same path through Supabase Auth and PostgREST when supplied with development-only test keys. The Phase 6 review records the lint limitation that existed before the CommonJS test override was added.

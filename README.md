# PaySplit

PaySplit gives each user a dedicated salary account. When salary lands in it, PaySplit splits the money by the user's rules: some moves into savings wallets, some is sent to other people's bank accounts, and the rest stays in the salary account. Every movement is recorded in a double-entry ledger.

Live: https://paysplit-theta.vercel.app

Demo video: [PaySplit-Live-Inbox-and-Payment.mp4](PaySplit-Live-Inbox-and-Payment.mp4)

## What it does

- **Accounts** - sign up with email verification, sign in, change name and password, sign out other devices.
- **KYC** - profile, ID number and liveness steps. Users can set everything up before verifying, but no split runs until KYC is complete.
- **Salary account** - a dedicated bank account number per user, issued by HePaid. Splits are funded only from this account.
- **Destinations** - savings wallets and beneficiaries (bank accounts, with the account name confirmed by the bank).
- **Split rules** - fixed amount or percentage, ordered by priority; create, edit, reorder, pause, remove.
- **Splits** - run automatically when a pay-in arrives and can be triggered manually.
- **History** - transactions with filters and search, per-transaction detail, printable receipts, CSV statements.
- **Notifications** - in the app and by email: money received, split finished, transfer failed or returned.

## Setup

Requirements: Node 24, pnpm, and a PostgreSQL database.

```bash
pnpm install
cp .env.example .env    # then fill it in
pnpm db:migrate         # creates or updates every table; safe to re-run
pnpm dev                # http://localhost:3000
```

### Trying a pay-in

1. Sign up, finish KYC, and choose "Get Account Number" on the dashboard.
2. Add a wallet or beneficiary and a split rule.
3. Pay the Wema account number from the [Monnify bank simulator](https://websim.sdk.monnify.com/?#/bankingapp), or credit the wallet from inside HePaid.

## Approach

### Money

- Amounts are whole kobo, held as `BIGINT` in the database and `BigInt` in code. Percentages are basis points (10000 = 100%). There is no floating point anywhere on the money path.
- A percentage share is rounded down to the kobo. Whatever no rule claims stays in the salary account, so nothing is created or lost by rounding.
- Rules run in priority order. A fixed amount is paid in full or skipped if the money is not there; a percentage rule takes what is left if its share does not fit.

### Ledger

`db/migrations/006_ledger.sql`, `lib/ledger.ts`

- Every movement is one ledger transaction with entries that sum to zero, enforced by the database when the transaction commits.
- Ledger rows are append-only: triggers reject `UPDATE` and `DELETE`. A correction is a new transaction, so a failed transfer shows as the original payout plus a separate refund.
- Each account's balance is kept on the account row, updated in the same statement that writes the entries, and a check constraint stops user accounts going below zero.
- Each ledger transaction carries an idempotency key and a fingerprint of its contents. Posting the same key again returns the first result; the same key with different contents is refused.

### Splits that run once and pay once

`db/migrations/008_splits.sql`, `lib/splits.ts`

- A pay-in is stored with the provider's movement ID under a unique constraint, so a webhook delivered twice, or a webhook racing a dashboard sync, credits it once.
- A split run has a unique constraint on its pay-in. Simultaneous triggers produce one run.
- Wallet moves are posted in the same database transaction that creates the run.
- For each bank transfer the money first leaves the salary account in the ledger, then the transfer is sent to HePaid with a reference stored beforehand and used as the idempotency key. If the reply is lost, the retry sends the same reference and HePaid returns the original transfer instead of paying again.
- A transfer stays `pending` until HePaid reports an outcome, by webhook or by polling. `failed` and `reversed` post a refund back to the salary account exactly once.

## Tool choices

| Tool                                      | Used for                                                      |
| ----------------------------------------- | ------------------------------------------------------------- |
| TypeScript                                | Everything                                                    |
| Next.js 16 (App Router) and React 19      | Web app and API                                               |
| Tailwind CSS 4                            | Styling                                                       |
| PostgreSQL on Prisma Postgres             | Data and ledger                                               |
| `postgres` (postgres.js), plain SQL       | Database access                                               |
| Hand-written auth (Node `crypto`, scrypt) | Sign-up, sessions                                             |
| HePaid sandbox                            | Salary accounts, pay-ins, bank transfers, account-name lookup |
| ZeptoMail over SMTP, Nodemailer           | Verification and notification email                           |
| Node's built-in test runner               | Tests                                                         |
| Vercel                                    | Hosting                                                       |
| pnpm, ESLint                              | Tooling                                                       |

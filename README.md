# PaySplit

PaySplit gives each user a dedicated salary account. When salary lands in it, PaySplit splits the money by the user's rules: some moves into savings wallets, some is sent to other people's bank accounts, and the rest stays in the salary account. Every movement is recorded in a double-entry ledger.

Live: https://paysplit-theta.vercel.app

## What it does

- **Accounts** - sign up with email verification, sign in, change name and password, sign out other devices.
- **KYC** - profile, ID number and liveness steps. Users can set everything up before verifying, but no split runs until KYC is complete. See [Known limitations](#known-limitations): this step is simulated.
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

| Variable | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection used by the app (pooled host on Prisma Postgres) |
| `DIRECT_URL` | no | Direct connection for `pnpm db:migrate`; falls back to `DATABASE_URL` |
| `AUTH_SECRET` | yes | At least 32 random characters. Hashes session tokens and encrypts beneficiary account numbers, so changing it signs everyone out and makes saved account numbers unreadable |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | yes | Verification codes and notification emails |
| `HEPAID_SECRET_KEY` | yes | HePaid test key (`hp_test_sk_...`) |
| `HEPAID_WEBHOOK_SECRET` | no | Signing secret (`whsec_...`) of the HePaid webhook endpoint. Without it pay-ins are picked up when the user next opens the dashboard instead of instantly |
| `APP_URL` | no | Base URL used for links in emails. Defaults to the Vercel production URL |
| `TEST_DATABASE_URL` | tests only | A disposable PostgreSQL database. Never a real one: ledger rows cannot be deleted |

### Tests

```bash
docker run -d --name paysplit-pg -e POSTGRES_PASSWORD=dev -p 54329:5432 postgres:17
TEST_DATABASE_URL=postgresql://postgres:dev@localhost:54329/postgres pnpm test
pnpm lint
pnpm build
```

The tests run against a real PostgreSQL database with a stand-in for the bank. They cover money conservation, concurrent and replayed triggers, lost transfer replies, failed and returned transfers, ownership checks, statements and notifications. Without `TEST_DATABASE_URL` the database tests are skipped.

### Deploying

The app runs on Vercel with no extra configuration.

1. Set the variables above in the Vercel project.
2. Run `pnpm db:migrate` against the production database after every deploy that adds a file to `db/migrations/`.
3. In the HePaid console add a webhook endpoint for `https://<your-domain>/api/webhooks/hepaid`, subscribed to `wallet.credited`, `transfer.succeeded`, `transfer.failed` and `transfer.reversed`, and set its signing secret as `HEPAID_WEBHOOK_SECRET`.

### Trying a pay-in

1. Sign up, finish KYC, and choose "Get Account Number" on the dashboard.
2. Add a wallet or beneficiary and a split rule.
3. Pay the Wema account number from the [Monnify bank simulator](https://websim.sdk.monnify.com/?#/bankingapp), or credit the wallet from inside HePaid.
4. Reload the dashboard. The pay-in appears and the split runs.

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

### Security

- Passwords are hashed with scrypt. Sessions are random tokens stored hashed, in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie. Sign-in, verification and password changes are rate limited.
- Every query is scoped to the signed-in user's ID; another user's wallet, rule, transaction or notification returns "not found".
- Beneficiary account numbers are encrypted with AES-256-GCM; only the last four digits are stored in the clear. The BVN or NIN needed to open the salary account is sent to HePaid and not stored.
- Webhooks are verified with an HMAC signature and a five-minute timestamp window, compared in constant time.
- All input is validated on the server. CSV cells that could be read as formulas are neutralised, and receipts and emails escape user text.
- Secrets live only in environment variables.

### Notifications

`db/migrations/010_notifications.sql`, `lib/notifications.ts`

A notification is written in the same database transaction as the event it reports, with a unique key per event, so the two cannot disagree and a replay cannot notify twice. The same row is the email queue: emails are sent after the transaction commits, retried up to five times, and a mail outage never fails a split.

### Layout

| Path | Contents |
|---|---|
| `app/` | Pages, React components and API route handlers (Next.js App Router) |
| `lib/` | Domain logic: ledger, splits, pay-ins, HePaid client, auth, transactions, notifications |
| `db/migrations/` | SQL migrations, applied in order by `pnpm db:migrate` |
| `scripts/` | The migration runner and the test suites |

## Tool choices

| Tool | Used for | Why |
|---|---|---|
| TypeScript | Everything | One language across browser and server; `BigInt` gives exact kobo arithmetic |
| Next.js 16 (App Router) and React 19 | Web app and API | Frontend and backend in one deployable project, with route handlers for the API and webhook |
| Tailwind CSS 4 | Styling | Fast to match the Figma measurements and colours directly in markup |
| PostgreSQL on Prisma Postgres | Data and ledger | Transactions, constraints, triggers and row locks carry the money guarantees inside the database; free tier with pooled connections for serverless |
| `postgres` (postgres.js), plain SQL | Database access | The ledger depends on exact SQL (deferred constraints, `FOR UPDATE`, `ON CONFLICT`); an ORM would hide it |
| Hand-written auth (Node `crypto`, scrypt) | Sign-up, sessions | Small surface, no third-party service holding user credentials, and full control of session revocation |
| HePaid sandbox | Salary accounts, pay-ins, bank transfers, account-name lookup | Provided for the assessment; supports dedicated accounts, idempotency keys and signed webhooks |
| ZeptoMail over SMTP, Nodemailer | Verification and notification email | Credentials provided for the assessment; SMTP keeps the provider replaceable |
| Node's built-in test runner | Tests | No extra dependency; tests run against real PostgreSQL so constraints and locks are exercised |
| Vercel | Hosting | Free tier, native Next.js support, preview deployment per pull request |
| pnpm, ESLint | Tooling | Fast installs with a strict lockfile; lint rules for React and Next.js |

## Known limitations

- **KYC is simulated.** The ID step checks the number's format and the liveness step always passes; no identity provider is called. The gate is real: splits do not run until KYC is complete.
- **Pay-ins without the webhook** are picked up when the user opens the dashboard, not in the background.
- **Only five banks** can be paid: Access Bank, First Bank, GTBank, UBA and Zenith Bank.
- **Receipts** are printable pages ("Print or save as PDF"), and statements are CSV.
- **Screens built without their Figma frames** (Split Rules, Transactions, Settings, wallet detail) follow the style of the dashboard and Destinations screens.
- **Migrations are run by hand**, not as part of the deploy.

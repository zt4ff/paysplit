# PaySplit authentication setup

The auth routes use the PostgreSQL connection in `DATABASE_URL` and send email verification codes over SMTP. Keep the values in `.env`; use `.env.example` as the variable list.

After installing dependencies, apply the idempotent auth schema and start the app:

```powershell
pnpm install
pnpm db:migrate
pnpm dev
```

The migrations create the user, email verification, session, rate limit, and KYC onboarding tables. Verification codes expire after 10 minutes, and successful registration or verification starts a secure HTTP-only session.

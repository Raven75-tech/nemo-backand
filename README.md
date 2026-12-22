# Nemo API

NestJS API for Nemo, using PostgreSQL and Prisma.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to a PostgreSQL database you can access.
3. Generate Prisma Client and apply the development migration:

   ```bash
   npm run db:generate
   npm run db:migrate
   ```

4. Start the API with `npm run start:dev`.

The API listens on `PORT` (3000 by default). Configure `CORS_ORIGINS` as a
comma-separated list of exact Expo web origins. Native Expo requests without an
`Origin` header are accepted.

## API conventions

Successful responses use `{ "success": true, "data": ... }`. Errors use
`{ "success": false, "error": { "code": ..., "message": ... }, "timestamp": ..., "path": ... }`.
DTO validation rejects unknown fields and transforms validated inputs.

`GET /health` is an application liveness check; it does not verify database
connectivity.

## Financial onboarding

Authenticated clients use `GET /financial-profile` to load a user's saved
answers and `PUT /financial-profile` to create or update them. PUT accepts
partial updates so the mobile app can save drafts as each step changes.
The current step is stored with the profile so a user can resume where they
left off.
Financial amounts are nullable decimal values; an empty amount is stored as
`null`, not as a fabricated zero. Set `onboardingCompleted: true` only after
the review step; the API validates the required personal, employment, and
income answers before recording completion.

Apply the `financial_onboarding` Prisma migration before using these routes.
Bank statement upload is not part of onboarding.

## Bank statement import

Authenticated statement endpoints are `POST /statements/upload`,
`GET /statements`, `GET /statements/:id`,
`GET /statements/:id/transactions`, `POST /statements/:id/review`, and
`POST /statements/:id/confirm`. Uploads are limited to 10 MB, must have a PDF
content signature, and are stored outside public assets under opaque generated
keys. Set `STATEMENT_STORAGE_DIR` to choose a private persistent storage
directory; otherwise the API uses `./private-statements`.

Selectable PDF text is parsed deterministically. Extracted rows remain review
records until the authenticated owner corrects or excludes rows and explicitly
confirms them. OCR is a separate processing path, but no OCR provider is
configured; scanned PDFs return an explicit error and can be entered manually.
Statement upload is optional and is never required to finish onboarding.

## Income and transactions

Authenticated income endpoints are `GET/POST /income` and
`GET/PATCH/DELETE /income/:id`. Transaction endpoints are
`GET/POST /transactions` and `GET/PATCH/DELETE /transactions/:id`. Transaction
lists accept `from`, `to`, `type`, and `category` query filters. Amounts are
sent and returned as integer minor-unit strings; the API converts these to
PostgreSQL `BIGINT` values and scopes reads and writes to the authenticated
user.

## Financial dashboard

Authenticated dashboard endpoints provide `GET /dashboard/summary`,
`GET /dashboard/expense-breakdown`, `GET /dashboard/recent-transactions`, and
`GET /dashboard/insights`. Monthly totals use the current UTC calendar month:
income is summed from received income records and recorded income transactions,
while expenses are summed from expense transactions. Available balance is the
calculated difference between those recorded totals. Savings from onboarding is
returned separately as a self-reported amount, never included in transaction
totals. Budget and savings goal progress comes from saved records. Insights
require supporting records and may describe cash flow, top expense categories,
budget consumption, recurring subscription merchants, and goal progress.
Recurring subscription insights require charges from the current month and at
least one of the prior two months. This schema hard-deletes income and
transaction records, so deleted records are not included.

## AI financial companion

Authenticated `POST /ai/chat` accepts a message and an optional conversation ID.
Conversation management is available through `POST/GET /conversations`,
`GET /conversations/:id`, `GET /conversations/:id/messages`, and
`DELETE /conversations/:id`. All conversation reads and deletes are scoped to
the authenticated user; deletion also removes its messages. Chat context uses
at most the latest 12 messages. `GET /ai/insights` returns deterministic
personalized insights from the same verified dashboard data.

Nemo receives only the authenticated user's profile, records, budgets, goals,
and server-calculated monthly figures. Recorded totals and self-reported
estimates are kept distinct; the calculated remainder is not a live bank
balance. Set `OPENAI_API_KEY` on the API server to enable AI chat.
`OPENAI_MODEL` defaults to `gpt-4o-mini`. The provider key must never be placed
in an Expo `EXPO_PUBLIC_*` variable or shipped to the mobile app.

## Budgets and savings goals

Authenticated budget endpoints are `GET/POST /budgets` and
`GET/PATCH/DELETE /budgets/:id`. Budgets are monthly and category-specific; the API calculates
spending, remaining amounts, consumption percentages, and warning levels from
recorded expense transactions. A user cannot create overlapping active monthly
budgets for the same category, so combined limits do not double-count one
category's spending.

Savings goal endpoints are `GET/POST /savings-goals`,
`GET/PATCH/DELETE /savings-goals/:id`, and
`POST /savings-goals/:id/contributions`. Contributions must be positive
integer minor-unit amounts. The API updates saved totals atomically and returns
remaining amounts, progress, and any newly reached 25%, 50%, 75%, or 100%
milestone. Both features scope every operation to the authenticated user and
store amounts as PostgreSQL `BIGINT` values.

## Notifications

Authenticated clients can read or update preferences at
`GET/PUT /notifications/preferences`. `GET /notifications` generates current
budget and spending alerts, upcoming savings-goal reminders, and an actual
previous-month summary when recorded data is available. The API derives money
figures through the dashboard and budget services; notification code does not
recalculate financial totals.

Device reminders are scheduled locally by the mobile app after the user
enables them and grants OS permission. Expo push delivery is optional and
requires the server-only `EXPO_ACCESS_TOKEN` plus a registered device. Without
both, the API reports push delivery as unavailable and the app offers local
reminders only.

## Project layout

- `src/config`: validated application environment.
- `src/common/http`: API response and exception handling.
- `src/database`: reusable Prisma module and service.
- `src/budgets` and `src/savings-goals`: user-scoped budget and savings-goal routes and calculations.
- `src/bank-statements`: private PDF storage, deterministic text extraction, row review, and explicit import confirmation.
- `src/ai`: authenticated financial chat, verified financial context, and server-side OpenAI integration.
- `src/conversations`: authenticated conversation and message history.
- `src/notifications`: user-scoped preferences, generated reminders, and optional Expo push alerts.
- `src/dashboard`: authenticated monthly totals, breakdown, recent activity, and data-based insights.
- `src/financial-profile`: authenticated profile routes, DTO validation, and persistence.
- `src/income` and `src/transactions`: authenticated income and transaction CRUD.
- `src/health`: health-check feature module.
- `src`: application bootstrap and root module.
- `prisma`: data schema, migration history, and Prisma CLI configuration.

Feature modules should own their controllers and application logic as Nemo
business capabilities are added.

## Database commands

- `npm run db:generate`: generate Prisma Client from the schema.
- `npm run db:migrate`: create and apply a development migration.
- `npm run db:deploy`: apply committed migrations in a deployment environment.
- `npm run db:status`: compare local migration history with the database.

Never commit `.env` or store plaintext passwords. Persist only password hashes.

# PipLedger

Track trades, build discipline, grow your edge.

PipLedger is a forex trading journal. Log every trade, review what worked, and
measure how consistently you follow your own trading plan.

## Stack

- [Next.js](https://nextjs.org) 16 (App Router, Cache Components) + TypeScript
- [Tailwind CSS](https://tailwindcss.com) 4
- [Prisma](https://www.prisma.io) 7 with PostgreSQL (via `@prisma/adapter-pg`)
- [Vitest](https://vitest.dev) for unit tests

## Getting started

Requires Node.js 22+ and a PostgreSQL database.

```bash
cp .env.example .env          # set DATABASE_URL if not using the default
docker compose up -d          # optional: start a local Postgres 16
npm install                   # also generates the Prisma client
npm run db:migrate            # apply migrations
npm run dev                   # http://localhost:3000
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Run unit tests once (`npm run test:watch` to watch) |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Create/apply Prisma migrations (`prisma migrate dev`) |
| `npm run db:studio` | Browse the database in Prisma Studio |

After changing `prisma/schema.prisma`, run `npm run db:migrate` and then
`npx prisma generate` (Prisma 7 no longer regenerates the client on migrate).

## Project layout

```
prisma/schema.prisma     Data model (Trade, Account)
prisma/migrations/       SQL migrations
prisma.config.ts         Prisma CLI config (reads DATABASE_URL from .env)
src/app/                 Next.js routes
src/app/trades/          Trade log: list (sortable), new, edit, delete
src/lib/db.ts            Shared Prisma client
src/lib/pips.ts          Pip size, pip distance, P&L and risk in USD
src/lib/trade-form.ts    Validates the trade form and computes P&L
src/lib/trade-sort.ts    Trade list sort options
src/lib/dashboard.ts     Dashboard analytics (pure, tested)
src/lib/account-form.ts  Validates the account settings form
src/components/dashboard/ Dashboard panels, charts and styles
src/app/accounts/        Account settings: add, edit, remove
src/generated/prisma/    Generated Prisma client (git-ignored)
```

## Dashboard

`/` is the premium dashboard. Every panel is computed from your trades in the
browser (so days and hours use your own time zone) by pure functions in
`src/lib/dashboard.ts`, and drawn with hand-built SVG/CSS components in
`src/components/dashboard/` (no chart library):

- **Performance evidence**: Net P/L, win rate, profit factor, expectancy, max
  drawdown, trades today; daily P/L bars or equity curve (30D/90D/6M/All);
  monthly P/L calendar; instruments, setups, best session and weekdays.
- **Setup / edge proof**: strategy grades (A+ to D) per setup, setup
  distribution and a 0–100 edge score.
- **Consistency archive**: a year-long trading consistency map with green-day streaks.
- **Execution rhythm**: win/loss streaks, weekday × hour heatmap, commission tracker.
- **Revenge / timing**: tilt meter for today's session, revenge trades
  (tagged, or opened within 15 minutes of a loss) and time between trades.
- **Behavior risk**: trading pulse, behavioral scores and trade quality.
- **Account & costs**: account lens per account, selected account with target
  and drawdown progress, and suggested next move.

Click **Preview sample data** to see every panel filled with generated trades
(nothing is saved).

## Accounts

`/accounts` stores each account's starting balance, profit target and max
drawdown. Type the same account name on a trade (the field suggests your
accounts) to link it.

## Trade log

`/trades` lists every trade; click a column header to sort. Log a trade at
`/trades/new`, and edit or delete it from its row.

- P&L in pips and USD is calculated when you save a closed trade (one with an
  exit price). USD values assume a USD account and are exact for pairs that
  contain USD and for gold/silver. For crosses like EURGBP, type the P&L in.
- Stored `pnl` is net of fees. `initialRisk` is the USD risk from entry to
  stop loss, used for R-multiples.
- Times are entered and shown in your browser's time zone, stored in UTC.

## Plan

1. **Foundation** (this scaffold): app, database, Trade model, tests.
2. **Trade log**: add, edit and delete trades; sortable, filterable list.
3. **Stats**: win rate, P&L, average R, pips, equity curve, breakdowns by pair and setup.
4. **Discipline tracking**: did each trade follow the plan, emotion tags, rule-break streaks.
5. **Review**: weekly/monthly reviews, notes, screenshots of setups.
6. **Later**: CSV import from brokers (e.g. MT4/MT5), accounts and auth, deployment.

## Deploying to Vercel

1. Import the GitHub repo at [vercel.com/new](https://vercel.com/new).
2. In the project's **Storage** tab, add a Neon Postgres database and connect
   it. Vercel sets `DATABASE_URL` (and `DATABASE_URL_UNPOOLED`) for you.
3. Redeploy. Vercel runs `npm run vercel-build`, which applies migrations
   (`prisma migrate deploy`) and then builds, so the database is always up to date.

## License

[Boost Software License 1.0](LICENSE)

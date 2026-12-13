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
prisma/schema.prisma     Data model (User, Session, Trade, Account)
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
src/app/api/auth/        Google sign-in, callback and sign-out
src/app/api/stripe/      Stripe webhook
src/app/api/market/      Daily FX rates for the Markets page
src/app/pricing/         Plans and checkout
src/app/settings/        Profile, preferences, billing, delete account
src/app/calendar/        Economic calendar and market sessions
src/app/markets/         Currency strength, index and correlation (Premium)
src/lib/auth.ts          Current user, sessions, requireUser / requirePremium
src/lib/market.ts        Strength, index and correlation math (pure, tested)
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
- **Screenshots**: attach up to 6 chart screenshots per trade (photo library,
  camera, drag and drop, or paste), each labelled Before entry / Entry / After
  exit / Higher timeframe. The browser shrinks them to 1920px WebP (usually
  100–300 KB) before upload; they're stored in Postgres (`Screenshot` table)
  and served only to their owner from `/api/screenshots/[id]`. Thumbnails show
  in the trade list and open a full-screen viewer. Each user can keep up to 600.

## Plan

1. **Foundation** (this scaffold): app, database, Trade model, tests.
2. **Trade log**: add, edit and delete trades; sortable, filterable list.
3. **Stats**: win rate, P&L, average R, pips, equity curve, breakdowns by pair and setup.
4. **Discipline tracking**: did each trade follow the plan, emotion tags, rule-break streaks.
5. **Review**: weekly/monthly reviews, notes, screenshots of setups.
6. **Later**: CSV import from brokers (e.g. MT4/MT5), accounts and auth, deployment.

## Users, Google sign-in and Premium

- **Sign in** with Google at `/login` (plain OAuth 2.0 + PKCE, no auth library).
  Sessions are stored in the `Session` table by the SHA-256 of the cookie token.
  Every trade and account belongs to a user; the first user to sign in claims
  any trades logged before sign-in existed.
- **Plans**: Free (trade log, performance dashboard, stats, calendar, 1 account)
  and Premium (every dashboard panel, Markets tools, unlimited accounts).
  `src/lib/plan.ts` decides; emails in `ADMIN_EMAILS` always get Premium.
- **Billing** with Stripe over its REST API: `/pricing` → Checkout, Settings →
  billing portal, and `/api/stripe/webhook` keeps the plan in sync.
- **Settings** (`/settings`): profile, risk per trade, the currencies you trade,
  plan, sign out and delete account.
- **Calendar actuals**: Forex Factory's feed has no actual figures, so
  `/api/calendar` matches FinancialJuice release headlines ("… Actual X
  (Forecast Y, Previous Z)") to events by currency, time and figures, stores
  them in `CalendarActual`, and fills them in. Cached 60 s; the page polls
  every minute. Set `FINANCE_CALENDAR_API_KEY` for a licensed feed with actuals.
- **Calendar** (`/calendar`): our own Forex Factory–style weekly calendar
  (`/api/calendar`: Forex Factory weekly feed, or the Finance Calendar API with
  actual figures when `FINANCE_CALENDAR_API_KEY` is set), with impact and
  currency filters, a next-event countdown and a "now" line; TradingView's
  widget is one tap away. Plus a live market-sessions clock.
- **Seasonality** (`/seasonality`, Premium): Seasonax-style seasonal chart for
  the 28 major crosses since 1999 (ECB rates), drag to test any window (hit rate,
  average, per-year returns), monthly returns heatmap and upcoming patterns.
- **Retail sentiment** (`/sentiment`, Premium): weekly positioning from the
  CFTC Commitments of Traders public API (no key) for the currency futures and
  gold: small traders (non-reportable, the retail stand-in) and speculators,
  flipped to USD/JPY, USD/CAD, USD/CHF, with 12-week lines and contrarian
  hints. Dukascopy blocks embedding its SWFX widget, so it's a link card. Myfxbook's Community Outlook shows underneath only
  if `MYFXBOOK_EMAIL`/`MYFXBOOK_PASSWORD` are set. Previously: Myfxbook Community Outlook
  (`MYFXBOOK_EMAIL` / `MYFXBOOK_PASSWORD`), long/short split per symbol with
  contrarian reads.
- **Live squawk** (top of `/news`): FinancialJuice and InvestingLive wire,
  polled every 15 s (`/api/news/live`, CDN-cached 15 s). Data releases show
  actual vs forecast and the usual reading for the currency; optional chime.
- **Live markets** (`/markets`): strength, pairs, index and correlation on
  D1, H4, H1, M15 and M5 from Yahoo Finance's chart API (`/api/market/live`,
  unofficial: no key, may lag or change). M5 refreshes every 15 s and its
  latest price is spliced into H1/H4/D1 so every timeframe ticks. A
  multi-timeframe table shows strength from the higher to the lower timeframe.
  D1 falls back to ECB closes if Yahoo is down.
- **News** (`/news`): headlines from InvestingLive, FXStreet, the Fed, ECB and
  Bank of England, and ING THINK research (`/api/news`, RSS, cached 3 minutes).
  Filter by type and currency; headlines link to the source.
- **Fed watch** (`/fedwatch`, Premium): free by default, computed from CBOT
  30-Day Fed Funds futures (Yahoo, `ZQ{month}{yy}.CBT`) with CME's FedWatch
  method and the target range from the New York Fed Markets API; FOMC dates in
  `src/lib/fedwatch-free.ts` (update when the Fed publishes a new year). Uses
  the CME FedWatch End-of-Day API instead when keys are set (needs
  `CME_API_ID` / `CME_API_SECRET`) → cut/hold/hike odds, target-range
  probabilities, meeting path and how the odds moved over 30 days.
- **Macro** (`/macro`, Premium): Trading Economics–style page per currency.
  Comparison table (policy rate, inflation, real rate, unemployment, GDP),
  then for the chosen currency: indicator tiles with sparklines, a large
  chart and the next high/medium releases from the calendar. Free sources,
  no keys: BIS (policy rates, CPI y/y), OECD SDMX (unemployment, GDP q/q),
  FRED CSV (US CPI, core CPI, core PCE, payrolls, retail sales, claims).
  `/api/macro` is cached for 6 hours; each source fails on its own.
- **Markets** (`/markets`, Premium): currency strength, currency index and pair
  correlation from daily ECB reference rates via [Frankfurter](https://frankfurter.dev)
  (`/api/market/rates`, cached for an hour).

Environment variables are listed in `.env.example`.

### Google sign-in setup

1. [Google Cloud Console](https://console.cloud.google.com) → create a project →
   **APIs & Services → OAuth consent screen**: External, add your app name and email.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   Authorized redirect URI: `https://<your-site>/api/auth/callback/google`.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.

### Stripe setup

1. In Stripe, create a product "PipLedger Premium" with a monthly price; copy its
   `price_…` id into `STRIPE_PRICE_ID` and your secret key into `STRIPE_SECRET_KEY`.
2. **Developers → Webhooks → Add endpoint** `https://<your-site>/api/stripe/webhook`
   with `checkout.session.completed` and `customer.subscription.created`,
   `.updated`, `.deleted`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
3. **Settings → Billing → Customer portal**: save the default settings once.

## Deploying to Vercel

1. Import the GitHub repo at [vercel.com/new](https://vercel.com/new).
2. In the project's **Storage** tab, add a Neon Postgres database and connect
   it. Vercel sets `DATABASE_URL` (and `DATABASE_URL_UNPOOLED`) for you.
3. Redeploy. Vercel runs `npm run vercel-build`, which applies migrations
   (`prisma migrate deploy`) and then builds, so the database is always up to date.

## License

[Boost Software License 1.0](LICENSE)


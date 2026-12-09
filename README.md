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
prisma/schema.prisma     Data model (Trade)
prisma/migrations/       SQL migrations
prisma.config.ts         Prisma CLI config (reads DATABASE_URL from .env)
src/app/                 Next.js routes
src/lib/db.ts            Shared Prisma client
src/lib/pips.ts          Pip size / pip distance helpers
src/generated/prisma/    Generated Prisma client (git-ignored)
```

## Plan

1. **Foundation** (this scaffold): app, database, Trade model, tests.
2. **Trade log**: add, edit and delete trades; sortable, filterable list.
3. **Stats**: win rate, P&L, average R, pips, equity curve, breakdowns by pair and setup.
4. **Discipline tracking**: did each trade follow the plan, emotion tags, rule-break streaks.
5. **Review**: weekly/monthly reviews, notes, screenshots of setups.
6. **Later**: CSV import from brokers (e.g. MT4/MT5), accounts and auth, deployment.

## License

[Boost Software License 1.0](LICENSE)

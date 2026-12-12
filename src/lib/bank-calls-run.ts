import { db } from "./db";
import { toBankCall, type BankCall } from "./bank-calls";
import { recentHeadlines } from "./calendar-feed";

const DAY = 86_400_000;

/** Background job: store new bank calls from the headline feeds and drop ones older than 60 days. */
export async function captureBankCalls(): Promise<{ found: number; added: number }> {
  const items = await recentHeadlines();
  const calls = items.flatMap((it) => {
    const c = toBankCall({ id: it.id, text: it.text, link: it.link, source: it.source, date: it.date });
    return c ? [c] : [];
  });
  let added = 0;
  if (calls.length) {
    const r = await db.bankCall.createMany({
      data: calls.map((c) => ({ id: c.id.slice(0, 500), bank: c.bank, text: c.text.slice(0, 500), link: c.link.slice(0, 1000), source: c.source, currencies: c.currencies, pair: c.pair, side: c.side, publishedAt: new Date(c.date) })),
      skipDuplicates: true,
    });
    added = r.count;
  }
  await db.bankCall.deleteMany({ where: { publishedAt: { lt: new Date(Date.now() - 60 * DAY) } } });
  return { found: calls.length, added };
}

/** The latest bank calls, newest first. */
export async function latestBankCalls(days = 30, limit = 80): Promise<BankCall[]> {
  const rows = await db.bankCall.findMany({ where: { publishedAt: { gte: new Date(Date.now() - days * DAY) } }, orderBy: { publishedAt: "desc" }, take: limit });
  return rows.map((r: { id: string; bank: string; text: string; link: string; source: string; currencies: string[]; pair: string | null; side: string | null; publishedAt: Date }) => ({
    id: r.id,
    bank: r.bank,
    text: r.text,
    link: r.link,
    source: r.source,
    date: r.publishedAt.toISOString(),
    currencies: r.currencies,
    pair: r.pair,
    side: r.side === "long" || r.side === "short" ? r.side : null,
  }));
}

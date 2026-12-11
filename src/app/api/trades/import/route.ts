import { checkPropRules } from "@/lib/prop-guard-notify";
import { isPremium } from "@/lib/plan";
import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { MAX_IMPORT, cleanImported, toTradeRow } from "@/lib/statement-import";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/**
 * Save trades read from a broker statement: { trades, login, account }.
 * The browser parses the file; everything is checked again here. Trades already
 * imported (same account login and ticket) are skipped, so re-uploading is safe.
 */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Sign in to import trades.");
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  if (!Array.isArray(body.trades) || body.trades.length === 0) return fail(400, "No trades to import.");
  if (body.trades.length > MAX_IMPORT) return fail(413, `Import up to ${MAX_IMPORT} trades at a time.`);
  const trades = cleanImported(body.trades);
  if (trades.length === 0) return fail(400, "None of these trades could be read.");

  const login = typeof body.login === "string" && /^\d{1,20}$/.test(body.login) ? body.login : null;
  // Only an account this user has set up; otherwise the trades stay unassigned.
  let account: string | null = null;
  if (typeof body.account === "string" && body.account.trim()) {
    const found = await db.account.findFirst({ where: { userId: user.id, name: body.account.trim() }, select: { name: true } });
    account = found?.name ?? null;
  }

  const { count } = await db.trade.createMany({
    data: trades.map((t) => ({ ...toTradeRow(t, { login, account }), userId: user.id })),
    skipDuplicates: true,
  });
  if (count > 0 && isPremium(user)) await checkPropRules(user.id, account);
  revalidatePath("/trades");
  revalidatePath("/stats");
  revalidatePath("/");
  return Response.json({ created: count, skipped: trades.length - count, rejected: body.trades.length - trades.length });
}

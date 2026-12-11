import { db } from "./db";
import { parseScreenshotRefs } from "./screenshots";

/**
 * Make a trade's screenshots match what the form sent: attach new uploads,
 * save captions, parts (opening/closing) and order, and delete the ones the trader removed. Only the
 * user's own screenshots that are unattached or already on this trade are touched.
 */
export async function syncTradeScreenshots(userId: string, tradeId: string, raw: FormDataEntryValue | null) {
  const refs = parseScreenshotRefs(raw);
  await db.$transaction([
    db.screenshot.deleteMany({ where: { userId, tradeId, id: { notIn: refs.map((r) => r.id) } } }),
    ...refs.map((r, position) =>
      db.screenshot.updateMany({
        where: { id: r.id, userId, OR: [{ tradeId: null }, { tradeId }] },
        data: { tradeId, caption: r.caption, stage: r.stage, position },
      }),
    ),
  ]);
}

import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { parseScreenshotRefs } from "./screenshots";
import { deleteObjects, putObject, newScreenshotKey, storeEnabled } from "./object-store";

/** Delete screenshot rows and their files in the bucket. */
export async function removeScreenshots(where: Prisma.ScreenshotWhereInput): Promise<number> {
  const gone = await db.screenshot.findMany({ where, select: { id: true, key: true } });
  if (gone.length === 0) return 0;
  await db.screenshot.deleteMany({ where: { id: { in: gone.map((s) => s.id) } } });
  await deleteObjects(gone.map((s) => s.key));
  return gone.length;
}

/** Bucket keys of screenshots about to disappear with their trade or account. */
export async function screenshotKeys(where: Prisma.ScreenshotWhereInput): Promise<string[]> {
  const rows = await db.screenshot.findMany({ where: { ...where, key: { not: null } }, select: { key: true } });
  return rows.map((r) => r.key!).filter(Boolean);
}

/**
 * Make a trade's screenshots match what the form sent: attach new uploads,
 * save captions, parts (opening/closing) and order, and delete the ones the trader removed. Only the
 * user's own screenshots that are unattached or already on this trade are touched.
 */
export async function syncTradeScreenshots(userId: string, tradeId: string, raw: FormDataEntryValue | null) {
  const refs = parseScreenshotRefs(raw);
  await removeScreenshots({ userId, tradeId, id: { notIn: refs.map((r) => r.id) } });
  await db.$transaction(
    refs.map((r, position) =>
      db.screenshot.updateMany({
        where: { id: r.id, userId, OR: [{ tradeId: null }, { tradeId }] },
        data: { tradeId, caption: r.caption, stage: r.stage, position },
      }),
    ),
  );
}

/**
 * Move screenshots still kept in the database into the bucket, a few per run,
 * so the database shrinks. Does nothing until object storage is set up.
 */
export async function moveScreenshotsToStore(batch = 20): Promise<{ moved: number; left: number; error?: string } | { skipped: string }> {
  if (!storeEnabled()) return { skipped: "no storage" };
  const rows = await db.screenshot.findMany({
    where: { key: null, data: { not: null } },
    select: { id: true, userId: true, mime: true, data: true },
    take: batch,
    orderBy: { createdAt: "asc" },
  });
  let moved = 0;
  let error: string | undefined;
  for (const r of rows) {
    if (!r.data) continue;
    const key = newScreenshotKey(r.userId, r.mime);
    try {
      await putObject(key, new Uint8Array(r.data), r.mime);
    } catch (e) {
      console.error(e);
      error = (e as Error).message.slice(0, 160);
      break;
    }
    const { count } = await db.screenshot.updateMany({ where: { id: r.id, key: null }, data: { key, data: null } });
    if (count > 0) moved++;
    else await deleteObjects([key]);
  }
  const left = await db.screenshot.count({ where: { key: null, data: { not: null } } });
  return error ? { moved, left, error } : { moved, left };
}

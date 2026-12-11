// Notices: messages for one trader (prop rule warnings, news on open trades), shown in
// the app and pushed to their devices. One per key, so the same warning never repeats.
import { db } from "./db";
import { notify } from "./alert-check";

export interface NoticeInput {
  key: string;
  title: string;
  body?: string | null;
  url?: string | null;
}

/** Save notices that are new for each user and wake their devices. Returns how many were new. */
export async function postNotices(items: { userId: string; notice: NoticeInput }[]): Promise<number> {
  const fresh = new Set<string>();
  let count = 0;
  for (const { userId, notice } of items) {
    const r = await db.notice.createMany({
      data: [{ userId, key: notice.key.slice(0, 200), title: notice.title.slice(0, 160), body: notice.body?.slice(0, 400) ?? null, url: notice.url ?? null }],
      skipDuplicates: true,
    });
    if (r.count) {
      fresh.add(userId);
      count += r.count;
    }
  }
  if (fresh.size) await notify([...fresh]).catch((e) => console.error("notice push", e));
  return count;
}

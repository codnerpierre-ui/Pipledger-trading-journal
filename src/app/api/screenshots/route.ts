import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { MAX_SCREENSHOTS_PER_USER, MAX_UPLOAD_BYTES, imageInfo } from "@/lib/screenshots";
import { newScreenshotKey, putObject, storeEnabled } from "@/lib/object-store";
import { removeScreenshots } from "@/lib/screenshot-store";

const DAY = 24 * 60 * 60 * 1000;

function fail(status: number, error: string) {
  return Response.json({ error }, { status });
}

/**
 * Upload one screenshot (multipart field "file"). It is stored unattached and
 * linked to a trade when the trade form is saved. Returns { id, width, height }.
 * With object storage the file goes to the bucket and there is no total limit.
 */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");

  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return fail(400, "Upload failed. Try again.");
  }
  if (!file || typeof file === "string") return fail(400, "No image received.");
  if (file.size > MAX_UPLOAD_BYTES) return fail(413, "Image is too large (max 4 MB).");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = imageInfo(bytes);
  if (!info) return fail(415, "Only PNG, JPEG or WebP images are supported.");

  // Uploads that never got saved with a trade are removed after a day.
  await removeScreenshots({ userId: user.id, tradeId: null, createdAt: { lt: new Date(Date.now() - DAY) } });

  const base = { userId: user.id, mime: info.mime, width: info.width, height: info.height, size: bytes.length };
  const select = { id: true, width: true, height: true } as const;

  if (storeEnabled()) {
    const key = newScreenshotKey(user.id, info.mime);
    try {
      await putObject(key, bytes, info.mime);
    } catch (e) {
      console.error(e);
      return fail(502, "Upload failed. Try again.");
    }
    const shot = await db.screenshot.create({ data: { ...base, key }, select });
    return Response.json(shot, { status: 201 });
  }

  const count = await db.screenshot.count({ where: { userId: user.id } });
  if (count >= MAX_SCREENSHOTS_PER_USER) return fail(409, `You've reached the limit of ${MAX_SCREENSHOTS_PER_USER} screenshots. Remove some from older trades first.`);
  const shot = await db.screenshot.create({ data: { ...base, data: bytes }, select });
  return Response.json(shot, { status: 201 });
}

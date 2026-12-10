import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

/** The image bytes of one of your own screenshots. Other users get a 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  if (!user) return new Response("Not found", { status: 404 });
  const shot = await db.screenshot.findFirst({ where: { id, userId: user.id }, select: { data: true, mime: true } });
  if (!shot) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(shot.data), {
    headers: {
      "Content-Type": shot.mime,
      // A screenshot never changes, so the browser can keep it. "private" keeps it off shared caches.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}

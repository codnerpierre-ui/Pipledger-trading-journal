import { connection, type NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { chartInstrument } from "@/lib/live-chart";
import { brokerSpotStream } from "@/lib/broker-run";

export const maxDuration = 300;
const RUN_MS = 285_000; // then the browser reconnects (EventSource does it on its own)

/**
 * The broker's live prices for the chart, as Server-Sent Events: ?symbol=EURUSD.
 * Each message is {"b": bid, "a": ask, "t": unix seconds}; "end" when the chart should use polling instead.
 */
export async function GET(request: NextRequest) {
  await connection();
  const user = await getUser();
  if (!user) return new Response("Please sign in again.", { status: 401 });
  const inst = chartInstrument(request.nextUrl.searchParams.get("symbol") ?? "");
  if (!inst) return new Response("Unknown market.", { status: 400 });
  const enc = new TextEncoder();
  const stop = new AbortController();
  request.signal.addEventListener("abort", () => stop.abort(), { once: true });
  const body = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const put = (s: string) => { try { ctrl.enqueue(enc.encode(s)); } catch { stop.abort(); } };
      put("retry: 800\n\n");
      // Several ticks a second at busy times: send at most every 150 ms, always the latest.
      let pending: string | null = null;
      const flush = setInterval(() => { if (pending) { put(pending); pending = null; } }, 150);
      const keepAlive = setInterval(() => put(": ping\n\n"), 15_000);
      try {
        const ok = await brokerSpotStream(user.id, inst.id, (t) => {
          pending = `data: ${JSON.stringify({ b: t.bid, a: t.ask, t: t.time ?? Math.floor(Date.now() / 1000) })}\n\n`;
        }, RUN_MS, stop.signal);
        if (!ok) put("event: end\ndata: {}\n\n");
      } catch (e) {
        console.error("broker stream", inst.id, e);
        put("event: fail\ndata: {}\n\n");
      } finally {
        clearInterval(flush);
        clearInterval(keepAlive);
        if (pending) put(pending);
        try { ctrl.close(); } catch { /* closed */ }
      }
    },
    cancel() { stop.abort(); },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}

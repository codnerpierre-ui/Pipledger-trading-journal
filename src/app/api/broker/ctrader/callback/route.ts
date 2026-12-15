import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { appOrigin } from "@/lib/google";
import { ctAccounts, ctRedirectUri, ctTokens, ctraderConfig } from "@/lib/ctrader";
import { saveConnection } from "@/lib/broker-run";
import { safeEqual, safeNext } from "@/lib/session-token";

const CT_COOKIE = "pl_ct_oauth";

/** cTrader sends the browser back here with ?code&state: keep the tokens and the trader's accounts. */
export async function GET(request: NextRequest) {
  const origin = appOrigin(request.url);
  let saved: { state?: string; next?: string; scope?: string } = {};
  try { saved = JSON.parse(request.cookies.get(CT_COOKIE)?.value ?? "{}"); } catch { /* expired */ }
  const next = safeNext(saved.next ?? "/chart");
  const back = (result: string) => {
    const res = NextResponse.redirect(`${origin}${next}${next.includes("?") ? "&" : "?"}broker=${result}`);
    res.cookies.delete(CT_COOKIE);
    return res;
  };
  const user = await getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=${encodeURIComponent(next)}`);
  const cfg = ctraderConfig();
  if (!cfg) return back("not-configured");
  const q = request.nextUrl.searchParams;
  if (q.get("error")) return back("cancelled");
  const code = q.get("code");
  const state = q.get("state");
  // cTrader may not echo the state; when it does, it must match.
  if (!code || !saved.state || (state != null && !safeEqual(state, saved.state))) return back("expired");
  try {
    const t = await ctTokens({ grant_type: "authorization_code", code, redirect_uri: ctRedirectUri(origin), client_id: cfg.clientId, client_secret: cfg.clientSecret });
    const accounts = await ctAccounts(t.accessToken);
    if (!accounts.length) return back("no-accounts");
    await saveConnection(user.id, t, accounts, saved.scope === "trading" ? "trading" : "accounts");
    return back("connected");
  } catch (e) {
    console.error("ctrader connect", e);
    return back("failed");
  }
}

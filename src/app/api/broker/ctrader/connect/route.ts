import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { appOrigin } from "@/lib/google";
import { ctAuthorizeUrl, ctRedirectUri, ctraderConfig } from "@/lib/ctrader";
import { newToken, safeNext } from "@/lib/session-token";

const CT_COOKIE = "pl_ct_oauth";

/** "Connect cTrader": remember a state, then send the browser to cTrader to grant access (?scope=trading to allow orders). */
export async function GET(request: NextRequest) {
  const origin = appOrigin(request.url);
  const next = safeNext(request.nextUrl.searchParams.get("next") ?? "/chart");
  const user = await getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=${encodeURIComponent(next)}`);
  const cfg = ctraderConfig();
  if (!cfg) return NextResponse.redirect(`${origin}${next}${next.includes("?") ? "&" : "?"}broker=not-configured`);
  const state = newToken(16);
  const scope = request.nextUrl.searchParams.get("scope") === "trading" ? "trading" : "accounts";
  const res = NextResponse.redirect(ctAuthorizeUrl(cfg.clientId, ctRedirectUri(origin), state, scope));
  res.cookies.set(CT_COOKIE, JSON.stringify({ state, next, scope }), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 15 * 60 });
  return res;
}

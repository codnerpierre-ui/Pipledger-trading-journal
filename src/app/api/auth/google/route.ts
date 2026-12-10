import { NextResponse, type NextRequest } from "next/server";
import { appOrigin, authorizeUrl, googleConfig, redirectUri } from "@/lib/google";
import { OAUTH_COOKIE, newToken, pkceChallenge, safeNext } from "@/lib/session-token";

/** Start "Continue with Google": remember state + PKCE verifier, then send the browser to Google. */
export async function GET(request: NextRequest) {
  const origin = appOrigin(request.url);
  const config = googleConfig();
  if (!config) return NextResponse.redirect(`${origin}/login?error=not-configured`);

  const state = newToken(16);
  const verifier = newToken(48);
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const res = NextResponse.redirect(
    authorizeUrl({ clientId: config.clientId, redirectUri: redirectUri(origin), state, codeChallenge: pkceChallenge(verifier) }),
  );
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ state, verifier, next }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });
  return res;
}

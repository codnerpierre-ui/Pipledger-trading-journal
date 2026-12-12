import { NextResponse, type NextRequest } from "next/server";
import { startTrial } from "@/lib/trial";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { appOrigin, exchangeCode, fetchProfile, googleConfig, redirectUri, type GoogleProfile } from "@/lib/google";
import { OAUTH_COOKIE, SESSION_COOKIE, safeEqual, safeNext } from "@/lib/session-token";

/** Google sends the browser back here with ?code&state. Sign the user in (creating them on first visit). */
export async function GET(request: NextRequest) {
  const origin = appOrigin(request.url);
  const fail = (error: string) => {
    const res = NextResponse.redirect(`${origin}/login?error=${error}`);
    res.cookies.delete(OAUTH_COOKIE);
    return res;
  };

  const config = googleConfig();
  if (!config) return fail("not-configured");
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return fail("cancelled");

  let saved: { state?: string; verifier?: string; next?: string } = {};
  try {
    saved = JSON.parse(request.cookies.get(OAUTH_COOKIE)?.value ?? "{}");
  } catch {
    return fail("expired");
  }
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || !saved.state || !saved.verifier || !safeEqual(state, saved.state)) return fail("expired");

  let profile: GoogleProfile;
  try {
    const accessToken = await exchangeCode({ ...config, code, codeVerifier: saved.verifier, redirectUri: redirectUri(origin) });
    profile = await fetchProfile(accessToken);
  } catch (e) {
    console.error(e);
    return fail("google");
  }
  if (!profile.email_verified) return fail("unverified");

  const userId = await upsertUser(profile);
  const session = await createSession(userId);
  const res = NextResponse.redirect(`${origin}${safeNext(saved.next)}`);
  res.cookies.set(SESSION_COOKIE, session.token, session.options);
  res.cookies.delete(OAUTH_COOKIE);
  return res;
}

async function upsertUser(p: GoogleProfile): Promise<string> {
  const existing =
    (await db.user.findUnique({ where: { googleId: p.sub } })) ?? (await db.user.findUnique({ where: { email: p.email } }));
  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: { googleId: p.sub, email: p.email, name: p.name ?? existing.name, image: p.picture ?? existing.image },
    });
    return existing.id;
  }
  const firstUser = (await db.user.count()) === 0;
  const user = await db.user.create({ data: { googleId: p.sub, email: p.email, name: p.name, image: p.picture } });
  // Every new account starts with 7 days of Premium; after that it's on Free unless they buy.
  await startTrial(p.email).catch((e) => console.error("trial", e));
  // The first person to sign in owns the trades and accounts logged before sign-in existed.
  if (firstUser) {
    await db.trade.updateMany({ where: { userId: null }, data: { userId: user.id } });
    await db.account.updateMany({ where: { userId: null }, data: { userId: user.id } });
  }
  return user.id;
}

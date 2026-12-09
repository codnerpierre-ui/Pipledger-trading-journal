/**
 * Sign in with Google (OAuth 2.0 authorization code flow with PKCE), using
 * plain fetch so there is no auth library to keep in sync with Next.js.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export interface GoogleProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
}

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** Public base URL of the app. APP_URL wins; otherwise the request's own origin. */
export function appOrigin(requestUrl: string): string {
  const fromEnv = process.env.APP_URL?.replace(/\/+$/, "");
  return fromEnv || new URL(requestUrl).origin;
}

export const redirectUri = (origin: string) => `${origin}/api/auth/callback/google`;

export function authorizeUrl(opts: { clientId: string; redirectUri: string; state: string; codeChallenge: string }): string {
  const u = new URL(AUTH_URL);
  u.searchParams.set("client_id", opts.clientId);
  u.searchParams.set("redirect_uri", opts.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", opts.state);
  u.searchParams.set("code_challenge", opts.codeChallenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

export async function exchangeCode(opts: {
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      code: opts.code,
      code_verifier: opts.codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: opts.redirectUri,
    }),
    cache: "no-store",
  });
  const json = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(`Google token exchange failed: ${json.error_description ?? json.error ?? res.status}`);
  return json.access_token;
}

export async function fetchProfile(accessToken: string): Promise<GoogleProfile> {
  const res = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Google userinfo failed: ${res.status}`);
  const p = (await res.json()) as Partial<GoogleProfile>;
  if (!p.sub || !p.email) throw new Error("Google profile is missing an id or email");
  return { sub: p.sub, email: p.email.toLowerCase(), email_verified: p.email_verified === true, name: p.name, picture: p.picture };
}

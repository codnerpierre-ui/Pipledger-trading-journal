// Session tokens and OAuth helpers. Pure Node crypto, so they are easy to test.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "pl_session";
export const OAUTH_COOKIE = "pl_oauth";
export const SESSION_DAYS = 30;

/** A random, URL-safe token. */
export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Sessions are stored by the hash of their cookie token, so a database leak can't be replayed. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** PKCE S256 challenge for a code verifier. */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Only allow same-site relative paths as a post-login destination. */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

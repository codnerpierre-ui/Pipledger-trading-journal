// Web Push without a library: VAPID-signed requests with no payload.
// The service worker asks the server what happened when a push arrives.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";

export interface Vapid { publicKey: string; privateJwk: string }

const b64url = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");

/** A fresh P-256 key pair: the public key as the browser wants it (65 raw bytes, base64url). */
export function newVapid(): Vapid {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  return { publicKey: b64url(raw), privateJwk: JSON.stringify(privateKey.export({ format: "jwk" })) };
}

export function vapidPublicKeyObject(v: Vapid): KeyObject {
  return createPublicKey({ key: JSON.parse(v.privateJwk), format: "jwk" });
}

/** The Authorization header for a push service. */
export function vapidAuth(endpoint: string, v: Vapid, subject: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(Buffer.from(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: subject })));
  const key = createPrivateKey({ key: JSON.parse(v.privateJwk), format: "jwk" });
  const sig = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${v.publicKey}`;
}

/** Push service hosts browsers use; anything else is refused (no requests to arbitrary URLs). */
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    return /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Send an empty push. Returns the HTTP status (404/410 mean the subscription is gone). */
export async function sendPush(endpoint: string, v: Vapid, subject: string): Promise<number> {
  if (!isPushEndpoint(endpoint)) return 400;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: vapidAuth(endpoint, v, subject), TTL: "3600", Urgency: "high", "Content-Length": "0" },
    signal: AbortSignal.timeout(8000),
  });
  return res.status;
}

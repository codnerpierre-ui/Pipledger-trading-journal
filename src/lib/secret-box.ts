// Small authenticated encryption for secrets kept in the database (broker tokens).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const keyOf = (secret: string) => createHash("sha256").update(`pipledger-box:${secret}`).digest();

/** "v1.<iv>.<tag>.<data>" (base64url), sealed with AES-256-GCM under a key made from `secret`. */
export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** The plain text, or null if it was sealed with another secret or changed. */
export function open(box: string, secret: string): string | null {
  const [v, iv, tag, data] = box.split(".");
  if (v !== "v1" || !iv || !tag || data == null) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", keyOf(secret), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

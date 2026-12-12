import { createHash, createHmac, randomUUID } from "node:crypto";

/**
 * Screenshot files in an S3-compatible bucket (Cloudflare R2, Backblaze B2,
 * Neon object storage, AWS S3...). The database keeps only the file's key, so
 * it stays small however many screenshots traders add.
 *
 * Set these on the server to turn it on (without them, images stay in the database):
 *   S3_ENDPOINT           e.g. https://<account>.r2.cloudflarestorage.com
 *   S3_BUCKET             the private bucket's name
 *   S3_ACCESS_KEY_ID      an access key with read and write on that bucket
 *   S3_SECRET_ACCESS_KEY  its secret
 *   S3_REGION             optional, "auto" by default (R2); e.g. us-west-004 for B2
 *
 * Requests are signed with AWS Signature V4 as presigned URLs, so no SDK is needed.
 */

export interface StoreConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

export function storeConfig(env: Record<string, string | undefined> = process.env): StoreConfig | null {
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, "");
  const bucket = env.S3_BUCKET?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  const url = endpoint.startsWith("http") ? endpoint : `https://${endpoint}`;
  return { endpoint: url, bucket, accessKeyId, secretAccessKey, region: env.S3_REGION?.trim() || "auto" };
}

/** True when screenshots go to the bucket. */
export const storeEnabled = () => storeConfig() !== null;

/** RFC 3986 encoding, as Signature V4 wants it. */
function enc(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const hmac = (key: Buffer | string, s: string) => createHmac("sha256", key).update(s).digest();

function amzDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * Presign a request for any S3-style URL (path or virtual-host style).
 * Only the host header is signed, so the caller may add Content-Type etc.
 */
export function presignUrl(
  method: string,
  target: URL,
  creds: { accessKeyId: string; secretAccessKey: string; region: string },
  expiresSeconds: number,
  now: Date = new Date(),
): string {
  const stamp = amzDate(now);
  const day = stamp.slice(0, 8);
  const scope = `${day}/${creds.region}/s3/aws4_request`;
  const query: [string, string][] = [
    ...[...target.searchParams.entries()],
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${creds.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.round(expiresSeconds))))],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const canonicalQuery = query
    .map(([k, v]) => [enc(k), enc(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const path = target.pathname.split("/").map((seg) => enc(decodeURIComponent(seg))).join("/") || "/";
  const canonical = [method, path, canonicalQuery, `host:${target.host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${creds.secretAccessKey}`, day), creds.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return `${target.origin}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Path-style URL of an object in the configured bucket. */
function objectUrl(cfg: StoreConfig, key: string): URL {
  return new URL(`${cfg.endpoint}/${enc(cfg.bucket)}/${key.split("/").map(enc).join("/")}`);
}

function need(): StoreConfig {
  const cfg = storeConfig();
  if (!cfg) throw new Error("Object storage is not configured.");
  return cfg;
}

/** A fresh, unguessable key for a user's screenshot. */
export function newScreenshotKey(userId: string, mime: string): string {
  const ext = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : "webp";
  return `screenshots/${userId.replace(/[^a-zA-Z0-9_-]/g, "")}/${randomUUID()}.${ext}`;
}

/** Store bytes under a key. Throws if the bucket refuses. */
export async function putObject(key: string, bytes: Uint8Array, mime: string): Promise<void> {
  const cfg = need();
  const url = presignUrl("PUT", objectUrl(cfg, key), cfg, 300);
  const res = await fetch(url, {
    method: "PUT",
    body: Buffer.from(bytes),
    headers: { "Content-Type": mime, "Cache-Control": "private, max-age=31536000, immutable" },
  });
  if (!res.ok) {
    // The bucket's error code (e.g. SignatureDoesNotMatch, NoSuchBucket, InvalidAccessKeyId)
    // says what is wrong with the settings; it never contains the keys.
    const body = await res.text().catch(() => "");
    const code = /<Code>([^<]{1,80})<\/Code>/.exec(body)?.[1];
    throw new Error(`Storage upload failed (${res.status}${code ? ` ${code}` : ""}).`);
  }
}

/**
 * A short-lived link to read an object. The signing time is rounded to the hour,
 * so the same image keeps the same link for a while and the browser can cache it.
 */
export function readUrl(key: string, now: Date = new Date()): string {
  const cfg = need();
  const hour = new Date(Math.floor(now.getTime() / 3600_000) * 3600_000);
  return presignUrl("GET", objectUrl(cfg, key), cfg, 2 * 3600, hour);
}

/** Delete objects, best effort: a failure only leaves an unused file behind. */
export async function deleteObjects(keys: (string | null | undefined)[]): Promise<void> {
  const cfg = storeConfig();
  const list = keys.filter((k): k is string => !!k);
  if (!cfg || list.length === 0) return;
  for (let i = 0; i < list.length; i += 8) {
    await Promise.allSettled(
      list.slice(i, i + 8).map((k) => fetch(presignUrl("DELETE", objectUrl(cfg, k), cfg, 300), { method: "DELETE" })),
    );
  }
}

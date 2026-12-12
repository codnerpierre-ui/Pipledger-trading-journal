import { describe, expect, it } from "vitest";
import { newScreenshotKey, presignUrl, storeConfig } from "./object-store";

const creds = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  region: "us-east-1",
};

describe("presignUrl", () => {
  it("matches AWS's published presigned GET example", () => {
    const url = presignUrl("GET", new URL("https://examplebucket.s3.amazonaws.com/test.txt"), creds, 86400, new Date("2013-05-24T00:00:00Z"));
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("signs a different URL for another method", () => {
    const u = new URL("https://acc.r2.cloudflarestorage.com/bucket/screenshots/u1/a.webp");
    const now = new Date("2026-12-12T00:00:00Z");
    const get = presignUrl("GET", u, { ...creds, region: "auto" }, 3600, now);
    const put = presignUrl("PUT", u, { ...creds, region: "auto" }, 3600, now);
    expect(get).not.toBe(put);
    expect(get).toContain("/bucket/screenshots/u1/a.webp?");
    expect(get).toContain("%2Fauto%2Fs3%2F");
  });
});

describe("storeConfig", () => {
  it("is off until every setting is there", () => {
    expect(storeConfig({})).toBeNull();
    expect(storeConfig({ S3_ENDPOINT: "https://x", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k" })).toBeNull();
  });
  it("reads the settings, defaulting the region to auto", () => {
    const cfg = storeConfig({ S3_ENDPOINT: "x.r2.cloudflarestorage.com/", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" });
    expect(cfg).toEqual({ endpoint: "https://x.r2.cloudflarestorage.com", bucket: "b", accessKeyId: "k", secretAccessKey: "s", region: "auto" });
  });
});

describe("newScreenshotKey", () => {
  it("puts files under the user's folder with the right extension", () => {
    expect(/^screenshots\/user_1\/[0-9a-f-]{36}\.png$/.test(newScreenshotKey("user_1", "image/png"))).toBe(true);
    expect(/^screenshots\/x\/[0-9a-f-]{36}\.webp$/.test(newScreenshotKey("../x", "image/webp"))).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { MAX_SCREENSHOTS, captionLabel, imageInfo, parseScreenshotRefs, stageOf } from "./screenshots";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

describe("imageInfo", () => {
  it("reads PNG size from IHDR", () => {
    const png = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(1920), be32(1080), [8, 6, 0, 0, 0]);
    expect(imageInfo(png)).toEqual({ mime: "image/png", width: 1920, height: 1080 });
  });

  it("reads JPEG size from the first SOF segment after APP0", () => {
    const app0 = [0xff, 0xe0, 0x00, 0x10, ...Array(14).fill(0)];
    const sof = [0xff, 0xc0, 0x00, 0x11, 8, 0x04, 0x38, 0x07, 0x80, 3, ...Array(9).fill(0)];
    const jpg = bytes([0xff, 0xd8], app0, sof, [0xff, 0xd9]);
    expect(imageInfo(jpg)).toEqual({ mime: "image/jpeg", width: 1920, height: 1080 });
  });

  it("reads WebP VP8X, VP8L and VP8 sizes", () => {
    const vp8x = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8X", [10, 0, 0, 0], [0, 0, 0, 0], le24(1919), le24(1079));
    expect(imageInfo(vp8x)).toEqual({ mime: "image/webp", width: 1920, height: 1080 });

    const w = 1280 - 1, h = 720 - 1, bits = w | (h << 14);
    const vp8l = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8L", [0, 0, 0, 0], [0x2f], [bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255]);
    expect(imageInfo(vp8l)).toEqual({ mime: "image/webp", width: 1280, height: 720 });

    const vp8 = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8 ", [0, 0, 0, 0], [0, 0, 0], [0x9d, 0x01, 0x2a], le16(800), le16(600));
    expect(imageInfo(vp8)).toEqual({ mime: "image/webp", width: 800, height: 600 });
  });

  it("rejects anything that isn't a supported image", () => {
    expect(imageInfo(bytes("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(imageInfo(bytes("GIF89a", [1, 0, 1, 0]))).toBeNull();
    expect(imageInfo(bytes("%PDF-1.7"))).toBeNull();
    expect(imageInfo(new Uint8Array())).toBeNull();
  });
});

describe("parseScreenshotRefs", () => {
  it("keeps valid ids in order with known captions", () => {
    const raw = JSON.stringify([{ id: "cm1aaaaaaaaaa", caption: "before" }, { id: "cm1bbbbbbbbbb", caption: "nonsense" }]);
    expect(parseScreenshotRefs(raw)).toEqual([{ id: "cm1aaaaaaaaaa", caption: "before", stage: "open" }, { id: "cm1bbbbbbbbbb", caption: null, stage: "open" }]);
  });

  it("keeps the opening and closing parts, each capped", () => {
    const open = Array.from({ length: 8 }, (_, i) => ({ id: `cm1open${String(i).padStart(6, "0")}`, caption: "entry", stage: "open" }));
    const close = Array.from({ length: 3 }, (_, i) => ({ id: `cm1clos${String(i).padStart(6, "0")}`, caption: "exit", stage: "close" }));
    const out = parseScreenshotRefs(JSON.stringify([...open, ...close]));
    expect(out.filter((r) => r.stage === "open").length).toBe(MAX_SCREENSHOTS);
    expect(out.filter((r) => r.stage === "close").length).toBe(3);
    // older clients without a part: "after" and "exit" go to closing
    expect(parseScreenshotRefs(JSON.stringify([{ id: "cm1aaaaaaaaaa", caption: "after" }, { id: "cm1bbbbbbbbbb", caption: "htf", stage: "close" }])).map((r) => r.stage)).toEqual(["close", "close"]);
    expect(stageOf({ caption: "entry" })).toBe("open");
    expect(stageOf({ stage: "close", caption: "before" })).toBe("close");
  });

  it("drops bad ids and duplicates and caps the list", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `cm1shot${String(i).padStart(6, "0")}`, caption: "after" }));
    const raw = JSON.stringify([{ id: "../etc" }, { id: 42 }, null, many[0], many[0], ...many]);
    const out = parseScreenshotRefs(raw);
    expect(out.length).toBe(MAX_SCREENSHOTS);
    expect(out[0].id).toBe(many[0].id);
    expect(new Set(out.map((r) => r.id)).size).toBe(MAX_SCREENSHOTS);
  });

  it("returns nothing for missing or malformed input", () => {
    expect(parseScreenshotRefs(null)).toEqual([]);
    expect(parseScreenshotRefs("")).toEqual([]);
    expect(parseScreenshotRefs("{not json")).toEqual([]);
    expect(parseScreenshotRefs(JSON.stringify({ id: "cm1aaaaaaaaaa" }))).toEqual([]);
  });

  it("labels captions", () => {
    expect(captionLabel("after")).toBe("After exit");
    expect(captionLabel(null)).toBe("Screenshot");
  });
});

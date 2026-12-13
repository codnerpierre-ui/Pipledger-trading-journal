import { describe, expect, it } from "vitest";
import { open, seal } from "./secret-box";

describe("secret box", () => {
  it("seals and opens, and refuses another key or a changed box", () => {
    const box = seal("token-123", "k1");
    expect(box.startsWith("v1.")).toBe(true);
    expect(open(box, "k1")).toBe("token-123");
    expect(open(box, "k2")).toBe(null);
    expect(open(box.slice(0, -2) + "AA", "k1")).toBe(null);
    expect(open("nope", "k1")).toBe(null);
  });
});

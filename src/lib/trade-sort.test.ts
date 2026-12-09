import { describe, expect, it } from "vitest";
import { nextSortHref, orderBy, parseSort } from "./trade-sort";

describe("trade sort", () => {
  it("defaults to newest first and ignores junk", () => {
    expect(parseSort({})).toEqual({ sort: "openedAt", dir: "desc" });
    expect(parseSort({ sort: "password", dir: "sideways" })).toEqual({ sort: "openedAt", dir: "desc" });
    expect(parseSort({ sort: "pnl", dir: "asc" })).toEqual({ sort: "pnl", dir: "asc" });
  });
  it("puts open trades last when sorting by P&L", () => {
    expect(orderBy("pnl", "desc")).toEqual([{ pnl: { sort: "desc", nulls: "last" } }, { openedAt: "desc" }]);
  });
  it("toggles direction on the active column", () => {
    expect(nextSortHref({ sort: "pnl", dir: "desc" }, "pnl")).toBe("/trades?sort=pnl&dir=asc");
    expect(nextSortHref({ sort: "pnl", dir: "desc" }, "pair")).toBe("/trades?sort=pair&dir=asc");
  });
});

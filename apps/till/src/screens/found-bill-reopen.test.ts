import { describe, expect, it } from "vitest";
import type { LitElement } from "lit";
import { FoundBillReopen, type FoundBillReopenHost } from "./found-bill-reopen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

const zone = (closed: boolean) => ({ id: "zc", closed }) as FloorZone;
const table = { id: "t1" } as TableState;

function reopenWith(counterZone: () => string) {
  return new FoundBillReopen(
    { requestUpdate() {} } as unknown as LitElement,
    {
      counterZone,
    } as FoundBillReopenHost,
  );
}

describe("FoundBillReopen's view", () => {
  it("hands the window the same view while the floor, the counter and the refusal are unchanged", () => {
    const reopen = reopenWith(() => "zc");
    const tables = [table];
    const zones = [zone(false)];

    const first = reopen.view(tables, zones);

    expect(reopen.view(tables, zones)).toBe(first);
    expect(first).toEqual({ tables, zones, refusal: null, counter: { closed: false } });
  });

  it("draws a new view when the tables, the zones or the counter's zone change", () => {
    let counterZone = "zc";
    const reopen = reopenWith(() => counterZone);
    const tables = [table];
    const zones = [zone(false)];
    const first = reopen.view(tables, zones);

    const otherTables = reopen.view([table], zones);
    expect(otherTables).not.toBe(first);
    const closed = [zone(true)];
    const otherZones = reopen.view([table], closed);
    expect(otherZones).not.toBe(otherTables);
    expect(otherZones.counter).toEqual({ closed: true });

    counterZone = "";
    const noCounter = reopen.view([table], closed);
    expect(noCounter).not.toBe(otherZones);
    expect(noCounter.counter).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { drillReachesEdges } from "./drill-edge.js";

const invoice = { kind: "invoice" } as const;
const refund = { kind: "refund" } as const;
const off = { signingIn: false, deviceMode: false, historicalReceipt: null };

describe("which drill screens reach the window's edges", () => {
  it.each([
    "find-bill",
    "hours",
    "schedule",
    "hours-approval",
    "station",
    "expo",
    "reopened-bill-b1",
  ] as const)("%s does", (kind) => {
    expect(drillReachesEdges({ ...off, drill: { kind } })).toBe(true);
  });

  it("a sale's receipt opened again (historicalReceipt kind invoice) does", () => {
    expect(
      drillReachesEdges({ ...off, drill: { kind: "ticket" }, historicalReceipt: invoice }),
    ).toBe(true);
  });

  it("the Counter's after-sale receipt and a refund's acknowledgment do not", () => {
    expect(drillReachesEdges({ ...off, drill: { kind: "ticket" } })).toBe(false);
    expect(
      drillReachesEdges({ ...off, drill: { kind: "ticket" }, historicalReceipt: refund }),
    ).toBe(false);
  });

  it("a kitchen device's own station and pass do not", () => {
    for (const kind of ["station", "expo"] as const)
      expect(drillReachesEdges({ ...off, deviceMode: true, drill: { kind } })).toBe(false);
  });

  it("nothing does while someone signs in, or with no drill open", () => {
    expect(drillReachesEdges({ ...off, signingIn: true, drill: { kind: "find-bill" } })).toBe(
      false,
    );
    expect(drillReachesEdges({ ...off, drill: undefined })).toBe(false);
  });

  it("the table order is marked by its own element, not here", () => {
    expect(drillReachesEdges({ ...off, drill: { kind: "table-order" } })).toBe(false);
  });
});

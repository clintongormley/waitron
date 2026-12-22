import { describe, expect, it } from "vitest";
import { deviceId, nodeId, decimal } from "@waitron/shared";
import { requestCfg, paymentStaffId } from "./request-config.js";
import type { TradingContext } from "./trading-context.js";

describe("requestCfg", () => {
  it("runs the request as its session's device and keeps the rest of the configuration", () => {
    const cfg: TradingContext = {
      nodeId: nodeId("7a2b8c63-4d2c-4e3b-8c9f-2a3b4c5d6e7f"),
      locale: "es-ES",
      simplifiedInvoiceLimit: decimal("400"),
    };
    const device = deviceId("0f0e0d0c-0b0a-4908-8706-050403020100");
    expect(requestCfg(cfg, { deviceId: device })).toEqual({
      ...cfg,
      origin: { source: "device", deviceId: device },
    });
  });
});

it("never substitutes a staff member for the customer on a bill payment", () => {
  expect(paymentStaffId({ requestedBy: "cashier", source: "device", deviceId: "till" })).toBe(
    "cashier",
  );
  expect(() => paymentStaffId({ requestedBy: null, source: "customer", deviceId: null })).toThrow(
    expect.objectContaining({ code: "origin.invalid" }),
  );
});

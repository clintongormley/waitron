import { expect, it } from "vitest";
import { PAYMENTS_ALERTS } from "./index.js";

it("claims payment. incidents for the payments area under hardware.manage, linking failed booking settlements and held payments to Check card payments, and stuck card refunds to Give cash refunds holders, the unresolved ones linked there", () => {
  expect(PAYMENTS_ALERTS).toEqual({
    events: [
      { prefix: "payment.", area: "payments", permission: "hardware.manage" },
      {
        prefix: "payment.booking_settle_failed",
        area: "payments",
        permission: "hardware.manage",
        screen: "check-card-payments",
      },
      {
        prefix: "payment.reconcile_held",
        area: "payments",
        permission: "hardware.manage",
        screen: "check-card-payments",
      },
      { prefix: "payment.refund_", area: "payments", permission: "sale.refund" },
      { prefix: "payment.tender_refund_", area: "payments", permission: "sale.refund" },
      {
        prefix: "payment.refund_unresolved",
        area: "payments",
        permission: "sale.refund",
        screen: "check-card-payments",
      },
      {
        prefix: "payment.tender_refund_unresolved",
        area: "payments",
        permission: "sale.refund",
        screen: "check-card-payments",
      },
    ],
  });
});

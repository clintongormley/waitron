/** The payments area's claims on `payment.` incidents, for the dashboard alerts seat. */
export const PAYMENTS_ALERTS = {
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
} as const;

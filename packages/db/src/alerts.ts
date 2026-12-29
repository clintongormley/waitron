/** Core's claim on its own incident codes, for the dashboard. Written without the `ModuleAlerts`
 * type, because `@waitron/module` depends on this package. */
export const CORE_ALERTS = {
  events: [
    { prefix: "append_only.", area: "fiscal", permission: "fiscal.view" },
    { prefix: "chain.", area: "fiscal", permission: "fiscal.view" },
    { prefix: "clock.", area: "fiscal", permission: "fiscal.view" },
    { prefix: "invoice_correction.", area: "fiscal", permission: "fiscal.view" },
    {
      prefix: "handover.payment_difference",
      area: "bills",
      permission: "report.view",
      screen: "handover-intervals",
    },
    {
      prefix: "bill.collection_refunded_elsewhere",
      area: "bills",
      permission: "report.view",
      screen: "orders",
    },
    { prefix: "bill.refund_found", area: "bills", permission: "report.view", screen: "orders" },
    {
      prefix: "bill.returned_payment_conflict",
      area: "bills",
      permission: "report.view",
      screen: "orders",
    },
    {
      prefix: "bill.returned_refund_uncorrected",
      area: "bills",
      permission: "report.view",
      screen: "orders",
    },
    { prefix: "bill.corrected_twice", area: "bills", permission: "report.view", screen: "orders" },
    { prefix: "bill.excess_refund", area: "bills", permission: "report.view", screen: "orders" },
    {
      prefix: "bill.advance_used_twice",
      area: "bills",
      permission: "report.view",
      screen: "orders",
    },
    {
      prefix: "bill.advance_given_back",
      area: "bills",
      permission: "report.view",
      screen: "orders",
    },
    {
      prefix: "bill.closed_at_day_end",
      area: "bills",
      permission: "report.view",
      screen: "orders",
    },
    { prefix: "start.", area: "box", permission: "system.manage" },
    { prefix: "backup.", area: "backup", permission: "system.manage", screen: "backup" },
  ],
} as const;

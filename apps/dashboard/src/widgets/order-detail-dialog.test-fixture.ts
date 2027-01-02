export function paidOrder(entry = "reader") {
  const at = "2026-09-30T12:00:00Z";

  const detail = {
    row: { kind: "bill", id: "bill-1", status: "paid", tables: ["Table 5"], at, orderNumber: 12 },
    timeZone: "UTC",
    guest: {},
    lines: [],
    invoices: [],
    reprints: [],
    discounts: [],
    takenOffByBox: [],
    party: null,
    departure: null,
    tenders: [],
    payments: [],
  };
  const balance = {
    revision: 7,
    billNumber: 2,
    total: "30.00",
    received: "35.00",
    overpaid: "5.00",
    tips: "0.00",
    reserved: "0.00",
    outstanding: "0.00",
    payments: [
      {
        id: "p",
        method: "card",
        entry,
        state: "received",
        applied: "35.00",
        tip: "0.00",
        createdAt: at,
        receivedAt: at,
        refunds: [],
      },
    ],
    refundDestinations: {
      overpaid: [{ method: "card", paymentId: "p", available: true, maximum: "35.00" }],
    },
  };
  return { detail, balance };
}

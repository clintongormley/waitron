import { decimal } from "@waitron/shared";
import type { EscSetting } from "@waitron/printing";
import { formatCategorySalesPage, type CategorySalesPageInput } from "../category-sales-page.js";
import { formatTenderRefundAcknowledgment } from "../tender-refund-receipt.js";
import {
  formatMovedSlip,
  formatPartyNameChangeSlip,
  formatKitchenNoteChangeSlip,
} from "../kitchen-ticket.js";
import { formatOrderNumberSlip } from "../order-number-slip.js";
import { formatPaymentSlip } from "../payment-slip.js";
export const payment = {
  issuer: { venueName: "The long name of the restaurant by the sea", nif: "B12345678" },
  paidAt: "2026-09-12T12:32:00.000Z",
  offsetMinutes: 120,
  orderLabel: "Terrace",
  orderNumber: 41,
  amount: "12.30",
  tip: "0.50",
  charged: "12.80",
  cash: null,
  card: null,
  method: "card",
  reference: "R417",
  invoiceLocale: "es-ES",
} as const;

const gross = decimal("12.10"),
  net = decimal("11.00");
const salesPage: Omit<CategorySalesPageInput, "printer"> = {
  from: "2026-09-10",
  to: "2026-09-12",
  extrasIntoDish: true,
  locale: "en-GB",
  report: {
    mode: "current",
    gross,
    net,
    grossComplete: true,
    linesWithoutGross: 0,
    tree: [
      {
        kind: "category",
        id: "a",
        name: "House specials",
        gross,
        net,
        depth: 0,
        direct: { gross, net, lines: 1 },
        children: [],
      },
    ],
  },
};
const refund = {
  parent: "sale",
  invoiceNumber: "A/1234",
  method: "cash",
  printQueued: false,
  issuer: payment.issuer,
  customerName: null,
  last4: null,
  refund: {
    id: "cad29ac6-b863-4efb-8539-f4cbcbfa2341",
    saleId: "s",
    tenderId: "t",
    state: "completed",
    createdAt: payment.paidAt,
    completedAt: payment.paidAt,
    appliedAmount: "3.00",
    tipAmount: "0.30",
  },
} as const;

const timeZone = "Atlantic/Canary";
const kitchen = { locale: "en-GB", at: payment.paidAt };
const items = [{ name: "Grilled peppers with smoked sea salt", qty: 2 }];
const moved = {
  ...kitchen,
  stationName: "Grill",
  fromNumber: "41",
  fromText: "Terrace",
  toText: "Table 4",
  items,
  held: [],
};
const renamed = {
  ...kitchen,
  stationNames: ["Grill"],
  tableLabel: "Table 4",
  orderNumbers: ["41"],
  before: "Lee",
  after: "Sam",
};
const note = {
  ...kitchen,
  stations: [{ stationName: "Grill", items }],
  tableLabel: "Table 4",
  orderNumber: "41",
  orderNoteChange: { before: "Together", after: "Bring starters first" },
};
const collection = { orderNumber: 41, language: "es-ES" };

export const rollSamples = [
  {
    kind: "payment_slip",
    builder: "payment_slip",
    input: payment,
    render: (printer: EscSetting) => formatPaymentSlip({ ...payment, printer }),
  },
  {
    kind: "report",
    builder: "category_sales",
    input: salesPage,
    render: (printer: EscSetting) => formatCategorySalesPage({ ...salesPage, printer }),
  },
  {
    kind: null,
    builder: "tender_refund",
    language: "en-GB",
    input: refund,
    render: (printer: EscSetting) => formatTenderRefundAcknowledgment(refund, "en-GB", printer),
  },
  {
    kind: "kitchen_notice",
    builder: "moved_slip",
    timeZone,
    input: moved,
    render: (printer: EscSetting) => formatMovedSlip(moved, printer, timeZone),
  },
  {
    kind: "kitchen_notice",
    builder: "party_name",
    timeZone,
    input: renamed,
    render: (printer: EscSetting) => formatPartyNameChangeSlip(renamed, printer, timeZone),
  },
  {
    kind: "kitchen_notice",
    builder: "kitchen_note",
    timeZone,
    input: note,
    render: (printer: EscSetting) => formatKitchenNoteChangeSlip(note, printer, timeZone),
  },
  {
    kind: "collection_ticket",
    builder: "collection_ticket",
    input: collection,
    render: (printer: EscSetting) => formatOrderNumberSlip(collection, printer),
  },
] as const;

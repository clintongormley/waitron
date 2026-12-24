import type { HardwareUnit } from "@waitron/shared";
import type { CorrectionReceiptPrint } from "./give-back-types.js";
import type { BillEditExpected } from "./order-types.js";

/** One dish on the Close without paying screen, as `apps/server/src/close-without-paying.ts`'s
 * `CloseDish` answers it. */
export interface CloseDish {
  lineId: string | null;
  name: string;
  quantity: string;
  unitName?: Record<string, string>;
  hardwareUnit?: HardwareUnit;
  /** Null for a dish saved and not sent: it was never priced on the bill. */
  amount: string | null;
  /** An unserved dish that comes off service only, its charge staying on the bill. */
  chargeKept: boolean;
}

export interface CloseGroup {
  total: string;
  dishes: CloseDish[];
}

export type CloseRight = "sale.void" | "sale.rectify";
export type CloseRefusal =
  "bill.served_dishes_paid" | "bill.receipt_not_reducible" | "bill.payments_received";

/** `GET /api/bills/:id/close-without-paying`: what the screen shows, written by the box. */
export interface CloseWithoutPayingView {
  ending: "unpaid" | "cancel";
  receipt: { number: string; issuedAt: string; printedAt: string | null } | null;
  served: CloseGroup;
  sent: CloseGroup & { cancelSlip: boolean };
  held: CloseGroup & { cancelSlip: boolean };
  payments: { method: string; amount: string }[];
  paid: string;
  tips: string;
  /** Below zero when more was paid than the served dishes cost. */
  unpaid: string;
  correctedReceiptPrints: boolean;
  /** The rights closing needs that the person lacks. */
  needs: CloseRight[];
  refusal: { code: CloseRefusal } | null;
  shown: string;
}

/** The party's revision for a bill at a table, the bill's own for one with none. */
export type CloseWithoutPayingRequest = {
  submissionId: string;
  ending: "unpaid" | "cancel";
  shown: string;
  expectedEdits: BillEditExpected[];
  override?: { personId: string; pin: string };
} & ({ expectedPartyRevision: number } | { expectedRevision: number });

export interface CloseWithoutPayingResult {
  state: "open" | "closed";
  departures: {
    id: string;
    workingOrderId: string;
    saleId: string;
    invoiceNumber: string;
    amount: string;
  }[];
  /** Only when a receipt this filed neither printed nor went by email. */
  receiptPrint?: CorrectionReceiptPrint;
}

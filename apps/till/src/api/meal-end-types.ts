import type { HardwareUnit } from "@waitron/shared";
import type { InvoiceFallback } from "./invoice-delivery-api.js";
import type { BillEditExpected } from "./order-types.js";
import type { ShownInvoice } from "./payments-api.js";

/** `POST /api/parties/:id/end-meal`: Print the bill, issuing one bill's ticket before payment.
 * `printAnyway` absent means false: dishes not yet served refuse `meal_end.unserved_dishes`. */
export interface EndMealRequest {
  billId: string;
  expectedPartyRevision: number;
  expectedEdits: BillEditExpected[];
  submissionId: string;
  printAnyway?: boolean;
  shownInvoice: ShownInvoice;
}
/** A dish `meal_end.unserved_dishes` lists: `released` says the kitchen has it, so it can be
 * marked served. */
export interface MealEndUnservedDish {
  lineId: string;
  dishName: string;
  quantity: string;
  unitName?: Record<string, string>;
  hardwareUnit?: HardwareUnit;
  released: boolean;
}
/** The bill's ticket, for its whole total, and what it still owes. */
export interface EndedMeal {
  revision: number;
  workingOrderId: string;
  saleId: string;
  invoiceNumber: string;
  total: string;
  owed: string;
  fallback?: InvoiceFallback;
}

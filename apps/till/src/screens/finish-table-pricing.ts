import type { TillApi } from "../api/client.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import { refundableOf, refundOffered } from "../state/bill-payment.js";
import type { UnservedDish } from "../api/finish-table-types.js";
import type { FinishingTable } from "../state/bill-windows.js";
import type { PartyBill } from "../api/floor-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { ItemCancellation } from "./item-cancellation.js";
import { stillToPay } from "../state/bill-state.js";
import {
  cancelRefundShare,
  compareDecimal,
  decimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
/** {@link stillToPay}, or a closed bill a refund left owing: Finish table refuses over either. */
export function finishWaitsOn(bill: PartyBill): boolean {
  return (
    stillToPay(bill) ||
    (bill.status === "settled" &&
      !bill.leftUnpaid &&
      compareDecimal(decimal(bill.outstanding), decimal("0")) > 0)
  );
}

export function menuPricing({ composition, partyRevision, dishes, menuBills }: FinishingTable) {
  if (!menuBills?.length) return undefined;
  return async (order: string[]) => {
    const prices: Record<string, string | null> = {};
    const expectedRefunds: { billId: string; overpaid: string }[] = [];
    for (const billId of menuBills) {
      const rows = dishes.filter((dish) => dish.billId === billId);
      const selected = order.flatMap((id) => rows.filter((row) => row.lineId === id));
      const quote = await composition.api.previewFinish(composition.partyId, {
        expectedPartyRevision: partyRevision,
        expectedEdits: composition.expectedEdits,
        billId,
        expectedBillRevision: rows[0]!.billRevision,
        selected: selected.map(({ lineId, quantity }) => ({ lineId, quantity })),
      });
      Object.assign(prices, quote.prices);
      if (selected.length) expectedRefunds.push({ billId, overpaid: quote.overpaid });
    }
    return { prices, expectedRefunds };
  };
}

/** What this device may give back of the sale's payments and of its bill's payments on account,
 * which the sale's own list leaves out. `atTill`: some can go back, but none from this device. */
export async function refundBudget(
  host: {
    readonly itemCancellation: Pick<
      ItemCancellation,
      "cancellationTenders" | "cancellationPaymentAvailable"
    >;
    refundMethodAllowed(row: RefundableTender): boolean;
  },
  api: TillApi,
  consent: CancellationRead,
  signal: AbortSignal,
): Promise<{ budget: Decimal; atTill: boolean }> {
  const [payments, { payments: paid, status }] = await Promise.all([
    host.itemCancellation.cancellationTenders(api, consent, signal),
    api.getBillBalance(consent.billId, { signal }),
  ]);
  const onAccount = paid.flatMap((payment) =>
    payment.hasTicket &&
    payment.method !== "booking_advance" &&
    refundOffered(payment, status, { closed: true })
      ? [
          {
            tenderId: payment.id,
            method: payment.method,
            manual: payment.entry === "manual",
            last4: null,
            appliedRemaining: refundableOf(payment).applied,
            tipRemaining: refundableOf(payment).tip,
            pendingRefundId: null,
          },
        ]
      : [],
  );
  const available = [...payments, ...onAccount].filter((row) =>
    host.itemCancellation.cancellationPaymentAvailable(row),
  );
  const eligible = available.filter((row) => host.refundMethodAllowed(row));
  return {
    budget: sumDecimals(eligible.map((row) => decimal(row.appliedRemaining))),
    atTill: available.length > 0 && eligible.length === 0,
  };
}

/** What taking `dish` off gives back, at most the `budget` left of its sale's payments. */
export function dishRefund(
  { refundValue, context }: CancellationRead,
  dish: UnservedDish,
  budget: Decimal,
): Decimal {
  const value = refundValue!;
  if (compareDecimal(decimal(value.quantity), decimal("0")) <= 0) return decimal("0");
  const { cancelledQuantity } = context.components.find((row) => row.lineId === dish.lineId)!;
  const gross = cancelRefundShare(value, cancelledQuantity, dish.quantity);
  return compareDecimal(gross, budget) < 0 ? gross : budget;
}

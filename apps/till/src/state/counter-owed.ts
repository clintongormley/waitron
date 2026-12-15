import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillBalance, Tender } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { reservedOf } from "./bill-state.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

export type OwedReader = (orderId: string) => Promise<BillBalance>;

/** What a press of Cash or the hand-keyed card may take: what is still owed, or why it opens
 * nothing. */
export type Owed =
  | { amount: Decimal }
  | { refusal: "tender.owed_read_failed" | "tender.nothing_owed" | "sale.payment_in_flight" };

/** Cash and the hand-keyed card read what is owed only to collect a placed order with a total,
 * outside prepay and the Pay window; checked at the press and again at the answer. */
export function readsOwed(form: {
  readOwed?: OwedReader;
  mode: string;
  stage: string;
  paymentWindow: boolean;
  store: { total: Decimal };
}): boolean {
  return (
    form.readOwed !== undefined &&
    form.mode !== "prepay" &&
    form.stage === "collect" &&
    !form.paymentWindow &&
    compareDecimal(form.store.total, decimal("0")) > 0
  );
}

export function amountOf(owed: Owed | undefined): Decimal | undefined {
  return owed !== undefined && "amount" in owed ? owed.amount : undefined;
}

/** A read with no answer within a request's time limit counts as failed. */
export function owedReader(api: Pick<TillApi, "getBillBalance">): OwedReader {
  return async (orderId) => {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      return await api.getBillBalance(orderId, { signal: limit.signal });
    } finally {
      limit.done();
    }
  };
}

/** Only a placed bill owing more than zero, with no card payment in progress, opens a tender. The
 * client refuses a payment while one is pending, so the form does not invite one. */
export function owedOf(balance: BillBalance): Owed {
  if (reservedOf(balance) !== null || balance.payments.some((p) => p.state === "pending"))
    return { refusal: "sale.payment_in_flight" };
  const outstanding = decimal(balance.outstanding);
  return balance.status === "placed" && compareDecimal(outstanding, decimal("0")) > 0
    ? { amount: outstanding }
    : { refusal: "tender.nothing_owed" };
}

/** Never rejects: a failed read, or an answer the till cannot read, is a refusal. */
export function owedFrom(read: OwedReader, orderId: string): Promise<Owed> {
  return read(orderId)
    .then(owedOf)
    .catch(() => ({ refusal: "tender.owed_read_failed" as const }));
}

/** What is said of a payment not recorded because the bill owes another amount. */
export function owedChangedWords(tender: Pick<Tender, "method">): StringKey {
  return tender.method === "card" ? "tender.owed_changed_manual_card" : "tender.owed_changed";
}

/** The bill owes another amount than when the payment was pressed. */
export function owedChangedRefusal(error: unknown, tender: Tender): StringKey | undefined {
  if ((error as { code?: unknown } | undefined)?.code !== "bill.allocation_changed")
    return undefined;
  return owedChangedWords(tender);
}

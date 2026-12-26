import { cashFrom, readRefundDrawer } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { RefundRight } from "../state/bill-state.js";
import { centsToDecimal, stringToCents } from "@waitron/shared";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import {
  refundSubmissionFor,
  type RefundAsk,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function cashPayoutRefusal(code: string): string | undefined {
  return code === "drawer.no_printer" ? t("refund_payout.no_drawer") : undefined;
}

export function refundText(amount: string) {
  return fill(t("give_back.submit"), { amount });
}

export function missingRefundRight(
  rights: (RefundRight | undefined)[],
  permissions: readonly string[],
) {
  return (["sale.refund", "payment.take"] as const).find(
    (right) => rights.includes(right) && !permissions.includes(right),
  );
}

/** Cash, then a guest's cards, then a booking's payments: the guests' own money goes back first. */
const PAYOUT_ORDER = { cash: 0, card: 1, booking_advance: 2 };

export function payoutParts(
  payments: BillPaymentView[],
  offer: RefundDestination,
  amount = offer.maximum,
  order: "cash-first" | "as-offered" = "cash-first",
) {
  const shares = offer.shares ?? [{ paymentId: offer.paymentId!, amount: offer.maximum }];
  let left = stringToCents(amount);
  const parts = shares.map((share) => ({
    payment: payments.find((p) => p.id === share.paymentId)!,
    amount: share.amount,
  }));
  if (order === "cash-first")
    parts.sort((a, b) => PAYOUT_ORDER[a.payment.method] - PAYOUT_ORDER[b.payment.method]);
  return parts.flatMap(({ payment, amount }) => {
    const cents = Math.min(left, stringToCents(amount));
    left -= cents;
    return cents ? [{ payment, amount: centsToDecimal(cents) }] : [];
  });
}

// Returning from the loop on refusal or uncertainty leaves that payment first for a retry.
export function* refundSubmissions<T extends { paymentId: string }>(
  bill: string,
  parts: T[],
  ask: (part: T) => RefundAsk,
  previous: RefundSubmission | null,
) {
  while (parts.length) {
    const part = parts[0]!;
    yield { part, submission: refundSubmissionFor(bill, part.paymentId, ask(part), previous) };
    parts.shift();
    previous = null;
  }
}

export type DrawerRead = Pick<TillApi, "refundDrawers">;

export class RefundDrawer {
  private drawers: Awaited<ReturnType<DrawerRead["refundDrawers"]>> | undefined = null;
  private read?: AbortController;
  private unavailable = false;
  private failed = false;
  private value = "";

  constructor(private update: () => void) {}

  async load(api?: DrawerRead, unavailable = false) {
    this.read?.abort();
    this.value = "";
    this.failed = false;
    this.unavailable = unavailable;
    this.drawers = api ? undefined : null;
    if (!api) return;
    const read = (this.read = new AbortController());
    try {
      const drawers = await api.refundDrawers({ signal: read.signal });
      if (read.signal.aborted) return;
      this.drawers = drawers;
      if (drawers && !unavailable) this.value = readRefundDrawer(drawers) ?? "";
    } catch {
      if (read.signal.aborted) return;
      this.failed = true;
    }
    this.update();
  }

  get request() {
    return this.value ? { drawer: this.value } : {};
  }

  get error() {
    return this.failed ? t("first_read.failed") : "";
  }

  valid(api?: DrawerRead) {
    if (this.failed) void this.load(api, this.unavailable);
    return this.drawers === null || !!this.value;
  }

  field(busy: boolean, attempted: boolean) {
    if (!this.drawers) return undefined;
    return cashFrom({
      locale: currentLocale(),
      drawers: this.drawers,
      value: this.value,
      busy,
      attempted: attempted || this.unavailable,
      unavailable: this.unavailable,
      choose: (value) => {
        this.value = value;
        this.unavailable = false;
        this.update();
      },
    });
  }
}

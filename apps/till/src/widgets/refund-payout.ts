import { html, type LitElement } from "lit";
import { cashFrom, readRefundDrawer } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { RefundRight } from "../state/bill-state.js";
import {
  centsToDecimal,
  compareDecimal,
  decimal,
  formatMoney,
  isZeroDecimal,
  MONEY_SCALE,
  stringToCents,
  toScale,
} from "@waitron/shared";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import {
  refundSubmissionFor,
  typedAmount,
  type RefundAsk,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function cashPayoutRefusal(code: string): string | undefined {
  return code === "drawer.no_printer" ? t("refund_payout.no_drawer") : undefined;
}

/** Whether the box refuses this device cash for money that was not paid in cash: it has no drawer,
 * and its profile may not take the money from another. */
export const withoutDrawer = (
  equipment: Pick<DeviceEquipment, "drawerPrinterId"> | null | undefined,
  capabilities: readonly string[],
): boolean => equipment?.drawerPrinterId === null && !capabilities.includes("open-cash-drawer");

export function refundText(amount: string, method?: RefundDestination["method"]) {
  const key = method === "outside_waitron" ? "bill_refund.record_outside" : "give_back.submit";
  return fill(t(key), { amount });
}

/** What stays to refund, its room kept while that is nothing, so this line never moves the keys. */
export function leftToRefund(left: string | null) {
  const some = left !== null && !isZeroDecimal(decimal(left));
  const amount = formatMoney(left ?? "0", currentLocale());
  return html`<p slot="above" class="muted" data-left-room ?data-left=${some}>
    ${some ? fill(t("give_back.uw_left"), { amount }) : "\u00a0"}
  </p>`;
}

export function missingRefundRight(
  rights: (RefundRight | undefined)[],
  permissions: readonly string[],
) {
  return (["sale.refund", "payment.take"] as const).find(
    (right) => rights.includes(right) && !permissions.includes(right),
  );
}

/** What a refund's amount field holds, at the money scale, or null when it is not above zero and up
 * to `most`. */
export function refundAmount(text: string, most: string): string | null {
  const typed = typedAmount(text);
  if (typed === null) return null;
  const amount = decimal(typed);
  if (compareDecimal(amount, decimal("0")) <= 0 || compareDecimal(amount, decimal(most)) > 0)
    return null;
  return toScale(amount, MONEY_SCALE);
}

export function refundAmountInvalid(most: string): string {
  return fill(t("bill_refund.amount_invalid"), { amount: formatMoney(most, currentLocale()) });
}

/** Cash, then a guest's cards, then a booking's payments: the guests' own money goes back first. */
const PAYOUT_ORDER = { cash: 0, card: 1, booking_advance: 2 };

export function payoutParts<P extends Pick<BillPaymentView, "id" | "method">>(
  payments: readonly P[],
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

  constructor(
    private host: LitElement,
    private changed?: () => void,
  ) {}

  get loading() {
    return this.drawers === undefined && !this.failed;
  }

  attempted = false;
  /** The cash given back never entered a drawer or a float, so nothing is asked of where it comes
   * from. */
  uncounted = false;

  /** Cash the box is told comes from no drawer, without asking staff. */
  get #undrawn() {
    return !!this.drawers && (this.uncounted || !this.drawers.length);
  }

  get #unchosen() {
    return !!this.drawers && !this.value && !this.#undrawn;
  }

  blocked(attempted = this.attempted) {
    return this.loading || (this.#unchosen && (attempted || this.unavailable));
  }

  private focus() {
    const host = this.host;
    void host.updateComplete.then(() => {
      const field = host.shadowRoot?.querySelector<HTMLElement>("wt-combobox[name=drawer]");
      field?.focus();
      field?.scrollIntoView({ block: "nearest" });
    });
  }

  async load(api?: DrawerRead, unavailable = false) {
    this.read?.abort();
    this.attempted = false;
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
      if (drawers && !unavailable)
        this.value = drawers.length === 1 ? drawers[0]!.id : (readRefundDrawer(drawers) ?? "");
    } catch {
      if (read.signal.aborted) return;
      this.failed = true;
    }
    this.host.requestUpdate();
    if (unavailable && this.drawers) this.focus();
  }

  get request() {
    const drawer = this.#undrawn ? "none" : this.value;
    return drawer ? { drawer } : {};
  }

  get error() {
    if (this.failed) return t("first_read.failed");
    return this.unavailable && !this.loading && !this.drawers?.length
      ? t("give_back.drawer_unavailable")
      : "";
  }

  valid(api?: DrawerRead) {
    if (this.failed) void this.load(api, this.unavailable);
    if (this.#unchosen) {
      this.attempted = true;
      this.host.requestUpdate();
      this.focus();
    }
    return this.drawers !== undefined && !this.#unchosen;
  }

  field(busy: boolean, attempted = this.attempted) {
    if (this.drawers === null || this.#undrawn) return undefined;
    if (!this.drawers) return html``;
    return cashFrom({
      locale: currentLocale(),
      drawers: this.drawers,
      value: this.value,
      busy,
      attempted: attempted || this.unavailable,
      unavailable: this.unavailable,
      drawersOnly: true,
      choose: (value) => {
        this.value = value;
        this.unavailable = false;
        this.changed?.();
        this.host.requestUpdate();
      },
    });
  }
}

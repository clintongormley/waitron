import { css, html, nothing, type LitElement, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import {
  MONEY_SCALE,
  addDecimal,
  compareDecimal,
  decimal,
  formatAbsoluteDate,
  formatMoney,
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import { formMessage, formMessageStyles, wayLinesStyles } from "@waitron/ui";
import type { BillBalance, BookingKeep, WaitingBookingPayment } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { mayHaveSaved, refusalOf } from "../state/bill-payment.js";
import { BookingDifferenceRefund } from "./booking-difference-refund.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { quietPay } from "./quiet-pay.js";
import { cashPayoutRefusal, type DrawerRead } from "./refund-payout.js";
import "./supervisor-override-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import type { StaffMember } from "../api/device-session-api.js";

/** `keep` is sent once a take-off is refused as more than the bill still owes. */
export type TakeOff = (advanceSaleId: string, keep?: BookingKeep) => Promise<void>;

/** What keeping or refunding the difference needs from the app: who may sign in for a right,
 * whether a saved round keeps the bill open after it, a fresh read of the bill's balance, and the
 * drawers cash may come from. */
export interface KeepContext {
  drawerApi?: DrawerRead;
  noDrawer?: boolean;
  approvers: (right: "sale.rectify" | "sale.refund") => Promise<StaffMember[]>;
  unsentRound: boolean;
  /** What that round adds to the bill; absent while its price is not known. */
  unsentAdds?: string | undefined;
  reread: () => Promise<BillBalance | undefined>;
}

const NBSP = " ";
const money = (amount: string): string => formatMoney(amount, currentLocale());

/** "Full invoice F/3 · Acme SL", the payer's name kept on one line. */
function paymentName(payment: WaitingBookingPayment): string {
  const kind = t(payment.kind === "full" ? "bill_pay.kind_full" : "bill_pay.kind_ticket");
  return `${kind} ${payment.invoiceNumber} · ${payment.payer.replaceAll(" ", NBSP)}`;
}

function bookingLine(payment: WaitingBookingPayment): string {
  const guests =
    payment.partySize === 1
      ? t("bill_pay.booking_guest_one")
      : fill(t("bill_pay.booking_guests"), {
          n: new Intl.NumberFormat(currentLocale()).format(payment.partySize),
        });
  return fill(t("bill_pay.booking_for"), {
    date: formatAbsoluteDate(payment.bookingDate, currentLocale()),
    guests,
  });
}

const leftOf = (payment: WaitingBookingPayment, balance: BillBalance | null): string =>
  balance?.bookingPaymentsWaiting?.find(({ saleId }) => saleId === payment.saleId)?.left ??
  payment.left;

/** What the payment holds over what the bill still owes: Keep leaves it off the bill, Refund the
 * difference gives it back. */
function keptOver(payment: WaitingBookingPayment, balance: BillBalance | null): string {
  const owed = decimal(balance?.outstanding ?? "0.00");
  const over = subtractDecimal(decimal(leftOf(payment, balance)), owed);
  return toScale(compareDecimal(over, decimal("0")) > 0 ? over : decimal("0"), MONEY_SCALE);
}

/** What the bill's own invoice will come to: the money received on it, less the payments that have
 * their own documents, which that invoice takes off. */
function billComesTo(balance: BillBalance | null): string {
  return (balance?.payments ?? [])
    .filter(({ hasTicket, state }) => hasTicket && state === "received")
    .reduce(
      (sum, { left, applied }) => subtractDecimal(sum, decimal(left ?? applied)),
      decimal(balance?.received ?? "0.00"),
    );
}

/** `amount` with the round not sent counted; undefined while that round's price is not known. */
function withUnsent(amount: string, keep: KeepContext | undefined): string | undefined {
  if (!keep?.unsentRound) return amount;
  if (keep.unsentAdds === undefined) return undefined;
  const sum = addDecimal(decimal(amount), decimal(keep.unsentAdds));
  return compareDecimal(sum, decimal("0")) > 0 ? sum : "0.00";
}

/** A row of the step; none for an amount not known yet. */
function fact(label: string, amount: string | undefined): TemplateResult | typeof nothing {
  if (amount === undefined) return nothing;
  return html`<div>
    <dt>${label}</dt>
    <dd>${money(amount)}</dd>
  </div>`;
}

interface TakeOffView {
  balance: BillBalance | null;
  billName: string;
  takesCash: boolean;
  take: TakeOff | undefined;
  keep?: KeepContext;
}

/** Another till took the payment off or closed the bill: nothing is left to keep or refund. */
const ALREADY_DONE = new Set(["advance.not_waiting", "working_order.not_open"]);

/** The refusals of a plain Take off that offer Keep and Refund the difference. */
const MORE_THAN_OWED = new Set(["advance.exceeds_bill", "bill.overpaid"]);

/** Pay's Booking payments and the Take off step one of them opens. */
export class BookingTakeOff {
  #shown: WaitingBookingPayment | null = null;
  #sending = false;
  #refusal: PayRefusal | null = null;
  #settling: "keep" | "refund" | null = null;
  /** The balance the last refused plain Take off was sent from; the box may have refused on a newer one. */
  #refusedOn: BillBalance | null = null;
  /** The balance of a send that got no answer: pressing again repeats its amounts. */
  #sentFrom: BillBalance | null = null;
  #approvers: StaffMember[] | null = null;
  #pinError: ApproverRefusal | null = null;
  readonly #refund: BookingDifferenceRefund;

  constructor(private readonly host: LitElement) {
    this.#refund = new BookingDifferenceRefund(host, () => (this.#refusal = null));
  }

  get shown(): boolean {
    return this.#shown !== null;
  }

  /** One row for each payment waiting, this table's first, as the balance lists them. */
  list(balance: BillBalance | null, busy: boolean): TemplateResult | typeof nothing {
    const waiting = balance?.bookingPaymentsWaiting ?? [];
    if (waiting.length === 0) return nothing;
    return html`<section
      class="booking-payments"
      data-booking-payments
      aria-labelledby="booking-payments-heading"
    >
      <h3 id="booking-payments-heading">${t("bill_pay.booking_payments")}</h3>
      ${waiting.map(
        (payment) =>
          html`<wt-answer-row
            data-booking-payment=${payment.saleId}
            opens
            .label=${paymentName(payment)}
            .description=${bookingLine(payment)}
            .amount=${money(payment.left)}
            .disabled=${busy}
            @click=${() => this.#open(payment)}
          ></wt-answer-row>`,
      )}
    </section>`;
  }

  #open(payment: WaitingBookingPayment): void {
    this.#shown = payment;
    this.#sentFrom = null;
    this.#refusal = null;
    this.#settling = null;
    this.host.requestUpdate();
  }

  close(): void {
    if (this.#sending) return;
    this.#shown = null;
    this.#refusal = null;
    this.#settling = null;
    this.#approvers = null;
    this.#pinError = null;
    this.host.requestUpdate();
  }

  async #take({ take, balance, keep: context }: TakeOffView, keep?: BookingKeep) {
    const payment = this.#shown;
    if (payment === null || take === undefined || this.#sending) return;
    this.#sending = true;
    this.#refusal = null;
    this.#pinError = null;
    this.host.requestUpdate();
    try {
      await (keep === undefined ? take(payment.saleId) : take(payment.saleId, keep));
      this.#shown = null;
      this.#approvers = null;
    } catch (error) {
      if (keep === undefined) this.#refusedOn = balance;
      const unknown = mayHaveSaved(error, this.#sentFrom !== null);
      this.#sentFrom = unknown ? balance : null;
      this.#refund.locked = unknown;
      const refusal = unknown && keep?.refundDifference ? { code: "network" } : refusalOf(error);
      const override = keep?.override;
      if (
        override !== undefined &&
        (refusal.code === "pin.invalid" || refusal.code === "pin.throttled")
      )
        this.#pinError = approverRefusal(error, override.personId);
      else if (keep !== undefined && refusal.code === "authorization.not_permitted" && context)
        await this.#askApprover(context, keep.refundDifference ? "sale.refund" : "sale.rectify");
      else if (keep !== undefined && refusal.code === "advance.keep_changed") {
        this.#approvers = null;
        this.#refusal = refusal;
        const now = await context?.reread();
        if (
          now !== undefined &&
          compareDecimal(decimal(keptOver(payment, now)), decimal("0")) <= 0
        ) {
          this.#settling = null;
          if (
            balance === this.#refusedOn &&
            compareDecimal(decimal(keep.expectedKept), decimal("0")) <= 0
          )
            this.#refusal = null;
        }
      } else {
        this.#approvers = null;
        if (refusal.code === "drawer.assignment_changed") return this.#refund.readDrawers(true);
        this.#refusal = refusal;
        if (ALREADY_DONE.has(refusal.code)) this.#settling = null;
      }
    } finally {
      this.#sending = false;
      this.host.requestUpdate();
    }
  }

  async #askApprover(context: KeepContext, right: "sale.rectify" | "sale.refund") {
    try {
      this.#approvers = await context.approvers(right);
    } catch (error) {
      this.#refusal = refusalOf(error);
    }
  }

  #signIn(view: TakeOffView, keep: BookingKeep) {
    if (this.#approvers === null) return nothing;
    return html`<till-supervisor-override-dialog
      .reason=${keep.refundDifference && t("refund_payout.pin")}
      .authorizers=${this.#approvers}
      .error=${this.#pinError}
      @override-cancel=${(event: Event) => {
        event.stopPropagation();
        if (this.#sending) return;
        this.#approvers = null;
        this.#pinError = null;
        this.host.requestUpdate();
      }}
      @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
        event.stopPropagation();
        void this.#take(view, { ...keep, override: event.detail });
      }}
    ></till-supervisor-override-dialog>`;
  }

  /** The step for keeping or refunding the difference: what the bill comes to, what stays on the
   * payment's document, and whether the bill closes now (a saved round keeps it open). */
  #differenceStep(payment: WaitingBookingPayment, shown: TakeOffView): TemplateResult {
    const view = { ...shown, balance: this.#sentFrom ?? shown.balance };
    const refund = this.#settling === "refund";
    const difference = keptOver(payment, view.balance);
    const left = decimal(leftOf(payment, view.balance));
    const staying = refund ? subtractDecimal(left, decimal(difference)) : left;
    const comesTo = withUnsent(billComesTo(view.balance), view.keep);
    const unsent = comesTo === undefined ? "_unpriced" : view.keep?.unsentRound ? "_unsent" : "";
    const stays =
      payment.kind === "full" ? "bill_pay.keep_stays_full" : "bill_pay.keep_stays_ticket";
    // What waits for a PIN keeps the way it was pressed with.
    const fixed = this.#sending || this.#approvers !== null;
    const ways = refund
      ? this.#refund.render(difference, view.takesCash, !!view.keep?.noDrawer, fixed)
      : nothing;
    const keep: BookingKeep = {
      expectedKept: difference,
      ...(refund && this.#refund.ask),
    };
    const press = () => void this.#take(view, keep);
    return html`${quietPay({
      title: t(refund ? "bill_pay.refund_difference" : "bill_pay.keep_title"),
      subtitle: view.billName,
      back: t("action.pay"),
      wrapBack: false,
      close: () => this.close(),
      body: html`<div class="take-off" data-take-off>
        <p class="take-off-question" data-keep-question>
          ${fill(t(`bill_pay.${refund ? "refund" : "keep"}_question${unsent}`), {
            total: comesTo === undefined ? "" : money(comesTo),
            left: money(staying),
            difference: money(difference),
            number: payment.invoiceNumber,
          })}
        </p>
        <dl class="take-off-facts" data-take-off-facts>
          ${fact(t("bill_pay.keep_comes_to"), comesTo)}
          ${fact(fill(t(stays), { number: payment.invoiceNumber }), staying)}
        </dl>
        ${ways}
      </div>`,
      actions: html`<wt-foot-button-bar>
        <div slot="message" data-take-off-refusal>
          ${formMessage(this.#differenceRefusal(refund))}
        </div>
        ${refund ? this.#refund.button(difference, this.#sending, press) : this.#keepButton("primary", fill(t("bill_pay.keep_amount"), { amount: money(difference) }), press)}
        ${this.#stopButton()}
      </wt-foot-button-bar>`,
    })}${this.#signIn(view, keep)}`;
  }

  #differenceRefusal(refund: boolean): string {
    if (this.#refusal === null) return refund ? this.#refund.error : "";
    if (refund && this.#refusal.code === "network") return t("bill_refund.unconfirmed");
    const cash = refund ? cashPayoutRefusal(this.#refusal.code) : undefined;
    return cash ?? refusalText(this.#refusal);
  }

  #settle(how: "keep" | "refund"): void {
    this.#settling = how;
    this.#refusal = null;
    this.host.requestUpdate();
  }

  #keepButton(variant: "primary" | "secondary", words: string, press: () => void): TemplateResult {
    return html`<wt-button
      variant=${variant}
      data-take-off-keep
      .loading=${this.#sending}
      .disabled=${this.#sending}
      @click=${press}
      >${words}</wt-button
    >`;
  }

  #stopButton(): TemplateResult {
    return html`<wt-button
      variant="secondary"
      data-take-off-stop
      .disabled=${this.#sending}
      @click=${() => this.close()}
      >${t("bill_pay.take_off_stop")}</wt-button
    >`;
  }

  /** The Take off step: its question and rows of facts, or, once refused, the facts the refusal
   * is about and only the choices left. */
  step(view: TakeOffView): TemplateResult {
    const payment = this.#shown!;
    const paid = leftOf(payment, view.balance);
    const held = this.#sending || this.#approvers !== null || this.#sentFrom !== null;
    const fresh = view.balance !== this.#refusedOn;
    const offers = this.#settling !== null || MORE_THAN_OWED.has(this.#refusal?.code ?? "");
    if (offers && !held && fresh && keptOver(payment, view.balance) === "0.00") {
      this.#settling = null;
      this.#refusal = { code: "advance.keep_changed" };
    }
    if (this.#settling) return this.#differenceStep(payment, view);
    const code = this.#refusal?.code;
    // The box answers `bill.overpaid` instead of `advance.exceeds_bill` once the bill has received
    // money; either way the payment is more than the bill still owes, and Keep takes off only that.
    const overOwed = code === "bill.overpaid";
    const exceeds = code !== undefined && MORE_THAN_OWED.has(code);
    const done = code !== undefined && ALREADY_DONE.has(code);
    const settled = done || exceeds;
    const outstanding = view.balance?.outstanding ?? "0.00";
    // The till's figure may be older than the total the box has just refused on.
    const owed = (overOwed ? undefined : this.#refusal?.mealTotal) ?? outstanding;
    const after = subtractDecimal(decimal(outstanding), decimal(paid));
    const left = withUnsent(compareDecimal(after, decimal("0")) > 0 ? after : "0.00", view.keep);
    const second = done
      ? nothing
      : code === "advance.exceeds_bill"
        ? fact(t("bill_pay.take_off_bill"), this.#refusal?.mealTotal ?? view.balance?.total ?? "")
        : overOwed
          ? fact(t("bill_pay.outstanding"), outstanding)
          : fact(t("bill_pay.take_off_left"), left);
    const refusal =
      this.#refusal === null
        ? ""
        : overOwed
          ? fill(t("bill_pay.take_off_more_than_owed"), {
              advances: money(paid),
              owed: money(outstanding),
            })
          : refusalText(this.#refusal);
    return quietPay({
      title: t("bill_pay.take_off"),
      subtitle: view.billName,
      back: t("action.pay"),
      wrapBack: false,
      close: () => this.close(),
      body: html`<div class="take-off" data-take-off>
        ${
          settled
            ? nothing
            : html`<p class="take-off-question" data-take-off-question>
                ${fill(t("bill_pay.take_off_question"), {
                  amount: money(paid),
                  payer: payment.payer,
                })}
              </p>`
        }
        <dl class="take-off-facts" data-take-off-facts>
          ${fact(paymentName(payment), paid)} ${second}
        </dl>
      </div>`,
      actions: html`<wt-foot-button-bar>
        <div slot="message" data-take-off-refusal>${formMessage(refusal)}</div>
        ${
          exceeds && compareDecimal(decimal(owed), decimal("0")) > 0
            ? html`${this.#keepButton("secondary", t("bill_pay.keep"), () => this.#settle("keep"))}
                <wt-button
                  variant="secondary"
                  data-take-off-refund
                  @click=${() => {
                    this.#refund.open(view.takesCash, view.keep?.drawerApi);
                    this.#settle("refund");
                  }}
                  >${t("bill_pay.refund_difference")}</wt-button
                >`
            : nothing
        }
        ${
          settled
            ? nothing
            : html`<wt-button
                variant="primary"
                data-take-off-confirm
                .loading=${this.#sending}
                .disabled=${this.#sending}
                @click=${() => void this.#take(view)}
                >${t("bill_pay.take_off")}</wt-button
              >`
        }
        ${this.#stopButton()}
      </wt-foot-button-bar>`,
    });
  }
}

export const bookingPaymentsStyles = [
  formMessageStyles,
  wayLinesStyles,
  css`
    .booking-payments {
      display: grid;
      gap: var(--wt-space-2);
      padding: var(--wt-space-3) var(--wt-space-3) 0;
    }
    .booking-payments h3 {
      margin: 0;
      font-size: var(--wt-font-size-md);
    }
    [data-take-off-refusal] {
      display: contents;
    }
    .take-off-question {
      margin: 0 0 var(--wt-space-4);
      font-size: var(--wt-font-size-lg);
    }
    .take-off-facts {
      margin: 0;
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    .take-off-facts + [data-way],
    .take-off-facts + [data-how] {
      margin-block-start: var(--wt-space-4);
    }
    .take-off-facts > div {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: var(--wt-space-3);
      padding-block: var(--wt-space-3);
      border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    .take-off-facts dt {
      color: var(--wt-color-text-muted);
    }
    .take-off-facts dd {
      margin: 0;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `,
];

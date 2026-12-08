import { css, html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
  formatAbsoluteDate,
  formatMoney,
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import { formMessage, formMessageStyles } from "@waitron/ui";
import type { BillBalance, WaitingBookingPayment } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { refusalOf } from "../state/bill-payment.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { quietPay } from "./quiet-pay.js";
import "./supervisor-override-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import type { StaffMember } from "../api/device-session-api.js";

/** Sent with a take-off refused as more than the bill still owes: Keep takes off only what the bill
 * still owes, and `expectedKept` is what the Keep step showed staying on the payment's document. */
export interface KeepDifference {
  override?: OverrideConfirmDetail;
  expectedKept: string;
}

export type TakeOff = (advanceSaleId: string, keep?: KeepDifference) => Promise<void>;

/** What Keep the difference needs from the app: who may sign in for `sale.rectify`, whether a
 * saved round keeps the bill open after it, and a fresh read of the bill's balance. */
export interface KeepContext {
  approvers: () => Promise<StaffMember[]>;
  unsentRound: boolean;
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

/** What stays on the payment's document if Keep takes off only what the bill still owes. */
function keptOver(payment: WaitingBookingPayment, balance: BillBalance | null): string {
  const owed = decimal(balance?.outstanding ?? "0.00");
  const left =
    balance?.bookingPaymentsWaiting?.find(({ saleId }) => saleId === payment.saleId)?.left ??
    payment.left;
  const over = subtractDecimal(decimal(left), owed);
  return toScale(compareDecimal(over, decimal("0")) > 0 ? over : decimal("0"), MONEY_SCALE);
}

function fact(label: string, amount: string): TemplateResult {
  return html`<div>
    <dt>${label}</dt>
    <dd>${money(amount)}</dd>
  </div>`;
}

/** Pay's Booking payments and the Take off step one of them opens. */
export class BookingTakeOff {
  #shown: WaitingBookingPayment | null = null;
  #sending = false;
  #refusal: PayRefusal | null = null;
  #keeping = false;
  #approvers: StaffMember[] | null = null;
  #pinError: ApproverRefusal | null = null;

  constructor(private readonly host: ReactiveControllerHost) {}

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
    this.#refusal = null;
    this.#keeping = false;
    this.host.requestUpdate();
  }

  close(): void {
    if (this.#sending) return;
    this.#shown = null;
    this.#refusal = null;
    this.#keeping = false;
    this.#approvers = null;
    this.#pinError = null;
    this.host.requestUpdate();
  }

  async #take(take: TakeOff | undefined, keep?: KeepDifference, context?: KeepContext) {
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
      const refusal = refusalOf(error);
      const override = keep?.override;
      if (
        override !== undefined &&
        (refusal.code === "pin.invalid" || refusal.code === "pin.throttled")
      )
        this.#pinError = approverRefusal(error, override.personId);
      else if (keep !== undefined && refusal.code === "authorization.not_permitted" && context)
        await this.#askApprover(context);
      else if (keep !== undefined && refusal.code === "advance.keep_changed") {
        this.#approvers = null;
        this.#refusal = refusal;
        const now = await context?.reread();
        if (
          now !== undefined &&
          compareDecimal(decimal(keptOver(payment, now)), decimal("0")) <= 0
        ) {
          this.#keeping = false;
          if (compareDecimal(decimal(keep.expectedKept), decimal("0")) <= 0) this.#refusal = null;
        }
      } else {
        this.#approvers = null;
        this.#refusal = refusal;
      }
    } finally {
      this.#sending = false;
      this.host.requestUpdate();
    }
  }

  async #askApprover(context: KeepContext): Promise<void> {
    try {
      this.#approvers = await context.approvers();
    } catch (error) {
      this.#refusal = refusalOf(error);
    }
  }

  #signIn(take: TakeOff | undefined, context: KeepContext | undefined, expectedKept: string) {
    if (this.#approvers === null) return nothing;
    return html`<till-supervisor-override-dialog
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
        void this.#take(take, { override: event.detail, expectedKept }, context);
      }}
    ></till-supervisor-override-dialog>`;
  }

  /** Keep the difference's step: what the bill comes to, what stays on the payment's document, and
   * whether the bill closes now (it does not while a saved round keeps it open). */
  #keepStep(
    payment: WaitingBookingPayment,
    view: {
      balance: BillBalance | null;
      billName: string;
      take: TakeOff | undefined;
      keep?: KeepContext;
    },
  ): TemplateResult {
    const difference = keptOver(payment, view.balance);
    const question = view.keep?.unsentRound
      ? "bill_pay.keep_question_unsent"
      : "bill_pay.keep_question";
    const stays =
      payment.kind === "full" ? "bill_pay.keep_stays_full" : "bill_pay.keep_stays_ticket";
    return html`${quietPay({
      title: t("bill_pay.keep_title"),
      subtitle: view.billName,
      back: t("action.pay"),
      wrapBack: false,
      close: () => this.close(),
      body: html`<div class="take-off" data-take-off>
        <p class="take-off-question" data-keep-question>
          ${fill(t(question), {
            zero: money("0.00"),
            difference: money(difference),
            number: payment.invoiceNumber,
          })}
        </p>
        <dl class="take-off-facts" data-take-off-facts>
          ${fact(t("bill_pay.keep_comes_to"), "0.00")}
          ${fact(fill(t(stays), { number: payment.invoiceNumber }), difference)}
        </dl>
      </div>`,
      actions: html`<div class="take-off-refusal" data-take-off-refusal>
          ${formMessage(this.#refusal === null ? "" : refusalText(this.#refusal))}
        </div>
        <wt-foot-button-bar>
          ${this.#keepButton(
            () => void this.#take(view.take, { expectedKept: difference }, view.keep),
          )}
          ${this.#stopButton()}
        </wt-foot-button-bar>`,
    })}${this.#signIn(view.take, view.keep, difference)}`;
  }

  #keepButton(press: () => void): TemplateResult {
    return html`<wt-button
      variant="primary"
      data-take-off-keep
      .loading=${this.#sending && this.#keeping}
      .disabled=${this.#sending}
      @click=${press}
      >${t("bill_pay.keep")}</wt-button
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
  step(view: {
    balance: BillBalance | null;
    billName: string;
    take: TakeOff | undefined;
    keep?: KeepContext;
  }): TemplateResult {
    const payment = this.#shown!;
    if (this.#keeping) return this.#keepStep(payment, view);
    const code = this.#refusal?.code;
    // The box answers `bill.overpaid` instead of `advance.exceeds_bill` once the bill has received
    // money; either way the payment is more than the bill still owes, and Keep takes off only that.
    const overOwed = code === "bill.overpaid";
    const exceeds = code === "advance.exceeds_bill" || overOwed;
    const settled = code === "advance.not_waiting" || exceeds;
    const outstanding = view.balance?.outstanding ?? "0.00";
    const after = subtractDecimal(decimal(outstanding), decimal(payment.left));
    const left = compareDecimal(after, decimal("0")) > 0 ? after : "0.00";
    const second =
      code === "advance.not_waiting"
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
              advances: money(payment.left),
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
                  amount: money(payment.left),
                  payer: payment.payer,
                })}
              </p>`
        }
        <dl class="take-off-facts" data-take-off-facts>
          ${fact(paymentName(payment), payment.left)} ${second}
        </dl>
      </div>`,
      actions: html`<div class="take-off-refusal" data-take-off-refusal>
          ${formMessage(refusal)}
        </div>
        <wt-foot-button-bar>
          ${
            exceeds
              ? this.#keepButton(() => {
                  this.#keeping = true;
                  this.#refusal = null;
                  this.host.requestUpdate();
                })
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
                  @click=${() => void this.#take(view.take)}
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
    .take-off-refusal {
      padding-inline: var(--wt-space-3);
    }
    .take-off-question {
      margin: 0 0 var(--wt-space-4);
      font-size: var(--wt-font-size-lg);
    }
    .take-off-facts {
      margin: 0;
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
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

import { css, html, nothing, type TemplateResult } from "lit";
import { formMessageStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { decimal, formatMoney } from "@waitron/shared";
import type { BillBalance } from "../api/payments-api.js";
import { eventElement } from "../event-element.js";
import { currentLocale, t } from "../i18n/t.js";
import { NO_WAY, type CloseWay, type PaidBillClose } from "../state/close-paid-bill.js";
import { renderPayInvoiceLine, type PayInvoice } from "./pay-invoice-line.js";
import { refusalPartStyles } from "./refusal-box.js";

export interface OrderFoot {
  /** The amount Pay shows unless `payAmountPending`, as a decimal string; `null` draws no Pay. */
  readonly payAmount: string | null;
  /** Draws Pay's word without its amount, keeping the amount's room; Send stays put while the box's
   * figure has as many digits as the till's. */
  readonly payAmountPending?: boolean;
  readonly payDisabled?: boolean;
  readonly payPrimary?: boolean;
  /** Keep Send secondary without a count, before Pay when both are shown. */
  readonly preferPay?: boolean;
  /** Draws Pay greyed out but still tappable, so the screen can say why it cannot be paid now. */
  readonly payUnavailable?: boolean;
  readonly payLoading?: boolean;
  readonly counter?: boolean;
  readonly counterRound?: boolean;
  readonly extraAction?: TemplateResult | typeof nothing;
  readonly payAndSend?: boolean;
  /** The dishes Send will send; with none it reads "Send", quiet and disabled; `null` draws no
   * Send. */
  readonly sendCount: number | null;
  readonly sendDisabled?: boolean;
  readonly sendLoading?: boolean;
  /** Lines for the foot bar's message slot, above the buttons. */
  readonly message?: TemplateResult | typeof nothing;
  /** A help badge drawn after the buttons, for the screen to hang where it wants. */
  readonly help?: TemplateResult;
  readonly busy?: boolean;
  readonly onPay?: () => void;
  readonly onSend: () => void;
  readonly onFinish?: () => void;
  /** The ways to close a bill with nothing left to pay, in place of Pay and Send. */
  readonly closes?: ClosingFoot | undefined;
  /** Close on a reopened bill still to be settled, or Reopen bill on a closed one that owes, in
   * Send's place or beside Finish table. */
  readonly reopened?: ReopenedFoot | undefined;
}

export interface ReopenedFoot {
  /** Reopen bill instead of Close. */
  readonly reopens?: true;
  readonly waiting: boolean;
  onPress(): void;
}

type ClosingFoot = ReturnType<PaidBillClose["buttons"]> & {
  readonly emptyAfterPayment?: boolean;
  readonly invoice?: ClosingInvoice | null;
  /** True while the screen's own checks run: the invoice's choices then ignore a press. */
  checking?(): boolean;
  onPress(way: CloseWay): void;
};

/** What the button closing a bill `way` says, `full` when the bill closes as a full invoice, and
 * `correction` what closing it again corrects. */
export function closeWord(way: CloseWay, full: boolean, correction?: ClosingFoot["correction"]) {
  if (correction === "unchanged") return "close_paid.no_changes";
  if (way === "close") return "deferred_close.close";
  if (correction && correction !== "new")
    return `close_paid.${way}_corrected_${correction}` as const;
  const invoice = full || correction === "new";
  if (way === "print") return invoice ? "payment.print_invoice" : "action.print_receipt";
  return invoice ? "payment.email_invoice" : "payment.email_receipt";
}

/** The full invoice an order closes as, and what its line's choices do. */
interface ClosingInvoice extends PayInvoice {
  readonly readOnly: boolean;
  onChange(line: HTMLElement | undefined): void;
  onReceipt(): void;
}

/** What the Counter's order draws in its foot bar. */
export interface CounterFoot {
  readonly payOpen?: boolean;
  readonly payAmountPending?: boolean;
  readonly amount: string | null;
  readonly sendCount: number | null;
  readonly round?: boolean;
  readonly menuInSheet?: boolean;
  readonly sendLoading?: boolean;
  readonly busy: boolean;
  /** As {@link OrderFoot.closes}; `saves` when Pay's checks, and its save of the basket or of a
   * customer not saved yet, come first. The screen lists `balance`'s payments while Pay is gone. */
  readonly closes?:
    (ClosingFoot & { readonly saves: boolean; readonly balance?: BillBalance | null }) | undefined;
  /** The app's refusals: in the foot bar above its buttons, or above whatever else is drawn. */
  readonly message?: TemplateResult | typeof nothing;
}

/** Whether `foot` draws a foot bar. */
export const drawsCounterFoot = (
  foot: CounterFoot | undefined,
  payOffered: boolean,
  idleOrder: boolean,
): boolean =>
  foot !== undefined &&
  (foot.closes !== undefined ||
    (payOffered && foot.amount !== null) ||
    foot.sendCount !== null ||
    (!payOffered && idleOrder && (foot.message ?? nothing) !== nothing));

/** For a shadow root that draws the app's refusals as lines: the red line, and a refusal's own
 * button under its sentence. */
export const refusalLineStyles = [
  formMessageStyles,
  refusalPartStyles,
  css`
    /* As specific as the Counter foot's own padding rules, so a root lists these styles after
       orderFootStyles. */
    .error-action wt-button {
      --wt-action-padding: initial;
    }
  `,
];

/** For a shadow root that draws an order's foot bar, `.foot-bar`. */
export const orderFootStyles = css`
  /* The frames' foot: 10 / 12 / 22 padding and 16 px text, on one row. A font or translation too
     wide for the row breaks a label between its words inside its button. */
  .foot-bar {
    --wt-foot-padding-inline: var(--wt-space-3);
    --wt-foot-padding-bottom: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    --wt-foot-actions-wrap: nowrap;
  }

  /* A message alone needs no space before the empty action row. */
  [data-counter-order-foot]:not(:has([data-foot]))::part(footer) {
    gap: 0;
    --wt-form-message-margin: 0;
  }

  .foot-bar [data-selected-cancel],
  .foot-bar [data-selected-station],
  .foot-bar .send,
  .foot-bar [data-foot^="close-"],
  .foot-bar [data-foot^="reopen"],
  .foot-bar [data-pay-and-send],
  [data-counter-order-foot]:not(:has([data-foot="send"])) [data-foot="pay"] {
    flex: 1 1 auto;
  }

  /* Send's spinner and its gap take their room from Send's own padding, so a 390 px Spanish table foot
     keeps Pay's and Send's words on one line while it sends. */
  .foot-bar .send[loading]::part(button) {
    gap: var(--wt-space-1);
    padding-inline: var(--wt-space-1);
  }

  .foot-bar [data-selected-bin] {
    inline-size: calc(var(--wt-tap-min) + var(--wt-space-2));
    --wt-action-padding: 0;
  }
  .foot-bar :is([data-selected-bin], [data-selected-cancel]) {
    --wt-action-border-color: var(--wt-color-danger);
    --wt-action-text: var(--wt-color-danger);
  }

  .foot-bar [data-selected-bin]::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
  }

  /* Frame bi 1: the selection foot's bin is as tall as Move and Send, with a 22 px icon. The icon
     is wt-button's own, drawn at --wt-font-size-lg; the bin has no text for the swap to touch. */
  .foot-bar[data-selection-foot] [data-selected-bin] {
    inline-size: var(--wt-tap-min);
    --wt-font-size-lg: var(--wt-font-size-xl);
  }

  .foot-bar[data-selection-foot] [data-selected-bin]::part(button) {
    min-block-size: var(--wt-tap-min);
  }

  /* The frames' 8 px between Pay's word and its amount; a label too wide for its button puts the
     amount under the word. */
  .foot-bar .pay-label {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: baseline;
    column-gap: var(--wt-space-2);
  }

  .foot-bar .foot-amount,
  .foot-bar .foot-amount-held {
    font-variant-numeric: tabular-nums;
    font-weight: var(--wt-font-weight-medium);
  }

  .foot-bar [data-closing-invoice] {
    margin-block: calc(-1 * var(--wt-space-3)) var(--wt-space-2);
  }

  .foot-bar [data-receipt-no-way] {
    margin: 0;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  :is([data-table-choice], [data-counter-choice])
    :is(
      [data-foot="pay"],
      [data-foot="send"],
      [data-foot^="close-"],
      [data-foot^="reopen"],
      [data-foot="finish"]
    ) {
    flex: 1 1 0;
    --wt-action-padding: 0 var(--wt-space-2);
  }
  [data-table-choice] [data-foot][variant="primary"],
  [data-counter-choice] [data-foot]:last-of-type {
    flex-grow: 1.3;
  }
  /* Two lines for "Email corrected receipt" at 390 px in a font as wide as DejaVu Sans. */
  [data-table-choice] [data-foot="close-email"] {
    --wt-action-padding: 0 var(--wt-space-1);
  }

  [data-counter-order-foot] .help-anchor {
    align-self: center;
  }

  [data-counter-round-foot] {
    --wt-foot-padding-inline: var(--wt-space-3);
  }
  [data-counter-round-foot] wt-button {
    --wt-action-padding: 0 var(--wt-space-3);
  }
  [data-counter-round-foot]:not([data-counter-choice]) [data-foot="pay"] {
    min-inline-size: min(36%, calc(3 * var(--wt-tap-min) - var(--wt-space-2)));
  }
  [data-counter-round-foot] .pay-label {
    column-gap: var(--wt-space-2);
  }

  .foot-bar .pay-label[data-held-label] {
    position: relative;
  }
  .foot-bar .pay-label[data-held-label] > :first-child {
    position: absolute;
    align-self: center;
  }
  /* Size the button as if the amount were present so Send stays put. */
  .foot-bar .pay-label[data-held-label]::before {
    content: attr(data-held-label);
    visibility: hidden;
  }
  .foot-bar .foot-amount-held {
    visibility: hidden;
  }
`;

function closingInvoice(closes: ClosingFoot, busy: boolean) {
  const { invoice } = closes;
  if (!invoice) return nothing;
  const off = () => busy || closes.waiting || closes.checking?.() === true;
  return html`<div
    slot="message"
    data-closing-invoice
    @pay-choose-invoice=${(event: Event) =>
      off() || invoice.onChange(eventElement(event, "till-pay-invoice-line"))}
    @pay-receipt-instead=${() => off() || invoice.onReceipt()}
  >
    ${renderPayInvoiceLine(true, false, invoice, null, invoice.readOnly, nothing, off())}
  </div>`;
}

function closingButtons(closes: ClosingFoot, busy: boolean): TemplateResult {
  const ways = (["print", "email"] as const).filter((way) => closes[way]);
  const off = busy || closes.waiting;
  const document = closes.correction ?? (closes.invoice ? "new" : "receipt");
  return html`${
    ways.length === 0 && !closes.emptyAfterPayment && document !== "unchanged"
      ? html`<p slot="message" data-receipt-no-way>${t(NO_WAY[document])}</p>`
      : nothing
  }${(ways.length === 0 ? (["close"] as const) : ways).map(
    (way, n) =>
      html`<wt-button
        data-foot=${`close-${way}`}
        variant=${n === 0 && closes.correction !== "unchanged" ? "primary" : "secondary"}
        .disabled=${off}
        @click=${() => !off && closes.onPress(way)}
        >${t(closeWord(way, !!closes.invoice, closes.correction))}</wt-button
      >`,
  )}`;
}

function reopenedButton(
  { reopens, waiting, onPress }: ReopenedFoot,
  busy: boolean,
  alone: boolean,
): TemplateResult {
  const off = busy || waiting;
  return html`<wt-button
    data-foot=${reopens ? "reopen" : "reopened-close"}
    variant=${alone && !off ? "primary" : "secondary"}
    .disabled=${off}
    @click=${() => !off && onPress()}
    >${t(reopens ? "split.action" : "bill_pay.close")}</wt-button
  >`;
}

/** The order's foot: Pay with the bill's amount, and Send with the dishes it will send. The
 * screen decides what each does and whether each is drawn. */
export function renderOrderFoot(foot: OrderFoot): TemplateResult {
  const busy = foot.busy === true;
  const payOff = foot.payDisabled === true;
  const label = t(foot.payAndSend ? "action.pay_and_send" : "action.pay");
  const held = foot.payAmountPending === true;
  const sendOff = foot.sendDisabled === true || foot.sendCount === 0;
  const run =
    (action: () => void, off = false) =>
    () => {
      if (!busy && !off) action();
    };
  const pay =
    foot.payAmount === null
      ? nothing
      : html`<wt-button
          data-foot="pay"
          data-pay-sheet
          ?data-counter-pay=${foot.counter}
          ?data-pay-and-send=${foot.payAndSend}
          variant=${
            (foot.payPrimary || foot.payAndSend) && (!payOff || foot.payLoading)
              ? "primary"
              : "secondary"
          }
          .unavailable=${foot.payUnavailable === true}
          .loading=${foot.payLoading === true}
          .disabled=${busy || payOff}
          @click=${run(() => foot.onPay?.(), payOff)}
          ><span class="pay-label" data-held-label=${held ? label : nothing}
            >${held ? html`<span>${label}</span>` : label}
            <span
              class=${held ? "foot-amount-held" : "foot-amount"}
              aria-hidden=${held ? "true" : nothing}
              >${formatMoney(decimal(foot.payAmount), currentLocale())}</span
            ></span
          ></wt-button
        >`;
  const send =
    foot.onFinish !== undefined
      ? html`${foot.reopened ? reopenedButton(foot.reopened, busy, false) : nothing}<wt-button
            class="send"
            data-foot="finish"
            variant="primary"
            .disabled=${busy}
            @click=${run(foot.onFinish)}
            >${t("table.finish")}</wt-button
          >`
      : foot.reopened
        ? reopenedButton(foot.reopened, busy, foot.payAmount === null)
        : foot.sendCount === null
          ? nothing
          : html`<wt-button
              class="send"
              data-foot="send"
              data-draft-action="send-all"
              variant=${foot.preferPay || (sendOff && !foot.sendLoading) ? "secondary" : "primary"}
              .loading=${foot.sendLoading === true}
              .disabled=${busy || sendOff}
              @click=${run(foot.onSend, sendOff)}
              >${
                foot.preferPay || foot.sendCount === 0
                  ? t("action.send")
                  : t("table.foot_send").replace("{n}", String(foot.sendCount))
              }</wt-button
            >`;
  return html`<wt-foot-button-bar
    class="foot-bar"
    part="order-foot"
    data-order-foot-bar
    ?data-counter-order-foot=${foot.counter}
    ?data-table-choice=${foot.closes ? foot.closes.print && foot.closes.email : !foot.counter && (foot.onFinish ? foot.reopened !== undefined : foot.payAmount !== null && send !== nothing)}
    ?data-counter-choice=${foot.counter && !foot.closes && (!foot.counterRound || foot.payUnavailable) && foot.payAmount !== null && foot.sendCount !== null}
    ?data-counter-round-foot=${foot.counterRound}
    layout="row"
  >
    ${foot.closes ? closingInvoice(foot.closes, busy) : nothing}${foot.message ?? nothing}${foot.extraAction ?? nothing}
    ${foot.closes ? closingButtons(foot.closes, busy) : html`${foot.preferPay ? send : pay}${foot.preferPay ? pay : send}`}${foot.help ?? nothing}
  </wt-foot-button-bar>`;
}

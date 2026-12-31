import { keyed } from "lit/directives/keyed.js";
import { EMPTY_REQUIRED, refundLines, terminalNotice } from "@waitron/ui";
import { paymentTakenStyles, refundNotice, type RefundNotice } from "./payment-taken.js";
import { recoveryLink, recoveryRefusalText } from "./recovery-refusal.js";
import {
  LitElement,
  css,
  html,
  nothing,
  unsafeCSS,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
  formatAbsoluteDate,
  formatMoney,
  isZeroDecimal,
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import {
  paymentTotal,
  visuallyHiddenStyles,
  baseStyles,
  FormFeedback,
  PAYMENT_METHODS,
  submitOnEnter,
  refundFooter,
  refundWayStyles,
  wayLinesStyles,
  leaveCoordinatorFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
  type WtStepSheetDismissReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { firstReadNoticeStyles } from "./first-read-notice.js";
import type { FailedReadView } from "../state/first-read.js";
import { trackDialog } from "./track-dialog.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { DialogKeysFit } from "./compact-keys.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { clockTime, currentLocale, fill, refusedOnBill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { AdjustmentReason, BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { BillRefundWays, maybeRefunded } from "./bill-refund-ways.js";
import {
  cashPayoutRefusal,
  leftToRefund,
  refundAmount,
  refundAmountInvalid,
  RefundDrawer,
  type DrawerRead,
} from "./refund-payout.js";
import { reasonPicker, voidReasons } from "./reason-picker.js";
import {
  REASON_MAX,
  moneyPlus,
  refundableOf,
  typedAmount,
  type DialogRefusal,
  type RefundAsk,
  type RefundPress,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import { billRefundCompactStyles } from "./bill-refund-compact.js";
import { payNotice, payNoticeStyles, payRefusal } from "./pay-equipment.js";
import {
  deviceSheetHeadingStyles,
  renderDeviceSheet,
  type PayDeviceSheetInputs,
} from "./pay-device-sheet.js";
import {
  BillRefundDelivery,
  type DeliveryWait,
  billRefundDeliveryStyles,
  type RefundDeliveryDraft,
  type RefundReceiptOffer,
} from "./bill-refund-delivery.js";

export const billRefundSheetTitleStyles = css`
  .sheet-title {
    margin: var(--wt-space-2) 0 var(--wt-space-3);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-lg);
    overflow-wrap: anywhere;
  }
`;

type Field = "amount" | "reason" | "note";
type RefundDraft = {
  amount: string | null;
  reasonId: string;
  note: string;
  outsideNote: string;
  way: RefundDestination["method"];
  receipt: RefundDeliveryDraft;
};

@customElement("till-bill-refund-dialog")
export class TillBillRefundDialog extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
    baseStyles,
    paymentTakenStyles,
    wayLinesStyles,
    refundWayStyles,
    firstReadNoticeStyles,
    billRefundSheetTitleStyles,
    payNoticeStyles,
    deviceSheetHeadingStyles,
    css`
      .sheet-title {
        flex: 1;
        min-inline-size: 0;
      }

      [data-refund-payment-choice]::part(description) {
        white-space: pre-line;
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
      }
      [data-how] {
        display: grid;
        gap: var(--wt-space-2);
      }

      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        inline-size: var(--wt-till-form-column-width);
        max-inline-size: 100%;
      }

      /* With compact keys under the amount the window is short of room. */
      .body[data-compact] {
        gap: var(--wt-space-3);
      }

      @media not all and ${unsafeCSS(PHONE_WIDTH)} {
        wt-dialog .body[data-compact] {
          gap: var(--wt-space-1);
        }
        wt-dialog .body[data-compact] [name="reason"] {
          margin-block: var(--wt-space-1);
        }
        wt-dialog .body[data-compact] [data-how] {
          gap: var(--wt-space-2);
          margin-block-end: var(--wt-space-1);
        }
        wt-dialog .body[data-compact] [data-fields] {
          gap: var(--wt-space-1);
        }
        wt-dialog .body[data-compact] wt-choice-tile {
          margin-block-end: 0;
        }
      }

      wt-step-sheet .body {
        inline-size: 100%;
      }

      wt-step-sheet wt-price-input + .choice {
        margin-block-start: var(--wt-space-2);
      }

      wt-step-sheet .choice {
        font-size: var(--wt-font-size-md);
      }

      .payment-options {
        display: grid;
        gap: var(--wt-space-1);
      }

      .payment-options p {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .payment-options > div {
        overflow: clip;
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }

      .payment-options wt-answer-row:last-child::part(button) {
        border-block-end-width: 0;
      }

      till-numeric-pad[compact] {
        max-inline-size: none;
      }

      p {
        margin: 0;
      }

      .summary {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
        margin: 0;
      }

      .summary div {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-4);
      }

      .summary dd {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
      }

      .muted {
        color: var(--wt-color-text-muted);
      }

      [data-refund-limit] {
        ${visuallyHiddenStyles}
      }
      [data-left-room] {
        margin: 0 0 var(--wt-space-2);
        text-align: center;
      }

      .instruction {
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
    `,
    billRefundCompactStyles,
    billRefundDeliveryStyles,
  ];

  @property({ attribute: false }) previous: RefundNotice | null = null;
  @property({ attribute: false }) panelInset = 0;

  @property() timeZone?: string;
  @property({ attribute: false }) recordedPayments?: readonly BillPaymentView[];
  get historyPayments() {
    if (this.overpaid && !this.overpaid.destinations) return undefined;
    return this.recordedPayments ?? this.overpaid?.payments ?? [this.payment];
  }
  @property({ attribute: false }) payment!: BillPaymentView;
  @property({ attribute: false }) noticeApi!: Pick<
    import("../api/client.js").TillApi,
    "terminalRefund"
  >;
  @property({ attribute: false }) drawerApi?: DrawerRead;
  /** The refund this window repeats that no answer has come back for: its drawer or note stays as
   * sent. */
  @property({ attribute: false }) unanswered?: RefundAsk;
  /** The refund of this money, sent from any window, without an answer, until
   * the bill lists it or the box refuses it. */
  @property({ attribute: false }) inDoubt?: RefundSubmission;
  /** The bill lists the refund that got no answer: the window no longer says it may have succeeded. */
  @property({ attribute: false }) listed?: boolean;
  readonly #drawer = new RefundDrawer(this, () => {
    if (this.shownRefusal?.code === "waiter_float.refund_at_till") this.shownRefusal = null;
  });
  @property() billId = "";
  @property({ type: Boolean }) terminal = false;
  @property({ type: Boolean }) takesCash = false;
  @property({ type: Boolean }) noDrawer = false;
  @property({ attribute: false }) refusal: DialogRefusal | null = null;
  @property({ type: Boolean }) busy = false;
  @property() suggested: string | null = null;
  @property({ attribute: false }) overpaid?: {
    excess: string;
    bill: string;
    payments: readonly BillPaymentView[];
    onBill?: readonly BillPaymentView[];
    destinations?: readonly RefundDestination[];
    excessOnly?: boolean;
  };
  @property({ attribute: false }) needsApproval: {
    card: boolean;
    cash: boolean;
    tipInCash?: boolean;
  } = {
    card: true,
    cash: true,
  };
  @property({ attribute: false }) reasons: AdjustmentReason[] | null = null;
  @property({ type: Boolean }) reasonsLoading = false;
  @property({ attribute: false }) reasonsFailure?: FailedReadView;
  @property({ attribute: false }) retryReasons?: () => Promise<void>;

  @property({ attribute: false }) receiptFor?: (asked: RefundAsk) => RefundReceiptOffer | null;
  @property({ attribute: false }) deliveryWait?: (asked: RefundAsk) => DeliveryWait | undefined;
  get receiptOffer() {
    return this.receiptFor?.(this.#ask()) ?? null;
  }
  @property({ attribute: false }) devices?: PayDeviceSheetInputs;

  /** Null until the first key: till then the amount filled in follows the payment, the keypad
   * replaces it, and a stray Enter refunds nothing. */
  @state() private typedAmountValue: string | null = null;
  @state() private reasonId = "";
  @state() private note = "";
  readonly #feedback = new FormFeedback(this);
  readonly #keys = new DialogKeysFit(this, () => {
    if (this.overpaid) return null;
    const { applied, tip } = this.#left();
    return [applied, tip].every((amount) => compareDecimal(decimal(amount), decimal("0")) > 0)
      ? codeMessage("bill.refund_exceeds_payment")
      : this.#amountInvalid();
  });
  readonly #ways = new BillRefundWays(
    this,
    () => this.#requested(),
    (payment) => {
      this.#appliedLimit = null;
      this.shownRefusal = null;
      if (payment) this.#emit("bill-refund-payment", payment);
      this.#scope?.changed();
    },
    () => this.#scope?.changed(),
  );
  readonly #delivery = new BillRefundDelivery(
    this,
    () => {
      const { applied, error } = this.#giving();
      return error ? null : applied;
    },
    () => this.#scope?.changed(),
  );
  @state() private shownRefusal: DialogRefusal | null = null;

  @state() private active = true;
  #scope?: DraftScope<RefundDraft>;
  #leave?: LeaveCoordinator;
  #baseline?: RefundDraft;
  #paymentId?: string;
  #limitNotice = "";
  #lastLimit = "0.00";
  #openingLimit = "0.00";
  #appliedLimit: string | null = null;
  /** The last excess offered. Once an issued bill is no longer overpaid it still caps the amount,
   * tip excluded, and the field opens empty so the same excess is not offered twice. */
  #excess: string | null = null;
  #returned?: string;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #draft(): RefundDraft {
    return {
      amount: this.typedAmountValue,
      reasonId: this.reasonId,
      note: this.note,
      outsideNote: this.#ways.note,
      way: this.#ways.way,
      receipt: this.#delivery.draft,
    };
  }

  #comparable(value: RefundDraft): string {
    const scaled = (typed: string) => {
      const amount = typedAmount(typed);
      return amount === null ? `invalid ${typed}` : toScale(decimal(amount), MONEY_SCALE);
    };
    const opened = scaled(this.#opensOn());
    const amount = value.amount === null ? opened : scaled(value.amount);
    return JSON.stringify({
      amount: amount === opened ? null : amount,
      reasonId: value.reasonId,
      note: value.note.trim(),
      outsideNote: value.outsideNote.trim(),
      way: value.way,
      receipt: this.#delivery.recipient(value.receipt),
    });
  }

  #cancel(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    if (this.overpaid) void this.#dismissSheet("cancel");
    else if (this.#scope)
      void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel");
    else void this.#closed();
  }

  async #dismissSheet(reason: WtStepSheetDismissReason | "cancel"): Promise<void> {
    if (!this.isConnected || !this.active || this.busy) return;
    if (this.terminal && (reason === "backdrop" || reason === "swipe")) return;
    const leaveReason = reason === "close" ? "cancel" : reason === "swipe" ? "backdrop" : reason;
    if (!this.#scope || (await this.#beforeClose(leaveReason))) await this.#closed();
  }

  async #closed(event?: Event): Promise<void> {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    const sheet = this.shadowRoot!.querySelector("wt-step-sheet");
    if (sheet) {
      await this.updateComplete;
      await sheet.updateComplete;
    }
    if (this.isConnected) this.#emit("bill-refund-close");
  }

  async closeSaved(): Promise<void> {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.active = false;
    const sheet = this.shadowRoot!.querySelector("wt-step-sheet");
    if (sheet) {
      await this.updateComplete;
      await sheet.updateComplete;
    } else this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.closeAfter("saved");
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const switched =
      this.#paymentId === undefined ||
      (!this.overpaid?.destinations && this.#paymentId !== this.payment.id);
    if (switched) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
      this.#paymentId = this.payment.id;
      this.#appliedLimit = null;
      this.#excess = null;
      this.typedAmountValue = null;
      this.reasonId = "";
      this.note = "";
      this.#ways.reset();
      this.#delivery.clear();
      this.#feedback.reset();
      this.active = true;
    }
    const sent = changed.get("unanswered");
    if (!switched && sent?.outside && !this.unanswered) this.#ways.note = sent.outsideNote ?? "";
    const stale = changed.has("refusal") && this.refusal?.code === "drawer.assignment_changed";
    if (switched || stale || changed.has("drawerApi") || changed.has("takesCash"))
      void this.#drawer.load(this.takesCash ? this.drawerApi : undefined, stale);
    if (changed.has("refusal")) {
      this.shownRefusal = stale ? null : this.refusal;
      if (this.overpaid && this.refusal?.applied !== undefined)
        this.#appliedLimit = typedAmount(this.refusal.applied);
    }
    if (this.overpaid) this.#excess = this.suggested;
    const limit = this.#most();
    if (switched) {
      this.#openingLimit = limit;
      this.#limitNotice = "";
    } else if (compareDecimal(decimal(limit), decimal(this.#lastLimit)) < 0) {
      this.#limitNotice =
        (this.typedAmountValue && this.#giving().error) ||
        fill(t("give_back.method_limit"), { amount: this.#money(limit) });
    }
    this.#lastLimit = limit;
    const returned = this.overpaid?.destinations && this.previous?.amount;
    if (returned && returned !== this.#returned) {
      this.#returned = returned;
      this.typedAmountValue = null;
      this.#scope?.changed();
    }
    if (!this.isConnected || !this.active || this.#scope) return;
    this.#baseline ??= this.#draft();
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<RefundDraft>({
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => this.#comparable(a) === this.#comparable(b),
      restore: (value) => {
        this.typedAmountValue = value.amount;
        this.reasonId = value.reasonId;
        this.note = value.note;
        this.#ways.way = value.way;
        this.#ways.note = value.outsideNote;
        this.#delivery.draft = value.receipt;
        this.requestUpdate();
      },
    });
    this.#scope?.commit(this.#baseline);
  }

  #canGivePart(amount: string | null): amount is string {
    return (
      amount !== null &&
      compareDecimal(decimal(amount), decimal("0")) > 0 &&
      compareDecimal(decimal(amount), decimal(this.#left().applied)) < 0
    );
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  #left(): { applied: string; tip: string; total: string } {
    const left = { ...refundableOf(this.payment) };
    if (this.overpaid?.destinations) left.applied = this.overpaid.excess;
    const most = this.overpaid ? this.overpaid.excessOnly && this.overpaid.excess : this.#excess;
    if (most) {
      if (compareDecimal(decimal(left.applied), decimal(most)) > 0) left.applied = most;
      left.tip = "0.00";
    }
    if (
      this.#appliedLimit !== null &&
      compareDecimal(decimal(left.applied), decimal(this.#appliedLimit)) > 0
    )
      left.applied = this.#appliedLimit;
    return {
      ...left,
      total: moneyPlus(left.applied, left.tip),
    };
  }

  #reduction() {
    return subtractDecimal(decimal(this.#openingLimit), decimal(this.#most()));
  }

  #opensOn(): string {
    if (this.overpaid || this.#excess !== null)
      return (this.overpaid && this.overpaid.excess !== "0.00" && this.suggested) || "";
    if (this.suggested && compareDecimal(this.#reduction(), decimal("0")) > 0) {
      const left = subtractDecimal(decimal(this.suggested), this.#reduction());
      return compareDecimal(left, decimal("0")) > 0 ? toScale(left, MONEY_SCALE) : "";
    }
    return this.#canGivePart(this.suggested) ? this.suggested : this.#left().total;
  }

  #amountShown(): string {
    return this.typedAmountValue ?? this.#opensOn();
  }

  #most(): string {
    const { applied, total } = this.#left();
    return this.overpaid ? applied : total;
  }

  #requested(): string | null {
    return refundAmount(this.#amountShown(), this.#most());
  }

  #giving(): { applied: string; tip: string; error: string } {
    const amount = this.#ways.partAmount();
    if (amount === null) return { applied: "0.00", tip: "0.00", error: this.#amountInvalid() };
    const { applied, tip, total } = this.#left();
    if (compareDecimal(decimal(amount), decimal(total)) === 0) return { applied, tip, error: "" };
    const takesTip = compareDecimal(decimal(amount), decimal(applied)) > 0;
    const error = takesTip ? codeMessage("bill.refund_exceeds_payment") : "";
    return { applied: amount, tip: "0.00", error };
  }

  #reason(): AdjustmentReason | undefined {
    return voidReasons(this.reasons).find((reason) => reason.id === this.reasonId);
  }

  #usesOverpaidReason(): boolean {
    if (!this.overpaid || this.overpaid.excess === "0.00") return false;
    const amount = this.#ways.partAmount();
    return amount === null || compareDecimal(decimal(amount), decimal(this.overpaid.excess)) <= 0;
  }

  #ask(): RefundAsk {
    const giving = this.#giving();
    const chosen = this.#reason();
    const reason = chosen?.noteRequired ? this.note.trim() : (chosen?.name ?? "");
    const fixedReason = this.#usesOverpaidReason();
    return {
      appliedAmount: giving.applied,
      tipAmount: giving.tip,
      reason: fixedReason ? "Overpaid" : reason,
      ...(this.#cash() && this.#drawer.request),
      ...(fixedReason && { overpaid: true }),
      ...this.#ways.ask(),
    };
  }

  #cash(): boolean {
    return this.#ways.way === "cash";
  }

  #approval(): boolean {
    const cash = this.payment.method !== "card" || this.#ways.cashPayout();
    if (cash && compareDecimal(decimal(this.#giving().tip), decimal("0")) > 0)
      return this.needsApproval.tipInCash ?? this.needsApproval.cash;
    return this.needsApproval[cash ? "cash" : "card"];
  }

  #nextStep(): TemplateResult | typeof nothing {
    const approval = this.#approval();
    if (this.payment.entry !== "manual" || this.#ways.way !== "card") return nothing;
    const key = approval ? "bill_refund.terminal_next" : "bill_refund.terminal_next_no_pin";
    return html`<p class="muted" data-refund-next>${t(key)}</p>`;
  }

  #amountInvalid(): string {
    return refundAmountInvalid(this.#most());
  }

  #ownErrors(): Map<Field, string> {
    const errors = new Map<Field, string>();
    const { error } = this.#giving();
    if (error) errors.set("amount", this.typedAmountValue?.trim() === "" ? EMPTY_REQUIRED : error);
    const reason = this.#reason();
    if (this.#usesOverpaidReason()) return errors;
    if (!reason) errors.set("reason", EMPTY_REQUIRED);
    else if (!reason.noteRequired && reason.name.length > REASON_MAX)
      errors.set("reason", t("bill_refund.reason_long"));
    else if (reason.noteRequired && this.note.trim() === "") errors.set("note", EMPTY_REQUIRED);
    else if (reason.noteRequired && this.note.trim().length > REASON_MAX)
      errors.set("note", t("bill_refund.reason_long"));
    return errors;
  }

  #refusalField(): Field | null {
    const refusal = this.shownRefusal;
    if (refusal === null) return null;
    const invalid = refusal.code === "management.request_invalid";
    if (invalid && refusal.field === "reason")
      return this.#reason()?.noteRequired ? "note" : "reason";
    const aboutAmount =
      refusal.code === "bill.refund_exceeds_payment" ||
      (invalid && (refusal.field === "appliedAmount" || refusal.field === "tipAmount"));
    return aboutAmount && !this.terminal ? "amount" : null;
  }

  #refusalText(refusal: DialogRefusal): string {
    if (refusal.text !== undefined) return refusal.text;
    if (refusal.code === "network") return t("bill_refund.unconfirmed");
    if (refusal.code === "approvers") return t("bill_refund.approvers_failed");
    return refusedOnBill(
      refusal.billLabel,
      recoveryRefusalText(refusal) ??
        cashPayoutRefusal(refusal.code) ??
        codeMessage(refusal.code, undefined, refusal),
    );
  }

  #fieldErrors(own: ReadonlyMap<Field, string>): Map<Field, string> {
    const errors = new Map(own);
    const field = this.#refusalField();
    if (field !== null) errors.set(field, this.#refusalText(this.shownRefusal!));
    return errors;
  }

  #bottomMessage(offline = false): string {
    const refusal = this.listed && this.shownRefusal?.code === "network" ? null : this.shownRefusal;
    if (refusal !== null && this.#refusalField() === null) return this.#refusalText(refusal);
    return (!offline && this.#cash() && this.#drawer.error) || maybeRefunded(this.inDoubt);
  }

  #changed(...fields: Field[]): void {
    this.#scope?.changed();
    const shown = this.#refusalField();
    if (shown !== null && fields.includes(shown)) this.shownRefusal = null;
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #continue(): Promise<void> {
    if (this.deliveryWait?.(this.#ask())) return;
    if (!this.isConnected || !this.active || this.busy) return;
    this.#feedback.press();
    this.shownRefusal = null;
    if (this.#ownErrors().size > 0) {
      await this.#feedback.focus(this.shadowRoot!);
      return;
    }
    if (this.#cash() && !this.#drawer.valid(this.drawerApi)) return;
    if (!this.#delivery.valid()) return;
    const receipt = this.#delivery.choice;
    this.#emit("bill-refund-continue", {
      ...this.#ask(),
      ...(receipt && { receipt }),
    } satisfies RefundPress);
  }

  #confirmTerminal(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    this.shownRefusal = null;
    this.#emit("bill-refund-continue", {
      ...this.#ask(),
      manualConfirmed: true,
    } satisfies RefundAsk);
  }

  override render() {
    const ask = this.terminal ? this.#ask() : null;
    const step = this.terminal ? this.#terminalStep() : this.#form();
    const body = html`
      <div
        class="body"
        ?data-compact=${this.#keys.compactKeys && !this.terminal}
        ?data-tightest=${this.#keys.tightest}
        ?data-tight=${this.#keys.tight && !this.terminal && (!this.overpaid || this.#usesOverpaidReason())}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      >
        ${this.billId ? keyed(ask ? null : this.refusal, html`${terminalNotice(this.noticeApi, this.billId, currentLocale(), ask ? moneyPlus(ask.appliedAmount, ask.tipAmount) : undefined)}`) : nothing}
        <span data-refund-limit role="status">${this.#limitNotice}</span>
        ${payNotice(this.devices?.notice ?? null)}
        ${this.overpaid && !this.terminal ? nothing : refundNotice(this.previous)}
        ${this.overpaid ? (this.overpaid.destinations ? nothing : this.#payments(this.overpaid.payments)) : this.#summary(this.payment)}
        ${step.fields}
      </div>
    `;
    if (this.overpaid) {
      const heading = this.#usesOverpaidReason()
        ? fill(t("bill_refund.overpaid_title"), {
            amount: this.#money(this.overpaid.excess),
            bill: this.overpaid.bill,
          })
        : t("bill_refund.title");
      return html`<wt-step-sheet
        ${trackDialog()}
        modal
        form-layout
        .open=${this.active}
        .busy=${this.busy}
        .ariaLabel=${heading}
        .closeLabel=${t("bill_refund.close")}
        @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: WtStepSheetDismissReason }>) => {
          event.stopPropagation();
          void this.#dismissSheet(event.detail.reason);
        }}
      >
        <h2 class="sheet-title" slot="heading">${heading}</h2>
        ${this.#devices("heading")} ${body}${step.actions}
      </wt-step-sheet>`;
    }
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      .open=${this.active}
      .heading=${t("bill_refund.title")}
      .dismissible=${!this.busy}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => void this.#closed(event)}
    >
      ${this.#devices("help")}${body}${step.actions}
    </wt-dialog>`;
  }

  #devices(slot: string) {
    return this.devices
      ? html`<div slot=${slot}>${renderDeviceSheet(this, this.devices, this.busy)}</div>`
      : nothing;
  }

  #summary(payment: BillPaymentView): TemplateResult {
    const { applied, tip, held = "0.00" } = payment;
    const amount = (value: string) => html`<dd>${this.#money(value)}</dd>`;
    return html`<dl class="summary" data-refund-payment>
      <div>
        <dt>${t("bill_pay.method")}</dt>
        <dd>${t(payment.fromTip ? "bill_pay.tip" : PAYMENT_METHODS[payment.method])}</dd>
      </div>
      <div>
        <dt>${t("bill_pay.paid")}</dt>
        ${amount(moneyPlus(applied, held))}
      </div>
      ${
        isZeroDecimal(decimal(tip))
          ? nothing
          : html`<div>
              <dt>${t("bill_pay.tip")}</dt>
              ${amount(tip)}
            </div>`
      }
    </dl>`;
  }

  /** A booking's payment was paid on the day of its own receipt, not when it came onto the bill. */
  #paid(payment: BillPaymentView): string {
    const day = payment.ticket?.issuedOn;
    const when =
      payment.method !== "booking_advance"
        ? clockTime(Date.parse(payment.receivedAt ?? payment.createdAt))
        : day && formatAbsoluteDate(day, currentLocale(), "UTC").replaceAll(" ", "\u00a0");
    const amount = this.#money(paymentTotal(payment));
    const paid = fill(t("bill_refund.payment_paid"), { amount });
    return when ? `${paid} · ${when}` : paid;
  }

  #payments(payments: readonly BillPaymentView[]): TemplateResult {
    const row = (payment: BillPaymentView, current: boolean) =>
      html`<wt-answer-row
        data-refund-payment-choice=${payment.id}
        .current=${current}
        .disabled=${this.busy || this.terminal}
        .paymentIcon=${payment.method === "booking_advance" ? "calendar" : payment.method}
        .label=${
          payment.cardLast4
            ? fill(t("bill_refund.card_digits"), { last4: payment.cardLast4 })
            : t(payment.fromTip ? "bill_pay.tip" : PAYMENT_METHODS[payment.method])
        }
        .description=${[this.#paid(payment), ...refundLines([this.recordedPayments?.find((p) => p.id === payment.id) ?? payment], currentLocale(), this.timeZone)].join("\n")}
        @click=${() => {
          if (!current) this.#emit("bill-refund-payment", payment);
        }}
      ></wt-answer-row>`;
    const others = payments.filter(({ id }) => id !== this.payment.id);
    return html`${row(this.payment, true)}${
      others.length
        ? html`<div class="payment-options">
            <p>${t("bill_refund.choose_payment")}</p>
            <div>${others.map((payment) => row(payment, false))}</div>
          </div>`
        : nothing
    }`;
  }

  #cancelButton(): TemplateResult {
    return html`<wt-button
      slot="cancel"
      variant="secondary"
      data-refund-close
      .disabled=${this.busy}
      @click=${() => this.#cancel()}
    >
      ${t("action.cancel")}
    </wt-button>`;
  }

  #form(): { fields: TemplateResult; actions: TemplateResult } {
    const own = this.#feedback.attempted ? this.#ownErrors() : new Map<Field, string>();
    const { applied, tip, error } = this.#giving();
    if (error && this.typedAmountValue && compareDecimal(this.#reduction(), decimal("0")) > 0)
      own.set("amount", error);
    const errors = this.#fieldErrors(own);
    const giving = error ? null : moneyPlus(applied, tip);
    const fixedReason = this.#usesOverpaidReason();
    const wait = this.deliveryWait?.(this.#ask());
    const offline = !fixedReason && this.reasonsFailure === "box-unreachable";
    const combined = offline && wait?.failure === "box-unreachable";
    const panel = offline || wait?.failure === "box-unreachable";
    const retry = (receipt = true) =>
      this.#drawer.retryWith(this.drawerApi, receipt ? wait?.retry() : undefined);
    const reason = fixedReason
      ? nothing
      : reasonPicker({
          reasons: this.reasons,
          reasonsLoading: this.reasonsLoading || (combined && wait.loading),
          reasonsFailure: this.reasonsFailure,
          reasonId: this.reasonId,
          note: this.note,
          disabled: this.busy,
          reasonError: errors.get("reason") ?? "",
          noteError: errors.get("note") ?? "",
          onReason: (reasonId) => {
            if (!this.isConnected || !this.active || this.busy) return;
            this.reasonId = reasonId;
            this.note = "";
            this.#changed("reason", "note");
          },
          onNote: (note) => {
            if (!this.isConnected || !this.active || this.busy) return;
            this.note = note;
            this.#changed("note");
          },
          onRetry: () =>
            this.isConnected && this.active && !this.busy
              ? Promise.all([this.retryReasons?.(), offline && retry(combined)])
              : undefined,
        });
    const amount = this.#amountEntry(errors.get("amount"));
    this.#drawer.uncounted = this.#ways.uncounted(giving ?? this.#most());
    const locked = this.busy || !!this.unanswered?.drawer;
    const drawer = this.#drawer.field(locked, this.#feedback.attempted);
    const delivery = combined
      ? nothing
      : this.#delivery.render(wait?.failure === "box-unreachable" ? { ...wait, retry } : wait);
    const fields = html`${this.overpaid ? amount.field : nothing} ${reason}
    ${this.#ways.render(giving ?? this.#most(), drawer, delivery !== nothing)} ${delivery}
    ${this.overpaid?.destinations ? nothing : this.#nextStep()}
    ${this.overpaid ? nothing : amount.field}${amount.pad}`;
    const actions = html`<wt-form-actions
      slot=${this.overpaid ? nothing : "footer"}
      .error=${this.#bottomMessage(panel)}
    >
      ${this.overpaid && this.previous ? html`<div slot="above">${refundNotice(this.previous)}</div>` : nothing}
      ${
        this.overpaid?.destinations
          ? leftToRefund(giving && subtractDecimal(decimal(this.overpaid.excess), decimal(giving)))
          : nothing
      }
      ${payRefusal(this.devices?.notice ?? null, "above")} ${recoveryLink(this.shownRefusal)}
      ${this.#cancelButton()}
      <wt-button
        variant=${fixedReason || (this.#reason() && !this.reasonsLoading) ? "primary" : "secondary"}
        data-refund-continue
        ${ignoreEarlyPress()}
        .loading=${(wait?.loading && !wait.failure) || this.busy || (!panel && this.#cash() && this.#drawer.loading)}
        .disabled=${!!wait || (this.#cash() && this.#drawer.blocked(this.#feedback.attempted)) || this.busy || own.size > 0 || this.#delivery.blocked}
        @click=${() => void this.#continue()}
      >
        ${
          giving === null
            ? t("bill_pay.refund")
            : t(
                this.#ways.way === "outside_waitron"
                  ? "bill_refund.record_outside"
                  : "bill_refund.continue",
              ).replace("{amount}", () => this.#money(giving))
        }
      </wt-button>
    </wt-form-actions>`;
    return { fields, actions: this.overpaid ? refundFooter(actions) : actions };
  }

  #enter(event: KeyboardEvent): void {
    submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]"));
  }

  #amountEntry(error: string | undefined) {
    return amountEntry({
      name: "amount",
      label: t("bill_refund.amount"),
      compact: this.#keys.compactKeys,
      wideField: true,
      required: true,
      value: this.#amountShown(),
      padValue: this.typedAmountValue ?? "",
      error: error ?? "",
      disabled: this.busy,
      change: (event) => {
        event.stopPropagation();
        if (!this.isConnected || !this.active || this.busy) return;
        this.#limitNotice = "";
        this.typedAmountValue = event.detail.value;
        this.#changed("amount");
      },
      enter: () => {
        if (this.typedAmountValue !== null)
          pressIfEnabled(this.shadowRoot!.querySelector("[data-refund-continue]"));
      },
    });
  }

  #terminalStep(): { fields: TemplateResult; actions: TemplateResult } {
    const ask = this.#ask();
    const amount = moneyPlus(ask.appliedAmount, ask.tipAmount);
    const fields = html`<p class="instruction" data-refund-terminal>
      ${t(this.#approval() ? "bill_refund.terminal" : "bill_refund.terminal_no_pin").replace(
        "{amount}",
        () => this.#money(amount),
      )}
    </p>`;
    const actions = html`<wt-form-actions slot="footer" .error=${this.#bottomMessage()}
      >${payRefusal(this.devices?.notice ?? null, "above")} ${recoveryLink(this.shownRefusal)}
      ${this.#cancelButton()}
      <wt-button
        variant="primary"
        data-refund-terminal-done
        ${ignoreEarlyPress()}
        .loading=${this.busy}
        .disabled=${this.busy}
        @click=${() => this.#confirmTerminal()}
      >
        ${t("bill_refund.terminal_done")}
      </wt-button>
    </wt-form-actions>`;
    return { fields, actions };
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-bill-refund-dialog": TillBillRefundDialog;
  }
}

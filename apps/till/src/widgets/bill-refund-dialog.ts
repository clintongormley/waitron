import { keyed } from "lit/directives/keyed.js";
import { terminalNotice } from "@waitron/ui";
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
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import {
  baseStyles,
  FormFeedback,
  PAYMENT_METHODS,
  submitOnEnter,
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
import { choiceStackStyles } from "./choice-styles.js";
import { trackDialog } from "./track-dialog.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { DialogKeysFit } from "./compact-keys.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { clockTime, currentLocale, fill, refusedOnBill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { AdjustmentReason, BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { refundChoices, refundFooter } from "./give-back-lines.js";
import { cashPayoutRefusal, RefundDrawer, type DrawerRead } from "./refund-payout.js";
import { reasonPicker, voidReasons } from "./reason-picker.js";
import {
  REASON_MAX,
  moneyPlus,
  refundableOf,
  typedAmount,
  type DialogRefusal,
  type RefundAsk,
  type RefundPress,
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
  howMuch: "whole" | "part";
  amount: string;
  reasonId: string;
  note: string;
  cashInstead: boolean;
  receipt: RefundDeliveryDraft;
};

@customElement("till-bill-refund-dialog")
export class TillBillRefundDialog extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
    baseStyles,
    paymentTakenStyles,
    choiceStackStyles,
    firstReadNoticeStyles,
    billRefundSheetTitleStyles,
    payNoticeStyles,
    deviceSheetHeadingStyles,
    css`
      .sheet-title {
        flex: 1;
        min-inline-size: 0;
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

      /* With compact keys under a part amount the window is short of room. */
      .body[data-compact] {
        gap: var(--wt-space-3);
      }

      @media not all and ${unsafeCSS(PHONE_WIDTH)} {
        wt-dialog .body[data-compact] {
          gap: var(--wt-space-1);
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

      wt-step-sheet .choice input[type="radio"] {
        appearance: none;
        box-sizing: border-box;
        inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
        block-size: calc(var(--wt-space-4) + var(--wt-space-1));
        margin: 0;
        border: var(--wt-field-line-width-active) solid var(--wt-color-text-muted);
        border-radius: var(--wt-radius-full);
        background: transparent;
      }

      wt-step-sheet .choice input[type="radio"]:checked {
        border-color: var(--wt-color-primary);
        background: radial-gradient(circle, var(--wt-color-primary) 35%, transparent 36%);
      }

      wt-step-sheet .choice input[type="radio"]:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      @media (forced-colors: active) {
        wt-step-sheet .choice input[type="radio"] {
          appearance: auto;
        }
      }

      .payment-options {
        display: grid;
        gap: var(--wt-space-2);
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

      /* The compact keys take the column's width, lined up with the fields above. */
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

      [data-left] {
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

  @property({ attribute: false }) payment!: BillPaymentView;
  @property({ attribute: false }) noticeApi!: Pick<
    import("../api/client.js").TillApi,
    "terminalRefund"
  >;
  @property({ attribute: false }) drawerApi?: DrawerRead;
  @property({ attribute: false }) drawerLocked = false;
  readonly #drawer = new RefundDrawer(this, () => {
    if (this.shownRefusal?.code === "waiter_float.refund_at_till") this.shownRefusal = null;
  });
  @property() billId = "";
  @property({ type: Boolean }) terminal = false;
  @property({ type: Boolean }) takesCash = false;
  @property({ attribute: false }) refusal: DialogRefusal | null = null;
  @property({ type: Boolean }) busy = false;
  /** An amount offered as the part to give back, when this payment can give that part: the
   * dialog opens on it. */
  @property() suggested: string | null = null;
  @property({ attribute: false }) overpaid?: {
    excess: string;
    bill: string;
    payments: readonly BillPaymentView[];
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

  @property({ attribute: false }) receiptOffer: RefundReceiptOffer | null = null;
  @property({ attribute: false }) devices?: PayDeviceSheetInputs;

  @state() private howMuch: "whole" | "part" = "whole";
  @state() private typedAmountValue = "";
  /** Until the first key, the keypad replaces the amount filled in, and a stray Enter refunds
   * nothing. */
  #amountTyped = false;
  @state() private reasonId = "";
  @state() private note = "";
  @state() private cashInstead = false;
  readonly #feedback = new FormFeedback(this);
  readonly #keys = new DialogKeysFit(this, () => (this.overpaid ? null : this.#amountInvalid()));
  readonly #delivery = new BillRefundDelivery(
    this,
    () => (this.#part() ? this.#partAmount() : this.#left().applied),
    () => this.#scope?.changed(),
  );
  /** The refusal still shown: it goes when the field it names changes, or at the next request. */
  @state() private shownRefusal: DialogRefusal | null = null;

  @state() private active = true;
  #scope?: DraftScope<RefundDraft>;
  #leave?: LeaveCoordinator;
  #baseline?: RefundDraft;
  #paymentId?: string;
  #appliedLimit: string | null = null;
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
      howMuch: this.howMuch,
      amount: this.typedAmountValue,
      reasonId: this.reasonId,
      note: this.note,
      cashInstead: this.cashInstead,
      receipt: this.#delivery.draft,
    };
  }

  #comparable(value: RefundDraft): string {
    const part = value.howMuch === "part";
    const amount = part ? typedAmount(value.amount) : null;
    return JSON.stringify({
      part,
      amount: part
        ? amount === null
          ? { invalid: value.amount }
          : toScale(decimal(amount), MONEY_SCALE)
        : null,
      reasonId: value.reasonId,
      note: value.note.trim(),
      cashInstead: value.cashInstead,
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
      this.howMuch = "whole";
      this.typedAmountValue = "";
      this.#amountTyped = false;
      this.reasonId = "";
      this.note = "";
      this.cashInstead = this.overpaid?.destinations
        ? this.#offers()[0]?.method === "cash"
        : this.takesCash && this.payment.method === "card";
      this.#delivery.clear();
      this.#feedback.reset();
      this.active = true;
    }
    const stale = changed.has("refusal") && this.refusal?.code === "drawer.assignment_changed";
    if (switched || stale || changed.has("drawerApi") || changed.has("takesCash"))
      void this.#drawer.load(this.takesCash ? this.drawerApi : undefined, stale);
    if (changed.has("refusal")) {
      this.shownRefusal = stale ? null : this.refusal;
      if (this.overpaid && this.refusal?.applied !== undefined)
        this.#appliedLimit = typedAmount(this.refusal.applied);
    }
    const prefill = this.overpaid
      ? switched || (changed.has("suggested") && !!this.overpaid.destinations)
      : changed.has("suggested") && this.suggested !== null && this.#canGivePart(this.suggested);
    if (prefill) {
      this.howMuch = "part";
      this.typedAmountValue = this.suggested ?? "";
      this.#amountTyped = false;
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
        this.howMuch = value.howMuch;
        this.typedAmountValue = value.amount;
        this.#amountTyped = false;
        this.reasonId = value.reasonId;
        this.note = value.note;
        this.cashInstead = value.cashInstead;
        this.#delivery.draft = value.receipt;
        this.requestUpdate();
      },
    });
    this.#scope?.commit(this.#baseline);
  }

  /** Whether `amount` is a part this payment can give: above zero, and below what is left of it. */
  #canGivePart(amount: string): boolean {
    return (
      compareDecimal(decimal(amount), decimal("0")) > 0 &&
      compareDecimal(decimal(amount), decimal(this.#left().applied)) < 0
    );
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  #left(): { applied: string; tip: string; total: string } {
    const left = refundableOf(this.payment);
    if (this.overpaid?.destinations) left.applied = this.overpaid.excess;
    if (this.overpaid?.excessOnly) {
      if (compareDecimal(decimal(left.applied), decimal(this.overpaid.excess)) > 0)
        left.applied = this.overpaid.excess;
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

  #part(): boolean {
    return this.howMuch === "part";
  }

  /** The part typed, at the money scale, or null when it is not a part this payment can give. */
  #requested(): string | null {
    const typed = typedAmount(this.typedAmountValue);
    if (typed === null) return null;
    const amount = decimal(typed);
    if (
      compareDecimal(amount, decimal("0")) <= 0 ||
      compareDecimal(amount, decimal(this.#left().applied)) > 0
    )
      return null;
    return toScale(amount, MONEY_SCALE);
  }

  #offers() {
    return (this.overpaid?.destinations ?? []).filter(
      (offer) => offer.method === "card" || this.takesCash,
    );
  }

  #selected() {
    return this.#offers().find((offer) =>
      this.cashInstead && this.takesCash
        ? offer.method === "cash"
        : offer.method === "card" && offer.paymentId === this.payment.id,
    );
  }

  #partAmount(): string | null {
    const requested = this.#requested();
    if (!this.overpaid?.destinations || !requested) return requested;
    const offer = this.#selected();
    if (!offer?.available) return null;
    return compareDecimal(decimal(requested), decimal(offer.maximum)) > 0
      ? offer.maximum
      : requested;
  }

  #reason(): AdjustmentReason | undefined {
    return voidReasons(this.reasons).find((reason) => reason.id === this.reasonId);
  }

  #usesOverpaidReason(): boolean {
    if (!this.overpaid || this.overpaid.excess === "0.00") return false;
    const amount = this.#partAmount();
    return amount === null || compareDecimal(decimal(amount), decimal(this.overpaid.excess)) <= 0;
  }

  #ask(): RefundAsk {
    const left = this.#left();
    const chosen = this.#reason();
    const reason = chosen?.noteRequired ? this.note.trim() : (chosen?.name ?? "");
    const fixedReason = this.#usesOverpaidReason();
    return {
      appliedAmount: this.#part() ? this.#partAmount()! : left.applied,
      tipAmount: this.#part() ? "0.00" : left.tip,
      reason: fixedReason ? "Overpaid" : reason,
      ...(this.#cash() && this.#drawer.request),
      ...(fixedReason && { overpaid: true }),
      ...(this.#cashPayout() && { cashInstead: true }),
    };
  }

  #cashPayout(): boolean {
    return this.cashInstead && this.takesCash && this.payment.method === "card";
  }

  #cash() {
    return this.payment.method !== "card" || this.#cashPayout();
  }

  #approval(): boolean {
    const cash = this.#cash();
    if (cash && !this.#part() && compareDecimal(decimal(this.#left().tip), decimal("0")) > 0)
      return this.needsApproval.tipInCash ?? this.needsApproval.cash;
    return this.needsApproval[cash ? "cash" : "card"];
  }

  #nextStep(): TemplateResult | typeof nothing {
    const approval = this.#approval();
    if (
      this.#cashPayout() ||
      (this.takesCash && this.payment.method === "card" && this.payment.entry !== "manual")
    )
      return nothing;
    if (this.payment.entry !== "manual") return nothing;
    const key = approval ? "bill_refund.terminal_next" : "bill_refund.terminal_next_no_pin";
    return html`<p class="muted" data-refund-next>${t(key)}</p>`;
  }

  #amountInvalid(): string {
    return t("bill_refund.amount_invalid").replace("{amount}", () =>
      this.#money(this.#left().applied),
    );
  }

  #ownErrors(): Map<Field, string> {
    const errors = new Map<Field, string>();
    if (this.#part() && this.#partAmount() === null) errors.set("amount", this.#amountInvalid());
    const reason = this.#reason();
    if (this.#usesOverpaidReason()) return errors;
    if (!reason) errors.set("reason", t("adjust.reason_required"));
    else if (!reason.noteRequired && reason.name.length > REASON_MAX)
      errors.set("reason", t("bill_refund.reason_long"));
    else if (reason.noteRequired && this.note.trim() === "")
      errors.set("note", t("adjust.note_required"));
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
    // With the whole payment given back there is no amount field to put it under.
    const aboutAmount =
      refusal.code === "bill.refund_exceeds_payment" ||
      (invalid && (refusal.field === "appliedAmount" || refusal.field === "tipAmount"));
    return aboutAmount && this.#part() ? "amount" : null;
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

  #bottomMessage(): string {
    if (this.#cash() && this.#drawer.error) return this.#drawer.error;
    return this.shownRefusal !== null && this.#refusalField() === null
      ? this.#refusalText(this.shownRefusal)
      : "";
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
        ?data-overpaid=${!this.terminal && this.#usesOverpaidReason()}
        ?data-compact=${this.#keys.compactKeys && !this.terminal && this.howMuch === "part"}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      >
        ${this.billId ? keyed(ask ? null : this.refusal, html`${terminalNotice(this.noticeApi, this.billId, currentLocale(), ask ? moneyPlus(ask.appliedAmount, ask.tipAmount) : undefined)}`) : nothing}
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
    const amount = (value: string) => html`<dd>${this.#money(value)}</dd>`;
    return html`<dl class="summary" data-refund-payment>
      <div>
        <dt>${t("bill_pay.method")}</dt>
        <dd>${t(PAYMENT_METHODS[payment.method])}</dd>
      </div>
      <div>
        <dt>${t("bill_pay.applied")}</dt>
        ${amount(payment.applied)}
      </div>
      <div>
        <dt>${t("bill_pay.tip")}</dt>
        ${amount(payment.tip)}
      </div>
    </dl>`;
  }

  /** A booking's payment was paid on the day of its own receipt, not when it came onto the bill. */
  #paid(payment: BillPaymentView): string {
    const day = payment.ticket?.issuedOn;
    const when =
      payment.method !== "booking_advance"
        ? clockTime(Date.parse(payment.receivedAt ?? payment.createdAt))
        : day && formatAbsoluteDate(day, currentLocale(), "UTC").replaceAll(" ", "\u00a0");
    const amount = this.#money(moneyPlus(payment.applied, payment.tip));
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
            : t(PAYMENT_METHODS[payment.method])
        }
        .description=${this.#paid(payment)}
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

  #paymentMethods(most: string, afterCash?: TemplateResult) {
    const destinations = this.overpaid?.destinations;
    const here = { maximum: most, available: true, reason: null };
    const toCard = { ...here, method: "card" as const, paymentId: this.payment.id };
    const offers: RefundDestination[] = destinations
      ? this.#offers()
      : [{ ...here, method: "cash" }, ...(this.payment.method === "card" ? [toCard] : [])];
    const requested = destinations ? this.#requested() : null;
    return refundChoices(
      offers,
      this.overpaid?.payments ?? [this.payment],
      this.cashInstead && this.takesCash ? "cash" : this.payment.id,
      this.busy,
      (offer) => {
        this.cashInstead = offer.method === "cash";
        this.#appliedLimit = null;
        this.shownRefusal = null;
        const payment = this.overpaid?.payments.find((p) => p.id === offer.paymentId);
        if (payment && payment.id !== this.payment.id) this.#emit("bill-refund-payment", payment);
        this.#scope?.changed();
      },
      requested,
      afterCash,
    );
  }

  #form(): { fields: TemplateResult; actions: TemplateResult } {
    const own = this.#feedback.attempted ? this.#ownErrors() : new Map<Field, string>();
    const errors = this.#fieldErrors(own);
    const left = this.#left();
    const giving = this.#part() ? this.#partAmount() : left.total;
    const fixedReason = this.#usesOverpaidReason();
    const reason = fixedReason
      ? nothing
      : reasonPicker({
          reasons: this.reasons,
          reasonsLoading: this.reasonsLoading,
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
            this.isConnected && this.active && !this.busy ? this.retryReasons?.() : undefined,
        });
    const amount = this.howMuch === "part" ? this.#amountEntry(errors.get("amount")) : undefined;
    const drawer = this.#drawer.field(this.busy || this.drawerLocked, this.#feedback.attempted);
    const fields = html`${this.#howMuch()} ${this.overpaid ? amount?.field : nothing} ${reason}
    ${
      this.overpaid?.destinations || (this.takesCash && this.payment.method !== "cash")
        ? this.#paymentMethods(giving ?? left.applied, drawer)
        : drawer
    }
    ${this.#delivery.render()} ${this.overpaid?.destinations ? nothing : this.#nextStep()}
    ${this.overpaid ? nothing : amount?.field}${amount?.pad}`;
    const noCash = this.overpaid?.destinations && !this.#offers().length;
    const actions = html`<wt-form-actions
      slot=${this.overpaid ? nothing : "footer"}
      .error=${noCash ? t("give_back.uw_no_cash") : this.#bottomMessage()}
    >
      ${this.overpaid && this.previous ? html`<div slot="above">${refundNotice(this.previous)}</div>` : nothing}
      ${
        this.overpaid?.destinations &&
        giving &&
        compareDecimal(decimal(giving), decimal(this.overpaid.excess)) < 0
          ? html`<p slot="above" class="muted" data-left>
              ${fill(t("give_back.uw_left"), { amount: this.#money(subtractDecimal(decimal(this.overpaid.excess), decimal(giving))) })}
            </p>`
          : nothing
      }
      ${payRefusal(this.devices?.notice ?? null, "above")} ${recoveryLink(this.shownRefusal)}
      ${this.#cancelButton()}
      <wt-button
        variant=${fixedReason || (this.#reason() && !this.reasonsLoading) ? "primary" : "secondary"}
        data-refund-continue
        ${ignoreEarlyPress()}
        .loading=${this.busy || (this.#cash() && this.#drawer.loading)}
        .disabled=${(this.#cash() && this.#drawer.blocked(this.#feedback.attempted)) || noCash || this.busy || own.size > 0 || this.#delivery.blocked}
        @click=${() => void this.#continue()}
      >
        ${
          giving === null
            ? t("bill_pay.refund")
            : t("bill_refund.continue").replace("{amount}", () => this.#money(giving))
        }
      </wt-button>
    </wt-form-actions>`;
    return { fields, actions: this.overpaid ? refundFooter(actions) : actions };
  }

  #enter(event: KeyboardEvent): void {
    submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]"));
  }

  #howMuch(): TemplateResult | typeof nothing {
    const left = this.#left();
    const whole =
      compareDecimal(decimal(left.tip), decimal("0")) > 0
        ? t("bill_refund.whole_tip")
            .replace("{amount}", () => this.#money(left.total))
            .replace("{tip}", () => this.#money(left.tip))
        : t("bill_refund.whole").replace("{amount}", () => this.#money(left.total));
    const option = (value: "whole" | "part", label: string) =>
      html`<label class="option">
        <input
          type="radio"
          name="howMuch"
          .value=${value}
          .checked=${this.howMuch === value}
          @change=${(event: Event) => {
            event.stopPropagation();
            if (!this.isConnected || !this.active || this.busy) return;
            this.howMuch = value;
            this.#scope?.changed();
          }}
        />
        <span>${label}</span>
      </label>`;
    if (this.overpaid) return nothing;
    return html`<fieldset class="choice" data-refund-how-much ?disabled=${this.busy}>
      <legend>${t("bill_refund.how_much")}</legend>
      <div class="options">${option("whole", whole)} ${option("part", t("bill_refund.part"))}</div>
    </fieldset>`;
  }

  #amountEntry(error: string | undefined) {
    return amountEntry({
      name: "amount",
      label: t("bill_refund.amount"),
      compact: this.#keys.compactKeys,
      wideField: true,
      required: true,
      value: this.typedAmountValue,
      padValue: this.#amountTyped ? this.typedAmountValue : "",
      error: error ?? "",
      disabled: this.busy,
      change: (event) => {
        event.stopPropagation();
        if (!this.isConnected || !this.active || this.busy) return;
        this.typedAmountValue = event.detail.value;
        this.#amountTyped = true;
        this.#changed("amount");
      },
      enter: () => {
        if (this.#amountTyped)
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

import { quietTipBreakdown } from "./quiet-pay.js";
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { submitOnEnter } from "@waitron/ui";
import { addDecimal, decimal, formatMoney, type Decimal } from "@waitron/shared";
import type { TillActiveReader } from "../api/device-session-api.js";
import type { BillBalance, OutsideCardDetails } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, t } from "../i18n/t.js";
import { payPaneInsets } from "../screens/table-action-panel-placement.js";
import { typedAmount } from "../state/bill-payment.js";
import { DemoReaderStep, readerStopControl, readerStopPending } from "./card-waiting.js";
import { outsideCardFields, outsideCardValues } from "./outside-card.js";
import { AmountFeedback } from "./till-amount-entry.js";
import { pendingCheck } from "./payment-taken.js";
import { tipEntry } from "./tender-pay-tip.js";
import type { CollectCardDetail, ConfirmPaymentDetail, TillTenderPay, View } from "./tender-pay.js";
import "./reader-picker.js";
import { trackDialog } from "./track-dialog.js";
import { ignoreEarlyPress, ignoreHeldKey } from "./reason-steps.js";

export { typedAmountEntryStyles } from "./till-amount-entry.js";

interface TenderPayCardOptions {
  host: TillTenderPay;
  view: View;
  refEntry: string;
  outside: OutsideCardDetails;
  tipEntry: string;
  getTipTyped: () => boolean;
  setTipTyped: (value: boolean) => void;
  getChosenReaderId: () => string | undefined;
  setChosenReaderId: (value: string) => void;
  getPickingReader: () => boolean;
  setPickingReader: (value: boolean) => void;
  readonly reading: "cash" | "card" | undefined;
  readonly due: Decimal;
  readonly dueLabel: StringKey;
  readonly owed: string | undefined;
  readOwedThen: (open: (balance?: BillBalance) => void) => void;
  checkBeforeTender: (onProceed: () => void) => void;
  finishEntry: () => void;
  entryChanged: () => void;
  finishExtras: () => void;
  extrasChanged: () => void;
  resetTip: () => void;
  requestCancel: () => void;
  tenderEventName: () => "confirm-payment" | "collect-order";
  cardVariant: () => "primary" | "secondary";
  quietTap: () => boolean;
}

const KEEP_CARD_REASONS = new Set(["lost_card", "stolen_card", "pickup_card"]);
const CARD_FAILURE_MESSAGES = new Map<string, StringKey>([
  ["insufficient_funds", "card.insufficient_funds"],
  ["expired_card", "card.expired"],
  ["incorrect_pin", "card.wrong_pin"],
  ["invalid_pin", "card.wrong_pin"],
  ["authentication_required", "card.authentication"],
  ["authentication_not_handled", "card.authentication"],
  ["card_velocity_exceeded", "card.limit"],
  ["withdrawal_count_limit_exceeded", "card.limit"],
  ["card_not_supported", "card.unsupported_purchase"],
  ["currency_not_supported", "card.unsupported_currency"],
  ["duplicate_transaction", "card.duplicate"],
  ["incorrect_address", "card.wrong_address"],
  ["incorrect_zip", "card.wrong_address"],
  ["incorrect_cvc", "card.wrong_cvc"],
  ["invalid_cvc", "card.wrong_cvc"],
  ["incorrect_number", "card.wrong_number"],
  ["invalid_number", "card.wrong_number"],
  ["invalid_account", "card.invalid_account"],
  ["new_account_information_available", "card.invalid_account"],
  ["invalid_amount", "card.invalid_amount"],
  ["invalid_expiry_month", "card.wrong_expiry"],
  ["invalid_expiry_year", "card.wrong_expiry"],
  ["issuer_not_available", "card.bank_no_answer"],
  ["offline_pin_required", "card.pin_required"],
  ["online_or_offline_pin_required", "card.pin_required"],
  ["pin_try_exceeded", "card.pin_limit"],
  ["processing_error", "card.processing_error"],
  ["reenter_transaction", "card.processing_error"],
  ["restricted_card", "card.not_permitted"],
  ["not_permitted", "card.not_permitted"],
  ["testmode_decline", "card.test_card"],
  ["mobile_device_authentication_required", "card.mobile_authentication"],
  ["customer_canceled", "card.cancelled"],
]);

export class TenderPayCard {
  readonly #options: TenderPayCardOptions;
  readonly #demoReader: DemoReaderStep;
  readonly #docked: ReturnType<typeof payPaneInsets>;
  #lastCollectDetail: CollectCardDetail = {};
  #cardOutcomeOrderId?: string;

  readonly feedback: AmountFeedback;
  constructor(options: TenderPayCardOptions) {
    this.#options = options;
    this.feedback = new AmountFeedback(options.host);
    this.#demoReader = new DemoReaderStep(options.host);
    this.#docked = payPaneInsets(options.host);
  }

  syncOutcome(changed: boolean): void {
    const { host } = this.#options;
    if (host.cardProvider !== "simulator" || host.busy || changed) this.#demoReader.clear();
    if (this.#options.view === "card_outcome" && this.#cardOutcomeOrderId !== host.store.id)
      this.#options.view = "idle";
    if (changed && host.cardOutcome !== undefined) {
      this.#cardOutcomeOrderId = host.store.id;
      this.#options.view = "card_outcome";
    }
    const submission = host.cardRetryDetail?.submissionId;
    if (
      this.#options.view === "card_outcome" &&
      host.cardOutcome?.outcome === "timeout" &&
      submission &&
      host.directBalance?.payments.some((p) => p.submissionId === submission && p.canChoose)
    )
      this.#options.view = "idle";
  }

  #startCard(): void {
    this.#options.readOwedThen(() => {
      if (this.#options.host.directBalance) this.#options.tipEntry = "";
      this.#options.refEntry = "";
      this.#options.outside = {};
      this.#options.setTipTyped(false);
      this.#options.view = "card";
    });
  }

  tipInvalid(): boolean {
    const { host } = this.#options;
    return (
      host.tipsEnabled &&
      this.#options.tipEntry.trim() !== "" &&
      typedAmount(this.#options.tipEntry) === null
    );
  }

  /** Asked again after the check before payment, which can wait while the field stays open. */
  #tipRefused(): boolean {
    const { host } = this.#options;
    if (!this.tipInvalid()) return false;
    this.feedback.press();
    host.shadowRoot!.querySelector<HTMLElement>(".tip-input")?.focus();
    return true;
  }

  #onCardTap(): void {
    const { host } = this.#options;
    if (this.#tipRefused()) return;
    this.#options.checkBeforeTender(() => {
      if (this.#tipRefused()) return;
      if (host.cardProvider === "none") {
        this.#startCard();
        return;
      }
      const tip = typedAmount(this.#options.tipEntry);
      const readerId = this.#options.getChosenReaderId();
      this.#options.readOwedThen((balance) =>
        host.pending.offer(balance, () =>
          this.#offerCard({
            ...(this.#options.owed === undefined ? {} : { owed: this.#options.owed }),
            ...(host.tipsEnabled && tip !== null ? { tip } : {}),
            ...(readerId === undefined ? {} : { readerId }),
          }),
        ),
      );
    });
  }

  #offerCard(detail: CollectCardDetail): void {
    const { host, due } = this.#options;
    if (host.cardProvider !== "simulator") {
      this.#collectCard(detail);
      return;
    }
    const orderId = host.store.id;
    this.#demoReader.show({
      heading: t("action.pay"),
      subtitle: "",
      amount: this.#cardTotal(due, detail.tip),
      returnFocus: ".pay-card, .retry",
      choose: (simulationOutcome) => {
        if (host.store.id === orderId && !host.busy && host.cardProvider === "simulator")
          this.#collectCard({
            ...detail,
            simulationOutcome,
          });
      },
    });
  }

  clearDemoReader(): void {
    this.#demoReader.clear();
  }

  renderDemoReader() {
    if (!this.#demoReader.open) return nothing;
    const inset = this.#docked(
      () => this.#options.host.readOrderSheetInsets?.() ?? { start: 0, end: 0 },
    ).start;
    return html`<wt-dialog
      ${trackDialog()}
      .open=${true}
      .fullScreen=${true}
      .panelInset=${inset}
      ?data-pay-docked=${inset > 0}
      .ariaLabel=${t("card.demo_reader")}
      @wt-close=${() => this.#demoReader.cancel()}
      >${this.#demoReader.render()}</wt-dialog
    >`;
  }

  #onOtherCardTap(): void {
    if (this.#tipRefused()) return;
    this.#options.checkBeforeTender(() => {
      if (this.#tipRefused()) return;
      this.#startCard();
    });
  }

  #collectCard(detail: CollectCardDetail): void {
    const { host } = this.#options;
    if (!host.isConnected) return;
    this.#options.finishExtras();
    this.#lastCollectDetail = detail;
    this.#options.view = "collecting";
    host.dispatchEvent(
      new CustomEvent<CollectCardDetail>("collect-card", { detail, bubbles: true, composed: true }),
    );
  }

  #retryCard(orderId: string): void {
    const { host } = this.#options;
    if (orderId !== host.store.id) return;
    if (
      host.cardOutcome?.outcome === "declined" &&
      KEEP_CARD_REASONS.has(host.cardOutcome.failureReason ?? "")
    )
      return;
    const retry = () => this.#collectCard(host.cardRetryDetail ?? this.#lastCollectDetail);
    // A timeout is still pending (`BillPaymentResult`, apps/server/src/bill-payment-types.ts), so its
    // retry stays as it was; after any other outcome nothing was charged and a retry is a fresh
    // payment.
    if (host.cardOutcome?.outcome === "timeout") {
      retry();
      return;
    }
    this.#options.checkBeforeTender(() => {
      if (this.#options.view === "card_outcome" && orderId === host.store.id)
        this.#offerCard(host.cardRetryDetail ?? this.#lastCollectDetail);
    });
  }

  #onTipChange(event: Event): void {
    const { host } = this.#options;
    event.stopPropagation();
    if (!host.isConnected || !(event.currentTarget as HTMLElement).isConnected || host.busy) return;
    this.#options.tipEntry = (event as CustomEvent<{ value: string }>).detail.value;
    this.#options.setTipTyped(true);
    if (this.#options.view === "card") this.#options.entryChanged();
    this.#options.extrasChanged();
  }

  /** The manual path has no connected reader to pick. */
  get #readerPickerAvailable(): boolean {
    const { host } = this.#options;
    return host.cardProvider !== "none" && this.#pickableReaders.length > 0;
  }

  get #pickableReaders(): TillActiveReader[] {
    const { host } = this.#options;
    return host.cardProvider === "simulator" ? [] : host.activeReaders;
  }

  get #displayedReader(): TillActiveReader | undefined {
    const { host } = this.#options;
    const id = this.#options.getChosenReaderId() ?? host.defaultReaderId;
    return id === undefined ? undefined : host.activeReaders.find((reader) => reader.id === id);
  }

  #openReaderPicker(): void {
    this.#options.setPickingReader(true);
  }

  #onReaderChosen(event: Event): void {
    this.#options.setChosenReaderId((event as CustomEvent<{ readerId: string }>).detail.readerId);
    this.#options.setPickingReader(false);
    this.#options.extrasChanged();
  }

  #onReaderPickerCancel(): void {
    this.#options.setPickingReader(false);
  }

  #onRefChange(event: Event): void {
    const { host } = this.#options;
    event.stopPropagation();
    if (!host.isConnected || !(event.currentTarget as HTMLElement).isConnected || host.busy) return;
    this.#options.refEntry = (event as CustomEvent<{ value: string }>).detail.value;
    this.#options.entryChanged();
  }

  #confirmCard(): void {
    const { host } = this.#options;
    if (!host.isConnected || host.busy || this.#options.view !== "card" || this.#tipRefused())
      return;
    this.#options.finishEntry();
    const ref = this.#options.refEntry.trim();
    const owed = this.#options.owed;
    const detail: ConfirmPaymentDetail = {
      method: "card",
      amount: this.#options.due,
      ...(owed === undefined ? {} : { owed }),
      ...(host.tipsEnabled && typedAmount(this.#options.tipEntry) !== null
        ? { addedTip: typedAmount(this.#options.tipEntry)! }
        : {}),
      ...(ref === "" ? {} : { externalRef: ref }),
      ...outsideCardValues(this.#options.outside, host.sumUpConnected),
    };
    this.#options.resetTip();
    this.#options.view = "idle";
    this.#options.refEntry = "";
    host.dispatchEvent(
      new CustomEvent<ConfirmPaymentDetail>(this.#options.tenderEventName(), {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Rendered outside `#renderIdle` so a view switch cannot tear the open dialog down. */
  renderReaderPicker() {
    const { host } = this.#options;
    if (!this.#options.getPickingReader()) return nothing;
    return html`<till-reader-picker
      .readers=${this.#pickableReaders}
      .selectedReaderId=${this.#options.getChosenReaderId() ?? host.defaultReaderId}
      @reader-chosen=${(event: Event) => this.#onReaderChosen(event)}
      @reader-picker-cancel=${() => this.#onReaderPickerCancel()}
    ></till-reader-picker>`;
  }

  renderCardButton(disabled: boolean) {
    const { host } = this.#options;
    const check = host.pending.readerCheck;
    return html`
      ${
        check !== undefined
          ? pendingCheck(
              () => host.pending.check(check),
              host.busy || host.pending.checking,
              "pay-card",
            )
          : html`<wt-button
              class="pay-card"
              @keydown=${ignoreHeldKey}
              ${ignoreEarlyPress()}
              variant=${this.#options.cardVariant()}
              .unavailable=${host.payQuiet || host.pending.fullyHeld}
              .loading=${(host.busy && host.sendingTender === "card") || (this.#options.reading === "card" && host.cardProvider === "none")}
              size="md"
              ?disabled=${disabled || (this.feedback.attempted && this.tipInvalid())}
              @click=${() => {
                if (!this.#options.quietTap()) this.#onCardTap();
              }}
            >
              ${t("tender.card")}
            </wt-button>`
      }
      ${
        host.takesManualCard && host.cardProvider !== "none"
          ? html`<wt-button
              class="pay-manual-card"
              variant="secondary"
              .unavailable=${host.payQuiet || host.pending.fullyHeld}
              size="md"
              .loading=${this.#options.reading === "card"}
              ?disabled=${disabled || (this.feedback.attempted && this.tipInvalid())}
              @click=${() => {
                if (!this.#options.quietTap()) this.#onOtherCardTap();
              }}
              >${t("bill_pay.method_other_terminal")}</wt-button
            >`
          : nothing
      }
    `;
  }

  #renderReaderControl() {
    const { host } = this.#options;
    if (!this.#readerPickerAvailable) return nothing;
    const reader = this.#displayedReader;
    return html`
      <div class="reader-control">
        ${
          reader === undefined && host.cardProvider !== "simulator"
            ? nothing
            : html`<p class="reader-name">${reader?.name ?? t("card.instant_simulator")}</p>`
        }
        <wt-button
          class="change-reader"
          variant="secondary"
          size="sm"
          @click=${() => this.#openReaderPicker()}
        >
          ${t("action.use_different_reader")}
        </wt-button>
      </div>
    `;
  }

  #tipVisit?: number;

  renderCardExtras() {
    const { host } = this.#options;
    if (host.cardProvider === "none") return nothing;
    const enter =
      host.directBalance && !this.#options.tipEntry && this.#tipVisit !== host.store.loadGeneration;
    return html`
      <div class="card-extras">
        ${this.#renderReaderControl()}
        ${
          host.pending.fullyHeld
            ? nothing
            : enter
              ? quietTipBreakdown({
                  showTip: host.tipsEnabled,
                  amount: "",
                  busy: host.busy,
                  expanded: false,
                  edit: () => {
                    this.#tipVisit = host.store.loadGeneration;
                    host.requestUpdate();
                  },
                })
              : this.#renderTip(".pay-card", () => false, !!host.directBalance)
        }
      </div>
    `;
  }

  #renderTip(action: string, padEnter: () => boolean, compact = false) {
    const { host } = this.#options;
    if (!host.tipsEnabled) return nothing;
    return tipEntry(
      host.shadowRoot!,
      this.#options.tipEntry,
      this.feedback.attempted && this.tipInvalid(),
      action,
      padEnter,
      host.busy,
      (event) => this.#onTipChange(event),
      compact,
    );
  }

  #cardTotal(amount: string, addedTip?: string): Decimal {
    return addDecimal(decimal(amount), decimal(addedTip === undefined ? "0" : addedTip));
  }

  renderCollecting() {
    const { host } = this.#options;
    const prompt = host.cardProvider === "simulator" ? "bill_pay.sending_title" : "card.collecting";
    return html`
      <div class="summary collecting">
        ${readerStopPending(host.readerStop?.status) ? nothing : html`<p class="prompt">${t(prompt)}</p>`}
      </div>
      <div class="actions">
        ${
          host.readerStop !== undefined
            ? readerStopControl(host.readerStop)
            : html`<wt-button
                class="cancel"
                variant="secondary"
                @click=${() => this.#options.requestCancel()}
              >
                ${t("card.cancel")}
              </wt-button>`
        }
      </div>
    `;
  }

  renderCardOutcome() {
    const { host } = this.#options;
    const orderId = host.store.id;
    const reason =
      host.cardOutcome?.outcome === "declined" ? host.cardOutcome.failureReason : undefined;
    const detail = host.cardRetryDetail;
    if (
      detail?.submissionId &&
      detail.owed !== undefined &&
      host.cardOutcome?.outcome === "timeout"
    )
      return host.pending.timeout(
        { submissionId: detail.submissionId, applied: detail.owed, tip: detail.tip ?? "0" },
        this.#options.requestCancel,
      );
    const keepCard = KEEP_CARD_REASONS.has(reason ?? "");
    const message = host.cardOutcome?.noPaymentTaken
      ? t("bill_pay.no_payment_taken")
      : host.cardOutcome?.outcome === "timeout" && host.cardOutcome.pending
        ? t("card.payment_unconfirmed")
        : host.cardOutcome?.outcome === "timeout" ||
            host.cardOutcome?.outcome === "network_unavailable" ||
            reason === "reader_unavailable"
          ? t("card.no_answer")
          : keepCard
            ? t("card.keep_card")
            : t(CARD_FAILURE_MESSAGES.get(reason ?? "") ?? "card.declined");
    return html`
      <div class="summary card-outcome">
        <p class="prompt" role="status">${message}</p>
        ${
          host.cardOutcome?.outcome === "timeout"
            ? html`<p class="pending-check" role="status">${t("card.pending_check")}</p>`
            : nothing
        }
      </div>
      <div class="actions">
        ${
          keepCard
            ? nothing
            : html`<wt-button
                class="retry"
                @keydown=${ignoreHeldKey}
                ${ignoreEarlyPress()}
                variant="primary"
                .unavailable=${host.payQuiet}
                size="lg"
                @click=${() => {
                  if (!this.#options.quietTap()) this.#retryCard(orderId);
                }}
              >
                ${t("card.retry")}
              </wt-button>`
        }
        <wt-button
          class="switch-tender"
          variant="secondary"
          @click=${() => this.#options.requestCancel()}
        >
          ${t("card.cancel")}
        </wt-button>
      </div>
    `;
  }

  renderCard(aboveActions: TemplateResult, direct: boolean) {
    const { host } = this.#options;
    const tip = host.tipsEnabled ? (typedAmount(this.#options.tipEntry) ?? undefined) : undefined;
    const label =
      tip !== undefined && this.#options.dueLabel === "bill_pay.outstanding"
        ? "bill_pay.quiet_amount"
        : this.#options.dueLabel;
    return html`
      <div class="summary">
        <p class="tender-kind">${t("tender.card")}</p>
        <div class="row">
          <span class="label">${t(label)}</span>
          <span class="amount total"
            >${formatMoney(this.#cardTotal(this.#options.due, tip), currentLocale())}</span
          >
        </div>
      </div>
      ${this.#renderTip(".confirm", () => this.#options.getTipTyped(), direct)}
      <wt-input
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, host.shadowRoot!.querySelector<HTMLElement>(".confirm"))}
        name="externalRef"
        class="ref-input"
        .value=${live(this.#options.refEntry)}
        .label=${t("tender.card_ref")}
        @wt-change=${(event: Event) => this.#onRefChange(event)}
      ></wt-input>
      ${outsideCardFields(
        this.#options.outside,
        (value) => {
          this.#options.outside = value;
          this.#options.entryChanged();
        },
        host.sumUpConnected,
        host.busy,
      )}
      ${aboveActions}
      <div class="actions">
        <wt-button
          class="confirm"
          @keydown=${ignoreHeldKey}
          ${ignoreEarlyPress()}
          variant="primary"
          .unavailable=${host.payQuiet}
          size="lg"
          ?disabled=${host.busy || (this.feedback.attempted && this.tipInvalid())}
          @click=${() => {
            if (!this.#options.quietTap()) this.#confirmCard();
          }}
        >
          ${t("action.confirm_payment")}
        </wt-button>
        <wt-button class="cancel" variant="secondary" @click=${() => this.#options.requestCancel()}>
          ${t("action.cancel")}
        </wt-button>
      </div>
    `;
  }
}

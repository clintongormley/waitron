import { listedCardSummary, listedMachineName } from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import type { TillOtherCardMachine } from "../api/device-session-api.js";
import {
  otherCardEntry,
  otherCardPay,
  otherCardPayStyles,
  openingMachine,
} from "./other-card-pay.js";
import { choiceRowStyles } from "./choice-styles.js";
import { footLine, orManagerFinalises, recoveryLink } from "./recovery-refusal.js";
import {
  CashPayHost,
  cashCheck,
  cashPayStyles,
  cashRows,
  figureRowsStyles,
  type CashScreen,
} from "./cash-pay.js";
import { quietPay, quietPayFit, quietPayStyles, quietTenderActions } from "./quiet-pay.js";
import { offerReaderChoice, payDeviceSheet, showPayDeviceSheet } from "./pay-device-sheet.js";
import { SidewaysFoot } from "./sideways-foot.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import type { CapabilityFlag } from "../layout.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import {
  baseStyles,
  FormFeedback,
  leaveCoordinatorFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { payNotice, payRefusal, payNoticeStyles, type SheetView } from "./pay-equipment.js";
import {
  cardWaitingStyles,
  cardWaitingView,
  DemoReaderStep,
  sentCard,
  type ReaderStopControl,
  type SentCard,
  type SimulationOutcome,
} from "./card-waiting.js";
import type { PayNotice } from "./pay-equipment.js";
import type { RetainedTender } from "./tender-pay.js";
import { trackDialog } from "./track-dialog.js";
import { UnansweredSend } from "./unanswered-send.js";
import { focusIn } from "./focus-in.js";
import { chargedOldAmount, owedChanged, refusalText, type PayRefusal } from "./pay-refusal.js";
import { currentLocale, t } from "../i18n/t.js";
import type { DeviceEquipment, EquipmentRole } from "../api/device-session-api.js";
import { typedAmount } from "../state/bill-payment.js";
import type { DeferredOffer } from "../state/deferred-close.js";
import {
  heldForEquipment,
  payNeedsReader,
  readerNotShown,
  readerChoices,
  readyPayReader,
  type FixedReader,
} from "../state/pay-equipment.js";
import { ignoreEarlyPress } from "./reason-steps.js";

type Method = "card" | "cash" | "manual";
type Field = "tendered";

const UNCONFIRMED = "deferred_close.payment_unconfirmed";
const UNANSWERED_REFUSALS = new Set(["card_timeout", "sale.unconfirmed"]);

export type PresentedPayDetail =
  | { method: "card"; readerId?: string; simulationOutcome?: SimulationOutcome }
  | { method: "cash"; tendered: string }
  | ({
      method: "manual";
      externalRef?: string;
      otherCardMachineId?: string;
    } & OutsideCardDetails);

/** What the waiter has typed on the sheet; the Cash screen's own draft holds the cash. */
interface EntryDraft {
  externalRef: string;
  otherCardMachineId?: string;
}

/**
 * Pay for the whole outstanding amount. The app takes the payment and owns its outcome.
 */
@customElement("till-presented-pay-dialog")
export class TillPresentedPayDialog extends LitElement {
  static override styles = [
    baseStyles,
    choiceRowStyles,
    otherCardPayStyles,
    payNoticeStyles,
    cardWaitingStyles,
    quietPayStyles,
    cashPayStyles,
    figureRowsStyles,
    dockedPayPanelStyles,
    css`
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
      }

      p {
        margin: 0;
      }

      .balance {
        display: flex;
        flex-direction: column;
        margin: 0;
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }

      .balance dt {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .balance dd {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
      }

      .whole {
        overflow-wrap: anywhere;
      }

      .whole-actions {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      [data-pay-deferred-reason] {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  @property({ attribute: false }) panelInset = 0;

  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) sumUpConnected = false;
  @property({ attribute: false }) otherCardMachines: readonly TillOtherCardMachine[] = [];
  @property({ attribute: false }) otherCardMachineVenue?: string;

  /** The box offers this till "Check the time": a clock refusal points at it. */
  @property({ attribute: false }) checkTimeOffered = false;
  /** The bill's whole amount. */
  @property() amount = "";
  @property() tableName = "";
  @property() billName = "";
  @property({ type: Boolean }) takesCash = false;
  /** Pay's own card on this bill has an unknown outcome: only the reader takes a payment, and Cash
   * and Other card machine are greyed out. */
  @property({ type: Boolean }) readerOnly = false;
  /** The box records that card by itself once its disk or clock is right. */
  @property({ type: Boolean }) recordedLater = false;
  @property({ attribute: false }) capabilities: readonly CapabilityFlag[] = [];
  get takesManualCard(): boolean {
    return this.capabilities.includes("hand-keyed-card-payment");
  }
  get takesReaderCard(): boolean {
    return this.capabilities.includes("integrated-card-payment");
  }
  @property({ attribute: false }) equipment: DeviceEquipment | null = null;
  @property({ attribute: false }) equipmentSaving: { role: EquipmentRole; id: string } | null =
    null;
  @property({ attribute: false }) equipmentErrors: Partial<Record<EquipmentRole, string>> = {};
  @property({ attribute: false }) readerReason: string | null = null;
  @property({ attribute: false }) readerHint: string | null = null;
  @property({ type: Boolean }) boxOffline = false;
  @property({ attribute: false }) boxNotice: TemplateResult | typeof nothing = nothing;
  @property({ attribute: false }) notice: PayNotice | null = null;
  @property({ attribute: false }) nfcPermission: PermissionState | null = null;
  @property({ type: Boolean }) nfcUnavailable = false;
  readonly invoicePrinter = null;
  /** An equipment change is out: nothing is taken until it is answered. */
  @property({ type: Boolean }) equipmentBusy = false;
  @property({ attribute: false }) cardUnanswered = false;
  @state() readerMissing = false;
  @property({ attribute: false }) fixedReader: FixedReader | null = null;
  @property({ attribute: false }) pendingSimulationOutcome?: SimulationOutcome;
  /** The phone is picking up a reader by itself; the row does not open for the missing reader
   * until that pick has answered. */
  @property({ type: Boolean }) autoPicking = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) failedCardWarning?: string | null;
  @property({ attribute: false }) checkPayment?: () => Promise<boolean>;
  @property({ attribute: false }) refusal: PayRefusal | null = null;
  /** A whole payment sent with no answer: the sheet shows it, fixed, and only sends it again. */
  @property({ attribute: false }) confirmation: RetainedTender | undefined = undefined;
  @property({ type: Boolean }) canPayInParts = false;
  @property({ attribute: false }) deferredOffered: DeferredOffer = { state: "hidden" };

  @state() private checkingPayment?: "manual" | "cash";
  @state() private manualOpen = false;
  @state() private externalRef = "";
  readonly #machineChecks = new FormFeedback(this);
  @state() private otherCardMachineId?: string;
  /** The refusal still shown. */
  @state() private shownRefusal: PayRefusal | null = null;
  /** The refusal shown when greyed Cash or Other card machine was last tapped: while it is still
   * shown, Pay's message adds that the payment could not be confirmed. */
  @state() private tappedOver: PayRefusal | null = null;
  #rowWanted = false;
  readonly #landscape = new SidewaysFoot(this, "data-quiet-pay-");
  readonly #payFit = quietPayFit(this);
  readonly #demoReader = new DemoReaderStep(this);
  @property({ type: Boolean }) checkingReader = false;
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  /** The card payment out on a reader. */
  #sent: SentCard | null = null;
  readonly #unanswered = new UnansweredSend();
  #leave?: LeaveCoordinator;
  #entry?: DraftScope<EntryDraft>;
  readonly #cash = new CashPayHost(this);
  readonly #baseline: EntryDraft = { externalRef: "" };
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (reason === "escape" && this.#demoReader.open) {
      this.#demoReader.cancel();
      return false;
    }
    if (reason === "escape" && this.#cash.shown) {
      this.#backFromCash();
      return false;
    }
    if (reason === "escape" && this.manualOpen && this.confirmation === undefined) {
      await this.#backFromManual();
      return false;
    }
    return (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#demoReader.clear();
    this.#dropDraft();
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #dropDraft(): void {
    this.#cash.release();
    this.#entry?.dispose();
    this.#entry = undefined;
  }

  #syncDraft(): void {
    if (!this.open) {
      this.#dropDraft();
      return;
    }
    if (this.#entry || !this.isConnected) return;
    this.#leave ??= leaveCoordinatorFor(this);
    this.#entry = this.#leave?.register<EntryDraft>({
      id: this,
      current: () => ({
        externalRef: this.externalRef,
        otherCardMachineId: this.otherCardMachineId,
      }),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        a.externalRef.trim() === b.externalRef.trim() &&
        a.otherCardMachineId === b.otherCardMachineId,
      restore: (value) => {
        this.externalRef = value.externalRef;
        this.otherCardMachineId = value.otherCardMachineId;
      },
    });
    this.#entry?.commit(this.#baseline);
  }

  #openCash(): void {
    if (!this.open || this.busy || !this.takesCash || this.readerOnly) return;
    this.#leave ??= leaveCoordinatorFor(this);
    this.#cash.open(this.#leave, "[data-quiet-pay-cash]");
  }

  /** A tap on greyed-out Cash or Other card machine starts nothing and says that the payment could
   * not be confirmed: in place of `card_timeout` or `sale.unconfirmed`, after any other refusal. */
  async #unlessBarred(method: "manual" | "cash"): Promise<void> {
    if (!this.readerOnly) {
      if (this.busy || this.checkingPayment) return;
      if (this.checkPayment) {
        this.checkingPayment = method;
        try {
          if (!(await this.checkPayment())) return;
          await this.updateComplete;
        } finally {
          this.checkingPayment = undefined;
        }
      }
      if (!this.isConnected) return;
      if (method === "cash") this.#openCash();
      else this.#openManual();
    } else if (UNANSWERED_REFUSALS.has(this.shownRefusal?.code ?? "")) this.shownRefusal = null;
    else this.tappedOver = this.shownRefusal;
  }

  #backFromCash(): void {
    if (this.busy) return;
    this.#cash.close();
  }

  async #backFromManual(): Promise<void> {
    if (this.busy) return;
    const proceed = () => this.#leaveManual();
    if (this.#leave === undefined) proceed();
    else await this.#leave.request({ scopes: [this], reason: "navigation", proceed });
  }

  #leaveManual(): void {
    this.externalRef = "";
    this.otherCardMachineId = undefined;
    this.#entry?.commit(this.#baseline);
    if (this.shownRefusal?.field === "otherCardMachineId") this.shownRefusal = null;
    this.manualOpen = false;
  }

  #openManual(): void {
    if (!this.open || this.busy || !this.takesManualCard || this.readerOnly) return;
    this.#machineChecks.reset();
    this.otherCardMachineId = openingMachine(this.otherCardMachines, this.otherCardMachineVenue);
    this.#entry?.commit({ externalRef: "", otherCardMachineId: this.otherCardMachineId });
    this.manualOpen = true;
  }

  /** What Other card machine records, or undefined while a listed machine is not chosen. */
  #manualCard(): Extract<PresentedPayDetail, { method: "manual" }> | undefined {
    const entry = otherCardEntry(
      this.otherCardMachines,
      this.otherCardMachineId,
      this.externalRef,
      this.sumUpConnected,
    );
    return entry && { method: "manual", ...entry };
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!this.open || this.busy || changed.has("equipment") || changed.has("fixedReader"))
      this.readerMissing = false;
    if (!this.open || this.busy || changed.has("amount") || this.fixedReader === null)
      this.#demoReader.clear();
    if (changed.has("open") && this.open) {
      this.#dropDraft();
      this.#cash.close();
      this.manualOpen = false;
      this.externalRef = "";
      this.otherCardMachineId = undefined;
      this.#rowWanted = false;
    }
    const tenderFormOpen = this.#cash.shown || this.manualOpen;
    const wasUnanswered = this.#unanswered.shown;
    const unanswered = this.#unanswered.update(
      this.busy && tenderFormOpen,
      this.confirmation !== undefined,
    );
    if (this.#cash.shown && !this.busy && !this.takesCash) this.#cash.close();
    if (this.manualOpen && !this.busy && !this.takesManualCard) this.#leaveManual();
    this.#cash.afterSend(this.busy, this.confirmation !== undefined);
    if (unanswered && this.manualOpen) this.#leaveManual();
    if (unanswered && !wasUnanswered && tenderFormOpen)
      void focusIn(this, "[data-presented-pay-close]");
    if (changed.has("refusal")) this.shownRefusal = this.refusal;
    if (changed.has("refusal") && this.refusal?.field === "otherCardMachineId") {
      this.otherCardMachineId = undefined;
      // A Confirm payment refused for its machine lets the payment go: choose the machine again.
      const sent = changed.get("confirmation")?.tender;
      if (sent?.method === "card" && this.confirmation === undefined && this.takesManualCard) {
        this.externalRef = sent.externalRef ?? "";
        this.manualOpen = true;
      }
    }
    if (
      this.manualOpen &&
      !this.busy &&
      (changed.has("busy") || changed.has("refusal")) &&
      chargedOldAmount(this.shownRefusal)
    ) {
      this.#leaveManual();
      void focusIn(this, "[data-quiet-pay-manual]");
    }
    if (!this.busy && !this.#cash.shown && !this.manualOpen && this.confirmation === undefined) {
      const wanted = this.open && !this.autoPicking && offerReaderChoice(this);
      if (wanted && !this.#rowWanted) this.openEquipmentRow();
      this.#rowWanted = wanted;
    }
    // A send under way drops any question already asked about leaving.
    if (changed.has("busy") && this.busy) {
      this.#entry?.commit(this.#baseline);
      this.#cash.sending();
    }
    if (changed.has("busy") && !this.busy) this.#sent = null;
    this.#syncDraft();
  }

  openEquipmentRow(): void {
    void this.updateComplete.then(() => showPayDeviceSheet(this.renderRoot));
  }

  #held(method: Method): boolean {
    return heldForEquipment(method === "card", this);
  }

  #wording() {
    return { checkTime: this.checkTimeOffered, owed: this.amount };
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  /** The shown field a refusal names, or null when it names none shown. */
  #refusalField(): Field | null {
    const named = this.shownRefusal?.field;
    return named === "tendered" && this.#cash.shown ? "tendered" : null;
  }

  #fieldErrors(own: ReadonlyMap<Field, string>): Map<Field, string> {
    const errors = new Map(own);
    const field = this.#refusalField();
    if (field !== null) errors.set(field, refusalText(this.shownRefusal!, this.#wording()));
    return errors;
  }

  #bottomMessage(): string {
    const parts: string[] = [];
    if (this.shownRefusal !== null && this.#refusalField() === null)
      parts.push(refusalText(this.shownRefusal, this.#wording()));
    if (this.#saysUnconfirmed()) parts.push(t(UNCONFIRMED));
    return (
      parts.join(" ") || (this.notice?.tone === "refusal" ? "" : (this.failedCardWarning ?? ""))
    );
  }

  #saysUnconfirmed(): boolean {
    return this.readerOnly && (this.shownRefusal === null || this.shownRefusal === this.tappedOver);
  }

  #changed(field: Field): void {
    if (this.#refusalField() === field) this.shownRefusal = null;
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #close(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || this.busy) return;
    this.#dropDraft();
    this.#emit("presented-pay-close");
  }

  #requestClose(): void {
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation");
  }

  #resend(): void {
    if (this.busy) return;
    this.shownRefusal = this.tappedOver = null;
    this.#emit("presented-pay-resend");
  }

  #take(method: Method, simulationOutcome?: SimulationOutcome): void {
    if (!this.open || this.busy || this.confirmation !== undefined || this.#held(method)) return;
    if (method === "card" ? !this.takesReaderCard : this.readerOnly) return;
    const manual = method === "manual" ? this.#manualCard() : undefined;
    if (method === "manual" && (!this.takesManualCard || manual === undefined)) return;
    if (method === "cash" && !this.#cashCheck().ready) return;
    const reader = method === "card" ? readyPayReader(this.equipment, this.fixedReader)! : null;
    const demoOutcome = simulationOutcome ?? this.pendingSimulationOutcome;
    if (method === "card" && this.fixedReader !== null && demoOutcome === undefined) {
      this.#demoReader.show({
        heading: t("bill_pay.way_whole"),
        subtitle: this.billName,
        amount: this.amount,
        returnFocus: "[data-quiet-pay-card]",
        choose: (outcome) => {
          if (this.fixedReader !== null) this.#take("card", outcome);
        },
      });
      return;
    }
    this.shownRefusal = this.tappedOver = null;
    this.#sent =
      reader === null || demoOutcome !== undefined ? null : sentCard(reader, this.amount);
    const detail: PresentedPayDetail =
      reader !== null
        ? {
            method: "card",
            ...(reader.id === undefined ? {} : { readerId: reader.id }),
            ...(demoOutcome === undefined ? {} : { simulationOutcome: demoOutcome }),
          }
        : method === "cash"
          ? { method: "cash", tendered: this.#cash.toSend(this.amount)! }
          : manual!;
    this.#emit("presented-pay", detail);
  }

  #hadTenderStep = false;
  override updated(): void {
    const tenderStep = this.renderRoot.querySelector("[data-presented-pay-step]") !== null;
    if (tenderStep === this.#hadTenderStep) return;
    this.#hadTenderStep = tenderStep;
    this.#emit("presented-pay-step-change");
  }

  override render() {
    const locked =
      this.confirmation !== undefined && this.#unanswered.shown
        ? this.#locked(this.confirmation)
        : null;
    const panel =
      locked === null
        ? (this.#demoReader.render() ??
          this.#cardWaiting() ??
          (this.#cash.shown
            ? this.#cashScreen()
            : this.manualOpen
              ? this.#otherCardPay()
              : this.#pay()))
        : html`<div class="body">${locked.body}</div>
            ${locked.actions}${payRefusal(this.notice, "footer")}`;
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      ?data-pay-docked=${this.panelInset > 0}
      ?data-presented-pay-step=${
        this.open &&
        locked === null &&
        (this.#cash.shown || this.manualOpen || this.#demoReader.open)
      }
      .open=${this.open}
      .fullScreen=${locked === null}
      .ariaLabel=${locked === null ? t("action.pay") : ""}
      .heading=${locked === null ? "" : t("action.confirm_payment")}
      .dismissible=${!this.busy}
      .beforeClose=${this.#entry ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${this.boxNotice} ${panel}
    </wt-dialog>`;
  }

  #cardWaiting(): TemplateResult | null {
    if (!this.busy || this.checkingReader || this.#sent === null) return null;
    return cardWaitingView(this.#sent, {
      checking: this.checkingReader,
      heading: t("bill_pay.way_whole"),
      subtitle: this.billName,
      notice: this.notice,
      stop: this.readerStop,
    });
  }

  #cashCheck() {
    const { ready, change } = this.#cash.check(this.amount, this.takesCash && !this.#held("cash"));
    return { ready, change: ready ? change : null };
  }

  #cashScreen(): TemplateResult {
    const { change } = this.#cashCheck();
    const errors = this.#fieldErrors(new Map<Field, string>());
    const shown: Pick<CashScreen, "refusal" | "notices"> = {
      refusal:
        this.shownRefusal === null || this.#refusalField() === "tendered"
          ? ""
          : refusalText(this.shownRefusal, this.#wording()),
      notices: [payNotice(this.notice)],
    };
    return this.#cash.render({
      billName: this.billName,
      due: typedAmount(this.amount) === null ? null : this.amount,
      change,
      error: errors.get("tendered") ?? "",
      ...shown,
      warnings: payRefusal(this.notice, "message"),
      recovery: recoveryLink(this.shownRefusal),
      busy: this.busy,
      ready: !this.boxOffline && this.takesCash && !this.#held("cash"),
      back: () => this.#backFromCash(),
      edited: () => this.#changed("tendered"),
      proceed: () => this.#take("cash"),
    });
  }

  #otherCardPay(): TemplateResult {
    const refused = this.shownRefusal?.field === "otherCardMachineId";
    return otherCardPay({
      billName: this.billName,
      amount: this.#money(this.amount),
      breakdown: "",
      machines: this.otherCardMachines,
      machineId: this.otherCardMachineId,
      sumUpConnected: this.sumUpConnected,
      reference: this.externalRef,
      refused,
      feedback: refused ? "" : this.#bottomMessage(),
      recovery: recoveryLink(this.shownRefusal),
      notice: this.notice,
      busy: this.busy,
      ready: !this.boxOffline && !this.#held("manual"),
      missingMachine: this.#manualCard() === undefined,
      checks: this.#machineChecks,
      row: this.#landscape.matches,
      back: () => void this.#backFromManual(),
      decline: () => {
        if (!this.busy) this.#leaveManual();
      },
      record: () => this.#take("manual"),
      choose: (id) => {
        this.otherCardMachineId = id;
        if (refused) this.shownRefusal = null;
        this.#entry?.changed();
      },
      type: (reference) => {
        this.externalRef = reference;
        this.#entry?.changed();
      },
    });
  }

  #pay(): TemplateResult {
    const amount = this.#money(this.amount);
    const offered =
      this.takesReaderCard || (!this.readerOnly && (this.takesCash || this.takesManualCard));
    const missing =
      !this.readerOnly &&
      !this.checkingReader &&
      !this.busy &&
      !this.equipmentBusy &&
      payNeedsReader(this)
        ? readerNotShown(this.cardUnanswered)
        : undefined;
    const barred = this.readerOnly ? { unavailable: t(UNCONFIRMED) } : {};
    const noMethod = offered
      ? null
      : t(this.readerOnly ? "card_reader.not_set_up" : "bill_pay.no_method");
    const retry =
      (this.shownRefusal?.code === "declined" && !owedChanged(this.shownRefusal, this.amount)) ||
      (this.pendingSimulationOutcome !== undefined && !this.readerOnly);
    const unsettled =
      this.readerOnly && !this.recordedLater && this.shownRefusal?.recoveryUrl === undefined;
    const unavailable =
      unsettled &&
      (!this.takesReaderCard ||
        (payNeedsReader(this) && readerChoices(this.equipment).every((reader) => reader.busy)));
    return quietPay({
      crowded: this.#payFit.crowded,
      title: t("action.pay"),
      subtitle: this.billName,
      back: this.tableName || t("action.back"),
      wrapBack: false,
      close: () => this.#requestClose(),
      equipment: this.open ? payDeviceSheet(this, this.busy) : undefined,
      amount,
      body: html`${payNotice(this.notice)}
        <div class="whole-actions">
          ${
            this.canPayInParts
              ? html`<wt-button
                  variant="secondary"
                  data-presented-pay-parts
                  .disabled=${this.busy}
                  @click=${async () => {
                    if (await this.#beforeClose("navigation")) this.#emit("presented-pay-parts");
                  }}
                  >${t("presented_pay.parts")}</wt-button
                >`
              : nothing
          }
          ${this.#deferred()}
        </div>
        ${noMethod === null ? nothing : html`<p data-pay-no-method>${noMethod}</p>`}`,
      actions: quietTenderActions(amount, this.busy, this.#landscape.matches, {
        checking: this.checkingPayment,
        offline: this.boxOffline,
        message: html`${payRefusal(this.notice, "message")}${footLine(
          orManagerFinalises(
            (this.readerMissing && missing) || this.#bottomMessage(),
            unavailable ? "unavailable" : null,
          ),
          recoveryLink(this.shownRefusal),
        )}`,
        card: this.takesReaderCard
          ? {
              retry: retry && !this.checkingReader,
              checkAgain: this.readerOnly || this.checkingReader,
              unavailable: missing,
              disabled: !missing && this.#held("card"),
              run: () => {
                if (missing) this.readerMissing = true;
                else this.#take("card");
              },
            }
          : undefined,
        cash: this.takesCash
          ? {
              primary: !this.takesReaderCard && !this.takesManualCard,
              run: () => this.#unlessBarred("cash"),
              ...barred,
            }
          : undefined,
        manual: this.takesManualCard
          ? {
              primary: !this.takesReaderCard,
              run: () => this.#unlessBarred("manual"),
              ...barred,
            }
          : undefined,
      }),
    });
  }

  #deferred(): TemplateResult | typeof nothing {
    const offer = this.deferredOffered;
    if (offer.state === "hidden") return nothing;
    const reason = offer.state === "off" ? t(offer.reason) : null;
    return html`<wt-button
        variant="secondary"
        data-pay-deferred
        ${ignoreEarlyPress()}
        aria-description=${reason ?? nothing}
        .disabled=${this.busy || reason !== null}
        @click=${() => {
          if (this.open && !this.busy && reason === null) this.#emit("presented-pay-deferred");
        }}
      >
        ${t("deferred_close.title")}
      </wt-button>
      ${
        offer.state !== "off" || (offer.reason === UNCONFIRMED && this.#saysUnconfirmed())
          ? nothing
          : html`<p data-pay-deferred-reason>${reason}</p>`
      }`;
  }

  /** The payment sent with no answer, as it was sent; nothing in it can change. */
  #locked(confirmation: RetainedTender): SheetView {
    const { tender, outstanding } = confirmation;
    const body = html`<dl class="balance" data-presented-pay-balance>
        <dt>${t("presented_pay.balance")}</dt>
        <dd>${this.#money(outstanding)}</dd>
      </dl>
      <p class="whole" data-presented-pay-whole>${t("presented_pay.whole_only")}</p>
      <fieldset class="choice" data-pay-method disabled>
        <legend>${t("bill_pay.method")}</legend>
        <div class="options">
          ${this.#lockedMethod(tender.method === "cash" ? "cash" : "manual")}
        </div>
      </fieldset>
      ${
        tender.method === "cash"
          ? this.#sentCash(tender.amount, outstanding)
          : html`<wt-input
              name="externalRef"
              autocomplete="off"
              disabled
              .label=${t("tender.card_ref")}
              .value=${tender.externalRef ?? ""}
            ></wt-input>`
      }
      ${listedCardSummary(
        tender.method === "card" ? tender : {},
        confirmation.machineName ?? listedMachineName(tender, this.otherCardMachines),
      )}
      ${this.busy ? nothing : html`<p role="status">${t("sale.unconfirmed")}</p>`}
      ${payNotice(this.notice)}`;
    const actions = html`<wt-form-actions
      slot="footer"
      .error=${this.shownRefusal === null ? "" : refusalText(this.shownRefusal, this.#wording())}
      >${recoveryLink(this.shownRefusal)}
      <wt-button
        slot="cancel"
        variant="secondary"
        data-presented-pay-close
        .disabled=${this.busy}
        @click=${() => this.#requestClose()}
      >
        ${t("bill_pay.close")}
      </wt-button>
      <wt-button
        variant="primary"
        data-presented-pay-resend
        ${ignoreEarlyPress()}
        .loading=${this.busy}
        .disabled=${this.busy}
        @click=${() => this.#resend()}
      >
        ${t("action.confirm_payment")}
      </wt-button>
    </wt-form-actions>`;
    return { body, actions };
  }

  #sentCash(tendered: string, outstanding: string): TemplateResult | typeof nothing {
    const { change } = cashCheck(tendered, outstanding);
    return change === null
      ? nothing
      : html`<dl class="figure-rows">${cashRows(tendered, change)}</dl>`;
  }

  #lockedMethod(method: "cash" | "manual"): TemplateResult {
    return html`<label class="option">
      <input type="radio" name="method" .value=${method} .checked=${true} />
      <span>${t(method === "cash" ? "tender.cash" : "bill_pay.method_other_terminal")}</span>
    </label>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-presented-pay-dialog": TillPresentedPayDialog;
  }
}

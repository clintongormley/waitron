import {
  outsideCardFields,
  outsideCardValues,
  outsideCardStyles,
  outsideCardSummary,
} from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { choiceRowStyles } from "./choice-styles.js";
import { recoveryLink } from "./recovery-refusal.js";
import { cashDraft, cashPay, cashPayStyles, type CashScreen } from "./cash-pay.js";
import { CashFit, compactKeys } from "./compact-keys.js";
import { quietPay, quietPayStyles, quietTenderActions } from "./quiet-pay.js";
import { payDeviceSheet, showPayDeviceSheet } from "./pay-device-sheet.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import type { CapabilityFlag } from "../layout.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import {
  baseStyles,
  leaveCoordinatorFor,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { payNotice, payNoticeStyles, type SheetView } from "./pay-equipment.js";
import {
  cardWaitingStyles,
  cardWaitingView,
  sentCard,
  type ReaderStopControl,
  type SentCard,
} from "./card-waiting.js";
import type { PayNotice } from "./pay-equipment.js";
import type { RetainedTender } from "./tender-pay.js";
import { trackDialog } from "./track-dialog.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { currentLocale, t } from "../i18n/t.js";
import type { DeviceEquipment, EquipmentRole } from "../api/device-session-api.js";
import { typedAmount } from "../state/bill-payment.js";
import type { DeferredOffer } from "../state/deferred-close.js";
import { heldForEquipment, readyPayReader, type FixedReader } from "../state/pay-equipment.js";

type Method = "card" | "cash" | "manual";
type Field = "tendered" | "externalRef";

export type PresentedPayDetail =
  | { method: "card"; readerId?: string }
  | { method: "cash"; tendered: string }
  | ({
      method: "manual";
      externalRef?: string;
    } & OutsideCardDetails);

/** What the waiter has typed on the sheet; the Cash screen's own draft holds the cash. */
interface EntryDraft {
  externalRef: string;
  outside: OutsideCardDetails;
}

/**
 * Pay for the whole outstanding amount. The app takes the payment and owns its outcome.
 */
@customElement("till-presented-pay-dialog")
export class TillPresentedPayDialog extends LitElement {
  static override styles = [
    baseStyles,
    choiceRowStyles,
    outsideCardStyles,
    payNoticeStyles,
    cardWaitingStyles,
    quietPayStyles,
    cashPayStyles,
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

  /** The box offers this till "Check the time": a clock refusal points at it. */
  @property({ attribute: false }) checkTimeOffered = false;
  /** The bill's whole amount. */
  @property() amount = "";
  @property() tableName = "";
  @property() billName = "";
  @property({ type: Boolean }) takesCash = false;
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
  /** What a sticker's tap or scan did while the sheet is open. */
  @property({ attribute: false }) notice: PayNotice | null = null;
  @property({ attribute: false }) nfcPermission: PermissionState | null = null;
  @property({ type: Boolean }) nfcUnavailable = false;
  readonly invoicePrinter = null;
  /** An equipment change is out: nothing is taken until it is answered. */
  @property({ type: Boolean }) equipmentBusy = false;
  @property({ attribute: false }) fixedReader: FixedReader | null = null;
  /** The phone is picking up a reader by itself; the row does not open for the missing reader
   * until that pick has answered. */
  @property({ type: Boolean }) autoPicking = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) refusal: PayRefusal | null = null;
  /** A whole payment sent with no answer: the sheet shows it, fixed, and only sends it again. */
  @property({ attribute: false }) confirmation: RetainedTender | undefined = undefined;
  @property({ type: Boolean }) canPayInParts = false;
  @property({ attribute: false }) deferredOffered: DeferredOffer = { state: "hidden" };

  @state() private step: "cash" | "manual" | null = null;
  @state() private tendered = "";
  @state() private cashTyped = false;
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  /** The refusal still shown: it goes when the field it names changes, or at the next request. */
  @state() private shownRefusal: PayRefusal | null = null;
  #rowWanted = false;
  readonly #landscape = new MediaQueryController(this, LANDSCAPE_PHONE);
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  /** The card payment out on a reader. */
  #sent: SentCard | null = null;
  #leave?: LeaveCoordinator;
  #entry?: DraftScope<EntryDraft>;
  #cash?: DraftScope<string>;
  readonly #compactKeys = compactKeys(this);
  readonly #cashFit = new CashFit(this, this.#compactKeys);
  readonly #baseline: EntryDraft = { externalRef: "", outside: {} };
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (reason === "escape" && this.#cashShown()) {
      this.#backFromCash();
      return false;
    }
    if (reason === "escape" && this.step === "manual" && this.confirmation === undefined) {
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
    this.#dropDraft();
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #dropDraft(): void {
    this.#cash?.dispose();
    this.#entry?.dispose();
    this.#entry = this.#cash = undefined;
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
        outside: this.outside,
      }),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        a.externalRef.trim() === b.externalRef.trim() &&
        outsideCardValues(a.outside, this.sumUpConnected).externalProvider ===
          outsideCardValues(b.outside, this.sumUpConnected).externalProvider &&
        (a.outside.externalMachine ?? "").trim() === (b.outside.externalMachine ?? "").trim(),
      restore: (value) => {
        this.externalRef = value.externalRef;
        this.outside = value.outside;
      },
    });
    this.#entry?.commit(this.#baseline);
  }

  #cashShown(): boolean {
    return this.step === "cash" && this.confirmation === undefined;
  }

  #openCash(): void {
    if (!this.open || this.busy || !this.takesCash) return;
    this.step = "cash";
    this.#leave ??= leaveCoordinatorFor(this);
    this.#cash ??= cashDraft(
      this.#leave,
      this,
      () => this.tendered,
      (value) => {
        this.tendered = value;
        this.cashTyped = false;
      },
    );
  }

  #leaveCash(): void {
    this.#cash?.dispose();
    this.#cash = undefined;
    this.tendered = "";
    this.cashTyped = false;
    this.step = null;
  }

  #backFromCash(): void {
    if (this.busy) return;
    this.#leaveCash();
  }

  async #backFromManual(): Promise<void> {
    if (this.busy) return;
    const proceed = () => this.#leaveManual();
    if (this.#leave === undefined) proceed();
    else await this.#leave.request({ scopes: [this], reason: "navigation", proceed });
  }

  #leaveManual(): void {
    this.externalRef = "";
    this.outside = {};
    this.#entry?.commit(this.#baseline);
    if (this.#refusalField() === "externalRef") this.shownRefusal = null;
    this.step = null;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      this.#dropDraft();
      this.tendered = "";
      this.step = null;
      this.cashTyped = false;
      this.externalRef = "";
      this.outside = {};
      this.#rowWanted = false;
    }
    if (this.step === "cash" && !this.busy && !this.takesCash) this.#leaveCash();
    if (this.step === "manual" && !this.busy && !this.takesManualCard) this.#leaveManual();
    if (changed.has("refusal")) this.shownRefusal = this.refusal;
    const wanted =
      this.open &&
      this.takesReaderCard &&
      !this.autoPicking &&
      this.equipment !== null &&
      readyPayReader(this.equipment, this.fixedReader) === null;
    if (wanted && !this.#rowWanted && this.step === null && this.confirmation === undefined)
      this.openEquipmentRow();
    this.#rowWanted = wanted;
    // A send under way drops any question already asked about leaving.
    if (changed.has("busy") && this.busy) {
      this.#entry?.commit(this.#baseline);
      this.#cash?.commit("");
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

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  /** The shown field a refusal names, or null when it names none shown. */
  #refusalField(): Field | null {
    const named = this.shownRefusal?.field;
    if (named === "tendered" && this.#cashShown()) return "tendered";
    if (named === "externalRef" && this.step === "manual") return "externalRef";
    return null;
  }

  #fieldErrors(own: ReadonlyMap<Field, string>): Map<Field, string> {
    const errors = new Map(own);
    const field = this.#refusalField();
    if (field !== null)
      errors.set(field, refusalText(this.shownRefusal!, { checkTime: this.checkTimeOffered }));
    return errors;
  }

  #bottomMessage(fieldErrors: ReadonlyMap<Field, string>): string {
    const parts: string[] = [];
    if (fieldErrors.size > 0) parts.push(t("form.fix_fields"));
    if (this.shownRefusal !== null && this.#refusalField() === null)
      parts.push(refusalText(this.shownRefusal, { checkTime: this.checkTimeOffered }));
    return parts.join(" ");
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
    this.shownRefusal = null;
    this.#emit("presented-pay-resend");
  }

  #take(method: Method): void {
    if (!this.open || this.busy || this.confirmation !== undefined || this.#held(method)) return;
    if (method === "card" && !this.takesReaderCard) return;
    if (method === "manual" && !this.takesManualCard) return;
    if (method === "cash" && !this.#cashCheck().ready) return;
    this.shownRefusal = null;
    const ref = this.externalRef.trim();
    const reader = method === "card" ? readyPayReader(this.equipment, this.fixedReader)! : null;
    this.#sent = reader === null ? null : sentCard(reader, this.amount);
    const detail: PresentedPayDetail =
      reader !== null
        ? {
            method: "card",
            ...(reader.id === undefined ? {} : { readerId: reader.id }),
          }
        : method === "cash"
          ? { method: "cash", tendered: typedAmount(this.tendered)! }
          : {
              method: "manual",
              ...(ref === "" ? {} : { externalRef: ref }),
              ...outsideCardValues(this.outside, this.sumUpConnected),
            };
    this.#emit("presented-pay", detail);
  }

  override render() {
    const locked = this.confirmation === undefined ? null : this.#locked(this.confirmation);
    const panel =
      locked === null
        ? (this.#cardWaiting() ?? (this.#cashShown() ? this.#cashScreen() : this.#pay()))
        : html`<div class="body">${locked.body}</div>
            ${locked.actions}`;
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      ?data-pay-docked=${this.panelInset > 0}
      .open=${this.open}
      .fullScreen=${locked === null}
      .ariaLabel=${locked === null ? t("action.pay") : ""}
      .heading=${locked === null ? "" : t("action.confirm_payment")}
      .dismissible=${!this.busy}
      .beforeClose=${this.#entry ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${panel}
    </wt-dialog>`;
  }

  #cardWaiting(): TemplateResult | null {
    if (!this.busy || this.#sent === null) return null;
    return cardWaitingView(this.#sent, {
      heading: t("bill_pay.way_whole"),
      subtitle: this.billName,
      notice: this.notice,
      stop: this.readerStop,
    });
  }

  /** Read from the cash as it is now, so a press before the next render checks what it sends. */
  #cashCheck() {
    const tendered = typedAmount(this.tendered);
    const valid = tendered !== null && compareDecimal(decimal(tendered), decimal("0")) > 0;
    const due = typedAmount(this.amount) === null ? null : decimal(this.amount);
    const short = valid && due !== null && compareDecimal(decimal(tendered), due) < 0;
    const ready = valid && !short && this.takesCash && !this.#held("cash");
    const change =
      ready && tendered !== null && due !== null ? subtractDecimal(decimal(tendered), due) : null;
    return { short, ready, change };
  }

  /** The change is the sheet's own sum: the presented sheet asks the box nothing before taking. */
  #cashScreen(): TemplateResult {
    const { short, ready, change } = this.#cashCheck();
    const errors = this.#fieldErrors(
      new Map<Field, string>(short ? [["tendered", t("bill_pay.tendered_short")]] : []),
    );
    const read = (value: string, typed: boolean) => {
      if (this.busy) return;
      this.tendered = value;
      this.cashTyped = typed;
      this.#cash?.changed();
      this.#changed("tendered");
    };
    const shown: Pick<CashScreen, "refusal" | "notices"> = {
      refusal:
        this.shownRefusal === null || this.#refusalField() === "tendered"
          ? ""
          : refusalText(this.shownRefusal, { checkTime: this.checkTimeOffered }),
      notices: [payNotice(this.notice)],
    };
    return cashPay({
      billName: this.billName,
      due: typedAmount(this.amount) === null ? null : this.amount,
      tendered: this.tendered,
      typed: this.cashTyped,
      change,
      error: errors.get("tendered") ?? "",
      ...shown,
      compactKeys: this.#cashFit.compactKeys,
      crowded: this.#cashFit.crowded,
      recovery: recoveryLink(this.shownRefusal),
      busy: this.busy,
      ready,
      back: () => this.#backFromCash(),
      choose: (amount) => read(amount, false),
      type: (value) => read(value, true),
      proceed: () => this.#take("cash"),
    });
  }

  #pay(): TemplateResult {
    const errors = this.#fieldErrors(new Map());
    const manual = this.step === "manual";
    const amount = this.#money(this.amount);
    const offered = this.takesReaderCard || this.takesCash || this.takesManualCard;
    return quietPay({
      title: t(manual ? "bill_pay.method_other_terminal" : "action.pay"),
      subtitle: this.billName,
      back: manual ? t("action.pay") : this.tableName || t("action.back"),
      wrapBack: false,
      close: () => (manual ? void this.#backFromManual() : this.#requestClose()),
      equipment: this.open ? payDeviceSheet(this, this.busy) : undefined,
      amount,
      body: manual
        ? html`<div class="body">
            ${payNotice(this.notice)}${this.#input(
              "externalRef",
              t("tender.card_ref"),
              this.externalRef,
              {
                error: errors.get("externalRef"),
              },
            )}${outsideCardFields(
              this.outside,
              (value) => {
                this.outside = value;
                this.#entry?.changed();
              },
              this.sumUpConnected,
              this.busy,
            )}
          </div>`
        : html`${payNotice(this.notice, () => this.openEquipmentRow())}
            <div class="whole-actions">
              ${
                this.canPayInParts
                  ? html`<wt-button
                      variant="secondary"
                      data-presented-pay-parts
                      .disabled=${this.busy}
                      @click=${async () => {
                        if (await this.#beforeClose("navigation"))
                          this.#emit("presented-pay-parts");
                      }}
                      >${t("presented_pay.parts")}</wt-button
                    >`
                  : nothing
              }
              ${this.#deferred()}
            </div>
            ${offered ? nothing : html`<p data-pay-no-method>${t("bill_pay.no_method")}</p>`}`,
      actions: html`<wt-form-actions .error=${this.#bottomMessage(errors)}
          >${recoveryLink(this.shownRefusal)}</wt-form-actions
        >
        ${
          manual
            ? html`<wt-foot-button-bar>
                <wt-button
                  variant="primary"
                  data-presented-pay-take
                  .loading=${this.busy}
                  .disabled=${this.busy || !this.takesManualCard || this.#held("manual")}
                  @click=${() => this.#take("manual")}
                  >${t("bill_pay.take")}</wt-button
                >
              </wt-foot-button-bar>`
            : quietTenderActions(amount, this.busy, this.#landscape.matches, {
                card: this.takesReaderCard
                  ? {
                      retry: this.shownRefusal?.code === "declined",
                      disabled: this.#held("card"),
                      run: () => this.#take("card"),
                    }
                  : undefined,
                cash: this.takesCash
                  ? {
                      primary: !this.takesReaderCard && !this.takesManualCard,
                      run: () => this.#openCash(),
                    }
                  : undefined,
                manual: this.takesManualCard
                  ? {
                      primary: !this.takesReaderCard,
                      run: () => {
                        if (this.open && !this.busy && this.takesManualCard) this.step = "manual";
                      },
                    }
                  : undefined,
              })
        }`,
    });
  }

  #deferred(): TemplateResult | typeof nothing {
    const offer = this.deferredOffered;
    if (offer.state === "hidden") return nothing;
    const reason = offer.state === "off" ? t(offer.reason) : null;
    return html`<wt-button
        variant="secondary"
        data-pay-deferred
        aria-description=${reason ?? nothing}
        .disabled=${this.busy || reason !== null}
        @click=${() => {
          if (this.open && !this.busy && reason === null) this.#emit("presented-pay-deferred");
        }}
      >
        ${t("deferred_close.title")}
      </wt-button>
      ${reason === null ? nothing : html`<p data-pay-deferred-reason>${reason}</p>`}`;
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
          ? html`<dl class="balance">
              <dt>${t("label.tendered")}</dt>
              <dd data-presented-pay-tendered>${this.#money(tender.amount)}</dd>
              <dt>${t("label.change")}</dt>
              <dd data-presented-pay-change>
                ${formatMoney(
                  subtractDecimal(decimal(tender.amount), decimal(outstanding)),
                  currentLocale(),
                )}
              </dd>
            </dl>`
          : html`<wt-input
              name="externalRef"
              autocomplete="off"
              disabled
              .label=${t("tender.card_ref")}
              .value=${tender.externalRef ?? ""}
            ></wt-input>`
      }
      ${outsideCardSummary(tender.method === "card" ? tender : {})}
      ${this.busy ? nothing : html`<p role="status">${t("sale.unconfirmed")}</p>`}
      ${payNotice(this.notice)}`;
    const actions = html`<wt-form-actions
      slot="footer"
      .error=${this.shownRefusal === null ? "" : refusalText(this.shownRefusal, { checkTime: this.checkTimeOffered })}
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
        .loading=${this.busy}
        .disabled=${this.busy}
        @click=${() => this.#resend()}
      >
        ${t("action.confirm_payment")}
      </wt-button>
    </wt-form-actions>`;
    return { body, actions };
  }

  #lockedMethod(method: "cash" | "manual"): TemplateResult {
    return html`<label class="option">
      <input type="radio" name="method" .value=${method} .checked=${true} />
      <span>${t(method === "cash" ? "tender.cash" : "bill_pay.method_other_terminal")}</span>
    </label>`;
  }

  #input(
    name: "externalRef",
    label: string,
    value: string,
    opts: { error?: string },
  ): TemplateResult {
    return html`<wt-input
      name=${name}
      autocomplete="off"
      .disabled=${this.busy}
      .label=${label}
      .value=${value}
      .error=${opts.error ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.externalRef = event.detail.value;
        this.#entry?.changed();
        this.#changed(name);
      }}
      @keydown=${(event: KeyboardEvent) =>
        submitOnEnter(
          event,
          this.shadowRoot!.querySelector<HTMLElement>("[data-presented-pay-take]"),
        )}
    ></wt-input>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-presented-pay-dialog": TillPresentedPayDialog;
  }
}

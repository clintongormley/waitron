import {
  outsideCardFields,
  outsideCardValues,
  outsideCardStyles,
  outsideCardSummary,
} from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { choiceRowStyles } from "./choice-styles.js";
import { recoveryLink } from "./recovery-refusal.js";
import { cashDraft, cashPay, cashPayStyles } from "./cash-pay.js";
import { leavePaymentDraft } from "./bill-pay-draft.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import {
  baseStyles,
  focusFirstInvalid,
  leaveCoordinatorFor,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import {
  payNotice,
  payNoticeStyles,
  payScanView,
  readerButtonLabel,
  type SheetView,
} from "./pay-equipment.js";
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
import { typedAmount, typedMoney } from "../state/bill-payment.js";
import type { DeferredOffer } from "../state/deferred-close.js";
import {
  heldForEquipment,
  payRowWantsOpen,
  readyPayReader,
  type FixedReader,
} from "../state/pay-equipment.js";

type Method = "card" | "cash" | "manual";
type Field = "tendered" | "externalRef";

export type PresentedPayDetail =
  | { method: "card"; readerId?: string }
  | { method: "cash"; tendered: string }
  | ({
      method: "manual";
      externalRef?: string;
    } & OutsideCardDetails);

/** What the waiter has typed: the cash handed over and the operation number. */
interface EntryDraft {
  tendered: string;
  externalRef: string;
  outside: OutsideCardDetails;
}

/** Two cash entries that are the same amount however spelled; anything else as typed. */
function cashKey(value: string): string {
  return typedMoney(value) ?? `typed:${value.trim()}`;
}

/**
 * A presented bill's pay sheet on a handheld: the whole amount, in one payment, by card on the
 * reader the row names, in cash, or on another card machine. It only asks: `presented-pay` carries
 * what to take, and the app answers with {@link busy} and {@link refusal}.
 */
@customElement("till-presented-pay-dialog")
export class TillPresentedPayDialog extends LitElement {
  static override styles = [
    baseStyles,
    choiceRowStyles,
    outsideCardStyles,
    payNoticeStyles,
    cardWaitingStyles,
    cashPayStyles,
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

      .muted {
        color: var(--wt-color-text-muted);
      }

      .deferred {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .deferred p {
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
  @property({ type: Boolean }) takesManualCard = false;
  /** The profile takes a card on a reader the till drives. */
  @property({ type: Boolean }) takesReaderCard = false;
  @property({ attribute: false }) equipment: DeviceEquipment | null = null;
  @property({ attribute: false }) equipmentSaving: { role: EquipmentRole; id: string } | null =
    null;
  @property({ attribute: false }) equipmentErrors: Partial<Record<EquipmentRole, string>> = {};
  @property({ attribute: false }) readerReason: string | null = null;
  @property({ attribute: false }) readerHint: string | null = null;
  @property({ type: Boolean }) canScan = false;
  /** What a sticker's tap or scan did while the sheet is open. */
  @property({ attribute: false }) notice: PayNotice | null = null;
  @property({ type: Boolean }) askNfc = false;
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

  @state() private method: Method = "card";
  @state() private tendered = "";
  /** Cash shows the shared Cash screen in place of the sheet. */
  @state() private cashOpen = false;
  @state() private cashTyped = false;
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  @state() private attempted = false;
  /** The refusal still shown: it goes when the field it names changes, or at the next request. */
  @state() private shownRefusal: PayRefusal | null = null;
  @state() private rowOpen = false;
  /** The row's QR has put the camera in place of the form. */
  @state() private scanning = false;
  #rowWanted = false;
  @property({ attribute: false }) readerStop?: ReaderStopControl;
  /** The card payment out on a reader. */
  #sent: SentCard | null = null;
  #leave?: LeaveCoordinator;
  #entry?: DraftScope<EntryDraft>;
  #cash?: DraftScope<string>;
  #methodBeforeCash: Method = "card";
  readonly #baseline: EntryDraft = { tendered: "", externalRef: "", outside: {} };
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (reason === "escape" && this.#cashShown()) {
      this.#backFromCash();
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
        tendered: this.tendered,
        externalRef: this.externalRef,
        outside: this.outside,
      }),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        cashKey(a.tendered) === cashKey(b.tendered) &&
        a.externalRef.trim() === b.externalRef.trim() &&
        outsideCardValues(a.outside, this.sumUpConnected).externalProvider ===
          outsideCardValues(b.outside, this.sumUpConnected).externalProvider &&
        (a.outside.externalMachine ?? "").trim() === (b.outside.externalMachine ?? "").trim(),
      restore: (value) => {
        this.tendered = value.tendered;
        this.externalRef = value.externalRef;
        this.outside = value.outside;
        this.attempted = false;
      },
    });
    this.#entry?.commit(this.#baseline);
  }

  #cashShown(): boolean {
    return this.cashOpen && this.confirmation === undefined && !this.scanning;
  }

  #openCash(): void {
    this.cashOpen = true;
    this.attempted = false;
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
    this.cashOpen = false;
    this.#entry?.changed();
  }

  #backFromCash(): void {
    if (this.busy) return;
    void leavePaymentDraft(this.#leave, this.#cash, () => {
      this.#leaveCash();
      this.method = this.#methodBeforeCash;
    });
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      this.#dropDraft();
      this.method = this.#methods()[0] ?? "card";
      this.tendered = "";
      this.cashOpen = false;
      this.cashTyped = false;
      this.externalRef = "";
      this.outside = {};
      this.attempted = false;
      this.rowOpen = false;
      this.#rowWanted = false;
    }
    const offered = this.#methods();
    if (offered.length > 0 && !offered.includes(this.method)) this.method = offered[0]!;
    if (this.cashOpen && this.method !== "cash") this.#leaveCash();
    if (changed.has("refusal")) this.shownRefusal = this.refusal;
    const wanted =
      this.open && !this.autoPicking && payRowWantsOpen(this.equipment, this.fixedReader);
    if (wanted && !this.#rowWanted) this.rowOpen = true;
    this.#rowWanted = wanted;
    // A send under way drops any question already asked about leaving.
    if (changed.has("busy") && this.busy) {
      this.#entry?.commit(this.#baseline);
      this.#cash?.commit("");
    }
    if (changed.has("busy") && !this.busy) this.#sent = null;
    this.#syncDraft();
  }

  /** The app has put a refusal under one of the row's fields: the row opens so it shows. */
  openEquipmentRow(): void {
    this.rowOpen = true;
  }

  #methods(): Method[] {
    return [
      ...(this.takesReaderCard ? (["card"] as const) : []),
      ...(this.takesCash ? (["cash"] as const) : []),
      ...(this.takesManualCard ? (["manual"] as const) : []),
    ];
  }

  #offered(): boolean {
    return this.#methods().length > 0;
  }

  #held(): boolean {
    return heldForEquipment(this.method === "card", this);
  }

  #money(amount: string): string {
    return formatMoney(amount, currentLocale());
  }

  #ownErrors(): Map<Field, string> {
    const errors = new Map<Field, string>();
    if (this.method === "cash") {
      const tendered = typedAmount(this.tendered);
      if (tendered === null || compareDecimal(decimal(tendered), decimal("0")) <= 0)
        errors.set("tendered", t("bill_pay.tendered_invalid"));
      else if (
        typedAmount(this.amount) !== null &&
        compareDecimal(decimal(tendered), decimal(this.amount)) < 0
      )
        errors.set("tendered", t("bill_pay.tendered_short"));
    }
    return errors;
  }

  /** The shown field a refusal names, or null when it names none shown. */
  #refusalField(): Field | null {
    const named = this.shownRefusal?.field;
    if (named === "tendered" && this.method === "cash" && this.#cashShown()) return "tendered";
    if (named === "externalRef" && this.method === "manual") return "externalRef";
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

  async #take(): Promise<void> {
    if (!this.open || this.busy || !this.#offered() || this.#held()) return;
    if (this.method === "cash" && !this.cashOpen) {
      this.#methodBeforeCash = "cash";
      this.#openCash();
      return;
    }
    this.attempted = true;
    this.shownRefusal = null;
    if (this.#ownErrors().size > 0) {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    const ref = this.externalRef.trim();
    const reader =
      this.method === "card" ? readyPayReader(this.equipment, this.fixedReader)! : null;
    this.#sent = reader === null ? null : sentCard(reader, this.amount);
    const detail: PresentedPayDetail =
      reader !== null
        ? {
            method: "card",
            ...(reader.id === undefined ? {} : { readerId: reader.id }),
          }
        : this.method === "cash"
          ? { method: "cash", tendered: typedAmount(this.tendered)! }
          : {
              method: "manual",
              ...(ref === "" ? {} : { externalRef: ref }),
              ...outsideCardValues(this.outside, this.sumUpConnected),
            };
    this.#emit("presented-pay", detail);
  }

  override render() {
    const waiting = this.#cardWaiting() ?? (this.#cashShown() ? this.#cashScreen() : null);
    const view = waiting === null ? this.#view() : null;
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      .open=${this.open}
      .fullScreen=${waiting !== null}
      .ariaLabel=${waiting === null ? "" : t("action.pay")}
      .heading=${
        waiting !== null
          ? ""
          : this.tableName === ""
            ? t("action.pay")
            : t("bill_pay.title_table").replace("{table}", () => this.tableName)
      }
      .dismissible=${!this.busy}
      .beforeClose=${this.#entry ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${
        view === null
          ? waiting
          : html`<div class="body">${view.body}</div>
              ${view.actions}`
      }
    </wt-dialog>`;
  }

  #view(): SheetView {
    if (this.confirmation !== undefined) return this.#locked(this.confirmation);
    if (this.scanning) return payScanView(this, () => (this.scanning = false), this.notice);
    return this.#form();
  }

  #cardWaiting(): TemplateResult | null {
    if (!this.busy || this.#sent === null || this.confirmation !== undefined || this.scanning)
      return null;
    return cardWaitingView(this.#sent, {
      heading: t("bill_pay.way_whole"),
      subtitle: this.billName,
      notice: this.notice,
      stop: this.readerStop,
    });
  }

  /** The change is the sheet's own sum: the presented sheet asks the box nothing before taking. */
  #cashScreen(): TemplateResult {
    const tendered = typedAmount(this.tendered);
    const valid = tendered !== null && compareDecimal(decimal(tendered), decimal("0")) > 0;
    const own = valid ? this.#ownErrors() : new Map<Field, string>();
    const errors = this.#fieldErrors(own);
    const ready = valid && own.size === 0 && !this.#held();
    const change =
      ready && tendered !== null && typedAmount(this.amount) !== null
        ? subtractDecimal(decimal(tendered), decimal(this.amount))
        : null;
    const read = (value: string, typed: boolean) => {
      if (this.busy) return;
      this.tendered = value;
      this.cashTyped = typed;
      this.#cash?.changed();
      this.#entry?.changed();
      this.#changed("tendered");
    };
    return cashPay({
      billName: this.billName,
      due: typedAmount(this.amount) === null ? null : this.amount,
      tendered: this.tendered,
      typed: this.cashTyped,
      change,
      error: errors.get("tendered") ?? "",
      bottom: this.#bottomMessage(errors),
      recovery: recoveryLink(this.shownRefusal),
      notices: html`${payNotice(this.notice)}`,
      busy: this.busy,
      ready,
      back: () => this.#backFromCash(),
      choose: (amount) => read(amount, false),
      type: (value) => read(value, true),
      proceed: () => {
        if (ready) void this.#take();
      },
    });
  }

  #form(): SheetView {
    const own = this.attempted ? this.#ownErrors() : new Map<Field, string>();
    const errors = this.#fieldErrors(own);
    const reader = this.method === "card" ? readyPayReader(this.equipment, this.fixedReader) : null;
    const body = html`<dl class="balance" data-presented-pay-balance>
        <dt>${t("presented_pay.balance")}</dt>
        <dd>${this.#money(this.amount)}</dd>
      </dl>
      ${
        this.canPayInParts
          ? html`<div class="deferred">
              <wt-button
                variant="secondary"
                data-presented-pay-parts
                .disabled=${this.busy}
                @click=${async () => {
                  if (await this.#beforeClose("navigation")) this.#emit("presented-pay-parts");
                }}
                >${t("presented_pay.parts")}</wt-button
              >
            </div>`
          : html`<p class="whole" data-presented-pay-whole>${t("presented_pay.whole_only")}</p>`
      }
      ${this.#deferred()} ${this.#methodFields(errors)}
      ${this.#methods().length === 0 ? payNotice(this.notice) : nothing}`;
    const actions = html`<wt-form-actions slot="footer" .error=${this.#bottomMessage(errors)}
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
        data-presented-pay-take
        .loading=${this.busy}
        .disabled=${this.busy || own.size > 0 || !this.#offered() || this.#held()}
        @click=${() => void this.#take()}
      >
        ${
          reader === null
            ? t("bill_pay.take")
            : this.shownRefusal?.code === "declined"
              ? t("bill_pay.retry")
              : readerButtonLabel(reader.name, this.#money(this.amount))
        }
      </wt-button>
    </wt-form-actions>`;
    return { body, actions };
  }

  #deferred(): TemplateResult | typeof nothing {
    const offer = this.deferredOffered;
    if (offer.state === "hidden") return nothing;
    const reason = offer.state === "off" ? t(offer.reason) : null;
    return html`<div class="deferred">
      <wt-button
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
      ${reason === null ? nothing : html`<p data-pay-deferred-reason>${reason}</p>`}
    </div>`;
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
          ${this.#methodRadio(tender.method === "cash" ? "cash" : "manual", true)}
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

  #methodRadio(method: Method, checked = this.method === method): TemplateResult {
    const label = {
      card: "tender.card",
      cash: "tender.cash",
      manual: "bill_pay.method_other_terminal",
    } as const;
    return html`<label class="option">
      <input
        type="radio"
        name="method"
        .value=${method}
        .checked=${checked}
        @change=${(event: Event) => {
          event.stopPropagation();
          if (method !== "cash") {
            this.method = method;
            return;
          }
          this.#methodBeforeCash = this.method;
          this.method = method;
          this.#openCash();
        }}
      />
      <span>${t(label[method])}</span>
    </label>`;
  }

  #methodFields(errors: ReadonlyMap<Field, string>): TemplateResult {
    const methods = this.#methods();
    return html`<fieldset class="choice" data-pay-method ?disabled=${this.busy}>
        <legend>${t("bill_pay.method")}</legend>
        ${
          methods.length === 0
            ? html`<p class="muted" data-pay-no-method>${t("bill_pay.no_method")}</p>`
            : html`<div class="options">${methods.map((method) => this.#methodRadio(method))}</div>`
        }
      </fieldset>
      ${
        methods.length === 0
          ? nothing
          : html`${
              this.method === "manual"
                ? html`${this.#input("externalRef", t("tender.card_ref"), this.externalRef, {
                    error: errors.get("externalRef"),
                  })}${outsideCardFields(
                    this.outside,
                    (value) => {
                      this.outside = value;
                      this.#entry?.changed();
                    },
                    this.sumUpConnected,
                    this.busy,
                  )}`
                : nothing
            }
            ${this.#equipmentRow()}`
      }`;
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

  /** The reader and printer row; its events bubble out to the app unchanged. */
  #equipmentRow(): TemplateResult {
    return html`${payNotice(this.notice)}<till-pay-equipment
        .equipment=${this.equipment}
        .cardRequired=${this.method === "card"}
        .open=${this.rowOpen}
        .saving=${this.equipmentSaving}
        .fieldErrors=${this.equipmentErrors}
        .readerReason=${this.readerReason}
        .readerHint=${this.readerHint}
        .canScan=${this.canScan}
        .askNfc=${this.askNfc}
        .disabled=${this.busy}
        .fixedReader=${this.fixedReader}
        @pay-equipment-toggle=${(event: CustomEvent<{ open: boolean }>) =>
          (this.rowOpen = event.detail.open)}
        @pay-equipment-qr=${() => (this.scanning = true)}
      ></till-pay-equipment>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-presented-pay-dialog": TillPresentedPayDialog;
  }
}

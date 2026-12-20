import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  FormFeedback,
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  parseDecimalInput,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type { WtInvoiceRecipientFields } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { invoiceRecipientLabels } from "@waitron/ui/src/components/invoice-recipient-labels.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { codeMessage, currentLocale } from "@waitron/dashboard-kit";
import {
  formatAbsoluteDate,
  formatInvalidFieldsMessage,
  formatMoney,
  localToday,
} from "@waitron/shared";
import { t } from "./strings.js";
import type { Booking, BookingPaymentInput } from "./client.js";

export interface RecordBookingPaymentDetail {
  bookingId: string;
  body: BookingPaymentInput;
}

/** A refused request, as the dashboard's request rejects it. */
export interface PaymentRefusal {
  code: string;
  params?: Record<string, unknown>;
}

type InvoiceKind = "ticket" | "full";
type Purpose = BookingPaymentInput["purpose"];

interface PaymentDraft {
  /** Empty until the person chooses; there is no default. */
  purpose: Purpose | "";
  amount: string;
  receivedOn: string;
  kind: InvoiceKind;
}

type OwnField = "amount" | "receivedOn";

const AMOUNT = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

/** The amount as the route reads it, two decimals; undefined when it cannot be one over zero. */
export function wireAmount(text: string): string | undefined {
  const match = AMOUNT.exec(parseDecimalInput(text) ?? "");
  if (match === null) return undefined;
  const whole = match[1]!.replace(/^0+(?=\d)/, "");
  const cents = (match[2] ?? "").padEnd(2, "0");
  return /[1-9]/.test(whole + cents) ? `${whole}.${cents}` : undefined;
}

export function guestsText(count: number, locale = currentLocale()): string {
  const key =
    new Intl.PluralRules(locale).select(count) === "one"
      ? "payment.guests_one"
      : "payment.guests_other";
  return t(key).replace("{count}", () => new Intl.NumberFormat(locale).format(count));
}

@customElement("dashboard-booking-payment-dialog")
export class BookingPaymentDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .field {
        display: block;
        margin-bottom: var(--wt-space-4);
      }
      /* wt-dialog's max-height still bounds it, so the company fields scroll inside it. */
      wt-modal::part(dialog) {
        height: fit-content;
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) booking: Booking | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) refusal: PaymentRefusal | null = null;
  /** Offered when the person may use the venue's address search. */
  @property({ attribute: false }) lookupAddress?: WtInvoiceRecipientFields["lookupAddress"];

  @state() private purpose: Purpose | "" = "";
  @state() private amount = "";
  @state() private receivedOn = "";
  @state() private kind: InvoiceKind = "ticket";
  readonly #feedback = new FormFeedback(this);

  #identity: string | null | undefined;
  #opening = {};
  #submissionId = crypto.randomUUID();
  #submitted?: PaymentDraft;
  #scope?: DraftScope<PaymentDraft>;
  #baseline?: PaymentDraft;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    const opening = this.#opening;
    const fields = this.#fields();
    const outcome = await this.#leave!.request({
      scopes: fields ? [this, fields] : [this],
      reason,
      proceed() {},
    });
    return opening === this.#opening && outcome === "proceeded";
  };

  #fields(): WtInvoiceRecipientFields | null {
    return this.shadowRoot?.querySelector("wt-invoice-recipient-fields") ?? null;
  }

  #value(): PaymentDraft {
    return {
      purpose: this.purpose,
      amount: this.amount,
      receivedOn: this.receivedOn,
      kind: this.kind,
    };
  }

  #restore(value: PaymentDraft): void {
    this.purpose = value.purpose;
    this.amount = value.amount;
    this.receivedOn = value.receivedOn;
    this.kind = value.kind;
  }

  #disposeDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#disposeDraft();
    this.#opening = {};
    super.disconnectedCallback();
  }

  /** Taken as the write starts; `succeeded` closes the dialog once the payment is recorded. */
  writeCompletion(): { isCurrent(): boolean; succeeded(): boolean } {
    const opening = this.#opening;
    const scope = this.#scope;
    const submitted = this.#submitted;
    const fields = this.#fields();
    const fieldsCommitted = fields?.commit();
    const isCurrent = () => this.isConnected && this.open && opening === this.#opening;
    return {
      isCurrent,
      succeeded: () => {
        if (!isCurrent()) return false;
        if (submitted) scope?.commit(submitted);
        fieldsCommitted?.();
        fields?.close();
        this.#disposeDraft();
        this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
        this.open = false;
        return true;
      },
    };
  }

  override willUpdate(changed: PropertyValues): void {
    const identity = this.booking?.id ?? null;
    if (identity !== this.#identity || (changed.has("open") && this.open)) {
      this.#disposeDraft();
      this.#identity = identity;
      this.#opening = {};
      this.#submissionId = crypto.randomUUID();
      this.#submitted = undefined;
      this.#baseline = undefined;
      this.#restore({ purpose: "", amount: "", receivedOn: localToday(), kind: "ticket" });
      this.#feedback.reset();
    } else if (changed.has("refusal")) {
      this.#feedback.newRefusal("refusal");
    }
    if (!this.open) this.#disposeDraft();
    else if (this.isConnected && !this.#scope) {
      this.#baseline ??= this.#value();
      const draft = draftScopeFor<PaymentDraft>(this, {
        id: this,
        current: () => this.#value(),
        snapshot: (value) => ({ ...value }),
        equal: (a, b) =>
          a.purpose === b.purpose &&
          a.kind === b.kind &&
          a.receivedOn === b.receivedOn &&
          (wireAmount(a.amount) ?? a.amount) === (wireAmount(b.amount) ?? b.amount),
        restore: (value) => this.#restore(value),
      });
      this.#leave = draft.coordinator;
      this.#scope = draft.scope;
      draft.scope.commit(this.#baseline);
    }
  }

  #edit(field: OwnField, event: CustomEvent<{ value: string }>, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    if (field === "amount") this.#feedback.editNumber(field);
    if (this.#refusedField() === field || this.#refusalIsTheLimit())
      this.#feedback.dismiss("refusal");
    this[field] = event.detail.value;
    this.#scope?.changed();
  }

  #choosePurpose(event: CustomEvent<{ value: string }>, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    const value = event.detail.value;
    this.purpose = value === "advance" || value === "deposit" ? value : "";
    this.#scope?.changed();
  }

  #chooseKind(event: CustomEvent<{ value: string }>, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    if (this.#refusalIsTheLimit()) this.#feedback.dismiss("refusal");
    this.kind = event.detail.value === "full" ? "full" : "ticket";
    this.#scope?.changed();
  }

  #ownErrors(): Partial<Record<OwnField, string>> {
    const errors: Partial<Record<OwnField, string>> = {};
    if (this.amount.trim() === "") errors.amount = t("payment.amount_required");
    else if (wireAmount(this.amount) === undefined) errors.amount = t("payment.amount_invalid");
    if (this.receivedOn === "") errors.receivedOn = t("payment.received_on_required");
    return errors;
  }

  /** Answers this amount as a receipt; another amount or kind is a different question. */
  #refusalIsTheLimit(): boolean {
    return this.refusal?.code === "sale.total_exceeds_simplified_limit";
  }

  /** The dialog's own field a refusal names, when it still shows. */
  #refusedField(): OwnField | undefined {
    const refusal = this.refusal;
    if (refusal?.code !== "management.request_invalid") return undefined;
    const field = refusal.params?.field;
    return field === "amount" || field === "receivedOn" ? field : undefined;
  }

  #refusalErrors(): Partial<Record<OwnField, string>> {
    if (!this.#feedback.shows("refusal")) return {};
    const field = this.#refusedField();
    if (field === "amount") return { amount: t("payment.amount_invalid") };
    if (field === "receivedOn") return { receivedOn: t("payment.received_on_future") };
    return {};
  }

  /** A refusal naming a company field, which the fields show under it. */
  #recipientRefusal(): { message: string; field: string } | undefined {
    const refusal = this.refusal;
    if (refusal?.code !== "invoice.recipient_invalid" || !this.#feedback.shows("refusal"))
      return undefined;
    const field = refusal.params?.field;
    return { message: codeMessage(refusal.code), field: typeof field === "string" ? field : "" };
  }

  /** The refusal's bottom message, when no field shows it. */
  #requestMessage(): string {
    const refusal = this.refusal;
    if (refusal === null || !this.#feedback.shows("refusal") || this.#refusedField()) return "";
    const recipient = this.#recipientRefusal();
    if (recipient && this.#fields()?.showsRefusal(recipient.message, recipient.field)) return "";
    const limit = refusal.params?.limit;
    if (refusal.code === "sale.total_exceeds_simplified_limit" && typeof limit === "string")
      return t("payment.over_limit").replace("{limit}", () => formatMoney(limit, currentLocale()));
    // A reused id here follows an attempt that recorded and was then edited: the payment exists.
    if (refusal.code === "submission.id_reused") return t("payment.already_recorded");
    return codeMessage(refusal.code);
  }

  /** The company fields now drawn with an error. */
  #invalidRecipientFields(): number {
    const fields = this.#fields();
    if (!fields?.failed) return 0;
    return [...fields.querySelectorAll<HTMLElement & { error?: unknown }>("[name]")].filter(
      (field) => typeof field.error === "string" && field.error !== "",
    ).length;
  }

  #confirm(event: Event, opening: object): void {
    event.stopPropagation();
    const booking = this.booking;
    if (this.busy || !booking || !this.isConnected || !this.open || opening !== this.#opening)
      return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    const purpose = this.purpose;
    if (Object.keys(this.#ownErrors()).length > 0 || purpose === "") {
      void this.updateComplete.then(() => {
        if (this.isConnected && this.open && opening === this.#opening)
          focusFirstInvalid(this.shadowRoot!);
      });
      return;
    }
    let invoice: BookingPaymentInput["invoice"] = { kind: "ticket" };
    if (this.kind === "full") {
      const fields = this.#fields()!;
      const details = fields.check();
      void fields.updateComplete.then(() => this.requestUpdate());
      if (details === undefined) return;
      invoice = { kind: "full", recipient: details.recipient };
    } else this.#fields()?.forgetCheck();
    this.#submitted = this.#value();
    this.dispatchEvent(
      new CustomEvent<RecordBookingPaymentDetail>("record-booking-payment", {
        detail: {
          bookingId: booking.id,
          body: {
            amount: wireAmount(this.amount)!,
            receivedOn: this.receivedOn,
            invoice,
            purpose,
            submissionId: this.#submissionId,
          },
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #onClose(event: Event, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    this.#fields()?.close();
    this.#disposeDraft();
    this.open = false;
    this.dispatchEvent(new CustomEvent("wt-close", { detail: {}, bubbles: true, composed: true }));
  }

  #description(): string {
    const b = this.booking;
    if (!b) return "";
    const locale = currentLocale();
    return [b.contactName, formatAbsoluteDate(b.bookingDate, locale), guestsText(b.partySize)].join(
      " · ",
    );
  }

  #companyFields(opening: object) {
    const recipient = this.#recipientRefusal();
    return html`<wt-invoice-recipient-fields
      .labels=${invoiceRecipientLabels(t)}
      .locale=${currentLocale()}
      .refusal=${recipient?.message ?? ""}
      .refusalField=${recipient?.field ?? ""}
      .lookupAddress=${this.lookupAddress}
      .submitButton=${() => this.shadowRoot?.querySelector<HTMLElement>("[data-test=record-payment]") ?? null}
      @wt-invoice-recipient-change=${(event: Event) => {
        event.stopPropagation();
        if (opening !== this.#opening) return;
        if (recipient) this.#feedback.dismiss("refusal");
        void this.#fields()?.updateComplete.then(() => this.requestUpdate());
      }}
    ></wt-invoice-recipient-fields>`;
  }

  override render() {
    const opening = this.#opening;
    const save = saveActionState(this.#scope);
    const own = this.#ownErrors();
    const shown = { ...this.#feedback.validation(own), ...this.#refusalErrors() };
    const ownValid = Object.keys(own).length === 0;
    // Missing, it is refused at the press like the company fields, so Save stays pressable.
    const purposeError =
      this.#feedback.attempted && this.purpose === "" ? t("payment.purpose_required") : "";
    const failed = this.#fields()?.failed === true;
    const fieldKeys = new Set<string>(Object.keys(shown));
    const companyInvalid = this.kind === "full" ? this.#invalidRecipientFields() : 0;
    const counted = fieldKeys.size + companyInvalid + (purposeError === "" ? 0 : 1);
    const message = [
      this.#requestMessage(),
      this.kind === "full" && counted > 0
        ? formatInvalidFieldsMessage(counted, currentLocale())
        : "",
    ]
      .filter((part) => part !== "")
      .join(" ");
    const locale = currentLocale();
    return html`${keyed(
      opening,
      html`
        <wt-modal
          size="standard"
          heading=${t("payment.record")}
          description=${this.#description()}
          .open=${this.open}
          .dismissible=${!this.busy}
          .beforeClose=${this.#leave ? this.#beforeClose : undefined}
          @keydown=${(e: KeyboardEvent) => {
            if (opening === this.#opening && this.isConnected && this.open)
              submitOnEnter(
                e,
                this.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]"),
              );
          }}
          @wt-close=${(e: Event) => this.#onClose(e, opening)}
        >
          <wt-segmented-control
            class="field"
            name="purpose"
            label=${t("payment.purpose")}
            hide-label
            .options=${[
              { value: "deposit", label: t("payment.purpose_deposit") },
              { value: "advance", label: t("payment.purpose_advance") },
            ]}
            .value=${this.purpose}
            .error=${purposeError}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#choosePurpose(e, opening)}
          ></wt-segmented-control>
          <wt-price-input
            class="field"
            name="amount"
            fixed-unit
            locale=${locale}
            label=${t("payment.amount")}
            required
            .value=${this.amount}
            .error=${shown.amount ?? ""}
            @focusout=${() => this.#feedback.leaveNumber("amount")}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#edit("amount", e, opening)}
          ></wt-price-input>
          <wt-input
            class="field"
            type="date"
            name="received-on"
            label=${t("payment.received_on")}
            required
            .value=${this.receivedOn}
            .error=${shown.receivedOn ?? ""}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#edit("receivedOn", e, opening)}
          ></wt-input>
          <wt-segmented-control
            class="field"
            name="invoice-kind"
            label=${t("payment.invoice_kind")}
            hide-label
            .options=${[
              { value: "ticket", label: t("payment.receipt") },
              { value: "full", label: t("payment.full_invoice") },
            ]}
            .value=${this.kind}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#chooseKind(e, opening)}
          ></wt-segmented-control>
          ${this.kind === "full" ? this.#companyFields(opening) : nothing}

          <wt-form-actions slot="footer" .error=${message}>
            <wt-button
              slot="cancel"
              variant="secondary"
              ?disabled=${this.busy}
              @click=${(event: Event) => {
                const button = event.currentTarget as HTMLElement;
                void button.closest("wt-modal")!.requestClose("cancel");
              }}
              >${t("action.cancel")}</wt-button
            >
            <wt-button
              variant=${ownValid && !failed ? save.variant : "secondary"}
              data-test="record-payment"
              ?loading=${this.busy}
              ?disabled=${save.unchanged || this.busy || !ownValid || failed}
              @click=${(e: Event) => this.#confirm(e, opening)}
              >${t("payment.record_action")}</wt-button
            >
          </wt-form-actions>
        </wt-modal>
      `,
    )}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-booking-payment-dialog": BookingPaymentDialog;
  }
}

import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  EMPTY_REQUIRED,
  FormFeedback,
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  parseDecimalInput,
  printerDetail,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { cashFrom } from "@waitron/ui/src/bill-money/cash-from.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  keptRead,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  invoiceRecipientFieldsStyles,
  type InvoiceRecipientFieldsLabels,
  type InvoiceSend,
  type WtInvoiceRecipientFields,
} from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import {
  invoiceRecipientLabels,
  type InvoiceSendLabelKey,
} from "@waitron/ui/src/components/invoice-recipient-labels.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { codeMessage, currentLocale, readFailure } from "@waitron/dashboard-kit";
import {
  formatAbsoluteDate,
  formatInvalidFieldsMessage,
  formatMoney,
  localToday,
} from "@waitron/shared";
import { t, type BookingsKey } from "./strings.js";
import type {
  Booking,
  BookingApi,
  BookingPaymentInput,
  DocumentPrinters,
  PaymentDelivery,
  PaymentDeliveryWays,
} from "./client.js";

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
  method: "" | "cash" | "outside_waitron";
  note: string;
  drawer: string;
  amount: string;
  receivedOn: string;
  kind: InvoiceKind;
}

type OwnField = "amount" | "receivedOn";

const SEND_WORDS: Record<InvoiceKind, Record<InvoiceSendLabelKey, BookingsKey>> = {
  ticket: {
    "invoice.send_heading": "payment.receipt",
    "invoice.send_print": "payment.print_receipt",
    "invoice.send_email": "payment.email_receipt",
    "invoice.printer": "payment.receipt_printer",
    "invoice.email": "payment.receipt_address",
    "invoice.email_invalid": "payment.email_invalid",
  },
  full: {
    "invoice.send_heading": "payment.full_invoice",
    "invoice.send_print": "payment.print_invoice",
    "invoice.send_email": "payment.email_invoice",
    "invoice.printer": "payment.invoice_printer",
    "invoice.email": "payment.invoice_address",
    "invoice.email_invalid": "payment.email_invalid",
  },
};

function formLabels(kind: InvoiceKind): InvoiceRecipientFieldsLabels {
  return {
    ...invoiceRecipientLabels(t, (key) => t(SEND_WORDS[kind][key])),
    printerRequired: true,
  };
}

function wireDelivery(send: InvoiceSend | undefined): PaymentDelivery | null {
  if (send?.by === "print") return { medium: "print", printerId: send.printer };
  if (send?.by === "email") return { medium: "email", recipient: send.address.trim() };
  return null;
}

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
    firstReadNoticeStyles,
    invoiceRecipientFieldsStyles,
    css`
      :host {
        display: block;
      }
      .field {
        display: block;
        margin-bottom: var(--wt-space-4);
      }
      wt-modal::part(description),
      .refund-place,
      .no-way {
        color: var(--wt-color-text-muted);
      }
      .no-way {
        margin: 0 0 var(--wt-space-4);
      }
      .place {
        display: grid;
        gap: var(--wt-space-2);
        max-inline-size: var(--wt-field-max-width);
      }
      .drawer-loading {
        min-block-size: var(--wt-field-height);
      }
      wt-placeholder {
        max-inline-size: var(--wt-field-max-width);
        block-size: var(--wt-field-height);
      }
      wt-placeholder + .first-read-notice[data-stage="waiting"] {
        margin-block-start: var(--wt-space-2);
      }
      [data-first-read-failed] {
        max-inline-size: var(--wt-field-max-width);
      }
      .read-kept > [data-first-read-failed] {
        margin-block-end: var(--wt-space-4);
      }
      wt-invoice-recipient-fields {
        max-inline-size: var(--wt-field-max-width);
        gap: var(--wt-space-4);
        margin-block-end: var(--wt-space-2);
      }
      wt-invoice-recipient-fields .pair {
        row-gap: var(--wt-space-4);
      }
      wt-invoice-recipient-fields [name="delivery"] + * {
        margin-block-start: calc(var(--wt-space-2) - var(--wt-space-4));
      }
      .swap {
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-weight: var(--wt-font-weight-bold);
        --wt-action-border-color: transparent;
        display: flex;
        justify-content: center;
        max-inline-size: var(--wt-field-max-width);
      }
      /* wt-dialog's max-height still bounds it, so the company fields scroll inside it. */
      wt-modal::part(dialog) {
        height: fit-content;
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) api!: Pick<BookingApi, "readPaymentDelivery">;
  @property({ attribute: false }) booking: Booking | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) refusal: PaymentRefusal | null = null;
  /** Offered when the person may use the venue's address search. */
  @property({ attribute: false }) lookupAddress?: WtInvoiceRecipientFields["lookupAddress"];

  @state() private purpose: Purpose | "" = "";
  @state() private method: PaymentDraft["method"] = "";
  @state() private note = "";
  @state() private drawer = "";
  @state() private unavailable = false;
  @state() private amount = "";
  @state() private receivedOn = "";
  @state() private kind: InvoiceKind = "ticket";
  /** Null until the first read of an opening answers. */
  @state() private ways: PaymentDeliveryWays | null = null;
  @state() private readError: { error: unknown } | null = null;
  /** Whether the latest read is still under way; the ways on screen may be out of date until then. */
  @state() private reading = false;
  /** The way chosen for the other document, for this one to open on. */
  @state() private carried?: InvoiceSend;
  /** A printer was refused, so the list opens on none: only the person picks its replacement. */
  @state() private printerRefused = false;
  /** Email was refused, so its address stays on screen while there is a printer to turn to. */
  @state() private emailRefused = false;
  readonly #feedback = new FormFeedback(this);
  readonly #waysRead = new FirstListRead(
    this,
    () => this.open && this.ways === null && this.readError === null,
    { locale: currentLocale },
  );
  #reads = 0;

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

  /** Resolves once the box has answered, or refused, this read. */
  async #readWays(): Promise<void> {
    const read = ++this.#reads;
    this.readError = null;
    this.reading = true;
    try {
      const ways = await this.api.readPaymentDelivery(this.booking!.id);
      if (read !== this.#reads) return;
      this.ways = ways;
      if (this.drawer && !ways.drawers.some((d) => d.id === this.drawer)) this.#lostDrawer();
    } catch (error) {
      if (read === this.#reads) this.readError = { error };
    } finally {
      if (read === this.#reads) this.reading = false;
    }
  }

  /** As a press that finds an empty field does, moves the focus to the refused one, unless the
   * person has moved on from the button. */
  async #readWaysAfterRefusal(): Promise<void> {
    const opening = this.#opening;
    await this.#readWays();
    await this.updateComplete;
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    const focused = this.shadowRoot!.activeElement;
    if (focused === null || focused.matches("[data-test=record-payment]"))
      await focusFirstInvalid(this.shadowRoot!);
  }

  #printers(ways: PaymentDeliveryWays): DocumentPrinters {
    return this.kind === "full" ? ways.invoice : ways.receipt;
  }

  #emailOffered(ways: PaymentDeliveryWays, { printers }: DocumentPrinters): boolean {
    return ways.emailAvailable || (this.emailRefused && printers.length > 0);
  }

  #hasWay(ways: PaymentDeliveryWays, document: DocumentPrinters): boolean {
    return document.printers.length > 0 || this.#emailOffered(ways, document);
  }

  /** Whether the shared form is drawn: for a company always, for a receipt while it has a way. */
  #drawsForm(ways: PaymentDeliveryWays): boolean {
    return this.kind === "full" || this.#hasWay(ways, ways.receipt);
  }

  /** The shared form while it is drawn; one about to be taken off the page no longer counts. */
  #drawnForm(): WtInvoiceRecipientFields | null {
    return this.ways !== null && this.#drawsForm(this.ways) ? this.#fields() : null;
  }

  #startPrinter({ printers, startsOn }: DocumentPrinters): string {
    return !this.printerRefused && printers.some(({ id }) => id === startsOn) ? startsOn! : "";
  }

  #startSend(ways: PaymentDeliveryWays): InvoiceSend {
    const document = this.#printers(ways);
    const { carried } = this;
    if (carried?.by === "email" && this.#emailOffered(ways, document)) return carried;
    if (carried?.by === "print" && document.printers.some(({ id }) => id === carried.printer))
      return carried;
    return document.printers.length === 0 && ways.emailAvailable
      ? { by: "email", address: "" }
      : { by: "print", printer: this.#startPrinter(document) };
  }

  #lostDrawer() {
    this.drawer = "";
    this.unavailable = this.method === "cash";
    this.#scope?.changed();
  }

  get #place() {
    if (this.ways?.drawers.length === 0) return "outside_waitron";
    return this.method === "cash" ? this.drawer : this.method;
  }

  #value(): PaymentDraft {
    return {
      purpose: this.purpose,
      method: this.method,
      note: this.note,
      drawer: this.drawer,
      amount: this.amount,
      receivedOn: this.receivedOn,
      kind: this.kind,
    };
  }

  #restore(value: PaymentDraft): void {
    this.purpose = value.purpose;
    this.method = value.method;
    this.note = value.note;
    this.drawer = value.drawer;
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
      this.unavailable = false;
      this.#restore({
        method: "",
        note: "",
        drawer: "",
        purpose: "",
        amount: "",
        receivedOn: localToday(),
        kind: "ticket",
      });
      this.#feedback.reset();
      this.#reads += 1;
      this.ways = null;
      this.readError = null;
      this.carried = undefined;
      this.printerRefused = false;
      this.emailRefused = false;
      if (this.open && this.booking) void this.#readWays();
    } else if (changed.has("refusal")) {
      this.#feedback.newRefusal("refusal");
      const refused = this.#deliveryRefusal();
      if (refused?.field === "printer") {
        this.printerRefused = true;
        this.carried = undefined;
      }
      if (refused?.field === "email") this.emailRefused = true;
      if (this.refusal?.code === "drawer.assignment_changed") {
        if (this.ways)
          this.ways = {
            ...this.ways,
            drawers: this.ways.drawers.filter((d) => d.id !== this.drawer),
          };
        this.#lostDrawer();
        this.#feedback.dismiss("refusal");
        void this.#readWaysAfterRefusal();
      } else if (refused) void this.#readWaysAfterRefusal();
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
          a.method === b.method &&
          a.note === b.note &&
          a.drawer === b.drawer &&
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

  #swapKind(opening: object): void {
    if (this.busy || !this.isConnected || !this.open || opening !== this.#opening) return;
    if (this.#refusalIsTheLimit() || this.#recipientRefusal() || this.#deliveryRefusal())
      this.#feedback.dismiss("refusal");
    const chosen = this.#fields()?.chosenSend;
    const untouched =
      chosen?.by === "print"
        ? chosen.printer === this.#printers(this.ways!).startsOn
        : chosen?.by === "email" && chosen.address === "";
    this.carried = untouched ? undefined : chosen;
    this.printerRefused = false;
    this.kind = this.kind === "full" ? "ticket" : "full";
    this.#scope?.changed();
  }

  #ownErrors(): Partial<Record<OwnField, string>> {
    const errors: Partial<Record<OwnField, string>> = {};
    if (this.amount.trim() === "") errors.amount = "";
    else if (wireAmount(this.amount) === undefined) errors.amount = t("payment.amount_invalid");
    if (this.receivedOn === "") errors.receivedOn = EMPTY_REQUIRED;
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

  /** A refusal of how the document goes, with the field it names, and whether that field is at
   * fault and so shows it; no field when a way appeared after the window read them. */
  #deliveryRefusal():
    { message: string; field: "printer" | "email" | ""; atFault: boolean } | undefined {
    const refusal = this.refusal;
    if (refusal === null || !this.#feedback.shows("refusal")) return undefined;
    const invalid = refusal.code === "management.request_invalid" ? refusal.params?.field : "";
    if (refusal.code === "invoice_delivery.printer_invalid" || invalid === "delivery.printerId")
      return { message: t("payment.printer_unavailable"), field: "printer", atFault: true };
    if (refusal.code === "invoice_delivery.email_unavailable") {
      const key = this.kind === "full" ? "invoice_email_unavailable" : "receipt_email_unavailable";
      return { message: t(`payment.${key}`), field: "email", atFault: false };
    }
    if (invalid === "delivery.recipient")
      return { message: t("payment.email_invalid"), field: "email", atFault: true };
    if (invalid === "delivery")
      return { message: t("payment.ways_changed"), field: "", atFault: false };
    return undefined;
  }

  /** The refusal's bottom message, when no field shows it. */
  #requestMessage(): string {
    const refusal = this.refusal;
    if (refusal === null || !this.#feedback.shows("refusal") || this.#refusedField()) return "";
    const fields = this.#drawnForm();
    const recipient = this.#recipientRefusal();
    if (recipient && fields?.showsRefusal(recipient.message, recipient.field)) return "";
    const delivery = this.#deliveryRefusal();
    if (delivery)
      return delivery.atFault && fields?.showsRefusal(delivery.message, delivery.field)
        ? ""
        : delivery.message;
    const limit = refusal.params?.limit;
    if (refusal.code === "sale.total_exceeds_simplified_limit" && typeof limit === "string")
      return t("payment.over_limit").replace("{limit}", () => formatMoney(limit, currentLocale()));
    // A reused id here follows an attempt that recorded and was then edited: the payment exists.
    if (refusal.code === "submission.id_reused") return t("payment.already_recorded");
    return codeMessage(refusal.code);
  }

  /** The shared form's fields now drawn with an error: the company's, and how it is sent. */
  #invalidFormFields(): { company: number; send: number } {
    const fields = this.#drawnForm();
    if (!fields?.failed) return { company: 0, send: 0 };
    const invalid = [
      ...fields.querySelectorAll<HTMLElement & { error?: unknown }>("[name]"),
    ].filter((field) => typeof field.error === "string" && field.error !== "");
    const send = invalid.filter((field) => field.matches("[name=printer], [name=email]")).length;
    return { company: invalid.length - send, send };
  }

  #confirm(event: Event, opening: object): void {
    event.stopPropagation();
    const booking = this.booking;
    if (this.busy || !booking || !this.isConnected || !this.open || opening !== this.#opening)
      return;
    if (this.ways === null || this.reading || saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    const fields = this.#drawnForm();
    void fields?.updateComplete.then(() => this.requestUpdate());
    const purpose = this.purpose;
    if (Object.keys(this.#ownErrors()).length > 0 || purpose === "" || !this.#place) {
      fields?.checkSend(false);
      void this.updateComplete.then(() => {
        if (this.isConnected && this.open && opening === this.#opening)
          focusFirstInvalid(this.shadowRoot!);
      });
      return;
    }
    let invoice: BookingPaymentInput["invoice"] = { kind: "ticket" };
    let send: InvoiceSend | undefined;
    if (this.kind === "full") {
      const details = fields!.check();
      if (details === undefined) return;
      invoice = { kind: "full", recipient: details.recipient };
      send = details.send;
    } else if (fields !== null) {
      const choice = fields.checkSend();
      if (choice === undefined) return;
      send = choice.send;
    }
    this.#submitted = this.#value();
    this.dispatchEvent(
      new CustomEvent<RecordBookingPaymentDetail>("record-booking-payment", {
        detail: {
          bookingId: booking.id,
          body: {
            amount: wireAmount(this.amount)!,
            place: this.#place,
            ...(this.#place === "outside_waitron" &&
              this.note.trim() && { note: this.note.trim() }),
            receivedOn: this.receivedOn,
            invoice,
            delivery: wireDelivery(send),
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

  /** The company of a full invoice, then how the document goes. Each document has a form of its own,
   * so going back to a receipt keeps nothing of the company. */
  #renderForm(ways: PaymentDeliveryWays, opening: object) {
    const { kind } = this;
    const document = this.#printers(ways);
    const send = this.#startSend(ways);
    const recipient = this.#recipientRefusal();
    const delivery = this.#deliveryRefusal();
    // Editing this field answers the refusal, whether or not the field shows it.
    const deliveryField = delivery?.field || (document.printers.length > 0 ? "printer" : "email");
    return keyed(
      kind,
      html`<wt-invoice-recipient-fields
        .labels=${formLabels(kind)}
        .locale=${currentLocale()}
        .sendOnly=${kind === "ticket"}
        .offerSend=${true}
        .hideSendHeading=${true}
        .floatPrinterList=${true}
        .printers=${document.printers.map(({ id, name, paper, switchedOff }) => ({
          value: id,
          label: name,
          trailing: printerDetail(currentLocale(), {
            paper,
            ...(switchedOff ? { state: "switched_off" as const } : {}),
          }),
        }))}
        .startPrinter=${this.#startPrinter(document)}
        .emailOffered=${this.#emailOffered(ways, document)}
        .send=${send}
        .openedChanged=${
          send.by === "print"
            ? send.printer !== this.#startPrinter(document)
            : send === this.carried
        }
        .refusal=${recipient?.message ?? (delivery?.atFault ? delivery.message : "")}
        .refusalField=${recipient?.field ?? (delivery ? deliveryField : "")}
        .lookupAddress=${kind === "full" ? this.lookupAddress : undefined}
        .submitButton=${() => this.shadowRoot?.querySelector<HTMLElement>("[data-test=record-payment]") ?? null}
        @wt-invoice-recipient-change=${(event: Event) => {
          event.stopPropagation();
          if (opening !== this.#opening) return;
          if (recipient) this.#feedback.dismiss("refusal");
          void this.#fields()?.updateComplete.then(() => this.requestUpdate());
        }}
        @wt-invoice-recipient-edit=${(event: Event) => {
          event.stopPropagation();
          if (opening === this.#opening && delivery) this.#feedback.dismiss("refusal");
        }}
      ></wt-invoice-recipient-fields>`,
    );
  }

  #renderFailedRead() {
    if (this.readError === null) return nothing;
    const { message, unreachable } = readFailure(
      this.readError.error,
      t("payment.printers_load_failed"),
    );
    return firstReadNotice(
      unreachable ? "unreachable" : { failed: message },
      readStateCopy(currentLocale()),
      () => this.#readWays(),
      true,
    );
  }

  /** The document's part: how it goes, or that it cannot, and the link to the other document. */
  #renderDocument(opening: object) {
    const { ways } = this;
    const full = this.kind === "full";
    if (ways === null) {
      const { view } = this.#waysRead;
      return html`<div class="field" data-test="delivery-loading">
        ${view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
        ${firstReadNotice(view, readStateCopy(currentLocale()), undefined, true)}
      </div>`;
    }
    return html`${this.#drawsForm(ways) ? this.#renderForm(ways, opening) : nothing}
    ${
      this.#hasWay(ways, this.#printers(ways))
        ? nothing
        : html`<p class="no-way" data-test="no-way">
            ${t(full ? "payment.invoice_no_way" : "payment.receipt_no_way")}
          </p>`
    }
    ${
      full || this.#hasWay(ways, ways.invoice)
        ? html`<wt-button
            class="swap"
            variant="ghost"
            data-test="swap-invoice-kind"
            @click=${() => this.#swapKind(opening)}
            >${t(full ? "payment.receipt_instead" : "payment.full_instead")}</wt-button
          >`
        : nothing
    }`;
  }

  #renderPlace({ drawers }: PaymentDeliveryWays, missing: boolean) {
    const locale = currentLocale();
    const words = billMoneyWords(locale);
    const busy = this.busy || this.reading;
    const label = words["payment.money_to"];
    const outside = words["tender.outside_waitron"];
    return html`<div class="field place">
      ${
        drawers.length
          ? html`<wt-segmented-control
              name="place"
              fill
              required
              label=${label}
              .options=${[
                { value: "cash", label: words["tender.cash"] },
                { value: "outside_waitron", label: outside },
              ]}
              .value=${this.method}
              .disabled=${busy}
              .invalid=${missing && !this.method}
              @wt-change=${(e: CustomEvent<{ value: PaymentDraft["method"] }>) => {
                e.stopPropagation();
                this.method = e.detail.value;
                if (this.method === "cash" && drawers.length === 1) this.drawer = drawers[0]!.id;
                this.unavailable = false;
                this.#scope?.changed();
              }}
            ></wt-segmented-control>`
          : html`<div>
              <div class="refund-place">${label}</div>
              <strong>${outside}</strong>
            </div>`
      }
      ${
        this.#place === "outside_waitron"
          ? html`<wt-input
              name="note"
              label=${t("payment.note")}
              maxlength="200"
              .value=${this.note}
              .disabled=${busy}
              @wt-change=${(e: CustomEvent<{ value: string }>) => {
                e.stopPropagation();
                this.note = e.detail.value;
                this.#scope?.changed();
              }}
            ></wt-input>`
          : this.method === "cash"
            ? cashFrom({
                locale,
                drawers,
                drawerLabel: words["payment.cash_to"],
                value: this.drawer,
                busy,
                attempted: missing,
                unavailable: this.unavailable,
                choose: (id) => {
                  this.drawer = id;
                  this.unavailable = false;
                  this.#scope?.changed();
                },
              })
            : nothing
      }
    </div>`;
  }

  override render() {
    const opening = this.#opening;
    const save = saveActionState(this.#scope);
    const own = this.#ownErrors();
    const shown = { ...this.#feedback.validation(own), ...this.#refusalErrors() };
    const ownValid = Object.keys(own).length === 0;
    const purposeMissing = this.#feedback.attempted && this.purpose === "";
    const failed = this.#drawnForm()?.failed === true;
    const fieldKeys = new Set<string>(Object.keys(shown));
    const form = this.#invalidFormFields();
    // How the document goes sits just above the buttons, so alone it needs no line there.
    const missingPlace = !this.#place && (this.#feedback.attempted || this.unavailable);
    const others = Number(missingPlace) + fieldKeys.size + form.company + Number(purposeMissing);
    const message = [
      this.#requestMessage(),
      this.unavailable && !this.ways?.drawers.length
        ? billMoneyWords(currentLocale())["give_back.drawer_unavailable"]
        : "",
      this.kind === "full" && others > 0
        ? formatInvalidFieldsMessage(others + form.send, currentLocale())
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
            required
            .options=${[
              { value: "deposit", label: t("payment.purpose_deposit") },
              { value: "advance", label: t("payment.purpose_advance") },
            ]}
            .value=${this.purpose}
            .invalid=${purposeMissing}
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
            .invalid=${shown.amount === ""}
            .error=${shown.amount ?? ""}
            @focusout=${() => this.#feedback.leaveNumber("amount")}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#edit("amount", e, opening)}
          ></wt-price-input>
          ${
            this.ways
              ? this.#renderPlace(this.ways, missingPlace)
              : this.readError
                ? nothing
                : html`<div class="field drawer-loading">
                    ${this.#waysRead.view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
                  </div>`
          }
          <wt-input
            class="field"
            type="date"
            name="received-on"
            label=${t("payment.received_on")}
            required
            .value=${this.receivedOn}
            .badInputMessage=${t("booking.date_required")}
            .error=${shown.receivedOn ?? ""}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#edit("receivedOn", e, opening)}
          ></wt-input>
          ${
            this.readError !== null && this.ways === null
              ? html`<div class="field">${this.#renderFailedRead()}</div>`
              : keptRead(this.#renderFailedRead(), this.#renderDocument(opening))
          }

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
              variant=${save.variant}
              data-test="record-payment"
              ?loading=${this.busy}
              ?disabled=${
                save.unchanged ||
                this.busy ||
                this.ways === null ||
                this.reading ||
                !ownValid ||
                missingPlace ||
                purposeMissing ||
                failed
              }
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

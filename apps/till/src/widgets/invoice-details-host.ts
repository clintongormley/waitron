import { LitElement, html } from "lit";
import { property, state } from "lit/decorators.js";
import { saveActionState } from "@waitron/ui";
import type { AddressLookupProvider, WtDialog } from "@waitron/ui";
import type { CloudAddressOperation, CloudAddressReply } from "@waitron/country-packs";
import "./invoice-details-fields.js";
import {
  refusesAField,
  type InvoicePrinterOption,
  type InvoiceRecipient,
  type InvoiceSend,
  type RememberedAddress,
  type TillInvoiceDetailsFields,
} from "./invoice-details-fields.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";

export interface InvoiceRecipientDetail {
  invoiceType: "F1";
  recipient: InvoiceRecipient;
  /** Absent when there is neither a choice to offer nor a saved one to send back. */
  delivery?: InvoiceDeliveryChoice;
}

/** `saved` sends {@link InvoiceDetailsHost.savedDelivery} back as it is. */
type DeliveryMedium = "receipt" | "a4" | "email" | "saved";

/**
 * What the full invoice's window and its full screen share: turning the device's delivery options
 * into the field block's choices and back, and the events the opener listens for. Each draws its
 * own frame around {@link fieldsTemplate} and calls {@link closeFrame} to close it.
 */
export abstract class InvoiceDetailsHost extends LitElement {
  @property({ attribute: false }) refusal = "";
  @property({ attribute: false }) refusalField = "";
  /** Null when the options could not be read, so whether a saved A4's printer is still the
   * invoice printer is unknown. */
  @property({ attribute: false }) deliveryOptions: InvoiceDeliveryOptions | null = {
    invoicePrinter: null,
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  };
  /** The delivery already staged for the order; kept unless the delivery field is changed. */
  @property({ attribute: false }) savedDelivery?: InvoiceDeliveryChoice;
  /** A staged invoice without a delivery choice starts on receipt paper. */
  @property({ attribute: false }) staged = false;
  /** The recipient already staged for the order, shown on opening and kept unless changed. */
  @property({ attribute: false }) savedRecipient?: InvoiceRecipientDetail["recipient"] | null;
  /** Fills the address fields in place of splitting {@link savedRecipient}'s address, when its
   * line is that address. */
  @property({ attribute: false }) rememberedAddress?: RememberedAddress;
  /** What the latest Use full invoice sent, for the opener to pass back as `rememberedAddress`. */
  confirmedAddress?: RememberedAddress;
  @property({ attribute: false }) addressProvider?: AddressLookupProvider;
  @property({ attribute: false }) lookupAddress?: (
    operation: CloudAddressOperation,
    signal: AbortSignal,
  ) => Promise<CloudAddressReply>;
  /** Offers a simplified invoice instead, for a bill already saved as a full one. */
  @property({ attribute: false }) offerSimplified = false;
  @state() protected active = true;
  #choiceShown = false;
  /** The fields have taken their opening choice; later ones are what a withdrawn choice falls to. */
  #fieldsOpened = false;
  #opening = {};
  readonly #saveButton = () => this.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]");

  /** How the device's A4 invoice printer is listed, with `{printer}` for its name. */
  protected abstract readonly printerLabel: StringKey;

  protected dialog(): WtDialog {
    return this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  }

  protected fields(): TillInvoiceDetailsFields | null {
    return this.renderRoot.querySelector("till-invoice-details-fields");
  }

  #printer() {
    return this.deliveryOptions?.invoicePrinter ?? null;
  }

  #emailAvailable() {
    return this.deliveryOptions?.emailAvailable === true;
  }

  /** A saved delivery listed as itself: an email while email is not offered, or an A4 while the
   * options are unknown. */
  #savedUnoffered(): InvoiceDeliveryChoice | undefined {
    const saved = this.savedDelivery;
    if (saved?.medium === "email" && !this.#emailAvailable()) return saved;
    if (saved?.medium === "a4" && this.deliveryOptions === null) return saved;
    return undefined;
  }

  #savedMedium(): DeliveryMedium {
    const saved = this.savedDelivery;
    if (saved === undefined || saved.medium === "receipt") return "receipt";
    if (saved.medium === "a4" && saved.pagePrinterId === this.#printer()?.id) return "a4";
    if (saved.medium === "email" && this.#emailAvailable()) return "email";
    return "saved";
  }

  #openingMedium(): DeliveryMedium {
    const medium = this.#savedMedium();
    if (medium === "saved" && this.#savedUnoffered() === undefined)
      return this.#printer() === null ? "receipt" : "a4";
    return medium;
  }

  #sendOffered(): boolean {
    const savedOther = this.savedDelivery !== undefined && this.savedDelivery.medium !== "receipt";
    return this.#printer() !== null || this.#emailAvailable() || savedOther || this.#choiceShown;
  }

  #printerOptions(): InvoicePrinterOption[] {
    const printer = this.#printer();
    if (printer === null) return [];
    return [{ value: "a4", label: t(this.printerLabel).replace("{printer}", () => printer.name) }];
  }

  #unconfirmedLabel(): string {
    const kept = this.#savedUnoffered();
    if (kept === undefined) return "";
    return t(kept.medium === "a4" ? "invoice.delivery_saved_a4" : "invoice.delivery_saved_email");
  }

  #send(medium: DeliveryMedium): InvoiceSend | undefined {
    if (medium === "a4") return { by: "print", printer: "a4" };
    if (medium === "email") return { by: "email", address: this.#savedEmail() };
    if (medium === "saved") return { by: "saved" };
    return undefined;
  }

  #savedEmail(): string {
    return this.savedDelivery?.medium === "email" ? this.savedDelivery.recipient : "";
  }

  #openingSend(): InvoiceSend | undefined {
    if (this.#fieldsOpened) return this.#send(this.#openingMedium());
    return this.#send(
      !this.staged && this.savedDelivery === undefined && this.#printer() !== null
        ? "a4"
        : this.#openingMedium(),
    );
  }

  #delivery(send: InvoiceSend | undefined): InvoiceDeliveryChoice | undefined {
    const printer = this.#printer();
    if (!this.#sendOffered()) return this.savedDelivery;
    if (send?.by === "saved") return this.#savedUnoffered();
    if (send?.by === "print" && printer !== null)
      return { medium: "a4", pagePrinterId: printer.id };
    if (send?.by === "email") return { medium: "email", recipient: send.address };
    return { medium: "receipt" };
  }

  writeCompletion(): () => boolean {
    const opening = this.#opening;
    const fields = this.fields();
    const commit = fields?.commit();
    return () => {
      if (!this.isConnected || !this.active || this.#opening !== opening) return false;
      if (commit && !commit()) {
        this.requestUpdate();
        return false;
      }
      this.active = false;
      fields?.close();
      this.dialog().closeAfter("saved");
      return true;
    };
  }

  protected override async getUpdateComplete(): Promise<boolean> {
    const result = await super.getUpdateComplete();
    await this.fields()?.updateComplete;
    return result;
  }

  override disconnectedCallback(): void {
    this.#opening = {};
    super.disconnectedCallback();
  }

  override async firstUpdated(): Promise<void> {
    await this.dialog().updateComplete;
    await this.fields()!.updateComplete;
    this.fields()!.focusTaxId();
  }

  protected save(): void {
    if (!this.isConnected || !this.active) return;
    const fields = this.fields()!;
    if (!fields.changed) return;
    const details = fields.check();
    this.requestUpdate();
    if (details === undefined) return;
    const delivery = this.#delivery(details.send);
    this.confirmedAddress = details.typedAddress;
    this.dispatchEvent(
      new CustomEvent<InvoiceRecipientDetail>("invoice-recipient-confirm", {
        detail: {
          invoiceType: "F1",
          recipient: details.recipient,
          ...(delivery === undefined ? {} : { delivery }),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected chooseSimplified(): void {
    if (!this.isConnected || !this.active) return;
    // The fields an earlier Use full invoice sent would make writeCompletion keep the frame open
    // after this save whenever the form differs from them; a simplified invoice keeps no fields.
    this.fields()?.forgetCheck();
    this.dispatchEvent(
      new CustomEvent("invoice-recipient-simplified", { bubbles: true, composed: true }),
    );
  }

  protected closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.fields()?.close();
    this.dispatchEvent(
      new CustomEvent("invoice-recipient-cancel", { bubbles: true, composed: true }),
    );
  }

  #fieldsChanged(event: Event): void {
    event.stopPropagation();
    this.#fieldsOpened = true;
    this.requestUpdate();
  }

  #edited(event: CustomEvent<{ field: string }>): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("invoice-recipient-edit", {
        detail: { field: event.detail.field },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Use full invoice's look and whether it is disabled. */
  protected saveAction() {
    const fields = this.fields();
    const action = saveActionState(fields === null ? undefined : { isDirty: () => fields.changed });
    return { variant: action.variant, disabled: action.unchanged || fields?.failed === true };
  }

  /** The one message shown above the buttons. */
  protected bottomMessage(): string {
    const fieldRefused = refusesAField(this.refusal, this.refusalField);
    const messages: string[] = [];
    if (this.fields()?.failed === true || fieldRefused) messages.push(t("form.fix_fields"));
    if (this.refusal !== "" && !fieldRefused) messages.push(this.refusal);
    return messages.join(" ");
  }

  protected fieldsTemplate(layout: "window" | "screen") {
    const sendOffered = this.#sendOffered();
    this.#choiceShown ||= sendOffered;
    return html`<till-invoice-details-fields
      layout=${layout}
      .refusal=${this.refusal}
      .refusalField=${this.refusalField}
      .printers=${this.#printerOptions()}
      .emailOffered=${this.#emailAvailable()}
      .emailNote=${this.deliveryOptions?.emailNeedsReceiptContact === true ? t("invoice.email_needs_receipt_contact") : ""}
      .unconfirmedLabel=${this.#unconfirmedLabel()}
      .offerSend=${sendOffered}
      .send=${this.#openingSend()}
      .emailAddress=${this.#savedEmail()}
      .sendReplaced=${this.savedDelivery !== undefined && this.#savedMedium() === "saved" && this.#savedUnoffered() === undefined}
      .recipient=${this.savedRecipient}
      .rememberedAddress=${this.rememberedAddress}
      .addressProvider=${this.addressProvider}
      .lookupAddress=${this.lookupAddress}
      .submitButton=${this.#saveButton}
      @invoice-details-change=${(event: Event) => this.#fieldsChanged(event)}
      @invoice-details-edit=${(event: CustomEvent<{ field: string }>) => this.#edited(event)}
    ></till-invoice-details-fields>`;
  }
}

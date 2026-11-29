import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, saveActionState } from "@waitron/ui";
import type { AddressLookupProvider, WtDialog } from "@waitron/ui";
import type { CloudAddressOperation, CloudAddressReply } from "@waitron/country-packs";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./invoice-details-fields.js";
import {
  invoiceDetailsFieldsStyles,
  refusesAField,
  type InvoiceRecipient,
  type InvoiceSend,
  type RememberedAddress,
  type TillInvoiceDetailsFields,
} from "./invoice-details-fields.js";
import { trackDialog } from "./track-dialog.js";
import { t } from "../i18n/t.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";

export type { RememberedAddress } from "./invoice-details-fields.js";

export interface InvoiceRecipientDetail {
  invoiceType: "F1";
  recipient: InvoiceRecipient;
  /** Absent when there is neither a choice to offer nor a saved one to send back. */
  delivery?: InvoiceDeliveryChoice;
}

/** `saved` sends {@link TillInvoiceRecipientDialog.savedDelivery} back as it is. */
type DeliveryMedium = "receipt" | "a4" | "email" | "saved";

@customElement("till-invoice-recipient-dialog")
export class TillInvoiceRecipientDialog extends LitElement {
  static override styles = [
    baseStyles,
    invoiceDetailsFieldsStyles,
    css`
      wt-dialog {
        --wt-field-max-width: var(--wt-form-max-width);
      }
    `,
  ];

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
  @state() private active = true;
  #choiceShown = false;
  /** The fields have taken their opening choice; later ones are what a withdrawn choice falls to. */
  #fieldsOpened = false;
  #printers: { value: string; label: string }[] = [];
  #opening = {};
  readonly #saveButton = () => this.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]");

  #fields(): TillInvoiceDetailsFields | null {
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

  /** The medium standing for the saved delivery in the draft's baseline. A saved A4 for a printer
   * the read says is no longer the invoice printer is `saved`, which nothing shown equals, so opening
   * on its replacement counts as a change. */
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

  #printerOptions(): { value: string; label: string }[] {
    const printer = this.#printer();
    const label =
      printer === null
        ? undefined
        : t("invoice.delivery_a4_on").replace("{printer}", () => printer.name);
    // A new list tells the fields the offer changed, so the same offer keeps its list.
    if (label !== this.#printers[0]?.label)
      this.#printers = label === undefined ? [] : [{ value: "a4", label }];
    return this.#printers;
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
    const fields = this.#fields();
    const commit = fields?.commit();
    return () => {
      if (!this.isConnected || !this.active || this.#opening !== opening) return false;
      if (commit && !commit()) {
        this.requestUpdate();
        return false;
      }
      this.active = false;
      fields?.close();
      this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.closeAfter("saved");
      return true;
    };
  }

  protected override async getUpdateComplete(): Promise<boolean> {
    const result = await super.getUpdateComplete();
    await this.#fields()?.updateComplete;
    return result;
  }

  override disconnectedCallback(): void {
    this.#opening = {};
    super.disconnectedCallback();
  }

  override async firstUpdated(): Promise<void> {
    await this.renderRoot.querySelector<WtDialog>("wt-dialog")!.updateComplete;
    await this.#fields()!.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("wt-input[name=taxId]")!.focus();
  }

  #save(): void {
    if (!this.isConnected || !this.active) return;
    const fields = this.#fields()!;
    if (!fields.changed) return;
    const details = fields.check();
    this.requestUpdate();
    if (details === undefined) return;
    const delivery = this.#delivery(details.send);
    this.confirmedAddress = fields.typedAddress;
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

  #chooseSimplified(): void {
    if (!this.isConnected || !this.active) return;
    // The fields an earlier Use full invoice sent would make writeCompletion keep the window open
    // after this save whenever the form differs from them; a simplified invoice keeps no fields.
    this.#fields()?.forgetCheck();
    this.dispatchEvent(
      new CustomEvent("invoice-recipient-simplified", { bubbles: true, composed: true }),
    );
  }

  #cancel(): void {
    if (!this.isConnected || !this.active) return;
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel");
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#fields()?.close();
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

  override render() {
    const fields = this.#fields();
    const sendOffered = this.#sendOffered();
    this.#choiceShown ||= sendOffered;
    const saveAction = saveActionState(
      fields === null ? undefined : { isDirty: () => fields.changed },
    );
    const failed = fields?.failed === true;
    const fieldRefused = refusesAField(this.refusal, this.refusalField);
    const bottomMessages: string[] = [];
    if (failed || fieldRefused) bottomMessages.push(t("form.fix_fields"));
    if (this.refusal !== "" && !fieldRefused) bottomMessages.push(this.refusal);
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .beforeClose=${fields?.beforeLeave}
      .heading=${t("invoice.full")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <till-invoice-details-fields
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
      ></till-invoice-details-fields>
      <wt-form-actions slot="footer" .error=${bottomMessages.join(" ")}>
        <wt-button slot="cancel" variant="secondary" @click=${() => this.#cancel()}
          >${t("action.cancel")}</wt-button
        >
        ${
          this.offerSimplified
            ? html`<wt-button
                slot="secondary"
                variant="secondary"
                data-invoice-simplified
                @click=${() => this.#chooseSimplified()}
                >${t("invoice.simplified_instead")}</wt-button
              >`
            : nothing
        }
        <wt-button
          data-invoice-save
          variant=${saveAction.variant}
          ?disabled=${saveAction.unchanged || failed}
          @click=${() => this.#save()}
          >${t("invoice.save_choice")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-invoice-recipient-dialog": TillInvoiceRecipientDialog;
  }
}

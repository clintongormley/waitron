import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { baseStyles, formMessage, formMessageStyles, saveActionState } from "@waitron/ui";
import type { AddressLookupProvider, WtDialog } from "@waitron/ui";
import type { CloudAddressOperation, CloudAddressReply } from "@waitron/country-packs";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "./invoice-details-fields.js";
import {
  invoiceDetailsFieldsStyles,
  type InvoicePrinterOption,
  type InvoiceRecipient,
  type InvoiceSend,
  type RememberedAddress,
  type TillInvoiceDetailsFields,
} from "./invoice-details-fields.js";
import { trackDialog } from "./track-dialog.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import { savedElsewhere } from "../state/invoice-printer-here.js";
import { t } from "../i18n/t.js";
import type {
  InvoiceDeliveryChoice,
  InvoiceDeliveryOptions,
  InvoicePrinterChoice,
} from "../api/invoice-delivery-api.js";

export interface InvoiceRecipientDetail {
  invoiceType: "F1";
  recipient: InvoiceRecipient;
  /** Absent when there is neither a choice to offer nor a saved one to send back. */
  delivery?: InvoiceDeliveryChoice;
}

/** `receipt` (receipt paper with no printer named, listed only when no receipt printer of the
 * device's own is offered by name), `email`, `saved` (which sends
 * {@link TillInvoiceDetailsScreen.savedDelivery} back as it is), {@link OWN_A4}, or another A4
 * printer's or a receipt printer's id. */
type DeliveryMedium = string;
/** The Printer row of the device's own A4 invoice printer. */
const OWN_A4 = "a4";

/**
 * The full invoice's details as a full screen with Back: turns the device's delivery options into
 * the field block's choices and back, and sends the events the opener listens for.
 */
@customElement("till-invoice-details-screen")
export class TillInvoiceDetailsScreen extends LitElement {
  static override styles = [
    baseStyles,
    dockedPayPanelStyles,
    formMessageStyles,
    invoiceDetailsFieldsStyles,
    css`
      .invoice-body {
        margin: var(--wt-space-3);
        width: var(--wt-form-max-width);
        max-width: calc(100% - 2 * var(--wt-space-3));
      }
      wt-foot-button-bar {
        --wt-foot-padding-inline: var(--wt-space-3);
      }
      /* The foot's actions keep to the fields' column: the same start and the same width cap. */
      wt-foot-button-bar::part(footer) {
        padding-inline-end: max(
          var(--wt-space-3),
          100% - var(--wt-form-max-width) - var(--wt-space-3)
        );
      }
    `,
  ];

  /** The screen Back returns to: the table's name or "Counter". */
  @property({ attribute: false }) backLabel = "";
  /** Shown under the heading. */
  @property({ attribute: false }) billName = "";
  /** How far from the left the screen starts: the order's column on the wide till. */
  @property({ attribute: false }) panelInset = 0;
  @property({ attribute: false }) overPay = false;

  @property({ attribute: false }) refusal = "";
  @property({ attribute: false }) refusalField = "";
  /** Null when the options could not be read, so whether a saved printer is still offered
   * is unknown. */
  @property({ attribute: false }) deliveryOptions: InvoiceDeliveryOptions | null = {
    printers: [],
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
  /** This device's id from the till's identity read, so a printer another device saved is told
   * apart when the options could not be read. */
  @property({ attribute: false }) deviceId?: string;
  /** Words its own printers as this phone's rather than this till's. */
  @property({ attribute: false }) handheld = false;
  /** The save's words; "" for Use full invoice. */
  @property({ attribute: false }) saveLabel = "";
  /** Offers a simplified invoice instead, for a bill already saved as a full one. */
  @property({ attribute: false }) offerSimplified = false;
  @state() private active = true;
  #choiceShown = false;
  #opening = {};
  readonly #saveButton = () => this.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]");

  #dialog(): WtDialog {
    return this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  }

  #fields(): TillInvoiceDetailsFields | null {
    return this.renderRoot.querySelector("till-invoice-details-fields");
  }

  /** The A4 printers offered: its own invoice printer first, then the others in the server's order. */
  #a4Printers(): InvoicePrinterChoice[] {
    const printers = (this.deliveryOptions?.printers ?? []).filter(
      (printer) => printer.kind === "a4",
    );
    return [
      ...printers.filter((printer) => printer.own === "invoice"),
      ...printers.filter((printer) => printer.own !== "invoice"),
    ];
  }

  /** The receipt printers offered: its own invoice printer, its own receipt printer, then the
   * others in the server's order. */
  #receiptPrinters(): InvoicePrinterChoice[] {
    const printers = (this.deliveryOptions?.printers ?? []).filter(
      (printer) => printer.kind === "receipt",
    );
    return (["invoice", "receipt", null] as const).flatMap((own) =>
      printers.filter((printer) => printer.own === own),
    );
  }

  #receiptPrinter(medium: DeliveryMedium): InvoicePrinterChoice | undefined {
    return this.#receiptPrinters().find((printer) => printer.id === medium);
  }

  /** Receipt paper without a printer named: listed only when none of its own is offered by name. */
  #plainReceipt(): boolean {
    return !this.#receiptPrinters().some((printer) => printer.own !== null);
  }

  /** Its own invoice printer of either kind, else its own receipt printer. */
  #startingMedium(): DeliveryMedium {
    if (this.#a4Printers().some((printer) => printer.own === "invoice")) return OWN_A4;
    const first = this.#receiptPrinters()[0];
    return first?.own == null ? "receipt" : first.id;
  }

  /** Receipt paper with no printer named: its own receipt printer's row when listed. */
  #receiptPaperMedium(): DeliveryMedium {
    const own = this.#receiptPrinters().find((printer) => printer.own === "receipt");
    return own?.id ?? (this.#plainReceipt() ? "receipt" : this.#startingMedium());
  }

  #row(printer: InvoicePrinterChoice): DeliveryMedium {
    return printer.own === "invoice" ? OWN_A4 : printer.id;
  }

  #a4Printer(medium: DeliveryMedium): InvoicePrinterChoice | undefined {
    return this.#a4Printers().find((printer) => this.#row(printer) === medium);
  }

  /** The staged delivery, unless it is a printer another device chose: this device's payment
   * prints on its own invoice printer, so the screen starts where this device would print it; with
   * the options unread it starts on receipt paper. */
  #saved(): InvoiceDeliveryChoice | undefined {
    const saved = this.savedDelivery;
    const here = this.deliveryOptions?.deviceId ?? this.deviceId;
    return saved !== undefined && savedElsewhere(saved, here) ? undefined : saved;
  }

  #emailAvailable() {
    return this.deliveryOptions?.emailAvailable === true;
  }

  /** A saved delivery listed as itself: an email while email is not offered, or an A4 or a
   * named receipt printer while the options are unknown. */
  #savedUnoffered(): InvoiceDeliveryChoice | undefined {
    const saved = this.#saved();
    if (saved?.medium === "email" && !this.#emailAvailable()) return saved;
    const printed =
      saved?.medium === "a4" || (saved?.medium === "receipt" && saved.printerId !== undefined);
    if (printed && this.deliveryOptions === null) return saved;
    return undefined;
  }

  #savedMedium(): DeliveryMedium {
    const saved = this.#saved();
    if (saved === undefined || (saved.medium === "receipt" && saved.printerId === undefined))
      return this.#receiptPaperMedium();
    if (saved.medium === "receipt") return this.#receiptPrinter(saved.printerId!)?.id ?? "saved";
    const listed = this.#a4Printers().find(
      (printer) => saved.medium === "a4" && printer.id === saved.pagePrinterId,
    );
    if (listed !== undefined) return this.#row(listed);
    if (saved.medium === "email" && this.#emailAvailable()) return "email";
    return "saved";
  }

  #openingMedium(): DeliveryMedium {
    const medium = this.#savedMedium();
    if (medium === "saved" && this.#savedUnoffered() === undefined) return this.#startingMedium();
    return medium;
  }

  #sendOffered(): boolean {
    const saved = this.savedDelivery;
    const savedOther =
      saved !== undefined && (saved.medium !== "receipt" || saved.printerId !== undefined);
    return (
      this.#printerOptions().length > 1 || this.#emailAvailable() || savedOther || this.#choiceShown
    );
  }

  /** Under its heading, each A4 printer by name, closed as "{name} (A4)"; then each receipt
   * printer by name, closed as "{name} (receipt)", or receipt paper. */
  #printerOptions(): InvoicePrinterOption[] {
    const a4 = t("invoice.printers_a4");
    const receipts = t("invoice.printers_receipt");
    const own = t(this.handheld ? "invoice.own_printer_phone" : "invoice.own_printer_till");
    const ownReceipt = t(
      this.handheld ? "invoice.own_receipt_printer_phone" : "invoice.own_receipt_printer_till",
    );
    const plain = { value: "receipt", label: t("invoice.delivery_receipt"), group: receipts };
    return [
      ...this.#a4Printers().map((printer) => ({
        value: this.#row(printer),
        label: printer.name,
        group: a4,
        valueLabel: t("invoice.printer_a4").replace("{printer}", () => printer.name),
        ...(printer.own === "invoice" ? { description: own } : {}),
      })),
      ...this.#receiptPrinters().map((printer) => ({
        value: printer.id,
        label: printer.name,
        group: receipts,
        valueLabel: t("invoice.printer_receipt").replace("{printer}", () => printer.name),
        ...(printer.own === "invoice" ? { description: own } : {}),
        ...(printer.own === "receipt" ? { description: ownReceipt } : {}),
      })),
      ...(this.#plainReceipt() ? [plain] : []),
    ];
  }

  #unconfirmedLabel(): string {
    const kept = this.#savedUnoffered();
    if (kept === undefined) return "";
    if (kept.medium === "receipt") return t("invoice.delivery_saved_receipt");
    return t(kept.medium === "a4" ? "invoice.delivery_saved_a4" : "invoice.delivery_saved_email");
  }

  #send(medium: DeliveryMedium): InvoiceSend | undefined {
    if (medium === "receipt") return undefined;
    if (medium === "email") return { by: "email", address: this.#savedEmail() };
    if (medium === "saved") return { by: "saved" };
    return { by: "print", printer: medium };
  }

  #savedEmail(): string {
    return this.savedDelivery?.medium === "email" ? this.savedDelivery.recipient : "";
  }

  #openingSend(): InvoiceSend | undefined {
    const elsewhere = this.savedDelivery !== undefined && this.#saved() === undefined;
    return this.#send(
      (!this.staged && this.savedDelivery === undefined) || elsewhere
        ? this.#startingMedium()
        : this.#openingMedium(),
    );
  }

  #delivery(send: InvoiceSend | undefined): InvoiceDeliveryChoice | undefined {
    if (!this.#sendOffered()) return this.#ownInvoiceReceiptPrinter() ?? this.savedDelivery;
    if (send?.by === "saved") return this.#savedUnoffered();
    const printer = send?.by === "print" ? this.#a4Printer(send.printer) : undefined;
    if (printer !== undefined) return { medium: "a4", pagePrinterId: printer.id };
    const receipt = send?.by === "print" ? this.#receiptPrinter(send.printer) : undefined;
    if (receipt !== undefined) return { medium: "receipt", printerId: receipt.id };
    if (send?.by === "email") return { medium: "email", recipient: send.address };
    return { medium: "receipt" };
  }

  /** Its own invoice printer when that is a receipt printer: with nothing else to choose there is
   * no list, and without it named the server would print on its ordinary receipt printer. */
  #ownInvoiceReceiptPrinter(): InvoiceDeliveryChoice | undefined {
    const own = this.#receiptPrinters().find((printer) => printer.own === "invoice");
    return own === undefined ? undefined : { medium: "receipt", printerId: own.id };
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
      this.#dialog().closeAfter("saved");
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
    await this.#dialog().updateComplete;
    await this.#fields()!.updateComplete;
    this.#fields()!.focusTaxId();
  }

  #save(): void {
    if (!this.isConnected || !this.active) return;
    const fields = this.#fields()!;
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

  #chooseSimplified(): void {
    if (!this.isConnected || !this.active) return;
    // The fields an earlier Use full invoice sent would make writeCompletion keep the screen open
    // after this save whenever the form differs from them; a simplified invoice keeps no fields.
    this.#fields()?.forgetCheck();
    this.dispatchEvent(
      new CustomEvent("invoice-recipient-simplified", { bubbles: true, composed: true }),
    );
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
  #saveAction(failed: boolean) {
    const fields = this.#fields();
    const action = saveActionState(fields === null ? undefined : { isDirty: () => fields.changed });
    return { variant: action.variant, disabled: action.unchanged || failed };
  }

  /** The one message shown above the buttons; a refusal stands here when its field is not drawn. */
  #bottomMessage(failed: boolean): string {
    const fieldRefused = this.#fields()?.showsRefusal(this.refusal, this.refusalField) === true;
    const messages: string[] = [];
    if (failed || fieldRefused) messages.push(t("form.fix_fields"));
    if (this.refusal !== "" && !fieldRefused) messages.push(this.refusal);
    return messages.join(" ");
  }

  #fieldsTemplate() {
    const sendOffered = this.#sendOffered();
    this.#choiceShown ||= sendOffered;
    return html`<till-invoice-details-fields
      .refusal=${this.refusal}
      .refusalField=${this.refusalField}
      .printers=${this.#printerOptions()}
      .startPrinter=${this.#startingMedium()}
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

  override render() {
    const failed = this.#fields()?.failed === true;
    const saveAction = this.#saveAction(failed);
    const heading = t("invoice.full");
    const dockedPay = this.overPay && this.panelInset > 0;
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      ?data-pay-docked=${dockedPay}
      .panelInset=${this.panelInset}
      style=${styleMap({ "--wt-dialog-scrim": dockedPay ? "transparent" : undefined })}
      .open=${this.active}
      .ariaLabel=${heading}
      .beforeClose=${this.#fields()?.beforeLeave}
      @wt-back=${() => void this.#dialog().requestClose("navigation")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <wt-full-screen-panel .bodyLabel=${heading}>
        <wt-top-bar
          slot="header"
          .heading=${heading}
          .backLabel=${this.backLabel || t("action.back")}
          .subtitle=${this.billName}
        ></wt-top-bar>
        <div class="invoice-body">${this.#fieldsTemplate()}</div>
        <section slot="footer">
          <wt-foot-button-bar>
            ${formMessage(this.#bottomMessage(failed))}
            <wt-button
              data-invoice-save
              variant=${saveAction.variant}
              ?disabled=${saveAction.disabled}
              @click=${() => this.#save()}
              >${this.saveLabel || t("invoice.save_choice")}</wt-button
            >
            ${
              this.offerSimplified
                ? html`<wt-button
                    slot="link"
                    variant="ghost"
                    data-invoice-simplified
                    @click=${() => this.#chooseSimplified()}
                    >${t("invoice.choose_receipt")}</wt-button
                  >`
                : nothing
            }
          </wt-foot-button-bar>
        </section>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-invoice-details-screen": TillInvoiceDetailsScreen;
  }
}

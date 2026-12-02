import { outsideCardSummary } from "../widgets/outside-card.js";
import { invoiceFallbackNote } from "../widgets/invoice-fallback-note.js";
import { inheritEquipmentOption } from "../widgets/equipment-labels.js";
import { equipmentTakeover } from "../widgets/equipment-dialog.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import { ChangeObserver, baseStyles, mediaAddress, subscribeMediaServer } from "@waitron/ui";
import {
  resolveSnapshotText,
  type ReceiptIndent,
  type ReceiptTableRow,
  type TaxTableRow,
} from "@waitron/shared";
import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import {
  deliversAsFullInvoice,
  isCorrectiveFullInvoice,
  deliveryWords,
  invoicePrintDestination,
} from "./ticket-delivery.js";
import { tillTicketViewStyles } from "./till-ticket-view-styles.js";
import { qrSvg } from "../qr.js";
import "../widgets/invoice-email-dialog.js";
import "./till-receipt-full-invoice.js";
import "@waitron/ui/src/components/wt-combobox.js";
import type { InvoiceEmailRefusal } from "../widgets/invoice-email-dialog.js";
import type {
  InvoiceDeliveryAttempt,
  InvoiceDeliveryStatus,
  OriginalReceiptPrint,
} from "../api/invoice-delivery-api.js";
import type { TillSaleResult, TransactionReceipt } from "../api/payments-api.js";
import type { TillReceiptFullInvoice } from "./till-receipt-full-invoice.js";
import type { EquipmentItem, RoleEquipment } from "../api/device-session-api.js";

export interface TicketIssuer {
  venueName: string;
  nif: string;
}

export function lineName(descriptions: Record<string, string>, locale: string): string {
  return resolveSnapshotText(descriptions, locale, locale);
}

const itemColumns = ["units", "item", "price", "amount"] as const;
const taxColumns = ["rate", "base", "tax", "total"] as const;

function receiptTable<Row>(
  keys: readonly (keyof Row)[],
  rowHeading: keyof Row,
  header: Row | undefined,
  rows: readonly Row[],
  indent: (row: Row) => number = () => 0,
) {
  return html`<table class="receipt-table">
    ${
      header
        ? html`<thead>
            <tr>
              ${keys.map((key) => html`<th scope="col" ?data-label=${key === rowHeading}>${header[key]}</th>`)}
            </tr>
          </thead>`
        : nothing
    }
    <tbody>
      ${rows.map(
        (row) =>
          html`<tr>
            ${keys.map((key) =>
              key === rowHeading
                ? html`<th scope="row" style=${styleMap(indentation(indent(row)))}>${row[key]}</th>`
                : html`<td>${row[key]}</td>`,
            )}
          </tr>`,
      )}
    </tbody>
  </table>`;
}

function indentation(indent: ReceiptIndent) {
  const width = typeof indent === "number" ? indent : indent.after.length;
  return {
    "--receipt-indent": `min(${width}ch, 25%)`,
    textIndent: typeof indent === "number" ? null : "calc(-1 * var(--receipt-indent))",
  };
}

function renderReceipt(result: TillSaleResult, language: string) {
  if (result.receiptPreview === undefined) return nothing;
  let alignment: "left" | "center" = "left";
  let itemHeader: ReceiptTableRow | undefined;
  const logo = result.receiptTrim?.logo;
  const lines = result.receiptPreview.map((element): TemplateResult | typeof nothing => {
    switch (element.kind) {
      case "align":
        alignment = element.alignment;
        return nothing;
      case "rule":
        return html`<hr />`;
      case "logo":
        return logo
          ? html`<img
              class="logo"
              src=${mediaAddress(result.receiptTrim.logoUrl ?? `/media/${encodeURIComponent(logo)}`)}
              alt=""
            />`
          : nothing;
      case "qr":
        return html`<div class="qr" data-align=${alignment}>
          ${unsafeHTML(qrSvg(element.text))}
        </div>`;
      case "text":
        return html`<p
          class="receipt-line"
          data-align=${alignment}
          ?data-bold=${element.style?.bold}
          ?data-double=${element.style?.double}
          style=${styleMap(indentation(element.indent))}
        >
          <span>${element.text.trimStart()}</span>
        </p>`;
      case "amount": {
        const { caption, indent } = element;
        const prefix =
          typeof indent === "object" && indent.after.startsWith(" ") ? indent.after : undefined;
        const count = prefix?.trimStart();
        return html`<p
          class="receipt-line receipt-amount"
          data-align=${alignment}
          ?data-bold=${element.style?.bold}
          ?data-double=${element.style?.double}
        >
          ${
            prefix === undefined || count === undefined
              ? html`<span style=${styleMap(indentation(indent))}>${caption.trimStart()}</span>`
              : html`<span
                  class="receipt-counted-extra"
                  style=${styleMap(indentation(prefix.length - count.length))}
                  ><span>${count}</span><span>${caption.slice(prefix.length)}</span></span
                >`
          }
          <span>${element.amount}</span>
        </p>`;
      }
      case "table":
        itemHeader = element.table.header ?? itemHeader;
        return receiptTable<ReceiptTableRow>(
          element.table.withRate ? [...itemColumns, "rate"] : itemColumns,
          "item",
          itemHeader,
          element.table.rows,
          (row) => row.itemIndent ?? 0,
        );
      case "taxTable":
        return receiptTable<TaxTableRow>(taxColumns, "rate", element.header, element.rows);
    }
  });
  return html`<article class="ticket" lang=${language}>${lines}</article>`;
}

/** Invoice facts use the filed locale; only operator actions use the UI locale. */
@customElement("till-ticket-view")
export class TillTicketView extends LitElement {
  static override styles = [baseStyles, tillTicketViewStyles];

  /** Set before the element connects. */
  @property({ attribute: false }) result!: TransactionReceipt;
  /** The receipt language for a result that names none. NEVER the operator-UI `currentLocale()`. */
  @property() invoiceLocale = "es-ES";
  /** Used by the settlement document dialog. */
  @property({ type: Boolean }) simulated = false;
  @property({ type: Boolean }) simulatedCardPayment = false;
  @property({ type: Boolean, reflect: true }) historical = false;
  @property({ type: Boolean }) historicalDelivery = false;
  @property({ type: Boolean, attribute: "auto-refresh-bill-delivery", reflect: true })
  autoRefreshBillDelivery = false;
  @property({ type: Boolean }) useDeviceInvoicePrinter = false;
  @property({ type: Boolean }) receiptCopiesOnly = false;
  @property({ type: Boolean }) refundable = false;
  /** With `saleId`, offers a past receipt's Make it a full invoice. */
  @property({ attribute: false }) fullInvoiceApi?: TillReceiptFullInvoice["api"];
  @property() saleId = "";
  /** How a full invoice just made from a receipt went, shown above it. */
  @property() fullInvoiceLine = "";
  /** A full invoice made from this receipt during this sign-in when the till did not open it. */
  @property() fullInvoiceMade = "";
  /** True only while the issuance-time original action remains available on this completion screen. */
  @property({ type: Boolean }) originalReceiptAvailable = false;
  @property({ attribute: false }) originalReceiptPrint?: OriginalReceiptPrint;
  @property({ type: Boolean }) originalReceiptBusy = false;
  @property({ type: Boolean }) originalReceiptReadFailed = false;
  /** Whether this caller may request receipt print jobs. */
  @property({ type: Boolean }) canPrintReceipt = true;
  /** Whether this device may expose the manual no-sale cash-drawer action. */
  @property({ type: Boolean }) canOpenDrawer = true;
  /** A full invoice's delivery status; undefined until read. */
  @property({ attribute: false }) deliveries?: InvoiceDeliveryStatus | null;
  @property({ type: Boolean }) deliveriesReadFailed = false;
  /** True while a delivery request is out. */
  @property({ type: Boolean }) deliveryBusy = false;
  /** Why the last delivery request failed: its code, if it answered one. */
  @property({ attribute: false }) deliveryRefusal?: { code?: string };
  /** Whether the app has the email address form open. */
  @property({ type: Boolean }) emailOpen = false;
  @property({ attribute: false }) emailRefusal?: InvoiceEmailRefusal;
  @property({ type: Boolean }) invoicePrintersEnabled = false;
  @property({ attribute: false }) invoiceEquipment?: RoleEquipment;
  @property({ attribute: false }) invoicePrinterValue?: string;
  @property({ type: Boolean }) invoicePrinterLoading = false;
  @property({ type: Boolean }) invoicePrinterReadFailed = false;
  @property({ type: Boolean }) invoicePrinterBlocked = false;
  @property() invoicePrinterError = "";
  @state() private invoicePrinterOpen = false;
  @property({ attribute: false }) receiptEquipment?: RoleEquipment;
  @state() private documentPrinterOpen = false;
  @state() protected printDocument: "receipt" | "invoice" | null = null;
  @state() private takingPrinter: EquipmentItem | null = null;

  constructor() {
    super();
    new ChangeObserver(this, subscribeMediaServer);
  }

  /** After a refund, what the receipt can become may have changed. */
  readFullInvoice(): void {
    this.shadowRoot?.querySelector("till-receipt-full-invoice")?.read();
  }

  /** Where focus goes when Make it a full invoice's details close over this ticket: the line
   * saying how it went, else the offer, else Back to results. */
  async focusFullInvoice(): Promise<void> {
    await this.updateComplete;
    const root = this.shadowRoot!;
    const line = root.querySelector<HTMLElement>("[data-full-invoice-line]");
    if (line !== null) return line.focus({ focusVisible: false } as FocusOptions);
    const offer = root.querySelector("till-receipt-full-invoice");
    await offer?.updateComplete;
    (
      offer?.shadowRoot!.querySelector<HTMLElement>("wt-button") ??
      root.querySelector<HTMLElement>("[data-back-to-find-bill]")
    )?.focus();
  }

  #documentChoice(document: "receipt" | "invoice"): void {
    this.printDocument = document;
    this.invoicePrinterOpen = true;
    this.readInvoicePrinters();
  }

  #leaveDocumentChoice(): void {
    this.printDocument = null;
    if (!this.autoRefreshBillDelivery) return;
    this.invoicePrinterOpen = false;
    this.readInvoicePrinters();
  }

  protected receiptDesignation(): "original" | "duplicate" | null {
    if (!deliversAsFullInvoice(this.result)) {
      const attempt = this.deliveries?.current?.status;
      if (attempt === "queued" || attempt === "sending") return null;
      if (this.deliveries?.originalCompleted) return "duplicate";
      if (this.historical && !this.historicalDelivery) return "duplicate";
      if (this.originalReceiptReadFailed) return null;
      const status = this.originalReceiptPrint?.status;
      if (status !== undefined)
        return status === "not_queued"
          ? "original"
          : status === "done" || this.historical
            ? "duplicate"
            : null;
      return this.historical ? null : this.originalReceiptAvailable ? "original" : "duplicate";
    }
    const status = this.originalReceiptPrint?.status;
    const attempt = this.deliveries?.current?.status;
    if (
      status === "queued" ||
      status === "printing" ||
      attempt === "queued" ||
      attempt === "sending"
    )
      return null;
    if (status === "done" || this.deliveries?.originalCompleted) return "duplicate";
    if (this.receiptCopiesOnly && isCorrectiveFullInvoice(this.result)) {
      const print = this.originalReceiptPrint;
      const retryGone =
        print?.status === "failed" &&
        (print.printerWithdrawn === true || print.failureCode === "printer.deleted");
      return status === "not_queued" || retryGone ? "original" : null;
    }
    return status === "not_queued" && !this.receiptCopiesOnly ? "original" : null;
  }

  protected emailAction(): InvoiceDeliveryStatus["actions"]["email"] {
    return this.canPrintReceipt ? (this.deliveries?.actions.email ?? null) : null;
  }

  /** Whether closing this view sends the original to a printer, so "not sent" would mislead. */
  protected closingQueuesOriginal(): boolean {
    return false;
  }

  #renderDocumentPrinter() {
    if (!this.invoicePrintersEnabled || !this.canPrintReceipt) return nothing;
    const receipt = this.printDocument === "receipt";
    const designation = this.receiptDesignation();
    const destination = this.receiptEquipment?.resolved;
    return html`<section class="invoice-printer" aria-label=${t("document.print")}>
      <wt-button
        data-test="document-print-toggle"
        variant="secondary"
        aria-expanded=${this.documentPrinterOpen}
        @click=${() => {
          this.documentPrinterOpen = !this.documentPrinterOpen;
          if (this.documentPrinterOpen) {
            this.printDocument = null;
            if (!deliversAsFullInvoice(this.result)) this.#documentChoice("receipt");
          } else this.#leaveDocumentChoice();
        }}
        >${t("document.print")}</wt-button
      >
      ${
        this.documentPrinterOpen
          ? html`
              ${
                this.printDocument === null
                  ? html`
                      ${
                        !this.receiptCopiesOnly || designation !== null
                          ? html`<wt-button
                              data-test="document-receipt"
                              variant="secondary"
                              @click=${() => this.#documentChoice("receipt")}
                              >${t("document.receipt")}</wt-button
                            >`
                          : nothing
                      }
                      ${deliversAsFullInvoice(this.result) ? html`<wt-button data-test="document-invoice" variant="secondary" @click=${() => this.#documentChoice("invoice")}>${t("document.invoice")}</wt-button>` : nothing}
                    `
                  : html`
                      ${receipt || !this.#showBillA4Printer ? this.renderInvoicePrinter() : nothing}
                      ${
                        receipt
                          ? designation === null
                            ? nothing
                            : html`
                                <wt-button
                                  data-test=${designation === "original" ? "print-receipt" : "reprint"}
                                  variant="secondary"
                                  ?disabled=${!destination?.available || this.invoicePrinterLoading || this.invoicePrinterBlocked || this.originalReceiptBusy || this.deliveryBusy}
                                  @click=${() => (designation === "original" ? this.#printReceipt() : this.#reprint())}
                                  >${t(designation === "original" ? "invoice.print_on" : "invoice.print_on_copy").replace("{printer}", () => destination?.name ?? t("equipment.none"))}</wt-button
                                >
                                ${this.renderReceiptPrinterNote(designation)}
                              `
                          : this.#showBillA4Printer
                            ? nothing
                            : this.renderInvoicePrint()
                      }
                    `
              }
              <wt-button
                data-test="document-back"
                variant="secondary"
                @click=${() => {
                  if (this.printDocument === null || !deliversAsFullInvoice(this.result))
                    this.documentPrinterOpen = false;
                  this.#leaveDocumentChoice();
                }}
                >${t("action.back")}</wt-button
              >
            `
          : nothing
      }
    </section>`;
  }

  /** Why the receipt Print button beside it is greyed, once the device's printers are read. */
  protected renderReceiptPrinterNote(designation: "original" | "duplicate") {
    const role = this.receiptEquipment;
    if (
      role === undefined ||
      this.invoicePrinterLoading ||
      this.invoicePrinterReadFailed ||
      this.invoicePrinterBlocked
    )
      return nothing;
    const destination = role.resolved;
    if (destination?.available) return nothing;
    if (destination !== null)
      return html`<p data-test="receipt-printer-off">
        ${t(
          role.choices.length === 0
            ? "document.printer_off_no_other"
            : "document.printer_off_choose_other",
        ).replace("{item}", () => destination.name)}
      </p>`;
    if (role.choices.length === 0)
      // The open printer list already says this.
      return this.invoicePrinterOpen && this.invoicePrintersEnabled
        ? nothing
        : html`<p data-test="receipt-no-printers">${t("document.no_printers_note")}</p>`;
    return html`<p data-test="receipt-no-printer">
      ${
        designation === "duplicate"
          ? codeMessage("receipt.no_printer")
          : deliversAsFullInvoice(this.result)
            ? codeMessage("invoice_delivery.receipt_unavailable")
            : t("document.no_receipt_printer")
      }
    </p>`;
  }

  get #showBillA4Printer(): boolean {
    const canPrint = this.invoicePrintersEnabled && this.canPrintReceipt;
    if (!this.autoRefreshBillDelivery || !canPrint || this.printDocument === "receipt")
      return false;
    const attempt = this.deliveries?.current;
    return (
      this.deliveries?.actions.retryA4 !== undefined ||
      (attempt?.medium === "a4" &&
        attempt.designation === "original" &&
        (attempt.status === "queued" || attempt.status === "sending"))
    );
  }

  protected get autoRefreshDelivery(): boolean {
    return this.autoRefreshBillDelivery;
  }

  /** The app also re-reads an orderless full or corrective invoice's status by itself. */
  get #rereadsByItself(): boolean {
    return this.autoRefreshDelivery || this.receiptCopiesOnly;
  }

  protected get prefersInvoiceDeliveryPrinter(): boolean {
    return this.#showBillA4Printer && !this.useDeviceInvoicePrinter;
  }

  protected get savedA4Retry() {
    return this.prefersInvoiceDeliveryPrinter ? this.deliveries?.actions.retryA4 : undefined;
  }

  protected renderInvoicePrint() {
    const status = this.deliveries;
    const saved = this.savedA4Retry;
    const printer = this.canPrintReceipt
      ? invoicePrintDestination(status, saved !== undefined)
      : undefined;
    if (!printer) return nothing;
    const chosen = this.useDeviceInvoicePrinter ? this.invoiceEquipment?.resolved?.id : undefined;
    const label = saved
      ? t("invoice.print_it_again")
      : fill(
          t(
            status?.actions.print?.designation === "duplicate"
              ? "invoice.print_on_copy"
              : status?.actions.retryOriginal?.medium === "a4" &&
                  status.originalPrinterId === printer.id
                ? "invoice.send_on_again"
                : "invoice.print_on",
          ),
          { printer: printer.name },
        );
    return html`<wt-button
      variant="secondary"
      data-test="print-invoice"
      ?disabled=${this.deliveryBusy || this.originalReceiptBusy || this.invoicePrinterBlocked || (chosen !== undefined && printer.id !== chosen)}
      @click=${() => this.dispatchEvent(new CustomEvent("print-invoice", { bubbles: true, composed: true }))}
      >${label}</wt-button
    >`;
  }

  protected readInvoicePrinters(): void {
    this.dispatchEvent(
      new CustomEvent("invoice-printer-open", {
        detail: { role: this.printDocument ?? "invoice" },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected renderInvoicePrinter() {
    if (!this.invoicePrintersEnabled || !this.canPrintReceipt) return nothing;
    const receipt = this.printDocument === "receipt";
    const role = receipt ? this.receiptEquipment : this.invoiceEquipment;
    const offListChoice =
      role?.selection === "item" &&
      role.chosen &&
      !role.choices.some((item) => item.id === role.chosenId)
        ? role.chosen
        : null;
    const paperOption = (item: EquipmentItem) => ({
      value: item.id,
      label: `${item.name} · ${item.kind === "a4" ? "A4" : t("invoice.receipt_paper")}`,
    });
    const attempt = this.deliveries?.actions.print ? undefined : this.deliveries?.current;
    const usedA4 =
      this.prefersInvoiceDeliveryPrinter &&
      attempt?.medium === "a4" &&
      attempt.printerName !== undefined
        ? { name: attempt.printerName, kind: "a4" as const }
        : undefined;
    const saved = this.savedA4Retry ?? usedA4;
    const printer =
      saved ??
      role?.choices.find((item) => item.id === role.resolved?.id) ??
      role?.chosen ??
      role?.default ??
      (!receipt ? this.deliveries?.actions.print?.printers[0] : undefined);
    const paper =
      printer?.kind === "a4" ? "A4" : printer?.kind === "receipt" ? t("invoice.receipt_paper") : "";
    return html`<div class="invoice-printer">
      <wt-button
        data-test="invoice-printer-toggle"
        variant="secondary"
        aria-expanded=${this.invoicePrinterOpen}
        @click=${() => {
          this.invoicePrinterOpen = !this.invoicePrinterOpen;
          if (this.invoicePrinterOpen) this.readInvoicePrinters();
        }}
        >${t(receipt ? "equipment.receipt" : "equipment.invoice")}:
        ${saved?.name ?? role?.resolved?.name ?? (!receipt ? this.deliveries?.actions.print?.printers[0]?.name : undefined) ?? t("equipment.none")}${paper ? ` · ${paper}` : ""}</wt-button
      >
      ${
        this.invoicePrinterOpen
          ? html`
              ${this.invoicePrinterLoading ? html`<p>${t("login.loading")}</p>` : nothing}
              ${
                this.invoicePrinterReadFailed
                  ? html`<p>
                      ${t(receipt ? "document.printer_read_failed" : "invoice.printer_read_failed")}
                    </p>`
                  : role
                    ? html`<wt-combobox
                          name=${receipt ? "receiptPrinterId" : "invoicePrinterId"}
                          label=${t(receipt ? "equipment.receipt" : "equipment.invoice")}
                          search="auto"
                          inherited-suffix=${t("inherit.suffix")}
                          searchPlaceholder=${t("form.combobox_search")}
                          noResultsLabel=${t("form.combobox_no_results")}
                          .value=${live(this.invoicePrinterValue ?? (role.selection === "default" ? "" : (role.chosenId ?? "")))}
                          .options=${[
                            inheritEquipmentOption(role),
                            ...role.choices.map(paperOption),
                            ...(offListChoice === null
                              ? []
                              : [{ ...paperOption(offListChoice), fixed: true }]),
                          ]}
                          .error=${this.invoicePrinterError}
                          .invalid=${this.invoicePrinterError !== ""}
                          ?disabled=${this.invoicePrinterLoading}
                          @wt-change=${(event: CustomEvent<{ value: string }>) => {
                            event.stopPropagation();
                            const value = event.detail.value;
                            if (value === offListChoice?.id) return;
                            const item = role.choices.find((choice) => choice.id === value);
                            const send = (takeOver?: boolean) =>
                              this.dispatchEvent(
                                new CustomEvent("equipment-change", {
                                  detail: {
                                    role: receipt ? "receipt" : "invoice",
                                    selection: value === "" ? "default" : { id: value },
                                    via: "list",
                                    ...(takeOver === undefined ? {} : { takeOver }),
                                  },
                                  bubbles: true,
                                  composed: true,
                                }),
                              );
                            if (receipt && item?.heldBy) this.takingPrinter = item;
                            else send();
                          }}
                        ></wt-combobox>
                        ${role.choices.length === 0 ? html`<p>${t(receipt ? "document.no_printers" : "invoice.no_printers")}</p>` : nothing}`
                    : nothing
              }
              <wt-button
                data-test="invoice-printer-read-retry"
                variant="secondary"
                ?disabled=${this.invoicePrinterLoading}
                @click=${() => this.readInvoicePrinters()}
                >${t("hours.refresh")}</wt-button
              >
            `
          : nothing
      }
      ${
        this.invoicePrinterError
          ? html`<p role="alert">${this.invoicePrinterError}</p>
              <wt-button
                data-test="invoice-printer-save-retry"
                variant="secondary"
                @click=${() => this.dispatchEvent(new CustomEvent("invoice-printer-retry", { bubbles: true, composed: true }))}
                >${t("find_page.retry")}</wt-button
              >`
          : nothing
      }
      ${
        this.takingPrinter === null
          ? nothing
          : equipmentTakeover(
              this.takingPrinter,
              () => {
                const item = this.takingPrinter!;
                this.takingPrinter = null;
                this.dispatchEvent(
                  new CustomEvent("equipment-change", {
                    detail: {
                      role: "receipt",
                      selection: { id: item.id },
                      via: "list",
                      takeOver: true,
                    },
                    bubbles: true,
                    composed: true,
                  }),
                );
              },
              () => {
                this.takingPrinter = null;
              },
            )
      }
    </div>`;
  }

  #newSale(): void {
    this.dispatchEvent(new CustomEvent("new-sale", { bubbles: true, composed: true }));
  }

  /** `till-app` owns the call: the filed `result` carries no working-order id. */
  #reprint(): void {
    this.dispatchEvent(new CustomEvent("reprint", { bubbles: true, composed: true }));
  }

  #printReceipt(): void {
    this.dispatchEvent(new CustomEvent("print-receipt", { bubbles: true, composed: true }));
  }

  /** A no-sale drawer kick; `till-app` owns the call. */
  #openDrawer(): void {
    this.dispatchEvent(new CustomEvent("open-drawer", { bubbles: true, composed: true }));
  }

  protected renderDrawer() {
    return !this.historical && this.canOpenDrawer
      ? html`<wt-button
          class="open-drawer"
          variant="secondary"
          size="lg"
          data-test="open-drawer"
          @click=${() => this.#openDrawer()}
        >
          ${t("action.open_drawer")}
        </wt-button>`
      : nothing;
  }

  #retainedReceiptPrinterName(): string | undefined {
    return this.originalReceiptPrint?.status === "not_queued"
      ? undefined
      : this.originalReceiptPrint?.printerName;
  }

  get #handoverConfirmed(): boolean {
    return (
      this.originalReceiptPrint?.status !== "not_queued" &&
      Boolean(this.originalReceiptPrint?.handover)
    );
  }

  get #mayHaveArrived(): boolean {
    return (
      this.deliveries?.originalCompleted === false &&
      this.deliveries.history.some((attempt) => attempt.lateSuccess)
    );
  }

  protected lastInvoiceEmailAttempt(): InvoiceDeliveryAttempt | undefined {
    if (!deliversAsFullInvoice(this.result) || !this.canPrintReceipt) return undefined;
    return this.deliveries?.history.find((attempt) => attempt.medium === "email");
  }

  protected renderDelivery() {
    const status = this.deliveries;
    const mayHaveArrived = this.#mayHaveArrived;
    const words = status?.current
      ? deliveryWords(status.current, mayHaveArrived, this.autoRefreshDelivery)
      : undefined;
    const lateAttempt = status?.history.some((attempt) => attempt.lateSuccess) === true;
    const currentStatus = status?.current?.status;
    // The receipt and the delivery status are read separately, so a confirmed handover can sit
    // beside an attempt read before it; the handover answers the doubt.
    const doubtAnswered =
      mayHaveArrived &&
      this.#handoverConfirmed &&
      (currentStatus === "failed" ||
        (currentStatus === "unknown" && status?.current?.printerHold === null));
    const instead = this.canPrintReceipt ? status?.actions.receiptInstead : null;
    const askToCheck =
      mayHaveArrived &&
      (currentStatus === "failed" || currentStatus === "unknown" || instead != null) &&
      !this.#handoverConfirmed;
    const busy = this.deliveryBusy || this.originalReceiptBusy;
    const retainedPrinter = this.#retainedReceiptPrinterName();
    const insteadPrinter =
      retainedPrinter ?? this.receiptEquipment?.resolved?.name ?? t("equipment.none");
    const email = this.emailAction();
    const emailAgainId =
      this.canPrintReceipt && status?.actions.retryOriginal?.medium === "email"
        ? status.current?.id
        : null;
    const lastEmail = this.lastInvoiceEmailAttempt();
    const emailAddress = lastEmail?.invoiceRecipientEmail;
    const emailOutcome =
      lastEmail !== undefined && lastEmail.id !== status?.current?.id
        ? deliveryWords(lastEmail, false)
        : undefined;
    return html`
      ${words === undefined || doubtAnswered ? nothing : html`<p role="status" data-test="delivery-status">${words}</p>`}
      ${
        emailAddress === undefined
          ? nothing
          : html`<p data-test="delivery-email-address">
              ${fill(t("invoice.delivery_email_address"), { address: emailAddress })}${emailOutcome === undefined ? nothing : ` · ${emailOutcome}`}
            </p>`
      }
      ${
        lateAttempt
          ? html`<p role="status" data-test="delivery-late-success">
              ${t("invoice.delivery_late_success")}
            </p>`
          : nothing
      }
      ${
        askToCheck
          ? html`<p role="status" data-test="delivery-late-check">
              ${t("invoice.delivery_late_check")}
            </p>`
          : nothing
      }
      ${
        this.deliveriesReadFailed
          ? html`<p role="status" data-test="delivery-read-failed">
              ${t(this.#rereadsByItself ? "invoice.delivery_rechecking" : "invoice.delivery_read_failed")}
            </p>`
          : nothing
      }
      ${
        this.deliveryRefusal
          ? html`<p role="alert" data-test="delivery-refused">
              ${this.deliveryRefusal.code === undefined ? t("invoice.delivery_error") : codeMessage(this.deliveryRefusal.code)}
            </p>`
          : nothing
      }
      ${this.invoicePrintersEnabled && this.savedA4Retry === undefined && !this.#showBillA4Printer ? nothing : this.renderInvoicePrint()}
      ${
        emailAgainId
          ? html`<wt-button
              variant="secondary"
              data-test="email-again"
              ?disabled=${busy}
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent("retry-email", {
                    detail: { deliveryId: emailAgainId },
                    bubbles: true,
                    composed: true,
                  }),
                )}
              >${t("invoice.email_again")}</wt-button
            >`
          : nothing
      }
      ${
        email
          ? html`<wt-button
              variant="secondary"
              data-test="email-invoice"
              ?disabled=${busy}
              @click=${() => this.dispatchEvent(new CustomEvent("email-invoice", { bubbles: true, composed: true }))}
              >${t(emailAgainId ? "invoice.email_other" : email.designation === "duplicate" ? "invoice.email_copy" : "invoice.email_send")}</wt-button
            >`
          : nothing
      }
      ${
        instead
          ? html`<wt-button
              variant="secondary"
              data-test="receipt-instead"
              ?disabled=${busy}
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent("receipt-instead", {
                    detail: { deliveryId: instead.deliveryId },
                    bubbles: true,
                    composed: true,
                  }),
                )}
              >${
                this.receiptCopiesOnly
                  ? t("invoice.receipt_instead_on").replace("{printer}", () => insteadPrinter)
                  : t("invoice.receipt_instead")
              }</wt-button
            >`
          : nothing
      }
    `;
  }

  protected renderReceiptRetry(
    failedButSuperseded: boolean,
    variant: "secondary" | "primary" = "secondary",
  ) {
    const receiptBusy = this.originalReceiptBusy || this.deliveryBusy;
    const printerName = this.#retainedReceiptPrinterName();
    return this.canPrintReceipt &&
      this.originalReceiptPrint?.status === "failed" &&
      this.originalReceiptPrint.canRetry &&
      !this.originalReceiptPrint.printerWithdrawn &&
      !failedButSuperseded
      ? html`<wt-button
          variant=${variant}
          data-test="retry-receipt"
          size="lg"
          ?disabled=${receiptBusy}
          @click=${() => this.dispatchEvent(new CustomEvent("retry-receipt", { bubbles: true, composed: true }))}
          >${
            printerName === undefined
              ? t("invoice.retry_original")
              : t("invoice.retry_original_on").replace("{printer}", () => printerName)
          }</wt-button
        >`
      : nothing;
  }

  protected get receiptNeedsHandover(): boolean {
    const receipt = this.originalReceiptPrint;
    return deliversAsFullInvoice(this.result) && receipt?.status === "done" && !receipt.handover;
  }

  protected renderOriginalDelivery({
    includeRetry = false,
    showPrintReprint = false,
    retryFirst = false,
  } = {}) {
    const attempt = this.deliveries?.current;
    const notQueued = this.originalReceiptPrint?.status === "not_queued";
    const failedReceipt = this.originalReceiptPrint?.status === "failed";
    const failedButDelivered = failedReceipt && this.deliveries?.originalCompleted === true;
    // The server refuses to resend the receipt original beside any active delivery or once an original
    // completed; only an A4 or email one replaces the receipt's own failure line.
    const failedButSuperseded =
      failedButDelivered ||
      (failedReceipt &&
        attempt != null &&
        attempt.medium !== "receipt" &&
        (attempt.status === "queued" || attempt.status === "sending"));
    const retry = includeRetry
      ? this.renderReceiptRetry(failedButSuperseded, retryFirst ? "primary" : "secondary")
      : nothing;
    const receiptBusy = this.originalReceiptBusy || this.deliveryBusy;
    const delivered =
      (notQueued && this.deliveries?.originalCompleted === true) || failedButDelivered;
    const uncertain =
      this.#mayHaveArrived || (attempt?.designation === "original" && attempt.status === "unknown");
    const warning =
      !delivered &&
      !this.#handoverConfirmed &&
      (this.#mayHaveArrived ||
        (failedReceipt && !failedButSuperseded) ||
        attempt?.status === "failed" ||
        attempt?.status === "unknown" ||
        attempt?.printerHold != null ||
        this.originalReceiptReadFailed ||
        this.deliveriesReadFailed ||
        this.deliveryRefusal !== undefined);
    const closingPrints =
      notQueued && !this.originalReceiptReadFailed && this.closingQueuesOriginal();
    // Make it a full invoice's line already says where the invoice is; "not delivered" beside it
    // reads as a fault.
    const lineSaysIt =
      this.fullInvoiceLine !== "" &&
      !warning &&
      !delivered &&
      !uncertain &&
      !this.#handoverConfirmed;
    if (closingPrints && !deliversAsFullInvoice(this.result)) return this.renderDelivery();
    return html`
      ${
        (deliversAsFullInvoice(this.result) && (!this.historical || this.historicalDelivery)) ||
        (!deliversAsFullInvoice(this.result) &&
          (includeRetry || this.historicalDelivery) &&
          (this.deliveries != null ||
            this.deliveriesReadFailed ||
            this.originalReceiptReadFailed ||
            (this.originalReceiptPrint !== undefined && !notQueued)))
          ? html`<section
              class="original-delivery"
              data-test="original-delivery"
              ?data-warning=${warning}
            >
              ${
                deliversAsFullInvoice(this.result) && !lineSaysIt
                  ? html`<p role="status">
                      <strong
                        >${this.#handoverConfirmed ? t("invoice.handover_confirmed") : t(`invoice.${isCorrectiveFullInvoice(this.result) ? "corrective_" : ""}${delivered ? "delivered" : uncertain ? "may_not_be_delivered" : "not_delivered"}`)}</strong
                      >
                    </p>`
                  : nothing
              }
              ${
                // An A4 or email attempt says where the invoice is, and a window whose closing
                // prints the original says what happens next; "not sent to a printer", or a receipt
                // failure that no longer matters, would contradict either.
                closingPrints ||
                (!this.originalReceiptReadFailed &&
                  ((notQueued && attempt != null && attempt.medium !== "receipt") ||
                    failedButSuperseded))
                  ? nothing
                  : html`<p>
                        ${this.originalReceiptReadFailed ? t(this.#rereadsByItself ? "invoice.print_rechecking" : "invoice.print_status_failed") : this.originalReceiptPrint === undefined ? t("invoice.print_checking") : this.originalReceiptPrint.status === "failed" && this.originalReceiptPrint.failureCode === "printer.deleted" ? t(showPrintReprint ? "invoice.print_failed_deleted_choose" : "invoice.print_failed_deleted") : t(this.originalReceiptPrint.status === "failed" && this.originalReceiptPrint.printerWithdrawn ? "invoice.print_failed_withdrawn" : this.originalReceiptPrint.status === "failed" && !this.originalReceiptPrint.canRetry ? "invoice.print_auto_retry" : this.originalReceiptPrint.status === "failed" && this.#mayHaveArrived ? "invoice.print_failed_check" : this.originalReceiptPrint.status === "done" && this.originalReceiptPrint.handover ? "invoice.print_completed" : `invoice.print_${this.originalReceiptPrint.status}`)}
                      </p>
                      ${this.originalReceiptPrint?.status === "not_queued" ? nothing : invoiceFallbackNote(this.originalReceiptPrint?.fallback)}`
              }
              ${retryFirst ? retry : nothing} ${this.renderDelivery()}
              ${
                this.receiptNeedsHandover
                  ? html`<wt-button
                      variant="primary"
                      data-test="confirm-handover"
                      ?disabled=${receiptBusy}
                      @click=${() => this.dispatchEvent(new CustomEvent("confirm-handover", { bubbles: true, composed: true }))}
                      >${t("invoice.confirm_handover")}</wt-button
                    >`
                  : nothing
              }
              ${
                closingPrints || this.autoRefreshDelivery
                  ? nothing
                  : html`<wt-button
                      variant="secondary"
                      data-test="refresh-receipt"
                      ?disabled=${receiptBusy}
                      @click=${() => this.dispatchEvent(new CustomEvent("refresh-receipt", { bubbles: true, composed: true }))}
                      >${t("invoice.check_print")}</wt-button
                    >`
              }
              ${retryFirst ? nothing : retry}
            </section>`
          : nothing
      }
    `;
  }

  override render() {
    const r = this.result;
    const attempt = this.deliveries?.current;
    const notQueued = this.originalReceiptPrint?.status === "not_queued";
    const failedReceipt = this.originalReceiptPrint?.status === "failed";
    const failedButDelivered = failedReceipt && this.deliveries?.originalCompleted === true;
    // The server refuses to resend the receipt original beside any active delivery or once an original
    // completed; only an A4 or email one replaces the receipt's own failure line.
    const failedButSuperseded =
      failedButDelivered ||
      (failedReceipt &&
        attempt != null &&
        attempt.medium !== "receipt" &&
        (attempt.status === "queued" || attempt.status === "sending"));
    const receiptBusy = this.originalReceiptBusy || this.deliveryBusy;
    const documentPrinter = this.#renderDocumentPrinter();
    return html`
      ${this.fullInvoiceLine === "" ? nothing : html`<p class="full-invoice-line" role="status" tabindex="-1" data-full-invoice-line>${this.fullInvoiceLine}</p>`}
      ${renderReceipt(r, r.locale ?? this.invoiceLocale)}
      <section data-outside-payment-facts>
        ${
          r.payments?.length
            ? r.payments.map((payment, index) =>
                payment.method === "card" && (payment.externalProvider || payment.externalMachine)
                  ? html`<div data-outside-payment-fact>
                      <p>
                        ${t("bill_pay.payment")
                          .replace("{n}", String(index + 1))
                          .replace("{method}", t("tender.card"))}
                        ${payment.reference === null ? nothing : html` · ${t("tender.operation_number")} ${payment.reference}`}
                      </p>
                      ${outsideCardSummary(payment)}
                    </div>`
                  : nothing,
              )
            : outsideCardSummary(r.tender.method === "card" ? r.tender : {})
        }
      </section>

      ${
        this.#showBillA4Printer
          ? html`<section class="invoice-printer" aria-label=${t("equipment.invoice")}>
              ${this.renderInvoicePrinter()}
            </section>`
          : nothing
      }
      ${this.renderOriginalDelivery({ showPrintReprint: documentPrinter !== nothing })}
      ${
        this.emailOpen && this.canPrintReceipt
          ? html`<till-invoice-email-dialog
              .copy=${this.deliveries?.actions.email?.designation === "duplicate"}
              .busy=${this.deliveryBusy}
              .refusal=${this.emailRefusal}
            ></till-invoice-email-dialog>`
          : nothing
      }
      ${documentPrinter}
      ${
        r.takenOffBy === undefined
          ? nothing
          : html`<p class="taken-off-by" data-taken-off-by>
              ${t("document.taken_off_by").replace("{number}", () => r.takenOffBy!.invoiceNumber)}
            </p>`
      }
      <div class="receipt-actions" ?data-beside-print=${documentPrinter !== nothing}>
        ${
          this.historical && this.refundable
            ? html`<wt-button
                class="give-back"
                data-give-back
                variant="secondary"
                @click=${() => this.dispatchEvent(new CustomEvent("give-back-open", { bubbles: true, composed: true }))}
                >${t("give_back.title")}</wt-button
              >`
            : nothing
        }
        ${
          this.historical && r.invoiceType === "F2" && r.credits === undefined
            ? html`<till-receipt-full-invoice
                .api=${this.fullInvoiceApi}
                .saleId=${this.saleId}
                .made=${this.fullInvoiceMade}
              ></till-receipt-full-invoice>`
            : nothing
        }
        ${
          this.canPrintReceipt
            ? this.invoicePrintersEnabled
              ? this.renderReceiptRetry(failedButSuperseded)
              : this.historical && !this.historicalDelivery
                ? html`<wt-button
                    variant="secondary"
                    data-test="reprint"
                    @click=${() => this.#reprint()}
                    >${t("action.reprint")}</wt-button
                  >`
                : (
                      deliversAsFullInvoice(r)
                        ? // The server refuses a receipt original beside an active or completed delivery.
                          notQueued &&
                          !this.deliveries?.originalCompleted &&
                          attempt?.status !== "queued" &&
                          attempt?.status !== "sending"
                        : this.originalReceiptAvailable
                    )
                  ? html`<wt-button
                      class="print-receipt"
                      variant="secondary"
                      size="lg"
                      data-test="print-receipt"
                      ?disabled=${receiptBusy}
                      @click=${() => this.#printReceipt()}
                    >
                      ${t(deliversAsFullInvoice(r) ? "invoice.print_original" : "action.print_receipt")}
                    </wt-button>`
                  : deliversAsFullInvoice(r) &&
                      this.originalReceiptPrint?.status === "failed" &&
                      this.originalReceiptPrint.canRetry &&
                      !this.originalReceiptPrint.printerWithdrawn &&
                      !failedButSuperseded
                    ? html`<wt-button
                        variant="secondary"
                        size="lg"
                        data-test="retry-receipt"
                        ?disabled=${receiptBusy}
                        @click=${() => this.dispatchEvent(new CustomEvent("retry-receipt", { bubbles: true, composed: true }))}
                        >${t("invoice.retry_original")}</wt-button
                      >`
                    : !deliversAsFullInvoice(r) || this.originalReceiptPrint?.status === "done"
                      ? html`<wt-button
                          class="reprint"
                          variant="secondary"
                          size="lg"
                          data-test="reprint"
                          @click=${() => this.#reprint()}
                        >
                          ${t("action.reprint")}
                        </wt-button>`
                      : nothing
            : nothing
        }
        ${this.renderDrawer()}
      </div>
      ${
        this.historical
          ? html`<wt-button
              variant="secondary"
              data-back-to-find-bill
              @click=${() => this.dispatchEvent(new CustomEvent("back-to-find-bill", { bubbles: true, composed: true }))}
              >${t("find_bill.back")}</wt-button
            >`
          : html`<wt-button
              class="new-sale"
              variant="primary"
              size="lg"
              @click=${() => this.#newSale()}
            >
              ${t("action.new_sale")}
            </wt-button>`
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-ticket-view": TillTicketView;
  }
}

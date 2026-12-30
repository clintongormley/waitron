import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, focusFirstInvalid, printerDetail } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { readDocumentPrinter, rememberDocumentPrinter } from "../document-printer-preference.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type { OfferedPrinter, OrderDetailDto, OrderRowDto } from "../api/orders-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";

@customElement("dashboard-order-reprint-dialog")
export class OrderReprintDialog extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      p {
        margin-block: var(--wt-space-3);
      }
      [data-test="printers-read-error"] + wt-combobox {
        margin-block-start: var(--wt-space-3);
      }
      [data-test="no-printers"] {
        margin-block: var(--wt-space-3);
      }
      /* The notice shares the shape's cell, so it covers the shape and widens the window to fit. */
      [data-test="printers-loading"] {
        display: grid;
      }
      [data-test="printers-loading"] > * {
        grid-area: 1 / 1;
      }
      wt-placeholder {
        block-size: var(--wt-field-height);
        border-radius: var(--wt-radius-lg);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) row: OrderRowDto | null = null;
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property({ attribute: false }) mode: "choose" | "receipt" | "invoice" = "receipt";
  @property({ attribute: false }) canChooseDocument = true;
  @state() private printers: { id: string; name: string; kind?: OfferedPrinter["kind"] }[] | null =
    null;
  @state() private designation: "original" | "duplicate" = "original";
  @state() private deliveryBusy = false;
  #firstOffer = true;
  @state() private unavailablePrinter = false;
  @state() private readFailure: { error: unknown } | null = null;
  @state() private printerId = "";
  @state() private printing = false;
  #sending: { printer: string; copy: boolean } | null = null;
  @state() private sentTo: { invoice: string; printer: string } | null = null;
  @state() private printerError: string | null = null;
  /** Counts openings, so a print sent from an earlier one never updates this one. */
  #opening = 0;
  @state() private error: string | null = null;
  /** The printer list (in invoice mode, the bill) is this dialog's only query, so every failure and recovery reported here is its own. */
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readFailure = { error };
    },
    () => {
      this.readFailure = null;
    },
  );
  readonly #printersRead = new FirstListRead(
    this,
    () =>
      this.row !== null &&
      this.mode !== "choose" &&
      this.printers === null &&
      this.readFailure === null &&
      !this.deliveryBusy,
  );

  #setPrinters(printers: { id: string; name: string; kind?: OfferedPrinter["kind"] }[]): void {
    this.printers = printers;
    if (this.deliveryBusy || (this.#firstOffer && printers.length === 0)) return;
    const offered = (id: string) => printers.some((printer) => printer.id === id);
    if (this.#firstOffer) {
      const remembered = readDocumentPrinter(this.mode === "invoice" ? "invoice" : "receipt");
      this.printerId =
        remembered && offered(remembered)
          ? remembered
          : printers.length === 1
            ? printers[0]!.id
            : "";
      this.unavailablePrinter = remembered !== null && !offered(remembered);
      this.#firstOffer = false;
    } else if (this.printerId !== "" && !offered(this.printerId)) {
      this.printerId = "";
      this.unavailablePrinter = true;
    }
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("row") && !changed.has("mode")) return;
    if (changed.has("row") && this.row?.invoiceType === "F1" && !changed.has("mode"))
      this.mode = "choose";
    this.#opening += 1;
    this.#firstOffer = true;
    this.printerId = "";
    this.unavailablePrinter = false;
    this.printing = false;
    this.#sending = null;
    this.sentTo = null;
    this.printerError = null;
    this.error = null;
    this.readFailure = null;
    this.printers = null;
    this.deliveryBusy = false;
    if (this.row === null || this.mode === "choose" || this.row.invoiceType === "F1")
      this.#queries.release("getOrderPrinters");
    if (this.row === null || this.mode === "choose" || this.row.invoiceType !== "F1")
      this.#queries.release("getOrder");
    if (this.row !== null && this.mode !== "choose") void this.#watchPrinters();
  }

  /** An empty list is dropped so a fresh read draws its grey shape, not the no-printer sentence; a
   * non-empty one stays usable until the read answers. */
  #watchPrinters(): Promise<void> {
    if (this.printers?.length === 0) this.printers = null;
    this.readFailure = null;
    if (this.row?.invoiceType === "F1") return this.#watchInvoice(this.row.id);
    return this.#queries
      .watch("getOrderPrinters", [], (printers) => this.#setPrinters(printers))
      .catch(() => undefined);
  }

  async #rereadPrinters(): Promise<void> {
    this.api.liveData.invalidate([{ type: "printers" }]);
    await this.#watchPrinters();
    // Another window's watch of the same query ends the one above at once, with the old failure.
    await this.#queries.settled(this.row?.invoiceType === "F1" ? "getOrder" : "getOrderPrinters");
  }

  #watchInvoice(id: string): Promise<void> {
    return this.#queries
      .watch("getOrder", [id], (detail: OrderDetailDto) => {
        const status = detail.deliveries;
        const print = status?.actions.print ?? null;
        // No print is offered either while a delivery is on its way or when no printer is active.
        this.deliveryBusy =
          print === null &&
          (status?.history ?? []).some(
            (attempt) => attempt.status === "queued" || attempt.status === "sending",
          );
        if (print === null) {
          this.#setPrinters([]);
          return;
        }
        this.designation = print.designation;
        this.#setPrinters(
          this.mode === "receipt"
            ? print.printers.filter((printer) => printer.kind === "receipt")
            : print.printers,
        );
      })
      .catch(() => undefined);
  }

  #renderLoading() {
    const view = this.#printersRead.view;
    return html`<div data-test="printers-loading">
      ${view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
      ${firstReadNotice(view, readStateCopy(currentLocale()), undefined, true)}
    </div>`;
  }

  /** After a failed read, a list an earlier read delivered stays usable: a printer gone since then
   * is refused by the print itself, under the chooser. */
  #renderPrinters() {
    const printers = this.printers;
    if (this.row?.invoiceType === "F1" && this.deliveryBusy)
      return html`<p role="status" data-test="print-busy">
        ${codeMessage("invoice_delivery.active")}
      </p>`;
    if (printers === null || printers.length === 0) {
      if (this.readFailure) return nothing;
      if (printers === null) return this.#renderLoading();
      return html`<wt-card data-test="no-printers"
        >${emptyReadMessage(t("orders.reprint.no_printers"))}</wt-card
      >`;
    }
    return html`<wt-combobox
      name="printerId"
      required
      search="auto"
      label=${t("orders.reprint.printer")}
      .options=${printers.map((printer) => ({
        value: printer.id,
        label: printer.name,
        trailing: printerDetail(currentLocale(), {
          paper: printer.kind === "a4" ? "a4" : "receipt",
        }),
      }))}
      .value=${this.printerId}
      .error=${this.printerError ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        this.printerId = event.detail.value;
        this.unavailablePrinter = false;
        this.printerError = null;
      }}
    ></wt-combobox>`;
  }

  async #print(): Promise<void> {
    if (this.row === null || this.mode === "choose" || this.printerId === "" || this.printing)
      return;
    const document = this.mode;
    const opening = this.#opening;
    const { id: billId, invoiceNumber, invoiceType } = this.row;
    const printerId = this.printerId;
    const printerName = this.printers?.find((printer) => printer.id === printerId)?.name ?? "";
    this.#sending = {
      printer: printerName,
      copy: this.row.invoiceType === "F1" && this.designation === "duplicate",
    };
    this.printing = true;
    this.printerError = null;
    this.error = null;
    try {
      let invoiceNotice: string | null = null;
      let printed = "";
      if (invoiceType === "F1") {
        const attempt = await this.api.requestOrderPrintDelivery(
          billId,
          printerId,
          crypto.randomUUID(),
        );
        this.api.liveData.invalidate([{ type: "invoice_deliveries" }]);
        invoiceNotice = fill(
          attempt.designation === "original"
            ? "orders.print_invoice.queued"
            : "orders.print_invoice.copy_queued",
          { invoice: invoiceNumber ?? "", printer: printerName },
        );
      } else printed = (await this.api.reprintOrder(billId, printerId)).invoiceNumber;
      rememberDocumentPrinter(document, printerId);
      if (opening !== this.#opening) return;
      if (invoiceNotice === null) this.sentTo = { invoice: printed, printer: printerName };
      else this.dispatchEvent(new CustomEvent("order-print-queued", { detail: invoiceNotice }));
    } catch (error) {
      if (opening !== this.#opening) return;
      const code = codeOf(error);
      const message = codeMessage(code);
      if (code === "printer.not_found" || code === "invoice_delivery.printer_invalid")
        this.printerError = message;
      else this.error = message;
    } finally {
      if (opening === this.#opening) {
        this.printing = false;
        this.#sending = null;
      }
    }
    if (this.printerError !== null) {
      await this.updateComplete;
      if (opening === this.#opening && this.printerError !== null)
        await focusFirstInvalid(this.renderRoot);
    }
  }

  #heading(): string {
    if (this.mode === "choose") return t("orders.print_document.title");
    if (this.mode === "receipt")
      return t(
        this.row?.invoiceType === "F1" && this.designation === "duplicate"
          ? "orders.reprint.title"
          : "orders.print_document.receipt_title",
      );
    return t(
      this.designation === "original"
        ? "orders.print_invoice.title"
        : "orders.print_invoice.copy_title",
    );
  }

  override render() {
    const invoice = this.row?.invoiceType === "F1";
    const printers = invoice && this.deliveryBusy ? [] : (this.printers ?? []);
    const selected = printers.find((printer) => printer.id === this.printerId);
    const sending = this.printing ? this.#sending : null;
    const printerName = sending?.printer ?? selected?.name;
    // Known only for a full invoice: the server decides whether a receipt prints its original or a copy.
    const copy = sending?.copy ?? (invoice && this.designation === "duplicate");
    const action =
      printerName === undefined
        ? t(copy ? "orders.reprint.print" : "orders.print_invoice.print")
        : fill(copy ? "orders.print_document.copy_on" : "orders.print_document.print_on", {
            printer: printerName,
          });
    const invoiceNumber = this.row?.invoiceNumber ?? "";
    return html`<wt-dialog
      .open=${this.row !== null}
      heading=${this.#heading()}
      .opener=${this.opener}
    >
      ${
        this.row
          ? html`<p>
              ${
                this.row.kind === "sale"
                  ? invoiceNumber
                  : this.row.orderNumber === null
                    ? fill("orders.reprint.bill", {
                        bill: this.row.label ?? "",
                        invoice: invoiceNumber,
                      })
                    : fill("orders.reprint.numbered_bill", {
                        number: String(this.row.orderNumber),
                        invoice: invoiceNumber,
                      })
              }
            </p>`
          : nothing
      }
      ${
        this.readFailure
          ? html`<div data-test="printers-read-error">
              ${dashboardReadNotice(
                this.readFailure.error,
                () => this.#rereadPrinters(),
                t("orders.reprint.load_failed"),
              )}
            </div>`
          : nothing
      }
      ${
        this.mode === "choose"
          ? html`<wt-combobox
              name="document"
              required
              label=${t("orders.print_document.document")}
              .value=${""}
              .options=${[
                { value: "receipt", label: t("orders.print_document.receipt") },
                { value: "invoice", label: t("orders.print_document.invoice") },
              ]}
              @wt-change=${(event: CustomEvent<{ value: "receipt" | "invoice" }>) => {
                this.mode = event.detail.value;
              }}
            ></wt-combobox>`
          : this.#renderPrinters()
      }
      ${this.unavailablePrinter ? html`<p role="status">${t("orders.print_document.unavailable")}</p>` : nothing}
      ${this.sentTo === null ? nothing : html`<p role="status">${fill("orders.print_invoice.queued", this.sentTo)}</p>`}
      ${
        !this.readFailure &&
        this.mode !== "choose" &&
        this.printers?.length === 0 &&
        !this.deliveryBusy
          ? html`<wt-button
              variant="secondary"
              data-test="printers-retry"
              @click=${() => void this.#rereadPrinters()}
              >${t("orders.reprint.refresh")}</wt-button
            >`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${this.error ?? ""}>
        ${
          this.canChooseDocument && invoice && this.mode !== "choose"
            ? html`<wt-button
                slot="cancel"
                variant="secondary"
                data-test="document-back"
                ?disabled=${this.printing}
                @click=${() => {
                  this.mode = "choose";
                }}
                >${t("hours.back")}</wt-button
              >`
            : nothing
        }
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${() => this.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }))}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${this.printing || printers.some((printer) => printer.id === this.printerId) ? "primary" : "secondary"}
          data-test="print"
          ?disabled=${!printers.some((printer) => printer.id === this.printerId)}
          ?loading=${this.printing}
          @click=${() => void this.#print()}
          >${action}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-order-reprint-dialog": OrderReprintDialog;
  }
}

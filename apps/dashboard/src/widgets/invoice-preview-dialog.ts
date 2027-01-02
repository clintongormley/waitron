import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { customElement, property, state } from "lit/decorators.js";
import { dpiValue, SETTING_WIDTHS } from "@waitron/printing/src/layout.js";
import { baseStyles, saveFile } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-toast.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { startFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DashboardApi } from "../api/client.js";
import type { OrderRowDto } from "../api/orders-api.js";
import type { TaxOfficeInvoicePreview } from "../api/reporting-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { invoicePreviewPages, invoicePreviewPageStyles } from "./invoice-preview-pages.js";
import { pdfFileName } from "./order-detail-dialog-invoices.js";
import { mayPrintInvoice, mayReprint } from "./order-print-actions.js";
import "./order-reprint-dialog.js";

@customElement("dashboard-invoice-preview-dialog")
export class InvoicePreviewDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    invoicePreviewPageStyles,
    css`
      .paper {
        padding: 1px;
      }
      wt-toast[open] {
        margin-block-end: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) invoiceId: string | null = null;
  @property({ attribute: false }) invoiceNumber?: string;
  @property({ attribute: false }) opener?: () => HTMLElement | null;

  @state() private preview: TaxOfficeInvoicePreview | null = null;
  @state() private readView: FirstReadView | { failed: string } = "quiet";
  @state() private downloading = false;
  @state() private downloadError = "";
  @state() private printRow: OrderRowDto | null = null;
  @state() private printNotice = "";
  #printOpener: HTMLElement | null = null;
  #opening = 0;
  #read?: ReturnType<typeof startFirstRead<TaxOfficeInvoicePreview>>;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("invoiceId")) return;
    this.#reset();
    if (this.invoiceId !== null) this.#load(this.invoiceId);
  }

  override disconnectedCallback(): void {
    this.#reset();
    super.disconnectedCallback();
  }

  #reset(): void {
    this.#opening++;
    this.#read?.cancel();
    this.#read = undefined;
    this.preview = null;
    this.readView = "quiet";
    this.downloading = false;
    this.downloadError = "";
    this.printRow = null;
    this.printNotice = "";
    this.#printOpener = null;
  }

  #load(id: string): void {
    this.#read?.cancel();
    this.readView = "quiet";
    const read = startFirstRead(
      (signal) => this.api.getTaxOfficeInvoicePreview(id, signal),
      (stage) => {
        this.readView = stage;
      },
    );
    this.#read = read;
    void read.result.then(
      (preview) => {
        if (this.#read !== read) return;
        this.readView = "quiet";
        this.preview = preview;
      },
      (error: unknown) => {
        if (this.#read !== read) return;
        const code = codeOf(error);
        if (code === "invoice_delivery.not_found") {
          this.dispatchEvent(new CustomEvent("invoice-preview-unavailable", { detail: id }));
        } else {
          this.readView = { failed: codeMessage(code, currentLocale(), paramsOf(error)) };
        }
      },
    );
  }

  #close(): void {
    if (this.invoiceId === null) return;
    this.#reset();
    this.dispatchEvent(new CustomEvent("invoice-preview-close", { detail: this.invoiceId }));
  }

  async #download(): Promise<void> {
    if (divertToPhone()) return;
    const id = this.invoiceId;
    const number = this.preview?.invoiceNumber ?? this.invoiceNumber;
    const opening = this.#opening;
    if (id === null || number === undefined || this.downloading) return;
    this.downloading = true;
    this.downloadError = "";
    try {
      const file = await this.api.downloadTaxOfficeInvoicePdf(id);
      saveFile(file, pdfFileName(number));
    } catch (error) {
      if (this.#opening === opening)
        this.downloadError = codeMessage(codeOf(error), currentLocale(), paramsOf(error));
    } finally {
      if (this.#opening === opening) this.downloading = false;
    }
  }

  override render() {
    const id = this.invoiceId;
    const preview = this.preview;
    const number = preview?.invoiceNumber ?? this.invoiceNumber;
    const order = preview?.order;
    const ticket =
      preview?.kind === "ticket"
        ? SETTING_WIDTHS.find(({ widthDots }) => widthDots === preview.pages[0]?.width)
        : undefined;
    // The ticket PNG covers the printed area inside the paper margins.
    const ticketWidth = ticket
      ? `${(ticket.widthDots * 25.4) / dpiValue(ticket.resolution)}mm`
      : undefined;
    const copy = readStateCopy(currentLocale());
    return html`<wt-modal
        size="standard"
        .open=${id !== null}
        heading=${number ?? t("orders.print_document.invoice")}
        fixed-heading
        .opener=${this.opener?.() ?? null}
        @wt-close=${this.#close}
      >
        ${
          preview
            ? html`<div class="paper" style=${styleMap({ "--preview-image-width": ticketWidth })}>
                ${invoicePreviewPages(preview.pages)}
              </div>`
            : nothing
        }
        ${this.readView === "placeholder" ? listReadShapes() : nothing}
        ${
          this.readView === "quiet" || id === null
            ? nothing
            : firstReadNotice(this.readView, copy, () => this.#load(id), true)
        }
        <wt-form-actions slot="footer" .error=${this.downloadError}>
          <wt-toast
            slot="above"
            .open=${this.printNotice !== ""}
            .message=${this.printNotice}
            close-label=${t("action.close")}
            @wt-close=${(event: Event) => {
              event.stopPropagation();
              this.printNotice = "";
            }}
          ></wt-toast>
          <wt-button
            slot="cancel"
            variant="secondary"
            data-test="preview-close"
            @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest("wt-modal")?.requestClose("cancel")}
            >${t("action.close")}</wt-button
          >
          ${
            order && (mayPrintInvoice(order) || mayReprint(order))
              ? html`<wt-button
                  slot="secondary"
                  variant="secondary"
                  data-test="preview-print"
                  @click=${(event: Event) => {
                    this.#printOpener = event.currentTarget as HTMLElement;
                    this.printRow = order;
                  }}
                  >${t("orders.print_document.title_dialog")}</wt-button
                >`
              : nothing
          }
          <wt-button
            variant="primary"
            data-test="preview-download"
            ?loading=${this.downloading}
            ?disabled=${number === undefined}
            @click=${() => void this.#download()}
            >${t("orders.download_pdf")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>
      <dashboard-order-reprint-dialog
        .api=${this.api}
        .row=${this.printRow}
        .mode=${this.printRow?.invoiceType === "F1" ? "invoice" : "receipt"}
        .opener=${this.#printOpener}
        .canChooseDocument=${false}
        @wt-close=${() => {
          this.printRow = null;
        }}
        @order-print-queued=${(event: CustomEvent<string>) => {
          this.printRow = null;
          this.printNotice = event.detail;
        }}
      ></dashboard-order-reprint-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-invoice-preview-dialog": InvoicePreviewDialog;
  }
}

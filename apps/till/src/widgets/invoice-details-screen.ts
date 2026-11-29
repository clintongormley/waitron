import { css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { invoiceDetailsFieldsStyles } from "./invoice-details-fields.js";
import { InvoiceDetailsHost } from "./invoice-details-host.js";
import { trackDialog } from "./track-dialog.js";
import { t } from "../i18n/t.js";

/** The full invoice's details as a full screen with Back; the same inputs and events as
 * `till-invoice-recipient-dialog`. */
@customElement("till-invoice-details-screen")
export class TillInvoiceDetailsScreen extends InvoiceDetailsHost {
  static override styles = [
    baseStyles,
    formMessageStyles,
    invoiceDetailsFieldsStyles,
    css`
      .invoice-body {
        padding: var(--wt-space-3);
        background: var(--wt-color-bg);
      }
    `,
  ];

  /** The screen Back returns to: "Pay", the table's name or "Counter". */
  @property({ attribute: false }) backLabel = "";
  /** Shown under the heading. */
  @property({ attribute: false }) billName = "";
  /** How far from the left the screen starts: the order's column on the wide till. */
  @property({ attribute: false }) panelInset = 0;

  protected readonly printerLabel = "invoice.printer_a4";

  override render() {
    const saveAction = this.saveAction();
    const heading = t("invoice.full");
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      style=${styleMap({ "--wt-dialog-inset-inline-start": `${this.panelInset}px` })}
      .open=${this.active}
      .ariaLabel=${heading}
      .beforeClose=${this.fields()?.beforeLeave}
      @wt-back=${() => void this.dialog().requestClose("navigation")}
      @wt-close=${(event: Event) => this.closed(event)}
    >
      <wt-full-screen-panel .bodyLabel=${heading}>
        <section slot="header">
          <wt-top-bar .backLabel=${this.backLabel} .subtitle=${this.billName}
            ><span slot="title">${heading}</span></wt-top-bar
          >
        </section>
        <div class="invoice-body">${this.fieldsTemplate("screen")}</div>
        <section slot="footer">
          <wt-foot-button-bar>
            ${formMessage(this.bottomMessage())}
            <wt-button
              data-invoice-save
              variant=${saveAction.variant}
              ?disabled=${saveAction.disabled}
              @click=${() => this.save()}
              >${t("invoice.save_choice")}</wt-button
            >
            ${
              this.offerSimplified
                ? html`<wt-button
                    slot="link"
                    variant="ghost"
                    data-invoice-simplified
                    @click=${() => this.chooseSimplified()}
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

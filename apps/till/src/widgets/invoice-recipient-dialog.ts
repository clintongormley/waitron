import { css, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { invoiceDetailsFieldsStyles } from "./invoice-details-fields.js";
import { InvoiceDetailsHost } from "./invoice-details-host.js";
import { trackDialog } from "./track-dialog.js";
import { t } from "../i18n/t.js";

export type { RememberedAddress } from "./invoice-details-fields.js";
export type { InvoiceRecipientDetail } from "./invoice-details-host.js";

@customElement("till-invoice-recipient-dialog")
export class TillInvoiceRecipientDialog extends InvoiceDetailsHost {
  static override styles = [
    baseStyles,
    invoiceDetailsFieldsStyles,
    css`
      wt-dialog {
        --wt-field-max-width: var(--wt-form-max-width);
      }
    `,
  ];

  protected readonly printerLabel = "invoice.delivery_a4_on";

  #cancel(): void {
    if (!this.isConnected || !this.active) return;
    void this.dialog().requestClose("cancel");
  }

  override render() {
    const saveAction = this.saveAction();
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .beforeClose=${this.fields()?.beforeLeave}
      .heading=${t("invoice.full")}
      @wt-close=${(event: Event) => this.closed(event)}
    >
      ${this.fieldsTemplate("window")}
      <wt-form-actions slot="footer" .error=${this.bottomMessage()}>
        <wt-button slot="cancel" variant="secondary" @click=${() => this.#cancel()}
          >${t("action.cancel")}</wt-button
        >
        ${
          this.offerSimplified
            ? html`<wt-button
                slot="secondary"
                variant="secondary"
                data-invoice-simplified
                @click=${() => this.chooseSimplified()}
                >${t("invoice.simplified_instead")}</wt-button
              >`
            : nothing
        }
        <wt-button
          data-invoice-save
          variant=${saveAction.variant}
          ?disabled=${saveAction.disabled}
          @click=${() => this.save()}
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

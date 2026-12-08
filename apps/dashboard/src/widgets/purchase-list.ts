import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import { currentLocale, t } from "../i18n/t.js";
import { regimeName } from "../i18n/domain.js";
import type { PurchaseInvoice } from "../api/reporting-api.js";

@customElement("dashboard-purchase-list")
export class PurchaseList extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      .card-action {
        min-width: 12ch;
      }
      .card-action.accent-primary::part(button):hover {
        border-color: var(--wt-color-primary);
        color: var(--wt-color-primary-text);
      }
      .card-action.accent-danger::part(button):hover {
        border-color: var(--wt-color-danger);
        color: var(--wt-color-danger);
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
      }
      .details {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
        min-width: 0;
      }
      .supplier {
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .controls {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) invoices: PurchaseInvoice[] = [];

  #emit(name: "edit-purchase" | "delete-purchase", id: string): void {
    this.dispatchEvent(
      new CustomEvent<{ id: string }>(name, { detail: { id }, bubbles: true, composed: true }),
    );
  }

  #onEdit(event: Event, id: string): void {
    event.stopPropagation();
    this.#emit("edit-purchase", id);
  }

  #onDelete(event: Event, id: string): void {
    event.stopPropagation();
    this.#emit("delete-purchase", id);
  }

  override render() {
    const editLabel = t("action.edit");
    const deleteLabel = t("purchase.delete");
    return html`
      <div class="list">
        ${repeat(
          this.invoices,
          (inv) => inv.id,
          (inv) => html`
            <wt-card data-test="row">
              <div class="row">
                <div class="details">
                  <span class="supplier">${inv.supplierName}</span>
                  <span class="meta">
                    <span class="number">${inv.supplierInvoiceNumber}</span>
                    <span class="received">${inv.receivedOn}</span>
                    <span class="total">${formatMoney(inv.total, currentLocale())}</span>
                    <wt-lozenge tone="neutral" wrap data-test="regime" data-regime=${inv.regime}
                      >${regimeName(inv.regime)}</wt-lozenge
                    >
                  </span>
                </div>
                <div class="controls">
                  <wt-button
                    variant="secondary"
                    class="card-action accent-primary"
                    data-test=${`edit-${inv.id}`}
                    aria-label=${`${editLabel} ${inv.supplierInvoiceNumber}`}
                    @click=${(e: Event) => this.#onEdit(e, inv.id)}
                    >${editLabel}</wt-button
                  >
                  <wt-button
                    variant="secondary"
                    class="card-action accent-danger"
                    data-test=${`delete-${inv.id}`}
                    aria-label=${`${deleteLabel} ${inv.supplierInvoiceNumber}`}
                    @click=${(e: Event) => this.#onDelete(e, inv.id)}
                    >${deleteLabel}</wt-button
                  >
                </div>
              </div>
            </wt-card>
          `,
        )}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-purchase-list": PurchaseList;
  }
}

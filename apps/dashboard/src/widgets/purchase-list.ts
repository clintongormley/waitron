import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, leftToBrowser, rowActionTail } from "@waitron/ui";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-data-table.js";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  type PhoneRowSummary,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import { phoneRowLayoutStyles } from "@waitron/ui/src/phone-row-layout.js";
import { currentLocale, t } from "../i18n/t.js";
import { regimeName } from "../i18n/domain.js";
import { purchaseAddress } from "../navigation.js";
import type { PurchaseInvoice } from "../api/reporting-api.js";

export interface EditPurchaseDetail {
  id: string;
  opener?: HTMLElement;
}

@customElement("dashboard-purchase-list")
export class PurchaseList extends LitElement {
  static override styles = [
    baseStyles,
    phoneRowLayoutStyles,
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
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;
        flex-shrink: 0;
        align-items: center;
        gap: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) invoices: PurchaseInvoice[] = [];
  @property({ type: Boolean }) narrow = false;

  #regime(inv: PurchaseInvoice) {
    return html`<wt-lozenge tone="neutral" wrap data-test="regime" data-regime=${inv.regime}
      >${regimeName(inv.regime)}</wt-lozenge
    >`;
  }

  #phoneList() {
    const columns: DataTableColumn<PurchaseInvoice>[] = [
      { key: "supplier", label: t("purchase.supplier_name"), cell: (inv) => inv.supplierName },
      {
        key: "actions",
        label: t("purchase.actions"),
        pinned: "end",
        cell: (inv) =>
          html`<wt-row-actions
            align="end"
            label=${`${t("purchase.actions")}: ${inv.supplierInvoiceNumber}`}
          >
            ${itemEditLink({
              test: `edit-${inv.id}`,
              href: purchaseAddress(inv.id),
              disabled: false,
              content: t("action.edit_dialog"),
              open: (link) => {
                const menu = link.closest("wt-row-actions")!;
                menu.hide();
                this.#edit(inv.id, menu);
              },
            })}
            ${rowActionTail(true, [
              html`<wt-button
                icon="menu-delete"
                variant="danger"
                data-test=${`delete-${inv.id}`}
                @click=${(event: Event) => this.#onDelete(event, inv.id)}
                >${t("action.delete_dialog")}</wt-button
              >`,
            ])}
          </wt-row-actions>`,
      },
    ];
    const locale = currentLocale();
    const phoneRow: PhoneRowSummary<PurchaseInvoice> = (inv) => ({
      title: inv.supplierName,
      end: formatMoney(inv.total, locale),
      detail: phoneRowJoined(
        [inv.supplierInvoiceNumber, formatAbsoluteDate(inv.receivedOn, locale), this.#regime(inv)],
        " · ",
      ),
    });
    return html`<wt-data-table
      class="phone-row-table"
      aria-label=${t("purchase.title")}
      .rows=${this.invoices}
      .columns=${columns}
      .phoneRow=${phoneRow}
      .rowKey=${(inv: PurchaseInvoice) => inv.id}
      .rowHref=${(inv: PurchaseInvoice) => purchaseAddress(inv.id)}
      .rowClick=${(inv: PurchaseInvoice, opener: HTMLElement) => this.#edit(inv.id, opener)}
      .rowClickLabel=${(inv: PurchaseInvoice) => `${t("action.edit")}: ${inv.supplierName}`}
    ></wt-data-table>`;
  }

  #edit(id: string, opener: HTMLElement): void {
    this.dispatchEvent(
      new CustomEvent<EditPurchaseDetail>("edit-purchase", {
        detail: { id, opener },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #onDelete(event: Event, id: string): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("delete-purchase", { detail: { id }, bubbles: true, composed: true }),
    );
  }

  override render() {
    if (this.narrow) return this.#phoneList();
    const editLabel = t("action.edit_dialog");
    const deleteLabel = t("action.delete_dialog");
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
                    <span class="received"
                      >${formatAbsoluteDate(inv.receivedOn, currentLocale())}</span
                    >
                    <span class="total">${formatMoney(inv.total, currentLocale())}</span>
                    ${this.#regime(inv)}
                  </span>
                </div>
                <div class="controls">
                  <wt-button
                    variant="secondary"
                    class="card-action accent-primary"
                    data-test=${`edit-${inv.id}`}
                    aria-label=${`${editLabel} ${inv.supplierInvoiceNumber}`}
                    href=${purchaseAddress(inv.id)}
                    data-own-click
                    @click=${(event: MouseEvent) => {
                      if (leftToBrowser(event)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      this.#edit(inv.id, event.currentTarget as HTMLElement);
                    }}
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

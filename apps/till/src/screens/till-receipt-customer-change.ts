import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-icon.js";
import { t } from "../i18n/t.js";
import type { CustomerChangeApi, CustomerChangeView } from "../api/customer-change-api.js";

export type CustomerChangeReadApi = Pick<CustomerChangeApi, "readCustomerChange">;

export interface CustomerChangeOpen {
  saleId: string;
  view: CustomerChangeView;
}

/** A past full invoice's Change customer, offered only where its read offers it. */
@customElement("till-receipt-customer-change")
export class TillReceiptCustomerChange extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) api?: CustomerChangeReadApi;
  @property() saleId = "";
  /** The receipt the ticket shows; a new one, even for the same sale, is read again. */
  @property({ attribute: false }) receipt?: object;
  @state() private view: CustomerChangeView | null = null;
  #reading = 0;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("saleId") || changed.has("api") || changed.has("receipt")) this.read();
  }

  read(): void {
    const reading = ++this.#reading;
    this.view = null;
    const { api, saleId } = this;
    if (api === undefined || saleId === "") return;
    api.readCustomerChange(saleId).then(
      (view) => {
        if (reading === this.#reading) this.view = view;
      },
      () => {
        if (reading === this.#reading) this.view = null;
      },
    );
  }

  #open(view: CustomerChangeView): void {
    this.dispatchEvent(
      new CustomEvent<CustomerChangeOpen>("customer-change-open", {
        detail: { saleId: this.saleId, view },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override render() {
    const view = this.view;
    if (view === null || !view.offered) return nothing;
    return html`<wt-choice-tile
      size="row"
      check-position="none"
      chevron
      data-customer-change
      .label=${t("customer_change.title")}
      .hint=${(view.waiting ?? view).customer?.legalName ?? ""}
      @click=${() => this.#open(view)}
      ><wt-icon slot="leading" name="page"></wt-icon
    ></wt-choice-tile>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-receipt-customer-change": TillReceiptCustomerChange;
  }
}

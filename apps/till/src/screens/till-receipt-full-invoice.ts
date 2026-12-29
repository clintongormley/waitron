import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-icon.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { FullInvoicePreview, FullInvoiceReissueApi } from "../api/full-invoice-reissue-api.js";

const REFUSALS = new Set([
  "sale.reissue_not_admitted",
  "fiscal.credit_not_admitted",
  "device.forbidden_action",
  // What would stop a reopened bill closing.
  "draft.taken_over",
  "bill.unsent_dishes",
  "order.payment_in_flight",
  "bill.refund_in_progress",
]);

/** What the press opens with: whether the bill is reopened, and who waits for its close. */
export type FullInvoiceOpen = { saleId: string } & Pick<FullInvoicePreview, "reopened" | "waiting">;

type Offer =
  | { kind: "make"; open: FullInvoiceOpen }
  | { kind: "show"; invoiceSaleId: string }
  | { kind: "refused"; message: string };

function offerFor(error: unknown): Offer | null {
  if (typeof error !== "object" || error === null) return null;
  const { code, reason, invoiceSaleId } = error as Record<string, unknown>;
  if (typeof code !== "string" || !REFUSALS.has(code)) return null;
  if (reason === "already_reissued" && typeof invoiceSaleId === "string")
    return { kind: "show", invoiceSaleId };
  return {
    kind: "refused",
    message: codeMessage(code, undefined, { reason }),
  };
}

/** A past receipt's Make it a full invoice, offered only once its preview answers. */
@customElement("till-receipt-full-invoice")
export class TillReceiptFullInvoice extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      p {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) api?: Pick<FullInvoiceReissueApi, "previewFullInvoice">;
  @property() saleId = "";
  /** A full invoice already known to be made from this receipt: offered whatever the preview says. */
  @property() made = "";
  @state() private offer: Offer | null = null;
  #reading = 0;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("saleId") || changed.has("api")) this.read();
  }

  read(): void {
    const reading = ++this.#reading;
    this.offer = null;
    const { api, saleId } = this;
    if (api === undefined || saleId === "") return;
    api.previewFullInvoice(saleId).then(
      ({ reopened, waiting }) => {
        if (reading === this.#reading)
          this.offer = { kind: "make", open: { saleId, reopened, waiting } };
      },
      (error: unknown) => {
        if (reading === this.#reading) this.offer = offerFor(error);
      },
    );
  }

  #send(type: "full-invoice-open" | "full-invoice-show", detail: FullInvoiceOpen): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  protected override render() {
    const offer: Offer | null =
      this.made === "" ? this.offer : { kind: "show", invoiceSaleId: this.made };
    if (offer === null) return nothing;
    switch (offer.kind) {
      case "make":
        return html`<wt-choice-tile
          size="row"
          check-position="none"
          chevron
          data-full-invoice-make
          .label=${t("full_invoice.make")}
          .hint=${offer.open.waiting?.customer.legalName ?? ""}
          @click=${() => this.#send("full-invoice-open", offer.open)}
          ><wt-icon slot="leading" name="page"></wt-icon
        ></wt-choice-tile>`;
      case "show":
        return html`<wt-choice-tile
          size="row"
          check-position="none"
          chevron
          data-full-invoice-show
          .label=${t("full_invoice.show")}
          @click=${() => this.#send("full-invoice-show", { saleId: offer.invoiceSaleId })}
          ><wt-icon slot="leading" name="page"></wt-icon
        ></wt-choice-tile>`;
      case "refused":
        return html`<p data-full-invoice-refused>${offer.message}</p>`;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-receipt-full-invoice": TillReceiptFullInvoice;
  }
}

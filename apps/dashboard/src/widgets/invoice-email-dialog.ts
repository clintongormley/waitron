import { LitElement, css, html } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  type EmailDialogRefusal,
  type WtInvoiceEmailDialog,
} from "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { DashboardApi } from "../api/client.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

@customElement("dashboard-invoice-email-dialog")
export class InvoiceEmailDialog extends LitElement {
  static override styles = css`
    :host {
      display: contents;
    }
  `;

  @property({ attribute: false }) api!: DashboardApi;
  @state() private orderId: string | null = null;
  @state() private copy = false;
  @state() private busy = false;
  @state() private refusal?: EmailDialogRefusal;
  @query("wt-invoice-email-dialog") private form!: WtInvoiceEmailDialog | null;
  #opening = 0;

  show(orderId: string, copy = false): void {
    if (this.orderId !== null) return;
    this.#opening += 1;
    this.orderId = orderId;
    this.copy = copy;
    this.refusal = undefined;
  }

  dismiss(): void {
    if (this.orderId === null) return;
    this.#opening += 1;
    this.orderId = null;
    this.busy = false;
    this.form?.dismiss();
  }

  override disconnectedCallback(): void {
    this.dismiss();
    super.disconnectedCallback();
  }

  readonly #send = async (recipient: string): Promise<void> => {
    const id = this.orderId;
    if (id === null || this.busy) return;
    const opening = this.#opening;
    this.busy = true;
    this.refusal = undefined;
    try {
      await this.api.requestOrderEmailDelivery(id, recipient, crypto.randomUUID());
      if (opening !== this.#opening) return;
      this.dispatchEvent(
        new CustomEvent("invoice-email-requested", {
          detail: { id },
          bubbles: true,
          composed: true,
        }),
      );
      this.dismiss();
    } catch (error) {
      if (opening !== this.#opening) return;
      this.busy = false;
      const params = (error as { params?: { field?: unknown } } | undefined)?.params;
      const code = codeOf(error);
      this.refusal =
        code === "management.request_invalid" && params?.field === "recipient"
          ? { recipient: true }
          : { message: codeMessage(code), clearOnEdit: true };
    }
  };

  override render() {
    return html`<wt-invoice-email-dialog
      .open=${live(this.orderId !== null)}
      .busy=${this.busy}
      .labels=${{
        heading: t(this.copy ? "orders.email_copy" : "orders.email"),
        address: t("orders.email.address"),
        invalid: t("receipts.invalid_email"),
        fixFields: t("form.fix_fields"),
        send: t("orders.email.send"),
        cancel: t("action.cancel"),
      }}
      .refusal=${this.refusal}
      .send=${this.#send}
      @wt-invoice-email-cancel=${(event: Event) => {
        event.stopPropagation();
        this.dismiss();
      }}
    ></wt-invoice-email-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-invoice-email-dialog": InvoiceEmailDialog;
  }
}

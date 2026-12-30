import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { decimal, formatMoney } from "@waitron/shared";
import { baseStyles, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { currentLocale, t } from "../i18n/t.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import { documentDue } from "../state/close-paid-bill.js";
import { BillRefundDelivery, type RefundReceiptOffer } from "./bill-refund-delivery.js";
import { renderPayInvoiceLine, type PayInvoice } from "./pay-invoice-line.js";
import { quietPay, quietPayStyles } from "./quiet-pay.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import { footLine } from "./recovery-refusal.js";
import { trackDialog } from "./track-dialog.js";

export interface CloseBillStep {
  billName: string;
  /** What is still to pay, or with `overpaid` what was paid over the total. */
  amount: string;
  overpaid: boolean;
  /** The box is answering this page's Close. */
  busy: boolean;
  /** What closing files is being read, or the customer changed. */
  waiting: boolean;
  refusal?: string | undefined;
  /** Null while it is read, and while closing files nothing. */
  offer: RefundReceiptOffer | null;
  invoice: PayInvoice | null;
  invoiceOffered: boolean;
  readOnly: boolean;
  /** Closes the bill, emailing to `recipient` unless it is blank. */
  send(recipient: string): void;
  cancel(): void;
  onChange(): void;
  onReceipt(): void;
}

/** The page Close opens on a reopened bill that has changed: Pay's page without its ways to pay. */
@customElement("till-close-bill-dialog")
export class TillCloseBillDialog extends LitElement {
  static override styles = [
    baseStyles,
    dockedPayPanelStyles,
    quietPayStyles,
    css`
      till-pay-invoice-line .receipt-way {
        margin-block-start: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) step!: CloseBillStep;
  @property({ attribute: false }) tableName = "";
  @property({ attribute: false }) panelInset = 0;

  readonly #delivery = new BillRefundDelivery(
    this,
    () => this.receiptOffer?.extra ?? null,
    () => {},
    true,
  );
  #document?: string;

  get receiptOffer(): RefundReceiptOffer | null {
    return this.step.offer;
  }

  get busy(): boolean {
    return this.step.busy;
  }

  /** Hands focus to the first of the customer's choices. */
  async focusInvoice(): Promise<void> {
    await this.updateComplete;
    const line = this.shadowRoot!.querySelector("till-pay-invoice-line");
    await line?.updateComplete;
    line?.focus();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const { offer, invoice } = this.step;
    if (!changed.has("step") || offer === null) return;
    const { correctionDue } = offer;
    const document = [documentDue(correctionDue), correctionDue.emailedTo, invoice?.name].join();
    if (this.#document !== undefined && this.#document !== document) this.#delivery.clear();
    this.#document = document;
  }

  #close(): void {
    if (this.busy || this.step.waiting || !this.#delivery.valid()) return;
    const choice = this.#delivery.choice;
    this.step.send(typeof choice === "object" && choice.medium === "email" ? choice.recipient : "");
  }

  override render() {
    const { step } = this;
    const { invoice, waiting } = step;
    const off = this.busy || waiting;
    const docked = this.panelInset > 0;
    const delivery = this.#delivery.render();
    const line = renderPayInvoiceLine(
      step.invoiceOffered,
      false,
      invoice,
      null,
      step.readOnly,
      invoice === null ? nothing : delivery,
      off,
    );
    return html`<wt-dialog
      ${trackDialog()}
      open
      full-screen
      .panelInset=${this.panelInset}
      ?data-pay-docked=${docked}
      .ariaLabel=${t("bill_pay.close")}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) step.cancel();
      }}
      @pay-choose-invoice=${() => off || step.onChange()}
      @pay-receipt-instead=${() => off || step.onReceipt()}
    >
      ${quietPay({
        title: t("bill_pay.close"),
        subtitle: step.billName,
        back: this.tableName || t("action.back"),
        wrapBack: false,
        close: () =>
          void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation"),
        amountLabel: t(step.overpaid ? "bill_pay.overpaid" : "bill_pay.outstanding"),
        amount: formatMoney(decimal(step.amount), currentLocale()),
        body: html`${invoice === null ? delivery : nothing}${line}`,
        actions: html`<wt-foot-button-bar>
          ${footLine(step.refusal ?? "")}
          <wt-button
            data-close-bill
            variant="primary"
            .loading=${this.busy}
            .disabled=${off || this.#delivery.blocked}
            @click=${() => this.#close()}
            ${ignoreEarlyPress()}
            >${t("bill_pay.close")}</wt-button
          >
        </wt-foot-button-bar>`,
      })}
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-close-bill-dialog": TillCloseBillDialog;
  }
}

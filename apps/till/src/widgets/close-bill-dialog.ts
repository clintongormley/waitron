import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { decimal, formatMoney } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  type DraftScope,
  type LeaveReason,
  type WtButton,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import type { InvoiceIdentity } from "../api/floor-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import { documentDue } from "../state/close-paid-bill.js";
import {
  BillRefundDelivery,
  type RefundDeliveryDraft,
  type RefundReceiptOffer,
} from "./bill-refund-delivery.js";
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
  /** Whom the full invoice names; null for a receipt. An address typed for one never goes to another. */
  customer: InvoiceIdentity | null;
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
    () => this.#scope?.changed(),
    true,
  );
  #document?: string;
  #onInvoice = false;
  #scope?: DraftScope<RefundDeliveryDraft>;
  #beforeClose?: (reason: LeaveReason) => Promise<boolean>;

  get receiptOffer(): RefundReceiptOffer | null {
    return this.step.offer;
  }

  get busy(): boolean {
    return this.step.busy;
  }

  /** Hands focus to the first of the customer's choices, or to Close where there is none, unless
   * staff have moved it to another control. */
  async focusInvoice(): Promise<void> {
    await this.updateComplete;
    const at = this.shadowRoot!.activeElement;
    if (at && !at.matches("wt-dialog, till-pay-invoice-line")) return;
    const target =
      this.shadowRoot!.querySelector("till-pay-invoice-line") ??
      this.shadowRoot!.querySelector<WtButton>("[data-close-bill]");
    await target?.updateComplete;
    target?.focus();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const { coordinator, scope } = draftScopeFor<RefundDeliveryDraft>(this, {
      id: this,
      current: () => this.#delivery.draft,
      snapshot: (draft) => ({ ...draft }),
      equal: (a, b) => this.#delivery.typed(a) === this.#delivery.typed(b),
      restore: (draft) => {
        this.#delivery.clear();
        this.#delivery.draft = draft;
        this.requestUpdate();
      },
    });
    this.#scope = scope;
    scope.commit({});
    this.#beforeClose =
      coordinator &&
      (async (reason) =>
        (await coordinator.request({ scopes: [scope.id], reason, proceed() {} })) === "proceeded");
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = this.#beforeClose = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    this.#onInvoice = !!this.shadowRoot?.activeElement?.matches("till-pay-invoice-line");
    const { offer, customer } = this.step;
    if (!changed.has("step") || offer === null) return;
    const { correctionDue } = offer;
    const document = JSON.stringify([
      documentDue(correctionDue),
      correctionDue.emailedTo,
      customer,
    ]);
    if (this.#document !== undefined && this.#document !== document) {
      this.#delivery.clear();
      this.#scope?.changed();
    }
    this.#document = document;
  }

  override updated(): void {
    if (this.#onInvoice && !this.shadowRoot!.querySelector("till-pay-invoice-line"))
      void this.focusInvoice();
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
      invoice !== null || step.invoiceOffered,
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
      .beforeClose=${this.#beforeClose}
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
        amount:
          Number(step.amount) === 0
            ? undefined
            : formatMoney(decimal(step.amount), currentLocale()),
        body: html`${invoice === null ? delivery : nothing}${line}`,
        actions: html`<wt-foot-button-bar>
          ${footLine(step.refusal ?? "")}
          <wt-button
            data-close-bill
            variant="primary"
            .loading=${this.busy}
            .disabled=${off || this.#delivery.blocked}
            @click=${() => this.#close()}
            ${ignoreEarlyPress(line === nothing)}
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

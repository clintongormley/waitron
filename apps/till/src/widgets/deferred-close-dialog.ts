import { ref } from "lit/directives/ref.js";
import { revealDeliveryAddress } from "./pay-delivery.js";
import { renderDeviceSheet, type PayDeviceSheetInputs } from "./pay-device-sheet.js";
import { isValidEmail } from "@waitron/shared";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { state } from "lit/decorators.js";
import { helpAnchorStyles, helpBadge } from "./help-badge.js";
import { LitElement, css, html, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import { baseStyles, MediaQueryController, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "./chooser-styles.js";
import { renderPayInvoiceLine } from "./pay-invoice-line.js";
import { trackDialog } from "./track-dialog.js";
import { currentLocale, t } from "../i18n/t.js";
import { ignoreEarlyPress } from "./reason-steps.js";

/** What the window shows of the bill it closes. */
export interface DeferredCloseBill {
  label: string;
  total: string;
  /** The full invoice's customer; null for a simplified invoice. */
  customer: { legalName: string; taxId: string } | null;
  /** The bill already has an invoice number, so closing issues none. */
  issued: boolean;
}

/**
 * Asks before a whole bill is closed as a deferred payment. It only asks: `deferred-close-confirm`
 * and `deferred-close-cancel` go to the app, which answers with {@link busy} and {@link refusal}.
 * The app cancels a `deferred-close-confirm` only when it refuses at once for unsent dishes, before
 * going busy, so the next one goes; any later answer re-arms Confirm through `busy` or `refusal`.
 */
@customElement("till-deferred-close-dialog")
export class TillDeferredCloseDialog extends LitElement {
  static override styles = [
    baseStyles,
    helpAnchorStyles,
    css`
      wt-dialog::part(heading-row) {
        width: 100%;
        align-items: center;
        justify-content: space-between;
        padding-inline-end: 0;
      }

      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
      }

      p {
        margin: 0;
      }

      .summary {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: 0;
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }

      .delivery {
        display: grid;
        gap: var(--wt-space-2);
      }

      till-pay-invoice-line {
        margin-block-start: calc(-1 * var(--wt-space-3));
      }

      .unavailable {
        color: var(--wt-color-text-muted);
      }

      .summary dt {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .summary dd {
        margin: 0;
        overflow-wrap: anywhere;
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .body {
          gap: var(--wt-space-2);
        }

        .summary {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto auto;
          align-items: baseline;
          padding-block: var(--wt-space-2);
        }
      }

      .total {
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);

  @property({ attribute: false }) devices?: PayDeviceSheetInputs;
  @property({ attribute: false }) panelInset = 0;

  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) bill: DeferredCloseBill | null = null;
  @property({ type: Boolean }) busy = false;
  /** Why the last close was refused, shown above the buttons; empty for none. */
  @property() refusal = "";

  /** A confirm has been sent and not yet answered: the app's `busy` may not have arrived yet. */
  #sent = false;
  @property({ attribute: false }) deliveryState?: "reading" | "unavailable";
  @property({ attribute: false }) offer?: { mayPrint: boolean; saved?: string };
  @state() private address?: string;
  @state() private email?: boolean;
  @state() private invalid = false;

  get deliveryEmail() {
    if (!this.offer) return undefined;
    return !this.offer.mayPrint || (this.email ?? this.offer.saved !== undefined)
      ? (this.address ?? this.offer.saved ?? "").trim()
      : undefined;
  }

  #choice() {
    if (this.deliveryState === "unavailable")
      return html`<div class="unavailable">${t("payment.receipt_no_way")}</div>`;
    if (!this.offer) return "";
    const full = !!this.bill?.customer;
    return html`<div
      class="delivery"
      ?inert=${this.busy}
      ${ref(this.deliveryEmail === undefined ? undefined : revealDeliveryAddress)}
    >
      ${deliveryChoice({
        labels: {
          sendHeading: t(full ? "invoice.send_heading" : "document.receipt"),
          sendPrint: t(full ? "payment.print_invoice" : "action.print_receipt"),
          sendEmail: t(full ? "payment.email_invoice" : "payment.email_receipt"),
          email: t(full ? "payment.invoice_address" : "payment.receipt_address"),
        },
        medium: this.deliveryEmail === undefined ? "print" : "email",
        showWays: this.offer.mayPrint,
        emailOptional: !this.offer.mayPrint,
        email: this.address ?? this.offer.saved ?? "",
        emailError: this.invalid ? t("invoice.email_invalid") : "",
        onWay: ({ detail }) => {
          this.email = detail.value === "email";
          this.invalid = false;
        },
        onEmail: ({ detail }) => {
          this.address = detail.value;
          this.invalid &&= this.#invalidEmail;
        },
      })}
    </div>`;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const answered = changed.has("busy") && !this.busy && changed.get("busy") === true;
    if (answered || changed.has("refusal") || (changed.has("open") && this.open))
      this.#sent = false;
  }

  /** False when a listener cancelled the event. */
  #emit(type: string, cancelable = false): boolean {
    return this.dispatchEvent(
      new CustomEvent(type, { detail: {}, bubbles: true, composed: true, cancelable }),
    );
  }

  get #invalidEmail() {
    const email = this.deliveryEmail;
    return email !== undefined && (email !== "" || !!this.offer?.mayPrint) && !isValidEmail(email);
  }

  #confirm(): void {
    if (
      !this.open ||
      this.busy ||
      this.deliveryState === "reading" ||
      this.#sent ||
      this.bill === null
    )
      return;
    if (this.#invalidEmail) {
      this.invalid = true;
      const row = this.renderRoot.querySelector(".delivery")!;
      row.querySelector("wt-input")?.focus();
      revealDeliveryAddress(row);
      return;
    }
    this.#sent = true;
    if (!this.#emit("deferred-close-confirm", true)) this.#sent = false;
  }

  #close(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || this.busy) return;
    this.#emit("deferred-close-cancel");
  }

  #requestClose(): void {
    if (this.busy) return;
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation");
  }

  override render() {
    const bill = this.bill;
    return html`<wt-dialog
      ${trackDialog()}
      .panelInset=${this.panelInset}
      .open=${this.open && bill !== null}
      .heading=${t("deferred_close.title")}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => this.#close(event)}
    >
      ${this.devices ? html`<div slot="help">${renderDeviceSheet(this, this.devices, this.busy)}</div>` : ""}
      <div class="body">
        ${
          bill === null
            ? ""
            : html`<dl class="summary" data-deferred-close-summary>
                <dt>${t("deferred_close.bill")}</dt>
                <dd>${bill.label}</dd>
                <dt>${t("label.total")}</dt>
                <dd class="total" data-deferred-close-total>
                  ${formatMoney(bill.total, currentLocale())}
                </dd>
              </dl>`
        }
        <p class="help-anchor">
          <span data-deferred-close-sentence>${t("deferred_close.final")}</span>${helpBadge(
            "help.deferred_close",
            t("deferred_close.title"),
            {
              guide: "table-service.deferred-payment",
            },
          )}
        </p>
        ${
          bill?.customer
            ? renderPayInvoiceLine(
                false,
                false,
                { name: bill.customer.legalName, delivery: null, receiptAllowed: false },
                null,
                true,
              )
            : ""
        }
        ${this.#choice()}
      </div>
      <wt-form-actions slot="footer" ?stacked=${this.#phone.matches} .error=${this.refusal}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-deferred-close-cancel
          .disabled=${this.busy}
          @click=${() => this.#requestClose()}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          variant="primary"
          data-deferred-close-confirm
          ${ignoreEarlyPress()}
          .loading=${this.busy}
          .disabled=${this.busy || this.deliveryState === "reading" || this.invalid}
          @click=${() => this.#confirm()}
        >
          ${t(bill?.issued === true ? "deferred_close.close" : bill?.customer ? "deferred_close.issue_and_close" : "deferred_close.issue_receipt")}
        </wt-button>
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-deferred-close-dialog": TillDeferredCloseDialog;
  }
}

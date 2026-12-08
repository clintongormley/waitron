import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { literal } from "lit/static-html.js";
import { sameCustomer } from "@waitron/country-packs";
import { baseStyles } from "@waitron/ui";
import type { WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./invoice-details-fields.js";
import {
  detailsAction,
  invoiceDetailsFieldsStyles,
  type InvoiceRecipient,
  type TillInvoiceDetailsFields,
} from "./invoice-details-fields.js";
import { invoiceFormMessage } from "./invoice-form-layout.js";
import { trackDialog } from "./track-dialog.js";
import { ChangeRow, changeRowStyles } from "./change-row.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { chosenDelivery, correctiveLine, withCorrective } from "./corrective-choice.js";
import type { CorrectiveMemory } from "./corrective-choice.js";
import type { Draft } from "./give-back-draft.js";
import type { GiveBackPreview } from "../api/give-back-types.js";

const RECIPIENT_KEYS = [
  "taxId",
  "legalName",
  "address",
  "countryCode",
  "identifierType",
  "identifierCountryCode",
] as const satisfies readonly (keyof InvoiceRecipient)[];

const sameDetails = (a: InvoiceRecipient, b: InvoiceRecipient) =>
  RECIPIENT_KEYS.every((key) => (a[key] ?? null) === (b[key] ?? null));

/** What a press sends for `request` beside its preview's `answer`: the corrective's way, and,
 * while the preview offers a customer fix, the customer as staff corrected them with the fix they
 * started from, unless they read as the invoice already names them. */
export function pressedRequest<T extends object>(
  request: T,
  answer: GiveBackPreview,
  draft: Draft,
): T & { customer?: InvoiceRecipient; customerShown?: InvoiceRecipient } {
  const pressed = withCorrective(request, answer.corrective, draft.corrective);
  const { customer } = draft;
  const shown = answer.customerFix;
  if (customer === null || shown === undefined || sameDetails(customer, shown)) return pressed;
  return { ...pressed, customer, customerShown: shown };
}

/** The customer fix the give-back form's previews last offered, which a corrected customer
 * started from. */
export class OfferedCustomerFix {
  #offered?: InvoiceRecipient;

  /** `draft` once `shown` arrives. A corrected customer stays while a preview offers no fix, so the
   * Customer line shows it again when the fix is offered again; another fix drops it. */
  kept(draft: Draft, shown: { answer: GiveBackPreview } | { refusal: unknown }): Draft {
    const fix = "answer" in shown ? shown.answer.customerFix : undefined;
    if (fix === undefined) return draft;
    const from = this.#offered;
    this.#offered = fix;
    return draft.customer !== null && (from === undefined || !sameDetails(from, fix))
      ? { ...draft, customer: null }
      : draft;
  }
}

/** The give-back form's corrective block: where the corrective goes, then the Customer line. */
export function correctiveBlock(
  answer: GiveBackPreview | null,
  draft: Draft,
  memory: CorrectiveMemory,
  error: string,
  set: (change: Partial<Draft>) => void,
) {
  return html`${correctiveLine(answer?.corrective, draft.corrective, memory, error, (delivery) =>
    set({ corrective: chosenDelivery(answer?.corrective, delivery) ?? null }),
  )}
  ${correctiveCustomerLine(answer?.customerFix, draft.customer, (customer) => set({ customer }))}`;
}

/** The give-back form's Customer line, when the give-back may correct the invoice's customer. */
function correctiveCustomerLine(
  fix: InvoiceRecipient | undefined,
  corrected: InvoiceRecipient | null,
  onCorrect: (customer: InvoiceRecipient) => void,
) {
  if (fix === undefined) return nothing;
  return html`<till-corrective-customer
    .invoiceCustomer=${fix}
    .customer=${corrected ?? fix}
    @corrective-customer=${(event: CustomEvent<{ customer: InvoiceRecipient }>) => {
      event.stopPropagation();
      onCorrect(event.detail.customer);
    }}
  ></till-corrective-customer>`;
}

/** The customer's name with Change, which opens the customer's fields. Sends
 * `corrective-customer` with the customer as staff corrected them. */
@customElement("till-corrective-customer")
export class TillCorrectiveCustomer extends LitElement {
  static override styles = [baseStyles, changeRowStyles];
  /** The customer the invoice names. */
  @property({ attribute: false }) invoiceCustomer!: InvoiceRecipient;
  /** The customer as the press would name them. */
  @property({ attribute: false }) customer!: InvoiceRecipient;
  readonly #line = new ChangeRow(this, {
    text: literal`data-corrective-customer`,
    change: literal`data-corrective-customer-change`,
  });

  override render() {
    return this.#line.render(
      fill(t("give_back.corrective_customer"), { name: this.customer.legalName }),
      () =>
        html`<till-corrective-customer-sheet
          .invoiceCustomer=${this.invoiceCustomer}
          .customer=${this.customer}
          @customer-sheet-done=${(event: CustomEvent<{ customer: InvoiceRecipient }>) => {
            event.stopPropagation();
            void this.#line.close();
            this.dispatchEvent(
              new CustomEvent("corrective-customer", {
                detail: event.detail,
                bubbles: true,
                composed: true,
              }),
            );
          }}
          @customer-sheet-cancel=${(event: Event) => {
            event.stopPropagation();
            void this.#line.close();
          }}
        ></till-corrective-customer-sheet>`,
      { button: t("give_back.corrective_change") },
    );
  }
}

/** The customer's fields, as Change customer draws them. Done refuses another tax number on its
 * field; otherwise it sends `customer-sheet-done` with the customer. Closing sends
 * `customer-sheet-cancel`. */
@customElement("till-corrective-customer-sheet")
export class TillCorrectiveCustomerSheet extends LitElement {
  static override styles = [
    baseStyles,
    invoiceDetailsFieldsStyles,
    css`
      .fields {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
    `,
  ];
  @property({ attribute: false }) invoiceCustomer!: InvoiceRecipient;
  @property({ attribute: false }) customer!: InvoiceRecipient;
  @state() private refusal = "";
  @state() private active = true;

  #fields(): TillInvoiceDetailsFields | null {
    return this.shadowRoot?.querySelector("till-invoice-details-fields") ?? null;
  }
  readonly #doneButton = () => this.shadowRoot?.querySelector<HTMLElement>("[data-customer-done]");

  #done(): void {
    const fields = this.#fields();
    if (!this.active || fields === null || !fields.changed) return;
    const details = fields.check();
    this.requestUpdate();
    if (details === undefined) return;
    if (!sameCustomer(this.invoiceCustomer, details.recipient)) {
      this.refusal = codeMessage("sale.customer_different");
      return;
    }
    this.active = false;
    fields.close();
    this.dispatchEvent(
      new CustomEvent("customer-sheet-done", {
        detail: { customer: details.recipient },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.active) return;
    this.active = false;
    this.#fields()?.close();
    this.dispatchEvent(new CustomEvent("customer-sheet-cancel", { bubbles: true, composed: true }));
  }
  override render() {
    const action = detailsAction(this.#fields());
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .heading=${t("give_back.customer_heading")}
      .beforeClose=${this.#fields()?.beforeLeave}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <div class="fields">
        <till-invoice-details-fields
          .recipient=${this.customer}
          .refusal=${this.refusal}
          .refusalField=${"taxId"}
          .submitButton=${this.#doneButton}
          @invoice-details-change=${(event: Event) => {
            event.stopPropagation();
            this.requestUpdate();
          }}
          @invoice-details-edit=${(event: Event) => {
            event.stopPropagation();
            this.refusal = "";
          }}
          @keydown=${(event: KeyboardEvent) => {
            // The give-back form around the sheet presses Give back on Enter.
            if (event.key === "Enter") event.stopPropagation();
          }}
        ></till-invoice-details-fields>
        <wt-form-actions
          .error=${invoiceFormMessage(this.#fields(), action.failed, this.refusal, "taxId")}
        >
          <wt-button
            slot="cancel"
            variant="secondary"
            data-customer-cancel
            @click=${() =>
              void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel")}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-customer-done
            variant=${action.variant}
            ?disabled=${action.disabled}
            @click=${() => this.#done()}
            >${t("give_back.done")}</wt-button
          >
        </wt-form-actions>
      </div>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-corrective-customer": TillCorrectiveCustomer;
    "till-corrective-customer-sheet": TillCorrectiveCustomerSheet;
  }
}

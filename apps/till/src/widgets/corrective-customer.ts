import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { sameCustomer } from "@waitron/country-packs";
import { baseStyles, saveActionState } from "@waitron/ui";
import type { WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./invoice-details-fields.js";
import type { InvoiceRecipient, TillInvoiceDetailsFields } from "./invoice-details-fields.js";
import { trackDialog } from "./track-dialog.js";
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

/** What a press sends for `request` beside its preview's `answer`: the corrective's way, and the
 * customer as staff corrected them, unless they read as the invoice already names them. */
export function pressedRequest<T extends object>(
  request: T,
  answer: GiveBackPreview,
  draft: Draft,
): T & { customer?: InvoiceRecipient } {
  const pressed = withCorrective(request, answer.corrective, draft.corrective);
  const { customer } = draft;
  if (
    customer === null ||
    (answer.customerFix !== undefined && sameDetails(customer, answer.customerFix))
  )
    return pressed;
  return { ...pressed, customer };
}

/** `draft` without a corrected customer once a preview offers no fix. */
export const keptCustomer = (
  draft: Draft,
  shown: { answer: GiveBackPreview } | { refusal: unknown },
): Draft =>
  "answer" in shown && shown.answer.customerFix === undefined && draft.customer !== null
    ? { ...draft, customer: null }
    : draft;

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
export function correctiveCustomerLine(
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
  static override styles = [
    baseStyles,
    css`
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-3);
      }
      p {
        flex: 1 1 0;
        min-width: 0;
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ];
  /** The customer the invoice names. */
  @property({ attribute: false }) invoiceCustomer!: InvoiceRecipient;
  /** The customer as the press would name them. */
  @property({ attribute: false }) customer!: InvoiceRecipient;
  @state() private open = false;

  async #close(): Promise<void> {
    this.open = false;
    await this.updateComplete;
    this.shadowRoot!.querySelector<HTMLElement>("[data-corrective-customer-change]")?.focus();
  }
  override render() {
    return html`<p data-corrective-customer>
        ${fill(t("give_back.corrective_customer"), { name: this.customer.legalName })}
      </p>
      <wt-button
        variant="secondary"
        data-corrective-customer-change
        @click=${() => (this.open = true)}
        >${t("give_back.corrective_change")}</wt-button
      >
      ${
        this.open
          ? html`<till-corrective-customer-sheet
              .invoiceCustomer=${this.invoiceCustomer}
              .customer=${this.customer}
              @customer-sheet-done=${(event: CustomEvent<{ customer: InvoiceRecipient }>) => {
                event.stopPropagation();
                void this.#close();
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
                void this.#close();
              }}
            ></till-corrective-customer-sheet>`
          : nothing
      }`;
  }
}

/** The customer's fields, as Change customer draws them. Done refuses another tax number on its
 * field; otherwise it sends `customer-sheet-done` with the customer. Closing sends
 * `customer-sheet-cancel`. */
@customElement("till-corrective-customer-sheet")
export class TillCorrectiveCustomerSheet extends LitElement {
  static override styles = [
    baseStyles,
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
    const fields = this.#fields();
    const failed = fields?.failed === true;
    const action = saveActionState(fields === null ? undefined : { isDirty: () => fields.changed });
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .heading=${t("give_back.customer_heading")}
      .beforeClose=${fields?.beforeLeave}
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
        <wt-form-actions .error=${failed || this.refusal !== "" ? t("form.fix_fields") : ""}>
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
            ?disabled=${action.unchanged || failed}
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

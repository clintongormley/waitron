import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { isValidEmail } from "@waitron/shared";
import { baseStyles } from "../base-styles.js";
import { draftScopeFor, saveActionState } from "../leave-controller.js";
import type { DraftScope, LeaveReason } from "@waitron/ui-core/unsaved-changes";
import { FormFeedback } from "../form-feedback.js";
import { submitOnEnter } from "../submit-on-enter.js";
import "./wt-button.js";
import "./wt-dialog.js";
import "./wt-form-actions.js";
import "./wt-input.js";
import type { WtButton } from "./wt-button.js";
import type { WtDialog } from "./wt-dialog.js";
import type { WtInput } from "./wt-input.js";

export interface InvoiceEmailLabels {
  heading: string;
  address: string;
  note?: string;
  invalid: string;
  fixFields: string;
  send: string;
  cancel: string;
}

export interface EmailDialogRefusal {
  recipient?: boolean;
  message?: string;
  clearOnEdit?: boolean;
}

@customElement("wt-invoice-email-dialog")
export class WtInvoiceEmailDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      wt-input {
        display: block;
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
      p {
        max-width: var(--wt-form-max-width);
        margin: var(--wt-space-2) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      wt-dialog {
        --wt-field-max-width: var(--wt-form-max-width);
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) labels!: InvoiceEmailLabels;
  @property({ attribute: false }) refusal?: EmailDialogRefusal;
  @property({ attribute: false }) send?: (recipient: string) => void;

  @state() private value = "";
  @query("wt-dialog") private dialog!: WtDialog;
  @query("wt-input") private field!: WtInput | null;
  @query("[data-email-send]") private sendButton!: WtButton;
  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<string>;
  #beforeClose?: (reason: LeaveReason) => Promise<boolean>;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#disposeScope();
    super.disconnectedCallback();
  }

  dismiss(): void {
    this.open = false;
    this.#disposeScope();
    this.value = "";
    this.#feedback.reset();
  }

  #disposeScope(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#beforeClose = undefined;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.#feedback.newRefusal();
    if (!this.open) {
      if (this.#scope) this.dismiss();
      return;
    }
    if (!this.isConnected || this.#scope) return;
    const { coordinator, scope } = draftScopeFor<string>(this, {
      id: {},
      current: () => this.value.trim(),
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.value = value;
        this.#feedback.reset();
        this.#feedback.dismiss("refusal");
      },
    });
    this.#scope = scope;
    scope.commit("");
    if (coordinator) {
      this.#beforeClose = async (reason) =>
        (await coordinator.request({ scopes: [scope.id], reason, proceed() {} })) === "proceeded";
    }
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) {
      void this.dialog.updateComplete.then(() => {
        if (this.isConnected && this.open) this.field?.focus();
      });
    }
    if (changed.has("refusal") && this.open && this.refusal?.recipient && !this.busy)
      void this.#feedback.focus(this.renderRoot);
  }

  #change(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || this.busy) return;
    this.value = event.detail.value;
    this.#scope?.changed();
    if (this.refusal?.recipient || this.refusal?.clearOnEdit) this.#feedback.dismiss("refusal");
  }

  #submit(): void {
    if (!this.isConnected || !this.open || this.busy || saveActionState(this.#scope).unchanged)
      return;
    this.#feedback.press("refusal");
    const recipient = this.value.trim();
    if (!isValidEmail(recipient)) {
      void this.#feedback.focus(this.renderRoot);
      return;
    }
    this.send?.(recipient);
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.open) return;
    this.dismiss();
    this.dispatchEvent(
      new CustomEvent("wt-invoice-email-cancel", { detail: {}, bubbles: true, composed: true }),
    );
  }

  override render() {
    const labels = this.labels;
    const invalid = this.#feedback.attempted && !isValidEmail(this.value);
    const refusal = this.#feedback.shows("refusal") ? this.refusal : undefined;
    const fieldError = invalid || refusal?.recipient ? labels.invalid : "";
    const bottom = this.#feedback.message(
      { recipient: fieldError, delivery: invalid ? undefined : refusal?.message },
      new Set(fieldError ? ["recipient"] : []),
      labels.fixFields,
    );
    const action = saveActionState(this.#scope);
    return html`<wt-dialog
      data-test="invoice-email-dialog"
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.#beforeClose}
      .heading=${labels.heading}
      @wt-close=${this.#closed}
    >
      ${
        this.open
          ? html`<wt-input
                name="email"
                type="email"
                required
                autocomplete="off"
                .label=${labels.address}
                .value=${live(this.value)}
                .error=${fieldError}
                ?disabled=${this.busy}
                @wt-change=${this.#change}
                @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.sendButton)}
              ></wt-input>
              ${labels.note ? html`<p>${labels.note}</p>` : nothing}`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-email-cancel
          ?disabled=${this.busy}
          @click=${() => void this.dialog.requestClose("cancel")}
          >${labels.cancel}</wt-button
        >
        <wt-button
          data-email-send
          variant=${action.variant}
          ?loading=${this.busy}
          ?disabled=${action.unchanged || this.busy || invalid}
          @click=${this.#submit}
          >${labels.send}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-invoice-email-dialog": WtInvoiceEmailDialog;
  }
}

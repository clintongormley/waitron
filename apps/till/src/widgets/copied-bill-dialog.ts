import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import { OLD_INVOICE_NUMBER_MAX } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { CopiedBillAnswer } from "../api/order-types.js";
import { clockTime, fill, t } from "../i18n/t.js";
import {
  orderSheetPlacement,
  type OrderSheetInsets,
} from "../screens/table-action-panel-placement.js";
import { orderPreview, orderPreviewStyles } from "./order-preview.js";
import type { BillRow } from "../api/find-bill-types.js";
import { trackDialog } from "./track-dialog.js";

export interface CopiedBill {
  collection?: Pick<NonNullable<BillRow["copiedCollection"]>, "items" | "payBy"> & {
    timeZone: string;
  };
  label: string;
  info?: string;
  counter?: true;
  invoiceNumber?: string;
  /** The box refuses ending a reopened bill as paid on the old box, so that choice is not shown. */
  reopened?: true;
  /** Set where it asks whether the money was already refunded: before Refund, or after Keep as tip. */
  refund?: "refund" | "tip";
  /** What the box said to the last answer sent, shown just above the buttons. */
  refusal?: string;
  /** Where the last answer sent left the sheet: its step, the number typed, and what the box said
   * of that number, shown under the field. */
  step?: "question" | "number";
  number?: string;
  numberError?: string;
}

/** The answer, and the number field's text once its step has opened. */
export interface CopiedBillReply {
  answer: CopiedBillAnswer;
  number?: string;
}

/**
 * Asks whether a bill from the copy this box started from was paid on the old box, over `host`.
 * Resolves with the answer, or null for Back to the bill, any other close and `signal`'s abort,
 * and takes the sheet away.
 */
export function askIfPaid(
  host: HTMLElement,
  bill: CopiedBill,
  signal?: AbortSignal,
  readInsets?: () => OrderSheetInsets | undefined,
): Promise<CopiedBillReply | null> {
  const sheet = document.createElement("till-copied-bill-dialog");
  sheet.bill = bill;
  const place = () => {
    sheet.orderSheetInsets = readInsets?.();
  };
  return new Promise((resolve) => {
    let answered = false;
    const done = async (reply: CopiedBillReply | null) => {
      if (answered) return;
      answered = true;
      signal?.removeEventListener("abort", aborted);
      host.removeEventListener("order-pane-resized", place);
      const surface = sheet.shadowRoot?.querySelector("wt-step-sheet");
      const gone = surface?.shadowRoot?.querySelector("wt-dialog")?.slideAway();
      if (surface) {
        surface.open = false;
        await surface.updateComplete;
      }
      if (gone) {
        sheet.inert = true;
        resolve(reply);
        await gone;
      }
      sheet.remove();
      resolve(reply);
    };
    const aborted = () => void done(null);
    if (signal?.aborted) return aborted();
    signal?.addEventListener("abort", aborted, { once: true });
    if (readInsets) {
      host.addEventListener("order-pane-resized", place);
      place();
    }
    sheet.addEventListener(
      "copied-bill-answer",
      (event) => {
        event.stopPropagation();
        void done((event as CustomEvent<CopiedBillReply | null>).detail);
      },
      { once: true },
    );
    (host.shadowRoot ?? host).append(sheet);
  });
}

const NORMAL = {
  paid: "copied_bill.normal",
  refund: "copied_bill.go_to_refund",
  tip: "copied_bill.not_refunded",
} as const;

@customElement("till-copied-bill-dialog")
export class TillCopiedBillDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    orderPreviewStyles,
    css`
      .order-preview {
        flex: none;
        margin-bottom: var(--wt-space-2);
      }
      .order-info {
        display: grid;
        gap: var(--wt-space-2);
        padding: 0 var(--wt-space-4) var(--wt-space-2);
      }
      [data-copied-normal] {
        text-wrap: balance;
      }
      .order-preview > ul {
        padding: 0;
      }
      wt-step-sheet::part(rows) {
        gap: var(--wt-space-2);
      }
      wt-step-sheet {
        --copied-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      }
      h2 {
        margin: 0;
        padding: var(--wt-space-3) var(--wt-space-4) var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      p {
        margin: 0 0 var(--wt-space-3);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
        line-height: 1.45;
      }
      wt-input {
        margin-block-end: var(--wt-space-3);
      }
      :is(p, wt-input):has(+ .form-message) {
        margin-block-end: var(--wt-space-2);
      }
      .form-message {
        --wt-form-message-margin: 0 0 var(--wt-space-1);
      }
      .action {
        --wt-tap-min: var(--copied-action-height);
        --wt-action-font-size: var(--wt-form-actions-button-font-size);
      }
      [data-copied-back] {
        align-self: center;
        margin-block-start: var(--wt-space-2);
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-font-size: var(--wt-font-size-md);
      }
    `,
  ];

  @property({ attribute: false }) bill!: CopiedBill;
  @property({ attribute: false }) orderSheetInsets?: OrderSheetInsets;

  @state() private step: "question" | "number" = "question";
  @state() private number = "";
  @state() private numberError = "";

  #answered = false;
  #numberFilled = false;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.hasUpdated || !changed.has("bill")) return;
    this.step = this.bill.step ?? "question";
    this.numberError = this.bill.numberError ?? "";
    if (this.bill.number === undefined) return;
    this.number = this.bill.number;
    this.#numberFilled = true;
  }

  #answer(answer: CopiedBillAnswer | null): void {
    if (this.#answered) return;
    this.#answered = true;
    const detail: CopiedBillReply | null =
      answer && (this.#numberFilled ? { answer, number: this.number } : { answer });
    this.dispatchEvent(
      new CustomEvent("copied-bill-answer", { detail, bubbles: true, composed: true }),
    );
  }

  async #toNumber(): Promise<void> {
    if (!this.#numberFilled) {
      this.number = this.bill.invoiceNumber ?? "";
      this.#numberFilled = true;
    }
    this.step = "number";
    await this.updateComplete;
    if (!this.bill.collection) this.renderRoot.querySelector<HTMLElement>("wt-input")!.focus();
  }

  async #toQuestion(): Promise<void> {
    this.step = "question";
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("[data-copied-paid]")!.focus();
  }

  #closePaid(): void {
    const typed = this.number.trim();
    if (typed !== "" && typed.length <= OLD_INVOICE_NUMBER_MAX)
      this.#answer({ answer: "paid_on_old_box", oldInvoiceNumber: typed });
  }

  #question() {
    const copy = this.bill.collection;
    const until = copy?.payBy ? Date.parse(copy.payBy) : 0;
    const normal = !copy
      ? t(NORMAL[this.bill.refund ?? "paid"])
      : copy.payBy === null
        ? t("copied_bill.unpaid")
        : until > Date.now()
          ? fill(t("copied_bill.until"), { time: clockTime(until, copy.timeZone) })
          : t("copied_bill.ends");
    return html`<p data-copied-body>
        ${t(this.bill.refund ? "copied_bill.refund_body" : copy ? "copied_bill.sumup" : "copied_bill.body")}
      </p>
      ${formMessage(this.bill.refusal ?? "")}
      <wt-button
        class="action"
        data-copied-normal
        variant="primary"
        @click=${() => this.#answer({ answer: "normal" })}
        >${normal}</wt-button
      >
      ${
        this.bill.reopened
          ? nothing
          : html`<wt-button
              class="action"
              data-copied-paid
              variant="secondary"
              @click=${() => void this.#toNumber()}
              >${t(this.bill.collection ? "copied_bill.collection_paid" : "copied_bill.paid")}</wt-button
            >`
      }
      <wt-button data-copied-back variant="ghost" @click=${() => this.#answer(null)}
        >${t(this.bill.collection ? "action.back" : "copied_bill.back")}</wt-button
      >`;
  }

  #numberStep() {
    const typed = this.number.trim();
    const ready = typed !== "" && typed.length <= OLD_INVOICE_NUMBER_MAX;
    return html`${
        this.bill.collection
          ? html`<div class="order-preview">${orderPreview(this.bill.collection.items)}</div>`
          : nothing
      }
      <p data-copied-body>${t("copied_bill.number_body")}</p>
      <wt-input
        name="oldInvoiceNumber"
        autocomplete="off"
        .label=${t("copied_bill.number_label")}
        .maxlength=${OLD_INVOICE_NUMBER_MAX}
        .error=${this.numberError}
        .value=${live(this.number)}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.number = event.detail.value;
          this.numberError = "";
        }}
        @keydown=${(event: KeyboardEvent) =>
          submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-copied-close]"))}
      ></wt-input>
      ${formMessage(this.bill.refusal ?? "")}
      <wt-button
        class="action"
        data-copied-close
        variant=${ready ? "primary" : "secondary"}
        ?disabled=${!ready}
        @click=${() => this.#closePaid()}
        >${t(this.bill.collection ? "copied_bill.collection_close" : "copied_bill.close")}</wt-button
      >
      <wt-button
        class="action"
        data-copied-unknown
        variant="secondary"
        @click=${() => this.#answer({ answer: "paid_on_old_box", oldInvoiceNumber: null })}
        >${t("copied_bill.unknown")}</wt-button
      >
      <wt-button data-copied-back variant="ghost" @click=${() => void this.#toQuestion()}
        >${t("action.back")}</wt-button
      >`;
  }

  override render() {
    const paid = this.bill.counter ? "copied_bill.counter" : "copied_bill.heading";
    const question = this.bill.refund ? "copied_bill.refund_heading" : paid;
    const heading = this.bill.collection
      ? t(this.step === "question" ? "copied_bill.guest" : "copied_bill.collection_paid")
      : t(this.step === "number" ? "copied_bill.paid" : question);
    const name = this.bill.label === "" ? heading : `${heading} — ${this.bill.label}`;
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      ?focus-sheet=${this.step === "question" || !!this.bill.collection}
      open
      aria-label=${name}
      style=${styleMap(this.orderSheetInsets ? orderSheetPlacement(this.orderSheetInsets) : {})}
      @wt-step-sheet-dismiss=${(event: Event) => {
        event.stopPropagation();
        this.#answer(null);
      }}
    >
      <h2 slot="heading" data-copied-heading>${heading}</h2>
      ${this.bill.collection || this.bill.info ? html`<div slot="heading" class="order-info">${this.bill.info ?? this.bill.label}${this.bill.collection && this.step === "number" ? html`<strong>${t("copied_bill.no_ticket")}</strong>` : nothing}</div>` : nothing}
      ${this.step === "question" ? this.#question() : this.#numberStep()}
    </wt-step-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-copied-bill-dialog": TillCopiedBillDialog;
  }
}

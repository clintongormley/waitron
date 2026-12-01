import { css, html, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { OLD_INVOICE_NUMBER_MAX } from "@waitron/shared";
import { formMessage, formMessageStyles, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import type { CopiedBillAnswer } from "../api/order-types.js";
import { t } from "../i18n/t.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import { BottomSheet } from "./bottom-sheet.js";

export interface CopiedBill {
  label: string;
  invoiceNumber?: string;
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
    const done = (reply: CopiedBillReply | null) => {
      signal?.removeEventListener("abort", aborted);
      host.removeEventListener("order-pane-resized", place);
      sheet.remove();
      resolve(reply);
    };
    const aborted = () => done(null);
    if (signal?.aborted) return done(null);
    signal?.addEventListener("abort", aborted, { once: true });
    if (readInsets) {
      host.addEventListener("order-pane-resized", place);
      place();
    }
    sheet.addEventListener(
      "copied-bill-answer",
      (event) => {
        event.stopPropagation();
        done((event as CustomEvent<CopiedBillReply | null>).detail);
      },
      { once: true },
    );
    (host.shadowRoot ?? host).append(sheet);
  });
}

/** The "Has this table paid?" sheet, rising from the bottom over the bill it is about. */
@customElement("till-copied-bill-dialog")
export class TillCopiedBillDialog extends BottomSheet {
  static override styles = [
    ...BottomSheet.styles,
    formMessageStyles,
    css`
      section {
        gap: var(--wt-space-2);
        --copied-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      }
      h2 {
        margin: 0;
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
      .action {
        --wt-tap-min: var(--copied-action-height);
        --wt-action-font-size: var(--wt-font-size-lg);
      }
      [data-copied-back] {
        justify-self: center;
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

  protected sheetClosed(): void {
    this.#answer(null);
  }

  async #toNumber(): Promise<void> {
    if (!this.#numberFilled) {
      this.number = this.bill.invoiceNumber ?? "";
      this.#numberFilled = true;
    }
    this.step = "number";
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("wt-input")!.focus();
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
    return html`<p data-copied-body>${t("copied_bill.body")}</p>
      ${formMessage(this.bill.refusal ?? "")}
      <wt-button
        class="action"
        data-copied-normal
        variant="primary"
        @click=${() => this.#answer({ answer: "normal" })}
        >${t("copied_bill.normal")}</wt-button
      >
      <wt-button
        class="action"
        data-copied-paid
        variant="secondary"
        @click=${() => void this.#toNumber()}
        >${t("copied_bill.paid")}</wt-button
      >
      <wt-button data-copied-back variant="ghost" @click=${() => this.closeSheet("cancel")}
        >${t("copied_bill.back")}</wt-button
      >`;
  }

  #numberStep() {
    const typed = this.number.trim();
    const ready = typed !== "" && typed.length <= OLD_INVOICE_NUMBER_MAX;
    return html`<p data-copied-body>${t("copied_bill.number_body")}</p>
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
        >${t("copied_bill.close")}</wt-button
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
    const heading = t(this.step === "question" ? "copied_bill.heading" : "copied_bill.paid");
    const name = this.bill.label === "" ? heading : `${heading} — ${this.bill.label}`;
    return this.frame(
      name,
      html`<h2 data-copied-heading>${heading}</h2>`,
      this.step === "question" ? this.#question() : this.#numberStep(),
      this.orderSheetInsets,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-copied-bill-dialog": TillCopiedBillDialog;
  }
}

import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { baseStyles, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-input.js";
import { t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";

export interface CopiedBill {
  label: string;
  invoiceNumber?: string;
  /** What the box said to the last answer sent, shown above the choices. */
  refusal?: string;
  /** Where the last answer sent left the sheet: its step, the number typed, and what the box said
   * of that number, shown under the field. */
  step?: "question" | "number";
  number?: string;
  numberError?: string;
}

export type CopiedBillAnswer =
  { answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null };

/** The answer, and the number field's text once its step has opened. */
export interface CopiedBillReply {
  answer: CopiedBillAnswer;
  number?: string;
}

/** The answer route's `OLD_INVOICE_NUMBER_MAX` (apps/server/src/copied-bill-answer.ts). */
const OLD_INVOICE_NUMBER_MAX = 60;

/** How far a press from the top of the sheet must travel down before it closes the sheet. */
const SWIPE_CLOSE_PX = 60;

/**
 * Asks whether a bill from the copy this box started from was paid on the old box, over `host`.
 * Resolves with the answer, or null for Back to the bill, any other close and `signal`'s abort,
 * and takes the sheet away.
 */
export function askIfPaid(
  host: HTMLElement,
  bill: CopiedBill,
  signal?: AbortSignal,
): Promise<CopiedBillReply | null> {
  const sheet = document.createElement("till-copied-bill-dialog");
  sheet.bill = bill;
  return new Promise((resolve) => {
    const done = (reply: CopiedBillReply | null) => {
      signal?.removeEventListener("abort", aborted);
      sheet.remove();
      resolve(reply);
    };
    const aborted = () => done(null);
    if (signal?.aborted) return done(null);
    signal?.addEventListener("abort", aborted, { once: true });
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
export class TillCopiedBillDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      wt-dialog {
        --wt-dialog-surface: transparent;
      }
      wt-dialog::part(body) {
        display: grid;
        grid-template-rows: minmax(0, 1fr);
        place-items: end center;
      }
      wt-full-screen-panel {
        inline-size: 100%;
        block-size: auto;
        max-block-size: 100%;
        background: var(--wt-color-surface);
        box-shadow: var(--wt-shadow-2);
      }
      @media (min-width: 800px) {
        wt-full-screen-panel {
          max-inline-size: var(--wt-dialog-max-width);
        }
      }
      section {
        display: grid;
        gap: var(--wt-space-2);
        padding: 0 var(--wt-space-4) var(--wt-space-5);
        --copied-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      }
      /* The browser would take a drag here as a scroll and cancel the swipe down that closes. */
      wt-full-screen-panel::part(handle),
      .top {
        touch-action: none;
      }
      .top {
        padding-block-start: var(--wt-space-3);
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      p {
        margin: 0 0 var(--wt-space-3);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
        line-height: 1.45;
      }
      .refusal {
        color: var(--wt-color-danger);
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

  #press?: { pointerId: number; y: number; on: "dimmed" | "top" | "sheet" };

  #close(reason: "cancel" | "backdrop"): void {
    void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose(reason);
  }

  #inSheet(event: Event): boolean {
    return event.composedPath().includes(this.renderRoot.querySelector("wt-full-screen-panel")!);
  }

  #pressed(event: PointerEvent): void {
    if (!event.isPrimary) {
      this.#press = undefined;
      return;
    }
    const path = event.composedPath();
    const top = path.some((node) => node instanceof Element && node.matches("[part=handle], .top"));
    this.#press = {
      pointerId: event.pointerId,
      y: event.clientY,
      on: !this.#inSheet(event) ? "dimmed" : top ? "top" : "sheet",
    };
  }

  #released(event: PointerEvent): void {
    const press = this.#press;
    if (press?.on !== "top" || press.pointerId !== event.pointerId) return;
    this.#press = undefined;
    if (event.clientY - press.y >= SWIPE_CLOSE_PX) this.#close("cancel");
  }

  // As in the Check the discount sheet: the dimmed bill above the sheet is inside the full-screen
  // dialog, not its backdrop, so a tap there is caught here, and only when the press started there.
  #clicked(event: MouseEvent): void {
    const press = this.#press;
    this.#press = undefined;
    if (press?.on === "dimmed" && !this.#inSheet(event)) this.#close("backdrop");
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
    if (typed !== "") this.#answer({ answer: "paid_on_old_box", oldInvoiceNumber: typed });
  }

  #question() {
    return html`<p data-copied-body>${t("copied_bill.body")}</p>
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
      <wt-button data-copied-back variant="ghost" @click=${() => this.#close("cancel")}
        >${t("copied_bill.back")}</wt-button
      >`;
  }

  #numberStep() {
    const ready = this.number.trim() !== "" && this.numberError === "";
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
    return html`<wt-dialog
      ${trackDialog()}
      open
      full-screen
      aria-label=${name}
      @pointerdown=${(event: PointerEvent) => this.#pressed(event)}
      @pointerup=${(event: PointerEvent) => this.#released(event)}
      @pointercancel=${() => (this.#press = undefined)}
      @click=${(event: MouseEvent) => this.#clicked(event)}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#answer(null);
      }}
    >
      <wt-full-screen-panel rising body-label=${name}>
        <section>
          <div class="top"><h2 data-copied-heading>${heading}</h2></div>
          ${
            this.bill.refusal === undefined
              ? nothing
              : html`<p class="refusal" role="alert">${this.bill.refusal}</p>`
          }
          ${this.step === "question" ? this.#question() : this.#numberStep()}
        </section>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-copied-bill-dialog": TillCopiedBillDialog;
  }
}

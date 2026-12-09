import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import type { AdjustTarget, AdjustmentChoice } from "../state/adjust-target.js";
import { factLines, refusalStep, type RefusalStep } from "../state/discount-answers.js";
import type { DiscountPreviewDetail } from "./discount-sheet.js";
import { voidReasons } from "./reason-picker.js";
import { fewWordsStep, fewWordsStyles, reasonStep } from "./reason-steps.js";

type Step = "reasons" | "few-words" | "stop";

/**
 * Cancel… for an extra, as a step sheet: the reasons, and a few words where the reason needs them.
 * A tap on a reason, or the few words' button, sends `adjust-preview` marked `oneTap`; where the
 * host's `stop` says the cancel would close the bill, its danger button sends `adjust-confirm`.
 * A dismiss sends `adjust-close`.
 */
@customElement("till-extra-cancel-sheet")
export class TillExtraCancelSheet extends LitElement {
  static override styles = [
    baseStyles,
    fewWordsStyles,
    css`
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      [data-cancel-fact] {
        color: var(--wt-color-text-muted);
      }
      .go {
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) 0;
      }
      .go wt-button {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) target: AdjustTarget | null = null;
  /** The venue's reasons; the sheet offers those that cancel. */
  @property({ attribute: false }) reasons: AdjustmentReason[] = [];
  /** The box's answer to the last `adjust-preview`. */
  @property({ attribute: false }) preview: AdjustmentPreview | null = null;
  /** The host's word that the previewed cancel would close the bill, so it waits for a second tap. */
  @property({ type: Boolean }) stop = false;
  /** What the bill has already taken. */
  @property({ attribute: false }) received: string | null | undefined = undefined;
  /** The code of the last request's refusal. */
  @property() refusal: string | null = null;
  /** While a preview, the apply or a PIN is out. */
  @property({ type: Boolean }) busy = false;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) anchor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) floor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) clear: Element | null = null;

  @state() private step: Step = "reasons";
  @state() private reason: AdjustmentReason | null = null;
  @state() private note = "";
  @state() private shownRefusal = "";
  @state() private shownRefusalStep: RefusalStep = null;
  #asked: AdjustmentChoice | null = null;

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("target")) {
      this.step = "reasons";
      this.reason = null;
      this.note = "";
      this.shownRefusal = "";
      this.#asked = null;
    }
    if (
      changed.has("reasons") &&
      this.reason !== null &&
      !voidReasons(this.reasons).some((reason) => reason.id === this.reason!.id)
    ) {
      this.step = "reasons";
      this.reason = null;
    }
    if (changed.has("refusal") && this.refusal !== null && this.target !== null) {
      const { step, message } = refusalStep(this.refusal, {
        target: this.target,
        reason: this.reason ?? undefined,
        oneTap: true,
      });
      this.shownRefusal = message;
      this.shownRefusalStep = step;
      if (step === "reasons") this.step = "reasons";
      else if (step === "few_words" && this.reason !== null) this.step = "few-words";
    }
    if (
      (changed.has("preview") || changed.has("stop")) &&
      this.stop &&
      this.preview !== null &&
      this.#asked !== null
    )
      this.step = "stop";
  }

  #emit(name: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  #ask(reason: AdjustmentReason, note: string | null): void {
    this.reason = reason;
    this.#asked = { action: "cancel", reasonId: reason.id, note };
    this.shownRefusal = "";
    const detail: DiscountPreviewDetail = { ...this.#asked, oneTap: true };
    this.#emit("adjust-preview", detail);
  }
  #pick(reason: AdjustmentReason | null): void {
    if (this.busy || reason === null) return;
    if (!reason.noteRequired) {
      this.#ask(reason, null);
      return;
    }
    this.reason = reason;
    this.note = "";
    this.shownRefusal = "";
    this.step = "few-words";
  }
  #confirm(): void {
    if (this.busy || this.#asked === null) return;
    this.shownRefusal = "";
    this.#emit("adjust-confirm", this.#asked);
  }
  #back(): void {
    if (this.busy) return;
    this.shownRefusal = "";
    this.step = this.step === "stop" && this.reason!.noteRequired ? "few-words" : "reasons";
  }

  #heading(): string {
    return this.step === "few-words" ? t("cancel.few_words") : this.#cancelWords();
  }
  #cancelWords(): string {
    return fill(t("cancel.heading"), { dish: this.target!.name });
  }
  #lead(): string {
    const target = this.target!;
    if (target.started === true) return t("table.cancel_started");
    return t(target.kitchenTold === true ? "table.cancel_extra_told" : "table.cancel_sent");
  }

  #stopStep() {
    const facts = factLines(this.#asked!, this.preview!, this.received);
    return html`${facts.map((line) => html`<p data-sheet-message data-cancel-fact>${line}</p>`)}
      <div class="go" data-sheet-keep>
        <wt-button
          data-cancel-confirm
          variant="danger"
          size="lg"
          .loading=${this.busy}
          @click=${() => this.#confirm()}
          >${this.#cancelWords()}</wt-button
        >
      </div>`;
  }

  override render() {
    if (this.target === null) return nothing;
    const step = this.step;
    const noteRefused = step === "few-words" && this.shownRefusalStep === "few_words";
    return html`<wt-step-sheet
      open
      .anchor=${this.anchor}
      .floor=${this.floor}
      .clear=${this.clear}
      heading=${this.#heading()}
      back-label=${
        step === "reasons"
          ? ""
          : fill(t("discount.reason_back"), { reason: this.reason!.name, dish: this.target.name })
      }
      ?busy=${this.busy}
      message=${noteRefused ? "" : this.shownRefusal}
      message-tone="danger"
      @wt-step-sheet-back=${(event: Event) => {
        event.stopPropagation();
        this.#back();
      }}
      @wt-step-sheet-dismiss=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.#emit("adjust-close");
      }}
      >${
        step === "reasons"
          ? html`<p data-sheet-message data-cancel-lead>${this.#lead()}</p>
              ${reasonStep({
                reasons: voidReasons(this.reasons),
                loading: false,
                need: "required",
                sending:
                  this.busy && this.reason !== null && this.#asked?.reasonId === this.reason.id
                    ? { reasonId: this.reason.id }
                    : null,
                pick: (reason) => this.#pick(reason),
                retry: () => {},
              })}`
          : step === "few-words"
            ? fewWordsStep({
                note: this.note,
                confirm: this.#cancelWords(),
                busy: this.busy,
                error: noteRefused ? this.shownRefusal : "",
                input: (note) => {
                  if (this.busy) return;
                  this.note = note;
                  this.shownRefusal = "";
                },
                send: (note) => this.#ask(this.reason!, note),
              })
            : this.#stopStep()
      }</wt-step-sheet
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-extra-cancel-sheet": TillExtraCancelSheet;
  }
}

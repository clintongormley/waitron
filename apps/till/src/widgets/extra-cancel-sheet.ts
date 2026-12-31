import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { literal } from "lit/static-html.js";
import { formMessage, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { WtStepSheetDismissReason } from "@waitron/ui";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import type { AdjustTarget, AdjustmentChoice } from "../state/adjust-target.js";
import {
  approvalOrRetry,
  approvalStepStyles,
  ApprovalPlacement,
  leaveApproval,
  type ApprovalAsked,
} from "./approval-step.js";
import { cancelStopLines, refusalStep, type RefusalStep } from "../state/discount-answers.js";
import type { DiscountPreviewDetail } from "./discount-sheet.js";
import { voidReasons } from "./reason-picker.js";
import { firstReadNoticeStyles } from "./first-read-notice.js";
import { fewWordsStep, fewWordsStyles, goStep, goStyles, reasonStep } from "./reason-steps.js";

type Step = "reasons" | "few-words" | "stop";

/**
 * Cancel… for an extra, as a step sheet: the reasons, and a few words where the reason needs them.
 * A tap on a reason, or the few words' button, sends `adjust-preview` marked `oneTap`; once the
 * host sets `stop` with the preview, the sheet's danger button sends `adjust-confirm`.
 * A dismiss sends `adjust-close`.
 */
@customElement("till-extra-cancel-sheet")
export class TillExtraCancelSheet extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    fewWordsStyles,
    goStyles,
    approvalStepStyles,
    css`
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property({ attribute: false }) target: AdjustTarget | null = null;
  /** The venue's reasons; the sheet offers those that cancel. */
  @property({ attribute: false }) reasons: AdjustmentReason[] = [];
  /** The box's answer to the last `adjust-preview`. */
  @property({ attribute: false }) preview: AdjustmentPreview | null = null;
  /** The host's word that the previewed cancel waits for the danger button. */
  @property({ type: Boolean }) stop = false;
  /** What the bill has already taken. */
  @property({ attribute: false }) received: string | null | undefined = undefined;
  @property({ attribute: false }) retryPreview?: (() => Promise<void>) | undefined;
  /** The code of the last request's refusal. */
  @property() refusal: string | null = null;
  /** The label of the bill the refusal names, when that is not the one being adjusted. */
  @property({ attribute: false }) refusalBill: string | undefined = undefined;
  /** While a preview, the apply or a PIN is out. */
  @property({ type: Boolean }) busy = false;
  /** Someone else's PIN, asked in place of the step, which stays as it was for when it goes. */
  @property({ attribute: false }) approval: ApprovalAsked | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) anchor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) floor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) clear: Element | null = null;

  @state() private step: Step = "reasons";
  @state() private reason: AdjustmentReason | null = null;
  @state() private note = "";
  @state() private noteAttempted = false;
  @state() private shownRefusal = "";
  @state() private shownRefusalStep: RefusalStep = null;
  readonly #placement = new ApprovalPlacement(this, () => this.approval !== null);
  #asked: AdjustmentChoice | null = null;

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("target")) {
      this.step = "reasons";
      this.reason = null;
      this.note = "";
      this.noteAttempted = false;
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
        bill: this.refusalBill,
      });
      this.shownRefusal = message;
      this.shownRefusalStep = step;
      if (step === "reasons") this.step = "reasons";
      else if (step === "few_words" && this.reason !== null) this.step = "few-words";
    }
    if (changed.has("preview") && this.stop && this.preview !== null && this.#asked !== null)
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
    this.noteAttempted = false;
    this.shownRefusal = "";
    this.step = "few-words";
  }
  #confirm(): void {
    if (this.busy || this.#asked === null) return;
    this.shownRefusal = "";
    this.#emit("adjust-confirm", this.#asked);
  }
  #back(): void {
    if (this.busy || this.approval !== null) return;
    this.shownRefusal = "";
    if (this.retryPreview) this.#emit("preview-back");
    this.retryPreview = undefined;
    this.step = this.step === "stop" && this.reason!.noteRequired ? "few-words" : "reasons";
  }

  #dismiss(reason: WtStepSheetDismissReason): void {
    if (this.busy) return;
    if (this.approval === null) this.#emit("adjust-close");
    else leaveApproval(this.renderRoot, reason, () => this.#emit("adjust-close"));
  }

  #heading(): string {
    if (this.approval !== null) return t("override.title");
    if (this.step === "stop") return "";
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
    return goStep({
      refusal: this.shownRefusal,
      facts: cancelStopLines(this.#asked!, this.preview!, this.received),
      mark: literal`data-cancel-fact`,
      button: html`<wt-button
        data-cancel-confirm
        variant="danger"
        size="lg"
        .loading=${this.busy}
        @click=${() => this.#confirm()}
        >${this.#cancelWords()}</wt-button
      >`,
    });
  }

  override render() {
    if (this.target === null) return nothing;
    const step = this.step;
    const approval = this.approval;
    const noteRefused = step === "few-words" && this.shownRefusalStep === "few_words";
    const what =
      approval === null || this.reason === null
        ? ""
        : `${this.#cancelWords()} · ${this.reason.name}`;
    const alternate = approvalOrRetry(approval, what, this.busy, this.retryPreview);
    return html`<wt-step-sheet
      open
      .anchor=${this.#placement.anchor(this.anchor)}
      .floor=${this.floor}
      .clear=${this.clear}
      heading=${this.#heading()}
      name-detail=${what}
      aria-label=${approval === null && step === "stop" ? this.#cancelWords() : nothing}
      back-label=${
        approval !== null || step === "reasons"
          ? ""
          : fill(t("discount.reason_back"), { reason: this.reason!.name, dish: this.target.name })
      }
      ?busy=${this.busy}
      @wt-step-sheet-back=${(event: Event) => {
        event.stopPropagation();
        this.#back();
      }}
      @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: WtStepSheetDismissReason }>) => {
        event.stopPropagation();
        this.#dismiss(event.detail.reason);
      }}
      >${
        alternate
          ? alternate
          : step === "reasons"
            ? html`<p data-sheet-message class="fact" data-cancel-lead>${this.#lead()}</p>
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
                  refusal: noteRefused ? "" : this.shownRefusal,
                  attempted: this.noteAttempted,
                  missing: () => {
                    this.noteAttempted = true;
                  },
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
      }${approval === null && step === "reasons" ? formMessage(this.shownRefusal) : nothing}</wt-step-sheet
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-extra-cancel-sheet": TillExtraCancelSheet;
  }
}

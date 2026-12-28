import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import type { FailedReadView } from "../state/first-read.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNoticeStyles } from "./first-read-notice.js";
import { formMessage, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-count-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { WtStepSheetDismissReason } from "@waitron/ui";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { CancelBelowPaidView } from "../state/cancel-below-paid.js";
import {
  cancelAnswers,
  cancelCanRefund,
  cancelQuantityValue,
  cancelRemaining,
  consentKey,
  type CancelAnswer,
  type CancelAnswerFacts,
  type CancelItemChoice,
} from "../state/cancel-answers.js";
import {
  approvalStep,
  approvalStepStyles,
  ApprovalPlacement,
  leaveApproval,
  type ApprovalAsked,
} from "./approval-step.js";
import { cancelBelowPaid, cancelBelowPaidStyles } from "./cancel-below-paid.js";
import { dishQuantityText, quantityText, trimQuantity, type DishUnit } from "./dish-format.js";
import { voidReasons } from "./reason-picker.js";
import {
  fewWordsStep,
  fewWordsStyles,
  goStyles,
  reasonStep,
  reasonStepHeading,
} from "./reason-steps.js";
import { sentChangeQuestion } from "./sent-change-step.js";

type Step =
  | { kind: "answers" }
  | { kind: "reasons"; answer: CancelAnswer }
  | { kind: "few-words"; answer: CancelAnswer; reason: AdjustmentReason };

/** The row the box is answering for: an answer by its place, a reason (`null` for No reason), or
 * the few words' confirm. */
type Tapped =
  | { kind: "answer"; index: number }
  | { kind: "reason"; reasonId: string | null }
  | { kind: "few-words" };

/** Every property `willUpdate`'s key reads: the key is rebuilt only when one of them changed. */
const KEYED = ["lineId", "preparationStarted", "lineIds", "wholeLine", "consent"] as const;

/** Cancel… for one sent dish, as a step sheet: how many, "Has the kitchen started it?" where a paid
 * dish has to be asked first, the answers, then the reason where the answer takes one. One tap on an
 * answer that takes no reason, on a reason or on No reason sends `cancel-item-choice`. */
@customElement("till-cancel-sheet")
export class TillCancelSheet extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    cancelBelowPaidStyles,
    fewWordsStyles,
    goStyles,
    approvalStepStyles,
    css`
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .read-list-shapes {
        border: 0;
        border-radius: 0;
        background: transparent;
      }
      .below-paid {
        padding: var(--wt-space-2) var(--wt-menu-row-padding-start);
      }
      /* Under an answer's line, as far as a question sits above its own. */
      :is(wt-answer-row, [role="group"]) + [data-sheet-message] {
        padding-block-start: var(--wt-space-3);
      }
    `,
  ];
  @property({ attribute: false }) selected?: import("../screens/cancel-selected.js").SelectedCancel;
  @property() name = "";
  @property() lineId = "";
  /** Every portion line of the row the till shows as one, `lineId` among them; absent on a single
   * line. */
  @property({ attribute: false }) lineIds: string[] | undefined = undefined;
  @property({ type: Boolean }) wholeLine = false;
  @property({ attribute: false }) unit?: DishUnit;
  @property({ attribute: false }) consent: CancellationRead | null = null;
  @property({ type: Boolean }) refundAvailable = false;
  @property({ type: Boolean }) refundAtTill = false;
  @property({ attribute: false }) reasons: AdjustmentReason[] | null = null;
  @property({ attribute: false }) reasonsFailure?: FailedReadView;
  @property({ type: Boolean }) reasonsLoading = false;
  @property({ type: Boolean }) busy = false;
  @property() refusal = "";
  @property({ attribute: false }) refusalField: "quantity" | "reason" | "note" | "payment" | null =
    null;
  /** The cancel would leave the bill below what was paid, while a discount it lists still stands. */
  @property({ attribute: false }) belowPaid: CancelBelowPaidView | null = null;
  @property({ type: Boolean }) counter = false;
  /** Staff already said, on the till, that the kitchen has started the dish. */
  @property({ type: Boolean }) preparationStarted = false;
  /** Someone else's PIN, asked in place of the step, which stays as it was for when it goes. */
  @property({ attribute: false }) approval: ApprovalAsked | null = null;
  /** What Back is named for, on the answers; no Back there without it. */
  @property({ attribute: "back-label" }) backLabel = "";
  /** The control whose menu sheet this sheet continues, as `wt-step-sheet`'s. */
  @property({ attribute: false }) anchor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) floor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) clear: Element | null = null;
  readonly #reasonRead = new FirstListRead(
    this,
    () =>
      this.step.kind === "reasons" &&
      this.reasonsLoading &&
      !this.reasonsFailure &&
      this.reasons === null,
    { locale: currentLocale },
  );
  @state() private step: Step = { kind: "answers" };
  @state() private paymentBlocked = false;
  @state() private quantity = "";
  @state() private started: boolean | null = null;
  @state() private note = "";
  @state() private noteAttempted = false;
  @state() private sending = false;
  @state() private tapped: Tapped | null = null;
  @state() private shownRefusal = "";
  @state() private shownRefusalField: TillCancelSheet["refusalField"] = null;
  readonly #placement = new ApprovalPlacement(this, () => this.approval !== null);
  #key?: string;
  /** `tapped` names only the row; this keeps the answer and reason a refusal of the note steps back to. */
  #sent?: { answer: CancelAnswer; reason?: AdjustmentReason };

  #busy(): boolean {
    return this.busy || this.sending;
  }
  #facts(): CancelAnswerFacts {
    return {
      lineId: this.lineId,
      lineIds: this.lineIds,
      wholeLine: this.wholeLine,
      consent: this.consent,
      refundAvailable: this.refundAvailable,
      preparationStarted: this.preparationStarted,
    };
  }
  #answers() {
    return (
      this.selected?.answers ??
      cancelAnswers(this.#facts(), {
        quantity: this.quantity,
        preparationStarted: this.started,
      })
    );
  }
  #paid(): boolean {
    return this.consent?.context.billStatus === "settled";
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) {
      if (this.refusalField === "payment" && this.refusal) {
        this.paymentBlocked = true;
        this.step = { kind: "answers" };
      }
      this.shownRefusal = this.refusal;
      this.shownRefusalField = this.refusalField;
      this.sending = false;
      // A reason sent without a note that the box now says needs one.
      const sent = this.#sent;
      if (
        this.refusalField === "note" &&
        sent?.reason !== undefined &&
        this.step.kind === "reasons"
      )
        this.step = { kind: "few-words", answer: sent.answer, reason: sent.reason };
    }
    // The host's busy can come and go within one redraw, so the approval's arrival or end is what
    // ends the send.
    if ((changed.has("busy") && !this.busy) || changed.has("approval")) this.sending = false;
    if (!this.#busy()) this.tapped = null;
    if (changed.has("selected")) this.paymentBlocked = false;
    if (this.#key !== undefined && !KEYED.some((name) => changed.has(name))) return;
    const key = JSON.stringify([
      this.lineId,
      this.preparationStarted,
      this.lineIds ?? null,
      this.wholeLine,
      consentKey(this.consent),
    ]);
    if (key !== this.#key) {
      this.#key = key;
      this.paymentBlocked = false;
      const remaining = cancelRemaining(this.#facts());
      // One tap sends with no Undo, so counted dishes start at one portion.
      this.quantity = this.wholeLine
        ? remaining
        : Number(remaining) >= 1
          ? "1"
          : trimQuantity(remaining);
      this.started = this.preparationStarted ? true : null;
      this.step = { kind: "answers" };
      this.note = "";
      this.noteAttempted = false;
      this.sending = false;
      this.tapped = null;
    }
  }

  #emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { detail: {}, bubbles: true, composed: true }));
  }
  #requestReasons(): void {
    if (this.reasons === null && !this.reasonsLoading) this.#emit("cancel-item-reasons");
  }
  #send(row: Tapped, answer: CancelAnswer, reason?: AdjustmentReason, note?: string): void {
    if (this.#busy()) return;
    this.sending = true;
    this.tapped = row;
    this.#sent = { answer, ...(reason === undefined ? {} : { reason }) };
    this.#clearRefusal();
    this.dispatchEvent(
      new CustomEvent<CancelItemChoice>("cancel-item-choice", {
        detail: {
          ...answer.choice,
          consent: structuredClone(this.consent!),
          ...(reason === undefined ? {} : { reasonId: reason.id }),
          ...(note === undefined ? {} : { note }),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #pickAnswer(answer: CancelAnswer, index: number): void {
    if (this.#busy()) return;
    if (answer.reason === "none") {
      this.#send({ kind: "answer", index }, answer);
      return;
    }
    this.step = { kind: "reasons", answer };
    this.#requestReasons();
  }
  #pickReason(answer: CancelAnswer, reason: AdjustmentReason | null): void {
    if (this.#busy()) return;
    if (reason === null) this.#send({ kind: "reason", reasonId: null }, answer);
    else if (reason.noteRequired) {
      this.note = "";
      this.noteAttempted = false;
      this.step = { kind: "few-words", answer, reason };
    } else this.#send({ kind: "reason", reasonId: reason.id }, answer, reason);
  }
  #back(): void {
    if (this.#busy() || this.approval !== null) return;
    const step = this.step;
    if (step.kind === "answers") this.#emit("cancel-item-back");
    else if (step.kind === "reasons") this.step = { kind: "answers" };
    else this.step = { kind: "reasons", answer: step.answer };
  }
  #dismiss(reason: WtStepSheetDismissReason): void {
    if (this.#busy()) return;
    if (this.approval === null) this.#emit("cancel-item-close");
    else leaveApproval(this.renderRoot, reason, () => this.#emit("cancel-item-close"));
  }
  #clearRefusal(field?: "quantity" | "note"): void {
    if (field !== undefined && this.shownRefusalField !== field) return;
    this.shownRefusal = "";
    this.shownRefusalField = null;
  }

  #words(key: string) {
    if (this.selected && this.selected.count > 1) {
      const plural: Record<string, StringKey> = {
        "table.sent_not_started": "cancel.many_waiting",
        "cancel.off_bill": "cancel.many_off",
        "cancel.started_charge": "cancel.many_charge",
        "cancel.started_no_charge": "cancel.many_free",
      };
      return t(plural[key] ?? (key as StringKey));
    }
    return t(key as StringKey);
  }
  #answerLabel(answer: CancelAnswer): string {
    if (answer.choice.outcome !== "refund") return this.#words(answer.words);
    const amount = answer.amount === undefined ? "" : formatMoney(answer.amount, currentLocale());
    return t(answer.words as StringKey)
      .replace("{amount}", () => amount)
      .trim();
  }
  #named(key: "cancel.answer_back" | "cancel.confirm", answer: string): string {
    if (this.selected)
      return key === "cancel.confirm"
        ? this.#heading()
        : [answer, this.selected.summary].join(" · ");
    return fill(t(key), {
      answer,
      n: quantityText(cancelQuantityValue(this.quantity), this.unit),
      dish: this.name,
    });
  }

  #quantityLine(remaining: string) {
    if (this.wholeLine) {
      const amount = quantityText(remaining, this.unit);
      return html`<p data-sheet-message data-whole-quantity>
        ${this.unit?.unitName ? amount : `${t("adjust.quantity")}: ${amount}`}
      </p>`;
    }
    if (Number(remaining) <= 1) return nothing;
    return html`<wt-count-row
      .label=${t("adjust.quantity")}
      .value=${Number(this.quantity)}
      .min=${1}
      .max=${Number(remaining)}
      .decreaseLabel=${(label: string) => t("action.decrease").replace("{label}", () => label)}
      .increaseLabel=${(label: string) => t("action.increase").replace("{label}", () => label)}
      @wt-count-change=${(event: CustomEvent<{ value: number }>) => {
        if (this.#busy()) return;
        this.quantity = String(event.detail.value);
        this.#clearRefusal(this.paymentBlocked ? undefined : "quantity");
        this.paymentBlocked = false;
      }}
    ></wt-count-row>`;
  }
  #answersStep() {
    const { asksStarted, answers: available, remaining, freeServed } = this.#answers();
    const answers = [...available];
    const removal = answers.find((a) => a.choice.outcome === "remove_charge");
    if (
      this.paymentBlocked &&
      removal &&
      (asksStarted || !answers.some((a) => a.choice.outcome === "keep_charge"))
    ) {
      answers.push({
        words: asksStarted ? "cancel.not_started_charge" : "cancel.paid_still_charge",
        reason: "optional",
        choice: { ...removal.choice, outcome: "keep_charge" },
      });
    }
    const busy = this.#busy();
    const paid = this.#paid();
    const question = asksStarted && paid;
    const tapped = busy ? this.tapped : null;
    return html`${this.selected ? html`<p data-sheet-message>${this.selected.summary}</p>` : this.#quantityLine(remaining)}${
      question
        ? sentChangeQuestion(
            null,
            t("table.change_ask"),
            html`${([false, true] as const).map(
              (started) =>
                html`<wt-answer-row
                  data-started=${started ? "yes" : "no"}
                  ?data-sheet-start=${!started}
                  label=${t(started ? "table.sent_started" : "table.sent_not_started")}
                  @click=${() => {
                    if (!this.#busy()) this.started = started;
                  }}
                ></wt-answer-row>`,
            )}`,
          )
        : answers.length === 0
          ? html`<p data-sheet-message data-unavailable>${t("cancel_item.unavailable")}</p>`
          : answers.map((answer, index) => {
              const free = answer.free ?? [];
              return html`<wt-answer-row
                data-answer=${answer.words}
                .disabled=${this.paymentBlocked && answer.choice.outcome === "remove_charge"}
                ?data-sheet-start=${index === 0}
                label=${this.#answerLabel(answer)}
                description=${
                  free.length > 0
                    ? t("cancel_item.with_free").replace("{dishes}", () =>
                        free
                          .map((item) => dishQuantityText(item.name, item.quantity, item))
                          .join(", "),
                      )
                    : ""
                }
                ?chevron=${answer.reason !== "none"}
                ?busy=${tapped?.kind === "answer" && tapped.index === index}
                @click=${() => this.#pickAnswer(answer, index)}
              ></wt-answer-row>`;
            })
    }${
      paid && !question && cancelCanRefund(this.#facts()) && freeServed
        ? html`<p data-sheet-message data-free-served>${t("cancel_item.free_served")}</p>`
        : nothing
    }${
      paid && this.refundAtTill
        ? html`<p data-sheet-message data-refund-at-till>${t("cancel_item.refund_at_till")}</p>`
        : nothing
    }`;
  }

  /** "{answer} · {n} {dish} · {reason}", for the answer and reason sent. */
  #approvalWhat(): string {
    const sent = this.#sent;
    if (sent === undefined) return "";
    const named = this.#named("cancel.answer_back", this.#answerLabel(sent.answer));
    return sent.reason === undefined ? named : `${named} · ${sent.reason.name}`;
  }
  #heading() {
    return this.selected && this.selected.count > 1
      ? fill(t("cancel.many"), { n: String(this.selected.count) })
      : fill(t("cancel.heading"), { dish: this.name });
  }
  override render() {
    const approval = this.approval;
    const step = this.step;
    const busy = this.#busy();
    const tapped = busy ? this.tapped : null;
    const need =
      step.kind !== "answers" && step.answer.reason === "required" ? "required" : "optional";
    const heading =
      step.kind === "answers"
        ? this.counter || this.selected
          ? this.#heading()
          : t("table.cancel_line")
        : step.kind === "reasons"
          ? reasonStepHeading(need)
          : t("cancel.few_words");
    const backLabel =
      step.kind === "answers"
        ? this.backLabel
        : this.#named(
            "cancel.answer_back",
            step.kind === "reasons" ? this.#answerLabel(step.answer) : step.reason.name,
          );
    const what = approval === null ? "" : this.#approvalWhat();
    return html`<wt-step-sheet
      open
      .anchor=${this.#placement.anchor(this.anchor)}
      .floor=${this.floor}
      .clear=${this.clear}
      heading=${approval === null ? heading : t("override.title")}
      name-detail=${what}
      back-label=${approval === null ? backLabel : ""}
      ?busy=${approval === null ? busy : this.busy}
      @wt-step-sheet-back=${(event: Event) => {
        event.stopPropagation();
        this.#back();
      }}
      @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: WtStepSheetDismissReason }>) => {
        event.stopPropagation();
        this.#dismiss(event.detail.reason);
      }}
      >${
        approval !== null
          ? approvalStep({ approval, what, busy: this.busy })
          : step.kind === "answers"
            ? this.#answersStep()
            : step.kind === "reasons"
              ? reasonStep({
                  reasons: this.reasons === null ? null : voidReasons(this.reasons),
                  loading: this.reasonsLoading,
                  placeholders: html`<div role="status" aria-label=${t("login.loading")}>
                    ${this.#reasonRead.render()}
                  </div>`,
                  failure: this.reasonsFailure,
                  need,
                  sending: tapped?.kind === "reason" ? { reasonId: tapped.reasonId } : null,
                  pick: (reason) => this.#pickReason(step.answer, reason),
                  retry: () => {
                    if (busy) return;
                    this.#clearRefusal();
                    this.#requestReasons();
                  },
                })
              : fewWordsStep({
                  refusal: this.shownRefusalField === "note" ? "" : this.shownRefusal,
                  attempted: this.noteAttempted,
                  missing: () => {
                    this.noteAttempted = true;
                  },
                  note: this.note,
                  confirm:
                    step.answer.choice.outcome === "refund"
                      ? this.#answerLabel(step.answer)
                      : this.#named("cancel.confirm", ""),
                  busy: tapped?.kind === "few-words",
                  error: this.shownRefusalField === "note" ? this.shownRefusal : "",
                  input: (note) => {
                    if (this.#busy()) return;
                    this.note = note;
                    this.#clearRefusal("note");
                  },
                  send: (note) => this.#send({ kind: "few-words" }, step.answer, step.reason, note),
                })
      }${approval === null && (step.kind === "answers" || step.kind === "reasons") ? formMessage(this.shownRefusal) : nothing}${approval === null ? cancelBelowPaid(this.belowPaid, this.counter) : nothing}</wt-step-sheet
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-cancel-sheet": TillCancelSheet;
  }
}

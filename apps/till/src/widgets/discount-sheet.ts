import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatPercent } from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-count-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  buttonParts,
  buttonWords,
  count,
  countError,
  discountChoice,
  factLines,
  finishesOnTap,
  offeredReasons,
  partial,
  quickPercents,
  reasonKinds,
  reasonWords,
  refusalStep,
  valueError,
  type DiscountKind,
  type RefusalStep,
  type DiscountState,
} from "../state/discount-answers.js";
import type { AdjustTarget, AdjustmentChoice } from "./adjustment-dialog.js";
import { decreaseLabel, increaseLabel } from "./count-row.js";
import { quantityText } from "./dish-format.js";
import "./numeric-pad.js";
import { fewWordsStep, fewWordsStyles, reasonStep } from "./reason-steps.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";

/** `adjust-preview`'s detail: the choice, marked when one tap on a reason sent it. */
export type DiscountPreviewDetail = AdjustmentChoice & { oneTap?: true };

type Step = "reasons" | "few-words" | "how-much";

const KINDS: DiscountKind[] = ["free", "percent", "amount"];

/** The property `willUpdate`'s reset key reads: the key is rebuilt only when it changed. */
const KEYED = "target";

const same = (asked: DiscountPreviewDetail, choice: AdjustmentChoice) =>
  JSON.stringify({ ...asked, oneTap: undefined }) === JSON.stringify(choice);

/**
 * Discount… as a step sheet: How many and the reasons, a few words where the reason needs them,
 * then How much. It sends `adjust-preview` once a choice is whole and `adjust-confirm` from its
 * button once the preview for that same choice is back; Back on the reasons sends `adjust-back`,
 * and a dismiss `adjust-close`. Every amount and word about money comes from `discount-answers`.
 */
@customElement("till-discount-sheet")
export class TillDiscountSheet extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
    baseStyles,
    fewWordsStyles,
    css`
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .tiles {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) var(--wt-space-2);
      }
      .targets {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .kinds {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .quick {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
      .entry {
        display: grid;
        gap: var(--wt-space-2);
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-2);
      }
      [data-discount-fact] {
        color: var(--wt-color-text-muted);
      }
      .go {
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) 0;
      }
      .go wt-button {
        display: block;
      }
      [data-discount-off] {
        white-space: nowrap;
      }
      .stacked [data-discount-dot] {
        display: none;
      }
      .stacked [data-discount-off] {
        display: block;
      }
    `,
  ];

  /** What the sheet discounts: a dish, a row, an extra, a set menu, or the bill. */
  @property({ attribute: false }) target: AdjustTarget | null = null;
  /** The venue's reasons; the sheet offers those that discount the target. */
  @property({ attribute: false }) reasons: AdjustmentReason[] = [];
  /** The box's answer to the last `adjust-preview`. */
  @property({ attribute: false }) preview: AdjustmentPreview | null = null;
  /** What the bill has already taken; unknown, only a total of zero counts as paid. */
  @property({ attribute: false }) received: string | null | undefined = undefined;
  /** The code of the last request's refusal. */
  @property() refusal: string | null = null;
  /** While a preview or the apply is out. */
  @property({ type: Boolean }) busy = false;
  /** What Back on the reasons is named for, on a sent dish; no Back there without it. */
  @property({ attribute: "back-label" }) backLabel = "";
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) anchor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) floor: Element | null = null;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) clear: Element | null = null;

  @state() private step: Step = "reasons";
  @state() private reason: AdjustmentReason | null = null;
  @state() private count: string | null = null;
  @state() private note = "";
  @state() private kind: DiscountKind = "free";
  @state() private extraId: string | null = null;
  @state() private value = "";
  /** The "…" tile has opened the typed percentage. */
  @state() private typing = false;
  /** A typed value was sent for, so its own check shows. */
  @state() private attempted = false;
  @state() private shownRefusal = "";
  /** The step `shownRefusal` belongs to; on few words it shows beside the note. */
  @state() private shownRefusalStep: RefusalStep = null;
  /** The last `adjust-preview` sent: what the preview answers. */
  #asked: DiscountPreviewDetail | null = null;
  /** The preview on hand when `#asked` was sent, which answers an earlier choice. */
  #stale: AdjustmentPreview | null = null;
  #key?: string;
  /** The button's words, watched so the amount moves to its own line when they do not fit one. */
  #label: Element | null = null;
  readonly #labelResize = new ResizeObserver(() => requestAnimationFrame(() => this.#stack()));

  #state(): DiscountState | null {
    const { target, reason } = this;
    if (target === null || reason === null) return null;
    return {
      target,
      reason,
      kind: this.kind,
      extraId: this.extraId,
      count: this.count,
      value: this.value,
      note: this.note,
    };
  }
  /** The preview, when it answers the choice now on the sheet. */
  #current(): AdjustmentPreview | null {
    const state = this.#state();
    if (this.preview === null || this.preview === this.#stale) return null;
    if (this.#asked === null || state === null) return null;
    if (countError(state) !== null || valueError(state) !== null) return null;
    return same(this.#asked, discountChoice(state)) ? this.preview : null;
  }
  #isBill(): boolean {
    return this.target?.lineId === null;
  }
  /** The target itself is several whole units, so How many is asked, whichever extra is chosen. */
  #counted(): boolean {
    return !this.#isBill() && partial({ target: this.target!, extraId: null });
  }
  #countValue(): string {
    return count({ count: this.count });
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const target = this.target;
    const key =
      this.#key === undefined || changed.has(KEYED)
        ? JSON.stringify([
            target?.lineId,
            target?.lineIds ?? null,
            target?.quantity,
            (target?.extras ?? []).map((extra) => extra.lineId),
          ])
        : this.#key;
    if (key !== this.#key) {
      this.#key = key;
      this.step = "reasons";
      this.reason = null;
      this.count = null;
      this.note = "";
      this.#resetValue();
      this.shownRefusal = "";
      this.#asked = null;
    }
    if (
      changed.has("reasons") &&
      this.reason !== null &&
      target !== null &&
      !offeredReasons(this.reasons, target).some((reason) => reason.id === this.reason!.id)
    ) {
      this.step = "reasons";
      this.reason = null;
    }
    if (changed.has("refusal") && this.refusal !== null && target !== null) {
      const { step, message } = refusalStep(this.refusal, {
        target,
        reason: this.reason ?? undefined,
        oneTap: this.#asked?.oneTap === true,
      });
      this.shownRefusal = message;
      this.shownRefusalStep = step;
      if (step === "reasons" || step === "how_many") this.step = "reasons";
      else if (step === "few_words" && this.reason !== null) this.step = "few-words";
      else if (step === "how_much" && this.reason !== null) this.step = "how-much";
    }
    if (
      changed.has("preview") &&
      this.preview !== null &&
      this.#asked?.oneTap === true &&
      this.reason !== null &&
      this.#current() !== null
    )
      this.step = "how-much";
  }

  override updated(): void {
    const label = this.renderRoot.querySelector("[data-discount-label]");
    if (label !== this.#label) {
      this.#labelResize.disconnect();
      if (label !== null) this.#labelResize.observe(label);
      this.#label = label;
    }
    this.#stack();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#labelResize.disconnect();
    this.#label = null;
  }

  /** Puts the amount on its own line, without its dot, unless the words and amount fit one line. */
  #stack(): void {
    const label = this.#label;
    if (label === null) return;
    label.classList.remove("stacked");
    const off = label.querySelector("[data-discount-off]");
    const lines = label.querySelector("[data-discount-words]")!.getClientRects();
    if (off === null || lines.length === 0) return;
    const tops = new Set([...lines].map((line) => Math.round(line.top)));
    label.classList.toggle(
      "stacked",
      tops.size > 1 || off.getBoundingClientRect().top >= lines[0]!.bottom - 1,
    );
  }

  #emit(name: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  #resetValue(): void {
    this.kind = "free";
    this.extraId = null;
    this.value = "";
    this.typing = false;
    this.attempted = false;
  }
  /** Asks the box about the choice now on the sheet, unless its preview is already here. */
  #ask(oneTap = false): void {
    const state = this.#state();
    if (this.busy || state === null) return;
    if (countError(state) !== null || valueError(state) !== null) return;
    if (this.#current() !== null) {
      // A one-tap preview still on hand stopped for a second tap: show it again, never apply it.
      if (oneTap) this.step = "how-much";
      return;
    }
    const choice = discountChoice(state);
    const detail: DiscountPreviewDetail = oneTap ? { ...choice, oneTap: true } : choice;
    this.#asked = detail;
    this.#stale = this.preview;
    this.shownRefusal = "";
    this.#emit("adjust-preview", detail);
  }
  /** Something to send or to refuse under the field: a typed value refused still enables the button. */
  #filled(): boolean {
    const state = this.#state();
    return (
      state !== null &&
      (state.kind === "free" || state.value.trim() !== "") &&
      countError(state) === null
    );
  }
  #whole(): boolean {
    return this.#filled() && valueError(this.#state()!) === null;
  }

  #pick(reason: AdjustmentReason | null): void {
    const target = this.target;
    if (this.busy || reason === null || target === null) return;
    this.reason = reason;
    this.note = "";
    this.#resetValue();
    this.kind = reasonKinds(reason, target)[0] ?? "free";
    this.shownRefusal = "";
    if (reason.noteRequired) this.step = "few-words";
    else if (finishesOnTap(reason, target)) this.#ask(true);
    else this.#openHowMuch();
  }
  #sendNote(note: string): void {
    if (this.busy || this.reason === null) return;
    this.note = note;
    if (finishesOnTap({ ...this.reason, noteRequired: false }, this.target!)) this.#ask(true);
    else this.#openHowMuch();
  }
  #openHowMuch(): void {
    this.step = "how-much";
    if (this.kind === "free") this.#ask();
  }
  #pickTarget(option: AdjustTarget): void {
    if (this.busy) return;
    this.extraId = option === this.target ? null : option.lineId;
    this.shownRefusal = "";
    if (this.#whole()) this.#ask();
  }
  #pickKind(kind: DiscountKind): void {
    if (this.busy || !reasonKinds(this.reason!, this.target!).includes(kind)) return;
    if (kind !== this.kind) {
      this.kind = kind;
      this.value = "";
      this.typing = false;
      this.attempted = false;
      this.shownRefusal = "";
    }
    if (kind === "free") this.#ask();
    else if (kind === "amount") void this.#focusField();
  }
  #pickQuick(percent: number): void {
    if (this.busy) return;
    this.value = String(percent);
    this.typing = false;
    this.attempted = false;
    this.shownRefusal = "";
    this.#ask();
  }
  #openTyped(): void {
    if (this.busy) return;
    if (!this.typing) {
      this.typing = true;
      this.value = "";
      this.attempted = false;
    }
    void this.#focusField();
  }
  async #focusField(): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("wt-price-input")?.focus();
  }
  #enter(): void {
    if (this.busy) return;
    this.attempted = true;
    this.#ask();
  }
  #press(): void {
    const state = this.#state();
    if (this.busy || state === null) return;
    if (this.#current() === null) {
      this.attempted = true;
      this.#ask();
      return;
    }
    this.shownRefusal = "";
    this.#emit("adjust-confirm", discountChoice(state));
  }
  #back(): void {
    if (this.busy) return;
    this.shownRefusal = "";
    if (this.step === "reasons") {
      if (this.backLabel !== "") this.#emit("adjust-back");
    } else
      this.step = this.step === "how-much" && this.reason!.noteRequired ? "few-words" : "reasons";
  }
  #dismiss(): void {
    if (!this.busy) this.#emit("adjust-close");
  }

  #noteRefused(): boolean {
    return this.step === "few-words" && this.shownRefusalStep === "few_words";
  }

  #heading(): string {
    if (this.step === "few-words") return t("cancel.few_words");
    if (this.step === "how-much") return "";
    if (this.backLabel !== "") return t("table.discount_line");
    if (this.#isBill()) return t("table.discount_bill_dialog");
    return fill(t("discount.heading"), { dish: this.target!.name });
  }
  #backLabel(): string {
    if (this.step === "reasons") return this.backLabel;
    const reason = this.reason!.name;
    const dish = this.target!.name;
    return this.#counted()
      ? fill(t("cancel.answer_back"), {
          answer: reason,
          n: quantityText(this.#countValue()),
          dish,
        })
      : fill(t("discount.reason_back"), { reason, dish });
  }

  #reasonsStep() {
    const target = this.target!;
    const quantity = Number(target.quantity);
    return html`${
      this.#counted() && quantity > 1
        ? html`<wt-count-row
            .label=${t("adjust.quantity")}
            .value=${Number(this.#countValue())}
            .min=${1}
            .max=${quantity}
            .disabled=${this.busy}
            .decreaseLabel=${decreaseLabel}
            .increaseLabel=${increaseLabel}
            @wt-count-change=${(event: CustomEvent<{ value: number }>) => {
              if (this.busy) return;
              this.count = String(event.detail.value);
              this.shownRefusal = "";
            }}
          ></wt-count-row>`
        : nothing
    }${reasonStep({
      reasons: offeredReasons(this.reasons, target),
      loading: false,
      need: "required",
      sending:
        this.busy && this.#asked?.oneTap === true && this.reason !== null
          ? { reasonId: this.reason.id }
          : null,
      pick: (reason) => this.#pick(reason),
      retry: () => {},
      describe: (reason) => reasonWords(reason, target),
      opensStep: (reason) => !finishesOnTap(reason, target),
    })}`;
  }

  #fewWordsStep() {
    const reason = this.reason!;
    const freeOnly = finishesOnTap({ ...reason, noteRequired: false }, this.target!);
    return fewWordsStep({
      note: this.note,
      confirm: freeOnly ? buttonWords(this.#state()!, null) : t("adjust.continue"),
      busy: this.busy,
      error: this.#noteRefused() ? this.shownRefusal : "",
      variant: "primary",
      input: (note) => {
        if (this.busy) return;
        this.note = note;
        this.shownRefusal = "";
      },
      send: (note) => this.#sendNote(note),
    });
  }

  #typedField() {
    const percent = this.kind === "percent";
    const state = this.#state()!;
    const entry = amountEntry({
      name: percent ? "percent" : "amount",
      label: t(percent ? "adjust.percent" : "adjust.amount"),
      compact: true,
      ...(percent ? { unit: "%" } : {}),
      required: true,
      value: this.value,
      error: this.attempted ? (valueError(state) ?? "") : "",
      disabled: this.busy,
      change: (event) => {
        event.stopPropagation();
        if (this.busy) return;
        this.value = event.detail.value;
        this.shownRefusal = "";
      },
      keydown: (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        this.#enter();
      },
      enter: () => this.#enter(),
    });
    return html`<div class="entry">${entry.field}${entry.pad}</div>`;
  }

  #howMuchStep() {
    const target = this.target!;
    const reason = this.reason!;
    const state = this.#state()!;
    const allowed = reasonKinds(reason, target);
    const extras = this.#isBill() ? [] : (target.extras ?? []);
    const current = this.#current();
    const locale = currentLocale();
    const facts = current === null ? [] : factLines(this.#asked!, current, this.received);
    return html`${
        extras.length === 0
          ? nothing
          : html`<div class="tiles targets" role="group" aria-label=${t("comp.what")}>
              ${[target, ...extras].map(
                (option) =>
                  html`<wt-choice-tile
                    data-discount-target=${option.lineId ?? ""}
                    check-position="hidden"
                    .label=${option === target ? t("comp.whole_dish") : option.name}
                    .selected=${(this.extraId ?? target.lineId) === option.lineId}
                    .disabled=${this.busy}
                    @click=${() => this.#pickTarget(option)}
                  ></wt-choice-tile>`,
              )}
            </div>`
      }
      <div class="tiles kinds" role="group" data-how-much aria-label=${t("comp.how_much")}>
        ${KINDS.map(
          (kind) =>
            html`<wt-choice-tile
              data-kind=${kind}
              check-position="hidden"
              .label=${kind === "free" ? t("comp.free") : kind === "percent" ? "%" : "€"}
              .selected=${this.kind === kind}
              .disabled=${this.busy || !allowed.includes(kind)}
              @click=${() => this.#pickKind(kind)}
            ></wt-choice-tile>`,
        )}
      </div>
      ${
        this.kind === "percent"
          ? html`<div class="tiles quick">
              ${quickPercents(reason).map(
                (percent) =>
                  html`<wt-choice-tile
                    data-quick=${percent}
                    check-position="hidden"
                    .label=${formatPercent(percent, locale)}
                    .selected=${!this.typing && this.value === String(percent)}
                    .disabled=${this.busy}
                    @click=${() => this.#pickQuick(percent)}
                  ></wt-choice-tile>`,
              )}<wt-choice-tile
                data-quick-more
                check-position="hidden"
                label="…"
                aria-label=${t("adjust.percent")}
                .selected=${this.typing}
                .disabled=${this.busy}
                @click=${() => this.#openTyped()}
              ></wt-choice-tile>
            </div>`
          : nothing
      }${
        (this.kind === "percent" && this.typing) || this.kind === "amount"
          ? this.#typedField()
          : nothing
      }${facts.map((line) => html`<p data-sheet-message data-discount-fact>${line}</p>`)}
      <div class="go" data-sheet-keep>
        <wt-button
          data-discount-confirm
          variant="primary"
          size="lg"
          .loading=${this.busy}
          .disabled=${!this.busy && current === null && !this.#filled()}
          @click=${() => this.#press()}
          >${this.#buttonLabel(state, this.busy ? null : current)}</wt-button
        >
      </div>`;
  }

  #buttonLabel(state: DiscountState, preview: AdjustmentPreview | null) {
    const { words, off } = buttonParts(state, preview);
    return html`<span data-discount-label
      ><span data-discount-words>${words}</span>${
        off === null
          ? nothing
          : html`<span data-discount-dot> ·&nbsp;</span><span data-discount-off>${off}</span>`
      }</span
    >`;
  }

  override render() {
    if (this.target === null) return nothing;
    const step = this.step;
    return html`<wt-step-sheet
      open
      .anchor=${this.anchor}
      .floor=${this.floor}
      .clear=${this.clear}
      heading=${this.#heading()}
      aria-label=${step === "how-much" ? t("comp.how_much") : nothing}
      back-label=${this.#backLabel()}
      ?busy=${this.busy}
      message=${this.#noteRefused() ? "" : this.shownRefusal}
      message-tone="danger"
      @wt-step-sheet-back=${(event: Event) => {
        event.stopPropagation();
        this.#back();
      }}
      @wt-step-sheet-dismiss=${(event: Event) => {
        event.stopPropagation();
        this.#dismiss();
      }}
      >${
        step === "reasons"
          ? this.#reasonsStep()
          : step === "few-words"
            ? this.#fewWordsStep()
            : this.#howMuchStep()
      }</wt-step-sheet
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-discount-sheet": TillDiscountSheet;
  }
}

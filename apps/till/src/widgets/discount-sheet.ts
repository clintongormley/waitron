import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { literal } from "lit/static-html.js";
import { formatPercent } from "@waitron/shared";
import { formMessage, baseStyles, submitOnEnter } from "@waitron/ui";
import { holdPressesWhileBusy } from "@waitron/ui/src/busy-press.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-count-row.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { WtStepSheetDismissReason } from "@waitron/ui";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  buttonParts,
  count,
  countError,
  discountChoice,
  factLines,
  finishesOnTap,
  offeredReasons,
  namedCount,
  partial,
  quickPercents,
  reasonKinds,
  reasonWords,
  refusalStep,
  valueError,
  whatTiles,
  type DiscountKind,
  type RefusalStep,
  type DiscountState,
} from "../state/discount-answers.js";
import type { AdjustTarget, AdjustmentChoice } from "../state/adjust-target.js";
import {
  approvalOrRetry,
  approvalStepStyles,
  ApprovalPlacement,
  leaveApproval,
  type ApprovalAsked,
} from "./approval-step.js";
import { decreaseLabel, increaseLabel } from "./count-row.js";
import { dishQuantityText } from "./dish-format.js";
import "./numeric-pad.js";
import { firstReadNoticeStyles } from "./first-read-notice.js";
import { fewWordsStep, fewWordsStyles, goStep, goStyles, reasonStep } from "./reason-steps.js";
import { amountEntry, AmountFeedback, typedAmountEntryStyles } from "./till-amount-entry.js";

/** `adjust-preview`'s detail: the choice, marked when that press may apply it with no second one. */
export type DiscountPreviewDetail = AdjustmentChoice & { oneTap?: true };

type Step = "reasons" | "few-words" | "how-much";

/** The property `willUpdate`'s reset key reads: the key is rebuilt only when it changed. */
const KEYED = "target";

const same = (asked: DiscountPreviewDetail, choice: AdjustmentChoice) =>
  JSON.stringify({ ...asked, oneTap: undefined }) === JSON.stringify(choice);

/**
 * Discount… as a step sheet: How many and the reasons, a few words where the reason needs them,
 * then How much. It sends `adjust-preview` once a choice is whole and `adjust-confirm` from its
 * button, or Enter in the typed field or on its keypad, once the preview for that same choice is
 * back, except that the host may apply a `oneTap` preview itself (`appliesAtOnce`); Back on the
 * reasons sends `adjust-back`, and a dismiss `adjust-close`. Every amount and word about money
 * comes from `discount-answers`.
 */
@customElement("till-discount-sheet")
export class TillDiscountSheet extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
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
      [data-discount-title] {
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-1);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .tiles {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) var(--wt-space-2);
      }
      .targets {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      /* Room between a long name and the border; the variable resolves on the button, so picking a
         tile still moves nothing. */
      .targets wt-choice-tile::part(button) {
        padding-block: calc(
          var(--wt-space-1) + var(--wt-field-line-width-active) - var(--wt-choice-border-width)
        );
      }
      .tiles wt-choice-tile::part(button) {
        block-size: 100%;
      }
      [data-how-much] {
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) var(--wt-space-2);
      }
      :is(.tiles, .entry, [data-how-much]):has(+ .go .form-message) {
        padding-block-end: 0;
      }
      .quick {
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
      }
      .entry {
        display: grid;
        gap: var(--wt-space-2);
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-2);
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
  @property({ attribute: false }) retryPreview?: (() => Promise<void>) | undefined;
  /** The code of the last request's refusal. */
  @property() refusal: string | null = null;
  /** The label of the bill the refusal names, when that is not the one being adjusted. */
  @property({ attribute: false }) refusalBill: string | undefined = undefined;
  /** While a preview or the apply is out. */
  @property({ type: Boolean }) busy = false;
  /** What Back on the reasons is named for, on a sent dish; no Back there without it. */
  @property({ attribute: "back-label" }) backLabel = "";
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
  @state() private count: string | null = null;
  @state() private note = "";
  @state() private noteAttempted = false;
  @state() private kind: DiscountKind = "free";
  @state() private extraId: string | null = null;
  @state() private value = "";
  /** The "…" tile has opened the typed percentage. */
  @state() private typing = false;
  @state() private shownRefusal = "";
  /** The step `shownRefusal` belongs to; on few words it shows beside the note. */
  @state() private shownRefusalStep: RefusalStep = null;
  readonly #placement = new ApprovalPlacement(this, () => this.approval !== null);
  /** The last `adjust-preview` sent: what the preview answers. */
  #asked: DiscountPreviewDetail | null = null;
  /** The preview on hand when `#asked` was sent, which answers an earlier choice. */
  #stale: AdjustmentPreview | null = null;
  #key?: string;
  #kindBar: HTMLElementTagNameMap["wt-segmented-control"] | null = null;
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
      this.noteAttempted = false;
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
        oneTap: this.#asked?.oneTap === true && this.#asked.action !== "discount_amount",
        bill: this.refusalBill,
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
    const kindBar = this.renderRoot.querySelector("wt-segmented-control");
    if (kindBar !== this.#kindBar) {
      this.#kindBar = kindBar;
      if (kindBar) holdPressesWhileBusy(kindBar, () => this.busy);
    }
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
  readonly #feedback = new AmountFeedback(this);

  #resetValue(): void {
    this.kind = "free";
    this.extraId = null;
    this.value = "";
    this.typing = false;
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
  #whole(): boolean {
    const state = this.#state();
    return state !== null && countError(state) === null && valueError(state) === null;
  }

  #pick(reason: AdjustmentReason | null): void {
    const target = this.target;
    if (this.busy || reason === null || target === null) return;
    this.reason = reason;
    this.note = "";
    this.noteAttempted = false;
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
    this.#feedback.reset();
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
      this.#feedback.reset();
      this.kind = kind;
      this.value = "";
      this.typing = false;
      this.shownRefusal = "";
    }
    if (kind === "free") this.#ask();
    else if (kind === "amount") void this.#focusField();
  }
  #pickQuick(percent: number): void {
    if (this.busy) return;
    this.value = String(percent);
    this.typing = false;
    this.shownRefusal = "";
    this.#ask();
  }
  #openTyped(): void {
    if (this.busy) return;
    if (!this.typing) {
      this.#feedback.reset();
      this.typing = true;
      this.value = "";
    }
    void this.#focusField();
  }
  async #focusField(): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("wt-price-input")?.focus();
  }
  #press(): void {
    const state = this.#state();
    if (this.busy || state === null) return;
    if (this.#current() === null) {
      if (!this.#whole()) this.#feedback.refuse(this.renderRoot);
      else this.#ask(this.kind === "amount");
      return;
    }
    this.shownRefusal = "";
    this.#emit("adjust-confirm", discountChoice(state));
  }
  #back(): void {
    if (this.busy || this.approval !== null) return;
    if (this.retryPreview) this.#emit("preview-back");
    this.retryPreview = undefined;
    this.shownRefusal = "";
    if (this.step === "reasons") {
      if (this.backLabel !== "") this.#emit("adjust-back");
    } else
      this.step = this.step === "how-much" && this.reason!.noteRequired ? "few-words" : "reasons";
  }
  #dismiss(reason: WtStepSheetDismissReason): void {
    if (this.busy) return;
    if (this.approval === null) this.#emit("adjust-close");
    else leaveApproval(this.renderRoot, reason, () => this.#emit("adjust-close"));
  }
  /** The button's words and amount, as one line. */
  #approvalWhat(): string {
    const state = this.#state();
    if (state === null) return "";
    const { words, off } = buttonParts(state, this.#current());
    return off === null ? words : `${words} · ${off}`;
  }

  #noteRefused(): boolean {
    return this.step === "few-words" && this.shownRefusalStep === "few_words";
  }

  #heading(): string {
    if (this.approval !== null) return t("override.title");
    if (this.step === "few-words") return t("cancel.few_words");
    if (this.step === "how-much") return "";
    return t("table.discount_line");
  }
  #backLabel(): string {
    if (this.approval !== null) return "";
    if (this.step === "reasons") return this.backLabel;
    const reason = this.reason!.name;
    const dish = this.target!.name;
    const n = namedCount({ target: this.target!, extraId: null, count: this.count });
    return fill(t("discount.reason_back"), {
      reason,
      dish: n === null ? dish : dishQuantityText(dish, n),
    });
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
      refusal: this.#noteRefused() ? "" : this.shownRefusal,
      attempted: this.noteAttempted,
      missing: () => {
        this.noteAttempted = true;
      },
      note: this.note,
      confirm: freeOnly ? buttonParts(this.#state()!, null).words : t("adjust.continue"),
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
      error: this.#feedback.error(valueError(state) ?? ""),
      disabled: this.busy,
      change: (event) => {
        event.stopPropagation();
        if (this.busy) return;
        this.value = event.detail.value;
        this.shownRefusal = "";
      },
      keydown: (event) =>
        submitOnEnter(event, this.renderRoot.querySelector("[data-discount-confirm]")),
      enter: () => this.#press(),
    });
    return html`<div class="entry">${entry.field}${entry.pad}</div>`;
  }

  #howMuchStep() {
    const target = this.target!;
    const reason = this.reason!;
    const state = this.#state()!;
    const allowed = reasonKinds(reason, target);
    const extras = this.#isBill() ? [] : (target.extras ?? []);
    const tiles = whatTiles(target);
    const current = this.#current();
    const locale = currentLocale();
    const typed = this.kind === "amount" || (this.kind === "percent" && this.typing);
    const ready =
      countError(state) === null &&
      ((typed && !this.#feedback.attempted) || valueError(state) === null);
    const go = goStep({
      refusal: this.shownRefusal,
      facts: current === null ? [] : factLines(this.#asked!, current, this.received),
      mark: literal`data-discount-fact`,
      button: html`<wt-button
        data-discount-confirm
        variant="primary"
        size="lg"
        .loading=${this.busy}
        .disabled=${!this.busy && !ready}
        @click=${() => this.#press()}
        >${this.#buttonLabel(state, this.busy ? null : current)}</wt-button
      >`,
    });
    // A selected tile keeps focus while busy, with activation held until the preview returns.
    return html`${
      extras.length === 0
        ? nothing
        : html`<div class="tiles targets" role="group" aria-label=${t("comp.what")}>
            ${[target, ...extras].map((option, at) => {
              const chosen = (this.extraId ?? target.lineId) === option.lineId;
              return html`<wt-choice-tile
                data-discount-target=${option.lineId ?? ""}
                check-position="hidden"
                .label=${tiles[at]!.label}
                .hint=${tiles[at]!.hint}
                .selected=${chosen}
                .disabled=${this.busy && !chosen}
                .busy=${this.busy && chosen}
                @click=${() => this.#pickTarget(option)}
              ></wt-choice-tile>`;
            })}
          </div>`
    }
    ${
      allowed.length < 2
        ? nothing
        : html`<wt-segmented-control
            data-how-much
            equal-width
            hide-label
            manual-activation
            reselect
            .label=${t("comp.how_much")}
            .value=${this.kind}
            .options=${allowed.map((kind) => ({
              value: kind,
              label: kind === "free" ? t("comp.free") : kind === "percent" ? "%" : "€",
            }))}
            @wt-change=${(event: CustomEvent<{ value: DiscountKind }>) => {
              event.stopPropagation();
              this.#pickKind(event.detail.value);
              // The bar commits before emitting, even when the sheet has to refuse the choice.
              (event.currentTarget as HTMLElementTagNameMap["wt-segmented-control"]).value =
                this.kind;
            }}
          ></wt-segmented-control>`
    }
    ${
      this.kind === "percent"
        ? html`<div class="tiles quick">
            ${quickPercents(reason).map((percent) => {
              const chosen = !this.typing && this.value === String(percent);
              return html`<wt-choice-tile
                data-quick=${percent}
                check-position="hidden"
                .label=${formatPercent(percent, locale)}
                .selected=${chosen}
                .disabled=${this.busy && !chosen}
                .busy=${this.busy && chosen}
                @click=${() => this.#pickQuick(percent)}
              ></wt-choice-tile>`;
            })}<wt-choice-tile
              data-quick-more
              check-position="hidden"
              label="…"
              accessible-name=${t("adjust.percent")}
              .selected=${this.typing}
              .disabled=${this.busy && !this.typing}
              .busy=${this.busy && this.typing}
              @click=${() => this.#openTyped()}
            ></wt-choice-tile>
          </div>`
        : nothing
    }${typed ? this.#typedField() : nothing}${go}`;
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
    const approval = this.approval;
    const what = approval === null ? "" : this.#approvalWhat();
    const alternate = approvalOrRetry(approval, what, this.busy, this.retryPreview);
    return html`<wt-step-sheet
      open
      .anchor=${this.#placement.anchor(this.anchor)}
      .floor=${this.floor}
      .clear=${this.clear}
      heading=${this.#heading()}
      .nameDetail=${
        approval !== null
          ? what
          : step === "reasons" && this.backLabel === ""
            ? this.target.name
            : ""
      }
      aria-label=${approval === null && step === "how-much" ? t("comp.how_much") : nothing}
      back-label=${this.#backLabel()}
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
        approval === null && this.backLabel === "" && step === "reasons"
          ? html`<p data-discount-title>${this.target.name}</p>`
          : nothing
      }${
        alternate
          ? alternate
          : step === "reasons"
            ? this.#reasonsStep()
            : step === "few-words"
              ? this.#fewWordsStep()
              : this.#howMuchStep()
      }${approval === null && step === "reasons" ? formMessage(this.shownRefusal) : nothing}</wt-step-sheet
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-discount-sheet": TillDiscountSheet;
  }
}

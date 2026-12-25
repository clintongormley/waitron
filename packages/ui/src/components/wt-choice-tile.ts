import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, disabledStyles } from "../base-styles.js";
import { holdPressesWhileBusy } from "../busy-press.js";
import { delegatesFocusShadowRootOptions } from "../interactive.js";
import "./wt-icon.js";

@customElement("wt-choice-tile")
export class WtChoiceTile extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      button {
        --wt-choice-border-width: var(--wt-field-line-width);
        --wt-choice-border: var(--wt-color-border);
        --wt-choice-gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        display: flex;
        align-items: center;
        gap: var(--wt-choice-gap);
        inline-size: 100%;
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
        /* Padding gives back what a picked tile's thicker border takes, so picking moves nothing. */
        padding-block: calc(var(--wt-field-line-width-active) - var(--wt-choice-border-width));
        padding-inline: calc(
          var(--wt-space-4) - var(--wt-choice-border-width) - var(--wt-field-line-width)
        );
        border: var(--wt-choice-border-width) solid var(--wt-choice-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-size: var(--wt-font-size-lg);
        text-align: start;
        cursor: pointer;
      }

      button[aria-pressed="true"] {
        --wt-choice-border-width: var(--wt-field-line-width-active);
        --wt-choice-border: var(--wt-color-primary);
        background: var(--wt-color-surface-lifted);
      }

      button:disabled {
        ${disabledStyles}
      }

      button[aria-busy="true"] {
        cursor: progress;
      }

      :host([check-position="start"]) button {
        border-radius: calc(var(--wt-radius-md) + var(--wt-field-line-width-active));
      }

      :host([variant="pill"]) button {
        min-block-size: var(--wt-tap-min);
        padding-inline: var(--wt-space-4);
        border-radius: var(--wt-radius-full);
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
      }

      :host([variant="pill"]) button[aria-pressed="true"] {
        --wt-choice-border-width: var(--wt-field-line-width);
        --wt-choice-border: var(--wt-color-text);
        background: var(--wt-color-text);
        color: var(--wt-color-surface);
      }

      :host([size="row"]) button {
        min-block-size: var(--wt-menu-row-height);
        font-size: var(--wt-menu-row-label-size);
      }

      :host([size="large"]) button {
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-4) + var(--wt-space-1));
        padding-inline: calc(var(--wt-space-4) + var(--wt-space-1) - var(--wt-choice-border-width));
      }

      :host([size="large"]) [part="label"] {
        font-size: calc(var(--wt-font-size-xl) - var(--wt-space-1) / 2);
      }

      :host([size="large"]) [part="hint"] {
        font-size: var(--wt-font-size-lg);
      }

      .words {
        display: contents;
      }

      /* The label grows to fill its line, which pushes a hint that fits there to the end of the
         words, before any ›; a hint that does not fit starts the next line, at the label's left
         edge. */
      :host([size="row"]) .words {
        display: flex;
        flex: 1;
        flex-wrap: wrap;
        align-items: center;
        column-gap: var(--wt-choice-gap);
        min-inline-size: 0;
        /* Space for words that wrap; a one-line row stays at its minimum height. */
        padding-block: var(--wt-space-2);
      }

      :host([size="row"]) .text {
        flex: 1 1 auto;
      }

      /* At most half the space beside the icon, so a long hint, even one with no spaces, wraps
         beside the label instead of squeezing it or running past the row's edge. */
      :host([size="row"]) [part="hint"] {
        max-inline-size: 50%;
        overflow-wrap: anywhere;
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
        font-weight: var(--wt-font-weight-medium);
      }

      :host([size="row"]) button[data-hint-under] [part="hint"] {
        text-align: start;
      }

      [part="chevron"] {
        flex: none;
        color: var(--wt-color-text-muted);
      }

      :host([size="row"]) ::slotted(wt-icon) {
        flex: none;
        inline-size: var(--wt-menu-row-icon-size);
        block-size: var(--wt-menu-row-icon-size);
        color: var(--wt-color-primary-text);
      }

      /* The icon is centred on the words, so a hint under a one-line label centres it on the
         label and hint. A wrapped label instead puts the icon and the words at the top of one flex
         line, itself centred in the row, so the icon stays level with the label's first line with
         or without a hint. */
      :host([size="row"]) button[data-label-wraps] {
        flex-wrap: wrap;
        align-content: center;
      }

      :host([size="row"]) button[data-label-wraps] ::slotted(wt-icon) {
        align-self: flex-start;
        margin-block-start: calc(var(--wt-space-2) + (1lh - var(--wt-menu-row-icon-size)) / 2);
        /* So 1lh is the label's line, not the icon's own smaller font. */
        font: inherit;
      }

      .text {
        display: flex;
        flex: 1;
        flex-direction: column;
      }

      :host([check-position="none"]:not([size="row"], [variant="pill"])) [part="hint"] {
        min-inline-size: 0;
        overflow-wrap: break-word;
      }

      :host([check-position="none"]:not([size="row"], [variant="pill"]))
        button:not(:disabled)
        .text {
        flex: 0 1 max-content;
      }

      /* Start with room for the label and the widest hint word, and give the hint the rest. */
      :host([check-position="none"]:not([size="row"], [variant="pill"]))
        button:not(:disabled)
        [part="hint"] {
        flex: 1 1 min-content;
        max-inline-size: calc(100% - var(--wt-choice-gap) - 3ch);
        margin-inline-start: auto;
      }

      [part="label"] {
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }

      :host([label-weight="medium"]) button:not([aria-pressed="true"]) [part="label"] {
        font-weight: var(--wt-font-weight-medium);
      }

      /* A hidden bold copy shares the label's cell, so the label is as tall as its bold name in
         either weight and picking the tile cannot rewrap it. */
      :host([label-weight="medium"]) [part="label"] {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
      }

      :host([label-weight="medium"]) [part="label"] > * {
        grid-area: 1 / 1;
      }

      /* The label asks for its longest word's width, so a hint with no room beside that wraps under
         it. The space at the label's end also keeps a check in the tile's corner clear of it. No
         grid here: its column cannot both ask for that width and break a word wider than the tile. */
      :host([hint-drops]) .words {
        display: flex;
        flex: 1;
        flex-wrap: wrap;
        align-items: center;
        min-inline-size: 0;
        padding-block: calc(var(--wt-space-1) / 2);
      }

      :host([hint-drops]) .text {
        max-inline-size: 100%;
        padding-inline-end: var(--wt-choice-gap);
      }

      :host([hint-drops]) [part="label"] {
        display: block;
        position: relative;
        overflow-wrap: break-word;
      }

      :host([hint-drops]) [part="label"] > :not(.bold-room) {
        position: absolute;
        inset: 0;
      }

      :host([hint-drops]) [part="hint"] {
        max-inline-size: 100%;
        overflow-wrap: break-word;
        text-align: start;
      }

      .bold-room {
        visibility: hidden;
        font-weight: var(--wt-font-weight-bold);
      }

      [part="detail"] {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
        overflow-wrap: anywhere;
      }

      [part="hint"] {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        text-align: end;
      }

      :host([variant="pill"]) button[aria-pressed="true"] :is([part="detail"], [part="hint"]) {
        color: inherit;
      }

      :host([centered]) button {
        position: relative;
      }

      :host([centered]) [part="label"] {
        padding-inline: var(--wt-font-size-xl);
        text-align: center;
        /* Keep whole words in the tile's minimum width so a flex group can wrap the tile. */
        overflow-wrap: break-word;
      }

      :host([centered][check-position="hidden"]) [part="label"] {
        padding-inline: 0;
      }

      :host([centered]) [part="check"] {
        position: absolute;
        inset-inline-end: var(--wt-space-3);
      }

      [part="check"] {
        display: grid;
        place-items: center;
        inline-size: var(--wt-font-size-xl);
        flex: none;
        color: var(--wt-color-primary-text);
      }

      :host([round-check]) [part="check"] {
        border: var(--wt-field-line-width-active) solid var(--wt-color-field-line);
        border-radius: var(--wt-radius-full);
        block-size: var(--wt-font-size-xl);
      }

      :host([round-check]) button[aria-pressed="true"] [part="check"] {
        border-color: var(--wt-color-primary);
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }

      :host([round-check]) [part="check"] wt-icon {
        inline-size: var(--wt-font-size-sm);
        block-size: var(--wt-font-size-sm);
      }

      @media (forced-colors: active) {
        :host([round-check]) button[aria-pressed="true"] [part="check"] {
          border-color: Highlight;
          background: Highlight;
          color: HighlightText;
          forced-color-adjust: none;
        }
      }

      wt-icon {
        color: inherit;
      }
    `,
  ];

  @property() label = "";
  @property({ type: Boolean, reflect: true }) centered = false;
  /** Spoken instead of the label, hint and detail, for a tile whose label is a sign such as "…". */
  @property({ attribute: "accessible-name" }) accessibleName = "";
  @property() hint = "";
  @property({ attribute: false }) hintSuffix = "";
  /** Lets the hint start its own line under the label when the label's longest word has no room
   * beside it, on a default-size tile that shows whether it is picked. */
  @property({ type: Boolean, attribute: "hint-drops", reflect: true }) hintDrops = false;
  @property({ type: Boolean }) selected = false;
  @property({ type: Boolean }) disabled = false;
  /** Waiting on its own press: it keeps its focus but ignores taps, Enter and Space. */
  @property({ type: Boolean, reflect: true }) busy = false;
  @property({ reflect: true }) variant: "tile" | "pill" = "tile";
  /** `row` is an action row: at least the menu row's height, taller when its label wraps or its
   * hint drops under it, any leading icon at `--wt-menu-row-icon-size` in the primary text colour,
   * and a smaller medium hint at the end of the label's line or, when it has no room there, under
   * the label. `large` is a 64px tile with a 20px label and an `lg` hint at its end. */
  @property({ reflect: true }) size: "default" | "row" | "large" = "default";
  /** `medium` draws the label in the medium weight until the tile is picked, then bold, keeping
   * the bold name's room in both. */
  @property({ attribute: "label-weight", reflect: true }) labelWeight: "bold" | "medium" = "bold";
  /** `none` is an immediate action, with no pressed state unless the tile is a pill; `hidden`
   * keeps the pressed state and draws no tick. */
  @property({ attribute: "check-position", reflect: true }) checkPosition:
    "start" | "end" | "none" | "hidden" = "end";
  @property({ type: Boolean, attribute: "round-check", reflect: true }) roundCheck = false;
  /** Draws a › at a row's end, for a row that opens a further step. Rows only. */
  @property({ type: Boolean, reflect: true }) chevron = false;
  @property({ attribute: "aria-expanded" }) override ariaExpanded: string | null = null;

  /** Whether a row's label takes more than one line, which CSS cannot tell from a hint that
   * dropped under a one-line label. */
  @state() private labelWraps = false;
  /** Whether a row's hint has dropped under the label, which CSS cannot tell either. */
  @state() private hintUnder = false;
  /** No frame delay: `data-label-wraps` moves the icon and the row's line, and `data-hint-under`
   * the hint's lines within its box, never the label's size, so the observer cannot report its
   * own change as a loop. */
  readonly #labelResized = new ResizeObserver(() => this.#measureWords());

  constructor() {
    super();
    holdPressesWhileBusy(this, () => this.busy);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#watchLabel();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#labelResized.disconnect();
  }

  protected override updated(changed: PropertyValues<this>): void {
    // Observing again delivers a fresh reading. Each of these can change how many lines the
    // visible label takes, or whether the hint drops, while the label's box keeps its size, so
    // the observer would not fire.
    const remeasure = (
      ["size", "label", "labelWeight", "hint", "hintSuffix", "selected", "chevron"] as const
    ).some((key) => changed.has(key));
    if (remeasure && this.isConnected) this.#watchLabel();
  }

  #label(): HTMLElement {
    return this.renderRoot.querySelector<HTMLElement>('[part="label"]')!;
  }

  #watchLabel(): void {
    this.#labelResized.disconnect();
    if (this.size === "row") this.#labelResized.observe(this.#label());
    else this.labelWraps = this.hintUnder = false;
  }

  #measureWords(): void {
    const label = this.#label();
    const range = document.createRange();
    range.selectNodeContents(
      this.labelWeight === "medium" ? label.querySelector(":scope > :not(.bold-room)")! : label,
    );
    const tops = new Set(Array.from(range.getClientRects(), (line) => Math.round(line.top)));
    this.labelWraps = tops.size > 1;
    const hint = this.renderRoot.querySelector('[part="hint"]');
    this.hintUnder =
      hint !== null &&
      hint.getBoundingClientRect().top >=
        this.renderRoot.querySelector(".text")!.getBoundingClientRect().bottom - 0.5;
  }

  override render() {
    const suffix = this.hintSuffix
      ? html`<span part="hint-suffix">${this.hintSuffix}</span>`
      : nothing;
    const checkPosition = this.variant === "pill" ? "none" : this.checkPosition;
    const check = html`<span part="check" aria-hidden="true"
      >${this.selected ? html`<wt-icon name="choice-check" size="md"></wt-icon>` : nothing}</span
    >`;
    return html`<button
      part="button"
      type="button"
      ?disabled=${this.disabled}
      ?data-label-wraps=${this.labelWraps}
      ?data-hint-under=${this.hintUnder}
      aria-pressed=${this.variant === "tile" && checkPosition === "none" ? nothing : String(this.selected)}
      aria-expanded=${this.ariaExpanded ?? nothing}
      aria-label=${this.accessibleName || nothing}
      aria-busy=${this.busy ? "true" : nothing}
      aria-disabled=${this.busy ? "true" : nothing}
    >
      ${checkPosition === "start" ? check : nothing}
      <slot name="leading"></slot>
      <span class="words"
        ><span class="text"
          ><span part="label"
            >${
              this.labelWeight === "medium"
                ? html`<span>${this.label}</span
                    ><span class="bold-room" aria-hidden="true">${this.label}</span>`
                : this.label
            }</span
          ><span part="detail"><slot name="detail"></slot></span></span
        >${this.hint === "" ? nothing : html`<span part="hint">${this.hint}${suffix}</span>`}</span
      >
      ${checkPosition === "end" ? check : nothing}
      ${
        this.chevron && this.size === "row"
          ? html`<wt-icon
              part="chevron"
              name="chevron-right"
              size="lg"
              aria-hidden="true"
            ></wt-icon>`
          : nothing
      }
    </button>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-choice-tile": WtChoiceTile;
  }
}

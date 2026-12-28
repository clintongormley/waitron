import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { EMPTY_REQUIRED, fieldFeedbackStyles, requiredMarker } from "@waitron/ui-core/field-styles";
import { baseStyles, disabledStyles } from "../base-styles.js";
import { delegatesFocusShadowRootOptions, uniqueId } from "../interactive.js";
import "./wt-icon.js";

export interface SegmentedOption {
  value: string;
  label: string;
  detail?: string;
  icon?: string;
  inherited?: true;
  accessibleLabel?: string;
  attention?: boolean;
}

@customElement("wt-segmented-control")
export class WtSegmentedControl extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    css`
      /* Without min-width: 0, whole words hold a parent grid's column at their width, so the row
         never changes size when that parent narrows and is never measured again. */
      :host {
        display: block;
        min-width: 0;
        max-width: var(--wt-field-max-width);
      }
      .label,
      .hint {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .label {
        margin-block-end: var(--wt-space-2);
      }
      .hint,
      [data-error] {
        margin-block-start: var(--wt-space-2);
      }
      [data-error] {
        display: block;
        color: var(--wt-color-danger);
        font-size: var(--wt-font-size-sm);
      }
      .label:has(+ [aria-invalid="true"]) {
        color: var(--wt-color-danger);
      }
      [aria-invalid="true"] button {
        border-color: var(--wt-color-danger);
      }
      [role="radiogroup"] {
        display: inline-flex;
        max-width: 100%;
      }
      :host([fill]) [role="radiogroup"] {
        display: flex;
      }
      :host([scroll-overflow]) [role="radiogroup"] {
        overflow-x: auto;
        scroll-padding-inline-end: var(--wt-space-3);
        padding-block-end: var(--wt-space-1);
        margin-block-end: calc(-1 * var(--wt-space-1));
      }
      [data-scroll-labels]:not([data-measuring-scroll]) button {
        text-wrap: nowrap;
      }
      [data-more-choices] {
        --fade-towards: to right;
        mask-image: linear-gradient(
          var(--fade-towards),
          var(--wt-color-bg) calc(100% - var(--wt-space-3)),
          transparent
        );
      }
      [data-more-choices]:dir(rtl) {
        --fade-towards: to left;
      }
      :host([scroll-overflow]) button:focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      :host([equal-width]) [role="radiogroup"] {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(var(--wt-tap-min), 1fr);
      }
      :host([equal-width]) button {
        min-inline-size: 0;
        overflow-wrap: anywhere;
      }
      [role="radiogroup"][data-measuring] {
        width: min-content;
        max-width: none;
      }
      /* No min-width while whole words fit: a set one would let a choice shrink below its longest
         word, where flex otherwise keeps it (the strut below lifts it to the tap target). When they
         cannot fit side by side, data-squeezed sets one and breaks inside words, so the row can
         shrink to its space. */
      button {
        --wt-segmented-inline-padding: var(--wt-space-3);
        flex: 1 1 auto;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-segmented-inline-padding);
        border: 1px solid var(--wt-color-border);
        margin: 0;
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
        cursor: pointer;
      }
      :host(:not([scroll-overflow])) button {
        --wt-segmented-inline-padding: clamp(var(--wt-space-2), 1.6vw, var(--wt-space-3));
        text-wrap: balance;
      }
      [data-squeezed] button {
        min-width: var(--wt-tap-min);
        overflow-wrap: anywhere;
      }
      button::before {
        content: "";
        display: block;
        inline-size: calc(var(--wt-tap-min) - 2 * var(--wt-segmented-inline-padding));
      }
      button + button {
        border-inline-start-width: 0;
      }
      button:first-child {
        border-start-start-radius: var(--wt-radius-md);
        border-end-start-radius: var(--wt-radius-md);
      }
      button:last-child {
        border-start-end-radius: var(--wt-radius-md);
        border-end-end-radius: var(--wt-radius-md);
      }
      button[aria-checked="true"] {
        background: var(--wt-segmented-selected-fill, var(--wt-color-text));
        color: var(--wt-segmented-selected-ink, var(--wt-color-surface));
      }
      button:disabled {
        ${disabledStyles}
      }
      button:where([data-followed]) {
        outline: var(--wt-selected-ring);
        outline-offset: calc(-1 * var(--wt-field-line-width-active));
        color: var(--wt-color-primary-text);
      }
      button[aria-checked="true"]:has(+ button[data-followed]) {
        border-inline-end-color: transparent;
      }
      button:focus-visible + button[data-followed] {
        outline-offset: calc(-1 * var(--wt-space-2));
      }
      .inherit-label {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
      }
      .inherit-icon {
        flex: none;
        color: var(--wt-color-text-muted);
      }
      [aria-checked="true"] .inherit-icon {
        color: inherit;
      }
      .detail {
        display: block;
        color: var(--wt-color-text-muted);
      }
      /* The muted ink fails contrast on the selected fill in both themes. */
      [aria-checked="true"] .detail {
        color: inherit;
      }
      button:focus-visible {
        position: relative;
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      @media (forced-colors: active) {
        button[aria-checked="true"] {
          background: Highlight;
          color: HighlightText;
        }
        button:focus-visible {
          outline-color: Highlight;
        }
        button[data-followed]:not(:focus-visible) {
          outline-color: ButtonText;
        }
      }
    `,
  ];

  @property() name = "";
  @property() label = "";
  @property({ type: Boolean, attribute: "hide-label" }) hideLabel = false;
  @property() value = "";
  @property({ type: Boolean }) reselect = false;
  @property({ type: Boolean, attribute: "manual-activation" }) manualActivation = false;
  @property({ type: Boolean, attribute: "equal-width", reflect: true }) equalWidth = false;
  @property({ type: Boolean, attribute: "scroll-overflow", reflect: true }) scrollOverflow = false;
  @property({ type: Boolean, reflect: true }) fill = false;
  @property({ attribute: false }) options: readonly SegmentedOption[] = [];
  @property({ attribute: false }) inheritedValue?: string;
  @property({ attribute: "inherited-suffix" }) inheritedSuffix = "";
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: Boolean }) required = false;
  @property({ type: Boolean }) invalid = false;
  @property() error = "";
  @property() hint = "";
  readonly #hintId = uniqueId("wt-segmented-hint");
  readonly #errorId = uniqueId("wt-segmented-error");
  readonly #inheritedId = uniqueId("wt-segmented-inherited");
  /** A frame later: a change of size made inside a resize callback would be reported as a loop. */
  readonly #resized = new ResizeObserver(() => requestAnimationFrame(() => this.#fit()));

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#observe();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#resized.disconnect();
  }

  protected override firstUpdated(): void {
    this.#observe();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("options") || changed.has("equalWidth") || changed.has("scrollOverflow"))
      this.#fit();
    if (this.scrollOverflow && changed.has("value"))
      this.#revealOption(this.#optionButton(this.value));
  }

  #group(): HTMLElement {
    return this.renderRoot.querySelector<HTMLElement>('[role="radiogroup"]')!;
  }

  /** The row changes size with both its space and its text size. */
  #observe(): void {
    this.#resized.observe(this.#group());
  }

  /**
   * Squeezes the row when its whole words are wider than the space the control gets once squeezed.
   * Both widths are measured in the same state whatever the current one, so the answer cannot flip
   * back after it is applied; the space is read squeezed because whole words can widen a parent
   * that sizes itself to its content.
   */
  #fit(): void {
    const group = this.#group();
    if (this.scrollOverflow) {
      group.removeAttribute("data-squeezed");
      // Measure with wrapping allowed so a row that already fits keeps its layout.
      const offset = group.scrollLeft;
      group.setAttribute("data-measuring-scroll", "");
      const scrolls = group.scrollWidth > group.clientWidth;
      group.removeAttribute("data-measuring-scroll");
      group.toggleAttribute("data-scroll-labels", scrolls);
      if (scrolls) group.scrollLeft = offset;
      this.#showScrollCue(group);
      return;
    }
    group.removeAttribute("data-scroll-labels");
    group.removeAttribute("data-more-choices");
    if (this.equalWidth) {
      group.removeAttribute("data-squeezed");
      return;
    }
    group.toggleAttribute("data-squeezed", true);
    const space = this.getBoundingClientRect().width;
    group.toggleAttribute("data-squeezed", false);
    group.toggleAttribute("data-measuring", true);
    const wholeWords = group.getBoundingClientRect().width;
    group.toggleAttribute("data-measuring", false);
    group.toggleAttribute("data-squeezed", wholeWords > space + 0.5);
  }

  #showScrollCue(group: HTMLElement): void {
    const remaining = group.scrollWidth - group.clientWidth - Math.abs(group.scrollLeft);
    group.toggleAttribute("data-more-choices", remaining >= 1);
  }

  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus(options);
  }

  get focusedOption(): string | undefined {
    const focused = this.shadowRoot?.activeElement;
    return focused instanceof HTMLButtonElement ? focused.value : undefined;
  }

  focusOption(value: string): void {
    const button = this.#optionButton(value);
    button?.focus();
    if (this.scrollOverflow) this.#revealOption(button);
  }

  #optionButton(value: string): HTMLButtonElement | null {
    return (
      this.shadowRoot?.querySelector<HTMLButtonElement>(`button[value="${CSS.escape(value)}"]`) ??
      null
    );
  }

  #revealOption(button: HTMLButtonElement | null): void {
    if (!button) return;
    const group = this.#group();
    const endPadding = parseFloat(getComputedStyle(group).scrollPaddingInlineEnd) || 0;
    const position = {
      block: "nearest",
      inline: button.offsetWidth > group.clientWidth - endPadding ? "start" : "nearest",
      container: "nearest",
    } as const;
    button.scrollIntoView(position);
  }

  private choose(value: string, reselect = false): void {
    if (this.disabled || (!reselect && value === this.value)) return;
    this.value = value;
    this.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private keydown(event: KeyboardEvent, index: number): void {
    if (this.disabled) return;
    if (event.key === "Enter" || event.key === " ") {
      event.stopPropagation();
      return;
    }
    const last = this.options.length - 1;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = index === last ? 0 : index + 1;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = index === 0 ? last : index - 1;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const value = this.options[next]!.value;
    if (!this.manualActivation) this.choose(value);
    this.focusOption(value);
  }

  override render() {
    const selected = this.options.findIndex((option) => option.value === this.value);
    const tabbable = selected < 0 ? 0 : selected;
    const followed =
      this.value === "" && this.options[selected]?.inherited
        ? this.options.find((option) => option.value !== "" && option.value === this.inheritedValue)
        : undefined;
    const message = this.error === EMPTY_REQUIRED ? "" : this.error;
    const invalid = this.invalid || this.error !== "";
    const describedBy = [
      this.hint ? this.#hintId : "",
      message ? this.#errorId : "",
      followed ? this.#inheritedId : "",
    ]
      .filter(Boolean)
      .join(" ");
    return html`
      ${
        this.hideLabel
          ? nothing
          : html`<span class="label" part="label"
              >${this.label}${requiredMarker(this.required)}</span
            >`
      }
      <div
        role="radiogroup"
        part="choices"
        aria-label=${this.label}
        aria-describedby=${describedBy || nothing}
        aria-invalid=${invalid ? "true" : nothing}
        aria-required=${this.required ? "true" : nothing}
        @scroll=${this.scrollOverflow ? () => this.#showScrollCue(this.#group()) : nothing}
      >
        ${repeat(
          this.options,
          (option) => option.value,
          (option, index) =>
            html`<button
              part="button${index === selected ? " selected" : ""}${option.attention ? " attention" : ""}"
              type="button"
              role="radio"
              value=${option.value}
              aria-label=${option.accessibleLabel ?? nothing}
              aria-checked=${option.value === this.value}
              ?data-followed=${option === followed}
              aria-invalid=${invalid && index === tabbable ? "true" : nothing}
              tabindex=${index === tabbable ? 0 : -1}
              ?disabled=${this.disabled}
              @keydown=${(event: KeyboardEvent) => this.keydown(event, index)}
              @click=${(event: Event) => {
                event.stopPropagation();
                this.choose(option.value, this.reselect);
              }}
            >
              ${
                option.value === "" && option.inherited
                  ? html`<span class="inherit-label"
                      ><wt-icon
                        class="inherit-icon"
                        name="inherit"
                        size="sm"
                        aria-hidden="true"
                      ></wt-icon
                      >${option.label}</span
                    >`
                  : option.icon
                    ? html`<wt-icon name=${option.icon}></wt-icon> ${option.label}`
                    : option.label
              }${
                option.detail === undefined
                  ? nothing
                  : html`<span class="detail" part="detail">${option.detail}</span>`
              }
            </button>`,
        )}
      </div>
      ${this.hint ? html`<span id=${this.#hintId} class="hint">${this.hint}</span>` : nothing}
      ${message ? html`<span id=${this.#errorId} data-error>${message}</span>` : nothing}
      ${
        followed
          ? html`<span id=${this.#inheritedId} hidden
              >${followed.label}${this.inheritedSuffix ? `, ${this.inheritedSuffix}` : ""}</span
            >`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-segmented-control": WtSegmentedControl;
  }
}

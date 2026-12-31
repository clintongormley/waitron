import { LitElement, css, html, nothing, svg, type PropertyValues, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import {
  EMPTY_REQUIRED,
  boxedFieldStyles,
  fieldLabel,
  fieldLabelState,
  fieldStyles,
  inheritArrow,
  inheritedDescription,
  type InheritedFieldValue,
} from "../field-styles.js";
import { delegatesFocusShadowRootOptions, dispatchWtChange, uniqueId } from "../interactive.js";
import { formatDecimalInput, readDecimalInput } from "../decimal-input.js";
import { belongsToComposition } from "../submit-on-enter.js";
import "./wt-icon.js";

/** A password field that names no purpose holds a secret other than the person's sign-in, so the
 * browser is told not to fill the saved login into it. */
const DEFAULT_AUTOCOMPLETE: Readonly<Record<string, string>> = {
  password: "new-password",
  search: "off",
};

type PasswordVisibilityText = {
  show: string;
  hide: string;
  shown: string;
  hidden: string;
};

export type InputFieldDecoration = {
  fieldClass?: string;
  inputPart?: string;
  autocomplete?: string;
  placeholder?: string | typeof nothing;
  extraDescriptionIds?: string[];
  listbox?: {
    id: string;
    expanded: boolean;
    activeId?: string;
    onKeydown: (event: KeyboardEvent) => void;
    onBlur: () => void;
  };
  /** Give the end slot its own layout class so the shared overlay leaves it alone. */
  endClass?: string;
  end?: TemplateResult;
};

export type WtInputVariant = "filled" | "outlined";

@customElement("wt-input")
export class WtInput extends LitElement {
  // Delegates .focus() on the host to the inner <input> — a POS constantly needs to
  // programmatically focus a specific field.
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    fieldStyles,
    boxedFieldStyles,
    css`
      :host {
        display: block;
        max-width: var(--wt-field-max-width);
      }

      :host > .field-label {
        position: static;
        margin-block-end: var(--wt-space-1);
      }

      .field[data-suggestion]:not([data-disabled]) {
        --wt-color-field-label-focus: var(--wt-color-text-muted);
        --wt-color-field-fill: var(--wt-color-suggestion-fill);
        --wt-color-field-underline: var(--wt-color-suggestion-line);
      }

      .field.has-end {
        --end-space: calc(max(var(--wt-tap-min), var(--end-width, 0px)) + var(--wt-space-3));
      }

      .field.has-end .field-control {
        padding-inline-end: var(--end-space);
      }

      .field.has-end .field-label {
        inset-inline-end: var(--end-space);
      }

      .end {
        display: none;
        position: absolute;
        inset-block: 0;
        inset-inline-end: var(--wt-space-1);
        align-items: center;
      }

      .field.has-end .end {
        display: flex;
        max-width: calc(100% - var(--wt-tap-min) - 2 * var(--wt-space-3));
        height: max-content;
        margin-block: auto;
      }

      .field.has-end[data-compact] {
        --end-min-height: var(--wt-tap-min);
      }

      .field.has-end:not([data-boxed]) .field-control {
        min-height: max(var(--end-min-height, var(--wt-field-height)), var(--end-height, 0px));
      }

      .end wt-button:not(:defined) {
        visibility: hidden;
      }

      .end::slotted(wt-icon-button) {
        --wt-icon-tooltip-end: 1;
        --wt-color-surface: transparent;
        --wt-color-border: transparent;
      }

      .end svg {
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
        fill: none;
        stroke: currentColor;
      }

      .visibility-status {
        ${visuallyHiddenStyles}
      }

      .help-text {
        contain: inline-size;
        overflow-wrap: anywhere;
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      /* The inline padding gives back what a thicker border takes, so focus moves neither icon nor text. */
      :host([variant="outlined"]) .field {
        --wt-field-box-fill: var(--wt-color-bg);
        --wt-field-box-line-invalid: var(--wt-field-line-width);
        gap: var(--wt-space-2);
        height: var(--wt-tap-min);
        min-height: 0;
        padding-inline: calc(
          var(--wt-space-3) + var(--wt-field-line-width) - var(--wt-field-box-line)
        );
        color: var(--wt-color-text-muted);
      }

      :host([variant="outlined"]) .field[data-search] {
        --wt-field-box-fill: var(--wt-color-surface);
      }

      .field[data-search] .field-control {
        font-size: max(var(--wt-search-min-text-size), var(--wt-text-control-font-size));
      }

      .field[data-search] .field-control::placeholder {
        font-size: var(--wt-search-hint-font-size);
      }

      :host([variant="outlined"])
        .field[data-search]:not(:focus-within, [data-invalid], [data-disabled]) {
        border-color: var(--wt-color-field-line);
      }

      [data-search] .field-control::-webkit-search-cancel-button {
        appearance: none;
      }

      .search-icon {
        flex: none;
        width: calc(var(--wt-font-size-lg) * 4 / 3);
        height: calc(var(--wt-font-size-lg) * 4 / 3);
        color: inherit;
      }

      .clear-search {
        --wt-action-text: var(--wt-color-primary-text);
      }

      .clear-search wt-icon {
        width: var(--wt-font-size-xl);
        height: var(--wt-font-size-xl);
        color: inherit;
      }

      :host([variant="outlined"]) .field:is(:focus-within, [data-active]) {
        color: var(--wt-color-text);
      }

      /* The transparent input runs under the border to the field's outer edge on both block sides,
         so it stays a full tap target at every border width. Its inline padding stays: the end
         action and the price field's currency sign reserve their room there. */
      :host([variant="outlined"]) .field-control {
        height: calc(100% + 2 * var(--wt-field-box-line));
        min-height: 0;
        margin-block: calc(-1 * var(--wt-field-box-line));
        padding-block: 0;
      }

      :host([variant="outlined"]) .field:not([data-disabled]) .field-control {
        color: var(--wt-color-text);
      }

      /* Reaching the outer edge at its end too, the input's end padding and the end action measure
         from where they do in the filled field. */
      :host([variant="outlined"]) .field > .field-control {
        flex: 1 1 0;
        width: auto;
        margin-inline-end: calc(-1 * (var(--wt-space-3) + var(--wt-field-line-width)));
        padding-inline-start: 0;
      }

      :host([variant="outlined"]) .end {
        inset-block: calc(-1 * var(--wt-field-box-line));
        inset-inline-end: calc(var(--wt-space-1) - var(--wt-field-box-line));
      }

      :host([dashed]) .field[data-boxed][data-empty]:not(:focus-within, [data-active]) {
        border-style: dashed;
      }

      /* In the flow, so the inherited arrow follows the start icon instead of sitting on it. */
      :host([variant="outlined"]) .field > .inherit-cue {
        position: static;
        order: -1;
      }

      ::slotted([slot="start"]) {
        flex: none;
        order: -2;
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
        color: inherit;
      }

      @media (forced-colors: active) {
        :host([variant="outlined"]) .field[data-invalid] {
          --wt-field-box-line: var(--wt-field-line-width-active);
        }

        :host([variant="outlined"]) .field[data-invalid]:is(:focus-within, [data-active]) {
          --wt-field-box-line: calc(2 * var(--wt-field-line-width-active));
        }
      }
    `,
  ];

  @property() value = "";
  @property() label = "";
  @property() suggestion = "";
  @property() name = "";
  @property() type = "text";
  @property({ attribute: "inputmode" }) override inputMode = "";
  @property({ attribute: "decimal-locale" }) decimalLocale = "";
  @property() autocomplete = "";
  /** HTML reads `spellcheck="false"` as off; a plain Lit Boolean would read any present attribute as on. */
  @property({ converter: { fromAttribute: (value: string | null) => value !== "false" } })
  override spellcheck = true;
  /** HTML reads `autocorrect="off"` as off; a plain Lit Boolean would read any present attribute as on. */
  @property({ converter: { fromAttribute: (value: string | null) => value !== "off" } })
  override autocorrect = true;
  @property() override autocapitalize = "";
  @property() placeholder = "";
  /** Localized name for the outlined search field’s clear action. */
  @property({ attribute: "clear-label" }) clearLabel = "";
  @property({ attribute: false }) inherited?: InheritedFieldValue;
  @property({ type: Number }) maxlength?: number;
  @property({ type: Number }) step?: number;
  @property() error = "";
  @property() badInputMessage = "";
  /** Shown as the placeholder unless one is given, and kept as the input's description because a
   * placeholder disappears once the field holds a value. */
  @property() hint = "";
  @property({ attribute: "help-text" }) helpText = "";
  @property({ type: Boolean, reflect: true }) required = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  /** Shows a value that cannot be typed over, drawn as an editable field rather than a disabled one. */
  @property({ type: Boolean, reflect: true }) readonly = false;
  @property({ type: Boolean, reflect: true }) invalid = false;
  /** Drawn as focused without having focus: the field an on-screen keypad types into. */
  @property({ type: Boolean, reflect: true }) active = false;
  @property({ type: Boolean, attribute: "label-above" }) labelAbove = false;
  /** Names the input by `label` without drawing it, and makes the field compact. */
  @property({ type: Boolean, attribute: "hide-label" }) hideLabel = false;
  /** Outlined is the search field look: it never draws its label, which still names the input, and
   * shows a `start` slot before the text. */
  @property({ reflect: true }) variant: WtInputVariant = "filled";
  /** Outlined only: the border is dashed while the field is empty and unfocused, as an invitation. */
  @property({ type: Boolean, reflect: true }) dashed = false;
  /** Localized action and announcement text opts a password field into the fallback end action. */
  @property({ attribute: false }) passwordVisibility?: PasswordVisibilityText;
  @state() protected hasEnd = false;
  @state() private visibility?: "shown" | "hidden";
  #typedValue?: string;

  // Unnamed legacy fields retain a generated id. Named fields use the semantic name for both native
  // attributes, so consumers never have to infer "email" from "wt-input-2". Each input owns its own
  // shadow root, so repeated names do not collide with another field's label association.
  private readonly generatedInputId = uniqueId(this.localName);
  private readonly errorId = uniqueId(`${this.localName}-error`);
  private readonly suggestionId = uniqueId(`${this.localName}-suggestion`);
  private readonly hintId = uniqueId(`${this.localName}-hint`);

  protected get inputLocale(): string {
    return this.decimalLocale;
  }

  protected formatInputValue(value: string): string {
    return formatDecimalInput(value, this.inputLocale);
  }

  protected get fieldDecoration(): InputFieldDecoration | undefined {
    return undefined;
  }

  private readonly inheritedId = uniqueId("wt-input-inherited");

  private requestUpdateForInput() {
    if (this.error === EMPTY_REQUIRED) this.requestUpdate();
  }

  protected readInputValue(input: HTMLInputElement): string {
    return this.inputLocale ? readDecimalInput(input, this.inputLocale) : input.value;
  }

  private onInput(event: Event, input = event.target as HTMLInputElement): void {
    const locale = this.inputLocale;
    this.value = this.readInputValue(input);
    if (!this.value) this.maskPassword();
    if (locale || this.badInputMessage) this.requestUpdate();
    dispatchWtChange(this, event, { value: this.value });
    // A host may put back its own form of what was typed, such as a key in groups of four.
    this.#typedValue = this.value;
    if (!this.value) this.maskPassword();
    this.afterInput();
  }

  protected afterInput(): void {}

  private endObserver?: ResizeObserver;

  private onEndSlotChange(event: Event): void {
    const slot = event.target as HTMLSlotElement;
    this.hasEnd = slot.assignedElements().length > 0;
    if (this.hasEnd && !this.endObserver && slot.classList.contains("end")) {
      const field = slot.closest<HTMLElement>(".field")!;
      this.endObserver = new ResizeObserver(([entry]) => {
        field.style.setProperty("--end-height", `${entry.contentRect.height}px`);
        field.style.setProperty("--end-width", `${entry.contentRect.width}px`);
      });
      this.endObserver.observe(slot);
    }
    if (this.hasEnd) this.maskPassword();
  }

  private get sharedSearch(): boolean {
    return this.variant === "outlined" && this.type === "search" && this.clearLabel !== "";
  }

  private onSearchKeydown(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    if (event.key !== "Escape" || belongsToComposition(event) || input.readOnly || !input.value)
      return;
    event.preventDefault();
    this.clearSearch(event);
  }

  private clearSearch(event: Event): void {
    const input = this.shadowRoot!.querySelector("input")!;
    input.value = "";
    input.focus();
    this.onInput(event, input);
  }

  private get visibilityText(): PasswordVisibilityText | undefined {
    return this.type === "password" && !this.inputLocale ? this.passwordVisibility : undefined;
  }

  /** Hides a shown password, for a host whose clearing may leave the value as it was. */
  maskPassword(): void {
    if (this.visibility === "shown") this.visibility = "hidden";
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const text = this.visibilityText;
    // Importing a plain wt-input must not register an unrelated element.
    if ((text || this.sharedSearch) && !customElements.get("wt-button"))
      void import("./wt-button.js");
    // Replacing the value or taking away its hide action must leave it masked.
    if (this.disabled || !text || (changed.has("value") && this.value !== this.#typedValue))
      this.maskPassword();
    this.#typedValue = undefined;
  }

  private togglePassword(): void {
    this.visibility = this.visibility === "shown" ? "hidden" : "shown";
  }

  /** Selects the whole value, so typing replaces it. Does nothing before the first render. */
  select(): void {
    this.shadowRoot?.querySelector("input")?.select();
  }

  protected renderInheritedCue(): TemplateResult {
    return inheritArrow();
  }

  protected renderFieldContents(
    label: TemplateResult | typeof nothing,
    input: TemplateResult,
    end: TemplateResult,
  ): TemplateResult {
    return html`${label}${input}${end}`;
  }

  override render() {
    const decoration = this.fieldDecoration;
    const listbox = decoration?.listbox;
    const locale = this.inputLocale;
    // Native date and time inputs can display a partial value while reporting an empty string.
    const message =
      this.error !== EMPTY_REQUIRED
        ? this.error
        : this.value || this.shadowRoot?.querySelector("input")?.validity.badInput
          ? this.badInputMessage
          : "";
    const description = this.helpText || this.hint;
    const inherited = this.inherited?.value ? this.inherited : undefined;
    const inherits = inherited !== undefined && this.value === "";
    const describedBy = [
      ...(description ? [this.hintId] : []),
      ...(this.suggestion ? [this.suggestionId] : []),
      ...(inherits ? [this.inheritedId] : []),
      ...(message ? [this.errorId] : []),
      ...(decoration?.extraDescriptionIds ?? []),
    ];
    const inputId = this.name || this.generatedInputId;
    const labelState = fieldLabelState({
      value: this.value,
      hint: description,
      placeholder: inherited?.value ?? this.placeholder,
      type: this.type,
    });
    const outlined = this.variant === "outlined";
    const search = this.sharedSearch;
    const clearSearch = search && this.value !== "" && !this.disabled && !this.readonly;
    const hideLabel = this.hideLabel || outlined;
    const showLabel = this.label !== "" && !hideLabel;
    const passwordVisibility = this.visibilityText;
    const revealed = this.visibility === "shown";
    const hasEnd =
      !decoration?.endClass &&
      (this.hasEnd || passwordVisibility || clearSearch || decoration?.end);
    const fieldClass = decoration?.fieldClass || (hasEnd ? "has-end" : undefined);
    const label = showLabel ? fieldLabel(inputId, this.label, this.required) : nothing;
    const placeholder =
      decoration?.placeholder ?? inherited?.value ?? (this.placeholder || this.hint);
    const input = html`
      <input
        class="field-control"
        id=${inputId}
        part=${decoration?.inputPart ?? "native"}
        name=${this.name || nothing}
        .value=${locale ? live(this.formatInputValue(this.value)) : this.badInputMessage ? live(this.value) : this.value}
        type=${locale || revealed ? "text" : this.type}
        inputmode=${this.inputMode || (locale ? "decimal" : nothing)}
        autocomplete=${decoration?.autocomplete ?? (this.autocomplete || DEFAULT_AUTOCOMPLETE[this.type] || nothing)}
        autocapitalize=${this.autocapitalize || (search ? "none" : nothing)}
        autocorrect=${search || !this.autocorrect ? "off" : nothing}
        spellcheck=${search || !this.spellcheck ? "false" : nothing}
        placeholder=${placeholder}
        maxlength=${this.maxlength ?? nothing}
        step=${this.step ?? nothing}
        aria-label=${hideLabel ? this.label || (search && (this.placeholder || this.hint)) || nothing : nothing}
        ?required=${this.required}
        ?disabled=${this.disabled}
        ?readonly=${this.readonly}
        aria-invalid=${this.invalid || this.error !== ""}
        aria-describedby=${describedBy.length ? describedBy.join(" ") : nothing}
        role=${listbox ? "combobox" : nothing}
        aria-autocomplete=${listbox ? "list" : nothing}
        aria-expanded=${listbox ? String(listbox.expanded) : nothing}
        aria-controls=${listbox?.id ?? nothing}
        aria-activedescendant=${listbox?.activeId ?? nothing}
        @input=${this.onInput}
        @keyup=${this.badInputMessage ? this.requestUpdateForInput : nothing}
        @focusout=${this.badInputMessage ? this.requestUpdateForInput : nothing}
        @keydown=${listbox?.onKeydown ?? (search ? this.onSearchKeydown : nothing)}
        @blur=${listbox?.onBlur}
      />
      ${inherited && !inherited.inTable ? this.renderInheritedCue() : nothing}
    `;
    const end = html`
      <slot class=${decoration?.endClass ?? "end"} name="end" @slotchange=${this.onEndSlotChange}>
        ${
          passwordVisibility && !this.hasEnd
            ? html`<wt-button
                variant="ghost"
                shape="round"
                aria-label=${revealed ? passwordVisibility.hide : passwordVisibility.show}
                ?disabled=${this.disabled}
                @click=${this.togglePassword}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M1 8s2.5-4 7-4 7 4 7 4-2.5 4-7 4-7-4-7-4Z"></path>
                  <circle cx="8" cy="8" r="2"></circle>
                  ${revealed ? svg`<path d="m2 2 12 12"></path>` : nothing}
                </svg>
              </wt-button>`
            : clearSearch
              ? html`<wt-button
                  class="clear-search"
                  variant="ghost"
                  shape="round"
                  aria-label=${this.clearLabel}
                  @click=${this.clearSearch}
                >
                  <wt-icon name="search-clear" aria-hidden="true"></wt-icon>
                </wt-button>`
              : (decoration?.end ?? nothing)
        }
      </slot>
    `;
    return html`
      ${this.labelAbove ? label : nothing}
      <div class="row">
        <div
          class=${fieldClass ? `field ${fieldClass}` : "field"}
          part="field"
          data-label=${labelState}
          ?data-suggestion=${!!this.suggestion}
          ?data-invalid=${this.invalid || this.error !== ""}
          ?data-active=${this.active}
          ?data-disabled=${this.disabled}
          ?data-compact=${!showLabel || this.labelAbove}
          ?data-boxed=${outlined}
          ?data-search=${search}
          ?data-empty=${this.value === ""}
        >
          ${
            outlined
              ? html`<slot name="start"
                  >${search ? html`<wt-icon class="search-icon" name="menu-search"></wt-icon>` : nothing}</slot
                >`
              : nothing
          }${this.renderFieldContents(this.labelAbove ? nothing : label, input, end)}
        </div>
        <slot name="help"></slot>
      </div>
      ${
        passwordVisibility
          ? html`<span class="visibility-status" role="status"
              >${this.visibility ? passwordVisibility[this.visibility] : nothing}</span
            >`
          : nothing
      }
      ${this.suggestion ? html`<span hidden id=${this.suggestionId}>${this.suggestion}</span>` : nothing}
      ${description ? html`<p id=${this.hintId} class=${this.helpText ? "help-text" : "hint"} part=${this.helpText ? "help-text" : nothing} data-hint>${description}</p>` : nothing}
      ${inherits ? inheritedDescription(this.inheritedId, typeof placeholder === "string" ? placeholder : inherited.value, inherited.suffix) : nothing}
      ${message ? html`<p id=${this.errorId} class="error" part="error" data-error>${message}</p>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-input": WtInput;
  }
}

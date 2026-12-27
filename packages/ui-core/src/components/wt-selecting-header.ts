import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { actionChoiceStyles, actionDividerStyles } from "../action-choice-styles.js";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import { belongsToComposition } from "../submit-on-enter.js";
import { tickBox, tickBoxStyles } from "../tick-box.js";
import type { WtButton } from "./wt-button.js";
import "./wt-button.js";
import "./wt-spinner.js";

export interface SelectingAction {
  id: string;
  label: string;
  /** At most one action of a bar is. */
  destructive?: boolean;
  disabled?: boolean;
  loading?: boolean;
}

/** What the bar asks of `wt-row-actions`, the menu behind More. This package has no such element:
 * `packages/ui` registers it, and a bar on a page without it never folds. */
interface MoreMenu extends LitElement {
  hide(options?: { restoreFocus?: boolean }): void;
}

export function selectionEscape(event: KeyboardEvent, cancel: () => void): void {
  if (event.key !== "Escape" || event.defaultPrevented || belongsToComposition(event)) return;
  event.preventDefault();
  event.stopPropagation();
  cancel();
}

/** A label's counted words with their comma, and what follows it: the only place the number may
 * take a second line. */
const splitLabel = (label: string): [counted: string, outOfSight: string] => {
  const comma = label.indexOf(", ");
  return comma < 0 ? [label, ""] : [label.slice(0, comma + 1), label.slice(comma + 2)];
};

// Computed widths, unlike getBoundingClientRect, ignore ancestor transforms.
const pixels = (style: CSSStyleDeclaration, ...names: string[]): number =>
  names.reduce((sum, name) => sum + parseFloat(style.getPropertyValue(name)), 0);
const widthOf = (el: Element): number => pixels(getComputedStyle(el), "width");
const marginsOf = (el: Element): number =>
  pixels(getComputedStyle(el), "margin-left", "margin-right");

type Control = HTMLElement & { disabled?: boolean };
const canHoldFocus = (control: Control): boolean =>
  control.isConnected && !control.inert && !control.disabled;

@customElement("wt-selecting-header")
export class WtSelectingHeader extends LitElement {
  static override styles = [
    baseStyles,
    tickBoxStyles,
    css`
      :host {
        display: block;
      }

      :host([open]) {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        height: calc(var(--wt-tap-min) + var(--wt-space-3));
        padding: 0 var(--wt-space-4) 0 var(--wt-space-3);
        /* The colour of a ticked dish on the till's order. */
        background: var(--wt-color-surface-lifted);
        color: var(--wt-color-text);
      }

      .chosen {
        display: flex;
        align-items: center;
        min-inline-size: 0;
      }

      .title:first-child {
        margin-inline-start: var(--wt-space-1);
      }

      .title {
        min-width: 0;
      }

      .title,
      .words {
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }

      .visually-hidden {
        ${visuallyHiddenStyles}
      }

      wt-button {
        flex: none;
      }

      wt-button[part="cancel"] {
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-padding: 0 var(--wt-space-1) 0 var(--wt-space-2);
      }

      :host([layout="dashboard"][open]) {
        position: sticky;
        inset-block-start: 0;
        /* Stay above the table's sticky headings and pinned action cells when the pane scrolls. */
        z-index: 4;
        gap: var(--wt-space-1);
        block-size: auto;
        margin-block-end: var(--wt-space-3);
        padding: var(--wt-space-1);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-row-selected);
        /* Rows passing under a stuck bar would show in its rounded corners. */
        box-shadow: 0 0 0 var(--wt-space-1) var(--wt-form-actions-surface, var(--wt-color-bg));
      }

      :host([layout="dashboard"]) .title {
        display: grid;
        align-content: center;
      }

      :host([layout="dashboard"]) :is(.title, .words) {
        font-variant-numeric: tabular-nums;
      }

      /* The bar's height never depends on what is folded: a page whose scroll bar came and went
         with it would fold and unfold for ever. */
      :host([layout="dashboard"]) .title:has(.out-of-sight) {
        min-block-size: 2lh;
      }

      .counted,
      .out-of-sight {
        text-wrap: nowrap;
      }

      .title[data-width-label] > span,
      .title[data-width-label]::after {
        grid-area: 1 / 1;
      }

      .title[data-width-label]::after {
        content: attr(data-width-label);
        min-inline-size: 0;
        overflow: clip;
        visibility: hidden;
        text-wrap: nowrap;
      }

      .actions {
        display: flex;
        flex: 1 0 auto;
        align-items: center;
        gap: var(--wt-space-2);
        margin-inline-start: var(--wt-space-1);
      }

      .actions[data-folded] {
        justify-content: flex-end;
      }

      .actions > [data-destructive] {
        margin-inline-start: auto;
      }

      /* Parked at the bar's right edge: measured at its full width, and never widens the page. */
      .actions > [inert],
      .words {
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
        inline-size: max-content;
        visibility: hidden;
      }

      /* As wide as the bar, and watched in its place: a tight bar whose words wrap grows taller, and
         would otherwise report itself inside its own observer's turn. */
      .room {
        position: absolute;
        inset-inline: 0;
      }

      .words {
        display: grid;
        text-wrap: nowrap;
      }

      .words::before {
        content: attr(data-counted);
      }

      .words::after {
        content: attr(data-out-of-sight);
      }

      /* Too long even with everything folded: the word after the number's first word is cut, then an
         only button's words take more than one line, then that button takes a line of its own. */
      :host([data-tight]) {
        flex-wrap: wrap;
        justify-content: flex-end;
      }

      :host([data-tight]) :is(.chosen, .title) {
        flex: 1;
        min-inline-size: auto;
      }

      :host([data-tight]) .title::after {
        display: none;
      }

      :host([data-tight]) .out-of-sight {
        text-wrap: wrap;
      }

      /* Within a word only where a whole one would stand outside the bar. */
      :host([data-tight]) :is(.actions, .chosen:has(~ [data-folded]) .out-of-sight) {
        overflow-wrap: anywhere;
        hyphens: auto;
      }

      /* Where not even the dots fit beside the first word, the rest goes to a line that is not
         shown, rather than leave a piece of them. */
      :host([data-tight]) .counted {
        display: flex;
        flex-wrap: wrap;
        block-size: 1lh;
        overflow: clip;
      }

      :host([data-tight]) .rest {
        /* A basis, not a least width: that would hold the room even once this has left the line. */
        flex: 1 1 max(var(--wt-space-5), var(--wt-font-size-md));
        contain: inline-size;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* Without it the space before the word would start a line, and go. */
      :host([data-tight]) .rest::before {
        content: "";
        display: inline-block;
      }

      :host([data-tight]) :is(.actions, .actions > [data-test]) {
        flex: 0 1 auto;
      }

      /* It takes the room its words need before the number does, and leaves the line where a few
         letters of large text would not fit. */
      :host([data-tight]) .actions:not([data-folded]) {
        flex: 9999 0 calc(5 * var(--wt-font-size-md));
        max-inline-size: max-content;
      }

      :host([data-tight]) .actions:not(:has(*)) {
        display: none;
      }

      .all {
        position: relative;
        flex: none;
        display: grid;
        place-items: center;
        inline-size: var(--wt-tap-min);
        block-size: var(--wt-tap-min);
        cursor: pointer;
        margin-inline: calc((var(--wt-space-5) - var(--wt-tap-min)) / 2 + var(--wt-space-2));
      }

      .all input {
        position: absolute;
        inset: 0;
        inline-size: 100%;
        block-size: 100%;
        margin: 0;
        opacity: 0;
        cursor: inherit;
      }

      .all:has(input:disabled) {
        cursor: not-allowed;
        opacity: var(--wt-opacity-disabled);
      }

      .all .tick-box {
        pointer-events: none;
      }

      .all .tick-box:not([data-ticked]) {
        background: var(--wt-color-surface);
      }

      .all input:focus-visible + .tick-box {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      .actions > wt-button,
      wt-spinner[slot="trigger"] {
        /* The circle stays 18 px, so large text keeps the room for the words. */
        --wt-font-size-lg: calc(var(--wt-space-4) + var(--wt-space-1) / 2);
      }

      /* At rest, an action's sides hold what a running one shows between narrower sides: the
         spinner and its gap. */
      .actions > wt-button {
        --running-side: calc(var(--wt-space-1) + var(--wt-field-line-width));
        --wt-action-padding: 0
          calc(var(--running-side) + (var(--wt-font-size-lg) + var(--wt-space-1)) / 2);
      }

      .actions > wt-button[loading] {
        --wt-action-padding: 0 var(--running-side);
      }

      .actions > wt-button[loading]::part(button) {
        gap: var(--wt-space-1);
      }

      .actions > wt-button[variant="danger"] {
        --wt-action-background: var(--wt-color-surface);
        --wt-action-hover: var(--wt-color-surface);
        --wt-action-danger-text: var(--wt-color-danger);
        --wt-action-border: var(--wt-field-line-width) solid var(--wt-color-danger);
        --wt-action-disabled-opacity: 0.7;
      }

      /* With very large text its icon stands taller than the other buttons, which must not show in
         the bar's height. */
      wt-row-actions {
        margin-block: calc(-1 * var(--wt-space-1));
      }

      wt-row-actions::part(trigger) {
        background: var(--wt-color-surface);
        border: var(--wt-field-line-width) solid var(--wt-color-border);
      }

      /* It takes the room of the dots it replaces, so that More keeps its size. */
      wt-spinner[slot="trigger"] {
        --wt-spinner-arc: currentColor;
        --wt-spinner-track: var(--wt-color-spinner-track);
        --inset: calc((var(--wt-font-size-md) - var(--wt-font-size-lg)) / 2);
        margin: var(--inset);
        vertical-align: var(--inset);
      }

      ${actionChoiceStyles}

      [data-row-choice]:enabled:is(:hover, :focus-visible) {
        background: var(--wt-color-field-fill);
      }

      [data-row-choice][data-destructive] {
        color: var(--wt-color-danger);
      }

      [data-row-choice]:disabled {
        color: var(--wt-color-text-muted);
        cursor: not-allowed;
      }

      hr {
        ${actionDividerStyles}
      }

      @media (forced-colors: active) {
        :host([open]) {
          border-block-end: var(--wt-field-line-width) solid CanvasText;
        }
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;

  @property() label = "";

  @property({ attribute: "cancel-label" }) cancelLabel = "";

  @property({ attribute: "cancel-accessible-label" }) cancelAccessibleLabel = "";

  @property({ reflect: true }) layout: "till" | "dashboard" = "till";
  @property({ attribute: "more-label" }) moreLabel = "";
  @property({ attribute: false }) countWidthLabel = "";
  @property({ attribute: false }) actions: readonly SelectingAction[] = [];
  @property({ type: Boolean, attribute: "cancel-disabled" }) cancelDisabled = false;
  /** Names the tick box for all; without it the dashboard layout has no box. */
  @property({ attribute: "select-all-label" }) selectAllLabel = "";
  @property({ type: Number, attribute: "selected-count" }) selectedCount = 0;
  /** Every row that can be ticked, loaded or not. A greyed row does not count. */
  @property({ type: Number, attribute: "selectable-count" }) selectableCount = 0;
  /** How many ordinary actions stand in the bar; the rest, and every destructive one, are under
   * More. Infinity while nothing is folded. */
  @state() private kept = Infinity;

  /** The control that had focus as an update began, and how many actions stood in the bar then. */
  #held: { control: Control; kept: number } | null = null;
  #folded: Promise<void> = Promise.resolve();
  readonly #widths = new ResizeObserver(() => this.#fold());
  #watched = new Set<Element>();

  get #folds(): boolean {
    return this.open && this.layout === "dashboard";
  }

  get #ordered(): SelectingAction[] {
    return [
      ...this.actions.filter((action) => !action.destructive),
      ...this.actions.filter((action) => action.destructive),
    ];
  }

  get #buttons(): WtButton[] {
    return [...this.renderRoot.querySelectorAll<WtButton>(".actions > wt-button")];
  }

  get #more(): MoreMenu | null {
    return this.renderRoot.querySelector("wt-row-actions");
  }

  override willUpdate(changed: PropertyValues): void {
    const control = this.shadowRoot?.activeElement as Control | null | undefined;
    if (control)
      this.#held ??= { control, kept: (changed.get("kept") as number | undefined) ?? this.kept };
  }

  override updated(changed: PropertyValues): void {
    // What is folded changes no width. Looking again after folding would hang the page if it did.
    if (changed.has("kept") && changed.size === 1) void this.#keepFocus();
    else if (this.#folds) this.#folded = this.#foldOnceDrawn();
    else {
      this.#held = null;
      this.#watch([]);
      this.removeAttribute("data-tight");
    }
  }

  /** Resolves once the bar has folded, so a page that waits for it measures and focuses its final
   * layout. */
  protected override async getUpdateComplete(): Promise<boolean> {
    const settled = await super.getUpdateComplete();
    const folded = this.#folded;
    await folded;
    return this.isUpdatePending || folded !== this.#folded ? this.getUpdateComplete() : settled;
  }

  async #foldOnceDrawn(): Promise<void> {
    const controls = this.renderRoot.querySelectorAll<LitElement>("wt-button, wt-row-actions");
    await Promise.all([...controls].map((control) => control.updateComplete));
    // It may have closed meanwhile.
    if (this.isUpdatePending || !this.isConnected || !this.#folds) return;
    this.#fold();
    if (!this.isUpdatePending) void this.#keepFocus();
    this.#watch([...controls, ...this.renderRoot.querySelectorAll(".room, .words")]);
  }

  /** Leaves alone what is watched already: watching it anew reports it once more, and inside the
   * observer's own turn the browser calls that a loop. */
  #watch(parts: Element[]): void {
    const now = new Set(parts);
    for (const part of this.#watched) if (!now.has(part)) this.#widths.unobserve(part);
    for (const part of now) if (!this.#watched.has(part)) this.#widths.observe(part);
    this.#watched = now;
  }

  /** Every part is in the page at its full width whatever is folded, so one look decides. */
  #fold(): void {
    // A hidden bar says nothing about the pane it will be shown in, so it keeps what it had.
    if (this.isUpdatePending || !this.clientWidth) return;
    const find = (selector: string) => this.renderRoot.querySelector(selector)!;
    const style = getComputedStyle(this);
    const gap = pixels(style, "column-gap");
    const all = this.renderRoot.querySelector(".all");
    const room =
      pixels(style, "width") -
      pixels(style, "padding-left", "padding-right") -
      widthOf(find('[part="cancel"]')) -
      gap -
      (all ? widthOf(all) + marginsOf(all) : 0) -
      marginsOf(find(".title")) -
      gap -
      marginsOf(find(".actions"));
    const [now = 0, ...reserved] = [...this.renderRoot.querySelectorAll(".words")].map(widthOf);
    const between = pixels(getComputedStyle(find(".actions")), "column-gap");
    // An only button narrower than its words has left room for the number's first word alone, so
    // the full number does not fit beside it either.
    const buttons = this.#buttons.map(widthOf);
    const more = this.#more && widthOf(this.#more);
    const fits = (kept: number, number: number): boolean => {
      const shown = buttons.slice(0, kept);
      if (kept !== Infinity) shown.push(more!);
      const actions = shown.reduce((sum, width) => sum + width + between, -between);
      // Widths come in 64ths of a pixel, so a sum that just fits can come out a little over.
      return number + actions <= room + 0.05;
    };
    const choices = [Infinity];
    if (more !== null) {
      const ordinary = this.actions.filter((action) => !action.destructive).length;
      for (let kept = ordinary - 1; kept >= 0; kept--) choices.push(kept);
    }
    const last = choices.at(-1)!;
    this.kept = choices.find((kept) => fits(kept, Math.max(now, ...reserved))) ?? last;
    this.toggleAttribute("data-tight", !fits(last, now));
  }

  /** A control that folds, comes out, goes away or is disabled loses the focus it held. */
  async #keepFocus(): Promise<void> {
    const held = this.#held;
    this.#held = null;
    if (!held || canHoldFocus(held.control)) return;
    const buttons = this.#buttons;
    const own = this.#ordered.findIndex(({ id }) => id === held.control.dataset.test);
    const target = [
      buttons[own],
      this.#more,
      ...buttons.slice(held.kept),
      this.renderRoot.querySelector<WtButton>('[part="cancel"]'),
    ].find((control) => control && canHoldFocus(control));
    if (!target) return;
    this.#more?.hide();
    // A control drawn in this update cannot take focus until it has drawn itself.
    await target.updateComplete;
    const active = this.shadowRoot!.activeElement;
    if (active !== held.control && document.activeElement !== document.body) return;
    // More hands focus to its button only while nothing inside it, a disabled choice included, has it.
    held.control.blur();
    target.focus({ preventScroll: true });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#held = null;
    this.#watch([]);
    super.disconnectedCallback();
  }

  constructor() {
    super();
    this.addEventListener("keydown", (event) => {
      if (this.open) selectionEscape(event, () => this.cancel());
    });
  }

  private cancel(): void {
    if (this.cancelDisabled) return;
    this.dispatchEvent(
      new CustomEvent("wt-selecting-cancel", { detail: {}, bubbles: true, composed: true }),
    );
  }

  focusCancel(): boolean {
    const button = this.renderRoot.querySelector<HTMLElement>('[part="cancel"]');
    if (!button || this.cancelDisabled) return false;
    button.focus();
    return true;
  }

  focusedAction(): string | undefined {
    return this.shadowRoot?.activeElement?.getAttribute("data-test") ?? undefined;
  }

  focusAction(id: string): void {
    this.renderRoot.querySelector<HTMLElement>(`wt-button[data-test="${CSS.escape(id)}"]`)?.focus();
  }

  private activate(event: Event, action: SelectingAction): void {
    event.stopPropagation();
    if (action.disabled || action.loading) return;
    (event.currentTarget as HTMLElement)
      .closest<MoreMenu>("wt-row-actions")
      ?.hide({ restoreFocus: true });
    this.dispatchEvent(
      new CustomEvent("wt-selecting-action", {
        detail: { action: action.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderActions() {
    const ordered = this.#ordered;
    const folded = ordered.slice(this.kept);
    const button = (action: SelectingAction, index: number) =>
      html`<wt-button
        data-test=${index < this.kept ? action.id : nothing}
        ?inert=${index >= this.kept}
        ?data-destructive=${action.destructive}
        variant=${action.destructive ? "danger" : "secondary"}
        .disabled=${Boolean(action.disabled && (action.destructive || !action.loading))}
        .loading=${action.loading ?? false}
        @click=${(event: Event) => this.activate(event, action)}
        >${action.label}</wt-button
      >`;
    const choice = (action: SelectingAction) =>
      html`${action.destructive ? html`<hr />` : nothing}<button
          data-row-choice
          type="button"
          role="menuitem"
          tabindex="-1"
          data-test=${action.id}
          ?data-destructive=${action.destructive}
          ?disabled=${action.disabled || action.loading}
          aria-busy=${action.loading ? "true" : nothing}
          @click=${(event: Event) => this.activate(event, action)}
        >
          ${action.label}${action.loading ? html`<wt-spinner decorative></wt-spinner>` : nothing}
        </button>`;
    const id = (action: SelectingAction) => action.id;
    return html`<div class="actions" ?data-folded=${folded.length > 0}>
      ${repeat(ordered, id, button)}
      ${
        ordered.length > 1 && customElements.get("wt-row-actions")
          ? html`<wt-row-actions
              ?inert=${folded.length === 0}
              .label=${this.moreLabel}
              .disabled=${folded.every((action) => action.disabled && !action.loading)}
            >
              ${
                folded.some((action) => action.loading)
                  ? html`<wt-spinner slot="trigger" size="lg" decorative></wt-spinner>`
                  : nothing
              }
              <div role="menu" aria-label=${this.moreLabel}>${repeat(folded, id, choice)}</div>
            </wt-row-actions>`
          : nothing
      }
    </div>`;
  }

  private renderCancel() {
    return html`<wt-button
      part="cancel"
      variant="ghost"
      .ariaLabel=${this.cancelAccessibleLabel || null}
      .disabled=${this.cancelDisabled}
      @click=${(event: Event) => {
        event.stopPropagation();
        this.cancel();
      }}
      >${this.cancelLabel}</wt-button
    >`;
  }

  private renderAll() {
    const all = this.selectableCount > 0 && this.selectedCount >= this.selectableCount;
    const some = this.selectedCount > 0 && !all;
    return html`<label class="all">
      <input
        type="checkbox"
        name="select-all"
        aria-label=${this.selectAllLabel}
        .checked=${live(all)}
        .indeterminate=${live(some)}
        .disabled=${this.selectableCount === 0}
        @change=${(event: Event) => {
          event.stopPropagation();
          // The box shows the page's counts, not the press, until the page changes them.
          this.requestUpdate();
          this.dispatchEvent(
            new CustomEvent("wt-selecting-all", {
              detail: { all: !all },
              bubbles: true,
              composed: true,
            }),
          );
        }}
      />${tickBox(some ? "mixed" : all)}</label
    >`;
  }

  private renderChosen(withAll: boolean) {
    // The status region stays mounted while closed, so a screen reader already watches it when
    // the first count arrives; text inserted together with a new live region is often not read.
    const [, tail] = splitLabel(this.label);
    const reserved = this.countWidthLabel && this.countWidthLabel + (tail && `, ${tail}`);
    const measured = this.#folds ? [this.label, reserved] : [];
    return html`<div class="chosen">
      ${withAll ? this.renderAll() : nothing}<span
        role="status"
        part="count"
        class=${this.open ? "title" : "visually-hidden"}
        data-width-label=${reserved || nothing}
        >${this.open ? this.renderCount() : nothing}</span
      >${measured.map((label) => {
        const [counted, outOfSight] = splitLabel(label);
        return html`<span
          class="words"
          aria-hidden="true"
          data-counted=${counted}
          data-out-of-sight=${outOfSight}
        ></span>`;
      })}
    </div>`;
  }

  private renderCount() {
    const [counted, outOfSight] = splitLabel(this.label);
    const [first = ""] = counted.match(/^\S*/)!;
    return html`<span
      ><span class="counted"
        ><span class="first">${first}</span
        ><span class="rest">${counted.slice(first.length)}</span></span
      >${outOfSight ? html` <span class="out-of-sight">${outOfSight}</span>` : nothing}</span
    >`;
  }

  override render() {
    const withAll = this.#folds && this.selectAllLabel !== "";
    return html`${this.open ? this.renderCancel() : nothing}${this.renderChosen(withAll)}${
      this.#folds ? html`${this.renderActions()}<span class="room"></span>` : nothing
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-selecting-header": WtSelectingHeader;
  }
}

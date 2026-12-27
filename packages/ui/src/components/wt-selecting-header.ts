import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import { tickBox, tickBoxStyles } from "../tick-box.js";
import type { WtButton } from "./wt-button.js";
import "./wt-button.js";
import { actionChoiceStyles, type WtRowActions } from "./wt-row-actions.js";
import "./wt-spinner.js";

export interface SelectingAction {
  id: string;
  label: string;
  destructive?: boolean;
  disabled?: boolean;
  loading?: boolean;
}

export function selectionEscape(event: KeyboardEvent, cancel: () => void): void {
  if (event.key !== "Escape" || event.defaultPrevented || belongsToComposition(event)) return;
  event.preventDefault();
  event.stopPropagation();
  cancel();
}

const isCompact = (contentWidth: number): boolean => contentWidth <= 640;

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
        flex: 1;
        min-width: 0;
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
        flex-wrap: wrap;
        align-items: start;
        gap: var(--wt-space-1);
        block-size: auto;
        margin-block-end: var(--wt-space-3);
        padding: var(--wt-space-1);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-row-selected);
        /* Rows passing under a stuck bar would show in its rounded corners. */
        box-shadow: 0 0 0 var(--wt-space-1) var(--wt-form-actions-surface, var(--wt-color-bg));
      }

      :host([layout="dashboard"][open]:not([data-compact])) .actions {
        margin-inline-start: var(--wt-space-1);
      }

      /* Centres the count on Cancel, and on the first line of actions when they wrap. */
      :host([layout="dashboard"][open]) .chosen {
        min-block-size: var(--wt-tap-min);
      }

      :host([layout="dashboard"]) .title {
        flex: 0 1 auto;
        display: grid;
        font-variant-numeric: tabular-nums;
      }

      .counted,
      .out-of-sight {
        white-space: nowrap;
      }

      .title[data-width-label] > span,
      .title[data-width-label]::after {
        grid-area: 1 / 1;
      }

      .title[data-width-label]::after {
        content: attr(data-width-label);
        visibility: hidden;
        white-space: nowrap;
      }

      .actions {
        display: flex;
        flex: 1;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        min-inline-size: 0;
      }

      :host([layout="dashboard"][data-compact][open]) {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
      }

      :host([data-compact]) :is(.chosen, .actions):last-child {
        grid-column: 1 / -1;
      }

      .actions > [data-destructive] {
        margin-inline-start: auto;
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

      /* The drawn box starts level with Cancel above it. */
      :host([data-compact]) .all {
        margin-inline-start: calc((var(--wt-space-5) - var(--wt-tap-min)) / 2);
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

      wt-row-actions::part(trigger) {
        background: var(--wt-color-surface);
        border: var(--wt-field-line-width) solid var(--wt-color-border);
      }

      ${actionChoiceStyles}

      [data-row-choice]:enabled:is(:hover, :focus-visible) {
        background: var(--wt-color-field-fill);
      }

      [data-row-choice]:disabled {
        color: var(--wt-color-text-muted);
        cursor: not-allowed;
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
  @state() private compact = false;

  #focusBeforeCrossing: HTMLElement | null = null;
  #widthFrame = 0;
  readonly #width = new ResizeObserver(() => {
    cancelAnimationFrame(this.#widthFrame);
    this.#widthFrame = requestAnimationFrame(() => (this.compact = this.#fitsCompact()));
  });

  // Opening and the observer's frame both measure here, so a frame queued earlier cannot disagree.
  // clientWidth, like the observer's content box, ignores ancestor transforms; it is rounded to a
  // whole pixel. A hidden bar measures 0 wide, which says nothing about the pane it will be shown
  // in, so it keeps the layout it last had.
  #fitsCompact(): boolean {
    if (this.clientWidth === 0) return this.compact;
    const style = getComputedStyle(this);
    return isCompact(
      this.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    );
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (
      (changed.has("open") || changed.has("layout")) &&
      this.open &&
      this.layout === "dashboard"
    ) {
      // Reflect [open] now, before this update would, so the bar has its open padding when it is measured.
      this.toggleAttribute("open", true);
      this.compact = this.#fitsCompact();
    }
    if ((changed as PropertyValues).has("compact"))
      this.#focusBeforeCrossing = this.shadowRoot!.activeElement as HTMLElement | null;
  }

  override updated(): void {
    if (this.layout === "dashboard" && this.open) this.#width.observe(this);
    else this.#width.unobserve(this);
    this.toggleAttribute("data-compact", this.layout === "dashboard" && this.compact);
    const held = this.#focusBeforeCrossing;
    this.#focusBeforeCrossing = null;
    if (held) void this.#keepFocus(held);
  }

  /** Moving a part, or folding an action into More or out of it, drops the focus it held. */
  async #keepFocus(held: HTMLElement): Promise<void> {
    const target = held.isConnected ? held : this.#standInFor(held);
    // A control drawn in this update cannot take focus until it has drawn itself.
    if (target instanceof LitElement) await target.updateComplete;
    if (document.activeElement === document.body) target?.focus({ preventScroll: true });
  }

  #standInFor(gone: HTMLElement): HTMLElement | undefined {
    const unfolded = this.actions.filter((action) => !action.destructive).slice(1);
    const ids = this.compact ? [] : [gone.dataset.test ?? "", ...unfolded.map(({ id }) => id)];
    return (
      [
        ...ids.map((id) => `wt-button[data-test="${CSS.escape(id)}"]`),
        "wt-row-actions",
        '[part="cancel"]',
      ]
        .map((selector) => this.renderRoot.querySelector<WtButton | WtRowActions>(selector))
        .find((control) => control && !control.disabled) ?? undefined
    );
  }

  override disconnectedCallback(): void {
    this.#width.disconnect();
    cancelAnimationFrame(this.#widthFrame);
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
    (event.currentTarget as HTMLElement).closest("wt-row-actions")?.hide({ restoreFocus: true });
    this.dispatchEvent(
      new CustomEvent("wt-selecting-action", {
        detail: { action: action.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderActions() {
    const ordinary = this.actions.filter((action) => !action.destructive);
    const direct = this.compact ? ordinary.slice(0, 1) : ordinary;
    const overflow = this.compact ? ordinary.slice(1) : [];
    const buttons = (actions: readonly SelectingAction[]) =>
      repeat(
        actions,
        (action) => action.id,
        (action) =>
          html`<wt-button
            data-test=${action.id}
            ?data-destructive=${action.destructive}
            variant=${action.destructive ? "danger" : "secondary"}
            .disabled=${Boolean(action.disabled && (action.destructive || !action.loading))}
            .loading=${action.loading ?? false}
            @click=${(event: Event) => this.activate(event, action)}
            >${action.label}</wt-button
          >`,
      );
    return html`<div class="actions">
      ${buttons(direct)}
      ${
        overflow.length
          ? html`<wt-row-actions
              .label=${this.moreLabel}
              .disabled=${overflow.every((action) => action.disabled && !action.loading)}
            >
              ${
                overflow.some((action) => action.loading)
                  ? html`<wt-spinner slot="badge" decorative></wt-spinner>`
                  : nothing
              }
              <div role="menu" aria-label=${this.moreLabel}>
                ${overflow.map(
                  (action) =>
                    html`<button
                      data-row-choice
                      type="button"
                      role="menuitem"
                      tabindex="-1"
                      data-test=${action.id}
                      ?disabled=${action.disabled || action.loading}
                      aria-busy=${action.loading ? "true" : nothing}
                      @click=${(event: Event) => this.activate(event, action)}
                    >
                      ${action.label}${action.loading ? html`<wt-spinner decorative></wt-spinner>` : nothing}
                    </button>`,
                )}
              </div>
            </wt-row-actions>`
          : nothing
      }
      ${buttons(this.actions.filter((action) => action.destructive))}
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
    return html`<div class="chosen">
      ${withAll ? this.renderAll() : nothing}<span
        role="status"
        part="count"
        class=${this.open ? "title" : "visually-hidden"}
        data-width-label=${this.countWidthLabel || nothing}
        >${this.open ? this.renderCount() : nothing}</span
      >
    </div>`;
  }

  /** The label's first word, the words after it, and what follows the comma: the only place the
   * number may take a second line. */
  private renderCount() {
    const comma = this.label.indexOf(", ");
    const counted = comma < 0 ? this.label : this.label.slice(0, comma + 1);
    const outOfSight = comma < 0 ? "" : this.label.slice(comma + 2);
    const [first = ""] = counted.match(/^\S*/)!;
    return html`<span
      ><span class="counted"
        ><span class="first">${first}</span
        ><span class="rest">${counted.slice(first.length)}</span></span
      >${outOfSight ? html` <span class="out-of-sight">${outOfSight}</span>` : nothing}</span
    >`;
  }

  override render() {
    const dashboard = this.open && this.layout === "dashboard";
    const withAll = dashboard && this.selectAllLabel !== "";
    const parts = [
      ...(this.open ? ["cancel"] : []),
      // With a box, the narrow bar keeps the box in the row nearest the list's own boxes.
      ...(withAll && this.compact ? ["actions", "chosen"] : ["chosen"]),
      ...(dashboard && !(withAll && this.compact) ? ["actions"] : []),
    ];
    return repeat(
      parts,
      (part) => part,
      (part) =>
        part === "cancel"
          ? this.renderCancel()
          : part === "actions"
            ? this.renderActions()
            : this.renderChosen(withAll),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-selecting-header": WtSelectingHeader;
  }
}

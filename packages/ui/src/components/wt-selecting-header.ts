import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import "./wt-button.js";
import { actionChoiceStyles } from "./wt-row-actions.js";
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
  const origin = event.composedPath()[0];
  if (origin instanceof HTMLInputElement && origin.type === "search" && origin.value) {
    // Keep the search-first behavior in browsers that do not clear search on Escape.
    origin.value = "";
    origin.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    return;
  }
  cancel();
}

const isCompact = (contentWidth: number): boolean => contentWidth <= 640;

@customElement("wt-selecting-header")
export class WtSelectingHeader extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      :host([open]) {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        height: calc(var(--wt-tap-min) + var(--wt-space-3));
        padding: 0 var(--wt-space-3) 0 var(--wt-space-4);
        background: var(--wt-color-text);
        color: var(--wt-color-surface);
      }

      .title {
        flex: 1;
        min-width: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .visually-hidden {
        ${visuallyHiddenStyles}
      }

      wt-button {
        flex: none;
        --wt-action-text: var(--wt-color-surface);
        --wt-action-border: var(--wt-field-line-width) solid currentColor;
        --wt-action-border-color: currentColor;
        --wt-action-radius: var(--wt-radius-md);
        --wt-action-padding: 0 var(--wt-space-3);
        --wt-focus-ring: var(--wt-field-line-width-active) solid var(--wt-color-surface);
      }

      :host([layout="dashboard"][open]) {
        position: sticky;
        inset-block-start: 0;
        /* Stay above the table's sticky headings and pinned action cells when the pane scrolls. */
        z-index: 4;
        flex-wrap: wrap;
        block-size: auto;
        margin-block-end: var(--wt-space-3);
        padding-block: var(--wt-space-2);
        border-radius: var(--wt-radius-md);
      }

      :host([layout="dashboard"][open]:not([data-compact])) .actions {
        margin-inline-start: var(--wt-space-2);
      }

      :host([layout="dashboard"]) .title {
        flex: 0 1 auto;
        display: grid;
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
      }

      .title[data-width-label] > span,
      .title[data-width-label]::after {
        grid-area: 1 / 1;
      }

      .title[data-width-label]::after {
        content: attr(data-width-label);
        visibility: hidden;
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
        grid-template-columns: minmax(0, 1fr) auto;
      }

      :host([data-compact]) .actions {
        grid-area: 2 / 1 / 3 / -1;
      }

      :host([data-compact]) [part="cancel"] {
        grid-area: 1 / 2;
      }

      .actions > wt-button[variant="danger"] {
        --wt-action-danger-text: var(--wt-color-surface);
        --wt-action-border: var(--wt-field-line-width) solid transparent;
      }

      .actions > wt-button:not([variant="danger"]),
      wt-row-actions::part(trigger) {
        --wt-action-border-color: var(--wt-color-border);
        --wt-action-border: var(--wt-field-line-width) solid var(--wt-action-border-color);
      }

      .actions > wt-button[variant="secondary"] {
        --wt-action-background: transparent;
      }

      /* Loading replaces this padding with wt-button's spinner and its gap; keep them in step. */
      .actions > wt-button[data-can-load]:not([loading]) {
        --wt-action-padding: 0
          calc(
            var(--wt-space-3) +
              (var(--wt-font-size-lg) + var(--wt-space-2) + var(--wt-space-1) / 2) / 2
          );
      }

      wt-row-actions::part(trigger) {
        color: var(--wt-color-surface);
        border: var(--wt-action-border);
        --wt-action-native-icon-color: var(--wt-color-surface);
        --wt-focus-ring: var(--wt-field-line-width-active) solid var(--wt-color-surface);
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
  @property({ type: Boolean, attribute: "empty-selection" }) emptySelection = false;
  @property({ type: Boolean, attribute: "cancel-disabled" }) cancelDisabled = false;
  @state() private compact = false;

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
  }

  override updated(): void {
    if (this.layout === "dashboard" && this.open) this.#width.observe(this);
    else this.#width.unobserve(this);
    this.toggleAttribute("data-compact", this.layout === "dashboard" && this.compact);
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
    return html`<div class="actions">
      ${repeat(
        [...direct, ...this.actions.filter((action) => action.destructive)],
        (action) => action.id,
        (action) =>
          html`<wt-button
            data-test=${action.id}
            ?data-can-load=${action.loading !== undefined}
            variant=${
              action.destructive
                ? action.disabled && !action.loading && !this.emptySelection
                  ? "secondary"
                  : "danger"
                : "ghost"
            }
            .disabled=${Boolean(action.disabled && (action.destructive || !action.loading))}
            .loading=${action.loading ?? false}
            @click=${(event: Event) => this.activate(event, action)}
            >${action.label}</wt-button
          >`,
      )}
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
    </div>`;
  }

  override render() {
    // The status region stays mounted while closed, so a screen reader already watches it when
    // the first count arrives; text inserted together with a new live region is often not read.
    return html`
      <span
        role="status"
        part="count"
        class=${this.open ? "title" : "visually-hidden"}
        data-width-label=${this.countWidthLabel || nothing}
        ><span>${this.open ? this.label : ""}</span></span
      >${this.open && this.layout === "dashboard" ? this.renderActions() : nothing}${
        this.open
          ? html`<wt-button
              part="cancel"
              variant="ghost"
              .ariaLabel=${this.cancelAccessibleLabel || null}
              .disabled=${this.cancelDisabled}
              @click=${(event: Event) => {
                event.stopPropagation();
                this.cancel();
              }}
              >${this.cancelLabel}</wt-button
            >`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-selecting-header": WtSelectingHeader;
  }
}

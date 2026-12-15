import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "../base-styles.js";
import { dangerIcon } from "../danger-panel.js";
import { delegatesFocusShadowRootOptions, uniqueId } from "../interactive.js";
import { HelpModeController } from "../help-mode.js";
import { popupIndex } from "../popup-helpers.js";
import { holdsTabbable } from "../tabbable.js";
import "./wt-help-tooltip.js";
import type { WtHelpTooltip } from "./wt-help-tooltip.js";

export interface TabItem {
  key: string;
  label: string;
  /** Decorative content goes in the leading-<key> slot. */
  leading?: boolean;
  detail?: string;
  accessibleLabel?: string;
  /** Shows a warning triangle and a danger-coloured label. The tab is named "label, reason". */
  marked?: string;
  /** A help-mode badge after the tab's label; `label` is the badge's whole accessible name. */
  help?: { text: string; label: string; guideHref?: string; guideLabel?: string };
}

/** The fade spans this many `--wt-space-6`: wider than the padding and gap between two labels. */
const FADE_SPACES = 2;

// Chromium leaves the strip at a whole pixel (asked for 155.33, it stops at 155), so a distance
// that brings an edge in is rounded up, landing that edge inside the strip, not a fraction past it.
function scrollStrip(bar: HTMLElement, by: number): void {
  bar.scrollLeft += by > 0 ? Math.ceil(by) : Math.floor(by);
}

@customElement("wt-tabs")
export class WtTabs extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        scroll-margin-block-start: 0;
        --wt-tabs-sticky-height: 0px;
        --wt-tabs-weight: inherit;
        --wt-tabs-selected-weight: var(--wt-font-weight-bold);
      }
      .tab-row {
        position: relative;
        display: flex;
        align-items: center;
        min-width: 0;
        border-bottom: 1px solid var(--wt-color-border);
      }
      :host([sticky]) .tab-row {
        position: sticky;
        top: 0;
        z-index: 1;
        background: var(--wt-tabs-sticky-surface, var(--wt-color-bg));
      }
      [role="tablist"] {
        display: flex;
        flex: 1 1 auto;
        min-width: 0;
        overflow-x: auto;
        gap: var(--wt-space-1);
        padding: var(--wt-space-1);
        --fade-start: 0px;
        --fade-end: 0px;
        --fade-towards: to right;
      }
      [role="tablist"]:dir(rtl) {
        --fade-towards: to left;
      }
      :host([data-overflow="start"]) [role="tablist"],
      :host([data-overflow="both"]) [role="tablist"] {
        --fade-start: var(--fade-width);
      }
      :host([data-overflow="end"]) [role="tablist"],
      :host([data-overflow="both"]) [role="tablist"] {
        --fade-end: var(--fade-width);
      }
      /* A mask reads only alpha, and the background token is opaque in every theme. */
      :host([data-overflow]) [role="tablist"] {
        mask-image: linear-gradient(
          var(--fade-towards),
          transparent 0,
          var(--wt-color-bg) var(--fade-start),
          var(--wt-color-bg) calc(100% - var(--fade-end)),
          transparent 100%
        );
      }
      .tab-actions {
        flex: 0 0 auto;
        max-width: calc(100% - 2 * var(--wt-tap-min));
        min-width: 0;
        overflow-x: auto;
        padding-inline: var(--wt-space-1);
      }
      ::slotted([slot="actions"]) {
        display: flex;
        flex-wrap: nowrap;
        width: max-content;
        gap: var(--wt-space-2);
      }
      button {
        flex: 0 0 auto;
        scroll-margin-block-start: 0;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-4);
        border: 0;
        border-bottom: var(--wt-space-1) solid transparent;
        background: transparent;
        color: var(--wt-color-text-muted);
        font: inherit;
        font-weight: var(--wt-tabs-weight, inherit);
        cursor: pointer;
      }
      .expanded-label {
        display: inline-flex;
        align-items: center;
      }
      .leading,
      .detail {
        display: inline-flex;
        align-items: center;
        vertical-align: middle;
      }
      .leading {
        font-weight: var(--wt-font-weight-normal);
      }
      .detail {
        margin-inline-start: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-normal);
      }
      button[data-has-help] {
        position: relative;
        --help-space: calc(var(--wt-space-1) + var(--wt-help-badge-target));
        padding-inline-end: calc(var(--wt-space-4) + var(--help-space));
      }
      /* A hidden bold copy sets every label's width, so selecting a tab moves nothing. */
      .label {
        display: inline-flex;
        flex-direction: column;
      }
      .bold-copy {
        height: 0;
        overflow: hidden;
        visibility: hidden;
        font-weight: var(--wt-tabs-selected-weight);
      }
      button[aria-selected="true"] {
        --underline-colour: var(--wt-color-primary);
        color: var(--wt-color-text);
        font-weight: var(--wt-tabs-selected-weight);
      }
      button[aria-selected="true"]:not([data-has-help]) {
        border-bottom-color: var(--underline-colour);
      }
      button[data-has-help][aria-selected="true"]::after {
        content: "";
        position: absolute;
        inset-inline: 0 var(--help-space);
        inset-block-end: calc(-1 * var(--wt-space-1));
        border-block-end: var(--wt-space-1) solid var(--underline-colour);
      }
      /* A contrast theme paints a transparent border in the text colour, underlining every tab. */
      @media (forced-colors: active) {
        button {
          border-bottom-color: Canvas;
        }
        button[aria-selected="true"] {
          --underline-colour: Highlight;
        }
      }
      button.marked {
        color: var(--wt-color-danger);
      }
      .mark {
        display: inline-flex;
        margin-inline-start: var(--wt-space-1);
        vertical-align: middle;
      }
      .mark svg {
        inline-size: var(--wt-font-size-md);
        block-size: var(--wt-font-size-md);
      }
      button:hover {
        background: var(--wt-color-surface);
      }
      /* The tablist may own only tabs. */
      wt-help-tooltip {
        position: absolute;
        inset: auto;
        margin: 0;
        translate: -50% -50%;
      }
      wt-help-tooltip[data-out-of-view] {
        visibility: hidden;
      }
      [role="tabpanel"] {
        padding-block: var(--wt-space-3);
      }
      [hidden] {
        display: none;
      }
    `,
  ];
  @property({ attribute: false }) items: readonly TabItem[] = [];
  @property() value = "";
  @property() label = "";
  @property({ type: Boolean, reflect: true }) sticky = false;
  readonly #id = uniqueId("wt-tabs");
  readonly #help = new HelpModeController(this);
  /** The tab the arrow keys last moved focus to, while focus stays in the strip. Selecting a tab
   * can add a history entry or ask to leave unsaved changes, so arrows only move focus; Enter,
   * Space or a click selects. */
  @state() private focusedKey: string | null = null;

  get #selected(): string | undefined {
    return this.items.find((item) => item.key === this.value)?.key ?? this.items[0]?.key;
  }

  #select(event: Event, key: string): void {
    if (key === this.#selected) return;
    this.value = key;
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-tab-change", { detail: { value: key }, bubbles: true, composed: true }),
    );
  }

  #keydown(event: KeyboardEvent, index: number): void {
    const next = popupIndex(event.key, index, this.items.length, "horizontal");
    if (next === undefined) return;
    event.preventDefault();
    this.focusedKey = this.items[next]!.key;
    const button = this.renderRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]!;
    button.focus();
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // Scrolls the strip, sets its fade width and overflow mark, and places the help badges, none of
  // which changes the size of the strip or the selected tab, so it needs no frame delay. A selected
  // tab that changes size is brought back into view only while `#leftWhereShown` counts the strip
  // as unscrolled, so a strip the reader scrolled stays put.
  readonly #sizeObserver = new ResizeObserver((entries) => {
    let stripResized = false;
    let tabResized = false;
    for (const entry of entries) {
      if (entry.target !== this.#observedStrip) tabResized = true;
      else if (entry.contentRect.width !== this.#observedWidth) {
        this.#observedWidth = entry.contentRect.width;
        stripResized = true;
      }
    }
    const unscrolled = this.#observedStrip !== null && this.#leftWhereShown(this.#observedStrip);
    if (stripResized || (tabResized && unscrolled)) this.#showSelected();
    if (stripResized || tabResized) {
      this.#sizeFade();
      this.#showOverflow();
    }
    this.#placeBadges();
    this.#syncStickyHeight();
  });
  #observedStrip: Element | null = null;
  #observedWidth: number | null = null;
  #observedRow: Element | null = null;
  #observedTab: Element | null = null;
  #shownScroll: number | null = null;
  #overflowFrame: number | null = null;

  // A strip within a pixel of its end, and nearer its start than where it was left, counts as
  // unscrolled: tabs that shrink under a strip pull it back to its new end, replacing whatever
  // position it held.
  #leftWhereShown(bar: Element): boolean {
    if (bar.scrollLeft === this.#shownScroll) return true;
    const end = bar.scrollWidth - bar.clientWidth;
    return (
      this.#shownScroll !== null &&
      Math.abs(this.#shownScroll) > Math.abs(bar.scrollLeft) &&
      Math.abs(bar.scrollLeft) >= end - 1
    );
  }

  #observeSizes(): void {
    if (!this.isConnected) return;
    const row = this.renderRoot.querySelector(".tab-row");
    if (row !== this.#observedRow) {
      if (this.#observedRow) this.#sizeObserver.unobserve(this.#observedRow);
      if (row) this.#sizeObserver.observe(row);
      this.#observedRow = row;
    }
    const bar = this.renderRoot.querySelector('[role="tablist"]');
    if (bar !== this.#observedStrip) {
      if (this.#observedStrip) this.#sizeObserver.unobserve(this.#observedStrip);
      if (bar) this.#sizeObserver.observe(bar);
      this.#observedStrip = bar;
      this.#observedWidth = null;
      this.#shownScroll = null;
    }
    const { tabs, index } = this.#selectedTab();
    const tab = tabs[index] ?? null;
    if (tab === this.#observedTab) return;
    if (this.#observedTab) this.#sizeObserver.unobserve(this.#observedTab);
    if (tab) this.#sizeObserver.observe(tab, { box: "border-box" });
    this.#observedTab = tab;
  }

  #selectedTab(): { tabs: HTMLButtonElement[]; index: number } {
    const tabs = [...this.renderRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    return { tabs, index: tabs.findIndex((button) => button.dataset.key === this.#selected) };
  }

  // Never wider than half the room beside the selected tab, so the tab itself is never faded.
  #fadeWidth(bar: HTMLElement, tab: HTMLElement): number {
    const room = bar.getBoundingClientRect().width - tab.getBoundingClientRect().width;
    const full = parseFloat(getComputedStyle(bar).getPropertyValue("--wt-space-6")) * FADE_SPACES;
    return Math.max(0, Math.min(full, room / 2));
  }

  #showSelected(): void {
    const bar = this.renderRoot.querySelector<HTMLElement>('[role="tablist"]');
    const { tabs, index } = this.#selectedTab();
    const selected = tabs[index];
    if (!bar || !selected) return;

    // Move only the tab strip; scrolling the selected button into view can move the whole page.
    const barBounds = bar.getBoundingClientRect();
    const tabBounds = selected.getBoundingClientRect();
    const rtl = getComputedStyle(bar).direction === "rtl";
    // A tab wider than the strip shows its start, so its label reads from the beginning; rounded
    // like `scrollStrip`, toward keeping that start inside.
    if (tabBounds.width > barBounds.width) {
      const by = rtl ? tabBounds.right - barBounds.right : tabBounds.left - barBounds.left;
      bar.scrollLeft += rtl ? Math.ceil(by) : Math.floor(by);
    } else {
      // Stop short of a faded end wherever another tab lies beyond it, so that tab is the faint one.
      const fade = this.#fadeWidth(bar, selected);
      const before = index > 0 ? fade : 0;
      const after = index < tabs.length - 1 ? fade : 0;
      const toLeft = tabBounds.left - barBounds.left - (rtl ? after : before);
      const toRight = tabBounds.right - barBounds.right + (rtl ? before : after);
      if (rtl ? toRight > 0 : toLeft < 0) scrollStrip(bar, rtl ? toRight : toLeft);
      else if (rtl ? toLeft < 0 : toRight > 0) scrollStrip(bar, rtl ? toLeft : toRight);
    }
    this.#shownScroll = bar.scrollLeft;
  }

  #sizeFade(): void {
    const bar = this.renderRoot.querySelector<HTMLElement>('[role="tablist"]');
    const { tabs, index } = this.#selectedTab();
    if (bar && tabs[index]) {
      bar.style.setProperty("--fade-width", `${this.#fadeWidth(bar, tabs[index])}px`);
    }
  }

  #scheduleOverflow(): void {
    this.#overflowFrame ??= requestAnimationFrame(() => {
      this.#overflowFrame = null;
      this.#showOverflow();
      this.#placeBadges();
    });
  }

  // Scroll offsets are negative right to left, so the distance from the start is their size. The
  // strip's own padding hides no tab, so scrolling past only that is no cut.
  #showOverflow(): void {
    const bar = this.renderRoot.querySelector<HTMLElement>('[role="tablist"]');
    if (!bar) {
      delete this.dataset.overflow;
      return;
    }
    const style = getComputedStyle(bar);
    const fromStart = Math.abs(bar.scrollLeft);
    const start = fromStart - parseFloat(style.paddingInlineStart) >= 1;
    const end =
      bar.scrollWidth - bar.clientWidth - fromStart - parseFloat(style.paddingInlineEnd) >= 1;
    const overflow = start && end ? "both" : start ? "start" : end ? "end" : undefined;
    if (overflow) this.dataset.overflow = overflow;
    else delete this.dataset.overflow;

    const markers = this.querySelectorAll<HTMLElement>(':scope > [slot^="leading-"]');
    if (!markers.length) return;
    const bounds = bar.getBoundingClientRect();
    const fade = parseFloat(style.getPropertyValue("--fade-width"));
    const rtl = style.direction === "rtl";
    for (const leading of markers) {
      const box = leading.getBoundingClientRect();
      if ((rtl ? end : start) && box.left < bounds.left + fade) leading.dataset.edge = "left";
      else if ((rtl ? start : end) && box.right > bounds.right - fade)
        leading.dataset.edge = "right";
      else delete leading.dataset.edge;
    }
  }

  #placeBadges(): void {
    if (!this.#help.on) return;
    const badges = this.renderRoot.querySelectorAll<WtHelpTooltip>(".tab-row > wt-help-tooltip");
    if (badges.length === 0) return;
    const row = badges[0]!.parentElement!;
    const bar = row.querySelector<HTMLElement>('[role="tablist"]')!;
    const rowBounds = row.getBoundingClientRect();
    const barBounds = bar.getBoundingClientRect();
    const style = getComputedStyle(bar);
    const rtl = style.direction === "rtl";
    const gap = parseFloat(style.getPropertyValue("--wt-space-1"));
    const halfTarget = parseFloat(style.getPropertyValue("--wt-help-badge-target")) / 2;
    for (const badge of badges) {
      const tab = bar.querySelector(`[data-key="${CSS.escape(badge.dataset.key!)}"]`)!;
      const label = tab.querySelector(".tab-label")!.getBoundingClientRect();
      const last = tab.querySelector(".mark")?.getBoundingClientRect() ?? label;
      const x = rtl ? last.left - gap - halfTarget : last.right + gap + halfTarget;
      badge.style.left = `${x - rowBounds.left}px`;
      badge.style.top = `${label.top + label.height / 2 - rowBounds.top}px`;
      const out = x - halfTarget < barBounds.left || x + halfTarget > barBounds.right;
      if (out && !badge.hasAttribute("data-out-of-view")) this.#leaveView(badge);
      badge.toggleAttribute("data-out-of-view", out);
    }
  }

  // A badge made invisible keeps its box open. Focus goes to the selected tab without scrolling, which
  // would undo the reader's scroll.
  #leaveView(badge: WtHelpTooltip): void {
    badge.hide();
    if (!badge.matches(":focus-within")) return;
    const { tabs, index } = this.#selectedTab();
    tabs[index]!.focus({ preventScroll: true });
  }

  constructor() {
    super();
    // Checked as focus arrives and before Tab moves it, when slotted content has rendered.
    this.addEventListener("focusin", () => this.#syncPanelStop());
    this.addEventListener("keydown", (event) => {
      if (event.key === "Tab") this.#syncPanelStop();
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#observeSizes();
  }

  /** A panel is a Tab stop of its own only when nothing inside it can take focus. */
  #syncPanelStop(): void {
    for (const panel of this.renderRoot.querySelectorAll<HTMLElement>('[role="tabpanel"]')) {
      const slotted = panel.querySelector("slot")!.assignedElements({ flatten: true });
      if (panel.hidden || holdsTabbable(slotted)) panel.removeAttribute("tabindex");
      else panel.tabIndex = 0;
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#sizeObserver.disconnect();
    this.#observedStrip = null;
    this.#observedTab = null;
    this.#observedRow = null;
    if (this.#overflowFrame !== null) cancelAnimationFrame(this.#overflowFrame);
    this.#overflowFrame = null;
  }

  override updated(changed: PropertyValues<this>): void {
    this.#observeSizes();
    if (changed.has("items") || changed.has("value")) this.#showSelected();
    this.#showOverflow();
    this.#placeBadges();
    this.#syncStickyHeight();
    this.#syncPanelStop();
  }

  #syncStickyHeight(): void {
    const row = this.renderRoot.querySelector<HTMLElement>(".tab-row");
    // Leave one pixel for scroll-position rounding.
    this.style.setProperty(
      "--wt-tabs-sticky-height",
      `${this.sticky && row ? Math.ceil(row.getBoundingClientRect().height) + 1 : 0}px`,
    );
  }

  #focusLeft(event: FocusEvent): void {
    const bar = event.currentTarget as HTMLElement;
    if (!bar.contains(event.relatedTarget as Node | null)) this.focusedKey = null;
  }

  override render() {
    if (this.items.length === 0) return nothing;
    const stop = this.items.some((item) => item.key === this.focusedKey)
      ? this.focusedKey
      : this.#selected;
    return html`
      <div class="tab-row" part="tab-row">
        <div
          role="tablist"
          part="tablist"
          aria-label=${this.label}
          @scroll=${() => this.#scheduleOverflow()}
          @focusout=${(event: FocusEvent) => this.#focusLeft(event)}
        >
          ${repeat(
            this.items,
            (item) => item.key,
            (item, index) =>
              html`<button
                type="button"
                role="tab"
                part="tab"
                class=${item.marked ? "marked" : ""}
                aria-label=${item.accessibleLabel ?? (item.marked ? `${item.label}, ${item.marked}` : nothing)}
                data-key=${item.key}
                ?data-has-help=${item.help !== undefined}
                id=${`${this.#id}-tab-${index}`}
                aria-selected=${item.key === this.#selected}
                aria-controls=${`${this.#id}-panel-${index}`}
                tabindex=${item.key === stop ? 0 : -1}
                @click=${(event: MouseEvent) => this.#select(event, item.key)}
                @keydown=${(event: KeyboardEvent) => this.#keydown(event, index)}
              >
                <span class=${item.leading || item.detail ? "expanded-label" : nothing}
                  >${
                    item.leading
                      ? html`<span class="leading" aria-hidden="true"
                          ><slot name=${`leading-${item.key}`}></slot
                        ></span>`
                      : nothing
                  }<span class="label"
                    ><span class=${item.help ? "tab-label" : nothing}>${item.label}</span
                    ><span class="bold-copy" aria-hidden="true">${item.label}</span></span
                  >${item.detail ? html` <span class="detail">${item.detail}</span>` : nothing}${
                    item.marked
                      ? html`<span class="mark">${dangerIcon("warning")}</span>`
                      : nothing
                  }</span
                >
              </button>`,
          )}
        </div>
        ${repeat(
          this.items.filter((item) => item.help),
          (item) => item.key,
          (item) =>
            html`<wt-help-tooltip
              mode="help-mode"
              data-key=${item.key}
              aria-label=${item.help!.label}
              .guideHref=${item.help!.guideHref ?? ""}
              .guideLabel=${item.help!.guideLabel ?? ""}
              >${item.help!.text}</wt-help-tooltip
            >`,
        )}
        <div class="tab-actions" part="tab-actions"><slot name="actions"></slot></div>
      </div>
      ${repeat(
        this.items,
        (item) => item.key,
        (item, index) =>
          html`<div
            role="tabpanel"
            id=${`${this.#id}-panel-${index}`}
            aria-labelledby=${`${this.#id}-tab-${index}`}
            ?hidden=${item.key !== this.#selected}
          >
            <slot name=${item.key}></slot>
          </div>`,
      )}
    `;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-tabs": WtTabs;
  }
}

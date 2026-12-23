import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, queryAssignedElements, state } from "lit/decorators.js";
import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import { pressLinkOnSpace } from "../app-links.js";
import { baseStyles, disabledStyles, popupSurfaceStyles } from "../base-styles.js";
import { popupIndex, popupPlacement } from "../popup-helpers.js";
import { delegatesFocusShadowRootOptions } from "../interactive.js";
import { scrollAncestors } from "../reorder-table.js";
import { endLeaving, holdLayer, layerLeaving, onWindowOpening } from "../leaving-layer.js";
import { drawnInside, surfaceOutside, windowToggled } from "../modal-layer.js";
import { tabbables } from "../tabbable.js";
import {
  menuSheetHeadingStyles,
  sheetLayerOpenStyles,
  sheetLayerStyles,
} from "./menu-sheet-styles.js";
import "./wt-icon.js";
import "./wt-step-sheet.js";
import type { WtStepSheet } from "./wt-step-sheet.js";
import type { WtIconSize } from "./wt-icon.js";

const actionRowStyles = css`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: start;
  text-align: start;
  gap: var(--wt-space-3);
  width: 100%;
  min-width: var(--wt-tap-min);
  min-height: var(--wt-tap-min);
  padding: var(--wt-space-1) var(--wt-space-4) var(--wt-space-1) var(--wt-space-3);
  border: 0 solid transparent;
  border-radius: var(--wt-sheet-row-radius, var(--wt-radius-sm));
  background: transparent;
  color: var(--wt-color-text);
  font: inherit;
  font-size: var(--wt-font-size-md);
  font-weight: var(--wt-font-weight-normal);
  text-decoration: none;
  cursor: pointer;
`;

export const actionDividerStyles = css`
  align-self: stretch;
  margin: var(--wt-space-1) 0;
  border: 0;
  border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
`;

export const menuSheetSectionHeadingStyles = css`
  ${menuSheetHeadingStyles}
  padding-block-start: var(--wt-space-4);
`;

export function rowActionTail(
  ordinary: boolean,
  tail: readonly (TemplateResult | typeof nothing)[],
) {
  if (tail.every((action) => action === nothing)) return nothing;
  return html`${ordinary ? html`<hr part="menu-divider" />` : nothing}${tail}`;
}

export function actionChoiceCheck(): TemplateResult {
  return html`<wt-icon data-row-check name="choice-check" size="lg" aria-hidden="true"></wt-icon>`;
}

export const actionChoiceStyles = css`
  [data-row-choice] {
    ${actionRowStyles}
    --wt-menu-row-outer-divider: var(--wt-sheet-row-divider-width, 0px);
    border-block-end: var(--wt-menu-row-outer-divider) solid var(--wt-color-border);
  }
  [data-row-choice] > wt-menu-row {
    --wt-sheet-row-divider-width: 0px;
  }
  [data-row-choice]:has(> wt-menu-row[label]) {
    padding: 0;
  }
  [data-menu-options] > [data-row-choice] {
    border-radius: 0;
  }
  [data-menu-options] > [data-row-choice] + [data-row-choice] {
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  [data-row-choice][aria-checked="true"] {
    background: var(--wt-color-surface-lifted);
  }
  [data-row-choice]:not([aria-disabled="true"]):is(:hover, :active) {
    background: var(--wt-color-field-fill);
  }
  [data-row-choice][aria-disabled="true"]:not([aria-busy="true"]) {
    color: var(--wt-color-text-muted);
    cursor: not-allowed;
  }
  /* Its content fades, not the line under it. A busy choice keeps full strength, as a loading
     button keeps its label. */
  [data-row-choice]:is(:disabled, [aria-disabled="true"]) {
    opacity: 1;
  }
  [data-row-choice]:is(:disabled, [aria-disabled="true"]):not([aria-busy="true"]) > * {
    opacity: var(--wt-opacity-disabled);
  }
  [data-row-choice][aria-busy="true"] {
    cursor: progress;
  }
  [data-row-choice] wt-icon {
    flex: none;
    color: var(--wt-color-text-muted);
  }
  [data-row-choice] > [data-row-check][name="choice-check"] {
    color: var(--wt-color-primary);
  }
  [aria-checked="false"] > [data-row-check] {
    visibility: hidden;
  }
`;

@customElement("wt-row-actions")
export class WtRowActions extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
      button {
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        border: 0;
        border-radius: var(--wt-radius-md);
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        cursor: pointer;
        position: relative;
      }
      button:disabled {
        ${disabledStyles}
      }
      ::slotted([slot="badge"]) {
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
      }
      [popover] {
        position: fixed;
        margin: 0;
        padding: var(--wt-space-1);
        min-width: min(
          var(--wt-row-menu-min-width),
          var(--popup-viewport-width, 100vw) - 2 * var(--wt-space-2)
        );
        ${popupSurfaceStyles}
        /* Chromium maps the host's align="end" attribute to text-align, which the popup would inherit. */
        text-align: start;
        /* A fixed box with an automatic width shrinks with the room beside it, so placing it would
           resize it and the size observer would never settle. */
        width: max-content;
        max-width: calc(var(--popup-viewport-width, 100vw) - 2 * var(--wt-space-2));
        max-height: calc(100vh - 2 * var(--wt-space-2));
        overflow-y: auto;
      }
      :host([panel]) [popover] {
        padding: var(--wt-space-2);
        min-width: 0;
      }
      :host([fit-trigger]) [popover] {
        min-width: 0;
      }
      :host([bottom-sheet]) [popover] {
        ${sheetLayerStyles}
      }
      :host([bottom-sheet]) [popover]:is(:popover-open, .\\:popover-open) {
        ${sheetLayerOpenStyles}
      }
      :host([bottom-sheet][data-sheet-panel]) [popover] {
        place-items: center;
        box-shadow: none;
      }
      .actions {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
      }
      :host(:not([panel])) :is(.actions, wt-step-sheet) {
        gap: 0;
        --wt-button-justify: start;
        --wt-action-gap: var(--wt-space-3);
        --wt-action-padding: var(--wt-space-1) var(--wt-space-4) var(--wt-space-1) var(--wt-space-3);
        --wt-action-border: 0 solid transparent;
        --wt-action-border-color: transparent;
        --wt-action-radius: var(--wt-radius-sm);
        --wt-action-background: transparent;
        --wt-action-text: var(--wt-color-text);
        --wt-action-danger-text: var(--wt-color-danger);
        --wt-action-hover: var(--wt-color-field-fill);
        --wt-action-icon-color: var(--wt-color-text-muted);
        --wt-action-disabled-opacity: var(--wt-opacity-disabled);
        --wt-action-weight: var(--wt-font-weight-normal);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-text-align: start;
      }
      ::slotted(wt-button) {
        width: 100%;
      }
      ::slotted(hr) {
        ${actionDividerStyles}
      }
      ::slotted(:is(button, a[href])) {
        --wt-action-icon-flex: none;
        --wt-action-native-icon-color: var(--wt-color-text-muted);
        ${actionRowStyles}
      }
      ::slotted(:is(button, a[href]):not(:disabled, [aria-disabled="true"]):is(:hover, :active)) {
        background: var(--wt-color-field-fill);
      }
      ::slotted(:is(button, a[href]):is(:disabled, [aria-disabled="true"])) {
        ${disabledStyles}
      }
      ::slotted(:is(button, a[href]):focus-visible) {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
    `,
  ];

  @property() label = "";
  @property() icon = "kebab";
  @property() iconSize: WtIconSize = "md";
  /** The trigger edge the popup lines up with; "end" suits a menu at the trailing edge. */
  @property() align: "start" | "end" = "end";
  /** Prefer below to leave controls above the trigger visible. Ordinary popups may scroll below.
   * A wide menu sheet tries above when it cannot fit below. */
  @property({ type: Boolean, attribute: "opens-below" }) opensBelow = false;
  /** A wide menu sheet that does not fit above the trigger, with more room from the trigger's top
   * down than above it, opens over it, its top level with the trigger's top (never above the
   * window's top margin), and scrolls what does not fit below that. */
  @property({ type: Boolean, attribute: "opens-over" }) opensOver = false;
  /** For an ordinary popup, stay below and scroll even if fewer than one and a half rows fit. */
  @property({ type: Boolean, attribute: "stays-below" }) staysBelow = false;
  /** Opens the popup at its top, focusing a menu's checked choice without scrolling to it, for a
   * popup whose top says what its choices are for. Opened by a click with no pointer behind it, as a
   * key sends, it scrolls only as far as brings that choice into view. */
  @property({ type: Boolean, attribute: "starts-at-top" }) startsAtTop = false;
  /** Makes the anchored popup as wide as its trigger, within the usual maximum width. */
  @property({ type: Boolean, attribute: "fit-trigger", reflect: true }) fitTrigger = false;
  @property({ type: Boolean, attribute: "bottom-sheet", reflect: true }) bottomSheet = false;
  @property({ type: Boolean, attribute: "dock-to-bar" }) dockToBar = false;
  /** With `bottom-sheet`, passed to its `wt-step-sheet` as `floor`. */
  @property({ attribute: false }) floor: Element | null = null;
  /** With `bottom-sheet`, passed to its `wt-step-sheet` as `clear`. */
  @property({ attribute: false }) clear: Element | null = null;
  @property({ attribute: "sheet-heading" }) sheetHeading = "";
  @property({ attribute: "sheet-label" }) sheetLabel = "";
  @property({ type: Boolean, attribute: "focus-sheet" }) focusSheet = false;
  /** Stops the trigger and `show()` opening the popup, and closes it if it is open. */
  @property({ type: Boolean, reflect: true }) disabled = false;
  @state() private expanded = false;
  @state() private isMenu = false;
  @state() private directDelete: HTMLElement | null = null;
  @query('button[part="trigger"]') private nativeTrigger!: HTMLButtonElement;
  @queryAssignedElements({ slot: "opener" }) private openers!: HTMLElement[];
  @query("[popover]") private popup!: HTMLElement;
  @query(".actions") private actions!: HTMLElement;
  @query("wt-step-sheet") private stepSheet!: WtStepSheet | null;
  // The choice `starts-at-top` focused on opening, which placing the popup leaves where it is.
  #openedOn: HTMLElement | null = null;
  // The opening click carried no pointer (detail 0), as a key's click and a script's click() do.
  #fromKeys = false;
  #scrollTargets: EventTarget[] = [];
  #watchingOutsideFocus = false;
  #resizeFrame?: number;

  private get trigger(): HTMLElement {
    return this.openers[0] ?? this.nativeTrigger;
  }

  /** A sheet sliding away has closed, though its layer is still an open popover. */
  get #isOpen(): boolean {
    const popup = this.popup as HTMLElement | null;
    return popup !== null && popup.matches(":popover-open") && !layerLeaving(popup);
  }

  readonly #resize = new ResizeObserver(() => {
    if (this.#resizeFrame !== undefined) return;
    // Applying a size cap can resize the observed popup again.
    this.#resizeFrame = requestAnimationFrame(() => {
      this.#resizeFrame = undefined;
      this.positionPopup();
    });
  });
  override disconnectedCallback(): void {
    this.#setExpanded(false);
    this.stepSheet?.hideInMenu();
    this.removeAttribute("data-fallback-popover-open");
    this.#resize.disconnect();
    this.#stopTracking();
    super.disconnectedCallback();
  }

  #setExpanded(open: boolean): void {
    if (this.expanded === open) return;
    this.expanded = open;
    windowToggled(this, open);
    this.#watchBrowserCloses(open);
    this.dispatchEvent(
      new CustomEvent("wt-row-actions-toggle", { bubbles: true, composed: true, detail: { open } }),
    );
  }

  #stopWatchingWindows?: () => void;
  #pressedOutside = false;

  /** While a sheet is open, takes over the closes the browser would make at once (a tap outside
   * it, Escape from outside it, a window opening), so the sheet slides away from those too. */
  #watchBrowserCloses(open: boolean): void {
    const watch = open ? document.addEventListener : document.removeEventListener;
    for (const type of ["pointerdown", "pointerup"] as const)
      watch.call(document, type, this.#onPagePress as EventListener, true);
    watch.call(document, "keydown", this.#onPageEscape as EventListener);
    this.#stopWatchingWindows?.();
    this.#stopWatchingWindows = open ? onWindowOpening(this.#leaveUnder) : undefined;
  }

  /** The browser leaves open a menu that the window is drawn in. */
  readonly #leaveUnder = (window: Element): void => {
    if (!drawnInside(window, this.popup)) this.#leave();
  };

  readonly #leave = (): void => {
    if (!this.#isOpen || !this.stepSheet) return;
    holdLayer(this.popup);
    this.hide();
  };

  /** The browser closes the menu as a press that began outside it ends outside it. */
  readonly #onPagePress = (event: PointerEvent): void => {
    const path = event.composedPath();
    const outside = ![this.popup, this.trigger].some((node) => path.includes(node));
    if (event.type === "pointerdown") this.#pressedOutside = outside;
    else if (outside && this.#pressedOutside) this.#leave();
  };

  readonly #onPageEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || event.defaultPrevented || belongsToComposition(event)) return;
    if (!this.stepSheet || !this.#isOpen || surfaceOutside(this.popup)) return;
    event.preventDefault();
    this.#leave();
  };

  private onToggle(event: Event): void {
    event.stopPropagation();
    this.toggleAttribute(
      "data-fallback-popover-open",
      this.popup.classList.contains(":popover-open"),
    );
    if (this.#isOpen) this.#setExpanded(true);
    else this.#closed();
  }

  #closed(): void {
    this.#setExpanded(false);
    this.#openedOn = null;
    this.#resize.unobserve(this.popup);
    this.stepSheet?.hideInMenu();
    this.#stopTracking();
  }

  private onTriggerClick(event: MouseEvent): void {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (this.directDelete) {
      event.stopPropagation();
      const action = this.directDelete;
      (action.shadowRoot?.querySelector<HTMLButtonElement>("button") ?? action).click();
      return;
    }
    if (this.#isOpen) this.hide();
    else {
      this.#fromKeys = event.detail === 0;
      this.show();
      this.#fromKeys = false;
    }
  }

  /** Opens and places a drawn menu. A popover can only open while connected to the page. */
  show(): void {
    const popup = this.popup as HTMLElement | null;
    const sheet = this.stepSheet;
    if (
      this.directDelete ||
      this.disabled ||
      popup === null ||
      sheet?.hasUpdated === false ||
      !this.isConnected ||
      this.#isOpen
    )
      return;
    endLeaving(popup);
    const opener = this.openers[0];
    popup.showPopover(opener ? { source: opener } : undefined);
    // A sibling can render before the browser's queued toggle event reaches this menu.
    this.#setExpanded(popup.matches(":popover-open"));
    if (!popup.matches(":popover-open")) return;
    // A closed popup keeps where it was scrolled to.
    if (this.startsAtTop) popup.scrollTop = 0;
    if (!sheet) this.positionPopup();
    this.#resize.observe(popup);
    this.#stopTracking();
    window.addEventListener("resize", this.onWindowResize);
    this.#scrollTargets = scrollAncestors(this);
    for (const target of this.#scrollTargets) target.addEventListener("scroll", this.#onScroll);
    if (opener) {
      document.addEventListener("focusin", this.#onOutsideFocus);
      this.#watchingOutsideFocus = true;
    }
    const options = this.menuRows();
    const selection =
      options.find((row) => row.getAttribute("aria-checked") === "true") ?? options[0];
    if (sheet) this.#showSheet(sheet, selection ? "menu" : undefined);
    if (selection) {
      selection.focus({ preventScroll: this.startsAtTop });
      if (this.startsAtTop && this.#fromKeys) selection.scrollIntoView({ block: "nearest" });
      else if (this.startsAtTop) this.#openedOn = selection;
    }
  }

  #showSheet(sheet: WtStepSheet, focus?: "menu"): void {
    const { style } = this.popup;
    for (const property of ["top", "bottom", "left", "max-height", "width", "min-width"])
      style.removeProperty(property);
    sheet.showInMenu({
      layer: this.popup,
      host: this,
      trigger: this.trigger,
      focus: focus ?? (this.focusSheet ? "sheet" : "row"),
      preferBelow: this.opensBelow,
      opensOver: this.opensOver,
    });
  }

  hide({ restoreFocus = false } = {}): void {
    if (this.#isOpen && this.stepSheet) {
      const focusInside = this.popup.matches(":focus-within");
      this.#closed();
      // The browser gives focus back only as the popover closes, which waits for the slide.
      if (focusInside && !restoreFocus) this.trigger.focus({ preventScroll: true });
    } else {
      if (this.#isOpen) this.popup.hidePopover();
      this.#stopTracking();
    }
    if (restoreFocus) this.trigger?.focus();
  }

  /** Places an open popup again against the trigger's current position, for a host that moves the
   * trigger without changing the popup's size or the window's. Does nothing while it is closed or
   * before the first render. */
  reposition(): void {
    if ((this.popup as HTMLElement | null) !== null) this.positionPopup();
  }

  private readonly onWindowResize = (): void => {
    this.positionPopup();
    if (!this.bottomSheet) return;
    const focused = this.menuRows().find((row) => row.matches(":focus-within"));
    if (focused !== this.#openedOn) focused?.scrollIntoView({ block: "nearest" });
  };
  readonly #onScroll = (event: Event): void => {
    if (!this.bottomSheet) {
      const { bottom, top, right, left } = this.trigger.getBoundingClientRect();
      let clipTop = 0;
      let clipLeft = 0;
      let clipBottom = document.documentElement.clientHeight;
      let clipRight = document.documentElement.clientWidth;
      const scroller = event.currentTarget;
      if (scroller instanceof Element) {
        const box = scroller.getBoundingClientRect();
        const topEdge = box.top + scroller.clientTop;
        const leftEdge = box.left + scroller.clientLeft;
        clipTop = Math.max(clipTop, topEdge);
        clipLeft = Math.max(clipLeft, leftEdge);
        clipBottom = Math.min(clipBottom, topEdge + scroller.clientHeight);
        clipRight = Math.min(clipRight, leftEdge + scroller.clientWidth);
      }
      if (bottom <= clipTop || top >= clipBottom || right <= clipLeft || left >= clipRight) {
        this.hide();
        return;
      }
    }
    this.positionPopup(false);
  };
  readonly #onOutsideFocus = (event: Event): void => {
    if (!event.composedPath().includes(this)) this.hide();
  };

  #stopTracking(): void {
    if (this.#resizeFrame !== undefined) {
      cancelAnimationFrame(this.#resizeFrame);
      this.#resizeFrame = undefined;
    }
    if (this.#scrollTargets.length === 0) return;
    window.removeEventListener("resize", this.onWindowResize);
    if (this.#watchingOutsideFocus) {
      document.removeEventListener("focusin", this.#onOutsideFocus);
      this.#watchingOutsideFocus = false;
    }
    for (const target of this.#scrollTargets) target.removeEventListener("scroll", this.#onScroll);
    this.#scrollTargets = [];
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("disabled") && this.disabled) this.hide();
    if (!this.#isOpen) return;
    if (!changed.has("bottomSheet")) return;
    const sheet = this.stepSheet;
    if (sheet) {
      void sheet.updateComplete.then(() => {
        if (this.stepSheet === sheet && this.#isOpen) this.#showSheet(sheet, "menu");
      });
    } else {
      this.removeAttribute("data-sheet-panel");
      this.positionPopup();
    }
  }

  private positionPopup(keepFocusedRowVisible = true): void {
    if (!this.#isOpen) return;
    if (this.stepSheet) {
      this.stepSheet.reposition();
      return;
    }
    const { trigger, gap, border, height, room, contentTop, viewportWidth, viewportHeight } =
      this.#measure();
    let cap = room;
    const opensBelow = this.opensBelow || this.staysBelow;
    let below = opensBelow;
    if (below && height > room) {
      const rows = this.rows();
      if (
        rows.length > 0 &&
        rows.at(-1)!.getBoundingClientRect().bottom - contentTop > room - border
      ) {
        const middles = rows
          .map((row) => {
            const box = row.getBoundingClientRect();
            return box.top + box.height / 2 - contentTop;
          })
          .filter((middle) => middle <= room - border);
        below = this.staysBelow || middles.length >= 2;
        // A half-visible next row signals that more actions can be scrolled into view.
        if (middles.length > 0) cap = Math.max(...middles) + border;
      }
    }
    const mode = below ? "below" : "above";
    const placement = popupPlacement(trigger, height, viewportHeight, mode, { gap });
    const scrollTop = this.popup.scrollTop;
    this.popup.style.maxHeight = `${below ? cap : placement.maxHeight}px`;
    const popup = this.popup.getBoundingClientRect();
    const alignRight = (this.align === "end") !== (getComputedStyle(this).direction === "rtl");
    const { left, top, bottom } = popupPlacement(trigger, popup.height, viewportHeight, mode, {
      gap,
      inline: {
        anchor: trigger,
        width: popup.width,
        viewportWidth,
        alignRight,
      },
    });
    this.popup.style.left = `${left}px`;
    // Keep an above menu on its trigger edge even before the next size observation.
    this.popup.style.top = bottom === undefined ? `${top}px` : "auto";
    this.popup.style.bottom = bottom === undefined ? "auto" : `${bottom}px`;
    this.popup.scrollTop = scrollTop;
    if (keepFocusedRowVisible) {
      const focused = this.rows().find((row) => row.matches(":focus-within"));
      if (focused !== this.#openedOn) focused?.scrollIntoView({ block: "nearest" });
    }
  }

  /** While the popup is open, as in its `wt-row-actions-toggle` open event, how far the room under
   * the trigger falls short of what a `stays-below` popup needs to show its first `count` actions
   * whole: the next action's middle plus the border, the rule `positionPopup` caps it by and which
   * this repeats, or, with no action after them, the whole popup with its padding. 0 or less when it
   * is enough; closed, the answer means nothing. */
  roomShortfall(count: number): number {
    const { border, height, room, contentTop } = this.#measure();
    const next = this.rows()[count]?.getBoundingClientRect();
    return (next ? next.top + next.height / 2 - contentTop + border : height) - room;
  }

  #measure() {
    const trigger = this.trigger.getBoundingClientRect();
    const { clientWidth: viewportWidth, clientHeight: viewportHeight } = document.documentElement;
    this.popup.style.setProperty("--popup-viewport-width", `${viewportWidth}px`);
    // Set before measuring, as text that wraps at this width is taller.
    if (this.fitTrigger) this.popup.style.width = `${trigger.width}px`;
    else this.popup.style.removeProperty("width");
    if (this.openers.length > 0)
      this.popup.style.minWidth = `min(${trigger.width}px, ${viewportWidth}px - 2 * var(--wt-space-2))`;
    const gap = parseFloat(getComputedStyle(this).getPropertyValue("--wt-space-1")) || 0;
    const style = getComputedStyle(this.popup);
    const border = this.popup.offsetHeight - this.popup.clientHeight;
    const height =
      this.actions.getBoundingClientRect().height +
      parseFloat(style.paddingTop) +
      parseFloat(style.paddingBottom) +
      border;
    const room = popupPlacement(trigger, height, viewportHeight, "below", { gap }).maxHeight;
    const contentTop =
      this.popup.getBoundingClientRect().top + this.popup.clientTop - this.popup.scrollTop;
    return { trigger, gap, border, height, room, contentTop, viewportWidth, viewportHeight };
  }

  /** The menu's drawn actions, slotted directly or inside a slotted group. */
  private rows(): Element[] {
    const selector = "button, a[href], wt-button, wt-menu-row[action]";
    return this.popup
      .querySelector("slot")!
      .assignedElements({ flatten: true })
      .flatMap((element) =>
        element.matches(selector) ? [element] : [...element.querySelectorAll(selector)],
      )
      .filter((row) => row.getBoundingClientRect().height > 0);
  }

  // Judged while capturing, before the action's own listeners: a real click runs microtasks after
  // each listener, so an update its handler schedules can disable the action before the click bubbles to `onAction`.
  private readonly judgeAction = {
    capture: true,
    handleEvent: (event: MouseEvent) => {
      this.cancelDisabledLink(event);
      if (this.closesMenu(event)) {
        this.closingClicks.add(event);
        this.trigger.focus();
      }
    },
  };
  // A middle-click opens a link in a new tab through `auxclick`, which fires no `click`.
  private readonly judgeAuxclick = {
    capture: true,
    handleEvent: (event: MouseEvent) => this.cancelDisabledLink(event),
  };
  private readonly closingClicks = new WeakSet<Event>();

  private closesMenu(event: MouseEvent): boolean {
    const path = event.composedPath();
    // Everything before the host is inside the menu, including a slotted element's shadow root.
    if (
      path
        .slice(0, path.indexOf(this))
        .some((node) => node instanceof HTMLElement && node.hasAttribute("data-keep-open"))
    )
      return false;
    const action = this.actionOf(event);
    return (
      action !== undefined &&
      !action.hasAttribute("disabled") &&
      action.getAttribute("aria-disabled") !== "true"
    );
  }

  private cancelDisabledLink(event: MouseEvent): void {
    if (this.actionOf(event)?.matches('a[href][aria-disabled="true"]')) event.preventDefault();
  }

  private actionOf(event: MouseEvent): HTMLElement | undefined {
    return event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.matches("button, a[href], wt-button"),
      );
  }

  private onPopupClick(event: MouseEvent): void {
    if (!this.bottomSheet || event.target !== this.popup) return;
    event.stopPropagation();
    this.hide({ restoreFocus: true });
  }

  private onAction(event: MouseEvent): void {
    if (this.closingClicks.has(event) && this.#isOpen) this.hide();
  }

  private menuContent(): Element | undefined {
    return this.popup
      .querySelector("slot")!
      .assignedElements({ flatten: true })
      .flatMap((element) =>
        element.matches('[role="menu"]')
          ? [element]
          : [...element.querySelectorAll('[role="menu"]')],
      )[0];
  }

  private menuRows(): HTMLElement[] {
    return [
      ...(this.menuContent()?.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]',
      ) ?? []),
    ].filter(
      (row) =>
        !row.matches(':disabled, [disabled], [aria-disabled="true"]') &&
        row.getClientRects().length > 0 &&
        getComputedStyle(row).visibility !== "hidden",
    );
  }

  private onSlotChange(): void {
    this.isMenu = this.menuContent() !== undefined;
    const actions = this.popup.querySelector("slot")!.assignedElements({ flatten: true });
    this.directDelete =
      actions.length === 1 &&
      actions[0]!.matches('wt-button[data-action="delete"], button[data-action="delete"]')
        ? (actions[0] as HTMLElement)
        : null;
  }

  private sheetControls(): HTMLElement[] {
    return [...tabbables(this.popup, undefined, true)];
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || !this.#isOpen) return;
    if (event.key === " " && event.composedPath()[0] instanceof HTMLAnchorElement) {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.hide({ restoreFocus: true });
      return;
    }
    if (this.menuContent() === undefined) {
      if (!this.bottomSheet || event.key !== "Tab") return;
      const controls = this.sheetControls();
      const target = event.composedPath()[0] as HTMLElement;
      // A nested list dismisses itself and focuses its trigger before Tab reaches the sheet.
      const current = controls.findIndex((control) => control.matches(":focus"));
      if (current >= 0 && controls[current + (event.shiftKey ? -1 : 1)]) return;
      if (
        this.focusSheet &&
        target.getAttribute("part") === "sheet" &&
        !event.shiftKey &&
        controls.length > 0
      )
        return;
      event.preventDefault();
      this.hide({ restoreFocus: true });
      return;
    }
    if (event.key === "Tab") {
      this.hide();
      this.trigger.focus();
      return;
    }
    const rows = this.menuRows();
    const at = rows.findIndex((row) => event.composedPath().includes(row));
    if (at === -1 && this.openers.length > 0) return;
    const next = popupIndex(event.key, at, rows.length);
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    rows[next]?.focus();
  }

  override render() {
    const rows = html`<slot @slotchange=${this.onSlotChange} @click=${this.onAction}></slot>`;
    return html`
      <slot name="opener" @click=${this.onTriggerClick} @keydown=${this.onKeydown}>
        <button
          type="button"
          part="trigger"
          aria-label=${this.directDelete?.getAttribute("aria-label") ?? this.label}
          aria-expanded=${this.directDelete ? nothing : this.expanded}
          aria-haspopup=${this.directDelete ? nothing : this.bottomSheet ? "dialog" : this.isMenu ? "menu" : nothing}
          popovertarget=${this.directDelete ? nothing : "actions"}
          ?disabled=${this.disabled}
        >
          <slot name="trigger"
            ><wt-icon name=${this.directDelete ? "bin" : this.icon} size=${this.iconSize}></wt-icon
          ></slot>
          <slot name="badge"></slot>
        </button>
      </slot>
      <div
        id="actions"
        part="popup"
        popover
        @toggle=${this.onToggle}
        @keydown=${this.onKeydown}
        @keyup=${pressLinkOnSpace}
        @click=${this.onPopupClick}
      >
        ${
          this.bottomSheet
            ? html`<wt-step-sheet
                action-sheet
                .align=${this.align}
                .dockToBar=${this.dockToBar}
                .floor=${this.floor}
                .clear=${this.clear}
                .heading=${this.sheetHeading}
                .ariaLabel=${this.sheetLabel || this.label}
                exportparts="sheet, rows, handle, heading"
                @wt-step-sheet-dismiss=${(event: Event) => {
                  event.stopPropagation();
                  this.hide({ restoreFocus: true });
                }}
                @click=${this.judgeAction}
                @auxclick=${this.judgeAuxclick}
                >${rows}</wt-step-sheet
              >`
            : html`<div class="actions" @click=${this.judgeAction} @auxclick=${this.judgeAuxclick}>
                ${rows}
              </div>`
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-row-actions": WtRowActions;
  }
}

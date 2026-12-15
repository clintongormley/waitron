import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { Gestures } from "../gestures.js";
import { deepActiveElement, drawnElements, isTabbable, tabbables } from "../tabbable.js";
import "./wt-icon.js";
import "./wt-icon-button.js";
import "./wt-dialog.js";
import { headingBack, headingBackStyles } from "./dialog-heading-back.js";
import type { WtDialog } from "./wt-dialog.js";
import { closeLayer, endLeaving, layerLeaving, leaveLayer } from "../leaving-layer.js";
import { surfaceShown, windowToggled } from "../modal-layer.js";
import { contentEnd, measuredWith, scrollersOf } from "./step-sheet-measure.js";
import {
  drawnBox,
  forgetMenuPanel,
  menuLayerOf,
  type MenuPanelPlace,
  menuPanelBeside,
  menuPanelWide,
  placeMenuPanel,
  rememberMenuPanel,
  setPanelStart,
} from "./menu-panel-placement.js";
import {
  menuSheetBackIconStyles,
  menuSheetBackStyles,
  menuSheetForcedEdgeStyles,
  menuSheetHandleStyles,
  menuSheetHeadingStyles,
  menuSheetMessageStyles,
  menuSheetRowsStyles,
  sheetLayerOpenStyles,
  sheetLayerStyles,
  sheetSurfaceStyles,
  stepSheetRules,
} from "./menu-sheet-styles.js";
import { watchLastLine } from "./menu-sheet-last-line.js";
import { carryVeilOn, fadeCarriedVeilOut, openSheetAround } from "./menu-sheet-veil.js";

const SWIPE_CLOSE_PX = 60;

interface ActionSheetMenu {
  layer: HTMLElement;
  host: HTMLElement;
  trigger: HTMLElement;
  focus: "row" | "sheet" | "menu";
  preferBelow: boolean;
  opensOver: boolean;
}

/** The room step sheets give at the end of a scroller: what each sheet has added to its padding,
 * and the scroller's own inline padding to put back once none adds any. */
interface Room {
  value: string;
  priority: string;
  base: number;
  added: Map<WtStepSheet, number>;
}
const rooms = new WeakMap<HTMLElement, Room>();
/** The step last opened from each anchor. */
const stepsFrom = new WeakMap<Element, WtStepSheet>();

/** Pads `scroller` by the most any sheet has added, or puts its own padding back. */
function padBy(scroller: HTMLElement, room: Room): void {
  if (room.added.size === 0) {
    scroller.style.setProperty("padding-block-end", room.value, room.priority);
    rooms.delete(scroller);
  } else {
    const added = Math.max(...room.added.values());
    scroller.style.setProperty("padding-block-end", `${room.base + added}px`, "important");
  }
}

export type WtStepSheetDismissReason = "escape" | "backdrop" | "swipe" | "close" | "navigation";

/** Its page owns `open`, so a dismiss request can ask about unsaved changes before closing. */
@customElement("wt-step-sheet")
export class WtStepSheet extends LitElement {
  static override styles = [
    baseStyles,
    headingBackStyles,
    css`
      :host {
        display: contents;
      }
      [popover] {
        position: fixed;
        margin: 0;
        color: var(--wt-color-text);
        text-align: start;
        ${sheetLayerStyles}
      }
      [popover]:is(:popover-open, .\\:popover-open) {
        ${sheetLayerOpenStyles}
      }
      :host([data-sheet-panel]) [popover]:is(:popover-open, .\\:popover-open) {
        place-items: center;
      }
      /* The panel's placement reads this padding as the highest its top may go, less a gap. */
      :host([data-sheet-panel]) [popover] {
        padding-block-start: max(var(--wt-keyboard-top), var(--wt-step-sheet-panel-top, 0px));
      }
      .sheet {
        display: flex;
        flex-direction: column;
        ${sheetSurfaceStyles}
      }
      .sheet:focus {
        outline: none;
      }
      .grip {
        display: flex;
        flex-direction: column;
        flex: none;
      }
      :host(:not([data-sheet-panel])) .grip {
        touch-action: pan-x pinch-zoom;
      }
      .handle {
        ${menuSheetHandleStyles}
      }
      wt-dialog {
        --wt-dialog-surface: var(--wt-color-surface);
      }
      wt-dialog::part(dialog) {
        inset-inline: var(--wt-row-actions-sheet-inline-inset, 0px);
        inset-block: auto var(--wt-keyboard-inset);
        inline-size: auto;
        max-inline-size: var(--wt-form-max-width);
        margin-block: 0;
        max-block-size: calc(var(--wt-dialog-band) - var(--wt-tap-min));
        border-block-end: 0;
        border-radius: var(--wt-radius-lg) var(--wt-radius-lg) 0 0;
        box-shadow: var(--wt-menu-sheet-shadow);
        clip-path: var(--wt-step-sheet-shadow-clip);
      }
      :host([data-centered]) wt-dialog::part(dialog) {
        inset-block: var(--wt-keyboard-top) var(--wt-keyboard-inset);
        inline-size: var(--wt-step-sheet-centered-width, var(--wt-menu-sheet-panel-width));
        margin-block: auto;
        border-radius: var(--wt-radius-lg);
        box-shadow: var(--wt-shadow-2);
      }
      :host([data-centered]) wt-dialog .sheet {
        border-radius: 0;
        box-shadow: none;
      }
      :host([data-centered]) wt-dialog .handle {
        display: none;
      }
      wt-dialog::part(body) {
        display: flex;
        padding: 0;
        overflow: hidden;
      }
      wt-dialog .sheet {
        max-height: none;
        border: 0;
      }
      wt-dialog .rows {
        padding-inline: var(--wt-space-4);
        padding-block-end: max(var(--wt-space-5), env(safe-area-inset-bottom));
      }
      wt-dialog.form::part(dialog) {
        box-sizing: border-box;
        inline-size: 100%;
        max-inline-size: none;
        padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
        padding-block-end: env(safe-area-inset-bottom);
      }
      :host([data-form-wide]) wt-dialog.form::part(dialog) {
        inset-inline: var(--wt-space-2);
        inset-block: calc(var(--wt-keyboard-top) + var(--wt-dialog-margin))
          calc(var(--wt-keyboard-inset) + var(--wt-dialog-margin));
        inline-size: min(var(--wt-form-max-width), calc(100% - 2 * var(--wt-space-2)));
        margin-block: auto;
        border-radius: var(--wt-radius-lg);
        box-shadow: var(--wt-shadow-2);
      }
      wt-dialog.form .sheet {
        max-inline-size: none;
        padding-inline: 0;
        background: transparent;
        box-shadow: none;
        --wt-form-actions-surface: var(--wt-dialog-surface);
      }
      wt-dialog.form .rows {
        padding: var(--wt-space-2) var(--wt-space-5) var(--wt-space-4);
      }
      .form-heading {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--wt-space-2);
        padding: var(--wt-space-2) var(--wt-space-3) 0 var(--wt-space-5);
      }
      :host([data-form-wide]) .form-heading {
        padding-block-start: var(--wt-space-3);
      }
      .form-heading wt-icon-button {
        --wt-font-size-md: var(--wt-space-5);
      }
      :host([data-form-wide]) wt-dialog.form .handle {
        display: none;
      }
      /* As a wide menu sheet's panel, so a step opened from one keeps its place and size. */
      :host([data-sheet-panel]) .sheet {
        inline-size: var(--wt-menu-sheet-panel-width);
        max-inline-size: 100%;
        max-height: calc(
          100dvh - var(--wt-keyboard-top) - var(--wt-keyboard-inset) - var(
              --wt-row-actions-bottom
            ) -
            2 * var(--wt-space-2)
        );
        padding-block-start: var(--wt-space-4);
        border-radius: var(--wt-radius-lg);
        box-shadow: var(--wt-shadow-2);
      }
      :host([dock-to-bar][data-sheet-panel]) .sheet {
        border-end-start-radius: 0;
        border-end-end-radius: 0;
      }
      /* Drawn level with its trigger's top, it takes a row's corners so the trigger's do not show
         past its own. */
      :host([data-sheet-panel][data-over-trigger]) .sheet {
        border-start-start-radius: var(--wt-radius-md);
        border-start-end-radius: var(--wt-radius-md);
      }
      :host([data-sheet-panel]) .handle {
        display: none;
      }
      :host([action-sheet][data-sheet-panel]) .sheet {
        padding-block-start: 0;
      }
      :host([action-sheet][data-sheet-panel]) .sheet:not(:has(h2)) .rows {
        padding-block-start: var(--wt-space-4);
      }
      /* Until it is placed with its rows in, the panel is drawn but not seen. */
      :host([data-placing]) .sheet {
        opacity: 0;
      }
      h2 {
        ${menuSheetHeadingStyles}
      }
      :host([action-sheet]) h2 {
        padding-block-start: var(--wt-menu-sheet-heading-padding-top);
      }
      .back:not(.heading-back) {
        ${menuSheetBackStyles}
      }
      .back:not(.heading-back) wt-icon {
        ${menuSheetBackIconStyles}
      }
      .back:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .heading-row {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        padding: var(--wt-space-2) var(--wt-space-5);
      }
      .heading-row h2 {
        margin: 0;
        padding: 0;
      }
      .message,
      .rows ::slotted(:is([data-sheet-message], [data-sheet-question])) {
        ${menuSheetMessageStyles}
      }
      .rows ::slotted([data-sheet-question]) {
        padding-block-end: var(--wt-space-3);
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
        font-size: var(--wt-menu-row-label-size);
      }
      :host([message-tone="danger"]) .message,
      .rows ::slotted([data-sheet-message][data-tone="danger"]) {
        color: var(--wt-color-danger);
      }
      .rows {
        ${menuSheetRowsStyles}
      }
      :host([dock-to-bar]) .rows {
        padding-block-end: 0;
      }
      /* Rows that no longer fit scroll; a row with a minimum height would otherwise shrink to it. */
      .rows ::slotted(*) {
        flex-shrink: 0;
      }
      :host([action-sheet]) ::slotted([data-sheet-heading]) {
        ${menuSheetHeadingStyles}
        padding-block-start: var(--wt-space-4);
      }
      @media (forced-colors: active) {
        .sheet {
          ${menuSheetForcedEdgeStyles}
        }
      }
    `,
    stepSheetRules,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  @property({ type: Boolean, reflect: true }) modal = false;
  @property({ type: Boolean, reflect: true }) centered = false;
  @property({ type: Boolean, attribute: "form-layout" }) formLayout = false;
  @property({ attribute: "close-label" }) closeLabel = "";
  @property({ type: Boolean, attribute: "focus-sheet" }) focusSheet = false;
  @property({ type: Boolean, reflect: true, attribute: "action-sheet" }) actionSheet = false;
  @property({ type: Boolean, reflect: true, attribute: "dock-to-bar" }) dockToBar = false;
  @property({ attribute: "aria-label" }) override ariaLabel: string | null = null;
  /** Read after `heading` in the dialog's name, for a page that draws what the step is about in
   * its own rows. */
  @property({ attribute: "name-detail" }) nameDetail = "";
  /** What the step is about, drawn after a chevron on the Back button; no Back without it. */
  @property({ attribute: "back-label" }) backLabel = "";
  @property({ type: Boolean, attribute: "heading-back" }) headingBack = false;
  @property({ type: Boolean, attribute: "back-disabled" }) backDisabled = false;
  /** While set, no row takes a tap or a key. */
  @property({ type: Boolean, reflect: true }) busy = false;
  @property() message = "";
  /** `danger` draws `message` in the danger colour, as a refusal. */
  @property({ attribute: "message-tone", reflect: true }) messageTone: "" | "danger" = "";
  /** The control whose menu sheet this step continues. Above the menu panel breakpoint the step is
   * then drawn as that menu's panel, beside it or centred if it is not drawn, placed when the step
   * opens and when the window resizes; without one the step rises from the bottom at every width.
   * The anchor's menu, if still open as the step opens, closes once the step is seen. */
  @property({ attribute: false }) anchor: Element | null = null;
  /** The anchor's edge the wide panel lines up with, as that menu's `align`. */
  @property() align: "start" | "end" = "start";
  /** An element such as a page's own buttons. While it is drawn, its top, less a gap, stands for the
   * window's bottom margin in placing the wide panel where that is higher. The panel is placed
   * again when it changes size or is replaced, not when it only moves. */
  @property({ attribute: false }) floor: Element | null = null;
  /** An element such as the row the step acts on, which the wide panel keeps clear of while it is
   * drawn, as {@link placeMenuPanel} describes. A bottom sheet it shows itself (not one drawn for
   * `wt-row-actions`, nor a `modal` one) keeps clear of it as far as scrolling allows, padding the
   * end of an element set to scroll that holds it, never the page, while it is shown; past that
   * it covers the element rather than scroll away its head and first two rows, or any row up to
   * the last one marked `data-sheet-keep`. The panel is placed again when it changes size or is
   * replaced, not when it only moves. */
  @property({ attribute: false }) clear: Element | null = null;

  @query("[popover]") private layer!: HTMLElement;
  @query(".sheet") private sheet!: HTMLElement;
  @query(".rows") private rows!: HTMLElement;
  @query("wt-dialog") private dialog!: WtDialog | null;
  @query(".grip") private grip!: HTMLElement;
  #actionMenu?: ActionSheetMenu;
  #swipe?: Gestures;
  #opener: HTMLElement | null = null;
  #focusing: Promise<void> = Promise.resolve();
  // The panel's place, which rows arriving later continue from.
  #panelPlace?: MenuPanelPlace;
  // The anchor's menu panel's place as this step opens, which its first place continues from.
  #carried?: MenuPanelPlace;
  // The anchor's menu, open as this step opened, which shows until the step is seen.
  #menu: HTMLElement | null = null;
  #under?: WtStepSheet | undefined;
  // The control this step last remembered its own place against; a menu's is its host's.
  #rememberedOn: Element | null = null;
  // Rows added after opening can outgrow the panel's side, or a bottom sheet's room below its
  // `clear` element. Placing it from this callback would resize the observed sheet inside it,
  // which the browser reports as a loop. The rows, and the box that holds them, are watched as
  // well as the sheet: a sheet already as tall as its room grows no further, and a message drawn
  // above the rows shrinks only that box. The floor and the clear element are watched too: the
  // floor's top moves as it grows, and the clear element's bottom does.
  readonly #sheetResize = new ResizeObserver(() =>
    requestAnimationFrame(() => {
      if (this.#isShown() && (this.hasAttribute("data-sheet-panel") || this.clear)) this.#place();
    }),
  );
  #watchedRows = new Set<Element>();
  #roomIn: HTMLElement | null = null;
  #pointerInput = false;
  // A step replaces its rows while `open` stays true; the removed row took focus with it.
  readonly #rowsWatch = new MutationObserver(() => {
    if (this.#isShown() && !this.#holdsFocus()) this.#focusStart(true);
  });

  constructor() {
    super();
    this.addEventListener("pointerdown", () => (this.#pointerInput = true), { capture: true });
    this.addEventListener("keydown", () => (this.#pointerInput = false), { capture: true });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.actionSheet) return;
    this.#rowsWatch.observe(this, { childList: true, subtree: true });
    // A popover taken off the page closes; put back, it opens again.
    if (this.hasUpdated && this.open) void this.updateComplete.then(() => this.#show());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    windowToggled(this, false);
    this.#swipe?.disconnect();
    this.#swipe = undefined;
    this.#rowsWatch.disconnect();
    this.#stopWatching();
    window.removeEventListener("resize", this.#place);
    this.#forgetPlace();
    this.#giveRoomBack();
  }

  /** A later step on the same control does not continue from where this one ended. */
  #forgetPlace(): void {
    if (this.#rememberedOn) forgetMenuPanel(this.#rememberedOn, this);
    this.#rememberedOn = null;
  }

  protected override async getUpdateComplete(): Promise<boolean> {
    const result = await super.getUpdateComplete();
    await this.dialog?.updateComplete;
    await this.#focusing;
    return result;
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("anchor") && this.#rememberedOn !== this.anchor) this.#forgetPlace();
    for (const key of ["floor", "clear"] as const) {
      if (!changed.has(key) || !this.#isShown()) continue;
      const old = changed.get(key);
      if (old) this.#sheetResize.unobserve(old);
      const now = this[key];
      if (now) this.#sheetResize.observe(now);
      else this.#place();
    }
    if (this.actionSheet) return;
    if (!changed.has("open")) {
      if (this.modal && this.open && changed.has("centered")) this.#place();
      return;
    }
    if (this.open) this.#show();
    else if (changed.get("open") === true) this.#hide();
  }

  #isShown(): boolean {
    return (
      this.hasUpdated &&
      this.isConnected &&
      this.open &&
      (this.modal ? this.dialog?.open === true : this.#openLayer.matches(":popover-open"))
    );
  }

  #holdsFocus(): boolean {
    return this.matches(":focus-within") || this.sheet.matches(":focus-within");
  }

  get #openLayer(): HTMLElement {
    return this.#actionMenu?.layer ?? this.layer;
  }

  /** The row menu owns its automatic popover. The sheet draws and places the content inside it. */
  showInMenu(menu: ActionSheetMenu): void {
    this.#actionMenu = menu;
    this.open = true;
    this.#show();
  }

  hideInMenu(): void {
    if (!this.#actionMenu) return;
    this.hide();
    this.#actionMenu = undefined;
  }

  /** Closes the sheet now, rather than when it next draws. */
  hide(): void {
    this.open = false;
    if (this.hasUpdated) this.#hide();
  }

  reposition(): void {
    if (this.#isShown()) this.#place();
  }

  #show(): void {
    if (!this.isConnected) return;
    const actions = this.#actionMenu;
    this.#swipe?.disconnect();
    if (this.grip)
      this.#swipe = new Gestures(this.grip, {
        panEnd: ({ travelX, travelY }) => {
          if (
            !this.hasAttribute("data-sheet-panel") &&
            !this.hasAttribute("data-form-wide") &&
            travelY >= SWIPE_CLOSE_PX &&
            travelY > Math.abs(travelX)
          )
            this.#dismiss("swipe");
        },
      });
    if (this.modal) {
      this.#place();
      window.addEventListener("resize", this.#place);
      this.#focusStart();
      return;
    }
    if (!actions) {
      endLeaving(this.layer);
      if (this.layer.matches(":popover-open")) return;
      const active = deepActiveElement();
      this.#opener = active instanceof HTMLElement ? active : null;
      this.#menu = menuLayerOf(this.anchor);
      const veiled = this.#menu !== null && !layerLeaving(this.#menu);
      this.layer.toggleAttribute("data-over-menu", veiled);
      if (this.anchor) stepsFrom.set(this.anchor, this);
      this.layer.showPopover();
      this.#setInPlace(this.#menu);
      surfaceShown(this.layer);
      windowToggled(this, true);
    }
    this.#panelPlace = undefined;
    const anchor = actions?.host ?? this.anchor;
    this.#carried =
      anchor === null ? undefined : menuPanelBeside(anchor, actions?.host ?? this, !!actions);
    // Back to a menu whose step is still open, or sliding away.
    const step = actions && stepsFrom.get(actions.host);
    const left = step && (layerLeaving(step.layer) || step.#isShown()) ? step.layer : null;
    const under = (this.#under = actions && openSheetAround(actions.host));
    if (actions) this.#openLayer.toggleAttribute("data-over-menu", under !== undefined);
    this.removeAttribute("data-covered");
    const replaced = left ?? (under ? under.#openLayer : null);
    if (actions) this.#setInPlace(replaced);
    endLeaving(left);
    this.#place();
    // A page adds rows as the step opens; they are all drawn by the next frame.
    if (this.hasAttribute("data-sheet-panel")) {
      this.toggleAttribute("data-placing", true);
      requestAnimationFrame(() => this.#settle());
    } else this.#takeOver();
    this.#sheetResize.observe(this.sheet);
    this.#sheetResize.observe(this.rows);
    if (this.floor) this.#sheetResize.observe(this.floor);
    if (this.clear) this.#sheetResize.observe(this.clear);
    this.#watchRows();
    if (!actions) {
      window.addEventListener("resize", this.#place);
      this.#focusStart();
    } else if (actions.focus !== "menu") {
      this.#focusFirst();
    }
  }

  #watchRows(): void {
    if (!this.#isShown()) return;
    const rows = new Set(slottedElements(this.rows));
    for (const row of this.#watchedRows) if (!rows.has(row)) this.#sheetResize.unobserve(row);
    for (const row of rows) if (!this.#watchedRows.has(row)) this.#sheetResize.observe(row);
    this.#watchedRows = rows;
  }

  #stopWatching(): void {
    this.#sheetResize.disconnect();
    this.#watchedRows.clear();
  }

  #settle(): void {
    if (!this.hasAttribute("data-placing")) return;
    this.#panelPlace = undefined;
    if (this.#isShown()) this.#place();
    // The panel moves from the place it was last drawn at, so draws it where this one starts.
    void getComputedStyle(this.sheet).translate;
    this.#carried = undefined;
    this.removeAttribute("data-placing");
    this.#takeOver();
  }

  #setInPlace(replaced: HTMLElement | null): void {
    for (const each of [this, this.#openLayer])
      each?.toggleAttribute("data-in-place", replaced !== null);
    if (replaced) carryVeilOn(replaced, this.#openLayer);
  }

  /** Closes the anchor's menu in the frame this step is first seen, so no frame shows neither. */
  #takeOver(): void {
    if (this.#menu && this.#isShown()) closeLayer(this.#menu);
    this.#menu = null;
    if (!this.#under) this.#openLayer.removeAttribute("data-over-menu");
    for (const mark of ["data-covered", "data-in-place"]) this.#under?.toggleAttribute(mark, true);
  }

  readonly #place = (): void => {
    if (this.modal) {
      const wide = (this.centered || this.formLayout) && menuPanelWide(this);
      this.toggleAttribute("data-centered", this.centered && wide);
      this.toggleAttribute("data-form-wide", this.formLayout && wide);
      return;
    }
    const actions = this.#actionMenu;
    const anchor = actions?.host ?? this.anchor;
    const panel =
      anchor !== null &&
      actions?.host.hasAttribute("bottom-only") !== true &&
      menuPanelWide(this.#openLayer);
    this.toggleAttribute("data-sheet-panel", panel);
    actions?.host.toggleAttribute("data-sheet-panel", panel);
    if (!panel) {
      this.#panelPlace = undefined;
      this.removeAttribute("data-over-trigger");
      // Measuring without the cap clamps the rows' scroll to what the uncapped sheet allows.
      const { scrollTop } = this.rows;
      this.sheet.removeAttribute("style");
      if (!actions) this.#keepClearAbove();
      this.rows.scrollTop = scrollTop;
      return;
    }
    this.#giveRoomBack();
    const from = this.#panelPlace ?? this.#carried;
    this.#panelPlace = placeMenuPanel(
      this.#openLayer,
      this.sheet,
      actions?.trigger ?? anchor!,
      this.align,
      () =>
        this.sheet.getBoundingClientRect().height + this.rows.scrollHeight - this.rows.clientHeight,
      from && { place: from, same: from === this.#panelPlace },
      actions?.preferBelow ? "below" : "above",
      this.dockToBar,
      this.floor ? drawnBox(this.floor)?.top : undefined,
      this.clear ? drawnBox(this.clear) : undefined,
      actions?.opensOver,
    );
    const trigger = actions?.opensOver ? drawnBox(actions.trigger) : undefined;
    this.toggleAttribute(
      "data-over-trigger",
      trigger !== undefined &&
        this.#panelPlace !== undefined &&
        Math.abs(this.#panelPlace.top - trigger.top) < 0.5,
    );
    if (!this.#panelPlace) return;
    setPanelStart(this.sheet, this.#panelPlace, actions?.trigger ?? anchor!, this.dockToBar);
    if (this.#rememberedOn !== anchor) this.#forgetPlace();
    rememberMenuPanel(anchor!, actions?.host ?? this, this.#panelPlace, () => this.#isShown());
    this.#rememberedOn = anchor;
  };

  /** A bottom sheet with a drawn `clear` element scrolls it to sit a gap above the sheet, never
   * past the top of what scrolls. It tries each element set to scroll that holds it, nearest first,
   * up to the first that scrolls: one that cannot scroll so far is padded at its end, or passed
   * over where its height grows with its padding; the last scrolls as far as it can, and where
   * none scrolls the page does. It then ends the sheet's top a gap below the element where the
   * sheet would still cover it, its rows scrolling inside. */
  #keepClearAbove(): void {
    const clear = this.clear && drawnBox(this.clear);
    if (!clear) {
      this.#giveRoomBack();
      return;
    }
    const layer = getComputedStyle(this.layer);
    const gap = parseFloat(layer.getPropertyValue("--wt-space-2"));
    // Read from layout, not the sheet's box, which its entry animation still moves.
    const sheetBottom = this.layer.getBoundingClientRect().bottom - parseFloat(layer.paddingBottom);
    const sheetTop = sheetBottom - this.sheet.offsetHeight;
    const over = clear.bottom + gap - sheetTop;
    const scrollers = scrollersOf(this.clear!);
    if (!scrollers.includes(this.#roomIn)) this.#giveRoomBack();
    if (over <= 0) return;
    for (const [index, scroller] of scrollers.entries()) {
      // A scroller's top padding for scrolling keeps rows clear of a sticky header over it.
      const viewTop =
        (scroller ? Math.max(0, scroller.getBoundingClientRect().top) : 0) +
        (parseFloat(getComputedStyle(scroller ?? document.documentElement).scrollPaddingTop) || 0);
      const by = Math.min(over, clear.top - viewTop - gap);
      const last = index === scrollers.length - 1;
      if (by > 0 && ((scroller !== null && this.#makeRoom(scroller, by)) || last)) {
        (scroller ?? document.scrollingElement)?.scrollBy({ top: by, behavior: "instant" });
        break;
      }
    }
    const bottom = this.clear!.getBoundingClientRect().bottom + gap;
    // It keeps at least its head and first two rows, or every row up to the last one marked
    // `data-sheet-keep`, though it then covers part of the row.
    const slotted = slottedElements(this.rows);
    const keep = slotted.map((row) => row.hasAttribute("data-sheet-keep")).lastIndexOf(true);
    const shown =
      keep === -1
        ? slotted.slice(0, 2).reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
        : slotted[keep]!.getBoundingClientRect().bottom -
          this.rows.getBoundingClientRect().top +
          this.rows.scrollTop +
          parseFloat(getComputedStyle(this.rows).paddingBottom);
    const room = Math.max(
      sheetBottom - bottom,
      this.sheet.offsetHeight - this.rows.clientHeight + shown,
    );
    if (room < this.sheet.offsetHeight) this.sheet.style.maxHeight = `${room}px`;
  }

  /** Whether `scroller` can scroll `by` further, padding its end for that unless its height grows
   * with its padding; the room only grows while the sheet is shown. */
  #makeRoom(scroller: HTMLElement, by: number): boolean {
    if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop >= by) return true;
    const padding = parseFloat(getComputedStyle(scroller).paddingBlockEnd);
    const taller = measuredWith(
      scroller,
      { "padding-block-end": `${padding + 1}px` },
      () => scroller.clientHeight,
    );
    if (taller !== scroller.clientHeight) return false;
    if (this.#roomIn !== scroller) this.#giveRoomBack();
    this.#roomIn = scroller;
    let room = rooms.get(scroller);
    if (!room) {
      const { style } = scroller;
      room = {
        value: style.getPropertyValue("padding-block-end"),
        priority: style.getPropertyPriority("padding-block-end"),
        base: padding,
        added: new Map(),
      };
      rooms.set(scroller, room);
    }
    // Padding first fills any space below content that fits, so it grows from the content's end.
    const short = scroller.clientHeight + scroller.scrollTop + by - contentEnd(scroller);
    room.added.set(this, Math.max(0, ...room.added.values()) + Math.ceil(short));
    padBy(scroller, room);
    return true;
  }

  #giveRoomBack(): void {
    if (!this.#roomIn) return;
    const room = rooms.get(this.#roomIn)!;
    room.added.delete(this);
    padBy(this.#roomIn, room);
    this.#roomIn = null;
  }

  /** Focuses the first enabled row marked `data-sheet-start`, or the first Tab stop inside it, when
   * it can take one, else the first enabled row control, else Back, else the sheet, once the slotted elements have drawn: a row not yet drawn holds no
   * control to find. With `unlessInside`, focus that has come back inside the sheet meanwhile stays
   * where it is. */
  #focusStart(unlessInside = false): void {
    const focusing = (this.#focusing = Promise.all([
      this.dialog?.updateComplete,
      drawn(slottedElements(this.rows)),
    ]).then(() => {
      if (focusing !== this.#focusing || !this.#isShown()) return;
      if (unlessInside && this.#holdsFocus()) return;
      // Once the pointer's row is gone, the browser can draw a ring for the new focus.
      const options =
        unlessInside && this.#pointerInput ? ({ focusVisible: false } as FocusOptions) : undefined;
      this.#focusFirst(options);
    }));
  }

  #focusFirst(options?: FocusOptions): void {
    if (this.focusSheet || this.#actionMenu?.focus === "sheet") {
      this.sheet.focus();
      return;
    }
    const enabled = (control: HTMLElement) => control.getAttribute("aria-disabled") !== "true";
    const start = '[data-sheet-start]:not([disabled], [aria-disabled="true"])';
    const marked = slottedElements(this.rows)
      .map((row) => (row.matches(start) ? row : row.querySelector(start)))
      .find((row) => row !== null);
    const first =
      (marked &&
        [marked, ...tabbables(marked)].find(
          (each): each is HTMLElement => isTabbable(each) && enabled(each),
        )) ??
      [...tabbables(this.rows, undefined, true)].find(enabled);
    (
      first ??
      this.renderRoot.querySelector<HTMLElement>(".back:not(.heading-back)") ??
      this.sheet
    ).focus(options);
  }

  #hide(): void {
    this.#pointerInput = false;
    this.#swipe?.disconnect();
    this.#swipe = undefined;
    this.removeAttribute("data-placing");
    const under = this.#under;
    this.#under = undefined;
    if (under && !under.open) {
      // Closed along with the menu it covers: this one is seen to go, towards that one's button.
      const from = under.sheet.style.getPropertyValue("--sheet-from");
      this.sheet.style.setProperty("--sheet-from", from);
    } else this.#openLayer?.removeAttribute("data-over-menu");
    if (under?.open) under.removeAttribute("data-covered");
    if (!this.modal) this.removeAttribute("data-centered");
    this.#setInPlace(null);
    this.#menu = null;
    window.removeEventListener("resize", this.#place);
    this.#stopWatching();
    this.#forgetPlace();
    this.#giveRoomBack();
    const focusInside = this.#holdsFocus();
    const layer = this.#openLayer;
    // Back: the menu this came from, or is in a row of, is already drawn in its place.
    const menu = menuLayerOf(this.anchor);
    if (layer && (under?.open || (menu && !layerLeaving(menu)))) closeLayer(layer);
    else if (layer) leaveLayer(layer, this.sheet);
    if (layer) fadeCarriedVeilOut(layer, this.sheet);
    windowToggled(this, false);
    if (focusInside && this.#opener?.isConnected) this.#opener.focus();
    this.#opener = null;
  }

  /** Asks the page to close an open sheet for `reason`, as Escape does for `"escape"`. Answers
   * whether the page had closed it by the time that was drawn, so false from a page that asks
   * about unsaved changes first. */
  async requestClose(reason: WtStepSheetDismissReason): Promise<boolean> {
    if (!this.open) return false;
    this.#dismiss(reason);
    await this.updateComplete;
    return !this.open;
  }

  #dismiss(reason: WtStepSheetDismissReason): void {
    this.dispatchEvent(
      new CustomEvent("wt-step-sheet-dismiss", {
        detail: { reason },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private readonly modalDismiss: NonNullable<WtDialog["beforeClose"]> = async (reason) => {
    if (reason === "escape" || reason === "backdrop") this.#dismiss(reason);
    return false;
  };

  #listOpenAtPress = false;

  /** The browser closes an open list on the press itself, so the click that follows can no longer
   * see that it was open. */
  private onLayerPointerdown(event: PointerEvent): void {
    this.#listOpenAtPress =
      event.target === this.layer &&
      [...drawnElements(this.sheet, undefined, true)].some((element) =>
        element.matches("[popover]:popover-open"),
      );
  }

  private onLayerClick(event: MouseEvent): void {
    const listOpen = this.#listOpenAtPress;
    this.#listOpenAtPress = false;
    if (event.target !== this.layer) return;
    event.stopPropagation();
    if (!listOpen) this.#dismiss("backdrop");
  }

  // Keep the first touch in the grip when Chromium searches for a tappable target.
  private readonly gripTap = (): void => {};

  private onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Tab") {
      this.#wrapTab(event);
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.#dismiss("escape");
  }

  /** The veiled page stays focusable behind a manual popover, so Tab with no Tab stop after the
   * focused element comes back to the first, and Shift+Tab with none before it goes to the last.
   * The focused element need not be a Tab stop itself: a stepper focuses its group box. */
  #wrapTab(event: KeyboardEvent): void {
    const from = event.composedPath()[0];
    const order = [...drawnElements(this.sheet, undefined, true)];
    const at = from === this.sheet ? -1 : order.indexOf(from as Element);
    if (at === -1 && from !== this.sheet) return;
    const ahead = event.shiftKey ? order.slice(0, at === -1 ? 0 : at) : order.slice(at + 1);
    if (ahead.some(isTabbable)) return;
    event.preventDefault();
    const controls = order.filter(isTabbable);
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }

  private onBack(event: MouseEvent): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-step-sheet-back", { detail: {}, bubbles: true, composed: true }),
    );
  }

  private onClose(event: MouseEvent): void {
    event.stopPropagation();
    if (!this.busy) this.#dismiss("close");
  }

  // While capturing, so a busy sheet's row never sees the click, from a tap or from a key.
  private readonly holdWhileBusy = {
    capture: true,
    handleEvent: (event: Event) => {
      if (!this.busy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
  };

  override render() {
    const form = this.modal && this.formLayout;
    const heading = html`
      <slot name="heading"></slot>
      ${this.heading ? html`<h2 id="heading" part="heading">${this.heading}</h2>` : nothing}
    `;
    const contents = html`
      <div
        class="sheet"
        part="sheet"
        role=${this.modal ? nothing : "dialog"}
        tabindex="-1"
        aria-labelledby=${
          !this.modal && this.heading
            ? this.nameDetail
              ? "heading name-detail"
              : "heading"
            : nothing
        }
        aria-label=${!this.modal && !this.heading ? this.ariaLabel : nothing}
        aria-busy=${this.busy ? "true" : nothing}
      >
        ${
          !this.modal && this.nameDetail
            ? html`<span id="name-detail" hidden>${this.nameDetail}</span>`
            : nothing
        }
        <div class="grip" ?data-dialog-heading=${this.modal} @click=${this.gripTap}>
          <div class="handle" part="handle" aria-hidden="true"></div>
          ${
            this.backLabel && !this.headingBack
              ? html`<button type="button" class="back" part="back" @click=${this.onBack}>
                  <wt-icon name="chevron-left" size="sm" aria-hidden="true"></wt-icon
                  ><span>${this.backLabel}</span>
                </button>`
              : nothing
          }
          ${
            form
              ? html`<div class="form-heading">
                  ${heading}
                  ${
                    this.closeLabel
                      ? html`<wt-icon-button
                          icon="close"
                          .label=${this.closeLabel}
                          .disabled=${this.busy}
                          @click=${this.onClose}
                        ></wt-icon-button>`
                      : nothing
                  }
                </div>`
              : this.headingBack && this.backLabel
                ? html`<div class="heading-row" part="heading-row">
                    ${headingBack(this.backLabel, this.busy || this.backDisabled, this.onBack)}${heading}
                  </div>`
                : heading
          }
        </div>
        ${
          this.message
            ? html`<p class="message" part="message" role="alert">${this.message}</p>`
            : nothing
        }
        <div class="rows" part="rows" @slotchange=${watchLastLine} @click=${this.holdWhileBusy}>
          <slot @slotchange=${this.#watchRows}></slot>
        </div>
      </div>
    `;
    if (this.actionSheet) return contents;
    return this.modal
      ? html`<wt-dialog
          class=${form ? "form" : nothing}
          .open=${this.open}
          .ariaLabel=${this.ariaLabel ?? [this.heading, this.nameDetail].filter(Boolean).join(" ")}
          .beforeClose=${this.modalDismiss}
          dismiss-on-backdrop
          @wt-close=${(event: Event) => event.stopPropagation()}
          >${contents}<slot name="footer" slot="footer"></slot
        ></wt-dialog>`
      : html`<div
          part="layer"
          popover="manual"
          @pointerdown=${this.onLayerPointerdown}
          @click=${this.onLayerClick}
          @keydown=${this.onKeydown}
        >
          ${contents}
        </div>`;
  }
}

function slottedElements(rows: HTMLElement): Element[] {
  return rows.querySelector("slot")!.assignedElements({ flatten: true });
}

/** Resolves once every element in `elements`, inside them and inside their shadow roots that
 * reports an `updateComplete` has finished its pending render. */
async function drawn(elements: Element[]): Promise<void> {
  const all = elements.flatMap((element) => [element, ...element.querySelectorAll("*")]);
  const updating = all.filter(
    (element): element is Element & { updateComplete: Promise<unknown> } =>
      "updateComplete" in element,
  );
  if (updating.length === 0) return;
  await Promise.allSettled(updating.map((element) => element.updateComplete));
  await drawn(
    updating.flatMap((element) => (element.shadowRoot ? [...element.shadowRoot.children] : [])),
  );
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-step-sheet": WtStepSheet;
  }
}

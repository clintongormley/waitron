import {
  css,
  LitElement,
  unsafeCSS,
  type ReactiveController,
  type ReactiveControllerHost,
} from "lit";
import type { WtRowActions } from "@waitron/ui";
import type { TillMenuBrowser } from "../widgets/menu-browser.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { KEYBOARD_EVENT, type KeyboardInsets } from "../state/keyboard-inset.js";
import { SHORT_WINDOW } from "../widgets/chooser-styles.js";
import { DRAFT_SIDE_BY_SIDE_MIN_WIDTH } from "./table-action-panel-placement.js";

/** Whether the window is under 500 px tall, where the side-by-side order draws its head inside the
 * order's pane so the head scrolls away with the rows. Moving the head, for this or for
 * {@link KeyboardBand}, takes it out of the page for a moment, which closes a `wt-row-actions` menu
 * open in it and drops focus inside it; both are put back. */
export class ShortWindow implements ReactiveController {
  readonly #query: MediaQueryController;
  #place?: { head: Element; parent: Node | null; open: WtRowActions[]; focused?: HTMLElement };

  constructor(private readonly host: ReactiveControllerHost & { renderRoot: ParentNode }) {
    this.#query = new MediaQueryController(host, SHORT_WINDOW);
    host.addController(this);
  }

  get matches(): boolean {
    return this.#query.matches;
  }

  hostUpdate(): void {
    const head = this.host.renderRoot.querySelector(".screen-head");
    if (head === null) return;
    let focused = (this.host.renderRoot as ShadowRoot).activeElement;
    if (focused !== null && !head.contains(focused)) focused = null;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    this.#place = {
      head,
      parent: head.parentNode,
      open: [...head.querySelectorAll<WtRowActions>("wt-row-actions")].filter(menuOpen),
      focused: focused instanceof HTMLElement ? focused : undefined,
    };
  }

  hostUpdated(): void {
    const place = this.#place;
    this.#place = undefined;
    if (place === undefined || place.head.parentNode === place.parent) return;
    for (const menu of place.open) if (menu.isConnected && !menuOpen(menu)) menu.show();
    const { focused } = place;
    if (focused?.isConnected && !focused.matches(":focus")) focused.focus({ preventScroll: true });
  }
}

const menuOpen = (menu: Element): boolean =>
  menu.shadowRoot?.querySelector("[popover]")?.matches(":popover-open") ?? false;

type ColumnsHost = ReactiveControllerHost & HTMLElement & { renderRoot: ParentNode; wide: boolean };

/** Whether the screen is wide enough to draw the order beside the menu, by the width inside its
 * `--wt-screen-edge` padding, less `--wt-wide-probe-inset` each side. `measured` hears each reading: once when the screen calls
 * {@link measure} on connecting, then whenever a line of no height the screen draws
 * (`.width-probe`) changes width. The line is watched, not the screen, because the screen's height
 * changes with each width it draws, which a watch on the screen would report again in the same
 * frame. */
export class WideProbe implements ReactiveController {
  #watch?: ResizeObserver;

  constructor(
    private readonly host: LitElement,
    private readonly measured: (wide: boolean) => void,
  ) {
    host.addController(this);
  }

  /** Read from the screen's box, for a screen not yet drawn, less its inline padding and the
   * probe's inset. */
  measure(): void {
    const style = getComputedStyle(this.host);
    const inset = parseFloat(style.getPropertyValue("--wt-wide-probe-inset")) || 0;
    const padding =
      parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd) + 2 * inset;
    this.#heard(this.host.getBoundingClientRect().width - padding);
  }

  hostConnected(): void {
    if (this.host.hasUpdated) this.#observe();
  }

  hostUpdated(): void {
    if (this.#watch === undefined && this.host.isConnected) this.#observe();
  }

  hostDisconnected(): void {
    this.#watch?.disconnect();
    this.#watch = undefined;
  }

  #observe(): void {
    this.#watch?.disconnect();
    this.#watch = new ResizeObserver((entries) => this.#heard(entries.at(-1)!.contentRect.width));
    this.#watch.observe(this.host.renderRoot.querySelector(".width-probe")!);
  }

  #heard(width: number): void {
    this.measured(width >= DRAFT_SIDE_BY_SIDE_MIN_WIDTH);
  }
}

/** The selection foot leaves when its ticked rows do, so a button of it can leave while it has
 * focus; focus then goes to the New order's heading rather than the page. */
export class SelectionFootFocus implements ReactiveController {
  #held = false;

  constructor(private readonly host: ColumnsHost) {
    host.addController(this);
  }

  hostUpdate(): void {
    const focused = (this.host.renderRoot as ShadowRoot).activeElement;
    this.#held = focused?.closest("[data-selection-foot]") != null;
  }

  hostUpdated(): void {
    if (!this.#held) return;
    this.#held = false;
    if (this.host.renderRoot.querySelector("[data-selection-foot]") === null)
      this.host.renderRoot
        .querySelector<HTMLElement>("#draft-title")
        ?.focus({ preventScroll: true });
  }
}

/** Side by side the selection foot comes in with the first tick, so a ticked row it would cover is
 * brought back a small space above it. */
export class TickedRowKept implements ReactiveController {
  #ticked?: Element;
  #hadFoot = false;

  constructor(private readonly host: ColumnsHost) {
    host.addController(this);
  }

  readonly #noteTick = (event: Event): void => {
    const tick = event
      .composedPath()
      .find(
        (node): node is Element => node instanceof Element && node.matches("[data-draft-select]"),
      );
    // Only a row showing when ticked, even in part: one the foot would cover, not one out of view.
    const pane = this.host.renderRoot.querySelector("[data-draft-pane]");
    if (tick === undefined || pane === null) return;
    const row = rowOf(tick).getBoundingClientRect();
    const area = pane.getBoundingClientRect();
    if (row.top < area.bottom && row.bottom > area.top) this.#ticked = tick;
  };

  hostConnected(): void {
    this.host.addEventListener("click", this.#noteTick, true);
  }

  hostDisconnected(): void {
    this.host.removeEventListener("click", this.#noteTick, true);
  }

  hostUpdate(): void {
    this.#hadFoot = this.host.renderRoot.querySelector("[data-selection-foot]") !== null;
  }

  hostUpdated(): void {
    const ticked = this.#ticked;
    this.#ticked = undefined;
    const foot = this.host.renderRoot.querySelector("[data-selection-foot]");
    if (this.host.wide && !this.#hadFoot && ticked?.isConnected && foot !== null)
      void this.#keep(ticked, foot);
  }

  /** Measured once the foot's buttons are drawn, which gives the foot its height. */
  async #keep(ticked: Element, foot: Element): Promise<void> {
    await Promise.all(
      [...foot.querySelectorAll("*")].flatMap((node) =>
        node instanceof LitElement ? [node.updateComplete] : [],
      ),
    );
    const pane = this.host.renderRoot.querySelector<HTMLElement>("[data-draft-pane]");
    if (!this.host.wide || pane === null || !ticked.isConnected) return;
    const below = footOffset(pane, rowOf(ticked));
    if (below > 0) pane.scrollTop += below;
  }
}

/** Past its bound the allergy's words scroll in their own box, which is then a tab stop, so it can
 * be scrolled from the keyboard where the browser does not make it one itself. */
export class AllergyTabStop implements ReactiveController {
  readonly #resize = new ResizeObserver(() => this.#sync());
  #observed: HTMLElement | null = null;
  #text: string | null = null;

  constructor(private readonly host: ReactiveControllerHost & { renderRoot: ParentNode }) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#sync();
  }

  hostDisconnected(): void {
    this.#resize.disconnect();
    this.#observed = null;
  }

  /** The box's size changing is seen by the observer; new words in a box held at its bound are not. */
  hostUpdated(): void {
    const summary = this.#summary();
    if (summary !== this.#observed || summary?.textContent !== this.#text) this.#sync();
  }

  #summary(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>(".allergy-summary");
  }

  #sync(): void {
    const summary = this.#summary();
    if (summary !== this.#observed) {
      this.#resize.disconnect();
      if (summary) this.#resize.observe(summary);
      this.#observed = summary;
    }
    this.#text = summary?.textContent ?? null;
    if (summary && summary.scrollHeight > summary.clientHeight) summary.tabIndex = 0;
    else summary?.removeAttribute("tabindex");
  }
}

/** The parts of a screen {@link KeyboardBand} reads; selectors are inside `grid`. */
export interface BandParts {
  grid: string;
  /** The box holding the menu's `till-menu-browser`; its scrolling body is its `body` part where
   * it has one, else the box itself. */
  menu: string;
  /** The order's scrolling box. */
  pane: string;
  foot: string;
  /** The order's row of `store`'s dish added last. */
  lastDish: (store: WorkingOrderStore | null) => Element | undefined;
  /** The order's head, drawn inside the pane, scrolling with the rows, where the keyboard leaves
   * the rows too little room, and always where `short` matches. `fixed` is the room it takes from
   * the rows while fixed, undefined where there is no head. */
  head?: { fixed: (grid: Element) => number | undefined; short?: ShortWindow };
  /** Whether, while the keyboard leaves less than {@link COVER_HEIGHT} showing, the grid is held
   * from the top of the screen's parent, the shell, over what the shell draws there, such as its
   * header. Not while an element beside the screen in that parent, such as a staff notice, is drawn
   * above the grid: the grid is then held under it. Nothing above the parent is covered. */
  coversAbove?: boolean;
}

/** The height showing above the keyboard under which {@link BandParts.coversAbove} applies. */
const COVER_HEIGHT = 480;

/** Whether an element beside `screen` in its parent is drawn above `top`. */
function drawnAbove(screen: Element, top: number): boolean {
  return [...(screen.parentElement?.children ?? [])].some((each) => {
    const box = each.getBoundingClientRect();
    return each !== screen && box.height > 0 && box.bottom <= top + 0.5;
  });
}

/** While the device's keyboard is up, the side-by-side grid is held to the part of the window the
 * keyboard leaves, below anything drawn above the screen, except as {@link BandParts.coversAbove}
 * says. The grid is marked `data-keyboard-band`, which `watchKeyboardInsets` reads to keep a field
 * focused in it in view as the band changes height. Its sides and resting top are measured with the
 * grid released, again whenever the keyboard changes height or the screen's box its size, as when
 * the shell draws a staff notice above it; its top and bottom follow the visible part as the person
 * pans it.
 *
 * While held, the order shows the row of the dish added last ({@link BandParts.lastDish}) whole at its foot
 * as the keyboard comes or changes height and after each dish added. Where the rows' room under any
 * top bar and the head cannot hold that row whole, the head scrolls with the rows
 * ({@link headScrolls}); that is decided at each of those, and again when the screen's
 * box changes size and when that row leaves the order. When the keyboard goes, the head is fixed again, except where `short` matches,
 * and the menu's scroll is put back where it was before the keyboard came if the same menu,
 * section and set menu are open. */
export class KeyboardBand implements ReactiveController {
  /** Whether the keyboard puts the order's head inside its pane. */
  #inPane = false;
  #insets: KeyboardInsets = { top: 0, bottom: 0 };
  #held?: HTMLElement;
  #placing?: object;
  #seen?: { store: WorkingOrderStore | null; addition?: number; line?: OrderLine };
  #menu?: { body: Element; shownAt: string; top: number };
  // No keydown: typing in the search must not stop the order's placing.
  static readonly #touches = ["pointerdown", "wheel", "touchstart"];

  constructor(
    private readonly host: ColumnsHost,
    private readonly draft: () => WorkingOrderStore | null,
    private readonly parts: BandParts,
  ) {
    host.addController(this);
  }

  /** Whether the order's head is drawn inside its pane: where `short` matches, or for the keyboard. */
  get headScrolls(): boolean {
    return this.parts.head?.short?.matches === true || this.#inPane;
  }

  readonly #moved = (event: Event): void => {
    const wasUp = this.#insets.top + this.#insets.bottom > 0;
    this.#insets = (event as CustomEvent<KeyboardInsets>).detail;
    const up = this.#insets.top + this.#insets.bottom > 0;
    if (up && !wasUp) {
      this.#listen(true);
      this.#noteMenu();
    }
    this.#hold(true);
    if (!up) {
      this.#listen(false);
      this.#scrollHead(false);
      this.#restoreMenu();
    } else if (this.#held !== undefined) void this.#place();
  };

  readonly #resized = new ResizeObserver(() => {
    if (this.#held === undefined) return;
    this.#hold(true);
    void this.#place(false);
  });

  readonly #touched = (): void => {
    this.#placing = undefined;
  };

  hostConnected(): void {
    window.addEventListener(KEYBOARD_EVENT, this.#moved);
    this.#resized.observe(this.host);
  }

  /** Only while the keyboard is up, when the order is placed. */
  #listen(on: boolean): void {
    for (const kind of KeyboardBand.#touches)
      if (on) this.host.addEventListener(kind, this.#touched, { capture: true, passive: true });
      else this.host.removeEventListener(kind, this.#touched, { capture: true });
  }

  /** A keyboard that goes while the screen is away sends it nothing, so it is taken as gone. */
  hostDisconnected(): void {
    window.removeEventListener(KEYBOARD_EVENT, this.#moved);
    this.#resized.disconnect();
    this.#listen(false);
    this.#insets = { top: 0, bottom: 0 };
    this.#menu = undefined;
    this.#inPane = false;
    this.#release();
  }

  hostUpdated(): void {
    if (this.#insets.top + this.#insets.bottom > 0) this.#hold(false);
    const store = this.draft();
    const seen = this.#seen;
    const line = store?.lastAdded ?? store?.lines.at(-1);
    this.#seen = { store, addition: store?.lastAddition, line };
    if (this.#held === undefined || seen?.store !== store) return;
    // The basket's own reveal does not leave a grown row `--wt-space-2` above the dock.
    if (seen.addition !== store?.lastAddition) void this.#place();
    else if (seen.line !== line) void this.#place(false);
  }

  /** The menu shown and its scrolling body. */
  #menuShown(): { body: Element; shownAt: string } | undefined {
    const { grid, menu } = this.parts;
    const panel = this.host.renderRoot.querySelector(`${grid} ${menu}`);
    const body = panel?.shadowRoot ? panel.shadowRoot.querySelector("[part~=body]") : panel;
    const browser = panel?.querySelector<TillMenuBrowser>("till-menu-browser");
    return body && browser ? { body, shownAt: browser.shownAt } : undefined;
  }

  #noteMenu(): void {
    const shown = this.host.wide ? this.#menuShown() : undefined;
    this.#menu = shown && { ...shown, top: shown.body.scrollTop };
  }

  /** The screen draws every menu and section in the same body, so what it shows is compared too. */
  #restoreMenu(): void {
    const menu = this.#menu;
    this.#menu = undefined;
    const shown = this.#menuShown();
    if (menu !== undefined && menu.body === shown?.body && menu.shownAt === shown.shownAt)
      menu.body.scrollTop = menu.top;
  }

  /** Placed again on each frame until the rows stop moving, as the opening is; a touch ends it.
   * Unless `always`, the head is decided again and the order placed only where the head moved. */
  async #place(always = true): Promise<void> {
    const placing = {};
    if (always) this.#placing = placing;
    const root = this.host.renderRoot;
    const paneOf = () => root.querySelector<HTMLElement>(`${this.parts.grid} ${this.parts.pane}`);
    await settled(paneOf() ?? root);
    if (this.#held === undefined || (always && this.#placing !== placing)) return;
    if (this.#scrollHead(this.#cramped())) {
      this.#placing = placing;
      await this.host.updateComplete;
      await settled(paneOf() ?? root);
    } else if (!always) return;
    for (let frame = 0, still = 0; frame < 60 && still < 3; frame++) {
      const pane = paneOf();
      if (this.#placing !== placing || this.#held === undefined || pane === null) return;
      const before = pane.scrollTop;
      const row = this.parts.lastDish(this.draft());
      pane.scrollTop = Math.round(before + (row === undefined ? 0 : shownOffset(pane, row)));
      still = pane.scrollTop === before ? still + 1 : 0;
      await nextFrame();
    }
    if (this.#placing === placing) this.#placing = undefined;
  }

  /** Whether the rows' room under the top bar and a fixed head cannot hold {@link lastDish}'s row
   * whole. */
  #cramped(): boolean {
    const grid = this.#held;
    const { head, foot, lastDish } = this.parts;
    const row = lastDish(this.draft());
    const dock = grid?.querySelector(foot);
    if (!grid || !row || !dock) return false;
    const fixed = head?.fixed(grid);
    if (fixed === undefined) return false;
    const height = (element: Element | null) => element?.getBoundingClientRect().height ?? 0;
    const bar = grid.querySelector(":scope > [data-order-top-bar]");
    return height(row) > height(grid) - height(bar) - fixed - height(dock);
  }

  /** Whether the head changed place. */
  #scrollHead(on: boolean): boolean {
    if (on === this.#inPane) return false;
    this.#inPane = on;
    this.host.requestUpdate();
    return true;
  }

  #hold(measure: boolean): void {
    const { top, bottom } = this.#insets;
    const grid =
      this.host.wide && top + bottom > 0
        ? this.host.renderRoot.querySelector<HTMLElement>(this.parts.grid)
        : null;
    if (grid === (this.#held ?? null) && !measure) return;
    this.#release();
    if (grid === null) return;
    const box = grid.getBoundingClientRect();
    grid.style.setProperty("--band-left", `${box.left}px`);
    grid.style.setProperty("--band-width", `${box.width}px`);
    const covers =
      this.parts.coversAbove === true &&
      innerHeight - top - bottom < COVER_HEIGHT &&
      !drawnAbove(this.host, box.top);
    const parentTop = this.host.parentElement?.getBoundingClientRect().top ?? 0;
    grid.style.setProperty("--band-top", `${covers ? parentTop : box.top}px`);
    grid.toggleAttribute("data-keyboard-band", true);
    this.#held = grid;
  }

  #release(): void {
    const grid = this.#held;
    this.#held = undefined;
    if (grid === undefined) return;
    grid.removeAttribute("data-keyboard-band");
    for (const name of ["--band-left", "--band-width", "--band-top"])
      grid.style.removeProperty(name);
  }
}

/** {@link BandParts.head}'s `fixed` for the `.screen-head` in `grid`. */
export function screenHeadHeight(grid: Element): number | undefined {
  const head = grid.querySelector(".screen-head");
  return head === null ? undefined : fixedHeight(grid, head);
}

/** The height `head` would have drawn above the pane in `grid`, where its block padding is the
 * fixed rule's, not the pane's, and the allergy's words are held to two taps' height. The fixed
 * padding is read from an undrawn head placed in the grid for the moment. */
function fixedHeight(grid: Element, head: Element): number {
  const probe = Object.assign(document.createElement("div"), { className: "screen-head" });
  probe.style.display = "none";
  grid.append(probe);
  const padding = (element: Element) => {
    const style = getComputedStyle(element);
    return parseFloat(style.paddingBlockStart) + parseFloat(style.paddingBlockEnd);
  };
  const whole = head.getBoundingClientRect().height - padding(head) + padding(probe);
  probe.remove();
  const words = head.closest("[data-draft-pane]") && head.querySelector(".allergy-summary");
  if (!words) return whole;
  const cap = 2 * parseFloat(getComputedStyle(words).getPropertyValue("--wt-tap-min"));
  return whole - Math.max(0, words.getBoundingClientRect().height - cap);
}

/** A ticked row's box: its tick is slotted into its basket entry. */
function rowOf(tick: Element): Element {
  return (tick as HTMLElement).assignedSlot?.closest("[part~=entry]") ?? tick;
}

/** How long after the opening starts placing the order it may still move it: by then the person
 * may have started reading it. A touch ends it sooner. */
export const OPENING_LIMIT_MS = 2000;

/** Where a table opened side by side starts (spec §8; watcher, 2026-11-30): with the New order's
 * heading as high as the pane can scroll when every new row fits under it; otherwise on
 * {@link lastDish}'s row, a small space above the dock. With no new rows, under 500 px tall, on the last sent
 * row, so a dish shows. Once, at opening, and not after the person has scrolled the order. A later
 * opening, another order, the screen leaving or the time limit ends an opening, even one still
 * waiting for the order to draw. */
export class OrderOpeningPlace implements ReactiveController {
  #due = false;
  #current?: { until: number };
  static readonly #touches = ["pointerdown", "wheel", "touchstart", "keydown", "click"];

  constructor(
    private readonly host: ColumnsHost,
    private readonly draft: () => WorkingOrderStore | null,
    private readonly short: ShortWindow,
  ) {
    host.addController(this);
  }

  /** A person acting on the screen before the opening has placed the order keeps their own place. */
  readonly #touched = (): void => {
    this.#current = undefined;
  };

  hostConnected(): void {
    for (const kind of OrderOpeningPlace.#touches)
      this.host.addEventListener(kind, this.#touched, { capture: true, passive: true });
  }

  hostDisconnected(): void {
    for (const kind of OrderOpeningPlace.#touches)
      this.host.removeEventListener(kind, this.#touched, { capture: true });
    this.cancel();
  }

  /** The screen has opened on an order; its time limit starts once the screen is drawn wide. */
  opened(): void {
    this.#due = true;
    this.#current = { until: Infinity };
  }

  /** The order the opening was for has gone. */
  cancel(): void {
    this.#due = false;
    this.#current = undefined;
  }

  hostUpdated(): void {
    if (!this.#due || this.host.getBoundingClientRect().width === 0) return;
    this.#due = false;
    const opening = this.#current;
    if (opening === undefined || !this.host.wide) return;
    opening.until = performance.now() + OPENING_LIMIT_MS;
    void this.#reveal(opening);
  }

  #live(opening: { until: number }): boolean {
    return this.#current === opening && performance.now() <= opening.until && this.host.wide;
  }

  /** Placed again on each frame until the rows stop moving: rows drawn inside the baskets and the
   * sent rows, and late fonts, can still move them after the first frame. */
  async #reveal(opening: { until: number }): Promise<void> {
    const root = this.host.renderRoot;
    await settled(root.querySelector("[data-draft-pane]") ?? root);
    let placed = 0;
    for (let frame = 0, still = 0; frame < 60 && still < 3; frame++) {
      const pane = root.querySelector<HTMLElement>("[data-draft-pane]");
      if (!this.#live(opening) || pane === null || pane.scrollTop !== placed) break;
      const target = Math.round(pane.scrollTop + this.#offset(pane));
      pane.scrollTop = target;
      still = pane.scrollTop === placed ? still + 1 : 0;
      placed = pane.scrollTop;
      await nextFrame();
    }
    if (this.#current === opening) this.#current = undefined;
  }

  /** How far the order must scroll from where it is to start where it should. */
  #offset(pane: HTMLElement): number {
    const root = this.host.renderRoot;
    const entries = newRows(root);
    if (entries.length === 0 && !this.short.matches) return 0;
    const heading = root.querySelector("#draft-title");
    if (entries.length > 0 && heading !== null) {
      const top = heading.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (Math.max(...entries.map((row) => footOffset(pane, row))) - top <= 0)
        return uncutOffset(pane, root, top);
    }
    const row = lastDish(root, this.draft());
    return row === undefined ? 0 : footOffset(pane, row);
  }
}

/** The rows of the baskets `baskets` selects: by default the New order's, across its baskets. */
export function newRows(
  root: ParentNode,
  baskets = "[data-round-controls] till-basket",
): Element[] {
  return [...root.querySelectorAll(baskets)].flatMap((basket) => [
    ...(basket.shadowRoot?.querySelectorAll("[part~=entry]") ?? []),
  ]);
}

/** The sent courses drawn above the new rows, each from its heading. */
function sentCourses(root: ParentNode): Element[] {
  const shadow = root.querySelector("till-sent-orders")?.shadowRoot;
  return [
    ...root.querySelectorAll("[data-sent-fallback]"),
    ...(shadow?.querySelectorAll("section.group") ?? []),
  ];
}

/** `wanted`, unless the pane reaches its end first with its top inside a sent course, no more than
 * a row's height below that course's top: then that top, so the course's rows do not show without
 * its heading, at the cost of at most a row's height of the new rows at the foot. */
function uncutOffset(pane: HTMLElement, root: ParentNode, wanted: number): number {
  const lands = Math.min(wanted, pane.scrollHeight - pane.clientHeight - pane.scrollTop);
  const style = getComputedStyle(pane);
  const row =
    parseFloat(style.getPropertyValue("--wt-tap-min")) +
    parseFloat(style.getPropertyValue("--wt-space-2"));
  const top = pane.getBoundingClientRect().top;
  for (const course of sentCourses(root)) {
    const box = course.getBoundingClientRect();
    const from = box.top - top;
    if (from < lands - 0.5 && lands - from <= row + 0.5 && box.bottom - top > lands + 0.5)
      return from;
  }
  return wanted;
}

const gap = (pane: HTMLElement) =>
  parseFloat(getComputedStyle(pane).getPropertyValue("--wt-space-2"));

/** How far `pane` must scroll for `row`'s foot to sit a small space above the pane's bottom. */
function footOffset(pane: HTMLElement, row: Element): number {
  return row.getBoundingClientRect().bottom + gap(pane) - pane.getBoundingClientRect().bottom;
}

/** As {@link footOffset}, except that where the pane is too short for the row and its space, the
 * row shows from its top, where its name is, rather than losing its top to keep the space. */
function shownOffset(pane: HTMLElement, row: Element): number {
  const box = row.getBoundingClientRect();
  const area = pane.getBoundingClientRect();
  return box.height + gap(pane) <= area.height ? footOffset(pane, row) : box.top - area.top;
}

/** The row of the line the store added or grew last, else of its last line: the New order draws
 * its rows by course and name, so that row need not be its last. With no new rows, the lowest
 * sent row. */
export function lastDish(root: ParentNode, store: WorkingOrderStore | null): Element | undefined {
  const entries = newRows(root);
  if (entries.length === 0) {
    const shadow = root.querySelector("till-sent-orders")?.shadowRoot?.querySelectorAll("li");
    const rows = [...root.querySelectorAll("[data-sent-orders] li"), ...(shadow ?? [])];
    const bottom = (row: Element) => row.getBoundingClientRect().bottom;
    return rows.reduce<Element | undefined>(
      (lowest, row) => (lowest === undefined || bottom(row) > bottom(lowest) ? row : lowest),
      undefined,
    );
  }
  return lastAddedRow(entries, store);
}

/** Among a basket's `entries`, the row of the line `store` added or grew last, else of its last
 * line. */
export function lastAddedRow(
  entries: readonly Element[],
  store: WorkingOrderStore | null,
): Element | undefined {
  const line = store?.lastAdded ?? store?.lines.at(-1);
  const index = line === undefined ? -1 : store!.lines.indexOf(line);
  return entries.find((entry) => entry.querySelector(`[data-line-detail="${index}"]`) !== null);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Every element in `root`, through shadow roots, has drawn, and the fonts have loaded. */
async function settled(root: ParentNode): Promise<void> {
  await document.fonts.ready;
  const pending = [root];
  while (pending.length > 0) {
    const nodes = [...pending.pop()!.querySelectorAll("*")];
    await Promise.all(
      nodes.flatMap((node) => (node instanceof LitElement ? [node.updateComplete] : [])),
    );
    for (const node of nodes) if (node.shadowRoot) pending.push(node.shadowRoot);
  }
  await nextFrame();
}

/** `--order-column-width`, 420 px (400 upright), for the boxes `column` names. */
export function orderColumnWidth(column: string) {
  return css`
    ${unsafeCSS(column)} {
      --order-column-width: 420px;
    }

    @media (orientation: portrait) {
      ${unsafeCSS(column)} {
        --order-column-width: 400px;
      }
    }
  `;
}

/** The order column's width, 420 px (400 upright), the frame's 56 px foot buttons with 16 px words, and the keyboard
 * band, for the table order and the Counter alike, so the two cannot drift. `column` names the box
 * whose children read `--order-column-width`; `foot` names the order's `wt-foot-button-bar`; `grid`
 * names {@link KeyboardBand}'s grid, as specific as the grid's own rules. */
export function orderColumnShared(column: string, foot: string, grid: string) {
  return css`
    ${orderColumnWidth(column)}

    ${unsafeCSS(foot)} {
      --wt-foot-action-height: var(--wt-field-height);
      --wt-foot-padding-bottom: var(--wt-space-3);
      /* 16 px: no font-size token holds it. */
      --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    }

    /* Held to the band the keyboard leaves, as a full-screen window is. */
    ${unsafeCSS(grid)}[data-keyboard-band] {
      position: fixed;
      inset-block: max(var(--wt-keyboard-top), var(--band-top)) var(--wt-keyboard-inset);
      left: var(--band-left);
      width: var(--band-width);
      margin: 0;
      z-index: 1;
    }
  `;
}

/** The wide order: the menu in one column and the order in another at `--order-column-width`, each
 * scrolling on its own, with the bar above the order, the bill controls at the top (inside the scroll area under
 * 500 px tall or while the keyboard leaves the rows too little room) and the dock
 * under it. The grid fills the
 * box the shell holds the screen in, a till's drill box or a handheld's body, which reach the
 * window's sides and bottom (`shell-edge.ts`), so the order column meets them. `.layout` and
 * `.ordering` draw no box, so the menu and the order stay the same elements when the width
 * crosses. */
export const orderColumnStyles = css`
  ${orderColumnShared(".screen.columns, .loading-screen", ".columns .foot-bar", ".screen.columns")}

  :host([wide]) {
    height: 100%;
  }

  /* A 0% basis is the content's height where the box holding the screen has no set height. */
  .screen.columns {
    /* The top-bar notice anchors to the order dock. */
    position: relative;
    flex: 1 1 0%;
    min-height: 0;
    margin-inline: calc(-1 * var(--wt-screen-edge, 0px));
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--order-column-width);
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    gap: 0;
    padding: 0;
  }

  .columns .layout,
  .columns .ordering {
    display: contents;
  }

  .columns .browsing {
    grid-column: 1;
    grid-row: 1 / -1;
    min-height: 0;
    padding: var(--wt-space-4) var(--wt-space-4) 0
      calc(var(--wt-screen-edge, 0px) + var(--screen-inline));
  }

  .columns .browsing:not(.menu-sheet)::part(body) {
    overflow-y: auto;
    overflow-anchor: none;
  }

  .columns > [data-order-top-bar],
  .columns .screen-head,
  .columns .draft-pane,
  .columns .order-dock {
    grid-column: 2;
    min-width: 0;
    border-inline-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  .columns > [data-order-top-bar] {
    grid-row: 1;
    position: static;
    margin: 0;
    --order-status-notice-start: auto;
    --order-status-notice-end: calc(var(--order-dock-height, 0px) + var(--wt-space-2));
    --order-status-notice-width: max-content;
    --order-status-notice-max: calc(var(--order-column-width) - 3 * var(--wt-tap-min));
    --order-status-notice-side: var(--wt-space-3);
  }

  .columns .screen-head {
    grid-row: 2;
    display: grid;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-1) * 1.5) var(--wt-space-3) var(--wt-space-2);
    border-block-end: 1px solid var(--wt-color-border);
  }

  .columns .head-actions {
    display: contents;
  }

  /* A guest's note can run to 2,000 characters; past a few lines it scrolls in its own box, so
     the head leaves the rows and the dock their room. Not where the head scrolls with the rows,
     where a box of its own would hold a swipe that starts on the words. */
  .columns > .screen-head .allergy-summary {
    max-height: calc(var(--wt-tap-min) * 2);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* A kitchen printing problem is a band across the whole column. */
  .columns .screen-head > .print-problem {
    margin-inline: calc(-1 * var(--wt-space-3));
  }

  /* Last in the head, it sits on the head's own line. */
  .columns .screen-head > .print-problem:last-child {
    margin-block-end: calc(-1 * var(--wt-space-2));
    border-bottom: none;
  }

  .columns .order-lead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    padding-block: var(--wt-space-2);
  }

  /* Out of the pane's flow, so its gap opens no space either. */
  .columns .order-lead:empty {
    display: none;
  }

  .columns .draft-pane {
    grid-row: 3;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--wt-space-3) var(--wt-space-2);
  }

  /* The dock is under the pane, not over it, so a line revealed at the pane's foot keeps a space
     clear of the pane's bottom. */
  .columns .round-bar till-basket::part(entry) {
    scroll-margin-block-end: var(--wt-space-2);
  }

  /* Sent rows sit on the page colour (spec §14.4), out to the column's edges. */
  .columns .draft-pane till-sent-orders {
    margin-inline: calc(-1 * var(--wt-space-3));
    padding-inline: var(--wt-space-3);
    background: var(--wt-color-bg);
  }

  .columns .draft-pane till-sent-orders::part(held-reminder) {
    --sent-reminder-bleed: var(--wt-space-3);
    margin-inline: calc(-1 * var(--sent-reminder-bleed));
  }

  .columns .order-dock {
    grid-row: 4;
    position: static;
    margin: 0;
  }

  .columns .order-dock .pay-unsent {
    margin-inline: var(--wt-space-3);
  }

  .columns .foot-bar {
    position: relative;
  }

  .loading-screen .side-by-side {
    flex-direction: row;
    align-items: flex-start;
  }

  .loading-screen .side-by-side .browsing {
    flex: 1 1 0;
  }

  .loading-screen .side-by-side .draft-pane {
    box-sizing: border-box;
    flex: none;
    width: var(--order-column-width);
    align-self: stretch;
    margin-inline-end: calc(-1 * var(--order-end-reach));
    padding-inline: var(--wt-space-3);
    border-inline-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  /* Windows and panels draw over the screen; they take no row of the grid, and while closed no
     room over the order, where a box stretched to the cell would take its taps. */
  .columns > :not([data-order-top-bar], .screen-head, .layout, .order-dock),
  .columns > .layout > :not(.ordering) {
    grid-area: 3 / 2;
    align-self: start;
    margin: 0;
  }

  /* When the bill controls share the scroll area, leave room for a dish beside them and the dock. */
  .columns .draft-pane:has(> .screen-head) {
    gap: var(--wt-space-1);
  }

  .columns .draft-pane > .screen-head {
    flex: none;
    margin-inline: calc(-1 * var(--wt-space-3));
    margin-block-end: calc(-1 * var(--wt-space-1));
    padding-block: var(--wt-space-1);
    border-inline-start: none;
  }
`;

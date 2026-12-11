import type { LitElement } from "lit";
import { areaTop, scrollAreaOf } from "../widgets/row-text.js";

export class TableViewScroll {
  /** While Order shows, how far the menu's top sat above the top of what scrolled it. */
  #browsingAbove?: number;

  constructor(private readonly screen: LitElement) {}

  reset(): void {
    this.#browsingAbove = undefined;
  }

  async showOrder(show: () => void, revealRows: () => boolean, above?: number): Promise<void> {
    const root = this.screen.renderRoot as ShadowRoot;
    const scroller = scrollAreaOf(this.screen);
    this.#browsingAbove = above ?? menuAbove(root, menuBody(root) ?? scroller);
    const focused = root.activeElement;
    show();
    scroller.scrollTop = 0;
    await this.screen.updateComplete;
    if (revealRows()) {
      clearOrderTopOfDock(this.screen, root);
      revealLastNewRow(this.screen, root);
    }
    // The control that changed the view can be hidden with the view it left.
    if (focused !== null && !focused.checkVisibility())
      root.querySelector<HTMLElement>("#draft-title")?.focus({ preventScroll: true });
  }

  async showMenu(show: () => void): Promise<void> {
    const above = this.#browsingAbove;
    this.reset();
    const from = scrollAreaOf(this.screen);
    show();
    await this.screen.updateComplete;
    const root = this.screen.renderRoot;
    if (carryBrowsingScroll(this.screen, root, { above, from }))
      root.querySelector<HTMLElement>("[data-menu-sheet]")?.focus({ preventScroll: true });
  }

  /** The sent rows draw after the screen does, and only then have their height. */
  async clearOrderTopOnceDrawn(canClear: () => boolean): Promise<void> {
    const root = this.screen.renderRoot;
    await root.querySelector<LitElement>("till-sent-orders")?.updateComplete;
    if (canClear()) clearOrderTopOfDock(this.screen, root);
  }
}

/** The narrow menu sheet's scrolling body, while the sheet is up. */
export function sheetBody(root: ParentNode): HTMLElement | undefined {
  const sheet = root.querySelector("[data-menu-sheet]:not([hidden])");
  return sheet?.shadowRoot?.querySelector<HTMLElement>(".body") ?? undefined;
}

/** What scrolls the menu on its own: the narrow sheet's body while it is up, or the menu column's
 * body side by side. */
export function menuBody(root: ParentNode): HTMLElement | undefined {
  const body = root
    .querySelector("[data-browsing]:not([hidden])")
    ?.shadowRoot?.querySelector<HTMLElement>(".body");
  if (body === null || body === undefined) return undefined;
  const { overflowY } = getComputedStyle(body);
  return overflowY === "auto" || overflowY === "scroll" ? body : undefined;
}

/** How far the menu's top sits above the top of what `scroller` shows. */
export function menuAbove(root: ParentNode, scroller: Element): number | undefined {
  const menu = root.querySelector("till-menu-browser");
  return menu === null ? undefined : areaTop(scroller) - menu.getBoundingClientRect().top;
}

/** Side by side, how far the menu's top lies below the start of its column's scrolled content, as
 * last laid out side by side. A narrowing screen is measured while its columns are still drawn at
 * the narrow width, the menu's column squeezed to nothing; that column keeps its scroll
 * (`overflow-anchor: none`), so the menu's place is that scroll less this. */
const menuOffsets = new WeakMap<Element, number>();

export function noteWideMenu(root: ParentNode): void {
  const body = menuBody(root);
  const menu = root.querySelector("till-menu-browser");
  if (body !== undefined && menu !== null)
    menuOffsets.set(body, menu.getBoundingClientRect().top - areaTop(body) + body.scrollTop);
}

/** How far the menu's top sits above the top of what scrolls it, just before the width crosses:
 * side by side, by the layout `noteWideMenu` last saw; otherwise as drawn, in `outer` when no menu
 * body scrolls it. */
export function menuPlace(root: ParentNode, outer: Element, wide: boolean): number | undefined {
  const body = menuBody(root);
  const offset = wide && body !== undefined ? menuOffsets.get(body) : undefined;
  if (offset !== undefined) return body!.scrollTop - offset;
  return menuAbove(root, body ?? outer);
}

/** Puts the menu's top `above` over the top of what now scrolls it, or the scroll at its start
 * when the menu's top was below it. Returns whether the narrow sheet scrolls it. */
export function carryBrowsingScroll(
  screen: Element,
  root: ParentNode,
  { above, from }: { above?: number; from: Element },
): boolean {
  const body = menuBody(root);
  if (body !== undefined && body !== from) from.scrollTop = 0;
  const scroller = body ?? scrollAreaOf(screen);
  const now = menuAbove(root, scroller);
  if (above !== undefined && now !== undefined)
    scroller.scrollTop = above <= 0 ? 0 : Math.max(0, scroller.scrollTop + above - now);
  return sheetBody(root) !== undefined;
}

/** The first element inside `parent` that draws something with height, looking inside one that
 * draws nothing itself: the empty kitchen note, the courses' wrapper (`display: contents`) and the
 * sent orders' wrapper with nothing sent. */
function firstDrawn(parent: Element): Element | undefined {
  for (const child of parent.children) {
    if (child.getBoundingClientRect().height > 0) return child;
    const inner = firstDrawn(child);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

function orderAreaTop(root: ParentNode, scroller: Element): number {
  const bar = root.querySelector("[data-order-top-bar]");
  return areaTop(scroller) + (bar?.getBoundingClientRect().height ?? 0);
}

/** Where the dock would cover the order's first row, Order opens with the dishes just below Back. */
export function clearOrderTopOfDock(screen: Element, root: ParentNode): void {
  const dock = root.querySelector("[data-order-dock]");
  const pane = root.querySelector("[data-draft-pane]");
  const firstBox = pane === null ? undefined : firstDrawn(pane);
  if (dock === null || pane === null || firstBox === undefined) return;
  if (firstBox.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top) return;
  const scroller = scrollAreaOf(screen);
  scroller.scrollTop += pane.getBoundingClientRect().top - orderAreaTop(root, scroller);
}

export function revealLastNewRow(screen: Element, root: ParentNode): void {
  const dock = root.querySelector("[data-order-dock]");
  const top = root.querySelector("[data-draft-pane]");
  const baskets = root.querySelectorAll("[data-draft-pane] till-basket");
  const entries = baskets[baskets.length - 1]?.shadowRoot?.querySelectorAll("[part~=entry]");
  const last = entries?.[entries.length - 1];
  if (dock === null || top === null || last === undefined) return;
  const scroller = scrollAreaOf(screen);
  const below = last.getBoundingClientRect().bottom - dock.getBoundingClientRect().top;
  // On a short display a draft with no earlier content can scroll its headings before its dishes.
  const start = firstDrawn(top)?.hasAttribute("data-draft-sections") ? baskets[0]! : top;
  const room = start.getBoundingClientRect().top - orderAreaTop(root, scroller);
  if (below > 0 && room > 0) scroller.scrollTop += Math.min(below, room);
}

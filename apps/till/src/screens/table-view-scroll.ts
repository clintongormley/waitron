import type { LitElement } from "lit";
import { areaTop, scrollAreaOf } from "../widgets/row-text.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { PartyBill } from "../api/floor-api.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { openingTablePane } from "./table-order-foot-options.js";
import { LANDSCAPE_PHONE, POS_WIDE } from "../widgets/chooser-styles.js";

type Pane = "order" | "menu";

export class TableViewScroll {
  /** While Order shows, how far the menu's top sat above the top of what scrolled it. */
  #browsingAbove?: number;

  constructor(
    private readonly screen: TillTableOrderScreen,
    private readonly options: {
      view(): Pane;
      setView(pane: Pane): void;
      draft(): WorkingOrderStore | null;
      bill(): PartyBill | undefined;
      resized(): void;
      opened(): void;
      dispatch(type: string, detail: unknown): void;
    },
  ) {}

  #orderBeforeWide = false;

  returnToOrder(): void {
    if (this.screen.wide) this.#orderBeforeWide = true;
  }

  measure(wide: boolean): void {
    const crossed = wide !== this.screen.wide;
    const above = crossed
      ? menuPlace(this.screen.renderRoot, scrollAreaOf(this.screen), this.screen.wide)
      : undefined;
    const carried =
      crossed && this.options.view() === "menu"
        ? { above, from: scrollAreaOf(this.screen) }
        : undefined;
    this.screen.wide = wide;
    const noteOpen =
      crossed &&
      this.screen.renderRoot.querySelector("till-order-kitchen-note")?.editorOpen === true;
    const reopen = !this.screen.wide && (this.#orderBeforeWide || noteOpen);
    this.#orderBeforeWide =
      this.screen.wide && (this.#orderBeforeWide || this.options.view() === "order");
    void (this.screen.wide ? this.#showMenu() : reopen && this.showOrder(above));
    void this.screen.updateComplete.then(() => {
      if (carried !== undefined && this.options.view() === "menu")
        carryBrowsingScroll(this.screen, this.screen.renderRoot, carried);
      this.options.resized();
    });
  }

  open(opened: boolean, switched: boolean, pickedOnOrder: boolean): void {
    if (switched) {
      if (this.screen.wide) this.options.setView("menu");
      this.#browsingAbove = undefined;
      this.#orderBeforeWide = false;
    }
    if (opened || switched) this.#openingPaneDue = !this.screen.wide && !pickedOnOrder;
    if (opened && !this.screen.loading) {
      // A table opened in short landscape needs its bill controls in reach first.
      if (this.screen.activeTableId === undefined || !this.#shortWideHandheld())
        this.options.opened();
    }
    if (!this.screen.loading && !this.screen.wide && this.#openingPaneDue) {
      const pane = openingTablePane(this.screen, this.options.bill(), this.options.draft());
      this.#openingPaneDue = pane === undefined;
      this.options.setView(pane ?? "order");
      this.#clearTopDue = pane === "order";
      this.#reportOpeningMenu = !opened && pane === "menu";
    }
  }

  reportOpeningMenu(): void {
    if (this.#reportOpeningMenu) {
      this.#reportOpeningMenu = false;
      this.options.dispatch("table-pane", { pane: "menu", push: false });
    }
  }

  clearTop(): void {
    if (this.#clearTopDue) {
      this.#clearTopDue = false;
      void this.#clearOrderTopOnceDrawn();
    }
  }

  get historyPane(): Pane {
    return this.screen.wide || this.options.draft() === null ? "order" : this.options.view();
  }

  showHistoryPane(pane: Pane): Promise<void> {
    this.#openingPaneDue = false;
    if (this.screen.wide) return Promise.resolve();
    return pane === "order" ? this.showOrder(undefined, false) : this.#showMenu(false);
  }

  requestPane(pane: Pane): void {
    const apply = this.screen.dispatchEvent(
      new CustomEvent("table-pane", {
        detail: { pane, push: true },
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    if (apply) void this.showHistoryPane(pane);
  }

  #clearTopDue = false;
  #openingPaneDue = false;
  #reportOpeningMenu = false;

  /** In short landscape, scrolling to the dishes can hide the bill and allergy controls. */
  #shortWideHandheld(): boolean {
    return this.screen.embedded && matchMedia(`${POS_WIDE} and ${LANDSCAPE_PHONE}`).matches;
  }

  #show(pane: Pane, report: boolean): void {
    this.options.setView(pane);
    if (report) this.options.dispatch("table-pane", { pane: this.historyPane, push: false });
  }

  async showOrder(above?: number, report = true): Promise<void> {
    this.#openingPaneDue = false;
    if (this.options.view() === "order") return;
    const root = this.screen.renderRoot as ShadowRoot;
    const scroller = scrollAreaOf(this.screen);
    this.#browsingAbove = above ?? menuAbove(root, menuBody(root) ?? scroller);
    const focused = root.activeElement;
    this.#show("order", report);
    scroller.scrollTop = 0;
    await this.screen.updateComplete;
    if (!this.#shortWideHandheld()) {
      clearOrderTopOfDock(this.screen, root);
      revealLastNewRow(this.screen, root);
    }
    // The control that changed the view can go with the view it left, which may still be sliding away.
    if (focused !== null && (focused.closest("[inert]") !== null || !focused.checkVisibility()))
      root.querySelector<HTMLElement>("#draft-title")?.focus({ preventScroll: true });
  }

  async #showMenu(report = true): Promise<void> {
    this.#openingPaneDue = false;
    if (this.options.view() === "menu") return;
    const above = this.#browsingAbove;
    this.#browsingAbove = undefined;
    const from = scrollAreaOf(this.screen);
    this.#show("menu", report);
    await this.screen.updateComplete;
    const root = this.screen.renderRoot;
    if (carryBrowsingScroll(this.screen, root, { above, from }))
      root.querySelector<HTMLElement>("[data-menu-sheet]")?.focus({ preventScroll: true });
  }

  /** The sent rows draw after the screen does, and only then have their height. */
  async #clearOrderTopOnceDrawn(): Promise<void> {
    const root = this.screen.renderRoot;
    await root.querySelector<LitElement>("till-sent-orders")?.updateComplete;
    if (
      this.options.view() === "order" &&
      this.options.draft() !== null &&
      !this.#shortWideHandheld()
    )
      clearOrderTopOfDock(this.screen, root);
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
  const start = firstDrawn(top)?.hasAttribute("data-draft-sections") ? baskets[0]! : top;
  const room = start.getBoundingClientRect().top - orderAreaTop(root, scroller);
  if (below > 0 && room > 0) scroller.scrollTop += Math.min(below, room);
}

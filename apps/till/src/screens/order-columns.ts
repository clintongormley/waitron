import { css, LitElement, type ReactiveController, type ReactiveControllerHost } from "lit";
import type { WtRowActions } from "@waitron/ui";
import { MediaQueryController } from "../state/media-query-controller.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { SHORT_WINDOW } from "../widgets/chooser-styles.js";

/** Whether the window is under 500 px tall, where the side-by-side order draws its head inside the
 * order's pane so the head scrolls away with the rows (watcher, 2026-11-30). Moving the head
 * takes it out of the page for a moment, which closes a `wt-row-actions` menu open in it and drops
 * focus inside it; both are put back. */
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

/** Side by side the draft bar is drawn only while a new row is ticked, so a button of it can leave
 * while it has focus; focus then goes to the New order's heading rather than the page. */
export class DraftBarFocus implements ReactiveController {
  #held = false;

  constructor(private readonly host: ColumnsHost) {
    host.addController(this);
  }

  hostUpdate(): void {
    const focused = (this.host.renderRoot as ShadowRoot).activeElement;
    this.#held = focused?.closest(".draft-bar") != null;
  }

  hostUpdated(): void {
    if (!this.#held) return;
    this.#held = false;
    if (this.host.renderRoot.querySelector(".draft-bar") === null)
      this.host.renderRoot
        .querySelector<HTMLElement>("#draft-title")
        ?.focus({ preventScroll: true });
  }
}

/** Side by side the draft bar comes in under the order pane with the first tick and takes the
 * pane's foot, so a ticked row it would cover is brought back a small space above it. */
export class TickedRowKept implements ReactiveController {
  #ticked?: Element;
  #hadBar = false;

  constructor(private readonly host: ColumnsHost) {
    host.addController(this);
  }

  readonly #noteTick = (event: Event): void => {
    const tick = event
      .composedPath()
      .find(
        (node): node is Element =>
          node instanceof Element && node.matches("[data-draft-select], [data-draft-group-select]"),
      );
    // Only a row showing when ticked, even in part: one the bar would cover, not one out of view.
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
    this.#hadBar = this.host.renderRoot.querySelector(".draft-bar") !== null;
  }

  hostUpdated(): void {
    const ticked = this.#ticked;
    this.#ticked = undefined;
    const bar = this.host.renderRoot.querySelector(".draft-bar");
    if (this.host.wide && !this.#hadBar && ticked?.isConnected && bar !== null)
      void this.#keep(ticked, bar);
  }

  /** Measured once the bar's buttons are drawn, which gives the bar its height. */
  async #keep(ticked: Element, bar: Element): Promise<void> {
    await Promise.all(
      [...bar.querySelectorAll("*")].flatMap((node) =>
        node instanceof LitElement ? [node.updateComplete] : [],
      ),
    );
    const pane = this.host.renderRoot.querySelector<HTMLElement>("[data-draft-pane]");
    if (!this.host.wide || pane === null || !ticked.isConnected) return;
    const below =
      rowOf(ticked).getBoundingClientRect().bottom +
      parseFloat(getComputedStyle(pane).getPropertyValue("--wt-space-2")) -
      pane.getBoundingClientRect().bottom;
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

/** A ticked row's box: a row's tick is slotted into its basket entry; a group's is its heading. */
function rowOf(tick: Element): Element {
  return (tick as HTMLElement).assignedSlot?.closest("[part~=entry]") ?? tick;
}

/** How long after the opening starts placing the order it may still move it: by then the person
 * may have started reading it. A touch ends it sooner. */
export const OPENING_LIMIT_MS = 2000;

/** Where a table opened side by side starts (spec §8; watcher, 2026-11-30): with the New order's
 * heading at the top of the order's rows when every new row fits under it; otherwise on the row of
 * the line added last (the New order draws its rows by course and name, so that row need not be
 * its last), a small space above the dock. With no new rows, under 500 px tall, on the last sent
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
    private readonly short: () => boolean,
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
    const area = pane.getBoundingClientRect();
    const entries = [...root.querySelectorAll("[data-round-controls] till-basket")].flatMap(
      (basket) => [...(basket.shadowRoot?.querySelectorAll("[part~=entry]") ?? [])],
    );
    const footOf = (row: Element) =>
      row.getBoundingClientRect().bottom +
      parseFloat(getComputedStyle(pane).getPropertyValue("--wt-space-2")) -
      area.bottom;
    if (entries.length === 0) {
      if (!this.short()) return 0;
      const sent = root.querySelector("till-sent-orders")?.shadowRoot?.querySelectorAll("li") ?? [];
      const rows = [...root.querySelectorAll("[data-sent-orders] li"), ...sent];
      return rows.length === 0 ? 0 : Math.max(...rows.map(footOf));
    }
    const heading = root.querySelector(".draft-head");
    const lowest = Math.max(...entries.map(footOf));
    if (heading !== null) {
      const top = heading.getBoundingClientRect().top - area.top;
      if (lowest - top <= 0) return top;
    }
    const store = this.draft();
    const line = store?.lastAdded ?? store?.lines.at(-1);
    const index = line === undefined ? -1 : store!.lines.indexOf(line);
    const newest = entries.find(
      (entry) => entry.querySelector(`[data-line-detail="${index}"]`) !== null,
    );
    return newest === undefined ? 0 : footOf(newest);
  }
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

/** The wide order: the menu in one column and the order in another at `--order-column-width`, each
 * scrolling on its own, with the order's head above it (inside it, as its first part, under 500 px tall) and its dock
 * under it. The grid fills the
 * box the shell holds the screen in, a till's drill box or a handheld's body, which reach the
 * window's sides and bottom (`shell-edge.ts`), so the order column meets them. `.layout` and
 * `.ordering` draw no box, so the menu and the order stay the same elements when the width
 * crosses. */
export const orderColumnStyles = css`
  :host([wide]) {
    height: 100%;
  }

  .screen.columns,
  .loading-screen .side-by-side {
    --order-column-width: 420px;
  }

  @media (orientation: portrait) {
    .screen.columns,
    .loading-screen .side-by-side {
      --order-column-width: 400px;
    }
  }

  /* A 0% basis is the content's height where the box holding the screen has no set height. */
  .screen.columns {
    flex: 1 1 0%;
    min-height: 0;
    margin-inline: calc(-1 * var(--wt-screen-edge, 0px));
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--order-column-width);
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: 0;
    padding: 0;
  }

  .columns .layout,
  .columns .ordering {
    display: contents;
  }

  /* The frames draw no "Table order" title beside the menu. */
  .columns .screen-head > .head {
    display: none;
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

  .columns .screen-head,
  .columns .draft-pane,
  .columns .order-dock {
    grid-column: 2;
    min-width: 0;
    border-inline-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  /* Frame m's two lines: the name with the status pin at its end, then the bill box up to ⋮. */
  .columns .screen-head {
    grid-row: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-1) * 1.5) var(--wt-space-3) var(--wt-space-2);
    border-block-end: 1px solid var(--wt-color-border);
  }

  .columns .screen-head > .party-menu-header {
    grid-area: 1 / 1;
    align-self: center;
    padding-inline: 0;
  }

  .columns .head-actions {
    display: contents;
  }

  /* Its own box, or its toast and details sheet would each take a line of the grid. */
  .columns .head-actions > till-table-status {
    grid-area: 1 / 2;
    display: flex;
  }

  .columns .head-bill-controls,
  .columns .screen-head > .allergy-line > [data-allergy-heading] {
    grid-column: 1 / -1;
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
    grid-column: 1 / -1;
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
    grid-row: 2;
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
    margin-inline: calc(-1 * var(--wt-space-3));
  }

  .columns .order-dock {
    grid-row: 3;
    position: static;
    margin: 0;
  }

  .columns .order-dock .draft-bar {
    padding-inline: var(--wt-space-3);
  }

  .columns .order-dock .pay-unsent {
    margin-inline: var(--wt-space-3);
  }

  /* The frame's 56 px foot buttons. */
  .columns .foot-bar {
    position: relative;
    --wt-foot-action-height: var(--wt-field-height);
    --wt-foot-padding-bottom: var(--wt-space-3);
  }

  /* Send's help, while no bar carries it, on Send's corner inside the column's end. */
  .columns .foot-bar > wt-help-tooltip {
    margin-inline-end: 0;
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
  .columns > :not(.screen-head, .layout, .order-dock),
  .columns > .layout > :not(.ordering) {
    grid-area: 2 / 2;
    align-self: start;
    margin: 0;
  }

  /* Under 500 px tall the head is drawn inside the pane, as its first part, so it scrolls with the
     rows; Pay and Send stay at the foot (watcher, 2026-11-30). The pane's gap does not
     follow it, as none does at the column's top when the head is above the pane. */
  .columns .draft-pane > .screen-head {
    flex: none;
    margin-inline: calc(-1 * var(--wt-space-3));
    margin-block-end: calc(-1 * var(--wt-space-3));
    border-inline-start: none;
  }
`;

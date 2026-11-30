import { css, html, type ReactiveController, type ReactiveElement } from "lit";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import type { TillMenuSwitcher } from "./menu-switcher.js";

/** A sibling of the menu area, never inside it: the rising sheet's translate would otherwise move
 * where an absolutely placed child lands, and only while reduced motion is off. */
export const menuCoverStyles = css`
  .menu-cover {
    position: absolute;
    z-index: 3;
    margin-block-start: calc(var(--wt-space-1) * 1.5);
    background: var(--wt-color-veil);
    backdrop-filter: blur(var(--wt-blur-veil));
  }

  @media (prefers-reduced-transparency: reduce) {
    .menu-cover {
      background: var(--wt-color-veil-solid);
      backdrop-filter: none;
    }
  }

  .menu-clear {
    position: absolute;
    z-index: 2;
  }

  /* Over the window, so it takes a tap on the shell's header and notices. Drawn before .menu-clear,
     so under it wherever .menu-clear reaches: a wheel turned over a table's order lands on
     .menu-clear, inside the box the screen scrolls in, and scrolls it. */
  .menu-clear-outside {
    position: fixed;
    inset: 0;
    z-index: 2;
  }

  :is(.menu-cover, .menu-clear, .menu-clear-outside)[hidden] {
    display: none;
  }
`;

export const menuCover = html`<div
  class="menu-cover"
  data-menu-cover
  aria-hidden="true"
  hidden
></div>`;

/** Takes a tap on the screen outside the menu cover, or on the shell's header or its notices, while
 * the panel is open, so that tap only closes the panel; a toast fixed above it still takes its own
 * tap. */
export const menuClearLayer = html`<div
    class="menu-clear-outside"
    data-menu-clear-outside
    aria-hidden="true"
    hidden
  ></div>
  <div class="menu-clear" data-menu-clear aria-hidden="true" hidden></div>`;

/** Places `cover` from under `box` across `area`'s width: down to the foot of `area`, or, when
 * `area` carries `data-menu-cover-to-foot`, to the foot of what the window shows of the box `area`
 * scrolls in, whatever `area`'s own height. The cover must be shown. */
export function placeMenuCover(cover: HTMLElement, box: Element, area: Element): void {
  const foot = area.hasAttribute("data-menu-cover-to-foot")
    ? shownFoot(area)
    : area.getBoundingClientRect().bottom;
  placeLayer(cover, box.getBoundingClientRect().bottom, area, foot);
}

/** The viewport bottom of what the window shows of the nearest box around `element`, across shadow
 * roots, that clips it, or of the window when none does. */
function shownFoot(element: Element): number {
  const windowFoot = document.documentElement.clientHeight;
  const clipper = scrollAncestors(element).find(
    (node): node is Element =>
      node instanceof Element &&
      node !== document.documentElement &&
      node !== document.body &&
      getComputedStyle(node).overflowY !== "visible",
  );
  if (clipper === undefined) return windowFoot;
  const shown = clipper.getBoundingClientRect().top + clipper.clientTop + clipper.clientHeight;
  return Math.min(windowFoot, shown);
}

/** Places `layer` from `from`, a viewport top, to `to`, a viewport bottom, across `area`'s width.
 * Its containing block is found by placing it at 0, 0, because `offsetParent` is retargeted out of
 * the shell's shadow root and so does not name the drill box the layer is placed against. */
function placeLayer(
  layer: HTMLElement,
  from: number,
  area: Element,
  to = area.getBoundingClientRect().bottom,
): void {
  Object.assign(layer.style, { top: "0px", left: "0px" });
  const origin = layer.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(layer).marginBlockStart);
  const over = area.getBoundingClientRect();
  Object.assign(layer.style, {
    top: `${from - (origin.top - gap)}px`,
    left: `${over.left - origin.left}px`,
    width: `${over.width}px`,
    height: `${Math.max(0, to - from - gap)}px`,
  });
}

/**
 * Veils the menu under the menu box while its panel is open: the phone's sheet, or the till's menu
 * column. The screen draws `[data-menu-cover]` beside the `[data-menu-area]` holding the box, and
 * may draw `menuClearLayer`; this shows them while the panel is open, and places the cover, the
 * clear layer over the screen and the panel again after each of the screen's updates, on a window
 * resize, and when a transition in the screen's own shadow tree ends, as the sheet's rise moves the
 * box with no update.
 */
export class MenuCover implements ReactiveController {
  readonly #host: ReactiveElement;
  #switcher: TillMenuSwitcher | null = null;

  constructor(host: ReactiveElement) {
    this.#host = host;
    host.addController(this);
  }

  hostConnected(): void {
    this.#host.addEventListener("menu-switcher-toggle", this.#toggle);
    this.#host.renderRoot.addEventListener("transitionend", this.#place);
    this.#host.renderRoot.addEventListener("wheel", this.#wheel, { passive: true });
    window.addEventListener("resize", this.#place);
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("menu-switcher-toggle", this.#toggle);
    this.#host.renderRoot.removeEventListener("transitionend", this.#place);
    this.#host.renderRoot.removeEventListener("wheel", this.#wheel);
    window.removeEventListener("resize", this.#place);
    this.#switcher = null;
  }

  hostUpdated(): void {
    this.#place();
  }

  readonly #toggle = (event: Event): void => {
    const { open } = (event as CustomEvent<{ open: boolean }>).detail;
    this.#switcher = open ? (event.composedPath()[0] as TillMenuSwitcher) : null;
    this.#place();
  };

  /** The cover lies over the menu, so a wheel turned on it closes the panel and scrolls the nearest
   * scrolling box between the menu box and its menu area, or the `[data-menu-scroll]` box around
   * that area where the screen marks one, if there is one. */
  readonly #wheel = (event: Event): void => {
    const switcher = this.#switcher;
    if (switcher === null || !(event.target as Element).matches("[data-menu-cover]")) return;
    const area = switcher.closest("[data-menu-scroll]") ?? switcher.closest("[data-menu-area]");
    const ancestors = scrollAncestors(switcher);
    const scroller = ancestors
      .slice(0, area === null ? 0 : ancestors.indexOf(area) + 1)
      .find(
        (node): node is Element =>
          node instanceof Element &&
          /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
          node.scrollHeight > node.clientHeight,
      );
    switcher.close();
    scroller?.scrollBy({ top: (event as WheelEvent).deltaY, behavior: "instant" });
  };

  readonly #place = (): void => {
    const root = this.#host.renderRoot;
    const cover = root.querySelector<HTMLElement>("[data-menu-cover]");
    if (cover === null) return;
    // A render that replaces the menu removes the open switcher without its closing toggle.
    if (this.#switcher?.isConnected === false) this.#switcher = null;
    const switcher = this.#switcher;
    const area = switcher?.closest("[data-menu-area]:not([hidden])") ?? null;
    const clear = root.querySelector<HTMLElement>("[data-menu-clear]");
    for (const layer of root.querySelectorAll<HTMLElement>(
      "[data-menu-cover], [data-menu-clear], [data-menu-clear-outside]",
    ))
      layer.hidden = area === null;
    if (area === null) return;
    placeMenuCover(cover, switcher!, area);
    if (clear !== null) placeLayer(clear, this.#host.getBoundingClientRect().top, this.#host);
    switcher!.reposition();
  };
}

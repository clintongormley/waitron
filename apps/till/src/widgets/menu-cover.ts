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

  /* Marked where MenuCover's swipe scrolls the menu; unmarked, the browser takes the swipe for its
     own scroll of the boxes around the cover. Read when the finger lands. */
  .menu-cover[data-cover-scrolls-menu] {
    touch-action: none;
  }

  @media (prefers-reduced-transparency: reduce) {
    .menu-cover {
      background: var(--wt-color-veil-solid);
      backdrop-filter: none;
    }
  }

  /* MenuCover scrolls what lies under it. */
  .menu-clear {
    position: absolute;
    z-index: 2;
    touch-action: none;
  }

  /* Over the window, so it takes a tap on the shell's header and notices. Drawn before .menu-clear,
     so under it wherever .menu-clear reaches. */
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
 * `area` carries `data-menu-cover-to-foot`, to the foot of what the window shows of the nearest
 * box around `area` that clips it, whatever `area`'s own height. The cover must be shown. */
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
  #drag: {
    pointerId: number;
    from: number;
    y: number;
    moving: boolean;
    switcher: TillMenuSwitcher;
    scroller: Element | undefined;
  } | null = null;

  constructor(host: ReactiveElement) {
    this.#host = host;
    host.addController(this);
  }

  hostConnected(): void {
    this.#host.addEventListener("menu-switcher-toggle", this.#toggle);
    this.#host.renderRoot.addEventListener("transitionend", this.#place);
    this.#host.renderRoot.addEventListener("wheel", this.#wheel, { passive: true });
    for (const type of DRAG_EVENTS) this.#host.renderRoot.addEventListener(type, this.#touch);
    window.addEventListener("resize", this.#place);
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("menu-switcher-toggle", this.#toggle);
    this.#host.renderRoot.removeEventListener("transitionend", this.#place);
    this.#host.renderRoot.removeEventListener("wheel", this.#wheel);
    for (const type of DRAG_EVENTS) this.#host.renderRoot.removeEventListener(type, this.#touch);
    window.removeEventListener("resize", this.#place);
    this.#switcher = null;
    this.#drag = null;
  }

  hostUpdated(): void {
    this.#place();
  }

  readonly #toggle = (event: Event): void => {
    const { open } = (event as CustomEvent<{ open: boolean }>).detail;
    this.#switcher = open ? (event.composedPath()[0] as TillMenuSwitcher) : null;
    this.#place();
  };

  /** What a wheel or swipe landing on `layer` at `x`, `y` scrolls once it closes the panel: on the
   * cover, the menu under the box (`menuScroller`); on the clear layer over the screen, the nearest
   * box that scrolls under that point, such as a table's order; elsewhere, `null`, leaving the
   * gesture alone. */
  #scrollerFor(
    layer: Element,
    x: number,
    y: number,
    switcher: TillMenuSwitcher,
  ): Element | undefined | null {
    if (layer.matches("[data-menu-cover]")) return menuScroller(switcher);
    if (!layer.matches("[data-menu-clear]")) return null;
    const under = (this.#host.renderRoot as ShadowRoot)
      .elementsFromPoint(x, y)
      .find((node) => !node.matches(LAYERS));
    return under && [under, ...scrollAncestors(under)].find(canScroll);
  }

  readonly #wheel = (event: Event): void => {
    const switcher = this.#switcher;
    if (switcher === null) return;
    const { target, clientX, clientY, deltaY } = event as WheelEvent;
    const scroller = this.#scrollerFor(target as Element, clientX, clientY, switcher);
    if (scroller === null) return;
    switcher.close();
    scroller?.scrollBy({ top: deltaY, behavior: "instant" });
  };

  /** A finger or pen pressed on the clear layer, or on the cover where it is marked
   * `data-cover-scrolls-menu`, that moves more than `TAP_SLOP` closes the panel and scrolls
   * `#scrollerFor`'s box, following it. One that moves less is a tap, which closes the panel by
   * itself. */
  readonly #touch = (event: Event): void => {
    const { type, pointerId, pointerType, clientX, clientY, target } = event as PointerEvent;
    const drag = this.#drag;
    if (type === "pointerdown") {
      const switcher = this.#switcher;
      if (switcher === null || pointerType === "mouse") return;
      if ((target as Element).matches("[data-menu-cover]:not([data-cover-scrolls-menu])")) return;
      const scroller = this.#scrollerFor(target as Element, clientX, clientY, switcher);
      if (scroller === null) return;
      this.#drag = { pointerId, from: clientY, y: clientY, moving: false, switcher, scroller };
      return;
    }
    if (drag?.pointerId !== pointerId) return;
    if (type !== "pointermove") {
      this.#drag = null;
      return;
    }
    if (!drag.moving && Math.abs(clientY - drag.from) <= TAP_SLOP) return;
    if (!drag.moving) drag.switcher.close();
    drag.moving = true;
    drag.scroller?.scrollBy({ top: drag.y - clientY, behavior: "instant" });
    drag.y = clientY;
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
    for (const layer of root.querySelectorAll<HTMLElement>(LAYERS)) layer.hidden = area === null;
    // A swipe started on the cover is scrolled by the browser only in the boxes around the cover,
    // never in the menu area beside it.
    cover.toggleAttribute(
      "data-cover-scrolls-menu",
      area !== null && menuScroller(switcher!) !== undefined,
    );
    if (area === null) return;
    placeMenuCover(cover, switcher!, area);
    if (clear !== null) placeLayer(clear, this.#host.getBoundingClientRect().top, this.#host);
    switcher!.reposition();
  };
}

const LAYERS = "[data-menu-cover], [data-menu-clear], [data-menu-clear-outside]";
const DRAG_EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel"];
/** How far a finger may move on the cover and still be a tap. */
const TAP_SLOP = 10;

const canScroll = (node: EventTarget): node is Element =>
  node instanceof Element &&
  /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
  node.scrollHeight > node.clientHeight;

/** The nearest scrolling box between `switcher` and its menu area, or the `[data-menu-scroll]` box
 * around that area where the screen marks one, if there is one. */
function menuScroller(switcher: TillMenuSwitcher): Element | undefined {
  const area = switcher.closest("[data-menu-scroll]") ?? switcher.closest("[data-menu-area]");
  const ancestors = scrollAncestors(switcher);
  return ancestors.slice(0, area === null ? 0 : ancestors.indexOf(area) + 1).find(canScroll);
}

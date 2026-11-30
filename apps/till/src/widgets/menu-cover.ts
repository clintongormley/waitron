import { css, type ReactiveController, type ReactiveElement } from "lit";
import type { TillMenuSwitcher } from "./menu-switcher.js";

/** A sibling of the menu area, never inside it: the rising sheet's translate would otherwise move
 * where an absolutely placed child lands, and only while reduced motion is off. */
export const menuCoverStyles = css`
  .menu-cover {
    position: absolute;
    z-index: 3;
    margin-block-start: calc(var(--wt-space-1) * 1.5);
    background: var(--wt-color-scrim);
  }

  .menu-cover[hidden] {
    display: none;
  }
`;

/** Places `cover` from under `box` to the foot of `area`, across `area`'s width. The cover must be
 * shown. Its containing block is found by placing it at 0, 0, because `offsetParent` is retargeted
 * out of the shell's shadow root and so does not name the drill box the cover is placed against. */
export function placeMenuCover(cover: HTMLElement, box: Element, area: Element): void {
  Object.assign(cover.style, { top: "0px", left: "0px" });
  const origin = cover.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(cover).marginBlockStart);
  const under = box.getBoundingClientRect();
  const over = area.getBoundingClientRect();
  Object.assign(cover.style, {
    top: `${under.bottom - (origin.top - gap)}px`,
    left: `${over.left - origin.left}px`,
    width: `${over.width}px`,
    height: `${Math.max(0, over.bottom - under.bottom - gap)}px`,
  });
}

/**
 * Dims the phone's menu sheet under the menu box while its panel is open. The screen draws
 * `[data-menu-cover]` beside `[data-menu-sheet]`; this shows it, and places it and the panel again
 * after each of the screen's updates, on a window resize, and when a transition in the screen's own
 * shadow tree ends, as the sheet's rise moves the box with no update.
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
    window.addEventListener("resize", this.#place);
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("menu-switcher-toggle", this.#toggle);
    this.#host.renderRoot.removeEventListener("transitionend", this.#place);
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

  readonly #place = (): void => {
    const root = this.#host.renderRoot;
    const cover = root.querySelector<HTMLElement>("[data-menu-cover]");
    if (cover === null) return;
    const sheet = root.querySelector("[data-menu-sheet]:not([hidden])");
    const switcher = this.#switcher;
    const shown = switcher !== null && sheet !== null && sheet.contains(switcher);
    cover.hidden = !shown;
    if (!shown) return;
    placeMenuCover(cover, switcher, sheet);
    switcher.reposition();
  };
}

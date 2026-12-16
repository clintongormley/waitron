import type { ReactiveController, ReactiveControllerHost } from "lit";

/** The inner width of the element `find` returns after each render, and the inner heights of those
 * `findHeights` returns, redrawing the host as they change; `undefined` until the first
 * measurement. */
export class FirstWidth implements ReactiveController {
  width: number | undefined;
  heights: readonly number[] | undefined;
  #on: readonly Element[] = [];
  #frame = 0;
  readonly #sizes = new Map<Element, DOMRectReadOnly>();
  readonly #observer = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) this.#sizes.set(target, contentRect);
    const [first, ...others] = this.#on.map((element) => this.#sizes.get(element));
    const width = first?.width ?? 0;
    const heights = others.map((size) => size?.height ?? 0);
    // No width while something hides the screen: the last sizes still hold.
    if (width === 0) return;
    // In the next frame: a map drawn inside this observation is a ResizeObserver loop.
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => {
      if (width === this.width && String(heights) === String(this.heights)) return;
      this.width = width;
      this.heights = heights;
      this.host.requestUpdate();
    });
  });

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly find: () => Element | null,
    private readonly findHeights: () => readonly Element[] = () => [],
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    const first = this.find();
    this.#watch(first === null ? [] : [first, ...this.findHeights()]);
  }

  hostDisconnected(): void {
    this.#watch([]);
  }

  #watch(elements: readonly Element[]): void {
    if (elements.length === this.#on.length && elements.every((each, at) => each === this.#on[at]))
      return;
    this.#observer.disconnect();
    this.#sizes.clear();
    cancelAnimationFrame(this.#frame);
    this.#on = elements;
    if (elements.length === 0) this.width = this.heights = undefined;
    else for (const each of elements) this.#observer.observe(each);
  }
}

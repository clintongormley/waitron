import type { ReactiveController, ReactiveControllerHost } from "lit";

/** The inner width of the element `find` returns after each render, redrawing the host as it
 * changes; `undefined` until the first measurement. */
export class FirstWidth implements ReactiveController {
  width: number | undefined;
  #on: Element | null = null;
  #frame = 0;
  readonly #observer = new ResizeObserver(([entry]) => {
    const width = entry!.contentRect.width;
    // No width while something hides the screen: the last one still holds.
    if (width === 0) return;
    // In the next frame: a map drawn inside this observation is a ResizeObserver loop.
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => {
      if (width === this.width) return;
      this.width = width;
      this.host.requestUpdate();
    });
  });

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly find: () => Element | null,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    this.#watch(this.find());
  }

  hostDisconnected(): void {
    this.#watch(null);
  }

  #watch(element: Element | null): void {
    if (element === this.#on) return;
    this.#observer.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#on = element;
    if (element === null) this.width = undefined;
    else this.#observer.observe(element);
  }
}

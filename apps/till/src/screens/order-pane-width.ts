import type { LitElement, ReactiveController } from "lit";

/** A height-only change leaves the horizontal placement of order panels alone. */
export class OrderPaneWidth implements ReactiveController {
  #width?: number;
  readonly #resize = new ResizeObserver(([entry]) => {
    const width = entry!.contentRect.width;
    if (this.#width === width) return;
    this.#width = width;
    this.changed();
  });

  constructor(
    private readonly host: LitElement,
    private readonly changed: () => void,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#resize.observe(this.host);
  }

  hostDisconnected(): void {
    this.#resize.disconnect();
    this.#width = undefined;
  }
}

import type { LitElement, ReactiveController, ReactiveControllerHost } from "lit";
import { MediaQueryController } from "../state/media-query-controller.js";

/** When a keypad takes compact keys by screen size: a screen too short for full-size keys to end
 * above the foot, which covers a phone held sideways. */
export const COMPACT_KEYS = "(max-height: 759.98px)";

/** Follows {@link COMPACT_KEYS} for `host`, which re-renders when the answer changes. */
export function compactKeys(host: ReactiveControllerHost): MediaQueryController {
  return new MediaQueryController(host, COMPACT_KEYS);
}

/**
 * Cash's keypad and figures, fitted above the foot one step a frame: while anything in Cash's body
 * ends under the foot, full-size keys turn compact, and then compact keys take the tighter figures
 * (`crowded`). It measures only when the panel, its body or its content changes size. Neither step
 * goes back while the screen keeps its size, so a notice clearing never resizes the keys under a
 * finger; a new screen size, such as the phone turning, takes the steps again from the start.
 */
export class CashFit implements ReactiveController {
  readonly #host: LitElement;
  readonly #screen: MediaQueryController;
  #compact = false;
  #crowded = false;
  #panel: HTMLElement | null = null;
  #frame = 0;
  readonly #observer = new ResizeObserver((entries) => this.#resized(entries));

  constructor(host: LitElement, screen: MediaQueryController) {
    this.#host = host;
    this.#screen = screen;
    host.addController(this);
  }

  get compactKeys(): boolean {
    return this.#screen.matches || this.#compact;
  }

  get crowded(): boolean {
    return this.#crowded;
  }

  hostDisconnected(): void {
    this.#watch(null);
  }

  hostUpdated(): void {
    this.#watch(this.#host.renderRoot.querySelector<HTMLElement>("[data-cash-pay]"));
  }

  #watch(panel: HTMLElement | null): void {
    if (panel === this.#panel) return;
    this.#observer.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#panel = panel;
    this.#compact = false;
    this.#crowded = false;
    if (panel === null) return;
    void (panel as LitElement).updateComplete.then(() => {
      this.#observer.observe(panel);
      this.#observer.observe(panel.shadowRoot!.querySelector("[part=body]")!);
      this.#observer.observe(panel.querySelector(".cash-pay")!);
    });
  }

  #resized(entries: ResizeObserverEntry[]): void {
    // The panel fills the screen, so its own size changes only with the screen's.
    if (entries.some(({ target }) => target === this.#panel)) {
      this.#compact = false;
      this.#crowded = false;
      this.#host.requestUpdate();
    }
    // In the next frame: a step redrawn inside this observation is a ResizeObserver loop.
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#fit());
  }

  #fit(): void {
    const body = this.#panel!.shadowRoot!.querySelector("[part=body]")!;
    if (body.scrollHeight <= body.clientHeight) return;
    if (!this.compactKeys) this.#compact = true;
    else if (!this.#crowded) this.#crowded = true;
    else return;
    this.#host.requestUpdate();
  }
}

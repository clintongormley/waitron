import type { ReactiveController, ReactiveControllerHost } from "lit";

type Host = ReactiveControllerHost & HTMLElement & { readonly renderRoot: ParentNode };

/** Writes the PIN sign-in's refusal line's height, margins included, to --pin-refusal-line, from
 * which its styles work out the room the content above gives up: CSS cannot read how many lines
 * the refusal wraps to. */
export class PinRefusalLine implements ReactiveController {
  readonly #host: Host;
  #line: HTMLElement | null = null;
  readonly #resize = new ResizeObserver(() => this.#measure());

  constructor(host: Host) {
    this.#host = host;
    host.addController(this);
  }

  hostConnected(): void {
    this.hostUpdated();
  }

  /** Measures a new line at once rather than at the observer's first report, which comes after
   * the update's layout can already be read without it. */
  hostUpdated(): void {
    const line = this.#host.renderRoot.querySelector<HTMLElement>(".pin-screen > .form-message");
    if (line === this.#line) return;
    this.#resize.disconnect();
    this.#line = line;
    if (line) this.#resize.observe(line);
    this.#measure();
  }

  hostDisconnected(): void {
    this.#resize.disconnect();
    this.#line = null;
  }

  #measure(): void {
    const line = this.#line;
    if (!line) {
      this.#host.style.removeProperty("--pin-refusal-line");
      return;
    }
    const { marginBlockStart, marginBlockEnd } = getComputedStyle(line);
    const room =
      line.getBoundingClientRect().height +
      parseFloat(marginBlockStart) +
      parseFloat(marginBlockEnd);
    this.#host.style.setProperty("--pin-refusal-line", `${room}px`);
  }
}

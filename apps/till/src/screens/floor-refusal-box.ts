import { css, html, nothing, type ReactiveController, type ReactiveElement } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { t } from "../i18n/t.js";
import type { FloorRefusal } from "../widgets/floor-move-booking.js";
import { refusalBox, refusalStackStyles } from "../widgets/refusal-box.js";

export const floorRefusalStyles = css`
  ${refusalStackStyles}
  [data-floor-refusal] {
    position: fixed;
    z-index: 6;
    overflow-wrap: anywhere;
  }
  [data-floor-refusal] [slot="message"]:has(> wt-button) {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: var(--wt-space-2) var(--wt-space-3);
  }
`;

/** Floats the floor's refusal 8 px above the foot of what the floor scrolls in, tells the app where
 * it ends, so its notices sit above it, and hides it while a drag shows the bin. */
export class FloorRefusalBox implements ReactiveController {
  readonly #host: ReactiveElement;
  readonly #close: () => void;
  readonly #resize = new ResizeObserver(() => this.#place());
  #watched: Element[] = [];
  #shell: Element | null = null;
  #top = 0;

  constructor(host: ReactiveElement, close: () => void) {
    this.#host = host;
    this.#close = close;
    host.addController(this);
  }

  hostConnected(): void {
    this.#shell = this.#host.parentElement;
  }

  hostDisconnected(): void {
    this.#watch([]);
    this.#tell(0);
  }

  hostUpdated(): void {
    const box = this.#in("[data-floor-refusal]");
    const bin = this.#in("till-drag-bin");
    this.#watch(box === null ? [] : [box, this.#area(), ...(bin === null ? [] : [bin])]);
    this.#place();
  }

  #in(selector: string): HTMLElement | null {
    return this.#host.renderRoot.querySelector<HTMLElement>(selector);
  }

  /** What the shell scrolls the floor in, which ends where its dots and bar start. */
  #area(): Element {
    return this.#host.assignedSlot?.parentElement ?? this.#host;
  }

  #watch(watched: Element[]): void {
    if (
      watched.length === this.#watched.length &&
      watched.every((each, at) => each === this.#watched[at])
    )
      return;
    this.#resize.disconnect();
    this.#watched = watched;
    for (const each of watched) this.#resize.observe(each);
  }

  #place(): void {
    const box = this.#in("[data-floor-refusal]");
    if (box === null) return this.#tell(0);
    const screen = this.#in(".screen")!.getBoundingClientRect();
    const foot = innerHeight - this.#area().getBoundingClientRect().bottom;
    box.style.left = `calc(${screen.left}px + var(--wt-space-3))`;
    box.style.width = `calc(${screen.width}px - 2 * var(--wt-space-3))`;
    box.style.bottom = `calc(${foot}px + var(--wt-space-2))`;
    box.style.visibility = (this.#in("till-drag-bin")?.offsetHeight ?? 0) > 0 ? "hidden" : "";
    this.#tell(innerHeight - box.getBoundingClientRect().top);
  }

  #tell(top: number): void {
    if (top === this.#top) return;
    this.#top = top;
    this.#shell?.dispatchEvent(
      new CustomEvent("floor-refusal-placed", { detail: top, bubbles: true, composed: true }),
    );
  }

  render(refusal: FloorRefusal, offline: boolean) {
    if (refusal === null) return nothing;
    const { booking, move } =
      typeof refusal === "string" ? { booking: refusal, move: undefined } : refusal;
    const said =
      move === undefined || offline
        ? booking
        : html`<span>${booking}</span
            ><wt-button variant="primary" @click=${move}>${t("floor.move_booking")}</wt-button>`;
    return html`<div data-refusal-stack data-floor-refusal>
      ${refusalBox({ said, close: this.#close }, { resting: () => this.#in(".screen") ?? undefined })}
    </div>`;
  }
}

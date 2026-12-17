import { css, html, nothing, type ReactiveController, type ReactiveElement } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { t } from "../i18n/t.js";
import type { FloorRefusal } from "../widgets/floor-move-booking.js";
import {
  RefusalFoot,
  refusalBox,
  refusalPartStyles,
  refusalStackStyles,
} from "../widgets/refusal-box.js";

export const floorRefusalStyles = css`
  ${refusalStackStyles}
  ${refusalPartStyles}
  [data-floor-refusal] {
    position: fixed;
    z-index: 6;
    overflow-wrap: anywhere;
  }
`;

/** Where the refusal is drawn: its top, up from the window's foot, and the controls’ left edge and
 * width, which it is inset from. */
export interface FloorRefusalPlace {
  top: number;
  left: number;
  width: number;
}

/** Lines the app's notices up with the floor's refusal, or with nothing once it has gone. */
export function placeNotices(style: CSSStyleDeclaration, place: FloorRefusalPlace | null): void {
  for (const side of ["top", "left", "width"] as const)
    if (place === null) style.removeProperty(`--till-floor-refusal-${side}`);
    else style.setProperty(`--till-floor-refusal-${side}`, `${place[side]}px`);
}

/** What the shell scrolls the floor in, which ends where its dots and bar start. */
export const floorScroller = (floor: Element): Element | null =>
  floor.assignedSlot?.parentElement ?? null;

/** Floats the floor's refusal 8 px above the foot of what the floor scrolls in, tells the app where
 * it is, so its notices sit above it, and hides it, telling no place, while a drag shows the bin. */
export class FloorRefusalBox implements ReactiveController {
  readonly #host: ReactiveElement;
  readonly #app: RefusalFoot;
  readonly #close: () => void;
  readonly #resize = new ResizeObserver(() => this.#place());
  #watched: Element[] = [];
  #shell: Element | null = null;
  #told: FloorRefusalPlace | null = null;

  constructor(host: ReactiveElement, close: () => void) {
    this.#host = host;
    this.#app = new RefusalFoot(host, ".screen", { inStack: true });
    this.#close = close;
    host.addController(this);
  }

  hostConnected(): void {
    this.#shell = this.#host.parentElement;
  }

  hostDisconnected(): void {
    this.#watch([]);
    this.#tell(null);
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

  #area(): Element {
    return floorScroller(this.#host) ?? this.#host;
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
    if (box === null) return this.#tell(null);
    const controls =
      this.#shell?.shadowRoot?.querySelector(".floor-controls") ?? this.#in(".screen")!;
    const bounds = controls.getBoundingClientRect();
    const foot = innerHeight - this.#area().getBoundingClientRect().bottom;
    box.style.left = `calc(${bounds.left}px + var(--wt-space-3))`;
    box.style.width = `calc(${bounds.width}px - 2 * var(--wt-space-3))`;
    box.style.bottom = `calc(${foot}px + var(--wt-space-2))`;
    const hidden = (this.#in("till-drag-bin")?.offsetHeight ?? 0) > 0;
    box.style.visibility = hidden ? "hidden" : "";
    if (hidden) return this.#tell(null);
    this.#tell({
      top: innerHeight - box.getBoundingClientRect().top,
      left: bounds.left,
      width: bounds.width,
    });
  }

  #tell(place: FloorRefusalPlace | null): void {
    const told = this.#told;
    if (place?.top === told?.top && place?.left === told?.left && place?.width === told?.width)
      return;
    this.#told = place;
    this.#shell?.dispatchEvent(
      new CustomEvent("floor-refusal-placed", { detail: place, bubbles: true, composed: true }),
    );
  }

  render(refusal: FloorRefusal, offline: boolean) {
    const boxes = this.#app.boxes;
    if (refusal === null && boxes.length === 0) return nothing;
    return html`<div data-refusal-stack data-floor-refusal>
      ${boxes}${refusal === null ? nothing : this.#local(refusal, offline)}
    </div>`;
  }

  #local(refusal: NonNullable<FloorRefusal>, offline: boolean) {
    const { booking, move } =
      typeof refusal === "string" ? { booking: refusal, move: undefined } : refusal;
    const said =
      move === undefined || offline
        ? booking
        : html`<span class="error-part">${booking}</span
            ><span class="error-action"
              ><wt-button variant="secondary" @click=${move}
                >${t("floor.move_booking")}</wt-button
              ></span
            >`;
    return refusalBox(
      { said, close: this.#close },
      { resting: () => this.#in(".screen") ?? undefined },
    );
  }
}

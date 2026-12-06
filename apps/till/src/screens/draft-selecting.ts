import { Gestures } from "@waitron/ui";
import { type LitElement, type ReactiveController, css } from "lit";
import type { OrderSelection } from "../state/order-selection.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import { familyLines } from "../widgets/draft-portions.js";
import type { DraftRowTap } from "../widgets/draft-row.js";
import { GRIP_WIDTH } from "../widgets/row-text.js";

/** What selecting reads from the order screen. */
export interface DraftSelectingScreen {
  store(): WorkingOrderStore | null;
  /** Whether a hold or a tick may start selecting in this order now. */
  canStart(store: WorkingOrderStore): boolean;
  closeOpenRow(): void;
}

const ROW = "data-draft-row";
const FAMILY = "data-draft-family";

/**
 * Selecting new dishes: a tick on a row's box, or a hold on a row's own button or an unfolded
 * dish's row (with the finger still down), ticks it and starts selecting. While selecting, a tap on
 * a row ticks or unticks it instead of opening it. Holding moves nothing; the grip is the only drag.
 */
export class DraftSelecting implements ReactiveController {
  readonly #host: LitElement;
  readonly #screen: DraftSelectingScreen;
  readonly #selection: OrderSelection;
  #gestures?: Gestures;
  #active = false;
  #press?: { store: WorkingOrderStore; lines: readonly OrderLine[] };
  /** The click a held press ends with, which would otherwise untick or open the row. */
  #swallowClick = false;

  constructor(host: LitElement, screen: DraftSelectingScreen, selection: OrderSelection) {
    this.#host = host;
    this.#screen = screen;
    this.#selection = selection;
    host.addController(this);
  }

  get active(): boolean {
    return this.#active;
  }

  hostConnected(): void {
    this.#host.addEventListener("pointerdown", this.#pressed, true);
    this.#host.addEventListener("click", this.#click, true);
    this.#host.addEventListener("draft-row-tap", this.#tap, true);
    this.#host.addEventListener("keydown", this.#key);
    this.#host.addEventListener("wt-selecting-cancel", this.#cancel);
    this.#gestures = new Gestures(this.#host, { holdStart: () => this.#holdStart() });
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("pointerdown", this.#pressed, true);
    this.#host.removeEventListener("click", this.#click, true);
    this.#host.removeEventListener("draft-row-tap", this.#tap, true);
    this.#host.removeEventListener("keydown", this.#key);
    this.#host.removeEventListener("wt-selecting-cancel", this.#cancel);
    this.#gestures?.disconnect();
    this.#gestures = undefined;
    this.end();
  }

  /** Ticks every line, or unticks them all when every one is ticked; the last untick ends selecting. */
  toggle(lines: readonly OrderLine[]): void {
    if (lines.every((line) => this.#selection.has(line)))
      for (const line of lines) this.#selection.delete(line);
    else for (const line of lines) this.#selection.add(line);
    if (this.#active && this.#selection.size === 0) this.end();
    else this.#host.requestUpdate();
  }

  toggleCourse(lines: readonly OrderLine[]): void {
    this.toggle(lines);
    const first = lines[0];
    const store = this.#screen.store();
    if (!this.#active && first !== undefined && store !== null) void this.#focusRow(store, first);
  }

  /** Ends selecting and clears every tick. */
  end(): void {
    this.#press = undefined;
    if (!this.#active && this.#selection.size === 0) return;
    this.#active = false;
    this.#selection.clear();
    this.#host.requestUpdate();
  }

  readonly #pressed = (event: PointerEvent): void => {
    this.#swallowClick = false;
    this.#press = undefined;
    if (event.button !== 0) return;
    const store = this.#screen.store();
    if (store === null) return;
    const control = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && (node.hasAttribute(ROW) || node.hasAttribute(FAMILY)),
      );
    if (control === undefined) return;
    const family = control.getAttribute(FAMILY);
    const line = store.lines[Number(family ?? control.getAttribute(ROW))];
    if (line === undefined) return;
    this.#press = {
      store,
      lines: family === null ? [line] : familyLines(store, control),
    };
  };

  /** A row's tick box: at rest it starts selecting with those lines, as a hold does. */
  tick(lines: readonly OrderLine[], focusFamily = false): void {
    const store = this.#screen.store();
    if (this.#active || store === null || !this.#start(store, lines)) this.toggle(lines);
    else if (focusFamily) void this.#focusRow(store, lines[0]!, true);
  }

  #holdStart(): void {
    const press = this.#press;
    this.#press = undefined;
    if (press !== undefined && this.#start(press.store, press.lines)) this.#swallowClick = true;
  }

  #start(store: WorkingOrderStore, lines: readonly OrderLine[]): boolean {
    if (
      store !== this.#screen.store() ||
      !this.#screen.canStart(store) ||
      lines.some((line) => !store.lines.includes(line))
    )
      return false;
    for (const line of lines) this.#selection.add(line);
    this.#active = true;
    this.#screen.closeOpenRow();
    this.#host.requestUpdate();
    return true;
  }

  readonly #click = (event: MouseEvent): void => {
    if (!this.#swallowClick) return;
    this.#swallowClick = false;
    if (
      event
        .composedPath()
        .some(
          (node) =>
            node instanceof HTMLElement && (node.hasAttribute(ROW) || node.hasAttribute(FAMILY)),
        )
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  readonly #tap = (event: Event): void => {
    if (!this.#active) return;
    event.stopImmediatePropagation();
    this.toggle([(event as CustomEvent<DraftRowTap>).detail.line]);
  };

  readonly #key = (event: KeyboardEvent): void => {
    // Escape in a window (Move's choice, say) closes only that window.
    if (
      this.#active &&
      event.key === "Escape" &&
      !event.defaultPrevented &&
      !event.composedPath().some((node) => node instanceof HTMLDialogElement)
    )
      this.#cancel();
  };

  /** Cancel and Escape: focus goes back to the first ticked row. */
  readonly #cancel = (): void => {
    const store = this.#screen.store();
    const first = store === null ? undefined : this.#selection.ticked(store.lines)[0];
    this.end();
    if (store !== null && first !== undefined) void this.#focusRow(store, first);
  };

  async #focusRow(store: WorkingOrderStore, line: OrderLine, familyFirst = false): Promise<void> {
    await this.#host.updateComplete;
    const index = store.lines.indexOf(line);
    const basket = [...this.#host.renderRoot.querySelectorAll<TillBasket>("till-basket")].find(
      (candidate) => candidate.lineIndexes?.includes(index),
    );
    await basket?.updateComplete;
    const row = basket?.shadowRoot?.querySelector<HTMLElement>(`[${ROW}="${index}"]`);
    const family = basket?.querySelector<HTMLElement>(`[${FAMILY}="${index}"]`);
    (familyFirst ? (family ?? row) : (row ?? family))?.focus();
  }
}

export const draftSelectingStyles = css`
  .draft-course-header {
    position: relative;
  }
  .draft-course-header:has(> .draft-course-select) > wt-course-heading {
    grid-column: 1 / -1;
    padding-inline-start: calc(${GRIP_WIDTH} + var(--wt-space-4));
  }
  .draft-course-header:has(> .draft-course-select) > [data-draft-course-grip] {
    /* The checkbox takes the grip's place without changing the row's height. */
    visibility: hidden;
  }
  .draft-course-select {
    position: absolute;
    z-index: 1;
    inset-inline-start: 0;
    inset-block-start: 50%;
    transform: translateY(-50%);
    display: grid;
    align-items: center;
    box-sizing: border-box;
    padding-inline-start: var(--wt-space-2);
    inline-size: var(--wt-tap-min);
    block-size: var(--wt-tap-min);
    cursor: pointer;
  }
  .draft-course-select:has(input:disabled) {
    cursor: default;
  }
  .draft-course-select input {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }
  .draft-course-select .draft-select-box {
    pointer-events: none;
  }
  .draft-course-select:has(input:focus-visible) .draft-select-box {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  wt-selecting-header:not([open]) {
    position: absolute;
  }
  wt-selecting-header[open] {
    position: sticky;
    inset-block-start: 0;
    z-index: 2;
    margin-block-start: calc(-1 * var(--wt-space-4));
    margin-inline: calc(-1 * var(--order-end-reach));
  }
  .columns > wt-selecting-header[open] {
    grid-column: 2;
    grid-row: 1;
    position: static;
    margin: 0;
  }
`;

import { DragEdgeScroll, Gestures, SLOP_PX } from "@waitron/ui";
import {
  holdPageCursor,
  pointerElementsAt,
  releasePageCursor,
  scrollAncestors,
} from "@waitron/ui/src/reorder-table.js";
import type { LitElement, ReactiveController } from "lit";
import type { TillApi } from "../api/client.js";
import type { LayoutGroup } from "../state/draft-layout.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import { DraftLift } from "./draft-lift.js";

/** What the drag reads from the order screen. */
export interface DraftDragScreen {
  store(): WorkingOrderStore | null;
  layout(store: WorkingOrderStore): readonly LayoutGroup[];
  selected(line: OrderLine): boolean;
  api(): TillApi | undefined;
  /** Whether the screen lets the waiter arrange this order's new dishes now. */
  canDrag(store: WorkingOrderStore): boolean;
  scope(): string;
  groups(): string;
  heldGroup(id: string): boolean;
  closeOpenRow(): void;
  /** Removes the dishes dropped on the bin. */
  remove(store: WorkingOrderStore, lines: readonly OrderLine[]): void;
}

export interface DraftPress {
  store: WorkingOrderStore;
  lines: readonly OrderLine[];
  chosen: readonly OrderLine[];
  generation: number;
  control: HTMLElement;
  index: number;
  api: TillApi | undefined;
  scope: string;
  groups: string;
  /** A press on the row's grip, which drags after SLOP_PX with no hold. */
  grip?: { pointerId: number; x: number; y: number };
}

type DropTarget =
  | { kind: "end"; box: Element }
  | { kind: "bin"; bin: Element }
  | { kind: "group"; group: LayoutGroup; heading: Element | null }
  | { kind: "held"; id: string; heading: Element | null };

const WINDOW_EVENTS = ["pointermove", "pointerup", "pointercancel"] as const;

/** Taking a new dish by its grip, or holding its row or tick box, and dropping it elsewhere. */
export class DraftDrag implements ReactiveController {
  readonly #host: LitElement;
  readonly #screen: DraftDragScreen;
  readonly #lift = new DraftLift();
  readonly #edge = new DragEdgeScroll();
  #gestures?: Gestures;
  #dragging = false;
  #suppressClick = false;
  #press?: DraftPress;
  #dropping?: Element;
  #cursorHeld = false;
  #at = { x: 0, y: 0 };

  constructor(host: LitElement, screen: DraftDragScreen) {
    this.#host = host;
    this.#screen = screen;
    host.addController(this);
  }

  get dragging(): boolean {
    return this.#dragging;
  }

  get press(): DraftPress | undefined {
    return this.#press;
  }

  #setDragging(value: boolean): void {
    if (this.#dragging === value) return;
    this.#dragging = value;
    this.#host.requestUpdate();
  }

  hostConnected(): void {
    this.#host.addEventListener("pointerdown", this.#pressDraft, true);
    this.#host.addEventListener("click", this.#draftClick, true);
    this.#host.addEventListener("keydown", this.#draftKey, true);
    this.#gestures = new Gestures(this.#host, {
      holdStart: (at) => {
        if (this.#press?.grip === undefined && this.current()) this.#begin(at);
      },
      holdDrag: (at) => {
        if (this.#press?.grip === undefined && this.#dragging) this.#hover(at);
      },
      holdDrop: ({ x, y }) => {
        if (this.#press?.grip === undefined) this.#dropDraft(x, y);
      },
      longPress: () => this.#openHeldDraftLine(),
      pan: ({ dy }) => this.#panDraft(dy),
      cancel: () => this.end(),
    });
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("pointerdown", this.#pressDraft, true);
    this.#host.removeEventListener("click", this.#draftClick, true);
    this.#host.removeEventListener("keydown", this.#draftKey, true);
    this.#gestures?.disconnect();
    this.#gestures = undefined;
    this.end();
  }

  readonly #pressDraft = (event: PointerEvent): void => {
    this.end();
    this.#suppressClick = false;
    if (event.button !== 0) return;
    const store = this.#screen.store();
    if (store === null) return;
    const path = event.composedPath();
    const control = path.find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        (node.hasAttribute("data-draft-grip") ||
          node.hasAttribute("data-draft-select") ||
          node.hasAttribute("data-draft-row")),
    );
    if (control === undefined) return;
    const { draftGrip, draftSelect, draftRow } = control.dataset;
    const index = Number(draftGrip ?? draftSelect ?? draftRow);
    const line = store.lines[index];
    if (line === undefined) return;
    const chosen = this.#screen.selected(line)
      ? store.lines.filter((candidate) => this.#screen.selected(candidate))
      : [line];
    this.#press = {
      store,
      lines: [...store.lines],
      chosen,
      generation: store.loadGeneration,
      control,
      index,
      api: this.#screen.api(),
      scope: this.#screen.scope(),
      groups: this.#screen.groups(),
      ...(draftGrip === undefined
        ? {}
        : { grip: { pointerId: event.pointerId, x: event.clientX, y: event.clientY } }),
    };
    if (draftGrip === undefined) return;
    try {
      // The host outlives the row turning into the slot.
      this.#host.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer tracks has nothing to capture.
    }
    for (const type of WINDOW_EVENTS) window.addEventListener(type, this.#gripPointer);
  };

  readonly #gripPointer = (event: PointerEvent): void => {
    const grip = this.#press?.grip;
    if (grip === undefined || event.pointerId !== grip.pointerId) return;
    const at = { x: event.clientX, y: event.clientY };
    if (event.type === "pointercancel") this.end();
    else if (event.type === "pointerup") this.#dropDraft(at.x, at.y);
    else if (this.#dragging) this.#hover(at);
    else if (Math.hypot(at.x - grip.x, at.y - grip.y) >= SLOP_PX) {
      if (!this.current()) this.end();
      else {
        this.#begin(at);
        this.#hover(at);
      }
    }
  };

  /** Whether the press still names the order, dishes and arrangement the screen shows. */
  current(): boolean {
    const press = this.#press;
    return (
      press !== undefined &&
      this.#screen.canDrag(press.store) &&
      press.api === this.#screen.api() &&
      press.scope === this.#screen.scope() &&
      press.groups === this.#screen.groups() &&
      press.generation === press.store.loadGeneration &&
      press.lines.length === press.store.lines.length &&
      press.lines.every((line, index) => line === press.store.lines[index])
    );
  }

  readonly #draftClick = (event: MouseEvent): void => {
    if (!this.#suppressClick) return;
    if (
      event
        .composedPath()
        .some(
          (node) =>
            node instanceof HTMLElement &&
            (node.hasAttribute("data-draft-select") || node.hasAttribute("data-draft-row")),
        )
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  readonly #draftKey = (event: KeyboardEvent): void => {
    this.#suppressClick = false;
    if (event.key === "Escape") this.end();
  };

  end(): void {
    const grip = this.#press?.grip;
    if (grip !== undefined) {
      for (const type of WINDOW_EVENTS) window.removeEventListener(type, this.#gripPointer);
      if (this.#host.hasPointerCapture(grip.pointerId))
        this.#host.releasePointerCapture(grip.pointerId);
    }
    this.#press = undefined;
    this.#edge.stop();
    this.#lift.hide();
    this.#light(undefined);
    if (this.#cursorHeld) releasePageCursor();
    this.#cursorHeld = false;
    this.#setDragging(false);
  }

  #begin(at: { x: number; y: number }): void {
    const press = this.#press!;
    this.#suppressClick = true;
    const row = [...this.#host.renderRoot.querySelectorAll<TillBasket>("till-basket")]
      .find((basket) => basket.lineIndexes?.includes(press.index))
      ?.shadowRoot?.querySelector(`[data-draft-row="${press.index}"]`)
      ?.closest(".entry");
    if (row) this.#lift.show(this.#host.renderRoot, row, at);
    holdPageCursor();
    this.#cursorHeld = true;
    this.#at = at;
    this.#edge.start(press.control, at, () => this.#light(this.#target(this.#at)));
    this.#setDragging(true);
  }

  #hover(at: { x: number; y: number }): void {
    this.#at = at;
    this.#lift.move(at);
    this.#edge.update(at);
    this.#light(this.#target(at));
  }

  /** Lights the course the row would join, + New course or the Remove area, not where it cannot go. */
  #light(target: DropTarget | undefined): void {
    this.#lift.over(target?.kind === "bin" ? target.bin : undefined);
    const lit =
      target?.kind === "end"
        ? target.box
        : target?.kind === "bin"
          ? target.bin
          : target?.kind === "held" || (target?.kind === "group" && !target.group.invalidTarget)
            ? target.heading
            : undefined;
    if (lit === this.#dropping) return;
    this.#dropping?.removeAttribute("dropping");
    this.#dropping?.removeAttribute("hot");
    this.#dropping = lit ?? undefined;
    this.#dropping?.setAttribute(target?.kind === "bin" ? "hot" : "dropping", "");
  }

  /** Where a drop at this point would move or remove the rows; their own course is nowhere, and so is
   * + New course when they alone already make up the last new course. */
  #target(at: { x: number; y: number }): DropTarget | undefined {
    const press = this.#press;
    if (press === undefined) return undefined;
    const target = this.#under(at, press);
    const indexes = press.chosen.map((line) => press.store.lines.indexOf(line));
    const holds = (group: LayoutGroup) =>
      indexes.every((index) => group.sections.some((section) => section.indexes.includes(index)));
    if (target?.kind === "group" && holds(target.group)) return undefined;
    if (target?.kind === "held") {
      const own = press.chosen.every(
        ({ place }) => place?.kind === "join" && place.groupId === target.id,
      );
      if (own) return undefined;
    }
    if (target?.kind === "end") {
      const last = this.#screen.layout(press.store).at(-1);
      const size = last?.sections.reduce((count, section) => count + section.indexes.length, 0);
      if (last?.kind === "new" && size === indexes.length && holds(last)) return undefined;
    }
    return target;
  }

  #under({ x, y }: { x: number; y: number }, press: DraftPress): DropTarget | undefined {
    const path = pointerElementsAt(x, y);
    if (!path.includes(this.#host)) return undefined;
    const end = path.find((node) => node.hasAttribute("data-draft-new-course"));
    if (end !== undefined) return { kind: "end", box: end };
    const bin = path.find((node) => node.hasAttribute("data-draft-bin"));
    if (bin !== undefined) return { kind: "bin", bin };
    const section = path.find((node) => node.hasAttribute("data-draft-group")) as
      HTMLElement | undefined;
    if (section !== undefined) {
      const group = this.#screen
        .layout(press.store)
        .find((group) => group.key === section.dataset.draftGroup);
      return group === undefined
        ? undefined
        : { kind: "group", group, heading: section.querySelector("wt-course-heading") };
    }
    const held = path.find((node) => node.hasAttribute("data-held-group")) as
      HTMLElement | undefined;
    const id = held?.dataset.heldGroup;
    return id !== undefined && this.#screen.heldGroup(id)
      ? { kind: "held", id, heading: held!.querySelector("wt-course-heading") }
      : undefined;
  }

  #panDraft(dy: number): void {
    const press = this.#press;
    if (press === undefined || press.grip !== undefined) return;
    this.#suppressClick = true;
    for (const target of [...scrollAncestors(press.control).slice(1), document.scrollingElement]) {
      if (!(target instanceof HTMLElement)) continue;
      if (
        target !== document.scrollingElement &&
        !/auto|scroll/.test(getComputedStyle(target).overflowY)
      )
        continue;
      const before = target.scrollTop;
      target.scrollTop -= dy;
      if (target.scrollTop !== before) break;
    }
  }

  #openHeldDraftLine(): void {
    const press = this.#press;
    if (press !== undefined && press.grip === undefined && this.current()) {
      [...this.#host.renderRoot.querySelectorAll<TillBasket>("till-basket")]
        .find((basket) => basket.lineIndexes?.includes(press.index))
        ?.openLineDetails(press.store.lines[press.index]!);
      this.#screen.closeOpenRow();
      this.#suppressClick = true;
    }
    this.end();
  }

  #dropDraft(x: number, y: number): void {
    const press = this.#press;
    if (press === undefined || !this.#dragging || !this.current()) {
      this.end();
      return;
    }
    const target = this.#target({ x, y });
    const indexes = press.chosen.map((line) => press.store.lines.indexOf(line));
    if (target?.kind === "bin") {
      this.#screen.remove(press.store, press.chosen);
    } else if (target?.kind === "end") {
      const layout = this.#screen.layout(press.store);
      placeInGap(press.store, layout, layout.length, indexes);
    } else if (target?.kind === "group" && !target.group.invalidTarget) {
      const first = target.group.sections[0]!.indexes[0]!;
      press.store.setLinePlaces(indexes, press.store.lines[first]!.place ?? { kind: "fire" });
    } else if (target?.kind === "held") {
      press.store.setLinePlaces(indexes, { kind: "join", groupId: target.id });
    }
    this.end();
  }
}

/** Puts the lines in a new held group in the gap before `layout[next]`, or at the end. */
export function placeInGap(
  store: WorkingOrderStore,
  layout: readonly LayoutGroup[],
  next: number,
  indexes: number[],
): void {
  const previous = layout[next - 1];
  const first = layout[next];
  const sourcePlace =
    previous === undefined ? undefined : store.lines[previous.sections[0]!.indexes[0]!]!.place;

  const slot =
    previous?.kind === "new"
      ? previous.slot! + 1
      : previous?.kind === "join"
        ? Math.max(0, ...layout.map((group) => group.slot ?? 0)) + 1
        : first?.kind === "new"
          ? first.slot!
          : 1;
  const nextPlace =
    first?.kind === "new" ? store.lines[first.sections[0]!.indexes[0]!]!.place : undefined;
  const beforeGroupId =
    previous?.kind !== "join" && nextPlace?.kind === "new" ? nextPlace.beforeGroupId : undefined;
  const place =
    sourcePlace?.kind === "new"
      ? {
          kind: "new" as const,
          slot,
          ...(sourcePlace.afterGroupId === undefined
            ? {}
            : { afterGroupId: sourcePlace.afterGroupId }),
          ...(sourcePlace.beforeGroupId === undefined
            ? {}
            : { beforeGroupId: sourcePlace.beforeGroupId }),
        }
      : {
          kind: "new" as const,
          slot,
          ...(previous?.kind === "join" ? { afterGroupId: previous.groupId! } : {}),
          ...(beforeGroupId === undefined ? {} : { beforeGroupId }),
        };
  store.setLinePlaces(indexes, place, { from: slot });
}

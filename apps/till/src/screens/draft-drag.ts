import { DragEdgeScroll, Gestures, SLOP_PX } from "@waitron/ui";
import {
  holdPageCursor,
  pointerElementsAt,
  releasePageCursor,
  scrollAncestors,
} from "@waitron/ui/src/reorder-table.js";
import type { LitElement, ReactiveController } from "lit";
import type { TillApi } from "../api/client.js";
import {
  canMoveToGap,
  courseMoveIndexes,
  gapAnchor,
  type LayoutGroup,
} from "../state/draft-layout.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import { CourseHeadingDragPaint } from "../widgets/course-heading-drag-paint.js";
import { scrollAreaOf } from "../widgets/row-text.js";
import { DraftLift } from "./draft-lift.js";

import { familyLines } from "../widgets/draft-portions.js";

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
  course?: string;
}

type DropTarget =
  | { kind: "course"; next: number; edge: "before" | "after"; marker: Element; dishesTop?: number }
  | { kind: "end"; box: Element }
  | { kind: "bin"; bin: Element }
  | { kind: "group"; group: LayoutGroup; heading: Element | null }
  | { kind: "held"; id: string; heading: Element | null };

const WINDOW_EVENTS = ["pointermove", "pointerup", "pointercancel"] as const;

/** Taking a new dish by its grip and dropping it elsewhere. */
export class DraftDrag implements ReactiveController {
  readonly #host: LitElement;
  readonly #screen: DraftDragScreen;
  readonly #lift = new DraftLift();
  readonly #coursePaint = new CourseHeadingDragPaint();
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
    return this.#dragging && this.#press?.course === undefined;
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
      pan: ({ dy }) => this.#panDraft(dy),
      cancel: () => this.end(),
    });
  }

  hostUpdated(): void {
    if (this.#dragging) this.#light(this.#target(this.#at));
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
        (node.hasAttribute("data-draft-course-grip") ||
          node.hasAttribute("data-draft-grip") ||
          node.hasAttribute("data-draft-select") ||
          node.hasAttribute("data-draft-row")),
    );
    if (control === undefined) return;
    const { draftGrip, draftSelect, draftRow, draftCourseGrip: course } = control.dataset;
    const group =
      course === undefined
        ? undefined
        : this.#screen.layout(store).find(({ key }) => key === course);
    const index =
      group === undefined
        ? Number(draftGrip ?? draftSelect ?? draftRow)
        : courseMoveIndexes(group)[0]!;
    const grip = draftGrip !== undefined || course !== undefined;
    if (control instanceof HTMLButtonElement && control.disabled) return;
    const line = store.lines[index];
    if (line === undefined) return;
    const chosen = this.#screen.selected(line)
      ? store.lines.filter((candidate) => this.#screen.selected(candidate))
      : control.hasAttribute("data-draft-family-members")
        ? familyLines(store, control)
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
      grip: grip ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY } : undefined,
      course,
    };
    if (!grip) return;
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
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const [control] = event.composedPath();
    const store = this.#screen.store();
    if (!(control instanceof HTMLButtonElement) || store === null || !this.#screen.canDrag(store))
      return;
    const key = control.dataset.draftCourseGrip;
    if (key === undefined) return;
    event.preventDefault();
    const layout = this.#screen.layout(store);
    const from = layout.findIndex((group) => group.key === key);
    const next = event.key === "ArrowUp" ? from - 1 : from + 2;
    if (from >= 0 && next >= 0 && next <= layout.length)
      void this.#moveCourse(store, key, next, control);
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
    this.#coursePaint.clear();
    this.#light(undefined);
    if (this.#cursorHeld) releasePageCursor();
    this.#cursorHeld = false;
    this.#setDragging(false);
  }

  #begin(at: { x: number; y: number }): void {
    const press = this.#press!;
    this.#suppressClick = true;
    const row =
      [...this.#host.renderRoot.querySelectorAll<TillBasket>("till-basket")]
        .find((basket) => basket.lineIndexes?.includes(press.index))
        ?.shadowRoot?.querySelector(`[data-draft-row="${press.index}"]`)
        ?.closest(".entry") ?? press.control.closest(".draft-family-controls");
    if (row && press.course === undefined) this.#lift.show(this.#host.renderRoot, row, at);
    holdPageCursor();
    this.#cursorHeld = true;
    this.#at = at;
    const scroller = scrollAreaOf(press.control);
    this.#edge.start(
      press.control,
      at,
      () => this.#light(this.#target(this.#at)),
      "y",
      (element) => {
        if (element !== scroller) return undefined;
        const root = this.#host.renderRoot;
        return {
          start: root.querySelector("[data-order-top-bar]")?.getBoundingClientRect().bottom,
          end: root.querySelector("[data-order-dock]")?.getBoundingClientRect().top,
        };
      },
    );
    this.#setDragging(true);
    // The drop targets added by the drag cannot be hit until the screen renders them.
    void this.#host.updateComplete.then(() => {
      if (this.#press === press) this.#light(this.#target(this.#at));
    });
  }

  #hover(at: { x: number; y: number }): void {
    this.#at = at;
    this.#lift.move(at);
    this.#edge.update(at);
    this.#light(this.#target(at));
  }

  #light(target: DropTarget | undefined): void {
    const press = this.#press;
    if (press?.course !== undefined) {
      const group = press.control.closest("[data-draft-group]")!;
      const heading = press.control.parentElement!;
      this.#coursePaint.move(
        this.#host.renderRoot as ShadowRoot,
        heading,
        heading.querySelector("wt-course-heading span")!,
        group,
        this.#at.y,
      );
      if (target?.kind === "course") {
        const { top, bottom } = target.marker.getBoundingClientRect();
        const tokens = getComputedStyle(target.marker);
        const width = Number.parseFloat(tokens.getPropertyValue("--wt-field-line-width-active"));
        const lineTop = target.edge === "before" ? top : bottom - width;
        if (target.dishesTop !== undefined && target.edge === "before" && this.#at.y >= top) {
          const gap = Number.parseFloat(tokens.getPropertyValue("--wt-space-2"));
          this.#coursePaint.placeTitleBelow(lineTop + width * 2 + gap);
        } else {
          if (target.dishesTop !== undefined) this.#coursePaint.keepAbove(target.dishesTop);
          this.#coursePaint.keepAbove(lineTop, lineTop + width);
        }
      }
    }
    const lit =
      target?.kind === "course"
        ? target.marker
        : target?.kind === "end"
          ? target.box
          : target?.kind === "bin"
            ? target.bin
            : target?.kind === "held" || (target?.kind === "group" && !target.group.invalidTarget)
              ? target.heading
              : undefined;
    this.#lift.over(
      this.#host.renderRoot.querySelector("till-drag-bin[data-draft-bin]"),
      lit ?? undefined,
      target?.kind === "bin",
    );
    if (lit === this.#dropping && target?.kind !== "course") return;
    this.#dropping?.removeAttribute("data-drop-position");
    this.#dropping?.removeAttribute("dropping");
    this.#dropping?.removeAttribute("hot");
    this.#dropping = lit ?? undefined;
    if (target?.kind === "course") this.#dropping?.setAttribute("data-drop-position", target.edge);
    else this.#dropping?.setAttribute(target?.kind === "bin" ? "hot" : "dropping", "");
  }

  /** Where a drop at this point would move or remove the rows; their own course is nowhere, and so is
   * + New course when they alone already make up the last new course. */
  #target(at: { x: number; y: number }): DropTarget | undefined {
    const press = this.#press;
    if (press === undefined) return undefined;
    const target = this.#under(at, press);
    if (press.course !== undefined) return this.#courseTarget(target, at.y, press);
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

  #courseTarget(
    target: DropTarget | undefined,
    y: number,
    press: DraftPress,
  ): DropTarget | undefined {
    if (target?.kind !== "group" && target?.kind !== "end") return;
    const layout = this.#screen.layout(press.store);
    const from = layout.findIndex((group) => group.key === press.course);
    const box = target.kind === "group" ? target.heading?.getBoundingClientRect() : undefined;
    const before = box !== undefined && y < box.top + box.height / 2;
    const next =
      target.kind === "end"
        ? layout.length
        : layout.findIndex(({ key }) => key === target.group.key) + (before ? 0 : 1);
    if (!canMoveToGap(layout, from, next)) return;
    if (target.kind === "end") return { kind: "course", next, edge: "before", marker: target.box };
    const group = target.heading?.closest("[data-draft-group]");
    if (!group || !box) return;
    const following = before ? group : group.nextElementSibling;
    return {
      kind: "course",
      next,
      edge: following ? "before" : "after",
      marker: following ?? group,
      dishesTop:
        y >= box.top && y < box.bottom
          ? group.querySelector(".draft-group-rows")!.getBoundingClientRect().top
          : undefined,
    };
  }

  async #moveCourse(
    store: WorkingOrderStore,
    key: string,
    next: number,
    control: HTMLElement,
  ): Promise<void> {
    const root = this.#host.renderRoot as ShadowRoot;
    const hadFocus = root.activeElement === control;
    const slot = store.moveSlot(this.#screen.layout(store), key, next);
    if (slot === undefined || !hadFocus) return;
    await this.#host.updateComplete;
    if (root.activeElement === control || root.activeElement === null)
      root.querySelector<HTMLElement>(`[data-draft-course-grip="new:${slot}"]`)?.focus();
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

  #dropDraft(x: number, y: number): void {
    const press = this.#press;
    if (press === undefined || !this.#dragging || !this.current()) {
      this.end();
      return;
    }
    const target = this.#target({ x, y });
    const indexes = press.chosen.map((line) => press.store.lines.indexOf(line));
    if (target?.kind === "course" && press.course !== undefined) {
      void this.#moveCourse(press.store, press.course, target.next, press.control);
    } else if (target?.kind === "bin") {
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
  const slot = layout[next]?.slot ?? Math.max(0, ...layout.map((group) => group.slot ?? 0)) + 1;
  const anchor = gapAnchor(store.lines, layout[next], layout[next - 1]);
  store.setLinePlaces(indexes, { kind: "new", slot, ...anchor }, { from: slot });
}

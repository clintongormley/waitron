import { Gestures } from "@waitron/ui";
import { pointerElementsAt, scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import type { LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { LayoutGroup } from "../state/draft-layout.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";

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
}

export interface DraftPress {
  store: WorkingOrderStore;
  lines: readonly OrderLine[];
  chosen: readonly OrderLine[];
  generation: number;
  control: HTMLElement;
  group: LayoutGroup | undefined;
  api: TillApi | undefined;
  scope: string;
  groups: string;
}

/** Holding a new dish, its row's tick box or a group's heading, and dropping it elsewhere. */
export class DraftDrag {
  readonly #host: LitElement;
  readonly #screen: DraftDragScreen;
  #gestures?: Gestures;
  #dragging = false;
  #suppressClick = false;
  #press?: DraftPress;

  constructor(host: LitElement, screen: DraftDragScreen) {
    this.#host = host;
    this.#screen = screen;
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

  connect(): void {
    this.#host.addEventListener("pointerdown", this.#pressDraft, true);
    this.#host.addEventListener("click", this.#draftClick, true);
    this.#host.addEventListener("keydown", this.#draftKey, true);
    this.#gestures = new Gestures(this.#host, {
      holdStart: () => {
        if (this.current()) {
          this.#suppressClick = true;
          this.#setDragging(true);
        }
      },
      holdDrop: ({ x, y }) => this.#dropDraft(x, y),
      longPress: () => this.#openHeldDraftLine(),
      pan: ({ dy }) => this.#panDraft(dy),
      cancel: () => this.end(),
    });
  }

  disconnect(): void {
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
    if (path.some((node) => node instanceof HTMLElement && node.localName === "wt-row-actions"))
      return;
    const control = path.find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        (node.hasAttribute("data-draft-select") ||
          node.hasAttribute("data-draft-row") ||
          node.hasAttribute("data-draft-drag-heading")),
    );
    if (control === undefined) return;
    const group = this.#screen
      .layout(store)
      .find((group) => group.key === control.dataset.draftDragHeading);
    const line = store.lines[Number(control.dataset.draftSelect ?? control.dataset.draftRow)];
    const chosen =
      group === undefined
        ? line === undefined
          ? []
          : this.#screen.selected(line)
            ? store.lines.filter((candidate) => this.#screen.selected(candidate))
            : [line]
        : group.sections.flatMap(({ indexes }) => indexes.map((index) => store.lines[index]!));
    if (chosen.length === 0) return;
    this.#press = {
      store,
      lines: [...store.lines],
      chosen,
      generation: store.loadGeneration,
      control,
      group,
      api: this.#screen.api(),
      scope: this.#screen.scope(),
      groups: this.#screen.groups(),
    };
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
    this.#press = undefined;
    this.#setDragging(false);
  }

  #panDraft(dy: number): void {
    const press = this.#press;
    if (press === undefined) return;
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
    if (press !== undefined && press.group === undefined && this.current()) {
      const index = Number(press.control.dataset.draftSelect ?? press.control.dataset.draftRow);
      [...this.#host.renderRoot.querySelectorAll<TillBasket>("till-basket")]
        .find((basket) => basket.lineIndexes?.includes(index))
        ?.openLineDetails(press.store.lines[index]!);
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
    const path = pointerElementsAt(x, y);
    if (!path.includes(this.#host)) {
      this.end();
      return;
    }
    const gap = path.find((node) => node.hasAttribute("data-draft-gap")) as HTMLElement | undefined;
    const target = path.find((node) => node.hasAttribute("data-draft-group")) as
      HTMLElement | undefined;
    const held = path.find((node) => node.hasAttribute("data-held-group")) as
      HTMLElement | undefined;
    const layout = this.#screen.layout(press.store);
    const group = layout.find((group) => group.key === target?.dataset.draftGroup);
    const indexes = press.chosen.map((line) => press.store.lines.indexOf(line));
    if (press.group !== undefined) {
      const slots = layout.filter((group) => group.kind === "new");
      const from = slots.findIndex((group) => group.key === press.group!.key);
      let to = slots.findIndex((entry) => entry.key === group?.key);
      if (to >= 0 && target !== undefined) {
        const rect = target.querySelector("[data-draft-group-name]")!.getBoundingClientRect();
        if (y >= rect.y + rect.height / 2) to++;
      } else if (gap !== undefined) {
        to =
          gap.dataset.draftGap === "end"
            ? slots.length
            : slots.findIndex((entry) => entry.key === gap.dataset.draftGap);
      }
      if (to >= 0 && from >= 0) {
        to -= from < to ? 1 : 0;
        if (slots[to] !== undefined) press.store.moveSlot(press.group.slot!, slots[to]!.slot!);
      }
    } else if (gap !== undefined) {
      const next =
        gap.dataset.draftGap === "end"
          ? layout.length
          : layout.findIndex((group) => group.key === gap.dataset.draftGap);
      if (next >= 0) placeInGap(press.store, layout, next, indexes);
    } else if (group !== undefined && !group.invalidTarget) {
      const place = press.store.lines[group.sections[0]!.indexes[0]!]!.place ?? { kind: "fire" };
      press.store.setLinePlaces(indexes, place);
    } else if (held !== undefined && this.#screen.heldGroup(held.dataset.heldGroup!)) {
      press.store.setLinePlaces(indexes, { kind: "join", groupId: held.dataset.heldGroup! });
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
  const afterGroupId =
    previous?.kind === "join"
      ? previous.groupId!
      : sourcePlace?.kind === "new"
        ? sourcePlace.afterGroupId
        : undefined;
  const slot =
    previous?.kind === "new"
      ? previous.slot! + 1
      : previous?.kind === "join"
        ? Math.max(0, ...layout.map((group) => group.slot ?? 0)) + 1
        : first?.kind === "new"
          ? first.slot!
          : 1;
  store.setLinePlaces(
    indexes,
    { kind: "new", slot, ...(afterGroupId === undefined ? {} : { afterGroupId }) },
    { from: slot },
  );
}

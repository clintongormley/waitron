import {
  holdPageCursor,
  pointerElementsAt,
  releasePageCursor,
} from "@waitron/ui/src/reorder-table.js";
import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";
import {
  dragCopyStyles,
  dragGapStyles,
  fitDragRowPaint,
  placeDragCopyBelowPointer,
} from "@waitron/ui/src/components/wt-drag-copy.js";
import { css, html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { swatchChip } from "./swatch-styles.js";
import "@waitron/ui/src/components/wt-icon.js";

/** What follows the pointer during a drag of a tree table's row. */
export interface TreeDragCopy {
  label: string;
  image: string | null;
  folder: boolean;
  swatch?: string | null;
  mediaSize?: number;
  nameWeight?: string;
  arrow?: { label: string; width: number; fontSize: string };
  count?: string;
}

export type DropGap = { key: string; side: "before" | "after"; row?: HTMLElement | null };

/** For a host whose `wt-data-table` draws the rows being dragged. */
export const treeDragStyles = css`
  wt-data-table::part(dragging),
  wt-data-table::part(drop-into-row) {
    position: relative;
    /* The outline sits over the pinned cell but below the screen's sticky actions. */
    isolation: isolate;
  }
  wt-data-table::part(dragging)::after {
    ${dragGapStyles}
    z-index: 3;
  }
  wt-data-table::part(dragging-cell) {
    opacity: 0;
  }
  wt-data-table::part(drop-into) {
    background: var(--wt-color-surface-lifted);
  }
  wt-data-table::part(drop-into-row)::after {
    content: "";
    position: absolute;
    inset: var(--wt-space-1) calc(var(--wt-space-1) + var(--drag-row-right)) var(--wt-space-1)
      calc(var(--wt-space-1) + var(--drag-row-left));
    z-index: 3;
    border: var(--wt-field-line-width-active) dashed var(--wt-color-primary);
    border-radius: var(--wt-radius-md);
    pointer-events: none;
  }
  wt-data-table[dense-rows] {
    --tree-drop-gap: var(--wt-space-2);
  }
  wt-data-table[dense-rows][narrow] {
    --tree-drop-gap: calc(var(--wt-space-1) + var(--wt-space-2));
  }
  wt-data-table::part(drop-gap-before) {
    padding-block-start: calc(var(--tree-drop-gap, var(--wt-space-3)) + var(--wt-tap-min));
    border-block-start: var(--wt-field-line-width-active) dashed var(--wt-color-primary);
  }
  wt-data-table::part(drop-gap-after) {
    padding-block-end: calc(var(--tree-drop-gap, var(--wt-space-3)) + var(--wt-tap-min));
    border-block-end: var(--wt-field-line-width-active) dashed var(--wt-color-primary);
  }
  ${dragCopyStyles}
  .drag-copy img,
  .drag-copy [part~="color-swatch"] {
    flex: none;
    width: var(--drag-copy-media-size, var(--wt-space-6));
    height: var(--drag-copy-media-size, var(--wt-space-6));
  }
  .drag-copy img {
    border-radius: var(--wt-radius-md);
    object-fit: cover;
  }
  .drag-copy [part~="color-swatch"] {
    box-sizing: border-box;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
  }
  .drag-copy-arrow {
    display: inline-grid;
    place-items: center;
    flex: none;
    line-height: 1;
  }
  .drag-copy-name strong {
    font-weight: var(--drag-copy-name-weight, var(--wt-font-weight-bold));
  }
  .drag-copy-name {
    min-width: 0;
  }
  .drag-copy-count {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    margin-inline-start: var(--wt-space-2);
  }
`;

export function treeDragCopy(copy: TreeDragCopy | null) {
  if (!copy) return nothing;
  const mediaSize = copy.mediaSize ? `${copy.mediaSize}px` : undefined;
  const arrow = copy.arrow;
  return html`<div
    class="drag-copy"
    aria-hidden="true"
    inert
    style=${styleMap({
      "--drag-copy-media-size": mediaSize,
      "--drag-copy-name-weight": copy.nameWeight,
    })}
  >
    <wt-icon name="grip"></wt-icon>${
      arrow
        ? html`<span
            class="drag-copy-arrow"
            style=${styleMap({ width: `${arrow.width}px`, fontSize: arrow.fontSize })}
            >${arrow.label}</span
          >`
        : nothing
    }${
      copy.image
        ? html`<img src=${liveMediaImage(copy.image, "square")} alt="" draggable="false" />`
        : copy.swatch !== undefined
          ? swatchChip(copy.swatch)
          : copy.folder
            ? html`<wt-icon name="folder" size="lg"></wt-icon>`
            : nothing
    }<span class="drag-copy-name"
      ><strong>${copy.label}</strong>${
        copy.count ? html`<span class="drag-copy-count">${copy.count}</span>` : nothing
      }</span
    >
  </div>`;
}

export function treeDragDetails(
  row: HTMLElement | null,
  grouped: boolean,
): Pick<TreeDragCopy, "arrow" | "count" | "mediaSize" | "nameWeight"> {
  const media =
    row?.querySelector<HTMLElement>('[part~="thumbnail"]') ??
    row?.querySelector<HTMLElement>('[part~="color-swatch"]');
  const mediaSize = media?.offsetWidth;
  if (grouped) return { mediaSize };
  const arrow = row?.querySelector<HTMLElement>(".tree-arrow, .tree-toggle");
  const count = row?.querySelector(
    '[part~="drag-count"], [part~="count"], [part~="variant-count"]',
  );
  const name = row?.querySelector(
    '[part~="name"], [part~="product-name"], [part~="set-menu-link"], [part~="folder-name"] strong',
  );
  return {
    mediaSize,
    nameWeight: name ? getComputedStyle(name).fontWeight : undefined,
    arrow: arrow
      ? {
          label: arrow.textContent!.trim(),
          width: arrow.offsetWidth,
          fontSize: getComputedStyle(arrow).fontSize,
        }
      : undefined,
    count: count?.textContent?.trim(),
  };
}

export function placeTreeDragCopy(root: ParentNode, row: HTMLElement | null, y: number): void {
  const copy = root.querySelector<HTMLElement>(".drag-copy");
  const name = row?.querySelector('[part~="tree-cell"]')?.closest("td");
  if (copy && row && name)
    placeDragCopyBelowPointer(
      copy,
      y,
      row.getBoundingClientRect().left,
      name.getBoundingClientRect().width,
    );
}

const MARKS = [
  "dragging",
  "dragging-cell",
  "drop-target",
  "drop-into",
  "drop-into-row",
  "drop-gap-before",
  "drop-gap-after",
];

/** The table re-renders rows in place, so marks are cleared and set again by key, never kept. */
export function clearDragMarks(root: ShadowRoot): void {
  for (const row of root.querySelectorAll<HTMLElement>(
    '[part~="dragging"], [part~="drop-into-row"]',
  )) {
    if (row.part.contains("dragging")) row.removeAttribute("aria-disabled");
    row.style.removeProperty("--drag-row-left");
    row.style.removeProperty("--drag-row-right");
  }
  for (const name of MARKS)
    for (const element of root.querySelectorAll(`[part~="${name}"]`)) element.part.remove(name);
}

export function shownRow(
  root: ShadowRoot,
  key: string,
  point?: { x: number; y: number },
): HTMLElement | null {
  const rows = [...root.querySelectorAll<HTMLElement>(`tr[data-row-key="${CSS.escape(key)}"]`)];
  return (
    (point &&
      rows.find((row) => {
        const box = row.getBoundingClientRect();
        return (
          point.y >= box.top && point.y <= box.bottom && point.x >= box.left && point.x <= box.right
        );
      })) ||
    rows[0] ||
    null
  );
}

export function markDragging(row: HTMLElement | null): void {
  if (!row) return;
  fitDragRowPaint(row);
  row.part.add("dragging");
  row.setAttribute("aria-disabled", "true");
  for (const cell of row.querySelectorAll(":scope > td")) cell.part.add("dragging-cell");
}

export function markInto(row: HTMLElement | null): void {
  if (!row) return;
  fitDragRowPaint(row);
  const cells = row.querySelectorAll(":scope > td");
  cells[0]?.part.add("drop-target");
  for (const cell of cells) cell.part.add("drop-into");
  row.part.add("drop-into-row");
}

export function markGap(root: ShadowRoot, gap: DropGap): void {
  const cells = gap.row
    ? gap.row.querySelectorAll(":scope > td")
    : root.querySelectorAll(`tr[data-row-key="${CSS.escape(gap.key)}"] > td`);
  for (const cell of cells)
    cell.part.add(gap.side === "before" ? "drop-gap-before" : "drop-gap-after");
}

/** The last row drawn inside the row's branch, or the row itself when nothing under it is drawn. */
export function lastShownRow(
  root: ShadowRoot,
  key: string,
  point?: { x: number; y: number },
): HTMLElement | null {
  let last = shownRow(root, key, point);
  if (!last) return null;
  const level = Number(last.getAttribute("aria-level"));
  for (
    let row = last.nextElementSibling;
    row instanceof HTMLElement;
    row = row.nextElementSibling
  ) {
    if (!row.matches("tr[data-row-key]") || Number(row.getAttribute("aria-level")) <= level) break;
    last = row;
  }
  return last;
}

const blockClick = (event: MouseEvent): void => {
  event.preventDefault();
  event.stopImmediatePropagation();
  document.removeEventListener("click", blockClick, true);
};

/** A released drag still sends a click, which must not activate the row it ends on. After Esc the
 * release comes later, so the block lasts until it. */
export function blockClickAfterDrag(untilRelease: boolean): void {
  document.addEventListener("click", blockClick, true);
  const lift = () => setTimeout(() => document.removeEventListener("click", blockClick, true), 0);
  if (untilRelease) document.addEventListener("pointerup", lift, { once: true, capture: true });
  else lift();
}

interface PointerSnapshot<D, T> {
  data: D;
  over: string | undefined;
  point: { x: number; y: number };
  target: T | undefined;
  changed: boolean;
  starting: boolean;
}

export class TreePointerDrag<D, T> {
  state: {
    pointerId: number;
    key: string;
    x: number;
    y: number;
    active: boolean;
    data?: D;
  } | null = null;
  point = { x: 0, y: 0 };
  target: T | undefined;
  #over: string | undefined;

  constructor(
    private readonly hooks: {
      activate(key: string): D | undefined;
      targetFor(data: D, over: string, point: { x: number; y: number }): T | undefined;
      sameTarget(a: T | undefined, b: T | undefined): boolean;
      moved(snapshot: PointerSnapshot<D, T>): void;
      ended(wasActive: boolean): void;
      drop(data: D, target: T): void;
    },
  ) {}

  start(event: PointerEvent, key: string): boolean {
    if (this.state || event.button !== 0 || (event.pointerType === "mouse" && event.ctrlKey))
      return false;
    this.state = {
      pointerId: event.pointerId,
      key,
      x: event.clientX,
      y: event.clientY,
      active: false,
    };
    document.addEventListener("pointermove", this.#move);
    document.addEventListener("pointerup", this.#end);
    document.addEventListener("pointercancel", this.#end);
    document.addEventListener("keydown", this.#key, true);
    return true;
  }

  readonly #move = (event: PointerEvent): void => {
    const drag = this.state;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    event.preventDefault();
    this.point = { x: event.clientX, y: event.clientY };
    const starting = !drag.active;
    if (starting) {
      const data = this.hooks.activate(drag.key);
      if (data === undefined) {
        this.finish();
        return;
      }
      drag.data = data;
      drag.active = true;
      holdPageCursor();
    }
    this.#track(starting);
  };

  repaint(): void {
    if (this.state?.active) this.#track(false);
  }

  #track(starting: boolean): void {
    this.#over = pointerElementsAt(this.point.x, this.point.y).find(
      (item): item is HTMLElement =>
        item instanceof HTMLElement && item.matches("tr[data-row-key]"),
    )?.dataset.rowKey;
    this.#refresh(starting);
  }

  revalidate(): void {
    if (this.state?.active) this.#refresh(false);
  }

  #currentTarget(): T | undefined {
    return this.#over === undefined
      ? undefined
      : this.hooks.targetFor(this.state!.data!, this.#over, this.point);
  }

  #refresh(starting: boolean): void {
    const target = this.#currentTarget();
    const changed = !this.hooks.sameTarget(target, this.target);
    this.target = target;
    this.hooks.moved({
      data: this.state!.data!,
      over: this.#over,
      point: this.point,
      target,
      changed,
      starting,
    });
  }

  readonly #end = (event: PointerEvent): void => {
    const drag = this.state;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const target = drag.active && this.target !== undefined ? this.#currentTarget() : undefined;
    const data = drag.data;
    const active = this.finish();
    if (!active || event.type !== "pointerup") return;
    blockClickAfterDrag(false);
    if (target !== undefined) this.hooks.drop(data!, target);
  };

  readonly #key = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !this.state?.active) return;
    event.preventDefault();
    event.stopPropagation();
    this.finish();
    blockClickAfterDrag(true);
  };

  finish(): boolean {
    const active = this.state?.active ?? false;
    document.removeEventListener("pointermove", this.#move);
    document.removeEventListener("pointerup", this.#end);
    document.removeEventListener("pointercancel", this.#end);
    document.removeEventListener("keydown", this.#key, true);
    this.state = null;
    this.target = undefined;
    this.#over = undefined;
    if (active) releasePageCursor();
    this.hooks.ended(active);
    return active;
  }
}

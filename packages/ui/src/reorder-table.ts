import {
  css,
  html,
  type CSSResult,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";
import { DragEdgeScroll } from "./drag-edge-scroll.js";
import { disabledStyles, visuallyHiddenStyles } from "./base-styles.js";
import {
  createDragCopy,
  dragCopyStyles,
  dragGapStyles,
  placeDragCopy,
} from "./components/wt-drag-copy.js";
import "./components/wt-icon.js";

type ReorderHost = ReactiveControllerHost & { readonly shadowRoot: ShadowRoot | null };

/** Set on the body, to the held cursor, while any drag holds the page's cursor. It inherits into a
 * shadow root attached mid-drag, which the overriding sheet below does not reach. */
const DRAG_CURSOR = "--reorder-drag-cursor";

/** Shared by every drag that holds the page's cursor, so overlapping holds (two tables, two fingers)
 * hand the page's own cursor back only when the last one ends; the first hold's cursor stays until
 * then. A document's rules do not reach into a shadow root, so the overriding sheet is adopted by
 * the document and by every open shadow root present when the first hold starts; one attached
 * later is not covered, and an element's own `!important` cursor rule can still win. */
const pageDrag = {
  count: 0,
  cursor: "",
  sheet: null as CSSStyleSheet | null,
  roots: [] as (Document | ShadowRoot)[],
};

function openRoots(): (Document | ShadowRoot)[] {
  const roots: (Document | ShadowRoot)[] = [document];
  for (let i = 0; i < roots.length; i++) {
    for (const element of roots[i]!.querySelectorAll("*")) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
    }
  }
  return roots;
}

export function holdPageCursor(cursor = "grabbing"): void {
  if (pageDrag.count++ > 0) return;
  pageDrag.cursor = document.body.style.cursor;
  document.body.style.cursor = cursor;
  document.body.style.setProperty(DRAG_CURSOR, cursor);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`*, *::before, *::after { cursor: ${cursor} !important; }`);
  pageDrag.sheet = sheet;
  pageDrag.roots = openRoots();
  for (const root of pageDrag.roots) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
}

export function releasePageCursor(): void {
  if (--pageDrag.count > 0) return;
  document.body.style.cursor = pageDrag.cursor;
  document.body.style.removeProperty(DRAG_CURSOR);
  const sheet = pageDrag.sheet;
  for (const root of pageDrag.roots) {
    root.adoptedStyleSheets = root.adoptedStyleSheets.filter((adopted) => adopted !== sheet);
  }
  pageDrag.sheet = null;
  pageDrag.roots = [];
}

/** Touch pointer capture keeps event targets at the press site; find the painted target instead. */
export function pointerElementsAt(x: number, y: number): Element[] {
  let element = document.elementFromPoint(x, y);
  while (element?.shadowRoot) {
    const next = element.shadowRoot.elementFromPoint(x, y);
    if (!next || next === element) break;
    element = next;
  }
  const path: Element[] = [];
  while (element) {
    path.push(element);
    const parent: Node | null = element.parentNode;
    element =
      element.assignedSlot ??
      element.parentElement ??
      (parent instanceof ShadowRoot ? parent.host : null);
  }
  return path;
}

/** How far a transform currently draws the row from where it rests, mid-transition included. */
export function offsetY(row: Element): number {
  return new DOMMatrixReadOnly(getComputedStyle(row).transform).m42;
}

/** Everything whose scroll moves `element` on screen while the pointer stays still: each ancestor
 * in the flattened tree, and the document for the page itself. An element's scroll event does not
 * bubble, and a capturing listener outside a shadow root does not hear one fired inside it, so each
 * needs its own listener. */
export function scrollAncestors(element: Element): EventTarget[] {
  const targets: EventTarget[] = [document];
  let at: Element | null = element;
  while (at !== null) {
    const parent: Node | null = at.parentNode;
    at = at.assignedSlot ?? at.parentElement ?? (parent instanceof ShadowRoot ? parent.host : null);
    if (at !== null) targets.push(at);
  }
  return targets;
}

export interface ReorderModel {
  /** Row ids in current display order, top to bottom. The tbody renders one `<tr>` per id in this
   * order — the invariant the pointer geometry relies on. */
  order(): readonly string[];
  /** `to` may be out of range (the pointer-drag path can pass -1); an implementation must ignore
   * it, as `reorder()` does. `via` says whether a key press or a pointer drag asked. */
  move(id: string, to: number, via: "key" | "pointer"): void;
  /** Called as a pointer drag of `id` starts; returns what puts `id` back exactly where it is now.
   * Needed by a model whose `order()` leaves rows out: without it, Escape moves the row back to its
   * starting index in `order()`, which can land it on the other side of a row left out. */
  keepPlace?(id: string): () => void;
  /** Called once when a pointer drag of `id` ends, whether released or cancelled. Escape cancels:
   * the row is first put back where the drag started, so the drop sees no move. */
  drop?(id: string): void;
  label(id: string): string;
  busy(): boolean;
  readonly reorderLabel: string;
}

export class ReorderController implements ReactiveController {
  readonly #host: ReorderHost;
  readonly #model: ReorderModel;
  readonly #announceText: () => string;
  readonly #bodySelector: string;
  #drag: {
    id: string;
    pointerId: number;
    copy: HTMLElement;
    y: number;
    putBack: () => void;
  } | null = null;
  /** Each row's id and vertical bounds, measured from the top of the table body so scrolling the
   * host does not move them. The id is a SCREEN SNAPSHOT taken at measurement time: the i-th `<tr>`
   * is `order()[i]` only while the rendered DOM matches the data, so binding the id here — rather
   * than re-reading `order()` at lookup time — keeps a mid-drag lookup on screen truth after a move
   * has advanced the data but before the next render. Null means measure again. */
  #rowBounds: { id: string; top: number; bottom: number }[] | null = null;
  #refocus: string | null = null;
  #announcement = "";
  /** Relies on the host keying its rows (`repeat` by id), so this element moves with the row. */
  #draggedRow: HTMLTableRowElement | null = null;
  /** Where each row was drawn and where it rested before a render during a drag; null when no slide
   * is waiting for its frame. */
  #before: Map<HTMLElement, { drawn: number; rest: number }> | null = null;
  #frame = 0;
  /** Everything a scroll listener was added to for the current drag. */
  #scrollTargets: EventTarget[] = [];
  readonly #edgeScroll = new DragEdgeScroll();

  static readonly styles: CSSResult = css`
    .handle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: var(--wt-tap-min);
      min-height: var(--wt-tap-min);
      padding: 0;
      border: 0;
      border-radius: var(--wt-radius-md);
      background: transparent;
      color: var(--wt-color-text);
      cursor: var(--reorder-drag-cursor, grab);
      /* A touch that starts on the handle drags the row; without this the browser claims the
         gesture and scrolls the host instead. Not a themed value, so no token. */
      touch-action: none;
    }
    /* The handle is a bespoke button, so it needs the shared disabled treatment the primitives in
       the same row apply themselves. */
    .handle:disabled {
      ${disabledStyles}
    }
    tr[data-sliding] {
      transition: transform var(--wt-duration-move) ease-out;
    }
    @media (prefers-reduced-motion: reduce) {
      tr[data-sliding] {
        transition: none;
      }
    }
    tr[data-dragging] {
      position: relative;
      z-index: 1;
    }
    tr[data-dragging] > td {
      opacity: 0;
    }
    tr[data-dragging]::after {
      ${dragGapStyles}
    }
    ${dragCopyStyles}
    /* Off screen but still announced: the live region below, and a header cell whose column holds
       only controls and so has no visible label of its own. */
    .reorder-status,
    .visually-hidden {
      ${visuallyHiddenStyles}
    }
  `;

  /** A host adds this beside {@link ReorderController.styles} and wraps its `<table>` in
   * `.table-wrap`. Hosts give that wrapper `tabindex="0"` so a keyboard can reach its horizontal
   * scroll: with no rows yet there is no row control inside to tab into. */
  static readonly tableStyles: CSSResult = css`
    .table-wrap {
      overflow-x: auto;
    }
    .table-wrap:focus-visible {
      outline: var(--wt-focus-ring);
      outline-offset: var(--wt-focus-offset);
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      padding: var(--wt-space-2) var(--wt-space-1);
      text-align: start;
      vertical-align: top;
      border-bottom: 1px solid var(--wt-color-border);
    }
    /* A text line is shorter than the handle, so neither top nor middle alignment puts the handle
       on it; baseline alignment does, beside plain text. The Courses list's name button lined the
       grip up with the button's last line under this rule, so that host top-aligns and pads
       (course-list.ts). */
    tbody td {
      vertical-align: baseline;
    }
  `;

  constructor(
    host: ReorderHost,
    model: ReorderModel,
    options: { announce: () => string; bodySelector?: string },
  ) {
    this.#host = host;
    this.#model = model;
    this.#announceText = options.announce;
    this.#bodySelector = options.bodySelector ?? "tbody";
    host.addController(this);
  }

  /** True from a pointer's press on a handle until its release or cancel, whether or not a row
   * has moved yet. */
  get dragging(): boolean {
    return this.#drag !== null;
  }

  hostUpdate(): void {
    if (this.#drag === null || this.#before !== null) return;
    this.#before = new Map();
    for (const row of this.#rows()) {
      const drawn = row.getBoundingClientRect().top;
      this.#before.set(row, { drawn, rest: drawn - offsetY(row) });
    }
    // The slide starts in the frame after the render, so a box read straight after an update is
    // where the row rests, which is the position the hit test uses.
    this.#frame = requestAnimationFrame(() => this.#slidePassedRows());
  }

  hostUpdated(): void {
    // A render can move rows, so the next move re-measures.
    this.#rowBounds = null;
    if (this.#drag !== null) this.#follow(this.#drag);
    const id = this.#refocus;
    if (id === null) return;
    this.#refocus = null;
    this.#host.shadowRoot?.querySelector<HTMLElement>(`[data-test="drag-${id}"]`)?.focus();
  }

  hostDisconnected(): void {
    this.#endDrag();
    cancelAnimationFrame(this.#frame);
    this.#before = null;
  }

  /** Its `data-test` also anchors the post-move refocus. */
  handle(id: string, copyName?: string): TemplateResult {
    const label = this.#model.label(id);
    return html`<button
      type="button"
      class="handle"
      data-test=${`drag-${id}`}
      aria-label=${`${this.#model.reorderLabel}: ${label}`}
      ?disabled=${this.#model.busy()}
      @keydown=${(event: KeyboardEvent) => this.#onKey(event, id)}
      @pointerdown=${(event: PointerEvent) => this.#startDrag(event, id, copyName ?? label)}
    >
      <wt-icon name="grip"></wt-icon>
    </button>`;
  }

  /** A host renders it exactly once, anywhere in its own template. The text sits flush against the
   * tags so `textContent` is exactly the announcement. */
  liveRegion(): TemplateResult {
    // prettier-ignore
    return html`<div role="status" aria-live="polite" class="reorder-status">${this.#announcement}</div>`;
  }

  #onKey(event: KeyboardEvent, id: string): void {
    const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (delta === 0 || this.#model.busy()) return;
    // Without this the arrow scrolls the host, carrying the row out from under the handle.
    event.preventDefault();
    const order = this.#model.order();
    const from = order.indexOf(id);
    const to = from + delta;
    // At an end there is nothing to move, announce or refocus — but the scroll is still suppressed.
    if (from < 0 || to < 0 || to >= order.length) return;
    this.#model.move(id, to, "key");
    this.#announce(id);
    // The move re-inserts the handle's DOM node, which drops focus; restore it after the update so
    // repeated presses keep moving the same row.
    this.#refocus = id;
    this.#host.requestUpdate();
  }

  #announce(id: string): void {
    const order = this.#model.order();
    const index = order.indexOf(id);
    if (index < 0) return;
    const values: Record<string, string> = {
      item: this.#model.label(id),
      index: String(index + 1),
      total: String(order.length),
    };
    this.#announcement = this.#announceText().replace(
      /\{(item|index|total)\}/g,
      (_, slot: string) => values[slot]!,
    );
  }

  #startDrag(event: PointerEvent, id: string, copyName: string): void {
    if (event.button !== 0 || (event.pointerType === "mouse" && event.ctrlKey)) return;
    if (this.#model.busy() || this.#drag !== null) return;
    // Keep the press from selecting the row's text or starting the browser's own drag.
    event.preventDefault();
    const row = (event.currentTarget as HTMLElement).closest("tr")!;
    this.#draggedRow = row;
    const from = this.#model.order().indexOf(id);
    const putBack =
      this.#model.keepPlace?.(id) ??
      (() => {
        if (this.#model.order().indexOf(id) !== from) this.#model.move(id, from, "pointer");
      });
    this.#stopSlide(row);
    row.setAttribute("data-dragging", "");
    // A copy beside the editor's modal would paint beneath its native dialog.
    const layer = row.closest<HTMLElement>("wt-modal, wt-dialog, dialog") ?? this.#host.shadowRoot!;
    const copy = createDragCopy(layer, copyName);
    this.#drag = { id, pointerId: event.pointerId, copy, y: event.clientY, putBack };
    this.#follow(this.#drag);
    holdPageCursor();
    this.#edgeScroll.start(row, { x: event.clientX, y: event.clientY }, () => {
      if (this.#drag) this.#track(this.#drag);
    });
    document.addEventListener("pointermove", this.#onPointerMove);
    document.addEventListener("pointerup", this.#onPointerEnd);
    document.addEventListener("pointercancel", this.#onPointerEnd);
    document.addEventListener("keydown", this.#onDragKey, true);
    this.#scrollTargets = scrollAncestors(row);
    for (const target of this.#scrollTargets) {
      target.addEventListener("scroll", this.#onScroll, { passive: true });
    }
  }

  readonly #onPointerMove = (event: PointerEvent): void => {
    const drag = this.#drag;
    if (drag === null || event.pointerId !== drag.pointerId) return;
    this.#edgeScroll.update({ x: event.clientX, y: event.clientY });
    drag.y = event.clientY;
    this.#track(drag);
  };

  readonly #onScroll = (): void => {
    this.#track(this.#drag!);
  };

  #track(drag: { id: string; copy: HTMLElement; y: number }): void {
    this.#follow(drag);
    const over = this.#rowAt(drag.y, drag.id);
    if (over === null || over === drag.id) return;
    this.#model.move(drag.id, this.#model.order().indexOf(over), "pointer");
  }

  /** A cancelled pointer (the OS interrupting a touch) ends the drag like a release: each crossed
   * row has already moved on screen. */
  readonly #onPointerEnd = (event: PointerEvent): void => {
    // Listening only between #startDrag and #endDrag, so a drag is always in progress here.
    const drag = this.#drag!;
    if (event.pointerId !== drag.pointerId) return;
    this.#endDrag();
    this.#model.drop?.(drag.id);
  };

  readonly #onDragKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !this.#drag) return;
    event.preventDefault();
    event.stopPropagation();
    const { id, putBack } = this.#drag;
    this.#endDrag();
    putBack();
    this.#model.drop?.(id);
  };

  #endDrag(): void {
    this.#edgeScroll.stop();
    if (this.#drag !== null) {
      releasePageCursor();
      this.#drag.copy.remove();
    }
    const row = this.#draggedRow;
    if (row !== null) {
      row.removeAttribute("data-dragging");
      row.style.removeProperty("--drag-gap-end");
      this.#before?.delete(row);
    }
    this.#draggedRow = null;
    this.#drag = null;
    this.#rowBounds = null;
    document.removeEventListener("pointermove", this.#onPointerMove);
    document.removeEventListener("pointerup", this.#onPointerEnd);
    document.removeEventListener("pointercancel", this.#onPointerEnd);
    document.removeEventListener("keydown", this.#onDragKey, true);
    for (const target of this.#scrollTargets) target.removeEventListener("scroll", this.#onScroll);
    this.#scrollTargets = [];
  }

  #rows(): NodeListOf<HTMLElement> {
    return this.#host.shadowRoot!.querySelectorAll<HTMLElement>(`${this.#bodySelector} tr`);
  }

  #slidePassedRows(): void {
    const before = this.#before!;
    this.#before = null;
    for (const row of this.#rows()) {
      const was = before.get(row);
      if (was === undefined || row === this.#draggedRow) continue;
      if (Math.abs(row.getBoundingClientRect().top - offsetY(row) - was.rest) < 0.5) continue;
      this.#stopSlide(row);
      row.style.transform = `translateY(${was.drawn - row.getBoundingClientRect().top}px)`;
      this.#slideHome(row);
    }
  }

  /** Removing the attribute alone does not stop a transition already running. */
  #stopSlide(row: HTMLElement): void {
    row.removeAttribute("data-sliding");
    for (const animation of row.getAnimations()) animation.cancel();
    row.style.removeProperty("transform");
  }

  /** Slides the row from where its transform draws it to where it rests. The transform must have
   * been through a style recalculation before it is cleared, or no transition starts. */
  #slideHome(row: HTMLElement): void {
    void row.offsetHeight;
    row.setAttribute("data-sliding", "");
    row.style.removeProperty("transform");
    row.addEventListener("transitionend", this.#onSlideEnd);
  }

  readonly #onSlideEnd = (event: Event): void => {
    (event.currentTarget as HTMLElement).removeAttribute("data-sliding");
  };

  #follow(drag: { copy: HTMLElement; y: number }): void {
    const row = this.#draggedRow!;
    if (!row.isConnected) {
      drag.copy.remove();
      return;
    }
    const body = row.parentElement!.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const cells = Array.from(row.cells, (cell) => cell.getBoundingClientRect());
    const nameEnd = cells[1]?.right ?? box.right;
    // Cells can end before the row's own box, as in the Extras editor.
    const cellEnd = Math.max(box.left, ...cells.map((cell) => cell.right));
    row.style.setProperty("--drag-gap-end", `${Math.max(0, box.right - cellEnd)}px`);
    placeDragCopy(drag.copy, drag.y, body, nameEnd - body.left, box.height);
  }

  /** The row the dragged one should take the place of, or null. Moving onto a row below, the pointer
   * must be within the dragged row's height of that row's bottom (onto a row above, of its top), so
   * a short row pushed into a tall one does not swap back and forth on every pixel. */
  #rowAt(clientY: number, draggedId: string): string | null {
    const body = this.#host.shadowRoot?.querySelector(this.#bodySelector);
    if (!body) return null;
    const origin = body.getBoundingClientRect().top;
    const snapshot = this.#model.order();
    // The passed rows' slides must not move the next crossing point.
    this.#rowBounds ??= [...body.querySelectorAll("tr")].map((row, index) => {
      const box = row.getBoundingClientRect();
      const top = box.top - origin - offsetY(row);
      return { id: snapshot[index]!, top, bottom: top + box.height };
    });
    const y = clientY - origin;
    const over = this.#rowBounds.find((row) => y >= row.top && y <= row.bottom);
    if (over === undefined) return null;
    const dragged = this.#rowBounds.find((row) => row.id === draggedId);
    if (dragged === undefined) return over.id;
    const height = dragged.bottom - dragged.top;
    const crossed = over.top > dragged.top ? y >= over.bottom - height : y <= over.top + height;
    return crossed ? over.id : null;
  }
}

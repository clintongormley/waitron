import { LitElement, type TemplateResult, html, nothing, svg } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { groupStep } from "@waitron/shared";
import { baseStyles } from "../base-styles.js";
import { type GesturePoint, type PanTravel, Gestures } from "../gestures.js";
import {
  type FloorMapCue,
  type FloorMapFill,
  type FloorMapJob,
  type FloorMapOutline,
  type FloorMapPulse,
  floorMapFillStyles,
} from "../floor-map-fills.js";
import {
  captionStyles,
  captionMetrics,
  renderCaption,
  type CaptionMetrics,
} from "../floor-map-caption.js";
import * as compactFloor from "../floor-map-compact.js";
import { floorRingStyles, renderFloorPulse, renderFloorRing } from "../floor-ring.js";
import "../floor-chips.js";
import "./wt-icon.js";
import { floorMapStyles } from "./floor-map-styles.js";
import { inNumberOrder, MAP_SEPARATOR, mapLabel, mergeLabel } from "./floor-map-labels.js";
import { renderFloorPlaceholders } from "./floor-map-placeholders.js";
import {
  type PlanPlacement,
  type PlanRect,
  bounds,
  NEW_TABLE_SIZE,
  cropToTables,
  fitScale,
  joinOverlapArea,
  nearestClearStep,
  showsCue,
  sameRect,
  showsName,
  unionRect,
} from "../floor-plan-geometry.js";

export { inNumberOrder, MAP_SEPARATOR, mapLabel, mergeLabel };

/** A merge's members carry the same `fill`, `outline`, `pulse`, `cue`, `linkId` and `description`. */
export interface FloorMapTable {
  id: string;
  label: string;
  placement: PlanPlacement;
  fill: FloorMapFill;
  outline: FloorMapOutline | null;
  pulse: FloorMapPulse | null;
  /** Drawn under the name on a table big enough for both (`showsCue`). */
  cue: FloorMapCue | null;
  job?: FloorMapJob | null;
  shortName?: string;
  joinId: string | null;
  /** Today's name when it differs from `label`. */
  name?: string;
  /** The merge's name today; every member carries the same. */
  groupName?: string;
  /** A fixed table is not drawn moved by a drag: a copy follows the finger. Unset is movable. */
  fixed?: boolean;
  canUseDragBin?: boolean;
  /** Groups sharing one are drawn linked by a line and named once: one party at several groups. */
  linkId?: string | null;
  /** Read after the name: "Seated, 2 ready". */
  description: string;
  allergy?: boolean;
}

export interface FloorMapCopy {
  /** The tables' group name. */
  label: string;
  allergy: string;
  pan?: string;
  joinSeparator?: string;
}

export interface FloorMapTap {
  tableId: string;
}

export interface FloorMapDetails {
  tableId: string;
}

export interface FloorMapDrop {
  tableId: string;
  x: number;
  y: number;
  targetId: string | null;
}

interface SwipeRoom {
  name: string;
  tables: FloorMapTable[];
}

interface View {
  scale: number;
  x: number;
  y: number;
}

/** The last fit: its scale, and the crop's centre in grid squares. */
interface Fit {
  scale: number;
  x: number;
  y: number;
}

/** The held group's first member, drawn moved by whole squares. */
interface Drag {
  tableId: string;
  dx: number;
  dy: number;
  x: number;
  y: number;
  /** Head of the target group marked on the last drawn move. */
  targetId: string | null;
  canUseBin: boolean;
  /** The preview stays above the bin while the pointer is over it. */
  binTop: number | null;
}

/**
 * A drag's travel in squares: `x`, `y` made at earlier scales, plus the pointer's px since
 * (`fromX`, `fromY`) at `scale`. Banked when the scale changes, so a view rescaled mid-drag does
 * not rescale the travel already made.
 */
interface Travel {
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  scale: number;
  /** The last move's px since the press. */
  dx: number;
  dy: number;
}

const MAX_FIT_SCALE = 120 / NEW_TABLE_SIZE;
const MAX_ZOOM = 4;
const WHEEL_DOUBLING = 100;
const WHEEL_LINE_PX = 16;

interface Group {
  key: string;
  members: FloorMapTable[];
  box: PlanRect;
  /** Its tables' name, or its linked party's. */
  label: string;
  shortLabel?: string;
  /** False on a linked group after the first. */
  drawsName: boolean;
  fixed: boolean;
}

interface GroupCaption {
  cue: FloorMapCue | null;
  job: FloorMapJob | null;
  caption: ReturnType<typeof renderCaption> | null;
}

const DEFAULT_COPY: FloorMapCopy = { label: "Tables", allergy: "Allergy" };

const readingOrder = (groups: readonly Group[]): Group[] =>
  [...groups].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);

/**
 * How far a span from `start` to `end` moves for a view from 0 to `size`, the least distance. A span
 * that fits moves to lie within it. A wider span covering it already moves nothing; one leaving a
 * gap moves to close it: `start` to 0, or `end` to `size`.
 */
const intoView = (start: number, end: number, size: number): number => {
  if (end - start > size) return start > 0 ? -start : end < size ? size - end : 0;
  return start < 0 ? -start : end > size ? size - end : 0;
};

function groupsOf(tables: readonly FloorMapTable[], separator: string): Group[] {
  const byKey = new Map<string, FloorMapTable[]>();
  for (const table of tables) {
    const key = table.joinId === null ? `table:${table.id}` : `join:${table.joinId}`;
    const members = byKey.get(key);
    if (members) members.push(table);
    else byKey.set(key, [table]);
  }
  return [...byKey].map(([key, members]) => {
    members.sort((a, b) => inNumberOrder(a.label, b.label));
    return {
      key,
      members,
      box: bounds(members.map((m) => m.placement))!,
      label:
        members[0]!.groupName ??
        mergeLabel(
          members.map((m) => m.name ?? m.label),
          separator,
        ),
      shortLabel: shortLabelOf(members, separator),
      drawsName: true,
      fixed: members.some((m) => m.fixed === true),
    };
  });
}

function shortLabelOf(members: readonly FloorMapTable[], separator: string): string | undefined {
  const shortNames = members.map((member) =>
    member.shortName === member.label ? undefined : member.shortName,
  );
  if (shortNames.every((name) => name === undefined)) return undefined;
  return mapLabel(
    members.map((member, index) => shortNames[index] ?? member.name ?? member.label),
    separator,
  );
}

/** Names each linked party's groups once, on the first; its groups in their first labels' order. */
function linksOf(groups: readonly Group[], separator: string): Group[][] {
  const byLink = new Map<string, Group[]>();
  for (const group of groups) {
    const linkId = group.members[0]!.linkId;
    if (linkId === undefined || linkId === null) continue;
    const linked = byLink.get(linkId);
    if (linked) linked.push(group);
    else byLink.set(linkId, [group]);
  }
  const links = [...byLink.values()].filter((linked) => linked.length > 1);
  for (const linked of links) {
    linked.sort((a, b) => inNumberOrder(a.members[0]!.label, b.members[0]!.label));
    const named = linked.some((g) =>
      g.members.some((m) => m.name !== undefined || m.groupName !== undefined),
    );
    const label = named
      ? mapLabel(
          linked.map((g) => g.label),
          separator,
        )
      : mergeLabel(
          linked.flatMap((g) => g.members.map((m) => m.label)),
          separator,
        );
    for (const group of linked) {
      group.label = label;
      group.shortLabel = shortLabelOf(
        linked.flatMap((g) => g.members),
        separator,
      );
      group.drawsName = group === linked[0];
    }
  }
  return links;
}

const px = (value: number): string => `${value}px`;

/** A box's centre in host px, moved by (dx, dy) squares. */
const centreOf = (box: PlanRect, view: View, dx = 0, dy = 0): { x: number; y: number } => ({
  x: view.x + (box.x + dx + box.width / 2) * view.scale,
  y: view.y + (box.y + dy + box.height / 2) * view.scale,
});

/** A wheel's delta in px; `page` is the host's size along the delta's axis. */
const wheelPx = (delta: number, mode: number, page: number): number =>
  mode === WheelEvent.DOM_DELTA_LINE
    ? delta * WHEEL_LINE_PX
    : mode === WheelEvent.DOM_DELTA_PAGE
      ? delta * page
      : delta;

const tableOf = (target: EventTarget | null): HTMLElement | null =>
  (target as Element | null)?.closest<HTMLElement>("[part=table]") ?? null;

const idOf = (target: EventTarget | null): string | null =>
  tableOf(target)?.dataset["tableId"] ?? null;

/**
 * Draws the placed tables fitted to its box. A merge (tables sharing a `joinId`) is one button,
 * named by its own name for today, else `mergeLabel` over its tables' shown names. Its id is its
 * first member's in label order.
 */
@customElement("wt-floor-map")
export class WtFloorMap extends LitElement {
  static override styles = [
    baseStyles,
    floorMapFillStyles,
    floorRingStyles,
    captionStyles,
    compactFloor.viewportStyles,
    floorMapStyles,
  ];

  /** The placed tables only. */
  @property({ attribute: false }) tables: FloorMapTable[] = [];

  @property({ attribute: false }) placeholders: readonly PlanRect[] = [];

  @property() fitKey = "";

  @property({ type: Boolean }) compact = false;

  @property({ type: Boolean, attribute: "fit-round-captions" }) fitRoundCaptions = false;

  @property({ attribute: false }) copy: Partial<FloorMapCopy> = {};

  @property({ attribute: false }) reducedMotion?: boolean;

  /** Read on each move: off, a held table does not move, though a drag already moved is still sent on release; a long press still works. */
  @property({ attribute: false }) canDrag = true;

  @property({ attribute: false }) tableActionsDisabled = false;

  #size: { width: number; height: number } | null = null;

  @property({ attribute: false }) swipeZones: {
    previous: SwipeRoom | undefined;
    next: SwipeRoom | undefined;
  } | null = null;

  #swipeX = 0;
  #swipePreview = 0;
  #enterFrom = 0;
  #slide?: Animation;

  #view: View | null = null;

  #needsFit = true;

  #fit: Fit | null = null;

  /** A zoomed view keeps its position on resize. */
  #touched = false;

  #drag: Drag | null = null;

  /** Held until the refit after a drag's release, whose fits would otherwise change the room's
   * form under the finger. */
  #shortNameRoom = false;

  /** The inputs `#shortNameRoom` was last decided for, so a render that only pans keeps it. */
  #shortNameInputs: readonly unknown[] = [];

  #travel: Travel | null = null;

  #tablesCrop: PlanRect | null = null;

  /** The crops this drag has drawn while the view was untouched, since it started or since
   * `tables` last changed, united, so a drag back inward does not shrink the plan; null until such
   * a drag of a movable group moves. */
  #dragCrop: PlanRect | null = null;

  /** A fit to a drag’s crop needs another fit once the parent applies the drop. */
  #fittedToDrag = false;

  #refitFrame = 0;

  /** Built from `tables` when it changes: the groups in `tables`' order, in reading order, and by
   * member id. */
  #groups: Group[] = [];

  #readingOrder: Group[] = [];

  #groupOf = new Map<string, Group>();

  /** Each linked party's groups, in their first labels' order. */
  #links: Group[][] = [];

  /** The host's box, read when a pinch's first move needs it; a pointerdown clears it. */
  #pinchBox: DOMRect | null = null;

  #observer = new ResizeObserver(([entry]) => {
    const size = entry!.contentBoxSize[0]!;
    this.#size = { width: size.inlineSize, height: size.blockSize };
    this.#refreshFit();
    this.requestUpdate();
  });

  #gestures: Gestures | null = null;

  #lastTapId: string | null = null;

  #held: HTMLElement | null = null;

  /** The table last focused; the tab stop while the map draws it. */
  #focusedId: string | null = null;

  /** Set by a Shift+F10 keydown, in case the platform follows it with a contextmenu. */
  #swallowContextMenu = false;

  constructor() {
    super();
    this.addEventListener("click", this.#onClick);
    this.addEventListener("contextmenu", this.#onContextMenu);
    this.addEventListener("keydown", this.#onKeyDown);
    this.addEventListener("pointerdown", this.#onPointerDown);
    this.addEventListener("wheel", this.#onWheel);
  }

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    const root = super.createRenderRoot();
    // A listener on the host misses focus moving between two tables, by a press, a script or an
    // arrow key: both ends are inside this shadow root.
    root.addEventListener("focusin", this.#onFocusIn);
    return root;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#observer.observe(this);
    this.#gestures = new Gestures(this, {
      canDrag: (at) => this.canDrag && !this.tableActionsDisabled && idOf(at.target) !== null,
      tap: this.#onTap,
      doubleTap: this.#onDoubleTap,
      holdStart: (at) => {
        this.#held = tableOf(at.target);
        this.#held?.setAttribute("data-held", "");
        this.#travel = null;
        cancelAnimationFrame(this.#refitFrame);
      },
      longPress: (at) => {
        this.#endDrag();
        const id = idOf(at.target);
        if (id !== null) this.#send("wt-table-details", id);
      },
      holdDrag: this.#onHoldDrag,
      holdDrop: ({ x, y }) => {
        const drag = this.#drag;
        const overBin = drag?.canUseBin === true && this.#binAt(x, y) !== null;
        this.#endDrag();
        if (drag === null) return;
        if (overBin) this.#send("wt-table-bin-drop", drag.tableId);
        else this.#sendDrop(drag);
      },
      cancel: () => {
        this.#moveSwipe(0);
        this.#endDrag();
      },
      pan: (travel) => {
        if (this.#touched) this.#moveView(1, 0, 0, travel.dx, travel.dy);
        else if (!this.#still()) this.#moveSwipe(this.#swipeTravel(travel));
      },
      panEnd: this.#onPanEnd,
      pinch: ({ ratio, x, y, dx, dy }) => {
        const box = (this.#pinchBox ??= this.getBoundingClientRect());
        this.#moveView(ratio, x - box.left - dx, y - box.top - dy, dx, dy);
      },
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#observer.disconnect();
    this.#gestures!.disconnect();
    this.#gestures = null;
    this.#moveSwipe(0);
    this.#slide?.cancel();
    this.#enterFrom = 0;
    this.#endDrag();
    cancelAnimationFrame(this.#refitFrame);
  }

  readonly #onTap = (at: GesturePoint): void => {
    this.#clearHeld();
    const id = idOf(at.target);
    this.#lastTapId = id;
    if (id !== null) this.#send("wt-table-tap", id);
  };

  readonly #onDoubleTap = (at: GesturePoint): void => {
    this.#clearHeld();
    const id = idOf(at.target);
    if (id === null && this.#lastTapId === null) {
      // At once, so a pan or the wheel before the next render moves the fitted view.
      this.#fitView();
      this.requestUpdate();
      return;
    }
    if (id !== this.#lastTapId) this.#onTap(at);
  };

  #clearHeld(): void {
    this.#held?.removeAttribute("data-held");
    this.#held = null;
    if (this.#fittedToDrag) {
      // A frame later: the map's own update from the drop runs before its parent re-renders it.
      cancelAnimationFrame(this.#refitFrame);
      this.#refitFrame = requestAnimationFrame(this.#refitAfterDrag);
    }
  }

  #endDrag(): void {
    if (this.#drag?.binTop != null) this.#bin()?.removeAttribute("hot");
    this.#clearHeld();
    this.#drag = null;
    this.#dragCrop = null;
    this.requestUpdate();
  }

  readonly #refitAfterDrag = (): void => {
    if (this.#touched) return;
    this.#needsFit = true;
    this.requestUpdate();
  };

  #bin(): HTMLElement | null {
    return this.querySelector<HTMLElement>('[slot="drag-bin"]');
  }

  #binAt(x: number, y: number): DOMRect | null {
    const box = this.#bin()?.getBoundingClientRect();
    return box !== undefined && x >= box.left && x < box.right && y >= box.top && y < box.bottom
      ? box
      : null;
  }

  #previewTop(drag: Drag | null, top: number, height: number): string {
    return px(Math.min(top, (drag?.binTop ?? Infinity) - height));
  }

  readonly #onHoldDrag = (at: GesturePoint & { dx: number; dy: number }): void => {
    const { dx, dy } = at;
    const id = this.#held?.dataset["tableId"];
    const members = id === undefined ? undefined : this.#groupOf.get(id)?.members;
    const first = members?.find((m) => m.id === id);
    if (first === undefined) return;
    const squares = this.#travelled(dx, dy);
    if (squares === null || !this.canDrag || this.tableActionsDisabled) return;
    // The whole group stays on the grid, as the server holds it when the move lands.
    const { dx: movedX, dy: movedY } = groupStep(
      members!.map((m) => m.placement),
      { x: Math.round(squares.x), y: Math.round(squares.y) },
    );
    const x = first.placement.x + movedX;
    const y = first.placement.y + movedY;
    const targetId = this.#overlapTarget(members!, movedX, movedY);
    const drag = this.#drag;
    const canUseBin = first.canUseDragBin === true;
    const bin = canUseBin ? this.#binAt(at.x, at.y) : null;
    const binTop = bin === null ? null : bin.top - this.getBoundingClientRect().top;
    if ((binTop !== null) !== (drag?.binTop != null))
      this.#bin()?.toggleAttribute("hot", binTop !== null);
    if (
      drag?.tableId === first.id &&
      drag.x === x &&
      drag.y === y &&
      drag.dx === movedX &&
      drag.dy === movedY &&
      drag.targetId === targetId &&
      drag.canUseBin === canUseBin &&
      drag.binTop === binTop
    ) {
      return;
    }
    this.#drag = { tableId: first.id, dx: movedX, dy: movedY, x, y, targetId, canUseBin, binTop };
    if (!this.#touched) {
      const before = this.#crop();
      this.#dragCrop = this.#grownCrop(this.#dragCrop);
      if (!sameRect(before, this.#crop())) this.#needsFit = true;
    }
    this.requestUpdate();
  };

  /** `from`, or the tables' crop, united with the crop of the tables as the drag draws them; null
   * for a fixed group, so its drag never grows the plan. */
  #grownCrop(from: PlanRect | null): PlanRect | null {
    const drag = this.#drag!;
    const group = this.#groupOf.get(drag.tableId)!;
    if (group.fixed) return null;
    const moved = this.tables.map((t) =>
      group.members.includes(t)
        ? { ...t.placement, x: t.placement.x + drag.dx, y: t.placement.y + drag.dy }
        : t.placement,
    );
    return unionRect(from ?? this.#tablesCrop!, cropToTables(moved, this.compact ? 0 : undefined)!);
  }

  #crop(): PlanRect | null {
    return this.#dragCrop ?? this.#tablesCrop;
  }

  /** Called on every move, even one that moves nothing, or a scale change banks travel at the wrong scale.
   * Null, and nothing banked, while the scale is not above 0, as on a hidden host the map has refitted. */
  #travelled(dx: number, dy: number): { x: number; y: number } | null {
    const scale = this.#view!.scale;
    if (!(scale > 0)) return null;
    const travel = (this.#travel ??= { x: 0, y: 0, fromX: 0, fromY: 0, scale, dx: 0, dy: 0 });
    if (travel.scale !== scale) {
      travel.x += (travel.dx - travel.fromX) / travel.scale;
      travel.y += (travel.dy - travel.fromY) / travel.scale;
      travel.fromX = travel.dx;
      travel.fromY = travel.dy;
      travel.scale = scale;
    }
    travel.dx = dx;
    travel.dy = dy;
    return {
      x: travel.x + (dx - travel.fromX) / scale,
      y: travel.y + (dy - travel.fromY) / scale,
    };
  }

  #overlapTarget(members: FloorMapTable[], dx: number, dy: number): string | null {
    const moved = members.map(({ placement }) => ({
      ...placement,
      x: placement.x + dx,
      y: placement.y + dy,
    }));
    let target: string | null = null;
    let greatest = 0;
    for (const table of this.tables) {
      if (members.includes(table)) continue;
      for (const placement of moved) {
        const area = joinOverlapArea(placement, table.placement);
        if (area <= greatest) continue;
        greatest = area;
        target = this.#groupOf.get(table.id)!.members[0]!.id;
      }
    }
    return target;
  }

  #markedTarget(drag: Drag | null): Group | null {
    const targetId = drag?.targetId ?? null;
    if (targetId === null) return null;
    const group = this.#groupOf.get(targetId);
    return group?.members[0]!.id === targetId ? group : null;
  }

  /** Sends the table `data-drop-target` marks, not the one under the pointer at release: a refit
   * since the last move can make the two differ. */
  #sendDrop(drag: Drag): void {
    if (this.tableActionsDisabled) return;
    const targetId = this.#markedTarget(drag)?.members[0]!.id ?? null;
    const group = this.#groupOf.get(drag.tableId)!;
    const place = group.members[0]!.placement;
    const step =
      targetId !== null || group.fixed
        ? drag
        : nearestClearStep(
            group.members.map((table) => table.placement),
            this.tables
              .filter((table) => !group.members.includes(table))
              .map((table) => table.placement),
            drag,
          );
    if (step === null) return;
    this.dispatchEvent(
      new CustomEvent<FloorMapDrop>("wt-table-drag-end", {
        detail: {
          tableId: drag.tableId,
          x: place.x + step.dx,
          y: place.y + step.dy,
          targetId,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Scales the view by `ratio` about (mx, my), host px, then moves it by (dx, dy); the scale stays
   * between the fitted scale and MAX_ZOOM times it, and the crop's centre within the host. Does nothing while
   * the view's scale is not above 0, as on a hidden host the map has refitted, so showing it refits.
   */
  #moveView(ratio: number, mx: number, my: number, dx: number, dy: number): void {
    const view = this.#view;
    if (view === null || !(view.scale > 0)) return;
    const fit = this.#fit!;
    const scale = Math.min(fit.scale * MAX_ZOOM, view.scale * ratio);
    if (scale <= fit.scale) {
      if (this.#touched) {
        this.#fitView();
        this.requestUpdate();
      }
      return;
    }
    const change = scale / view.scale;
    const size = this.compact ? compactFloor.viewport(this) : this.#size!;
    const x = mx + dx - (mx - view.x) * change;
    const y = my + dy - (my - view.y) * change;
    const crop = this.#crop();
    const reachX = fit.x * scale;
    const reachY = fit.y * scale;
    this.#view =
      this.compact && crop
        ? compactFloor.clampView({ x, y, scale }, crop, size)
        : {
            scale,
            x: Math.min(size.width, Math.max(0, x + reachX)) - reachX,
            y: Math.min(size.height, Math.max(0, y + reachY)) - reachY,
          };
    this.#touched = true;
    this.#needsFit = false;
    this.requestUpdate();
  }

  #swipeTravel({ target, travelX, travelY }: PanTravel): number {
    if (this.#touched || tableOf(target) || Math.abs(travelX) <= Math.abs(travelY)) return 0;
    if (!(travelX < 0 ? this.swipeZones?.next : this.swipeZones?.previous)) return 0;
    return Math.max(-this.clientWidth, Math.min(this.clientWidth, travelX));
  }

  #moveSwipe(x: number, preview = -Math.sign(x)): void {
    if (preview !== this.#swipePreview) {
      this.#swipePreview = preview;
      this.requestUpdate();
    }
    if (x === this.#swipeX) return;
    this.#swipeX = x;
    const content = this.renderRoot.querySelector<HTMLElement>(".map-content")!;
    content.style.transform = x === 0 ? "" : `translateX(${x}px)`;
  }

  #renderSwipePreview(): TemplateResult | typeof nothing {
    const direction = this.#swipePreview;
    if (direction === 0) return nothing;
    const room = direction < 0 ? this.swipeZones?.previous : this.swipeZones?.next;
    if (!room) return nothing;
    return html`<div
      data-swipe-preview
      ?data-preview-previous=${direction < 0}
      inert
      aria-hidden="true"
    >
      ${
        room.tables.length === 0
          ? html`<p>${room.name}</p>`
          : html`<wt-floor-map
              .tables=${room.tables}
              .copy=${this.copy}
              .compact=${this.compact}
              .reducedMotion=${true}
              exportparts="name,name-probe,job"
            ></wt-floor-map>`
      }
    </div>`;
  }

  #still(): boolean {
    return this.reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  #slideFrom(offset: number): Animation | undefined {
    if (this.#still()) return;
    this.#slide?.cancel();
    this.#slide = this.renderRoot
      .querySelector(".map-content")
      ?.animate([{ transform: `translateX(${offset}px)` }, { transform: "none" }], {
        duration: parseFloat(getComputedStyle(this).getPropertyValue("--wt-duration-move")) || 0,
        easing: "ease-out",
      });
    return this.#slide;
  }

  readonly #onPanEnd = (travel: PanTravel): void => {
    const x = this.#swipeTravel(travel);
    const minimum = parseFloat(getComputedStyle(this).getPropertyValue("--wt-tap-min"));
    if (x !== 0 && Math.abs(x) > minimum) {
      const direction = x < 0 ? 1 : -1;
      const paged = !this.dispatchEvent(
        new CustomEvent("wt-floor-map-page", {
          detail: { direction },
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      if (paged) {
        this.#enterFrom = direction * this.clientWidth + this.#swipeX;
        this.#moveSwipe(0);
        return;
      }
    }
    const offset = this.#swipeX;
    if (offset === 0) return;
    this.#moveSwipe(0, this.#swipePreview);
    const slide = this.#slideFrom(offset);
    if (slide) slide.onfinish = () => this.#moveSwipe(0);
    else this.#moveSwipe(0);
  };

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    if (!changed.has("fitKey")) return;
    this.#moveSwipe(0);
    if (this.#enterFrom !== 0) this.#slideFrom(this.#enterFrom);
    this.#enterFrom = 0;
  }

  readonly #onWheel = (e: WheelEvent): void => {
    if (!e.ctrlKey && !this.#touched && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) return;
    e.preventDefault();
    const deltaX = wheelPx(e.deltaX, e.deltaMode, this.clientWidth);
    const deltaY = wheelPx(e.deltaY, e.deltaMode, this.clientHeight);
    if (!e.ctrlKey) {
      this.#moveView(1, 0, 0, -deltaX, -deltaY);
      return;
    }
    const box = this.getBoundingClientRect();
    this.#moveView(
      2 ** (-deltaY / WHEEL_DOUBLING),
      e.clientX - box.left,
      e.clientY - box.top,
      0,
      0,
    );
  };

  /** Enter or Space on a focused table; a pointer's own click is left to the gesture. */
  readonly #onClick = (e: MouseEvent): void => {
    const id = idOf(e.composedPath()[0]!);
    if (e.detail !== 0 || id === null) return;
    e.stopPropagation();
    this.#send("wt-table-tap", id);
  };

  readonly #onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    const swallow = this.#swallowContextMenu;
    this.#swallowContextMenu = false;
    const id = idOf(e.composedPath()[0]!);
    if (swallow || this.#gestures?.active === true || id === null) return;
    e.stopPropagation();
    this.#send("wt-table-details", id);
  };

  /** Never stopped: the till's idle logout listens for keydown at its host. */
  readonly #onKeyDown = (e: KeyboardEvent): void => {
    const id = idOf(e.composedPath()[0]!);
    const shiftF10 = e.key === "F10" && e.shiftKey;
    // A repeat left unprevented opens the browser's menu again on Linux Chromium.
    if (e.repeat && id !== null && (shiftF10 || e.key === "ContextMenu")) {
      e.preventDefault();
      return;
    }
    this.#swallowContextMenu = false;
    if (id !== null && this.#moveFocus(id, e)) {
      e.preventDefault();
      return;
    }
    if (!shiftF10 || id === null) return;
    e.preventDefault();
    this.#swallowContextMenu = true;
    this.#send("wt-table-details", id);
  };

  /** Focuses the table `key` moves to from `id`; false when `key` is not a move. */
  #moveFocus(id: string, { key, altKey, ctrlKey, metaKey }: KeyboardEvent): boolean {
    // Alt+ArrowLeft is the browser's Back, and Ctrl or Meta with Home or End its own moves.
    if (altKey || ctrlKey || metaKey) return false;
    const order = this.#readingOrder;
    const at = order.findIndex((g) => g.members[0]!.id === id);
    const last = order.length - 1;
    const to = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: last,
    }[key];
    if (to === undefined) return false;
    const target = order[Math.min(last, Math.max(0, to))]!;
    this.#panTo(target.box);
    // The map cannot scroll, so a focus left to scroll would scroll the till's tab shell instead.
    this.#buttonOf(target.members[0]!.id).focus({ preventScroll: true });
    return true;
  }

  #panTo(box: PlanRect): void {
    // A key can arrive before ResizeObserver delivers the new floor height.
    const view = this.#view!;
    const size = this.compact ? compactFloor.viewport(this) : this.#size!;
    const left = view.x + box.x * view.scale;
    const top = view.y + box.y * view.scale;
    const dx = intoView(left, left + box.width * view.scale, size.width);
    const dy = intoView(top, top + box.height * view.scale, size.height);
    if (dx !== 0 || dy !== 0) this.#moveView(1, 0, 0, dx, dy);
  }

  #buttonOf(id: string): HTMLElement {
    return this.tableOpener(id)!;
  }

  tableOpener(id: string): HTMLElement | null {
    return (
      this.shadowRoot?.querySelector<HTMLElement>(
        `[part="table"][data-table-id="${CSS.escape(id)}"]`,
      ) ?? null
    );
  }

  readonly #onFocusIn = (e: Event): void => {
    const id = idOf(e.composedPath()[0]!);
    if (id === this.#focusedId) return;
    this.#focusedId = id;
    this.requestUpdate();
  };

  /** Never stopped: the till's idle logout listens for pointerdown at its host. */
  readonly #onPointerDown = (): void => {
    this.#slide?.cancel();
    if (this.#swipeX === 0) this.#moveSwipe(0);
    this.#swallowContextMenu = false;
    this.#pinchBox = null;
  };

  #send(type: "wt-table-tap" | "wt-table-details" | "wt-table-bin-drop", tableId: string): void {
    if (this.tableActionsDisabled) return;
    this.dispatchEvent(
      new CustomEvent<FloorMapTap | FloorMapDetails>(type, {
        detail: { tableId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("tables") || changed.has("compact") || changed.has("placeholders")) {
      const placements =
        this.placeholders.length === 0
          ? this.tables.map((table) => table.placement)
          : this.placeholders.map((rect) => ({ ...rect, shape: "rect" as const, rotation: 0 }));
      const crop = cropToTables(placements, this.compact ? 0 : undefined);
      if (!this.#touched && !sameRect(crop, this.#tablesCrop)) this.#needsFit = true;
      this.#tablesCrop = crop;
    }
    const priorCopy = changed.get("copy") as Partial<FloorMapCopy> | undefined;
    if (
      changed.has("tables") ||
      (changed.has("copy") && priorCopy?.joinSeparator !== this.copy.joinSeparator)
    ) {
      const separator = this.copy.joinSeparator ?? MAP_SEPARATOR;
      this.#groups = groupsOf(this.tables, separator);
      this.#links = linksOf(this.#groups, separator);
      this.#readingOrder = readingOrder(this.#groups);
      this.#groupOf = new Map(this.#groups.flatMap((g) => g.members.map((m) => [m.id, g])));
      if (this.#held !== null && !this.#groupOf.has(this.#held.dataset["tableId"]!))
        this.#endDrag();
      else if (this.#drag !== null && !this.#touched) {
        const before = this.#crop();
        this.#dragCrop = this.#grownCrop(null);
        if (!sameRect(before, this.#crop())) this.#needsFit = true;
      }
    }
    if (changed.has("swipeZones")) {
      const wasPaging = this.hasAttribute("data-room-paging");
      const paging = Boolean(this.swipeZones?.previous || this.swipeZones?.next);
      if (wasPaging !== paging) {
        this.toggleAttribute("data-room-paging", paging);
        this.#refreshFit();
      }
    }
    if (changed.has("fitKey") || changed.has("compact")) this.#needsFit = true;
    if (this.#needsFit) this.#fitView();
  }

  #refreshFit(): void {
    const crop = this.#crop();
    if (!this.#touched) this.#needsFit = true;
    else if (crop && this.#fit && this.#size) {
      this.#fit.scale = this.#fitScale(crop, this.#size);
      if (this.#view!.scale <= this.#fit.scale) this.#needsFit = true;
    }
  }

  #fitScale(crop: PlanRect, { width, height }: { width: number; height: number }): number {
    const styles = getComputedStyle(this);
    const inset = this.compact ? compactFloor.inset(styles) : 0;
    const pageGap = parseFloat(styles.getPropertyValue("--wt-floor-map-page-gap"));
    const pageInset = pageGap
      ? pageGap +
        parseFloat(styles.getPropertyValue("--wt-space-2")) +
        parseFloat(styles.getPropertyValue("--wt-space-4"))
      : 0;
    const sideInset = Math.max(inset, pageInset);
    return Math.max(
      0,
      Math.min(
        MAX_FIT_SCALE,
        fitScale(crop, {
          width: width - 2 * sideInset,
          height: height - 2 * inset,
        }),
      ),
    );
  }

  #fitView(): void {
    if (this.#size === null) return;
    const crop = this.#crop();
    this.#touched = false;
    this.#fittedToDrag = this.#dragCrop !== null;
    if (crop === null) {
      this.#fit = this.#view = null;
      return;
    }
    const { width, height } = this.#size;
    const scale = this.#fitScale(crop, this.#size);
    this.#fit = { scale, x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 };
    this.#view = {
      scale,
      x: width / 2 - this.#fit.x * scale,
      y: height / 2 - this.#fit.y * scale,
    };
    this.#needsFit = false;
  }

  protected override render(): TemplateResult {
    const view = this.#view;
    const crop = this.#crop();
    // A view is only set after the map has been measured.
    const size = this.#size;
    const overflows =
      this.compact &&
      crop !== null &&
      view !== null &&
      (crop.width * view.scale > size!.width || crop.height * view.scale > size!.height);
    if (this.placeholders.length > 0) return renderFloorPlaceholders(this.placeholders, view);
    const still = this.#still();
    return html`<span class="name-probe" part="name-probe" aria-hidden="true"></span>
      <span class="job-probe" aria-hidden="true"></span>
      <div class="map-content">
        <div class="plan" role="group" aria-label=${{ ...DEFAULT_COPY, ...this.copy }.label}>
          ${view === null ? nothing : this.#renderGroups(view, still)}
        </div>
        ${this.#renderSwipePreview()}
        <div class="drag-bin" ?hidden=${this.#drag?.canUseBin !== true}>
          <slot name="drag-bin"></slot>
        </div>
        ${overflows && this.copy.pan ? html`<span class="pan-hint" aria-hidden="true">${this.copy.pan}</span>` : nothing}
        ${!this.#touched && this.swipeZones?.previous ? html`<wt-icon part="page-hint" data-page-previous name="chevron-left" aria-hidden="true"></wt-icon>` : nothing}
        ${!this.#touched && this.swipeZones?.next ? html`<wt-icon part="page-hint" data-page-next name="chevron-right" aria-hidden="true"></wt-icon>` : nothing}
      </div>`;
  }

  // Enlarging a tightly spaced row could route a tap to the neighbouring stool.
  #compactStoolTargets(view: View): Map<Group, PlanRect> | undefined {
    const stools = this.#readingOrder;
    const row = stools[0]?.box.y;
    if (
      row === undefined ||
      !stools.every(
        ({ fixed, members, box }) =>
          fixed && members.length === 1 && members[0]!.placement.shape === "round" && box.y === row,
      )
    )
      return;

    const size = this.#size!;
    const styles = getComputedStyle(this);
    const tap = parseFloat(styles.getPropertyValue("--floor-map-tap-size"));
    const edge = parseFloat(styles.getPropertyValue("--wt-space-2"));
    const minimum = tap + edge * 2;
    if (!(view.scale > 0 && size.height >= minimum && size.width >= minimum)) return;

    const place = (centre: number, span: number): number => {
      const start = centre - tap / 2;
      return this.#touched ? start : Math.min(span - tap - edge, Math.max(edge, start));
    };
    const targets = new Map<Group, PlanRect>();
    let right = -Infinity;
    for (const stool of stools) {
      const { box } = stool;
      if (Math.max(box.width, box.height) * view.scale >= tap) return;
      const centre = centreOf(box, view);
      const x = place(centre.x, size.width);
      if (x < right) return;
      targets.set(stool, {
        x: (x - view.x) / view.scale,
        y: (place(centre.y, size.height) - view.y) / view.scale,
        width: tap / view.scale,
        height: tap / view.scale,
      });
      right = x + tap;
    }
    return targets;
  }

  #renderGroups(view: View, still: boolean): TemplateResult {
    const targets = this.#compactStoolTargets(view);
    const tabStop =
      (this.#focusedId === null ? undefined : this.#groupOf.get(this.#focusedId)) ??
      this.#readingOrder[0];
    const metrics = captionMetrics(this.renderRoot);
    // One form per room (owner, 2026-12-09), decided without job lines, cues or rings: once any
    // table needs its short name, every table with a narrower short name shows it.
    const inputs = [
      this.#groups,
      view.scale,
      metrics,
      this.fitRoundCaptions,
      // Every stool's target is the same square.
      targets?.values().next().value?.width,
    ];
    if (
      // Fitted to a drag and untouched: the view still waits for `#refitAfterDrag`.
      (!this.#fittedToDrag || this.#touched) &&
      inputs.some((input, i) => input !== this.#shortNameInputs[i])
    ) {
      this.#shortNameInputs = inputs;
      this.#shortNameRoom = this.#groups.some((g) => {
        const { caption } = this.#captionOf(g, view, targets?.get(g), metrics, false, true);
        return caption !== null && caption.name !== g.label;
      });
    }
    return html`${this.#links.map((linked) => this.#renderLink(linked, view, targets))}${repeat(
      this.#groups,
      (g) => g.key,
      (g) => {
        const target = targets?.get(g);
        const caption = this.#captionOf(g, view, target, metrics, this.#shortNameRoom);
        return this.#renderGroup(g, view, still, g === tabStop, target, caption);
      },
    )}${this.#renderFixedDrag(view, targets)}`;
  }

  /** `bare` leaves out the group's cue and ring. */
  #captionOf(
    group: Group,
    view: View,
    target: PlanRect | undefined,
    metrics: CaptionMetrics | undefined,
    preferShortLabel: boolean,
    bare = false,
  ): GroupCaption {
    const { members } = group;
    const box = target ?? group.box;
    const [first] = members as [FloorMapTable, ...FloorMapTable[]];
    const merged = members.length > 1;
    const drawn = merged ? box : first.placement;
    const named = group.drawsName && showsName(target ?? drawn, view.scale);
    const cue = !bare && named && showsCue(drawn, view.scale) ? first.cue : null;
    const job = first.job ?? null;
    const caption = named
      ? renderCaption({
          label: group.label,
          shortLabel: group.shortLabel,
          preferShortLabel,
          cue,
          job,
          metrics,
          width: box.width * view.scale,
          height: box.height * view.scale,
          round: this.fitRoundCaptions && !merged && first.placement.shape === "round",
          allergy: members.some((member) => member.allergy),
          outlined: !bare && members.some((member) => member.outline !== null),
          fill: merged ? first.fill : undefined,
        })
      : null;
    return { cue, job, caption };
  }

  #renderGroup(
    group: Group,
    view: View,
    still: boolean,
    tabStop: boolean,
    target: PlanRect | undefined,
    { cue, job, caption }: GroupCaption,
  ): TemplateResult {
    const { members, label } = group;
    const box = target ?? group.box;
    const [first] = members as [FloorMapTable, ...FloorMapTable[]];
    const merged = members.length > 1;
    const drag = this.#drag?.tableId === first.id && !group.fixed ? this.#drag : null;
    const dropTarget = this.#drag?.binTop != null ? null : this.#markedTarget(this.#drag);
    const allergy = members.some((member) => member.allergy);
    const spokenName =
      caption !== null && caption.name !== label ? `${label} (${caption.name})` : label;
    return html`<button
      type="button"
      part="table"
      data-table-id=${first.id}
      data-fill=${first.fill}
      ?data-merge=${merged}
      ?data-drop-target=${dropTarget === group}
      ?data-moving=${drag !== null}
      tabindex=${tabStop ? 0 : -1}
      aria-disabled=${this.tableActionsDisabled ? "true" : nothing}
      aria-label=${[
        spokenName,
        ...(job !== null
          ? [job.text, ...(job.time === undefined ? [] : [job.time])]
          : cue === null || cue.text === ""
            ? []
            : [cue.text]),
        first.description,
        ...(allergy ? [this.copy.allergy ?? DEFAULT_COPY.allergy] : []),
      ].join(", ")}
      style=${styleMap({
        left: px(view.x + (box.x + (drag?.dx ?? 0)) * view.scale),
        top: this.#previewTop(
          drag,
          view.y + (box.y + (drag?.dy ?? 0)) * view.scale,
          box.height * view.scale,
        ),
        width: px(box.width * view.scale),
        height: px(box.height * view.scale),
      })}
    >
      ${members.map((m) => this.#renderShape(m, box, view.scale, still, target))}
      ${allergy ? html`<span part="allergy" aria-hidden="true">!</span>` : nothing}
      ${drag !== null && dropTarget !== null ? nothing : (caption?.content ?? nothing)}
    </button>`;
  }

  #renderLink(
    linked: readonly Group[],
    view: View,
    targets: Map<Group, PlanRect> | undefined,
  ): TemplateResult {
    const drag = this.#drag;
    const centres = linked.map((g) =>
      drag?.tableId === g.members[0]!.id && !g.fixed
        ? centreOf(g.box, view, drag.dx, drag.dy)
        : centreOf(targets?.get(g) ?? g.box, view),
    );
    // `svg`, not `html`: a separate `html` fragment makes an HTML-namespace <line> that draws nothing.
    return html`<svg part="links" aria-hidden="true">
      ${centres
        .slice(1)
        .map(
          (to, i) =>
            svg`<line x1=${centres[i]!.x} y1=${centres[i]!.y} x2=${to.x} y2=${to.y}></line>`,
        )}
    </svg>`;
  }

  /** A fixed group's copy where the drag would put it, and a line to the table marked as the drop
   * target. */
  #renderFixedDrag(
    view: View,
    targets: Map<Group, PlanRect> | undefined,
  ): TemplateResult | typeof nothing {
    const drag = this.#drag;
    const group = drag === null ? undefined : this.#groupOf.get(drag.tableId);
    if (!group?.fixed) return nothing;
    const enlarged = targets?.get(group);
    const box = enlarged ?? group.box;
    const target = drag?.binTop != null ? null : this.#markedTarget(drag);
    const from = centreOf(box, view);
    const to = target === null ? null : centreOf(targets?.get(target) ?? target.box, view);
    return html`<span
        part="ghost"
        aria-hidden="true"
        style=${styleMap({
          left: px(view.x + (box.x + drag!.dx) * view.scale),
          top: this.#previewTop(
            drag,
            view.y + (box.y + drag!.dy) * view.scale,
            box.height * view.scale,
          ),
          width: px(box.width * view.scale),
          height: px(box.height * view.scale),
        })}
        >${group.members.map((m) => this.#renderShape(m, box, view.scale, null, enlarged))}</span
      >${
        to === null
          ? nothing
          : html`<svg part="drag-link" aria-hidden="true">
              <line x1=${from.x} y1=${from.y} x2=${to.x} y2=${to.y}></line>
            </svg>`
      }`;
  }

  /** `still` null draws the fill alone, as a fixed drag's copy does. */
  #renderShape(
    table: FloorMapTable,
    box: PlanRect,
    scale: number,
    still: boolean | null,
    target?: PlanRect,
  ): TemplateResult {
    const p = { ...table.placement, ...target };
    const outline = still === null ? null : table.outline;
    return html`<span
      part="shape"
      data-fill=${table.fill}
      data-outline=${outline ?? nothing}
      data-shape=${p.shape}
      style=${styleMap({
        left: px((p.x - box.x) * scale),
        top: px((p.y - box.y) * scale),
        width: px(p.width * scale),
        height: px(p.height * scale),
        transform: `rotate(${p.rotation}deg)`,
      })}
      >${
        outline === "overdue" || outline === "waiting"
          ? renderFloorRing(outline, false, { onFill: true })
          : nothing
      }${still === null ? nothing : renderFloorPulse(table.pulse, !still, { steadyForgotten: true })}</span
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-floor-map": WtFloorMap;
  }
}

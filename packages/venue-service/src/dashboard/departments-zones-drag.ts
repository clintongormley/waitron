import { capturePointer, releasePointer, DRAG_THRESHOLD_PX } from "@waitron/dashboard-kit";
import {
  createDragCopy,
  fitDragRowPaint,
  placeDragCopyBelowPointer,
} from "@waitron/ui/src/components/wt-drag-copy.js";
import { DragEdgeScroll } from "@waitron/ui/src/drag-edge-scroll.js";
import type { VenueServiceView } from "./client.js";
type Point = { x: number; y: number };
export type ZonePlacement = { departmentId: string; beforeZoneId: string | null };
type Position = ZonePlacement & {
  row: HTMLElement;
  edge: "before" | "after";
  index: number;
  total: number;
};
const rowKey = (row: HTMLElement) => row.dataset.rowKey!;
type Drag = {
  zoneId: string;
  model: VenueServiceView;
  grip: HTMLElement;
  row: HTMLElement;
  pointerId?: number;
  start: Point;
  point: Point;
  lifted: boolean;
  target: number;
  home: number;
  positions: Position[];
  copy?: HTMLElement;
};
export class DepartmentsZonesDrag {
  private drag?: Drag;
  private readonly scroll = new DragEdgeScroll();
  private dropSpace?: { position: Position; row: HTMLTableRowElement };
  private clickDetach?: () => void;
  constructor(
    private readonly root: () => ShadowRoot | undefined,
    private readonly copyRoot: () => ShadowRoot,
    private readonly model: () => VenueServiceView | undefined,
    private readonly move: (zoneId: string, placement: ZonePlacement, keyboard: boolean) => void,
    private readonly announce: (
      zone: string,
      department: string,
      index: number,
      total: number,
    ) => void,
  ) {}
  start(event: PointerEvent, zoneId: string) {
    if (event.button !== 0 || (event.pointerType === "mouse" && event.ctrlKey) || this.drag) return;
    const grip = event.currentTarget as HTMLElement;
    const point = { x: event.clientX, y: event.clientY };
    if (!this.begin(grip, zoneId, point, event.pointerId)) return;
    event.preventDefault();
    event.stopPropagation();
    capturePointer(grip, event.pointerId);
    document.addEventListener("pointermove", this.pointerMove, true);
    document.addEventListener("pointerup", this.pointerUp, true);
    document.addEventListener("pointercancel", this.pointerCancel, true);
  }
  key(event: KeyboardEvent, zoneId: string) {
    const active = this.drag;
    const grip = event.currentTarget as HTMLElement;
    if (!active && (event.key === " " || event.key === "Enter")) {
      const box = grip.getBoundingClientRect();
      if (!this.begin(grip, zoneId, { x: box.left, y: box.top })) return;
      event.preventDefault();
      event.stopPropagation();
      this.lift();
      grip.setAttribute("aria-pressed", "true");
      return;
    }
    if (!active || active.pointerId !== undefined || active.zoneId !== zoneId) return;
    if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter" || event.key === " ") {
      this.finish();
      return;
    }
    const index = active.target + (event.key === "ArrowDown" ? 1 : -1);
    const position = active.positions[index];
    if (!position) return;
    active.target = index;
    position.row.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.mark();
    this.speak(position, active);
  }
  private begin(grip: HTMLElement, zoneId: string, point: Point, pointerId?: number) {
    const model = this.model();
    const zone = model?.zones.find((entry) => entry.id === zoneId && entry.active !== false);
    const row = grip.closest<HTMLElement>("tr");
    if (!zone || !row || !model) return false;
    const rows = this.rows();
    const after = rows[rows.indexOf(row) + 1]?.dataset.rowKey;
    const beforeZoneId = after?.startsWith("zone:") ? after.slice("zone:".length) : null;
    const positions = this.positions(rows, row);
    const home = positions.findIndex(
      (position) =>
        position.departmentId === zone.departmentId && position.beforeZoneId === beforeZoneId,
    );
    if (home < 0) return false;
    this.drag = {
      zoneId,
      model,
      grip,
      row,
      pointerId,
      start: point,
      point,
      lifted: false,
      target: home,
      home,
      positions,
    };
    document.addEventListener("keydown", this.escape, true);
    return true;
  }
  private rows() {
    return [...(this.root()?.querySelectorAll<HTMLElement>("tbody > tr[data-row-key]") ?? [])];
  }
  private positions(rows: HTMLElement[], source: HTMLElement): Position[] {
    const groups = new Map<HTMLElement, HTMLElement[]>();
    let peers: HTMLElement[] | undefined;
    for (const row of rows) {
      if (rowKey(row).startsWith("department:")) {
        peers = [];
        groups.set(row, peers);
      } else if (row !== source) {
        peers?.push(row);
      }
    }
    return [...groups].flatMap(([heading, peers]) => {
      const departmentId = rowKey(heading).slice("department:".length);
      const total = peers.length + 1;
      return [
        ...peers.map((row, index): Position => ({
          departmentId,
          beforeZoneId: rowKey(row).slice("zone:".length),
          row,
          edge: "before",
          index: index + 1,
          total,
        })),
        {
          departmentId,
          beforeZoneId: null,
          row: peers.at(-1) ?? heading,
          edge: "after" as const,
          index: total,
          total,
        },
      ];
    });
  }
  private speak(position: Position, drag: Drag) {
    const zone = drag.model.zones.find((entry) => entry.id === drag.zoneId)!;
    const department = drag.model.departments.find((entry) => entry.id === position.departmentId)!;
    this.announce(zone.name, department.name, position.index, position.total);
  }
  reconcile() {
    if (this.drag && this.model() !== this.drag.model) {
      if (this.drag.lifted && this.drag.pointerId !== undefined)
        this.blockClick(this.drag.pointerId);
      this.cancel();
    }
  }
  dispose() {
    this.cancel();
    this.clickDetach?.();
    this.clickDetach = undefined;
  }
  private readonly pointerMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.point = { x: event.clientX, y: event.clientY };
    if (
      !drag.lifted &&
      Math.hypot(drag.point.x - drag.start.x, drag.point.y - drag.start.y) >= DRAG_THRESHOLD_PX
    )
      this.lift();
    if (!drag.lifted) return;
    event.preventDefault();
    event.stopPropagation();
    this.track();
    this.scroll.update(drag.point);
  };
  private readonly pointerUp = (event: PointerEvent) => {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    this.drag.point = { x: event.clientX, y: event.clientY };
    if (this.drag.lifted) {
      event.preventDefault();
      event.stopPropagation();
      this.track();
      this.blockClick();
    }
    this.finish();
  };
  private readonly pointerCancel = (event: PointerEvent) => {
    if (this.drag?.pointerId === event.pointerId) this.cancel();
  };
  private readonly escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.drag) {
      event.preventDefault();
      event.stopPropagation();
      if (this.drag.pointerId === undefined)
        this.speak(this.drag.positions[this.drag.home]!, this.drag);
      else if (this.drag.lifted) this.blockClick(this.drag.pointerId);
      this.cancel();
    }
  };
  private lift() {
    const drag = this.drag,
      root = this.root();
    if (!drag || !root) return;
    drag.lifted = true;
    fitDragRowPaint(drag.row);
    drag.row.part.add("dragging");
    for (const cell of drag.row.querySelectorAll(":scope > td")) {
      if (drag.pointerId !== undefined || !cell.contains(drag.grip)) cell.part.add("dragging-cell");
    }
    if (drag.pointerId === undefined) {
      drag.grip.part.add("keyboard-drag-grip");
      return;
    }
    drag.row.setAttribute("aria-disabled", "true");
    const zone = drag.model.zones.find((entry) => entry.id === drag.zoneId)!;
    drag.copy = createDragCopy(this.copyRoot(), zone.name);
    const name = drag.row.querySelector('[part~="item-name"]')!;
    drag.copy.style.fontWeight = getComputedStyle(name).fontWeight;
    this.scroll.start(drag.grip, drag.point, () => this.track());
  }
  private position() {
    const drag = this.drag;
    if (!drag?.copy) return;
    const visibleLeft = fitDragRowPaint(drag.row);
    const name = drag.grip.closest("td")!;
    placeDragCopyBelowPointer(
      drag.copy,
      drag.point.y,
      visibleLeft,
      Math.max(0, name.getBoundingClientRect().right - visibleLeft),
    );
  }
  private track() {
    const drag = this.drag;
    if (!drag || !drag.lifted) return;
    if (this.model() !== drag.model) {
      this.cancel();
      return;
    }
    const space = this.dropSpace?.row.getBoundingClientRect();
    if (
      space &&
      drag.point.x >= space.left &&
      drag.point.x <= space.right &&
      drag.point.y >= space.top &&
      drag.point.y < space.bottom
    ) {
      this.position();
      return;
    }
    drag.target = -1;
    for (const row of this.rows()) {
      const box = row.getBoundingClientRect();
      if (
        drag.point.x < box.left ||
        drag.point.x > box.right ||
        drag.point.y < box.top ||
        drag.point.y >= box.bottom
      )
        continue;
      if (row === drag.row) {
        drag.target = drag.home;
      } else if (rowKey(row).startsWith("department:")) {
        drag.target = drag.positions.findIndex(
          (position) => position.departmentId === rowKey(row).slice("department:".length),
        );
      } else {
        const before = drag.positions.findIndex(
          (position) => position.row === row && position.edge === "before",
        );
        if (before >= 0) drag.target = before + Number(drag.point.y >= box.top + box.height / 2);
      }
      break;
    }
    this.mark();
  }
  private mark() {
    const drag = this.drag;
    if (!drag) return;
    const position = drag.target === drag.home ? undefined : drag.positions[drag.target];
    if (position !== this.dropSpace?.position) {
      this.clearMark();
      if (position) {
        const row = document.createElement("tr");
        row.setAttribute("aria-hidden", "true");
        const cell = row.insertCell();
        cell.colSpan = position.row.children.length;
        cell.part.add("zone-drop-space");
        const line = document.createElement("div");
        line.part.add("zone-drop-line");
        cell.append(line);
        const height = drag.row.getBoundingClientRect().height;
        row.style.height = `calc(${height}px + var(--wt-field-line-width-active))`;
        if (position.edge === "before") position.row.before(row);
        else position.row.after(row);
        this.dropSpace = { position, row };
      }
    }
    this.position();
  }
  private clearMark() {
    this.dropSpace?.row.remove();
    this.dropSpace = undefined;
  }
  private blockClick(pointerId?: number) {
    this.clickDetach?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const detach = () => {
      clearTimeout(timer);
      document.removeEventListener("click", block, true);
      document.removeEventListener("pointerup", released, true);
      this.clickDetach = undefined;
    };
    const block = (event: MouseEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      detach();
    };
    const released = (event: PointerEvent) => {
      if (event.pointerId === pointerId) {
        document.removeEventListener("pointerup", released, true);
        timer = setTimeout(detach, 0);
      }
    };
    this.clickDetach = detach;
    document.addEventListener("click", block, true);
    if (pointerId === undefined) timer = setTimeout(detach, 0);
    else document.addEventListener("pointerup", released, true);
  }
  private finish() {
    const drag = this.drag;
    const target =
      drag?.lifted && drag.target !== drag.home && this.model() === drag.model
        ? drag.positions[drag.target]
        : undefined;
    this.cancel();
    if (drag && target) {
      this.move(
        drag.zoneId,
        { departmentId: target.departmentId, beforeZoneId: target.beforeZoneId },
        drag.pointerId === undefined,
      );
      if (drag.grip.isConnected) drag.grip.focus({ preventScroll: true });
    }
  }
  cancel() {
    const drag = this.drag;
    this.drag = undefined;
    this.scroll.stop();
    this.clearMark();
    drag?.row.style.removeProperty("--drag-row-left");
    drag?.row.style.removeProperty("--drag-row-right");
    drag?.row.part.remove("dragging");
    drag?.row.removeAttribute("aria-disabled");
    for (const cell of drag?.row.querySelectorAll(":scope > td") ?? [])
      cell.part.remove("dragging-cell");
    drag?.grip.part.remove("keyboard-drag-grip");
    drag?.grip.removeAttribute("aria-pressed");
    drag?.copy?.remove();
    if (drag?.pointerId !== undefined) releasePointer(drag.grip, drag.pointerId);
    document.removeEventListener("pointermove", this.pointerMove, true);
    document.removeEventListener("pointerup", this.pointerUp, true);
    document.removeEventListener("pointercancel", this.pointerCancel, true);
    document.removeEventListener("keydown", this.escape, true);
  }
}

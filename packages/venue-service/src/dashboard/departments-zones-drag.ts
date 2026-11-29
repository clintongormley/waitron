import { capturePointer, releasePointer, DRAG_THRESHOLD_PX } from "@waitron/dashboard-kit";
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
  offsetY: number;
  lifted: boolean;
  target: number;
  home: number;
  positions: Position[];
  ghost?: HTMLElement;
};
export class DepartmentsZonesDrag {
  private drag?: Drag;
  private readonly scroll = new DragEdgeScroll();
  private marker?: HTMLElement;
  private readonly landings = new Set<{ ghost: HTMLElement; animation: Animation }>();
  private clickDetach?: () => void;
  constructor(
    private readonly root: () => ShadowRoot | undefined,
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
      offsetY: point.y - row.getBoundingClientRect().top,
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
    for (const landing of this.landings) {
      landing.animation.cancel();
      landing.ghost.remove();
    }
    this.landings.clear();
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
    drag.row.part.add("dragging");
    drag.row.setAttribute("aria-disabled", "true");
    const ghost = document.createElement("div"),
      table = document.createElement("table"),
      body = document.createElement("tbody");
    const clone = drag.row.cloneNode(true) as HTMLElement;
    clone.removeAttribute("data-row-key");
    clone.removeAttribute("aria-disabled");
    clone.part.remove("dragging");
    for (const control of clone.querySelectorAll("[data-test]"))
      control.removeAttribute("data-test");
    for (const [index, cell] of [...clone.querySelectorAll<HTMLElement>(":scope > td")].entries())
      cell.style.width = `${drag.row.children[index]!.getBoundingClientRect().width}px`;
    body.append(clone);
    table.append(body);
    ghost.append(table);
    ghost.dataset.test = "lifted-zone-row";
    ghost.className = "zone-row-lift";
    ghost.part.add("zone-row-lift");
    Object.assign(ghost.style, {
      position: "fixed",
      overflow: "hidden",
      pointerEvents: "none",
      zIndex: "3",
    });
    ghost.setAttribute("aria-hidden", "true");
    table.style.width = `${drag.row.getBoundingClientRect().width}px`;
    root.append(ghost);
    drag.ghost = ghost;
    this.position();
    const scroller = root.querySelector<HTMLElement>(".scroll");
    ghost.scrollLeft = scroller?.scrollLeft ?? 0;
    if (drag.pointerId !== undefined) this.scroll.start(drag.grip, drag.point, () => this.track());
  }
  private position() {
    const drag = this.drag,
      root = this.root();
    if (!drag?.ghost || !root) return;
    const bounds = root.host.getBoundingClientRect();
    const top = Math.max(bounds.top, 0),
      bottom = Math.min(bounds.bottom, innerHeight);
    const y = Math.max(
      top,
      Math.min(drag.point.y - drag.offsetY, bottom - drag.row.getBoundingClientRect().height),
    );
    Object.assign(drag.ghost.style, {
      left: `${bounds.left}px`,
      top: `${y}px`,
      width: `${bounds.width}px`,
    });
  }
  private track() {
    const drag = this.drag;
    if (!drag || !drag.lifted) return;
    if (this.model() !== drag.model) {
      this.cancel();
      return;
    }
    this.position();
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
    const root = this.root();
    if (!position || !root) {
      this.clearMark();
      return;
    }
    const row = position.row.getBoundingClientRect();
    const bounds = root.host.getBoundingClientRect();
    const top = position.edge === "before" ? row.top : row.bottom;
    if (top < bounds.top || top > bounds.bottom) {
      this.clearMark();
      return;
    }
    if (!this.marker) {
      this.marker = document.createElement("div");
      this.marker.part.add("zone-drop-line");
      this.marker.setAttribute("aria-hidden", "true");
      root.append(this.marker);
    }
    Object.assign(this.marker.style, {
      top: `${top}px`,
      left: `${bounds.left}px`,
      width: `${bounds.width}px`,
    });
  }
  private clearMark() {
    this.marker?.remove();
    this.marker = undefined;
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
    const ghost = drag?.ghost;
    const targetBox = target?.row.getBoundingClientRect();
    if (ghost && targetBox && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const rawDuration = getComputedStyle(this.root()!.host)
        .getPropertyValue("--wt-duration-move")
        .trim();
      const duration = parseFloat(rawDuration) * (rawDuration.endsWith("ms") ? 1 : 1000);
      const dropY = target!.edge === "before" ? targetBox.top : targetBox.bottom;
      const shift = dropY - ghost.getBoundingClientRect().top;
      drag!.ghost = undefined;
      const animation = ghost.animate(
        [{ transform: "translateY(0px)" }, { transform: `translateY(${shift}px)` }],
        { duration: Number.isFinite(duration) ? duration : 0, easing: "ease" },
      );
      const landing = { ghost, animation };
      this.landings.add(landing);
      void animation.finished
        .catch(() => {})
        .then(() => {
          ghost.remove();
          this.landings.delete(landing);
        });
    }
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
    drag?.row.part.remove("dragging");
    drag?.row.removeAttribute("aria-disabled");
    drag?.grip.removeAttribute("aria-pressed");
    drag?.ghost?.remove();
    if (drag?.pointerId !== undefined) releasePointer(drag.grip, drag.pointerId);
    document.removeEventListener("pointermove", this.pointerMove, true);
    document.removeEventListener("pointerup", this.pointerUp, true);
    document.removeEventListener("pointercancel", this.pointerCancel, true);
    document.removeEventListener("keydown", this.escape, true);
  }
}

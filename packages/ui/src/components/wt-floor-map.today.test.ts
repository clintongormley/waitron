import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, mountInShadowRoot } from "../test-helpers.js";
import { applyTokens } from "../tokens/index.js";
import type { PlanPlacement } from "../floor-plan-geometry.js";
import type { FloorMapDrop, FloorMapTable, FloorMapTap, WtFloorMap } from "./wt-floor-map.js";
import "./wt-floor-map.js";

const t = (id: string, label: string, placement: Partial<PlanPlacement> = {}): FloorMapTable => ({
  id,
  label,
  placement: { x: 0, y: 0, width: 8, height: 4, shape: "rect", rotation: 0, ...placement },
  fill: "free",
  outline: null,
  pulse: null,
  cue: null,
  joinId: null,
  description: "Free",
});

// Alone, fitted in 600 × 300 at left 150, top 75, 300 × 150, 37.5 px a square.
const t1 = t("t1", "T1", { x: 10, y: 5 });
const fixedT1: FloorMapTable = { ...t1, fixed: true };
// Beside t1 the crop is 16 × 8 squares, still 37.5 px a square: t2 at left 75, t1 at left 225, top
// 75; t2's centre (150, 150), t1's (375, 150).
const t2 = t("t2", "T2", { x: 6, y: 5, width: 4, height: 4 });

let drops: FloorMapDrop[];
const onDrop = (e: Event) => drops.push((e as CustomEvent<FloorMapDrop>).detail);

beforeEach(() => {
  drops = [];
  document.addEventListener("wt-table-drag-end", onDrop);
});

afterEach(() => {
  document.removeEventListener("wt-table-drag-end", onDrop);
  vi.useRealTimers();
  cleanup();
});

async function map(tables: FloorMapTable[], width = 600, height = 300): Promise<WtFloorMap> {
  const el = (await mountInShadowRoot(
    `<wt-floor-map style="width: ${width}px; height: ${height}px"></wt-floor-map>`,
  )) as WtFloorMap;
  applyTokens((el.getRootNode() as ShadowRoot).host as HTMLElement);
  el.style.setProperty("--floor-map-tap-size", "var(--wt-tap-min)");
  el.tables = tables;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  return el;
}

async function zoomedDragMap(tables: FloorMapTable[]): Promise<WtFloorMap> {
  const el = await map(tables);
  const { left, top } = el.getBoundingClientRect();
  el.dispatchEvent(
    new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -100 * Math.log2(2.5),
      clientX: left + 300,
      clientY: top + 150,
      bubbles: true,
      cancelable: true,
    }),
  );
  await el.updateComplete;
  return el;
}

const part = (el: WtFloorMap, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[part="${name}"]`);

const button = (el: WtFloorMap, id: string) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`[part="table"][data-table-id="${id}"]`)!;

/** `--wt-color-primary` as the map's shadow root computes it. */
function primaryOf(el: WtFloorMap): string {
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-primary)";
  el.shadowRoot!.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

const targets = (el: WtFloorMap) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-drop-target]")].map(
    (b) => b.dataset["tableId"],
  );

async function boxIn(el: WtFloorMap, inner: Element) {
  await el.updateComplete;
  const outer = el.getBoundingClientRect();
  const box = inner.getBoundingClientRect();
  return {
    left: box.left - outer.left,
    top: box.top - outer.top,
    width: box.width,
    height: box.height,
  };
}

function at(el: WtFloorMap, x: number, y: number): { clientX: number; clientY: number } {
  const box = el.getBoundingClientRect();
  return { clientX: box.left + x, clientY: box.top + y };
}

function pointer(target: EventTarget, type: string, client: object, pointerId = 1): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    pointerId,
    pointerType: "touch",
    button: 0,
    ...client,
  });
  target.dispatchEvent(event);
  return event;
}

function down(el: WtFloorMap, x: number, y: number, pointerId = 1): PointerEvent {
  const client = at(el, x, y);
  const target = el.shadowRoot!.elementFromPoint(client.clientX, client.clientY) ?? el;
  return pointer(target, "pointerdown", client, pointerId);
}

const move = (el: WtFloorMap, x: number, y: number) => pointer(window, "pointermove", at(el, x, y));
const up = (el: WtFloorMap, x: number, y: number) => pointer(window, "pointerup", at(el, x, y));

function hold(el: WtFloorMap, x: number, y: number): void {
  down(el, x, y);
  vi.advanceTimersByTime(500);
}

function addBin(el: WtFloorMap) {
  const bin = document.createElement("div");
  bin.slot = "drag-bin";
  bin.style.height = "48px";
  bin.style.width = "120px";
  bin.style.marginLeft = "90px";
  bin.style.transform = "translateY(-120px)";
  el.append(bin);
  const removed: FloorMapTap[] = [];
  el.addEventListener("wt-table-bin-drop", (event) =>
    removed.push((event as CustomEvent<FloorMapTap>).detail),
  );
  return { bin, removed };
}

it.each([
  {
    position: "on the left edge",
    point: (box: DOMRect) => ({ clientX: box.left, clientY: box.top + box.height / 2 }),
    inside: true,
  },
  {
    position: "one pixel left of the bin",
    point: (box: DOMRect) => ({ clientX: box.left - 1, clientY: box.top + box.height / 2 }),
    inside: false,
  },
  {
    position: "one pixel inside the right edge",
    point: (box: DOMRect) => ({ clientX: box.right - 1, clientY: box.top + box.height / 2 }),
    inside: true,
  },
  {
    position: "on the right edge",
    point: (box: DOMRect) => ({ clientX: box.right, clientY: box.top + box.height / 2 }),
    inside: false,
  },
  {
    position: "on the top edge",
    point: (box: DOMRect) => ({ clientX: box.left + box.width / 2, clientY: box.top }),
    inside: true,
  },
  {
    position: "one pixel above the bin",
    point: (box: DOMRect) => ({ clientX: box.left + box.width / 2, clientY: box.top - 1 }),
    inside: false,
  },
  {
    position: "one pixel inside the bottom edge",
    point: (box: DOMRect) => ({ clientX: box.left + box.width / 2, clientY: box.bottom - 1 }),
    inside: true,
  },
  {
    position: "on the bottom edge",
    point: (box: DOMRect) => ({ clientX: box.left + box.width / 2, clientY: box.bottom }),
    inside: false,
  },
])("the bin highlight and drop agree $position", async ({ point, inside }) => {
  const el = await map([{ ...t1, canUseDragBin: true }, t2]);
  const { bin, removed } = addBin(el);
  hold(el, 375, 150);
  move(el, 230, 150);
  await el.updateComplete;
  const box = bin.getBoundingClientRect();
  expect(box.width).toBe(120);
  expect(box.height).toBe(48);

  const client = point(box);
  pointer(window, "pointermove", client);
  await el.updateComplete;
  expect(bin.hasAttribute("hot")).toBe(inside);
  pointer(window, "pointerup", client);
  expect(removed).toEqual(inside ? [{ tableId: "t1" }] : []);
  expect(drops.map((drop) => drop.tableId)).toEqual(inside ? [] : ["t1"]);
});

it("a fixed table's preview clears the bin and stops pointing at the table behind it", async () => {
  const el = await zoomedDragMap([{ ...fixedT1, canUseDragBin: true }, t2]);
  el.style.top = "32px";
  const { bin } = addBin(el);
  bin.style.marginLeft = "150px";
  hold(el, 300, 150);
  move(el, 149, 150);
  const target = await boxIn(el, bin);
  expect(part(el, "drag-link")).not.toBeNull();

  move(el, 150, 150);
  const preview = await boxIn(el, part(el, "ghost")!);
  expect(preview.top + preview.height).toBe(target.top);
  expect(part(el, "drag-link")).toBeNull();
  expect(bin.hasAttribute("hot")).toBe(true);

  move(el, 149, 150);
  await el.updateComplete;
  expect(bin.hasAttribute("hot")).toBe(false);
  up(el, 149, 150);
});

it("going offline over the bin clears the held table without removing or dropping it", async () => {
  const el = await zoomedDragMap([{ ...fixedT1, canUseDragBin: true }, t2]);
  const { bin, removed } = addBin(el);
  hold(el, 300, 150);
  move(el, 220, 150);
  const target = await boxIn(el, bin);
  const x = target.left + target.width / 2;
  const y = target.top + target.height / 2;
  move(el, x, y);
  await el.updateComplete;
  expect(bin.hasAttribute("hot")).toBe(true);
  expect(part(el, "ghost")).not.toBeNull();
  expect(button(el, "t1").hasAttribute("data-held")).toBe(true);

  el.canDrag = false;
  el.tableActionsDisabled = true;
  bin.remove();
  await el.updateComplete;
  up(el, x, y);
  await el.updateComplete;
  expect(button(el, "t1").hasAttribute("data-held")).toBe(false);
  expect(part(el, "ghost")).toBeNull();
  expect(removed).toEqual([]);
  expect(drops).toEqual([]);
});

it.each(["bin", "map", "cancel"] as const)(
  "shows the bin only during a drag and finishes on %s",
  async (end) => {
    const source = { ...t1, canUseDragBin: true };
    const el = await map([source, t2]);
    const { bin, removed } = addBin(el);

    down(el, 375, 150);
    up(el, 375, 150);
    expect(bin.getBoundingClientRect().height).toBe(0);
    hold(el, 375, 150);
    expect(bin.getBoundingClientRect().height).toBe(0);
    up(el, 375, 150);
    expect(bin.getBoundingClientRect().height).toBe(0);
    hold(el, 375, 150);
    move(el, 150, 150);
    await el.updateComplete;
    expect(targets(el)).toEqual(["t2"]);
    const target = await boxIn(el, bin);
    expect(target.height).toBe(48);
    const x = target.left + target.width / 2;
    const y = target.top + target.height / 2;
    move(el, x, y);
    await el.updateComplete;
    expect(targets(el)).toEqual([]);
    expect(bin.hasAttribute("hot")).toBe(true);
    const shownName = await boxIn(el, button(el, "t1").querySelector('[part="name"]')!);
    expect(shownName.top + shownName.height).toBeLessThanOrEqual(target.top);
    if (end === "bin") up(el, x, y);
    else if (end === "map") up(el, 295, 140);
    else pointer(window, "pointercancel", at(el, x, y));

    await el.updateComplete;
    expect(removed).toEqual(end === "bin" ? [{ tableId: "t1" }] : []);
    expect(drops).toHaveLength(end === "map" ? 1 : 0);
    expect(bin.getBoundingClientRect().height).toBe(0);
    expect(bin.hasAttribute("hot")).toBe(false);
  },
);

it("does not show the bin when dragging a table that cannot use it", async () => {
  const el = await map([t1, t2]);
  const bin = document.createElement("div");
  bin.slot = "drag-bin";
  bin.style.height = "48px";
  el.append(bin);
  hold(el, 375, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  expect(bin.getBoundingClientRect().height).toBe(0);
  up(el, 150, 150);
  expect(drops).toHaveLength(1);
});

const stools = [17, 53, 89].map((x, i) => ({
  ...t(`b${i}`, `B${i}`, { x, y: 59, width: 2, height: 2, shape: "round" }),
  fixed: true,
}));

it("keeps the plan's table sizes when a row mixes stools and movable round tables", async () => {
  const [left, middle, right] = stools;
  const el = await map([left!, { ...middle!, fixed: false }, right!], 374, 60);
  const first = await boxIn(el, button(el, "b0"));
  const movable = await boxIn(el, button(el, "b1"));
  const last = await boxIn(el, button(el, "b2"));
  expect(first.width).toBeLessThan(44);
  expect(movable.width).toBe(first.width);
  expect(last.width).toBe(first.width);
  expect(movable.left - first.left).toBeCloseTo(last.left - movable.left, 1);
});

it.each(["a rectangular table", "joined seats"] as const)(
  "keeps the plan's size for stools alongside %s",
  async (kind) => {
    const [left, middle, right] = stools;
    const mixed =
      kind === "a rectangular table"
        ? [{ ...middle!, placement: { ...middle!.placement, shape: "rect" as const } }]
        : [
            { ...middle!, joinId: "party" },
            {
              ...middle!,
              id: "extra",
              label: "Extra",
              joinId: "party",
              placement: { ...middle!.placement, x: middle!.placement.x + 2 },
            },
          ];
    const el = await map([left!, ...mixed, right!], 800, 60);
    expect((await boxIn(el, button(el, "b1"))).width).toBe(kind === "joined seats" ? 40 : 20);
    for (const id of ["b0", "b2"]) {
      expect((await boxIn(el, button(el, id))).width).toBe(20);
    }
  },
);

it("decides the room's form again when the stools' tap targets grow at the same scale", async () => {
  const named = stools.map((stool, i) => ({ ...stool, label: `Bar ${i}`, shortName: `${i}` }));
  const el = await map([], 374, 120);
  el.style.setProperty("--floor-map-tap-size", "32px");
  el.tables = named;
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  const names = () =>
    named.map(({ id }) => button(el, id).querySelector('[part="name"]')?.textContent);
  const stoolWidth = () => button(el, "b0").getBoundingClientRect().width;
  expect(stoolWidth()).toBe(32);
  expect(names()).toEqual(["0", "1", "2"]);
  el.style.setProperty("--floor-map-tap-size", "80px");
  el.requestUpdate();
  await el.updateComplete;
  expect(stoolWidth()).toBe(80);
  expect(names()).toEqual(["Bar 0", "Bar 1", "Bar 2"]);
});

it.each([
  { width: 60, height: 60, target: 44 },
  { width: 59, height: 60, target: 59 / 3 },
  { width: 60, height: 59, target: 59 / 3 },
])("fits a stool's tap target in a $width × $height map", async ({ width, height, target }) => {
  const el = await map([stools[0]!], width, height);
  const size = await boxIn(el, button(el, "b0"));
  expect(size.width).toBeCloseTo(target, 1);
  expect(size.height).toBeCloseTo(target, 1);
  expect(size.left).toBeCloseTo((width - target) / 2, 1);
  expect(size.top).toBeCloseTo((height - target) / 2, 1);
});

it("keeps the target tap-sized after zoom, and pans it with the stool past the fitted inset", async () => {
  const el = await map([stools[0]!], 60, 60);
  el.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -100, ...at(el, 30, 30) }));
  el.dispatchEvent(new WheelEvent("wheel", { deltaX: 28, deltaY: -11 }));
  expect(await boxIn(el, button(el, "b0"))).toEqual({ left: -20, top: 19, width: 44, height: 44 });
});

it("keeps the row's table sizes when one stool is already exactly tap-sized", async () => {
  const [wide, small] = stools;
  const el = await map(
    [{ ...wide!, placement: { ...wide!.placement, width: 11, height: 11 } }, small!],
    180,
    60,
  );
  expect((await boxIn(el, button(el, "b0"))).width).toBe(44);
  expect((await boxIn(el, button(el, "b1"))).width).toBe(8);
});

it("enlarges adjoining stool targets without giving a tap to their neighbour", async () => {
  const [left, right] = stools;
  const el = await map(
    [left!, { ...right!, placement: { ...right!.placement, x: 21.4 } }],
    180,
    60,
  );
  const a = await boxIn(el, button(el, "b0"));
  const b = await boxIn(el, button(el, "b1"));
  expect(a.width).toBe(44);
  expect(b.width).toBe(44);
  expect(b.left).toBe(a.left + a.width);
  const selected: string[] = [];
  el.addEventListener("wt-table-tap", (event) => {
    selected.push((event as CustomEvent<FloorMapTap>).detail.tableId);
  });
  down(el, b.left + 1, b.top + 22);
  up(el, b.left + 1, b.top + 22);
  expect(selected).toEqual(["b1"]);
});

it("keeps crowded stools separate when full tap targets would overlap", async () => {
  const [a, b, c] = stools;
  const el = await map([a!, { ...b!, placement: { ...b!.placement, x: 19 } }, c!], 374, 60);
  const first = await boxIn(el, button(el, "b0"));
  const next = await boxIn(el, button(el, "b1"));
  expect(first.width).toBeLessThan(44);
  expect(first.left + first.width).toBeLessThanOrEqual(next.left);
});

it("draws a compact stool's copy and link using its visible target", async () => {
  const el = await map(
    stools.map((stool) => ({ ...stool, linkId: "party", cue: { icon: null, text: "2 ready" } })),
    374,
    60,
  );
  const a = await boxIn(el, button(el, "b0"));
  const c = await boxIn(el, button(el, "b2"));
  expect(a.width).toBe(44);
  expect(part(el, "cue")).toBeNull();
  hold(el, a.left + 22, a.top + 22);
  // The enlarged tap targets are pushed away from the screen edges. Drag by the
  // stools’ 72-square separation in the 78-square fitted crop.
  const x = a.left + 22 + (72 * el.clientWidth) / 78;
  move(el, x, a.top + 22);
  await el.updateComplete;
  expect((await boxIn(el, part(el, "ghost")!)).width).toBe(44);
  for (const name of ["links", "drag-link"]) {
    expect(Number(part(el, name)!.querySelector("line")!.getAttribute("x1"))).toBeCloseTo(
      a.left + 22,
    );
  }
  expect(Number(part(el, "drag-link")!.querySelector("line")!.getAttribute("x2"))).toBeCloseTo(
    c.left + 22,
  );
  up(el, x, a.top + 22);
  expect(drops).toEqual([{ tableId: "b0", x: 89, y: 59, targetId: "b2" }]);
});

it("marks the table under a dragged table as the drop target, and clears it on release", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  move(el, 390, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual([]);
  move(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  up(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual([]);
  expect(drops).toEqual([{ tableId: "t1", x: 6, y: 5, targetId: "t2" }]);
});

it("keeps the dragged table's name while it moves over empty floor, and hides it only over a target", async () => {
  const el = await zoomedDragMap([t1, t2]);
  const name = () => button(el, "t1").querySelector('[part="name"]')?.textContent;
  hold(el, 300, 150);
  move(el, 390, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual([]);
  expect(name()).toBe("T1");
  move(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  expect(name()).toBeUndefined();
});

it("keeps the moving outline above the highlighted target and the target clear", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  const moving = button(el, "t1");
  const shape = moving.querySelector("[part='shape']")!;
  expect(Number(getComputedStyle(moving).zIndex)).toBeGreaterThan(
    Number(getComputedStyle(button(el, "t2")).zIndex),
  );
  expect(getComputedStyle(shape).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(shape).outlineStyle).not.toBe("none");
  const { clientX, clientY } = at(el, 150, 150);
  const top = el.shadowRoot!.elementFromPoint(clientX, clientY)!.closest("[part='table']");
  expect(top).toBe(button(el, "t2"));
});

it("fades the moving table while the target is highlighted, then restores it on release", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  expect(getComputedStyle(button(el, "t1")).opacity).toBe("1");
  move(el, 150, 150);
  await el.updateComplete;
  expect(getComputedStyle(button(el, "t1")).opacity).toBe("0.5");
  expect(getComputedStyle(button(el, "t2")).opacity).toBe("1");
  up(el, 150, 150);
  await el.updateComplete;
  expect(getComputedStyle(button(el, "t1")).opacity).toBe("1");
});

it("a cancelled drag clears the drop target", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  pointer(window, "pointercancel", at(el, 150, 150));
  await el.updateComplete;
  expect(targets(el)).toEqual([]);
});

it("marks and sends the overlapped table while the finger stays inside the dragged table", async () => {
  const below = t("t2", "T2", { x: 10, y: 9, width: 4, height: 4 });
  const el = await zoomedDragMap([t1, below]);
  const t1Box = await boxIn(el, button(el, "t1"));
  expect(button(el, "t1").querySelector('[part="name"]')?.textContent).toBe("T1");
  const x = t1Box.left + 10;
  const y = t1Box.top + 10;
  hold(el, x, y);
  move(el, x, y + 75);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  expect(button(el, "t1").querySelector('[part="name"]')).toBeNull();
  expect(button(el, "t2").querySelector('[part="name"]')?.textContent).toBe("T2");
  expect((await boxIn(el, button(el, "t1"))).top).toBe(t1Box.top + 75);
  up(el, x, y + 75);
  expect(drops).toEqual([{ tableId: "t1", x: 10, y: 7, targetId: "t2" }]);
});

it.each([
  { dropY: 6, marked: [], targetId: null, contact: "only touches" },
  { dropY: 7, marked: ["t3"], targetId: "t3", contact: "overlaps by one square" },
])(
  "picks a join target by drawn area when the table $contact",
  async ({ dropY, marked, targetId }) => {
    const narrow = t("t2", "T2", { x: 10, y: 10, width: 2, height: 8 });
    const wide = t("t3", "T3", { x: 12, y: 10, width: 6, height: 8 });
    const el = await zoomedDragMap([t1, narrow, wide]);
    const box = await boxIn(el, button(el, "t1"));
    const x = box.left + box.width / 2;
    const y = box.top + box.height - 10;
    const endY = y + ((dropY - t1.placement.y) * box.height) / t1.placement.height;
    hold(el, x, y);
    move(el, x, endY);
    await el.updateComplete;
    expect(targets(el)).toEqual(marked);
    up(el, x, endY);
    expect(drops).toEqual([{ tableId: "t1", x: 10, y: dropY, targetId }]);
  },
);

it.each([
  { offset: 7, marked: [], targetId: null },
  { offset: 5, marked: ["t2"], targetId: "t2" },
])("highlights and drops round tables at a diagonal offset of $offset", async (example) => {
  const { offset, marked, targetId } = example;
  const round = t("t1", "T1", { x: 10, y: 5, width: 8, height: 8, shape: "round" });
  const target = t("t2", "T2", { ...round.placement, x: 20 });
  const el = await map([round, target]);
  const box = await boxIn(el, button(el, "t1"));
  const square = box.width / round.placement.width;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  hold(el, x, y);
  move(el, x + (10 + offset) * square, y + offset * square);
  await el.updateComplete;
  expect(targets(el)).toEqual(marked);
  up(el, x + (10 + offset) * square, y + offset * square);
  expect(drops).toEqual([{ tableId: "t1", x: 20 + offset, y: 5 + offset, targetId }]);
});

it("a fixed table stays put while its copy follows the finger", async () => {
  const el = await zoomedDragMap([fixedT1]);
  hold(el, 300, 150);
  move(el, 375, 190);
  expect(await boxIn(el, button(el, "t1"))).toMatchObject({ left: 150, top: 75 });
  const ghost = part(el, "ghost")!;
  expect(await boxIn(el, ghost)).toEqual({ left: 225, top: 112.5, width: 300, height: 150 });
  move(el, 375, 150);
  expect(getComputedStyle(ghost).opacity).toBe("0.5");
  expect(getComputedStyle(ghost).pointerEvents).toBe("none");
  const shape = ghost.querySelector<HTMLElement>('[part="shape"]')!;
  expect(shape.dataset["fill"]).toBe("free");
  expect(getComputedStyle(shape).pointerEvents).toBe("none");
  expect(await boxIn(el, shape)).toEqual({ left: 225, top: 75, width: 300, height: 150 });
  expect(part(el, "drag-link")).toBeNull();
});

it("a fixed table's copy draws its fill alone, without its outline or pulse", async () => {
  const el = await map([{ ...fixedT1, fill: "bill", outline: "overdue", pulse: "forgotten" }]);
  el.reducedMotion = false;
  await el.updateComplete;
  hold(el, 300, 150);
  move(el, 375, 190);
  await el.updateComplete;
  const own = button(el, "t1").querySelector<HTMLElement>('[part="shape"]')!;
  expect(own.querySelector("[data-ring]")).not.toBeNull();
  expect(own.querySelector("[data-pulse]")).not.toBeNull();
  expect(own.dataset["outline"]).toBe("overdue");
  const shape = part(el, "ghost")!.querySelector<HTMLElement>('[part="shape"]')!;
  expect(shape.dataset["fill"]).toBe("bill");
  expect(shape.querySelector("[data-ring], [data-pulse]")).toBeNull();
  expect(shape.hasAttribute("data-outline")).toBe(false);
});

it("a movable table's drag draws no copy and no line", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  expect((await boxIn(el, button(el, "t1"))).left).toBe(75);
  expect(part(el, "ghost")).toBeNull();
  expect(part(el, "drag-link")).toBeNull();
});

it("without canDrag a held table moves nothing and drops nothing", async () => {
  const el = await zoomedDragMap([t1, t2]);
  expect(el.canDrag).toBe(true);
  el.canDrag = false;
  down(el, 300, 150);
  expect(button(el, "t1").hasAttribute("data-held")).toBe(false);
  vi.advanceTimersByTime(500);
  move(el, 150, 150);
  expect((await boxIn(el, button(el, "t1"))).left).toBe(225);
  expect(targets(el)).toEqual([]);
  up(el, 150, 150);
  await el.updateComplete;
  expect(drops).toEqual([]);
});

it("without canDrag a held fixed table draws no copy", async () => {
  const el = await zoomedDragMap([fixedT1, t2]);
  el.canDrag = false;
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(part(el, "ghost")).toBeNull();
  expect(part(el, "drag-link")).toBeNull();
});

it("a merge with one fixed member stays put, and its copy holds every member", async () => {
  const a = { ...t("a", "4", { x: 10, y: 5 }), joinId: "j" };
  const b = { ...t("b", "5", { x: 18, y: 5 }), joinId: "j", fixed: true };
  const el = await map([a, b]);
  const before = await boxIn(el, button(el, "a"));
  const square = before.width / 16;
  hold(el, before.left + 10, before.top + 10);
  move(el, before.left + 10 + square * 3, before.top + 10);
  expect((await boxIn(el, button(el, "a"))).left).toBe(before.left);
  const ghost = part(el, "ghost")!;
  expect((await boxIn(el, ghost)).left).toBeCloseTo(before.left + square * 3, 5);
  expect(ghost.querySelectorAll('[part="shape"]')).toHaveLength(2);
});

it("a merge dragged past the left and top edges is drawn where it lands, every member on the grid", async () => {
  // 4 names the merge but is its right-hand member, so holding 4 alone on the grid leaves 5 off it.
  const a = { ...t("a", "4", { x: 6, y: 3, width: 4 }), joinId: "j" };
  const b = { ...t("b", "5", { x: 2, y: 4, width: 4 }), joinId: "j" };
  const el = await map([a, b]);
  const before = await boxIn(el, button(el, "a"));
  const square = before.width / 8;
  hold(el, before.left + square * 6, before.top + square * 2);
  move(el, before.left + square, before.top - square * 3);
  const after = await boxIn(el, button(el, "a"));
  expect(after.left).toBeCloseTo(before.left - square, 1);
  expect(after.top).toBeCloseTo(before.top - square * 1.5, 1);
  up(el, before.left + square, before.top - square * 3);
  expect(drops).toEqual([{ tableId: "a", x: 4, y: 0, targetId: null }]);
});

it("a merge dragged past the right and bottom edges is drawn where it lands, every member on the grid", async () => {
  const a = { ...t("a", "4", { x: 991, y: 990, width: 4 }), joinId: "j" };
  const b = { ...t("b", "5", { x: 995, y: 993, width: 4 }), joinId: "j" };
  const el = await map([a, b]);
  const before = await boxIn(el, button(el, "a"));
  const square = before.width / 8;
  hold(el, before.left + square * 2, before.top + square * 2);
  move(el, before.left + square * 7, before.top + square * 9);
  const after = await boxIn(el, button(el, "a"));
  expect(after.left).toBeCloseTo(before.left + square * 2, 1);
  expect(after.top).toBeCloseTo(before.top + square * 3, 1);
  up(el, before.left + square * 7, before.top + square * 9);
  expect(drops).toEqual([{ tableId: "a", x: 995, y: 996, targetId: null }]);
});

it("a fixed table's copy over another table draws a line to it", async () => {
  const el = await zoomedDragMap([fixedT1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect((await boxIn(el, part(el, "ghost")!)).left).toBe(75);
  const link = part(el, "drag-link")!;
  expect(await boxIn(el, link)).toEqual({ left: 0, top: 0, width: 600, height: 300 });
  expect(getComputedStyle(link).pointerEvents).toBe("none");
  const line = link.querySelector("line")!;
  expect(["x1", "y1", "x2", "y2"].map((name) => Number(line.getAttribute(name)))).toEqual([
    375, 150, 150, 150,
  ]);
  expect(getComputedStyle(line).strokeWidth).toBe("1px");
  expect(getComputedStyle(line).stroke).toBe(primaryOf(el));
  expect(targets(el)).toEqual(["t2"]);
  const ring = (id: string) => {
    const style = getComputedStyle(button(el, id).querySelector('[part="shape"]')!);
    return [style.outlineStyle, style.outlineColor, style.outlineWidth, style.outlineOffset];
  };
  expect(ring("t2")[0]).not.toBe("none");
  expect(ring("t2")).toEqual(ring("t1"));
  // The copy now covers t2 here; the target is still found through it.
  move(el, 160, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  move(el, 100, 280);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  move(el, 100, 299);
  await el.updateComplete;
  expect(part(el, "drag-link")).toBeNull();
  expect(targets(el)).toEqual([]);
});

it("a fixed table's copy goes on release, and the drop is still sent", async () => {
  const el = await zoomedDragMap([fixedT1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  up(el, 150, 150);
  await el.updateComplete;
  expect(part(el, "ghost")).toBeNull();
  expect(part(el, "drag-link")).toBeNull();
  expect(drops).toEqual([{ tableId: "t1", x: 6, y: 5, targetId: "t2" }]);
});

it("a re-read without the held table ends the drag and sends no drop", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  move(el, 340, 150);
  el.tables = [t2];
  await el.updateComplete;
  up(el, 340, 150);
  expect(drops).toEqual([]);
  expect(el.shadowRoot!.querySelector("[data-held]")).toBeNull();
});

it("a re-read that drops then restores the held table does not bring the drag back", async () => {
  const el = await zoomedDragMap([t1, t2]);
  hold(el, 300, 150);
  move(el, 340, 150);
  el.tables = [t2];
  await el.updateComplete;
  el.tables = [t1, t2];
  await el.updateComplete;
  move(el, 380, 150);
  expect((await boxIn(el, button(el, "t1"))).left).toBe(225);
  expect(button(el, "t1").hasAttribute("data-held")).toBe(false);
  up(el, 380, 150);
  expect(drops).toEqual([]);
});

it("a re-read without the target takes its line away", async () => {
  const el = await zoomedDragMap([fixedT1, t2]);
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(part(el, "drag-link")).not.toBeNull();
  el.tables = [fixedT1];
  await el.updateComplete;
  expect(part(el, "drag-link")).toBeNull();
  expect(part(el, "ghost")).not.toBeNull();
});

it("a drag over a target still lets a press reach the page", async () => {
  const el = await zoomedDragMap([fixedT1, t2]);
  const heard: Event[] = [];
  const listen = (e: Event) => heard.push(e);
  hold(el, 300, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(targets(el)).toEqual(["t2"]);
  document.addEventListener("pointerdown", listen);
  document.addEventListener("keydown", listen);
  const press = down(el, 300, 150, 2);
  const key = new KeyboardEvent("keydown", {
    key: "a",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  button(el, "t1").dispatchEvent(key);
  document.removeEventListener("pointerdown", listen);
  document.removeEventListener("keydown", listen);
  expect(heard).toEqual([press, key]);
  expect(press.defaultPrevented).toBe(false);
  expect(key.defaultPrevented).toBe(false);
});

it("a re-read that moves the held table by the drag's own distance draws and drops from the new place", async () => {
  const el = await zoomedDragMap([t1]);
  hold(el, 300, 150);
  move(el, 375, 150);
  await el.updateComplete;
  el.tables = [{ ...t1, placement: { ...t1.placement, x: 12 } }];
  await el.updateComplete;
  move(el, 376, 150);
  expect((await boxIn(el, button(el, "t1"))).left).toBe(300);
  up(el, 376, 150);
  expect(drops).toEqual([{ tableId: "t1", x: 14, y: 5, targetId: null }]);
});

it("a re-read that moves the held table down while the drag goes down draws and drops from the new place", async () => {
  const el = await zoomedDragMap([t1]);
  hold(el, 300, 150);
  move(el, 300, 188);
  await el.updateComplete;
  el.tables = [{ ...t1, placement: { ...t1.placement, y: 4 } }];
  await el.updateComplete;
  move(el, 300, 225);
  expect((await boxIn(el, button(el, "t1"))).top).toBe(112.5);
  up(el, 300, 225);
  expect(drops).toEqual([{ tableId: "t1", x: 10, y: 6, targetId: null }]);
});

it("a re-read that moves the held table up by the drag's own distance drops from the new place", async () => {
  const el = await zoomedDragMap([t1]);
  hold(el, 300, 150);
  move(el, 300, 188);
  await el.updateComplete;
  el.tables = [{ ...t1, placement: { ...t1.placement, y: 6 } }];
  await el.updateComplete;
  move(el, 300, 189);
  up(el, 300, 189);
  expect(drops).toEqual([{ tableId: "t1", x: 10, y: 7, targetId: null }]);
});

/** A token's colour as the map's shadow root computes it. */
function colourOf(el: WtFloorMap, token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  el.shadowRoot!.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

const linked = (table: FloorMapTable, linkId: string): FloorMapTable => ({ ...table, linkId });

const bar1 = t("t1", "Bar 1", { x: 0, y: 0 });
const bar2 = { ...t("t2", "Bar 2", { x: 12, y: 0 }), description: "Seated" };
const t3 = t("t3", "T3", { x: 0, y: 8 });

async function centreIn(el: WtFloorMap, id: string): Promise<[number, number]> {
  const box = await boxIn(el, button(el, id));
  return [box.left + box.width / 2, box.top + box.height / 2];
}

const lineEnds = (line: Element) =>
  ["x1", "y1", "x2", "y2"].map((name) => Number(line.getAttribute(name)));

const names = (el: WtFloorMap) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>('[part="name"]')].map((n) => [
    n.closest<HTMLElement>('[part="table"]')!.dataset["tableId"],
    n.textContent,
  ]);

it("links a party's tables with a line and names each table by its own name, then the party's in its spoken name", async () => {
  const el = await map([linked(bar2, "p1"), t3, linked(bar1, "p1")]);
  // Inherited, so a page's own width would otherwise reach the line.
  el.style.strokeWidth = "3px";
  const links = el.shadowRoot!.querySelectorAll('[part="links"]');
  expect(links).toHaveLength(1);
  const link = links[0]!;
  expect(link.getAttribute("aria-hidden")).toBe("true");
  expect(await boxIn(el, link)).toEqual({ left: 0, top: 0, width: 600, height: 300 });
  expect(getComputedStyle(link).pointerEvents).toBe("none");
  // Under the buttons: drawn before them, at the same stacking level.
  expect(link.compareDocumentPosition(button(el, "t1")) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(getComputedStyle(link).zIndex).toBe("auto");
  const lines = link.querySelectorAll("line");
  expect(lines).toHaveLength(1);
  expect(lineEnds(lines[0]!)).toEqual([
    ...(await centreIn(el, "t1")),
    ...(await centreIn(el, "t2")),
  ]);
  expect(lines[0]).toBeInstanceOf(SVGLineElement);
  const [x1] = await centreIn(el, "t1");
  const [x2] = await centreIn(el, "t2");
  expect((lines[0] as SVGLineElement).getTotalLength()).toBeCloseTo(x2 - x1, 3);
  expect(lines[0]!.getBoundingClientRect().width).toBeCloseTo(x2 - x1, 3);
  expect(getComputedStyle(lines[0]!).stroke).toBe(colourOf(el, "--wt-color-field-line"));
  expect(getComputedStyle(lines[0]!).stroke).not.toBe(colourOf(el, "--wt-color-primary"));
  expect(getComputedStyle(lines[0]!).strokeWidth).toBe("1px");
  expect(getComputedStyle(lines[0]!).visibility).toBe("visible");
  expect(names(el)).toEqual([
    ["t2", "Bar 2"],
    ["t3", "T3"],
    ["t1", "Bar 1"],
  ]);
  expect(button(el, "t1").getAttribute("aria-label")).toBe("Bar 1, Bar 1+Bar 2, Free");
  expect(button(el, "t2").getAttribute("aria-label")).toBe("Bar 2, Bar 1+Bar 2, Seated");
  expect(button(el, "t3").getAttribute("aria-label")).toBe("T3, Free");
});

it("draws a linked party's job and cue on its first table only, each table keeping its own name", async () => {
  const busy = {
    cue: { icon: "floor-timer", text: "1 min ago" },
    job: { text: "Take the order", time: "1 min ago", compact: "Order", compactTime: "1′" },
  } as const;
  const el = await map([
    { ...linked(bar2, "p1"), ...busy },
    { ...linked(bar1, "p1"), ...busy },
  ]);
  expect(names(el)).toEqual([
    ["t2", "Bar 2"],
    ["t1", "Bar 1"],
  ]);
  expect(button(el, "t1").querySelector('[part="job"]')?.textContent).toBe("Take the order");
  expect(button(el, "t2").querySelector('[part="caption"]')).toBeNull();
  expect(button(el, "t1").getAttribute("aria-label")).toBe(
    "Bar 1, Bar 1+Bar 2, Take the order, 1 min ago, Free",
  );
  expect(button(el, "t2").getAttribute("aria-label")).toBe("Bar 2, Bar 1+Bar 2, Seated");
});

it("links a party's groups in the number order of their first members", async () => {
  const merged = [
    { ...linked(t("m4", "Bar 4", { x: 0, y: 8 }), "p1"), joinId: "j" },
    { ...linked(t("m5", "Bar 5", { x: 8, y: 8 }), "p1"), joinId: "j" },
  ];
  const bar10 = linked(t("t10", "Bar 10", { x: 0, y: 0 }), "p1");
  const el = await map([bar10, ...merged, linked(bar2, "p1"), t3]);
  const lines = el.shadowRoot!.querySelectorAll('[part="links"] line');
  expect(await Promise.all([...lines].map(lineEnds))).toEqual([
    [...(await centreIn(el, "t2")), ...(await centreIn(el, "m4"))],
    [...(await centreIn(el, "m4")), ...(await centreIn(el, "t10"))],
  ]);
  expect(names(el)).toEqual([
    ["t10", "Bar 10"],
    ["m4", "Bar 4+Bar 5"],
    ["t2", "Bar 2"],
    ["t3", "T3"],
  ]);
  expect(button(el, "m4").getAttribute("aria-label")).toBe(
    "Bar 4+Bar 5, Bar 2+Bar 4+Bar 5+Bar 10, Free",
  );
});

it("two parties each get their own link", async () => {
  const el = await map([
    linked(bar1, "p1"),
    linked(bar2, "p1"),
    linked(t3, "p2"),
    linked(t("t4", "T4", { x: 12, y: 8 }), "p2"),
  ]);
  const links = [...el.shadowRoot!.querySelectorAll('[part="links"]')];
  expect(links.map((l) => l.querySelectorAll("line").length)).toEqual([1, 1]);
  expect(lineEnds(links[1]!.querySelector("line")!)).toEqual([
    ...(await centreIn(el, "t3")),
    ...(await centreIn(el, "t4")),
  ]);
  expect(names(el)).toEqual([
    ["t1", "Bar 1"],
    ["t2", "Bar 2"],
    ["t3", "T3"],
    ["t4", "T4"],
  ]);
});

it("speaks each linked table's own name, then its party's, and a merge's name alone", async () => {
  const el = await map([
    linked(t("t5", "Bar 5", { x: 0, y: 0 }), "p1"),
    { ...linked(t("m3", "Bar 3", { x: 0, y: 8 }), "p1"), joinId: "j" },
    { ...linked(t("m4", "Bar 4", { x: 8, y: 8 }), "p1"), joinId: "j" },
    { ...t("m7", "Bar 7", { x: 0, y: 16 }), joinId: "k" },
    { ...t("m8", "Bar 8", { x: 8, y: 16 }), joinId: "k" },
  ]);
  expect(names(el)).toEqual([
    ["t5", "Bar 5"],
    ["m3", "Bar 3+Bar 4"],
    ["m7", "Bar 7+Bar 8"],
  ]);
  expect(button(el, "t5").getAttribute("aria-label")).toBe("Bar 5, Bar 3+Bar 4+Bar 5, Free");
  expect(button(el, "m3").getAttribute("aria-label")).toBe("Bar 3+Bar 4, Bar 3+Bar 4+Bar 5, Free");
  expect(button(el, "m7").getAttribute("aria-label")).toBe("Bar 7+Bar 8, Free");
});

it("a linked party's other tables keep their names when its first table is too small for one", async () => {
  const stool = linked(t("s1", "Bar 1", { x: 0, y: 0, width: 1, height: 1 }), "p1");
  const el = await map([stool, linked(bar2, "p1")]);
  expect(names(el)).toEqual([["t2", "Bar 2"]]);
  expect(button(el, "s1").getAttribute("aria-label")).toBe("Bar 1, Bar 1+Bar 2, Free");
  expect(button(el, "t2").getAttribute("aria-label")).toBe("Bar 2, Bar 1+Bar 2, Seated");
});

it("draws no link for a party at one table", async () => {
  const el = await map([linked(bar1, "p1"), t3]);
  expect(part(el, "links")).toBeNull();
  expect(names(el)).toEqual([
    ["t1", "Bar 1"],
    ["t3", "T3"],
  ]);
  expect(button(el, "t1").getAttribute("aria-label")).toBe("Bar 1, Free");
});

it("a linked table is dragged alone", async () => {
  const el = await map([linked(bar1, "p1"), linked(bar2, "p1"), t3]);
  const [x1, y1] = await centreIn(el, "t1");
  const before2 = await boxIn(el, button(el, "t2"));
  const before1 = await boxIn(el, button(el, "t1"));
  const square = before1.width / 8;
  hold(el, x1, y1);
  move(el, x1, y1 + square * 2);
  expect((await boxIn(el, button(el, "t1"))).top).toBeCloseTo(before1.top + square * 2, 5);
  expect(await boxIn(el, button(el, "t2"))).toEqual(before2);
  up(el, x1, y1 + square * 2);
  expect(drops).toEqual([{ tableId: "t1", x: 0, y: 2, targetId: null }]);
});

it("a party's link follows a dragged table and goes back on release", async () => {
  const el = await map([linked(bar1, "p1"), linked(bar2, "p1"), t3]);
  const line = () => el.shadowRoot!.querySelector('[part="links"] line')!;
  const at1 = await centreIn(el, "t1");
  const at2 = await centreIn(el, "t2");
  const square = (await boxIn(el, button(el, "t1"))).width / 8;
  hold(el, at1[0], at1[1]);
  move(el, at1[0] + square, at1[1] + square * 2);
  await el.updateComplete;
  expect(lineEnds(line())).toEqual([...(await centreIn(el, "t1")), ...at2]);
  expect(lineEnds(line())).toEqual([at1[0] + square, at1[1] + square * 2, ...at2]);
  up(el, at1[0] + square, at1[1] + square * 2);
  await el.updateComplete;
  expect(lineEnds(line())).toEqual([...at1, ...at2]);
});

it("a party's link stays put while a fixed table's copy is dragged", async () => {
  const el = await map([{ ...linked(bar1, "p1"), fixed: true }, linked(bar2, "p1"), t3]);
  const line = () => el.shadowRoot!.querySelector('[part="links"] line')!;
  const at1 = await centreIn(el, "t1");
  const at2 = await centreIn(el, "t2");
  const square = (await boxIn(el, button(el, "t1"))).width / 8;
  hold(el, at1[0], at1[1]);
  move(el, at1[0], at1[1] + square * 2);
  await el.updateComplete;
  expect(part(el, "ghost")).not.toBeNull();
  expect(lineEnds(line())).toEqual([...at1, ...at2]);
});

// Neither takes taps; they are made hittable here so the hit test reads the paint order.
it("a fixed table's ghost is drawn above the held table it overlaps", async () => {
  const el = await zoomedDragMap([fixedT1]);
  hold(el, 300, 150);
  move(el, 375, 150);
  await el.updateComplete;
  expect(button(el, "t1").hasAttribute("data-held")).toBe(true);
  const ghost = part(el, "ghost")!;
  ghost.style.pointerEvents = "auto";
  const shape = ghost.querySelector<HTMLElement>('[part="shape"]')!;
  shape.style.pointerEvents = "auto";
  const client = at(el, 400, 150);
  expect(el.shadowRoot!.elementFromPoint(client.clientX, client.clientY)).toBe(shape);
});

it("the drag line is drawn above the held table it crosses", async () => {
  const el = await zoomedDragMap([fixedT1, t2]);
  hold(el, 375, 150);
  move(el, 150, 150);
  await el.updateComplete;
  expect(button(el, "t1").hasAttribute("data-held")).toBe(true);
  const line = part(el, "drag-link")!.querySelector("line")!;
  line.style.pointerEvents = "stroke";
  line.style.strokeWidth = "10px";
  const client = at(el, 330, 150);
  expect(el.shadowRoot!.elementFromPoint(client.clientX, client.clientY)).toBe(line);
});

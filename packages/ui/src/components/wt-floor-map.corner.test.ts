import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mountInShadowRoot } from "../test-helpers.js";
import { applyTokens } from "../tokens/index.js";
import type { PlanPlacement } from "../floor-plan-geometry.js";
import type { FloorMapTable, WtFloorMap } from "./wt-floor-map.js";
import "./wt-floor-map.js";

const t = (id: string, x: number, y: number, over: Partial<PlanPlacement> = {}): FloorMapTable => ({
  id,
  label: id,
  placement: { x, y, width: 8, height: 8, shape: "rect", rotation: 0, ...over },
  fill: "free",
  outline: null,
  pulse: null,
  cue: null,
  joinId: null,
  description: "Free",
});

const full = Array.from({ length: 16 }, (_, i) => t(`t${i}`, (i % 4) * 10, Math.floor(i / 4) * 10));
// `full`'s crop, with nothing in its top right place.
const open = full.filter(({ id }) => id !== "t3");

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

async function settled(el: WtFloorMap): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  await el.updateComplete;
}

/** A 400 px square map with a 60 x 36 box, 4 px clear of it all round, over its top right corner. */
async function map(tables: FloorMapTable[], cornered = true, props: Partial<WtFloorMap> = {}) {
  const el = (await mountInShadowRoot(
    `<wt-floor-map style="width: 400px; height: 400px"></wt-floor-map>
     <div class="over" style="width: 60px; height: 36px; margin: 4px"></div>`,
  )) as WtFloorMap;
  applyTokens((el.getRootNode() as ShadowRoot).host as HTMLElement);
  const over = el.nextElementSibling as HTMLElement;
  if (cornered) el.corner = over;
  Object.assign(el, { tables, reducedMotion: true }, props);
  await settled(el);
  return { el, over };
}

const button = (el: WtFloorMap, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`.plan > [data-table-id="${id}"]`)!;

function boxOf(el: WtFloorMap, id: string) {
  const outer = el.getBoundingClientRect();
  const { left, top, right, bottom } = button(el, id).getBoundingClientRect();
  return {
    left: left - outer.left,
    top: top - outer.top,
    right: right - outer.left,
    bottom: bottom - outer.top,
  };
}

const boxes = (el: WtFloorMap) => el.tables.map(({ id }) => boxOf(el, id));

const inCorner = (el: WtFloorMap, width = 68, height = 44) =>
  el.tables
    .filter(({ id }) => {
      const { right, top } = boxOf(el, id);
      return right > 400 - width + 0.01 && top < height - 0.01;
    })
    .map(({ id }) => id);

const client = (el: WtFloorMap, x: number, y: number) => {
  const box = el.getBoundingClientRect();
  return { clientX: box.left + x, clientY: box.top + y };
};

const bubbling = { bubbles: true, composed: true, cancelable: true };

function zoom(el: WtFloorMap, x: number, y: number, deltaY: number): void {
  el.dispatchEvent(
    new WheelEvent("wheel", { ...bubbling, ctrlKey: true, deltaY, ...client(el, x, y) }),
  );
}

function pointer(target: EventTarget, type: string, el: WtFloorMap, x: number, y: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      ...bubbling,
      pointerId: 1,
      pointerType: "touch",
      button: 0,
      ...client(el, x, y),
    }),
  );
}

it("fits a room whose corner is empty exactly as it does with no corner set", async () => {
  const plain = await map(open, false);
  const cornered = await map(open);
  expect(inCorner(plain.el)).toEqual([]);
  expect(boxes(cornered.el)).toEqual(boxes(plain.el));
});

it("keeps a fitted room's corner table clear of what the page draws there", async () => {
  const plain = await map(full, false);
  expect(inCorner(plain.el)).toEqual(["t3"]);
  const { el } = await map(full);
  expect(inCorner(el)).toEqual([]);
  expect(boxOf(el, "t3").top).toBeCloseTo(62, 1);
  expect(boxOf(el, "t15").bottom).toBeLessThan(400);
  expect(boxOf(el, "t0").left).toBeGreaterThan(0);
});

it("refits when a table moves into the corner without changing the room's extent", async () => {
  const { el } = await map([...open, t("t3", 24, 12, { width: 2, height: 2 })]);
  const before = boxOf(el, "t0");
  el.tables = full;
  await el.updateComplete;
  expect(inCorner(el)).toEqual([]);
  el.tables = [...open, t("t3", 24, 12, { width: 2, height: 2 })];
  await el.updateComplete;
  expect(boxOf(el, "t0")).toEqual(before);
});

it("follows the corner's size while fitted, and after the map is put back on the page", async () => {
  const { el, over } = await map(open);
  const before = boxes(el);
  over.style.width = "180px";
  await settled(el);
  expect(inCorner(el, 188)).toEqual([]);
  expect(boxes(el)).not.toEqual(before);
  const root = el.getRootNode() as ShadowRoot;
  el.remove();
  over.style.width = "60px";
  root.prepend(el);
  await settled(el);
  expect(boxes(el)).toEqual(before);
  over.style.width = "180px";
  await settled(el);
  expect(inCorner(el, 188)).toEqual([]);
});

it("stops watching an element that is no longer the corner", async () => {
  const { el, over } = await map(open);
  const before = boxes(el);
  el.corner = null;
  await settled(el);
  over.style.width = "180px";
  await settled(el);
  expect(boxes(el)).toEqual(before);
});

it("leaves a zoomed view where it is, and zooms back out to the clear fit", async () => {
  const { el, over } = await map(full);
  const fitted = boxes(el);
  zoom(el, 200, 200, -100);
  await el.updateComplete;
  const zoomed = boxes(el);
  expect(zoomed[0]!.right - zoomed[0]!.left).toBeCloseTo(
    2 * (fitted[0]!.right - fitted[0]!.left),
    1,
  );
  over.style.height = "40px";
  await settled(el);
  expect(boxes(el)).toEqual(zoomed);
  over.style.height = "36px";
  await settled(el);
  zoom(el, 20, 380, 300);
  await el.updateComplete;
  expect(boxes(el)).toEqual(fitted);
});

it("stops a pan with the point it fits at its centre at the map's edge", async () => {
  const { el } = await map(full);
  // Zoomed about the centre, so the point the fit draws there stays there.
  zoom(el, 200, 200, -100);
  await el.updateComplete;
  const { left, top } = boxOf(el, "t5");
  const pan = async (deltaX: number, deltaY: number) => {
    el.dispatchEvent(new WheelEvent("wheel", { ...bubbling, deltaX, deltaY, ...client(el, 9, 9) }));
    await el.updateComplete;
    const moved = boxOf(el, "t5");
    return [moved.left - left, moved.top - top].map(Math.round);
  };
  expect(await pan(5000, 5000)).toEqual([-200, -200]);
  expect(await pan(-9000, -9000)).toEqual([200, 200]);
});

it("lets a zoomed compact map pan its corner table out from under the corner", async () => {
  const panned = async (cornered: boolean) => {
    const { el } = await map(full, cornered, { compact: true });
    zoom(el, 200, 200, -50);
    pointer(el, "pointerdown", el, 2, 2);
    pointer(el, "pointermove", el, 2, 900);
    pointer(el, "pointerup", el, 2, 900);
    await settled(el);
    const { top, bottom } = boxOf(el, "t3");
    expect(bottom - top).toBeGreaterThan(90);
    return top;
  };
  expect(await panned(false)).toBeCloseTo(0, 0);
  expect(await panned(true)).toBeCloseTo(44, 0);
});

it("pans a zoomed compact map no lower for a room that fits beside the corner", async () => {
  const column = full.filter((_, i) => i % 4 === 0);
  const { el } = await map(column, true, { compact: true });
  zoom(el, 200, 200, -50);
  pointer(el, "pointerdown", el, 2, 2);
  pointer(el, "pointermove", el, 2, 900);
  pointer(el, "pointerup", el, 2, 900);
  await settled(el);
  expect(boxOf(el, "t12").bottom).toBeGreaterThan(400);
  expect(boxOf(el, "t0").top).toBeCloseTo(0, 0);
});

it("keeps the corner clear while a drag grows the plan, and after the table lands", async () => {
  const { el } = await map(full);
  const fitted = boxes(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const held = boxOf(el, "t12");
  const [x, y] = [(held.left + held.right) / 2, (held.top + held.bottom) / 2];
  pointer(button(el, "t12").querySelector('[part="shape"]')!, "pointerdown", el, x, y);
  vi.advanceTimersByTime(500);
  pointer(window, "pointermove", el, x, y + 60);
  await el.updateComplete;
  const still = full.filter(({ id }) => id !== "t12");
  expect(boxOf(el, "t0").right - boxOf(el, "t0").left).toBeLessThan(
    fitted[0]!.right - fitted[0]!.left,
  );
  expect(inCorner(el)).toEqual([]);
  pointer(window, "pointerup", el, x, y + 60);
  el.tables = [...still, t("t12", 0, 37)];
  await settled(el);
  expect(inCorner(el)).toEqual([]);
  expect(boxOf(el, "t12").bottom).toBeLessThan(400);
});

it("draws the next room in a swipe where it will be once paged to", async () => {
  const { el } = await map(open, true, {
    reducedMotion: false,
    fitRoundCaptions: true,
    swipeZones: { previous: undefined, next: { name: "Patio", tables: full } },
  });
  pointer(el, "pointerdown", el, 200, 5);
  pointer(window, "pointermove", el, 150, 5);
  await settled(el);
  const preview = el.shadowRoot!.querySelector<WtFloorMap>("[data-swipe-preview] wt-floor-map")!;
  await settled(preview);
  const previewed = boxes(preview);
  expect(preview.fitRoundCaptions).toBe(true);
  expect(inCorner(preview)).toEqual([]);
  pointer(window, "pointerup", el, 200, 5);
  const landed = await map(full, true, { fitRoundCaptions: true });
  previewed.forEach((box, i) => expect(box.top).toBeCloseTo(boxes(landed.el)[i]!.top, 1));
});

it("keeps the unsent pencil below the Key when the top right table gains an order", async () => {
  const { el } = await map(full);
  const before = boxes(el);
  el.tables = full.map((table) => ({ ...table, unsent: table.id === "t3" }));
  await settled(el);
  expect(boxes(el)).toEqual(before);
  const mark = button(el, "t3").querySelector('[part="unsent"]')!;
  expect(mark.getBoundingClientRect().top - el.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    43.99,
  );
});

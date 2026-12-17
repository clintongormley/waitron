import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { nothing } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { asPage } from "../../test/page-layout.js";
import {
  emit,
  flush,
  mountApp,
  shell,
  tableOrder,
  till,
  toFloor,
} from "../../test/party-app-fixture.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import type { TillApp } from "../till-app.js";
import { cleanupWidgets, resetPage } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";

afterEach(async () => {
  cleanupWidgets();
  localStorage.clear();
  await resetPage();
});

const FIXED = "That table is fixed in place";
const BOOKED = "6 has a booking at 21:30.";
const PHONE = [390, 844] as const;
const WIDE = [1024, 768] as const;

const zone = (id: string, name: string, displayOrder: number): FloorZone => ({
  id,
  name,
  displayOrder,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
});

const table = (n: number, zoneId: string): TableState => ({
  id: `${zoneId}-${n}`,
  label: `${n}`,
  shortName: `${n}`,
  zoneId,
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: {
    placement: {
      x: ((n - 1) % 2) * 6 + 2,
      y: Math.floor((n - 1) / 2) * 5 + 2,
      width: 3,
      height: 3,
      shape: "rect",
      rotation: 0,
    },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
  },
  signals: [],
  party: null,
});

type View = "map" | "list" | "all zones";

interface Shown {
  view?: View;
  dots?: boolean;
  tables?: number;
}

async function atFloor(
  [width, height]: readonly [number, number],
  { view = "map", dots = true, tables = 8 }: Shown = {},
) {
  await page.viewport(width, height);
  const zones = [zone("z1", "Dining room", 0), zone("z2", "Terrace", 1)];
  const { el, host } = await mountApp({
    getTill: vi.fn().mockResolvedValue(till),
    listZones: vi.fn().mockResolvedValue(zones),
    getTablesState: vi
      .fn()
      .mockResolvedValue(
        zones.flatMap(({ id }) => Array.from({ length: tables }, (_, at) => table(at + 1, id))),
      ),
    smallScreen: width < 800,
  });
  asPage(host, el);
  await toFloor(el);
  if (view === "all zones") Object.assign(el, { floorAllZones: true });
  await flush(el);
  const controls = shell(el).shadowRoot!;
  if (view === "list" || (view === "all zones" && width < 800))
    controls.querySelector<HTMLElement>("[data-view-toggle]")!.click();
  await flush(el);
  const floor = shell(el).querySelector<TillFloorScreen>("till-floor-screen")!;
  if (!dots) {
    vi.spyOn(floor, "pagingDots").mockReturnValue(nothing as never);
    floor.dispatchEvent(new Event("floor-footer-update", { bubbles: true }));
    await flush(el);
  }
  if (view === "map")
    await expect
      .poll(() => mapOf(floor)?.shadowRoot!.querySelectorAll("[part=table]").length)
      .toBe(tables);
  let last = "";
  await expect
    .poll(async () => {
      await new Promise(requestAnimationFrame);
      const now = JSON.stringify(places(floor));
      const settled = now === last;
      last = now;
      return settled;
    })
    .toBe(true);
  return { el, floor, controls };
}

const mapOf = (floor: TillFloorScreen) => floor.shadowRoot!.querySelector("wt-floor-map");
const boxOf = (floor: TillFloorScreen) =>
  floor.shadowRoot!.querySelector<HTMLElement>(
    '[data-floor-refusal] > wt-banner[variant="floating-dismissible"]',
  );
const barOf = (floor: TillFloorScreen) =>
  boxOf(floor)!.shadowRoot!.querySelector<HTMLElement>("[part=bar]")!;
const words = (floor: TillFloorScreen) =>
  boxOf(floor)!.querySelector('[slot="message"]')!.textContent!.trim();
const closeOf = (floor: TillFloorScreen) =>
  boxOf(floor)!.shadowRoot!.querySelector<HTMLElement>("wt-icon-button")!;

async function refuse(floor: TillFloorScreen, refusal: unknown): Promise<void> {
  Object.assign(floor, { refusal });
  await floor.updateComplete;
  // The box draws its words two frames after it comes.
  await expect
    .poll(() => boxOf(floor)?.querySelector('[slot="message"]')!.checkVisibility())
    .toBe(true);
}

/** Where everything on the floor but the refusal itself is drawn. */
const places = (floor: TillFloorScreen) => {
  const root = floor.shadowRoot!;
  const map = mapOf(floor)?.shadowRoot;
  return [
    ...root.querySelectorAll(".screen > *, .map > *, wt-floor-map, .floor-work, [data-job-table]"),
    ...(map?.querySelectorAll("[part=table]") ?? []),
  ]
    .filter((each) => !each.matches("[data-floor-refusal]"))
    .map((each) => each.getBoundingClientRect().toJSON());
};

const footOf = (controls: ParentNode) =>
  controls.querySelector(".floor-paging-line") ?? controls.querySelector(".floor-bar")!;
const expectAbove = (floor: TillFloorScreen, controls: ParentNode) => {
  const gap =
    footOf(controls).getBoundingClientRect().top - barOf(floor).getBoundingClientRect().bottom;
  expect(Math.abs(gap - 8)).toBeLessThanOrEqual(1);
};

it.each([
  [...PHONE, "map", 8, true],
  [...PHONE, "map", 8, false],
  [...PHONE, "list", 8, true],
  [...PHONE, "all zones", 30, true],
  [844, 390, "map", 8, true],
  [...WIDE, "map", 8, true],
  [...WIDE, "map", 8, false],
  [...WIDE, "all zones", 30, true],
] as const)(
  "floats a refusal 8 px above the paging dots, or the bar, and moves nothing (%i×%i, %s, %i tables, dots: %s)",
  async (width, height, view, tables, dots) => {
    const { floor, controls } = await atFloor([width, height], { view, tables, dots });
    expect(controls.querySelector(".floor-paging-line") !== null).toBe(dots);
    const before = places(floor);
    const scrolled = controls.querySelector(".body")!.scrollHeight;

    await refuse(floor, FIXED);

    expect(words(floor)).toBe(FIXED);
    expect(boxOf(floor)!.getAttribute("role")).toBe("alert");
    expectAbove(floor, controls);
    const { left, right } = barOf(floor).getBoundingClientRect();
    const bar = controls.querySelector(".floor-controls")!.getBoundingClientRect();
    expect([left - bar.left, bar.right - right].map(Math.round)).toEqual([12, 12]);
    expect(places(floor)).toEqual(before);
    expect(controls.querySelector(".body")!.scrollHeight).toBe(scrolled);
  },
);

it("stacks an app refusal above the floor refusal and closes them independently", async () => {
  const { el, floor, controls } = await atFloor(PHONE, { view: "map", tables: 8 });
  await refuse(floor, FIXED);
  Object.assign(el, { errorKey: "held.stale" });
  await flush(el);
  const stack = floor.shadowRoot!.querySelector("[data-floor-refusal]")!;
  const messages = () =>
    [...stack.querySelectorAll("wt-banner")].map((box) => box.textContent!.trim());
  expect(messages()).toEqual([t("held.stale"), FIXED]);
  expect(
    footOf(controls).getBoundingClientRect().top - stack.getBoundingClientRect().bottom,
  ).toBeCloseTo(8, 0);
  await userEvent.click(closeOf(floor));
  await flush(el);
  expect(messages()).toEqual([FIXED]);
  expectAbove(floor, controls);
  await userEvent.click(closeOf(floor));
  await flush(el);
  expect(boxOf(floor)).toBeNull();
});

it("stays above the dots while All zones' list is scrolled", async () => {
  const { floor, controls } = await atFloor([390, 500], { view: "all zones", tables: 30 });
  floor.shadowRoot!.querySelectorAll("details").forEach((each) => (each.open = true));
  const tall = document.createElement("div");
  tall.style.cssText = "flex:none;block-size:900px";
  floor.shadowRoot!.querySelector(".floor-jobs, [data-floor-overview]")!.append(tall);
  await refuse(floor, FIXED);
  const body = controls.querySelector<HTMLElement>(".body")!;
  for (const top of [0, 200, body.scrollHeight]) {
    body.scrollTop = top;
    expectAbove(floor, controls);
  }
  expect(body.scrollTop).toBeGreaterThan(200);
});

it("shows a refusal above the dots while the box can't be reached", async () => {
  const { floor, controls } = await atFloor(PHONE);
  floor.offlineAt = Date.now();
  await refuse(floor, FIXED);
  expectAbove(floor, controls);
  expect(floor.shadowRoot!.querySelector(".first-read-notice")).not.toBeNull();
  await refuse(floor, { booking: BOOKED, move: vi.fn() });
  expect(words(floor)).toBe(BOOKED);
  expectAbove(floor, controls);
});

it("closes with ✕, leaving the focus on the floor", async () => {
  const { floor } = await atFloor(PHONE);
  await refuse(floor, FIXED);
  await userEvent.click(closeOf(floor));
  await expect.poll(() => boxOf(floor)).toBeNull();
  expect(deepActiveElement()).toBe(floor.shadowRoot!.querySelector(".screen"));
});

it("goes at the next action", async () => {
  const { floor, controls } = await atFloor(PHONE);
  await refuse(floor, FIXED);
  await userEvent.click(controls.querySelector("[data-page-previous]")!);
  await expect.poll(() => boxOf(floor)).toBeNull();
});

it("keeps Move the booking as a button inside the box, and moves nothing", async () => {
  for (const size of [PHONE, WIDE]) {
    const { floor, controls } = await atFloor(size);
    const before = places(floor);
    const move = vi.fn();
    await refuse(floor, { booking: BOOKED, move });
    expect(words(floor)).toContain(BOOKED);
    const button = page.elementLocator(boxOf(floor)!).getByRole("button", {
      name: "Move the booking",
    });
    const at = button.element().getBoundingClientRect();
    const box = barOf(floor).getBoundingClientRect();
    expect(at.top).toBeGreaterThanOrEqual(box.top);
    expect(at.bottom).toBeLessThanOrEqual(box.bottom);
    expectAbove(floor, controls);
    expect(places(floor)).toEqual(before);
    await button.click();
    expect(move).toHaveBeenCalledOnce();
    cleanupWidgets();
  }
});

it.each([[320, 700] as const, PHONE, WIDE])(
  "draws Move the booking outlined on its own line, 8 px under the words (%i×%i)",
  async (...size) => {
    const { floor } = await atFloor(size);
    await refuse(floor, { booking: BOOKED, move: vi.fn() });
    const box = boxOf(floor)!;
    const button = box.querySelector("wt-button")!;
    expect(button.variant).toBe("secondary");
    const said = document.createRange();
    said.selectNodeContents(box.querySelector(".error-part")!);
    const lines = [...said.getClientRects()];
    const at = button.getBoundingClientRect();
    expect(Math.round(at.left - lines[0]!.left)).toBe(0);
    const part = box.querySelector(".error-part")!.getBoundingClientRect();
    expect(Math.round(at.top - part.bottom)).toBe(8);
    const middle = ({ top, bottom }: DOMRect) => (top + bottom) / 2;
    const sign = box.shadowRoot!.querySelector("[data-danger-icon]")!.getBoundingClientRect();
    for (const level of [closeOf(floor).getBoundingClientRect(), sign])
      expect(Math.abs(middle(level) - middle(lines[0]!))).toBeLessThanOrEqual(1);
  },
);

/** Drags the first table until the bin shows, and returns what gives the drag up. */
async function dragToBin(floor: TillFloorScreen): Promise<() => void> {
  const table = mapOf(floor)!.shadowRoot!.querySelector("[part=table]")!;
  const at = table.getBoundingClientRect();
  const x = at.left + at.width / 2;
  const y = at.top + at.height / 2;
  const pointer = (target: EventTarget, type: string, over: object = {}) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX: x,
        clientY: y,
        ...over,
      }),
    );
  pointer(table, "pointerdown");
  await new Promise((resolve) => setTimeout(resolve, 600));
  pointer(window, "pointermove", { clientX: x + 30, clientY: y + 60 });
  await expect
    .poll(() => floor.shadowRoot!.querySelector("till-drag-bin")!.getBoundingClientRect().height)
    .toBeGreaterThan(0);
  return () => pointer(window, "pointercancel");
}

it("hides while a drag shows the bin, and comes back when the drag is given up", async () => {
  const { floor } = await atFloor(PHONE);
  floor.canChangeToday = true;
  await refuse(floor, FIXED);
  const shown = () => boxOf(floor)!.checkVisibility({ visibilityProperty: true });
  expect(shown()).toBe(true);
  const giveUp = await dragToBin(floor);
  await expect.poll(shown).toBe(false);
  giveUp();
  await expect.poll(shown).toBe(true);
});

it("an ordinary notice sits where it does with no refusal while the bin hides the box", async () => {
  const { el, floor } = await atFloor(PHONE);
  floor.canChangeToday = true;
  const notice = () => {
    const { left, right, bottom } = el
      .shadowRoot!.querySelector("[data-submitted-toast]")!
      .getBoundingClientRect();
    return { left, right, bottom };
  };
  Object.assign(el, { submittedNotice: "Bill 1 cancelled" });
  await flush(el);
  await expect.poll(() => notice().right).toBeGreaterThan(0);
  const alone = notice();
  await refuse(floor, FIXED);
  await expect.poll(() => notice().bottom).toBeLessThan(alone.bottom);
  const above = notice();
  const giveUp = await dragToBin(floor);
  await expect.poll(notice).toEqual(alone);
  giveUp();
  await expect.poll(notice).toEqual(above);
  expect(words(floor)).toBe(FIXED);
});

it.each([PHONE, WIDE])("an ordinary notice sits 8 px above the box (%i×%i)", async (...size) => {
  const { el, floor } = await atFloor(size);
  const notice = () =>
    el.shadowRoot!.querySelector("[data-submitted-toast]")!.getBoundingClientRect();
  const say = (over: Partial<Record<keyof TillApp | "submittedNotice", string>>) =>
    Object.assign(el, over);
  say({ submittedNotice: "Bill 1 cancelled" });
  await flush(el);
  await expect.poll(() => notice().height).toBeGreaterThan(0);
  const alone = notice().bottom;
  await refuse(floor, FIXED);
  await expect
    .poll(() => Math.round(barOf(floor).getBoundingClientRect().top - notice().bottom))
    .toBe(8);
  await userEvent.click(closeOf(floor));
  await expect.poll(() => notice().bottom).toBe(alone);
});

it.each([PHONE, WIDE])(
  "an ordinary notice takes the box's sides while it shows (%i×%i)",
  async (...size) => {
    const { el, floor } = await atFloor(size);
    const sides = (each: Element) => {
      const { left, right } = each.getBoundingClientRect();
      return [left, right].map(Math.round);
    };
    const notice = el.shadowRoot!.querySelector("[data-submitted-toast]")!;
    Object.assign(el, { submittedNotice: "Bill 1 cancelled" });
    await flush(el);
    const alone = [12, innerWidth - 12];
    await expect.poll(() => sides(notice)).toEqual(alone);
    await refuse(floor, FIXED);
    const box = sides(barOf(floor));
    if (size[0] === WIDE[0]) expect(box).not.toEqual(alone);
    await expect.poll(() => sides(notice)).toEqual(box);
    await page.viewport(size[0] - 40, size[1]);
    await expect.poll(() => sides(barOf(floor))).not.toEqual(box);
    await expect.poll(() => sides(notice)).toEqual(sides(barOf(floor)));
    await page.viewport(...size);
    await expect.poll(() => sides(notice)).toEqual(box);
    await userEvent.click(closeOf(floor));
    await expect.poll(() => sides(notice)).toEqual(alone);
  },
);

it("is gone, with the notices back in their place, on an order opened over the floor", async () => {
  const { el, floor } = await atFloor(PHONE);
  await refuse(floor, FIXED);
  const top = () => parseFloat(el.style.getPropertyValue("--till-floor-refusal-top"));
  await expect.poll(top).toBeGreaterThan(0);
  emit(floor, "open-table", { tableId: "t4", seated: true });
  await expect.poll(() => tableOrder(el)).toBeTruthy();
  expect(floor.isConnected).toBe(false);
  for (const side of ["top", "left", "width"])
    expect(el.style.getPropertyValue(`--till-floor-refusal-${side}`)).toBe("");
});

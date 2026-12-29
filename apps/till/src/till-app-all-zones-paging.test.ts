import { balanceOf } from "../test/bill-pay-app.js";
import { chooseRoom, navigate } from "../test/floor-navigation.js";
import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens, type WtFloorMap } from "@waitron/ui";
import { billOptions, billRow, openPage } from "../test/find-bill-fixtures.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import {
  api as apiStub,
  emit,
  floor,
  flush,
  mountApp,
  shell,
  table,
  till,
  toFloor,
  zone,
} from "../test/party-app-fixture.js";
import type { TableState } from "./api/floor-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { CounterWaitingOrder } from "./api/orders-api.js";
import type { TillApp } from "./till-app.js";
import type { TillShell } from "./widgets/till-shell.js";
import { blurAll, pageAt, resetPage, startCounterBasket } from "./widgets/test-helpers.js";

// The page's own padding reads the tokens from the document, where main.ts applies them.
beforeEach(() => applyTokens(document.documentElement));
afterEach(async () => {
  document.documentElement.removeAttribute("data-wt-theme-root");
  localStorage.clear();
  await resetPage();
});

const zones = [
  { ...zone, id: "z1", name: "Atrium", displayOrder: 0, hasPlan: true },
  { ...zone, id: "z2", name: "Bar", displayOrder: 1, hasPlan: true },
  { ...zone, id: "z3", name: "Patio", displayOrder: 2, hasPlan: true },
];

function tableIn(zoneId: string, at: number, over: Partial<TableState> = {}): TableState {
  return table({
    id: `t${at}`,
    label: String(at),
    zoneId,
    today: {
      placement: { x: 2, y: 3, width: 8, height: 8, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
    ...over,
  });
}
const free = zones.map(({ id }, at) => tableIn(id, at + 1));
const longList = [
  ...free,
  ...Array.from({ length: 40 }, (_, at) =>
    tableIn("z1", at + 10, { condition: "needs_clearing", shortName: String(at + 10) }),
  ),
];

interface Venue {
  /** The device's counters, named for their ids, after its seating areas. */
  counters?: readonly string[];
  /** The device's seating areas, in the device's own order. */
  seating?: readonly string[];
  /** The zones the device has chosen, when not every zone it lists. */
  chosen?: readonly string[];
  api?: Record<string, unknown>;
}

/** What a counter's menu read answers, and when: `hold` keeps every read waiting until it settles,
 * `refuse` fails each read with it. */
const menuReads: { hold?: Promise<void>; refuse?: unknown } = {};
afterEach(() => {
  delete menuReads.hold;
  delete menuReads.refuse;
});

/** The whole till at this size, signed in and showing the floor. */
async function venue(
  width: number,
  height: number,
  tables: TableState[],
  { counters = [], seating = zones.map(({ id }) => id), chosen, api = {} }: Venue = {},
) {
  await pageAt(width, height);
  const phone = width < 640;
  const fixture =
    counters.length === 0
      ? deviceZonesFixture([], seating)
      : deviceZonesFixture(counters, seating, null);
  const named = {
    ...fixture,
    zones: fixture.zones.map((listed) => ({
      ...listed,
      name: zones.find(({ id }) => id === listed.id)?.name ?? listed.name,
    })),
    selectedZoneIds: chosen ?? fixture.selectedZoneIds,
  };
  const { el } = await mountApp(
    {
      getTill: vi.fn(async () => ({
        ...till,
        formFactor: "pos",
        capabilities: ["take-orders", "hand-over-orders"],
      })),
      getDeviceIdentity: vi.fn(async () => ({ deviceId: "phone", formFactor: "pos" })),
      getBillBalance: vi.fn(async (workingOrderId: string) =>
        balanceOf({ workingOrderId, total: "0.00", outstanding: "0.00" }),
      ),
      getDeviceZones: vi.fn(async () => named),
      listZones: vi.fn(async () => [
        ...zones,
        ...counters.map((id, at) => ({
          ...zone,
          id,
          name: id,
          displayOrder: 10 + at,
          serviceMode: "prepay" as const,
        })),
      ]),
      getTablesState: vi.fn(async () => tables),
      ...api,
    },
    { smallScreen: phone },
  );
  const menus = apiStub.listZoneOffers;
  apiStub.listZoneOffers = vi.fn(async (zoneId: string) => {
    await menuReads.hold;
    if (menuReads.refuse !== undefined) throw menuReads.refuse;
    const offers = await menus(zoneId);
    return { ...offers, context: { ...offers.context, zoneId } };
  });
  el.parentElement!.id = "app";
  return el;
}

/** The whole till, signed in and showing All zones on a page of this size. */
async function allZones(
  width: number,
  height: number,
  tables: TableState[],
  counters: readonly string[] = [],
) {
  const el = await venue(width, height, tables, { counters });
  await toFloor(el);
  floor(el)!.setAllZones!(true);
  await vi.waitFor(() => {
    expect(floor(el)!.allZones).toBe(true);
    expect(zoneDots().querySelector("[data-zone-dot]")).toHaveProperty("dataset.current", "");
  });
  const root = floor(el)!.shadowRoot!;
  const controls = shell(el).shadowRoot!;
  function zoneDots() {
    return shell(el).shadowRoot!.querySelector(".floor-zone-dots")!;
  }
  const arrow = (side: "previous" | "next") =>
    controls.querySelector<HTMLButtonElement>(`button[data-page-${side}]`);
  return { el, root, controls, dots: zoneDots(), arrow };
}

const box = (element: Element) => element.getBoundingClientRect();
const sides = ["previous", "next"] as const;

for (const [width, height] of [
  [390, 844],
  [360, 640],
] as const) {
  it(`at ${width}×${height} All zones' rows keep their margins and its arrows stay at the ends of the dots line, clear of every row`, async () => {
    const { el, root, controls, dots, arrow } = await allZones(width, height, longList);
    const rows = [...root.querySelectorAll("[data-floor-overview-zone]")];
    expect(rows).toHaveLength(3);
    const scroller = controls.querySelector<HTMLElement>("main.body")!;
    const extra = document.createElement("div");
    extra.style.height = "1800px";
    root.querySelector("[data-floor-overview]")!.prepend(extra);
    const bar = box(controls.querySelector("[data-floor-bar]")!);
    const places = () =>
      sides.map((side) => {
        const { left, top, right, bottom } = box(arrow(side)!);
        return { left, top, right, bottom };
      });
    const atTop = places();

    for (const end of ["top", "bottom"] as const) {
      scroller.scrollTop = end === "top" ? 0 : scroller.scrollHeight;
      await new Promise(requestAnimationFrame);
      expect(scroller.scrollTop > 0).toBe(end === "bottom");
      expect(places()).toEqual(atTop);
      for (const row of rows) {
        expect([box(row).left, box(row).right]).toEqual([16, scroller.clientWidth - 16]);
      }

      for (const { top } of atTop) expect(box(scroller).bottom).toBeLessThanOrEqual(top);
    }
    expect(box(rows.at(-1)!).bottom).toBeLessThanOrEqual(atTop[0]!.top);
    expect(box(rows.at(-1)!).bottom).toBeGreaterThan(box(scroller).top);

    const [previous, next] = sides.map((side) => arrow(side)!);
    for (const button of [previous!, next!]) {
      const { width: wide, height: high, left, right, top, bottom } = box(button);
      expect([wide, high]).toEqual([44, 44]);
      expect(bottom).toBeLessThanOrEqual(bar.top);
      expect(bar.top - bottom).toBeLessThan(1);
      // On top and reachable where it is drawn.
      expect(controls.elementFromPoint((left + right) / 2, (top + bottom) / 2)).toSatisfy(
        (hit: Element) => button.contains(hit),
      );
    }
    expect(box(previous!).left).toBeCloseTo(12);
    expect(box(next!).right).toBeCloseTo(width - 12);
    const marks = [...dots.querySelectorAll("[data-zone-dot]")].map(box);
    expect((marks[0]!.left + marks.at(-1)!.right) / 2).toBeCloseTo(width / 2);
    expect((marks[0]!.top + marks[0]!.bottom) / 2).toBeCloseTo(
      (box(next!).top + box(next!).bottom) / 2,
    );
    expect(sides.map((side) => arrow(side)!.getAttribute("aria-label"))).toEqual([
      "Previous: Patio",
      "Next: Atrium",
    ]);

    previous!.focus();
    await userEvent.tab();
    expect(controls.activeElement).toBe(next);
    await userEvent.tab();
    expect(controls.activeElement?.closest("[data-floor-bar]")).toBeTruthy();

    await userEvent.click(next!);
    await vi.waitFor(() => expect(floor(el)!.allZones).toBe(false));
    const map = () => floor(el)!.shadowRoot!.querySelector("wt-floor-map")?.fitKey;
    await vi.waitFor(() => expect(map()).toBe("z1"));
    await vi.waitFor(() => expect(arrow("next")?.getAttribute("aria-label")).toBe("Next: Bar"));
    expect(places()).toEqual(atTop);

    floor(el)!.setAllZones!(true);
    await vi.waitFor(() =>
      expect(arrow("previous")?.getAttribute("aria-label")).toBe("Previous: Patio"),
    );
    await userEvent.click(arrow("previous")!);
    await vi.waitFor(() => expect(map()).toBe("z3"));
  });
}

it("draws the icons of All zones' arrows in the muted text colour", async () => {
  const { dots, arrow } = await allZones(390, 844, free);
  const sample = document.createElement("span");
  dots.append(sample);
  const colour = (token: string) => {
    sample.style.color = `var(${token})`;
    return getComputedStyle(sample).color;
  };
  expect(colour("--wt-color-text-muted")).not.toBe(colour("--wt-color-text"));
  for (const side of sides) {
    expect(getComputedStyle(arrow(side)!.querySelector("wt-icon")!).color).toBe(
      colour("--wt-color-text-muted"),
    );
  }
});

it("at 390 px a quiet All zones gives each room its free count", async () => {
  const { root } = await allZones(390, 844, [
    ...free,
    ...[4, 5, 6].map((at) => tableIn("z1", at, { shortName: String(at) })),
  ]);
  expect(
    [...root.querySelectorAll("[data-floor-overview-zone]")].map(
      (row) => row.shadowRoot!.querySelector('[part="hint"]')?.textContent,
    ),
  ).toEqual(["4 free", "1 free", "1 free"]);
});

it("at 1280 px All zones draws its dots and no arrows", async () => {
  const { dots, arrow } = await allZones(1280, 800, longList);
  expect(dots.querySelectorAll("[data-zone-dot]")).toHaveLength(4);
  expect(sides.map((side) => arrow(side)?.checkVisibility() ?? false)).toEqual([false, false]);
  expect(box(dots.parentElement!).height).toBeGreaterThan(0);
});

it("the plan that slid off towards All zones is never back at rest before All zones shows", async () => {
  const { el } = await allZones(390, 844, free);
  el.style.setProperty("--wt-duration-page", "60000ms");
  const screen = floor(el)!;
  screen.reducedMotion = false;
  screen.setAllZones!(false);
  const map = await vi.waitFor(() => {
    const found = screen.shadowRoot!.querySelector<WtFloorMap>("[data-floor-map]");
    expect(found?.fitKey).toBe("z1");
    return found!;
  });
  await map.updateComplete;
  await blurAll();
  await userEvent.keyboard("{ArrowLeft}");
  const content = map.shadowRoot!.querySelector<HTMLElement>(".map-content")!;
  const [slide] = content.getAnimations();
  slide!.currentTime = (slide!.effect!.getTiming().duration as number) - 50;
  const places: number[] = [];
  const look = () => {
    if (map.isConnected)
      places.push(new DOMMatrixReadOnly(getComputedStyle(content).transform).m41);
  };
  const restyled = new MutationObserver(look);
  restyled.observe(content, { attributeFilter: ["style"] });
  look();
  while (map.isConnected) {
    await new Promise(requestAnimationFrame);
    look();
  }
  restyled.disconnect();
  expect(Math.min(...places)).toBeGreaterThan(300);
  expect(screen.allZones).toBe(true);
});

const counterScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen");
const counterList = (el: TillApp) =>
  counterScreen(el)?.shadowRoot?.querySelector("till-counter-floor") ?? null;
/** What the page shows: a counter's list by its zone, All zones, or the room on the map. */
function shown(el: TillApp): string | undefined {
  const list = counterList(el);
  if (list) return list.zoneId;
  const screen = floor(el);
  if (!screen) return undefined;
  return screen.allZones ? ALL : screen.shadowRoot!.querySelector("wt-floor-map")?.fitKey;
}
const ALL = "All zones";
const bar = (el: TillApp) => shell(el).shadowRoot!;
const arrowOf = (el: TillApp, side: "previous" | "next") =>
  bar(el).querySelector<HTMLButtonElement>(`button[data-page-${side}]`);
const arrowNames = (el: TillApp) =>
  sides.map((side) => arrowOf(el, side)?.getAttribute("aria-label") ?? null);
const dotsOf = (el: TillApp) => [...bar(el).querySelectorAll("[data-zone-dot]")];

async function settle(el: TillApp): Promise<void> {
  await flush(el, 6);
  await (shell(el) as TillShell).updateComplete;
}

async function openCounter(el: TillApp, zoneId: string): Promise<void> {
  emit(shell(el), "counter-zone-selected", { zoneId, counterFloor: true });
  await vi.waitFor(() => expect(shown(el)).toBe(zoneId));
  await settle(el);
}

async function openRoom(el: TillApp, zoneId: string): Promise<void> {
  await chooseRoom(el, zoneId);
  await vi.waitFor(() => expect(shown(el)).toBe(zoneId));
  await settle(el);
}

/** A touch swipe `travel` px across that starts on `start`, at (`x`, `y`) or its middle. */
async function swipe(el: TillApp, start: Element, travel: number, at?: { x: number; y: number }) {
  const { left, right, top, bottom } = box(start);
  const { x, y } = at ?? { x: (left + right) / 2, y: (top + bottom) / 2 };
  const pointer = (target: EventTarget, type: string, clientX: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        pointerId: 1,
        pointerType: "touch",
        clientX,
        clientY: y,
      }),
    );
  pointer(start, "pointerdown", x);
  pointer(window, "pointermove", x + travel / 2);
  pointer(window, "pointermove", x + travel);
  pointer(window, "pointerup", x + travel);
  await settle(el);
}

/** The innermost element drawn at the middle of `host`, through its shadow roots. */
function drawnInside(host: Element): Element {
  const { left, right, top, bottom } = box(host);
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  let hit = host;
  while (hit.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

const mapAtRest = (el: TillApp) => {
  const content = floor(el)!
    .shadowRoot!.querySelector("wt-floor-map")!
    .shadowRoot!.querySelector<HTMLElement>(".map-content")!;
  return [content.getAnimations().length, getComputedStyle(content).transform];
};

const waitingOrder = (zoneId: string): CounterWaitingOrder => ({
  items: [],
  id: "wo-1",
  orderNumber: 11,
  label: null,
  status: "settled",
  openedAt: "2026-10-01T10:00:00.000Z",
  settledAt: "2026-10-01T10:01:00.000Z",
  readyAt: null,
  zoneId,
  collectedAt: null,
  total: "18.00",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
});

const espresso: TillProduct = {
  id: "espresso",
  menuItemId: "menu-item-espresso",
  name: "Espresso",
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
  menuId: "cat-default",
  menuName: "Carta",
};

const twoCounters = { counters: ["c1", "c2"] } as const;

it("at 390×844 a counter's list draws the paging dots between New order and the bar, with arrows to the pages either side", async () => {
  const el = await venue(390, 844, free, twoCounters);
  await toFloor(el);
  await openCounter(el, "c1");
  const newOrder = box(counterList(el)!.shadowRoot!.querySelector(".new-order wt-button")!);
  const foot = box(bar(el).querySelector("[data-floor-bar]")!);
  const dots = dotsOf(el);
  expect(dots.map((dot) => dot.hasAttribute("data-current"))).toEqual([
    false,
    false,
    false,
    false,
    true,
    false,
  ]);
  expect(arrowNames(el)).toEqual(["Previous: Patio", "Next: c2"]);
  const [previous, next] = sides.map((side) => arrowOf(el, side)!);
  for (const button of [previous!, next!]) {
    const { width, height, left, right, top, bottom } = box(button);
    expect([width, height]).toEqual([44, 44]);
    expect(top).toBeGreaterThanOrEqual(newOrder.bottom);
    expect(bottom).toBeLessThanOrEqual(foot.top);
    expect(bar(el).elementFromPoint((left + right) / 2, (top + bottom) / 2)).toSatisfy(
      (hit: Element) => button.contains(hit),
    );
  }
  expect(box(previous!).right).toBeLessThanOrEqual(box(dots[0]!).left);
  expect(box(next!).left).toBeGreaterThanOrEqual(box(dots.at(-1)!).right);
  expect(box(previous!).left).toBeCloseTo(12);
  expect(box(next!).right).toBeCloseTo(390 - 12);

  await userEvent.click(next!);
  await vi.waitFor(() => expect(shown(el)).toBe("c2"));
  await vi.waitFor(() => expect(arrowNames(el)).toEqual(["Previous: c1", `Next: ${ALL}`]));
  await userEvent.click(arrowOf(el, "next")!);
  await vi.waitFor(() => expect(shown(el)).toBe(ALL));

  await openCounter(el, "c1");
  await userEvent.click(arrowOf(el, "previous")!);
  await vi.waitFor(() => expect(shown(el)).toBe("z3"));
});

it("a touch swipe on the empty space of a counter's list pages, and one that starts on a row or on New order does not", async () => {
  const el = await venue(390, 844, free, {
    ...twoCounters,
    api: { listCounterWaiting: vi.fn(async () => [waitingOrder("c1")]) },
  });
  await toFloor(el);
  await openCounter(el, "c1");
  const list = counterList(el)!;
  const area = list.shadowRoot!.querySelector<HTMLElement>(".list")!;
  expect(getComputedStyle(area).touchAction).toBe("pan-y");
  const row = await vi.waitFor(() => {
    const found = list.shadowRoot!.querySelector("till-counter-waiting");
    expect(found).not.toBeNull();
    return found!;
  });
  await row.updateComplete;
  const newOrder = list.shadowRoot!.querySelector(".new-order wt-button")!;
  for (const start of [drawnInside(row), drawnInside(newOrder)]) {
    await swipe(el, start, -120);
    expect(shown(el)).toBe("c1");
  }

  const x = box(area).left + box(area).width / 2;
  const y = box(area).bottom - 20;
  const empty = list.shadowRoot!.elementFromPoint(x, y)!;
  expect(row.contains(empty) || area.contains(empty)).toBe(true);
  expect(row.contains(empty)).toBe(false);
  await swipe(el, empty, -120, { x, y });
  await vi.waitFor(() => expect(shown(el)).toBe("c2"));
  await swipe(el, counterList(el)!.shadowRoot!.querySelector(".list")!, 120, {
    x,
    y,
  });
  await vi.waitFor(() => expect(shown(el)).toBe("c1"));
});

it("the counter's order screen, after New order, draws no paging dots", async () => {
  const el = await venue(390, 844, free, twoCounters);
  await toFloor(el);
  await openCounter(el, "c1");
  expect(dotsOf(el)).toHaveLength(6);
  await startCounterBasket(el);
  await vi.waitFor(() => expect(counterScreen(el)!.hasAttribute("data-counter-floor")).toBe(false));
  await settle(el);
  expect(bar(el).querySelector(".floor-zone-dots")).toBeNull();
  expect(arrowNames(el)).toEqual([null, null]);
});

it("a page into a counter refused because the basket has items leaves the room at rest, with the refusal's own words", async () => {
  const el = await venue(390, 844, free, twoCounters);
  await toFloor(el);
  await openCounter(el, "c2");
  await startCounterBasket(el);
  const { store } = counterScreen(el)!;
  expect(bar(el).querySelector("[data-floor-zone]")).toBeNull();
  emit(shell(el), "select-floor-zone", "z3");
  await vi.waitFor(() => expect(shown(el)).toBe("z3"));
  store.addProduct(espresso, "1");
  await settle(el);
  expect(arrowNames(el)[1]).toBe("Next: c1");

  await userEvent.click(arrowOf(el, "next")!);
  await settle(el);
  expect(appRefusal(el)?.closest('[role="alert"]')?.textContent?.trim()).toBe(
    "Could not change zones because the basket has items.",
  );
  expect(shown(el)).toBe("z3");
  expect(mapAtRest(el)).toEqual([0, "none"]);
});

it("a page into a counter whose menus fail to load leaves the room at rest, with the load refusal's words", async () => {
  const el = await venue(390, 844, free, twoCounters);
  await toFloor(el);
  await openRoom(el, "z3");
  menuReads.refuse = new TypeError("Failed to fetch");

  await userEvent.click(arrowOf(el, "next")!);
  await settle(el);
  expect(appRefusal(el)?.textContent).toContain("Could not load menus for this zone");
  expect(shown(el)).toBe("z3");
  expect(mapAtRest(el)).toEqual([0, "none"]);
});

it("two quick pages from the last room count from the room still shown, so the first counter's list opens once", async () => {
  const el = await venue(390, 844, free, twoCounters);
  await toFloor(el);
  await openRoom(el, "z3");
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  let opened = 0;
  const watch = new MutationObserver((changes) => {
    for (const { addedNodes } of changes)
      for (const node of addedNodes)
        if (node instanceof Element && node.matches("till-counter-screen")) opened += 1;
  });
  watch.observe(el.shadowRoot!, { childList: true, subtree: true });
  onTestFinished(() => watch.disconnect());

  await userEvent.click(arrowOf(el, "next")!);
  await settle(el);
  await userEvent.click(arrowOf(el, "next")!);
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.map(([zoneId]) => zoneId)).toEqual([
    "c1",
    "c1",
  ]);
  expect(shown(el)).toBe("z3");
  release();
  await vi.waitFor(() => expect(shown(el)).toBe("c1"));
  await settle(el);
  expect(shown(el)).toBe("c1");
  expect(opened).toBe(1);
});

it("pages only through the zones the device has chosen", async () => {
  const el = await venue(390, 844, free, { ...twoCounters, chosen: ["z1", "z3", "c1"] });
  await toFloor(el);
  await openCounter(el, "c1");
  expect(dotsOf(el)).toHaveLength(4);
  expect(arrowNames(el)).toEqual(["Previous: Patio", `Next: ${ALL}`]);
});

it("two counters and no seating area page between the two, with no All zones", async () => {
  const el = await venue(390, 844, [], { ...twoCounters, seating: [] });
  await toFloor(el);
  await openCounter(el, "c1");
  expect(dotsOf(el)).toHaveLength(2);
  expect(arrowNames(el)).toEqual(["Previous: c2", "Next: c2"]);
  await blurAll();
  await userEvent.keyboard("{ArrowLeft}");
  await vi.waitFor(() => expect(shown(el)).toBe("c2"));
});

it("one counter alone draws no paging line", async () => {
  const el = await venue(390, 844, [], { counters: ["c1"], seating: [] });
  await toFloor(el);
  await openCounter(el, "c1");
  expect(bar(el).querySelector(".floor-zone-dots")).toBeNull();
  expect(arrowNames(el)).toEqual([null, null]);
});

it("runs the seating areas in name order on the counter's loop, as on the floor's", async () => {
  const el = await venue(390, 844, free, { ...twoCounters, seating: ["z3", "z1", "z2"] });
  await toFloor(el);
  await openRoom(el, "z3");
  expect(arrowNames(el)).toEqual(["Previous: Bar", "Next: c1"]);
  await openCounter(el, "c1");
  expect(arrowNames(el)).toEqual(["Previous: Patio", "Next: c2"]);
  await openCounter(el, "c2");
  await userEvent.click(arrowOf(el, "next")!);
  await vi.waitFor(() => expect(shown(el)).toBe(ALL));
  await settle(el);
  expect(arrowNames(el)).toEqual(["Previous: c2", "Next: Atrium"]);
});

it("at 1024×768 a counter's list draws its dots without arrows, and Right opens the next counter", async () => {
  const el = await venue(1024, 768, free, twoCounters);
  await toFloor(el);
  await openCounter(el, "c1");
  const dots = dotsOf(el);
  expect(dots).toHaveLength(6);
  expect(box(dots[0]!.parentElement!).height).toBeGreaterThan(0);
  expect(sides.map((side) => arrowOf(el, side)?.checkVisibility() ?? false)).toEqual([
    false,
    false,
  ]);
  await blurAll();
  await userEvent.keyboard("{ArrowRight}");
  await vi.waitFor(() => expect(shown(el)).toBe("c2"));
});

it("at 1024×768 a counter's menus that arrive after Left has paged back to the room leave the room shown", async () => {
  const el = await venue(1024, 768, free, twoCounters);
  await toFloor(el);
  await openCounter(el, "c1");
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  await blurAll();
  await userEvent.keyboard("{ArrowRight}");
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.at(-1)?.[0]).toBe("c2");
  expect(shown(el)).toBe("c1");

  await userEvent.keyboard("{ArrowLeft}");
  await vi.waitFor(() => expect(shown(el)).toBe("z3"));
  release();
  await vi.mocked(apiStub.listZoneOffers).mock.results.at(-1)!.value;
  await settle(el);
  expect(shown(el)).toBe("z3");
  expect(counterScreen(el)).toBeNull();
});

it("at 1024×768 a room picked from All zones while a counter's menus load stays shown when they arrive", async () => {
  const el = await venue(1024, 768, free, twoCounters);
  await toFloor(el);
  await openRoom(el, "z3");
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  emit(shell(el), "counter-zone-selected", { zoneId: "c1", counterFloor: true });
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.at(-1)?.[0]).toBe("c1");

  await openRoom(el, "z1");
  release();
  await vi.mocked(apiStub.listZoneOffers).mock.results.at(-1)!.value;
  await settle(el);
  expect(shown(el)).toBe("z1");
  expect(counterScreen(el)).toBeNull();
});

/** The till on its first room at 1024×768, its slides lasting a minute so a test ends them itself. */
async function slowSlides() {
  const el = await venue(1024, 768, free, twoCounters);
  await toFloor(el);
  await openRoom(el, "z1");
  el.style.setProperty("--wt-duration-page", "60000ms");
  floor(el)!.reducedMotion = false;
  await settle(el);
  const content = () =>
    floor(el)!
      .shadowRoot!.querySelector("wt-floor-map")!
      .shadowRoot!.querySelector<HTMLElement>(".map-content")!;
  const finishSlides = async () => {
    for (const slide of content().getAnimations()) slide.finish();
    // A finished animation's `finish` event, which runs what the slide opens, fires a frame later.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await settle(el);
  };
  return { el, finishSlides };
}

it("at 1024×768 a second Left while the first room slides towards All zones opens the last counter, the room back at rest", async () => {
  const { el, finishSlides } = await slowSlides();
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  await blurAll();
  await userEvent.keyboard("{ArrowLeft}");
  await settle(el);
  await userEvent.keyboard("{ArrowLeft}");
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.at(-1)?.[0]).toBe("c2");

  await finishSlides();
  expect(shown(el)).toBe("z1");
  expect(mapAtRest(el)).toEqual([0, "none"]);
  release();
  await vi.waitFor(() => expect(shown(el)).toBe("c2"));
});

it("at 1024×768 a counter's menus that arrive while Left slides the room towards All zones open nothing", async () => {
  const { el, finishSlides } = await slowSlides();
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  emit(shell(el), "counter-zone-selected", { zoneId: "c1", counterFloor: true });
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.at(-1)?.[0]).toBe("c1");
  await blurAll();
  await userEvent.keyboard("{ArrowLeft}");
  await settle(el);

  release();
  await vi.mocked(apiStub.listZoneOffers).mock.results.at(-1)!.value;
  await settle(el);
  expect(counterScreen(el)).toBeNull();
  await finishSlides();
  expect(shown(el)).toBe(ALL);
});

it("at 1024×768 a counter's menus that arrive after Right has brought a sliding room back open nothing", async () => {
  const { el, finishSlides } = await slowSlides();
  await blurAll();
  await userEvent.keyboard("{ArrowLeft}");
  await settle(el);
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  emit(shell(el), "counter-zone-selected", { zoneId: "c1", counterFloor: true });
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.at(-1)?.[0]).toBe("c1");
  await userEvent.keyboard("{ArrowRight}");
  await settle(el);

  release();
  await vi.mocked(apiStub.listZoneOffers).mock.results.at(-1)!.value;
  await settle(el);
  expect(counterScreen(el)).toBeNull();
  await finishSlides();
  expect(shown(el)).toBe("z1");
  expect(mapAtRest(el)).toEqual([0, "none"]);
});

it("at 1024×768 a counter chosen while Left slides the room towards All zones opens once its menus arrive after the slide", async () => {
  const { el, finishSlides } = await slowSlides();
  await blurAll();
  await userEvent.keyboard("{ArrowLeft}");
  await settle(el);
  let release!: () => void;
  menuReads.hold = new Promise((resolve) => (release = resolve));
  emit(shell(el), "counter-zone-selected", { zoneId: "c1", counterFloor: true });
  await settle(el);
  expect(vi.mocked(apiStub.listZoneOffers).mock.calls.at(-1)?.[0]).toBe("c1");
  await finishSlides();
  release();
  await vi.mocked(apiStub.listZoneOffers).mock.results.at(-1)!.value;
  await settle(el);
  expect(shown(el)).toBe("c1");
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
] as const) {
  it(`at ${width}×${height} All zones' room and counter rows sit 16 px from the screen's edges`, async () => {
    const far = {
      ...free[1]!.today!,
      placement: { ...free[1]!.today!.placement!, x: 90 },
    };
    const { root, controls } = await allZones(
      width,
      height,
      [...free, tableIn("z2", 4, { today: far })],
      ["c1"],
    );
    const cards = [...root.querySelectorAll("[data-floor-overview] wt-choice-tile")];
    expect(cards).toHaveLength(4);
    // Where a scrollbar takes room, as in Chromium on Linux, the page ends where that room starts.
    const pageWidth = controls.querySelector<HTMLElement>("main.body")!.clientWidth;
    expect([width, width - 15]).toContain(pageWidth);
    for (const card of cards)
      expect([box(card).left, box(card).right]).toEqual([16, pageWidth - 16]);
    const rooms = root.querySelectorAll("[data-floor-overview-zone]");
    expect(box(cards[0]!).height).toBe(56);
    expect(box(rooms[0]!).height).toBe(56);
    expect(box(rooms[1]!).top - box(rooms[0]!).bottom).toBeCloseTo(8);
  });
}

it("a wide till with only one counter can open Bills and return home", async () => {
  const el = await venue(1024, 768, [], { counters: ["c1"], seating: [] });
  await toFloor(el);
  await vi.waitFor(() => expect(counterScreen(el)).not.toBeNull());
  await navigate(el, "Bills");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeVisible(),
  );
  expect(dotsOf(el).filter((dot) => dot.getBoundingClientRect().width > 0)).toHaveLength(0);
  await navigate(el, "Tables");
  await vi.waitFor(() =>
    expect(
      floor(el)!.shadowRoot!.querySelector('[data-floor-overview-counter="c1"]'),
    ).not.toBeNull(),
  );
});

it("opens Bills from a room and returns to All zones with Tables", async () => {
  const { el, arrow } = await allZones(360, 640, free);
  await userEvent.click(arrow("next")!);
  await vi.waitFor(() => expect(floor(el)!.allZones).toBe(false));
  await navigate(el, "Bills");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeVisible(),
  );
  await navigate(el, "Tables");
  await vi.waitFor(() => expect(floor(el)!.allZones).toBe(true));
  expect(floor(el)!.shadowRoot!.querySelector("[data-floor-overview-zone]")).toBeVisible();
});

it("opens the searchable Bills page directly from All zones", async () => {
  const el = await venue(390, 844, free, {
    api: {
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listTransactions: vi.fn().mockResolvedValue(openPage([])),
    },
  });
  await toFloor(el);
  await navigate(el, "Bills");
  const screen = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector("till-find-bill-screen");
    expect(found).not.toBeNull();
    return found!;
  });
  await screen.updateComplete;
  expect(screen.shadowRoot!.querySelector('wt-input[name="search"]')).toBeVisible();
  expect(screen.shadowRoot!.querySelector("wt-top-bar")!.heading).toBe("Bills");
  expect(screen.shadowRoot!.querySelector("wt-full-screen-panel")!.bodyLabel).toBe("Bills");
});

it.each([
  [390, false, null, false],
  [1280, false, null, false],
  [390, true, null, false],
  [1280, true, null, false],
  [390, false, { countedPending: true }, false],
  [390, false, { collectionStatus: "waiting_for_payment" }, false],
  [390, false, null, true],
  [1280, true, null, true],
] as const)(
  "placed order in Bills at %i px, paused %s, payment %j, ready %s",
  async (width, paused, payment, ready) => {
    const sent = {
      ...waitingOrder("c1"),
      status: "placed",
      settledAt: null,
      serviceMode: "ticket_then_pay",
      label: "Joe",
    };
    if (ready) sent.counts = { ...sent.counts, waiting: 0, ready: 1 };
    const bill = billRow({
      workingOrderId: sent.id,
      zoneId: "c1",
      tables: [],
      orderNumber: 11,
      label: "Joe",
      orderStatus: "placed",
      state: "unpaid",
      paid: "0.00",
      total: sent.total,
      stillOwed: sent.total,
    });
    const retrievePlacedOrder = vi.fn().mockResolvedValue({
      ...sent,
      revision: 0,
      discounts: [],
      lines: [],
      kitchenNote: {
        scope: { workingOrderId: sent.id },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
    });
    const formFactor = width === 390 ? "pos" : "till";
    const el = await venue(width, 844, free, {
      counters: ["c1"],
      api: {
        getTill: vi.fn(async () => ({
          ...till,
          formFactor,
          capabilities: ["take-orders", "hand-over-orders"],
        })),
        getDeviceIdentity: vi.fn(async () => ({ deviceId: "device", formFactor })),
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          notices: paused
            ? [
                {
                  owner: "box-clock",
                  key: "clock.unconfirmed",
                  code: "clock.unconfirmed",
                  severity: "error",
                  params: { agreed: 1, cause: "start" },
                },
              ]
            : [],
        }),
        listCounterWaiting: vi.fn(async () => [sent]),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listTransactions: vi.fn().mockResolvedValue(openPage([bill])),
        getFindBill: vi.fn().mockResolvedValue({ ...bill, ...payment }),
        retrievePlacedOrder,
      },
    });
    await toFloor(el);
    floor(el)!.setAllZones!(true);
    await vi.waitFor(() => expect(floor(el)!.allZones).toBe(true));
    await navigate(el, "Bills");
    const row = () =>
      el
        .shadowRoot!.querySelector("till-find-bill-screen")
        ?.shadowRoot?.querySelector<HTMLElement>('[data-bill="wo-1"]');
    await vi.waitFor(() => expect(row()).toBeVisible());
    expect(row()!.querySelector(".place")?.textContent?.trim()).toContain("11 · Joe");
    expect(row()!.textContent).not.toContain("Paid");
    await userEvent.click(row()!);
    if (payment) {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).not.toBeNull(),
      );
      expect(retrievePlacedOrder).not.toHaveBeenCalled();
      return;
    }
    await vi.waitFor(() =>
      expect(retrievePlacedOrder).toHaveBeenCalledWith("wo-1", expect.anything()),
    );
    await vi.waitFor(() => expect(counterScreen(el)?.store.id).toBe("wo-1"));
  },
);

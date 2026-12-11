import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { deviceZonesFixture } from "../test/device-zones.js";
import { floor, mountApp, shell, table, till, toFloor, zone } from "../test/party-app-fixture.js";
import type { TableState } from "./api/floor-api.js";
import { blurAll, pageAt, resetPage } from "./widgets/test-helpers.js";

// The page's own padding reads the tokens from the document, where main.ts applies them.
beforeEach(() => applyTokens(document.documentElement));
afterEach(async () => {
  document.documentElement.removeAttribute("data-wt-theme-root");
  await resetPage();
});

const zones = [
  { ...zone, id: "z1", name: "Terrace", displayOrder: 0, hasPlan: true },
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

/** The whole till, signed in and showing All zones on a page of this size. */
async function allZones(width: number, height: number, tables: TableState[]) {
  await pageAt(width, height);
  const phone = width < 640;
  const { el } = await mountApp(
    {
      getTill: vi.fn(async () => ({
        ...till,
        formFactor: "pos",
        capabilities: ["take-orders", "hand-over-orders"],
      })),
      getDeviceIdentity: vi.fn(async () => ({ deviceId: "phone", formFactor: "pos" })),
      getDeviceZones: vi.fn(async () =>
        deviceZonesFixture(
          [],
          zones.map(({ id }) => id),
        ),
      ),
      listZones: vi.fn(async () => zones),
      getTablesState: vi.fn(async () => tables),
    },
    { smallScreen: phone },
  );
  el.parentElement!.id = "app";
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
  it(`at ${width}×${height} All zones' rows run edge to edge and its arrows stay at the ends of the dots line, clear of every row`, async () => {
    const { el, root, controls, dots, arrow } = await allZones(width, height, longList);
    const rows = [...root.querySelectorAll(".floor-job, .floor-job-tables")];
    expect(rows.length).toBeGreaterThan(40);
    const scroller = controls.querySelector<HTMLElement>("main.body")!;
    expect(scroller.scrollHeight).toBeGreaterThan(2 * scroller.clientHeight);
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
        expect([box(row).left, box(row).right]).toEqual([0, width]);
      }
      const visibleRows = rows.filter((row) => box(row).top < box(scroller).bottom);
      expect(visibleRows.length).toBeGreaterThan(5);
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
      "Next: Terrace",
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

it("at 390 px a quiet All zones gives its one sentence the page's width, less its own margins", async () => {
  const { root } = await allZones(390, 844, [
    ...free,
    ...[4, 5, 6].map((at) => tableIn("z1", at, { shortName: String(at) })),
  ]);
  const sentence = root.querySelector("[data-floor-calm] p")!;
  expect(sentence.textContent?.trim()).toBe("0 tables seated, nothing needed. 6 tables free.");
  expect([box(sentence).left, box(sentence).right]).toEqual([16, 390 - 16]);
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
    const found = screen.shadowRoot!.querySelector("wt-floor-map");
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

import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import type { WtFloorMap } from "@waitron/ui";
import { blurAll, cleanupWidgets, mountWidget, resizeTestWindow } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../widgets/till-shell.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";

function zone(id: string, name: string, displayOrder: number): FloorZone {
  return {
    id,
    name,
    displayOrder,
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: true,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
  };
}

function table(id: string, zoneId: string): TableState {
  return {
    id,
    label: id.slice(1),
    shortName: id.slice(1),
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
      placement: { x: 2, y: 3, width: 8, height: 8, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
    signals: [],
    party: null,
  };
}

const zones = [
  zone("z1", "Terrace", 0),
  zone("z2", "Bar", 1),
  zone("z3", "Patio", 2),
  { ...zone("counter", "Counter", 3), serviceMode: "prepay" as const },
];
const tables = [table("t1", "z1"), table("t2", "z2"), table("t3", "z3")];

async function mount(
  over: Partial<TillFloorScreen> = {},
  offerAllZones = true,
): Promise<TillFloorScreen> {
  const { el: shell } = await mountWidget<TillShell>("till-shell", { activeScreen: "floor" });
  const el = document.createElement("till-floor-screen");
  Object.assign(el, { useFloorFooter: true, tablesAnswered: true, zones, tables, ...over });
  if (offerAllZones)
    el.setAllZones = (all) => {
      el.allZones = all;
    };
  shell.append(el);
  await el.updateComplete;
  await shell.updateComplete;
  return el;
}

afterEach(cleanupWidgets);

const seating = zones.filter(({ serviceMode }) => serviceMode === "table_tab");
const counterCards: CounterZoneSummary[] = [
  { id: "c1", name: "Front", ready: [], preparing: 0, parked: 0 },
  { id: "c2", name: "Window", ready: [], preparing: 0, parked: 0 },
];
/** The counters the shell is asked to open, and whether the shell itself asked. */
function countersOpened(el: TillFloorScreen): unknown[] {
  const shell = el.closest("till-shell")!;
  const opened: unknown[] = [];
  shell.addEventListener("counter-zone-selected", (event) =>
    opened.push({ ...(event as CustomEvent).detail, fromShell: event.target === shell }),
  );
  return opened;
}

const ALL = "All zones";
/** What the screen shows: All zones, or the zone the map is showing. */
const shown = (el: TillFloorScreen) =>
  el.allZones ? ALL : el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")?.fitKey;
const mapOf = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map[data-floor-map]")!;
const screenOf = (el: TillFloorScreen) => el.shadowRoot!.querySelector<HTMLElement>(".screen")!;
/** The shell's, where the arrows stand at the ends of the dots line. */
const controlsOf = (el: TillFloorScreen) => el.closest("till-shell")!.shadowRoot!;
const arrow = (root: ShadowRoot, side: "previous" | "next") =>
  root.querySelector<HTMLButtonElement>(`button[part="page-hint"][data-page-${side}]`);

function pointer(
  target: EventTarget,
  type: string,
  x: number,
  y: number,
  pointerType = "touch",
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId: 1,
      pointerType,
      clientX: x,
      clientY: y,
    }),
  );
}

async function swipeOn(
  el: TillFloorScreen,
  start: Element,
  travel: number,
  pointerType?: string,
): Promise<void> {
  const { left, right, top, bottom } = start.getBoundingClientRect();
  const x = (left + right) / 2;
  const y = (top + bottom) / 2;
  pointer(start, "pointerdown", x, y, pointerType);
  pointer(window, "pointermove", x + travel / 2, y, pointerType);
  pointer(window, "pointermove", x + travel, y, pointerType);
  pointer(window, "pointerup", x + travel, y, pointerType);
  await el.updateComplete;
}

const background = (el: TillFloorScreen) => mapOf(el).shadowRoot!.querySelector('[role="group"]')!;

type Way = "arrow" | "key" | "swipe";
async function step(el: TillFloorScreen, direction: -1 | 1, way: Way): Promise<void> {
  if (way === "key") {
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard(direction < 0 ? "{ArrowLeft}" : "{ArrowRight}");
  } else if (way === "arrow") {
    await userEvent.click(arrow(controlsOf(el), direction < 0 ? "previous" : "next")!);
  } else {
    const start = el.allZones ? screenOf(el) : background(el);
    await swipeOn(el, start, direction < 0 ? 120 : -120);
  }
  await settled(el);
}

/** Waits for the plan on screen to finish sliding, for its finish event a frame on, and for what it
 * opens. */
async function settled(el: TillFloorScreen): Promise<void> {
  const map = el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map[data-floor-map]");
  if (map)
    await Promise.all(
      contentOf(map)
        .getAnimations()
        .map(({ finished }) => finished),
    );
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
}

/** A key press takes a trip through the test runner, which a slide at its own pace can outrun. */
const slowSlides = (el: HTMLElement) => el.style.setProperty("--wt-duration-page", "60000ms");

const contentOf = (map: WtFloorMap) => map.shadowRoot!.querySelector<HTMLElement>(".map-content")!;
const previewOf = (map: WtFloorMap) =>
  map.shadowRoot!.querySelector<HTMLElement>("[data-swipe-preview]");
const pageMs = (map: WtFloorMap) =>
  parseFloat(getComputedStyle(map).getPropertyValue("--wt-duration-page"));
const slideOf = (map: WtFloorMap) => {
  const [slide, ...extra] = contentOf(map).getAnimations();
  expect(extra).toEqual([]);
  const effect = slide!.effect as KeyframeEffect;
  return {
    slide: slide!,
    frames: effect.getKeyframes().map(({ transform }) => transform),
    duration: effect.getTiming().duration as number,
  };
};

describe("till-floor-screen: All zones is a page in the zone cycle", () => {
  for (const way of ["arrow", "key", "swipe"] as const) {
    it(`by ${way}, next from the last zone opens All zones and next again the first zone`, async () => {
      await resizeTestWindow(390, 844);
      const el = await mount({ selectedZoneId: "z3" });
      expect(shown(el)).toBe("z3");
      await step(el, 1, way);
      expect(shown(el)).toBe(ALL);
      await step(el, 1, way);
      expect(shown(el)).toBe("z1");
    });

    it(`by ${way}, previous from the first zone opens All zones and previous again the last zone`, async () => {
      await resizeTestWindow(390, 844);
      const el = await mount({ selectedZoneId: "z1" });
      await step(el, -1, way);
      expect(shown(el)).toBe(ALL);
      await step(el, -1, way);
      expect(shown(el)).toBe("z3");
    });
  }

  it("names All zones and the counters on the arrows and the swipe previews", async () => {
    const el = await mount({ selectedZoneId: "z1", zones: seating, counterCards });
    const swipes = mapOf(el).swipeZones;
    expect([swipes?.previous?.name, swipes?.next?.name]).toEqual([ALL, "Bar"]);
    expect(swipes?.previous?.tables).toEqual([]);
    expect(arrow(controlsOf(el), "previous")?.getAttribute("aria-label")).toBe(
      "Previous: All zones",
    );
    el.allZones = true;
    await el.updateComplete;
    await el.closest("till-shell")!.updateComplete;
    expect(arrow(controlsOf(el), "previous")?.getAttribute("aria-label")).toBe("Previous: Window");
    expect(arrow(controlsOf(el), "next")?.getAttribute("aria-label")).toBe("Next: Terrace");
    el.allZones = false;
    el.selectedZoneId = "z3";
    await el.updateComplete;
    await el.closest("till-shell")!.updateComplete;
    const last = mapOf(el).swipeZones;
    expect([last?.previous?.name, last?.next?.name]).toEqual(["Bar", "Front"]);
    expect(last?.next?.tables).toEqual([]);
    expect(arrow(controlsOf(el), "next")?.getAttribute("aria-label")).toBe("Next: Front");
  });

  for (const way of ["arrow", "key", "swipe"] as const) {
    it(`by ${way}, next from the last room opens the first counter's list, with the room left at rest`, async () => {
      await resizeTestWindow(390, 844);
      const el = await mount({ selectedZoneId: "z3", zones: seating, counterCards });
      const opened = countersOpened(el);
      const slideAway = vi.spyOn(mapOf(el), "slideAway");
      if (way === "swipe") {
        await swipeOn(el, background(el), -120);
        // Left to the map, the room slides back from where the finger let go.
        expect(contentOf(mapOf(el)).getAnimations()).toHaveLength(1);
        await settled(el);
      } else await step(el, 1, way);
      expect(opened).toEqual([{ zoneId: "c1", counterFloor: true, fromShell: true }]);
      expect([shown(el), el.allZones]).toEqual(["z3", false]);
      expect(slideAway).not.toHaveBeenCalled();
      expect(contentOf(mapOf(el)).getAnimations()).toEqual([]);
      expect(contentOf(mapOf(el)).style.transform).toBe("");
      expect(getComputedStyle(contentOf(mapOf(el))).transform).toBe("none");
    });
  }

  it("previous from All zones opens the last counter's list", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ allZones: true, zones: seating, counterCards });
    const opened = countersOpened(el);
    await step(el, -1, "key");
    expect(opened).toEqual([{ zoneId: "c2", counterFloor: true, fromShell: true }]);
    expect(shown(el)).toBe(ALL);
  });

  it("with All zones not offered, next from the last room opens the first counter's list", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z3", zones: seating, counterCards }, false);
    expect(arrow(controlsOf(el), "next")?.getAttribute("aria-label")).toBe("Next: Front");
    const opened = countersOpened(el);
    await step(el, 1, "arrow");
    expect(opened).toEqual([{ zoneId: "c1", counterFloor: true, fromShell: true }]);
    el.selectedZoneId = "z1";
    await el.updateComplete;
    await el.closest("till-shell")!.updateComplete;
    expect(arrow(controlsOf(el), "previous")?.getAttribute("aria-label")).toBe("Previous: Window");
  });

  it("counts All zones, the rooms and the counters in the paging dots", async () => {
    const el = await mount({ selectedZoneId: "z2", zones: seating, counterCards });
    const dots = document.createElement("div");
    document.body.append(dots);
    try {
      render(el.pagingDots(), dots);
      const all = [...dots.querySelectorAll("[data-zone-dot]")];
      expect(all.map((dot) => dot.hasAttribute("data-current"))).toEqual([
        false,
        false,
        true,
        false,
        false,
        false,
      ]);
    } finally {
      dots.remove();
    }
  });

  it("a counter that reaches the floor as a zone stays out of the cycle: Left and Right never reach it", async () => {
    const shownZones: string[] = [];
    const el = await mount({
      selectedZoneId: "counter",
      onZoneShown: ({ id }) => shownZones.push(id),
    });
    const opened = countersOpened(el);
    expect(shownZones).toEqual(["counter"]);
    (document.activeElement as HTMLElement | null)?.blur();
    for (const key of ["{ArrowRight}", "{ArrowLeft}"]) {
      await userEvent.keyboard(key);
      await el.updateComplete;
      expect(el.allZones).toBe(false);
      expect(shownZones).toEqual(["counter"]);
    }
    el.selectedZoneId = "z3";
    await el.updateComplete;
    const seen: (string | undefined)[] = [];
    for (let press = 0; press < 8; press++) {
      await step(el, 1, "key");
      seen.push(shown(el));
    }
    expect(seen).toEqual([ALL, "z1", "z2", "z3", ALL, "z1", "z2", "z3"]);
    expect(opened).toEqual([]);
  });

  it("counts All zones as the first of the paging dots", async () => {
    const el = await mount({ allZones: true });
    const dots = document.createElement("div");
    document.body.append(dots);
    try {
      render(el.pagingDots(), dots);
      const all = [...dots.querySelectorAll("[data-zone-dot]")];
      expect(all).toHaveLength(4);
      expect(all.map((dot) => dot.hasAttribute("data-current"))).toEqual([
        true,
        false,
        false,
        false,
      ]);
      expect(dots.querySelector("[aria-live]")?.textContent?.trim()).toBe(ALL);
    } finally {
      dots.remove();
    }
  });

  it("a mouse drag pages into and out of All zones", async () => {
    await resizeTestWindow(1280, 800);
    const el = await mount({ selectedZoneId: "z3", reducedMotion: true });
    await swipeOn(el, background(el), -120, "mouse");
    expect(shown(el)).toBe(ALL);
    await swipeOn(el, screenOf(el), -120, "mouse");
    expect(shown(el)).toBe("z1");
  });

  it("a swipe that starts on a zone card or is too short leaves All zones open", async () => {
    await resizeTestWindow(1280, 800);
    const el = await mount({ allZones: true, wideFloor: true });
    const card = el.shadowRoot!.querySelector("[data-floor-overview-zone]")!;
    await swipeOn(el, card, -120);
    expect(shown(el)).toBe(ALL);
    await swipeOn(el, screenOf(el), -20);
    expect(shown(el)).toBe(ALL);
    await swipeOn(el, screenOf(el), -120);
    expect(shown(el)).toBe("z1");
  });

  it("a swipe that starts in a window leaves All zones open", async () => {
    await resizeTestWindow(1280, 800);
    const el = await mount({
      allZones: true,
      wideFloor: true,
      tables: [{ ...tables[0]!, condition: "needs_clearing" }, ...tables.slice(1)],
    });
    (el as unknown as { clearing: TableState | null }).clearing = el.tables[0]!;
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("wt-dialog[open]")!;
    for (const part of [dialog.firstElementChild!, dialog.shadowRoot!.querySelector("dialog")!])
      await swipeOn(el, part, -120, "mouse");
    expect(shown(el)).toBe(ALL);

    (el as unknown as { clearing: TableState | null }).clearing = null;
    await el.updateComplete;
    await swipeOn(el, screenOf(el), -120, "mouse");
    expect(shown(el)).toBe("z1");
  });

  it("keeps All zones out of the cycle where the zone sheet does not offer it", async () => {
    const el = await mount({ selectedZoneId: "z3" }, false);
    const swipes = mapOf(el).swipeZones;
    expect([swipes?.previous?.name, swipes?.next?.name]).toEqual(["Bar", "Terrace"]);
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard("{ArrowRight}");
    await el.updateComplete;
    expect(shown(el)).toBe("z1");
  });

  it("on a phone, a room's map keeps its arrows beside the paging dots where All zones has them", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z1" });
    const shell = el.closest("till-shell")!;
    const place = () => {
      const [previous, next] = (["previous", "next"] as const).map((side) =>
        arrow(controlsOf(el), side)!,
      );
      const marks = [...controlsOf(el).querySelectorAll("[data-zone-dot]")].map((dot) =>
        dot.getBoundingClientRect(),
      );
      const dots = new DOMRect(
        marks[0]!.left,
        marks[0]!.top,
        marks.at(-1)!.right - marks[0]!.left,
        marks[0]!.height,
      );
      return {
        labels: [previous!, next!].map((button) => button.getAttribute("aria-label")),
        visible: [previous!, next!].map((button) => button.checkVisibility()),
        boxes: [previous!, next!].map((button) => button.getBoundingClientRect().toJSON()),
        dots: dots.toJSON(),
      };
    };
    await vi.waitFor(() => expect(arrow(controlsOf(el), "next")).toBeTruthy());
    const room = place();
    expect(room.labels).toEqual(["Previous: All zones", "Next: Bar"]);
    expect(room.visible).toEqual([true, true]);
    for (const box of room.boxes) {
      expect(box.top + box.height / 2).toBeCloseTo(room.dots.top + room.dots.height / 2, 0);
      expect(box.top).toBeGreaterThanOrEqual(mapOf(el).getBoundingClientRect().bottom);
    }
    expect(room.boxes[0]!.right).toBeLessThanOrEqual(room.dots.left);
    expect(room.boxes[1]!.left).toBeGreaterThanOrEqual(room.dots.right);
    await userEvent.click(arrow(controlsOf(el), "next")!);
    await settled(el);
    expect(shown(el)).toBe("z2");
    el.allZones = true;
    await el.updateComplete;
    await shell.updateComplete;
    expect(place().boxes).toEqual(room.boxes);
  });

  it("on a phone, a zone shown as a list has the arrows beside the paging dots, and Next pages on", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({
      selectedZoneId: "z2",
      viewMemory: { read: (id) => (id === "z2" ? "list" : undefined), remember: () => {} },
    });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-floor-job-list]")).not.toBeNull(),
    );
    await settled(el);
    expect(mapOf(el)).toBeNull();
    const sides = ["previous", "next"] as const;
    const arrows = sides.map((side) => arrow(controlsOf(el), side));
    expect(arrows.map((button) => button?.getAttribute("aria-label"))).toEqual([
      "Previous: Terrace",
      "Next: Patio",
    ]);
    expect(arrows.map((button) => button?.checkVisibility())).toEqual([true, true]);
    await userEvent.click(arrows[1]!);
    await settled(el);
    expect(shown(el)).toBe("z3");
    expect(controlsOf(el).querySelector(".floor-zone-announcement")?.textContent?.trim()).toBe(
      "Patio",
    );
  });
});

describe("till-floor-screen: a plan slides into and out of All zones, whose name slides in its place", () => {
  it("a swipe towards All zones carries the plan off as All zones' name slides in, then opens it", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z1", reducedMotion: false });
    const map = mapOf(el);
    await swipeOn(el, background(el), 120);
    expect(el.allZones).toBe(false);
    const { slide, frames, duration } = slideOf(map);
    expect(frames).toEqual(["translateX(120px)", `translateX(${map.clientWidth}px)`]);
    expect(duration).toBeCloseTo((pageMs(map) * (map.clientWidth - 120)) / map.clientWidth);
    const preview = previewOf(map)!;
    expect(preview.hasAttribute("data-preview-previous")).toBe(true);
    expect(preview.textContent?.trim()).toBe(ALL);
    await new Promise(requestAnimationFrame);
    expect(getComputedStyle(contentOf(map)).transform).not.toBe("none");
    await slide.finished;
    await expect.poll(() => shown(el)).toBe(ALL);
  });

  it("a drag towards All zones too short to page slides back and stays on the zone", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z1", reducedMotion: false });
    const map = mapOf(el);
    await swipeOn(el, background(el), 30);
    const { slide, frames } = slideOf(map);
    expect(frames).toEqual(["translateX(30px)", "none"]);
    await slide.finished;
    await el.updateComplete;
    expect(shown(el)).toBe("z1");
    expect(getComputedStyle(contentOf(map)).transform).toBe("none");
  });

  it("Right from the last zone slides its plan off before All zones opens", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z3", reducedMotion: false });
    slowSlides(el);
    const map = mapOf(el);
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard("{ArrowRight}");
    expect(el.allZones).toBe(false);
    const { slide, frames, duration } = slideOf(map);
    expect(frames).toEqual(["translateX(0px)", `translateX(${-map.clientWidth}px)`]);
    expect(duration).toBeCloseTo(pageMs(map));
    expect(previewOf(map)?.hasAttribute("data-preview-previous")).toBe(false);
    slide.finish();
    await expect.poll(() => shown(el)).toBe(ALL);
  });

  for (const [way, direction, zone, side] of [
    ["a swipe", 1, "z1", 1],
    ["Left", -1, "z3", -1],
  ] as const) {
    it(`${way} out of All zones slides ${zone}'s plan in from its side as All zones' name slides off`, async () => {
      await resizeTestWindow(390, 844);
      const el = await mount({ allZones: true, reducedMotion: false });
      slowSlides(el);
      if (way === "a swipe") await swipeOn(el, screenOf(el), -120 * direction);
      else {
        (document.activeElement as HTMLElement | null)?.blur();
        await userEvent.keyboard("{ArrowLeft}");
        await el.updateComplete;
      }
      const map = mapOf(el);
      await map.updateComplete;
      expect(map.fitKey).toBe(zone);
      const { slide, frames, duration } = slideOf(map);
      expect(frames).toEqual([`translateX(${side * map.clientWidth}px)`, "none"]);
      expect(duration).toBeCloseTo(pageMs(map));
      const preview = previewOf(map)!;
      expect(preview.hasAttribute("data-preview-previous")).toBe(side > 0);
      expect(preview.textContent?.trim()).toBe(ALL);
      slide.finish();
      expect(getComputedStyle(contentOf(map)).transform).toBe("none");
      await expect.poll(() => previewOf(map)).toBeNull();
    });
  }

  it("Right during a slide carries the plan off to All zones from where it shows", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z2", reducedMotion: false });
    slowSlides(el);
    await blurAll();
    await userEvent.keyboard("{ArrowRight}");
    await el.updateComplete;
    const map = mapOf(el);
    await map.updateComplete;
    expect(shown(el)).toBe("z3");
    const [slide] = contentOf(map).getAnimations();
    slide!.playbackRate = 0;
    slide!.currentTime = (slide!.effect!.getTiming().duration as number) / 3;
    const at = new DOMMatrixReadOnly(getComputedStyle(contentOf(map)).transform).m41;
    expect(at).toBeGreaterThan(100);
    await userEvent.keyboard("{ArrowRight}");
    const { slide: away, frames } = slideOf(map);
    expect(parseFloat(String(frames[0]).slice("translateX(".length))).toBeCloseTo(at, 0);
    expect(frames[1]).toBe(`translateX(${-map.clientWidth}px)`);
    away.finish();
    await expect.poll(() => shown(el)).toBe(ALL);
  });

  it("between All zones and a zone shown as a list the change is at once", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({
      selectedZoneId: "z1",
      reducedMotion: false,
      viewMemory: { read: () => "list", remember: () => {} },
    });
    slowSlides(el);
    const sliding = () =>
      el.shadowRoot!.getAnimations().length > 0 ||
      el.shadowRoot!.querySelector("wt-floor-map") !== null;
    await blurAll();
    await userEvent.keyboard("{ArrowLeft}");
    await el.updateComplete;
    expect([el.allZones, sliding()]).toEqual([true, false]);
    await userEvent.keyboard("{ArrowRight}");
    await el.updateComplete;
    expect([el.allZones, sliding()]).toEqual([false, false]);
    expect(el.shadowRoot!.querySelector("[data-floor-job-list]")).not.toBeNull();
  });

  const shownAsLists = (...ids: string[]): Partial<TillFloorScreen> => ({
    viewMemory: { read: (id) => (ids.includes(id) ? "list" : undefined), remember: () => {} },
  });
  const barAsList = shownAsLists("z2");
  const barUnplanned: Partial<TillFloorScreen> = {
    tables: tables.map((each) => (each.id === "t2" ? { ...each, today: null } : each)),
  };
  const zoneNamed = (el: TillFloorScreen) =>
    controlsOf(el).querySelector(".floor-zone-announcement")?.textContent?.trim();

  for (const [kind, way, direction, from, over] of [
    ["a zone saved as a list", "a swipe", 1, "z1", barAsList],
    ["a zone saved as a list", "Right", 1, "z1", barAsList],
    ["a zone saved as a list", "Left", -1, "z3", barAsList],
    ["a zone with no plan", "a swipe", 1, "z1", barUnplanned],
    [
      "a zone with no plan on a wide till",
      "a swipe",
      1,
      "z1",
      { ...barUnplanned, wideFloor: true },
    ],
  ] as const) {
    it(`${way} from a plan to ${kind} slides the plan off as the zone's name slides in, then opens it`, async () => {
      await resizeTestWindow("wideFloor" in over ? 1280 : 390, 844);
      const el = await mount({ selectedZoneId: from, reducedMotion: false, ...over });
      slowSlides(el);
      const map = mapOf(el);
      const travel = way === "a swipe" ? -120 * direction : 0;
      if (travel !== 0) await swipeOn(el, background(el), travel);
      else {
        await blurAll();
        await userEvent.keyboard(direction < 0 ? "{ArrowLeft}" : "{ArrowRight}");
        await el.updateComplete;
      }
      expect(shown(el)).toBe(from);
      const { slide, frames } = slideOf(map);
      expect(frames).toEqual([
        `translateX(${travel}px)`,
        `translateX(${-direction * map.clientWidth}px)`,
      ]);
      const preview = previewOf(map)!;
      expect(preview.hasAttribute("data-preview-previous")).toBe(direction < 0);
      expect(preview.textContent?.trim()).toBe("Bar");
      slide.finish();
      await expect.poll(() => mapOf(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-floor-job-list]")).not.toBeNull();
      await expect.poll(() => zoneNamed(el)).toBe("Bar");
    });
  }

  /** Stops the slide on screen `part` of the way through its time; where the plan then shows. */
  const freeze = (map: WtFloorMap, part: number): number => {
    const { slide, duration } = slideOf(map);
    slide.playbackRate = 0;
    slide.currentTime = duration * part;
    return new DOMMatrixReadOnly(getComputedStyle(contentOf(map)).transform).m41;
  };
  const startOf = (frames: readonly unknown[]) =>
    parseFloat(String(frames[0]).slice("translateX(".length));

  for (const [ways, towards, from, over, then] of [
    ["Right then Left", "a zone shown as a list", "z1", barAsList, ALL],
    ["Right then Left", "All zones", "z3", {}, "z2"],
    ["Next then Previous", "a zone shown as a list", "z1", barAsList, ALL],
    ["Next then Previous", "All zones", "z3", {}, "z2"],
  ] as const) {
    it(`${ways} during the slide towards ${towards} slides the plan back and stays on its zone`, async () => {
      await resizeTestWindow(390, 844);
      const el = await mount({ selectedZoneId: from, reducedMotion: false, ...over });
      slowSlides(el);
      const map = mapOf(el);
      const byKey = ways === "Right then Left";
      const page = async (direction: -1 | 1) => {
        if (byKey) {
          await blurAll();
          await userEvent.keyboard(direction < 0 ? "{ArrowLeft}" : "{ArrowRight}");
        } else await userEvent.click(arrow(controlsOf(el), direction < 0 ? "previous" : "next")!);
        await el.updateComplete;
        await map.updateComplete;
      };

      await page(1);
      const at = freeze(map, 1 / 3);
      expect(at).toBeLessThan(-100);
      await page(-1);
      const { slide: back, frames } = slideOf(map);
      expect(startOf(frames)).toBeCloseTo(at, 0);
      expect(frames[1]).toBe("none");
      expect(previewOf(map)?.hasAttribute("data-preview-previous")).toBe(false);
      back.finish();
      await expect.poll(() => previewOf(map)).toBeNull();
      await settled(el);
      expect(shown(el)).toBe(from);
      expect(getComputedStyle(contentOf(map)).transform).toBe("none");

      await page(-1);
      const { slide: next, frames: nextFrames } = slideOf(map);
      expect(nextFrames).toEqual(
        then === ALL
          ? ["translateX(0px)", `translateX(${map.clientWidth}px)`]
          : [`translateX(${-map.clientWidth}px)`, "none"],
      );
      next.finish();
      await expect.poll(() => shown(el)).toBe(then);
    });
  }

  it("Left again while Left slides the plan back pages from the zone still shown", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z1", reducedMotion: false, ...barAsList });
    slowSlides(el);
    const map = mapOf(el);
    await blurAll();
    await userEvent.keyboard("{ArrowRight}");
    freeze(map, 1 / 3);
    await userEvent.keyboard("{ArrowLeft}");
    const at = freeze(map, 1 / 3);
    expect(at).toBeLessThan(-50);
    await userEvent.keyboard("{ArrowLeft}");
    const { slide, frames } = slideOf(map);
    expect(startOf(frames)).toBeCloseTo(at, 0);
    expect(frames[1]).toBe(`translateX(${map.clientWidth}px)`);
    expect(shown(el)).toBe("z1");
    slide.finish();
    await expect.poll(() => shown(el)).toBe(ALL);
  });

  /** What the screen shows, a list as `<zone name>, a list`. */
  const page = (el: TillFloorScreen) =>
    shown(el) ??
    (el.shadowRoot!.querySelector("[data-floor-job-list]")
      ? `${zoneNamed(el)}, a list`
      : "nothing");

  async function go(el: TillFloorScreen, direction: -1 | 1, way: Way): Promise<void> {
    if (way === "key") {
      await blurAll();
      await userEvent.keyboard(direction < 0 ? "{ArrowLeft}" : "{ArrowRight}");
    } else if (way === "arrow") {
      const side = direction < 0 ? "previous" : "next";
      await userEvent.click(arrow(controlsOf(el), side)!);
    } else await swipeOn(el, background(el), -120 * direction);
    await el.updateComplete;
    await mapOf(el)?.updateComplete;
    await el.closest("till-shell")!.updateComplete;
  }

  async function slidingFrom(
    zoneId: string,
    over: Partial<TillFloorScreen> = {},
  ): Promise<TillFloorScreen> {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: zoneId, reducedMotion: false, ...over });
    slowSlides(el);
    return el;
  }

  async function threeFrames(el: TillFloorScreen): Promise<void> {
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    await el.updateComplete;
  }

  for (const [way, direction, past, from, over, to] of [
    ["key", 1, "a list zone", "z1", barAsList, "z3"],
    ["key", -1, "a list zone", "z3", barAsList, "z1"],
    ["arrow", 1, "a list zone", "z1", barAsList, "z3"],
    ["key", 1, "All zones", "z3", {}, "z1"],
    ["key", -1, "All zones", "z1", {}, "z3"],
  ] as const) {
    it(`two pages ${direction < 0 ? "back" : "on"} by ${way} pass ${past}, and ${to}'s plan slides in from where the first left off`, async () => {
      const el = await slidingFrom(from, over);
      const map = mapOf(el);
      await go(el, direction, way);
      expect(shown(el)).toBe(from);
      const at = freeze(map, 1 / 3);
      expect(at * -direction).toBeGreaterThan(100);
      const passed = previewOf(map)!.getBoundingClientRect().left;
      await go(el, direction, way);
      expect(shown(el)).toBe(to);
      expect(mapOf(el) === map).toBe(true);
      const { slide, frames } = slideOf(map);
      expect(startOf(frames)).toBeCloseTo(2 * direction * map.clientWidth + at, 0);
      expect(frames[1]).toBe("none");
      slide.playbackRate = 0;
      slide.currentTime = 0;
      expect(previewOf(map)!.getBoundingClientRect().left).toBeCloseTo(passed, 0);
      slide.playbackRate = 1;
      slide.finish();
      await threeFrames(el);
      expect(shown(el)).toBe(to);
      expect(getComputedStyle(contentOf(map)).transform).toBe("none");
    });
  }

  it("a second tap where the Next arrow stands, as the next plan slides in, opens the plan after it and no table", async () => {
    const el = await slidingFrom("z1");
    const opened = vi.fn();
    el.addEventListener("open-table", opened);
    const map = mapOf(el);
    const { left, right, top, bottom } = arrow(controlsOf(el), "next")!.getBoundingClientRect();
    for (const [part, to] of [
      [0, "z2"],
      [1 / 3, "z3"],
    ] as const) {
      if (part > 0) freeze(map, part);
      const hit = controlsOf(el).elementFromPoint((left + right) / 2, (top + bottom) / 2)!;
      expect(arrow(controlsOf(el), "next")!.contains(hit)).toBe(true);
      await go(el, 1, "arrow");
      expect(shown(el)).toBe(to);
    }
    expect(opened).not.toHaveBeenCalled();
  });

  for (const [from, over, to] of [
    ["z1", shownAsLists("z2", "z3"), "Patio, a list"],
    ["z2", shownAsLists("z3"), ALL],
    ["z3", shownAsLists("z1"), "Terrace, a list"],
  ] as const) {
    it(`Right twice from ${from} opens ${to} at once`, async () => {
      const el = await slidingFrom(from, over);
      await go(el, 1, "key");
      expect(shown(el)).toBe(from);
      freeze(mapOf(el), 1 / 3);
      await go(el, 1, "key");
      expect(page(el)).toBe(to);
      expect(mapOf(el)).toBeNull();
      await threeFrames(el);
      expect(page(el)).toBe(to);
    });
  }

  it("Right three times from Terrace, past Bar's list and Patio, opens All zones", async () => {
    const el = await slidingFrom("z1", barAsList);
    const map = mapOf(el);
    await go(el, 1, "key");
    freeze(map, 1 / 3);
    await go(el, 1, "key");
    const at = freeze(map, 1 / 3);
    await go(el, 1, "key");
    const { slide, frames } = slideOf(map);
    expect(startOf(frames)).toBeCloseTo(at, 0);
    expect(frames[1]).toBe(`translateX(${-map.clientWidth}px)`);
    slide.finish();
    await expect.poll(() => page(el)).toBe(ALL);
  });

  for (const way of ["key", "arrow", "swipe"] as const) {
    it(`with two pages, a second page on by ${way} lets the plan carry on to All zones through a later render`, async () => {
      const el = await slidingFrom("z1", { zones: [zones[0]!, zones[3]!], tables: [tables[0]!] });
      const map = mapOf(el);
      await go(el, 1, way);
      const at = freeze(map, 1 / 3);
      await go(el, 1, way);
      expect(shown(el)).toBe("z1");
      const { slide, frames } = slideOf(map);
      expect(startOf(frames)).toBeLessThan(at + 1);
      expect(frames[1]).toBe(`translateX(${-map.clientWidth}px)`);
      el.tables = [{ ...tables[0]! }];
      await el.updateComplete;
      await map.updateComplete;
      expect(slideOf(map).slide === slide).toBe(true);
      expect(slide.playState).toBe("running");
      slide.finish();
      await expect.poll(() => page(el)).toBe(ALL);
    });
  }

  it("a touch that catches the slide to a list zone and drags it on opens that zone, not the one after", async () => {
    const el = await slidingFrom("z1", barAsList);
    const map = mapOf(el);
    await go(el, 1, "swipe");
    const at = freeze(map, 1 / 3);
    await go(el, 1, "swipe");
    expect(shown(el)).toBe("z1");
    const { slide, frames } = slideOf(map);
    expect(startOf(frames)).toBeLessThan(at - 50);
    expect(frames[1]).toBe(`translateX(${-map.clientWidth}px)`);
    slide.finish();
    await expect.poll(() => page(el)).toBe("Bar, a list");
  });

  it("Right after a touch dragged the plan back counts from the zone still shown", async () => {
    const el = await slidingFrom("z1", barAsList);
    const map = mapOf(el);
    await go(el, 1, "key");
    freeze(map, 1 / 3);
    await swipeOn(el, background(el), 60);
    expect(slideOf(map).frames[1]).toBe("none");
    freeze(map, 1 / 3);
    await go(el, 1, "key");
    expect(shown(el)).toBe("z1");
    slideOf(map).slide.finish();
    await expect.poll(() => page(el)).toBe("Bar, a list");
  });

  it("Right after another zone was picked during the slide counts from that zone", async () => {
    const el = await slidingFrom("z3");
    await go(el, 1, "key");
    freeze(mapOf(el), 1 / 3);
    el.selectedZoneId = "z2";
    await el.updateComplete;
    await mapOf(el).updateComplete;
    expect(shown(el)).toBe("z2");
    await go(el, 1, "key");
    expect(shown(el)).toBe("z3");
  });

  const withoutBar = {
    zones: zones.filter(({ id }) => id !== "z2"),
    tables: [tables[0]!, tables[2]!],
  };

  it("a plan sliding off to a zone that is removed meanwhile ends at rest", async () => {
    const el = await slidingFrom("z1", barAsList);
    const map = mapOf(el);
    await go(el, 1, "key");
    Object.assign(el, withoutBar);
    await el.updateComplete;
    slideOf(map).slide.finish();
    await threeFrames(el);
    expect(shown(el)).toBe("z1");
    expect(mapOf(el) === map).toBe(true);
    expect(getComputedStyle(contentOf(map)).transform).toBe("none");
    expect(previewOf(map)).toBeNull();
  });

  it("Right once the zone being opened is removed counts from the zone still shown", async () => {
    const el = await slidingFrom("z1", barAsList);
    await go(el, 1, "key");
    freeze(mapOf(el), 1 / 3);
    Object.assign(el, withoutBar);
    await el.updateComplete;
    await go(el, 1, "key");
    expect(shown(el)).toBe("z3");
  });

  for (const [from, over, to] of [
    ["z3", {}, ALL],
    ["z1", barAsList, "Bar, a list"],
  ] as const) {
    it(`the plan that slid off is never back at rest before ${to} shows`, async () => {
      const el = await slidingFrom(from, over);
      const map = mapOf(el);
      const content = contentOf(map);
      await go(el, 1, "key");
      const { slide, duration } = slideOf(map);
      slide.currentTime = duration - 50;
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
      expect(Math.max(...places)).toBeLessThan(-map.clientWidth / 2 - 100);
      await threeFrames(el);
      expect(page(el)).toBe(to);
    });
  }

  for (const [key, zone, side] of [
    ["Right", "z3", 1],
    ["Left", "z1", -1],
  ] as const) {
    it(`${key} from a zone shown as a list slides ${zone}'s plan in as the list zone's name slides off`, async () => {
      await resizeTestWindow(390, 844);
      const el = await mount({ selectedZoneId: "z2", reducedMotion: false, ...barAsList });
      slowSlides(el);
      expect(mapOf(el)).toBeNull();
      await blurAll();
      await userEvent.keyboard(`{Arrow${key}}`);
      await el.updateComplete;
      const map = mapOf(el);
      await map.updateComplete;
      expect(map.fitKey).toBe(zone);
      expect(slideOf(map).frames).toEqual([`translateX(${side * map.clientWidth}px)`, "none"]);
      const preview = previewOf(map)!;
      expect(preview.hasAttribute("data-preview-previous")).toBe(side > 0);
      expect(preview.textContent?.trim()).toBe("Bar");
    });
  }

  it("in reduced motion a swipe from a plan to a zone shown as a list opens it at once", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z1", reducedMotion: true, ...barAsList });
    await swipeOn(el, background(el), -120);
    expect(mapOf(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-floor-job-list]")).not.toBeNull();
  });

  it("in reduced motion All zones opens and closes at once", async () => {
    await resizeTestWindow(390, 844);
    const el = await mount({ selectedZoneId: "z1", reducedMotion: true });
    await swipeOn(el, background(el), 120);
    expect(shown(el)).toBe(ALL);
    await swipeOn(el, screenOf(el), -120);
    const map = mapOf(el);
    await map.updateComplete;
    expect(map.fitKey).toBe("z1");
    expect(contentOf(map).getAnimations()).toEqual([]);
    expect(previewOf(map)).toBeNull();
  });
});

it("Bills counts All zones and a single counter and pages to the counter", async () => {
  await resizeTestWindow(390, 844);
  const el = await mount({
    bills: true,
    allZones: true,
    zones: [],
    tables: [],
    counterCards: counterCards.slice(0, 1),
  });
  const opened = countersOpened(el);
  expect(controlsOf(el).querySelectorAll("[data-zone-dot]")).toHaveLength(2);
  await step(el, 1, "arrow");
  expect(opened).toEqual([{ zoneId: "c1", counterFloor: true, fromShell: true }]);
});

it("Bills swipes into room jobs then wraps back to the search with the previous arrow", async () => {
  await resizeTestWindow(390, 844);
  const el = await mount({ bills: true, allZones: true });
  await step(el, 1, "swipe");
  expect(screenOf(el).querySelector("h1")?.textContent).toBe("Terrace");
  expect(screenOf(el).querySelector("[data-floor-job-list]")).not.toBeNull();
  await step(el, -1, "arrow");
  expect(screenOf(el).querySelector("[data-find-bill]")).not.toBeNull();
});

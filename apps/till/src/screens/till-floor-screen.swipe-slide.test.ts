import { afterEach, expect, it } from "vitest";
import { commands, userEvent } from "vitest/browser";
import type { WtFloorMap } from "@waitron/ui";
import { blurAll, cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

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

const zones = [zone("z1", "Terrace", 0), zone("z2", "Bar", 1), zone("z3", "Patio", 2)];
const tables = [table("t1", "z1"), table("t2", "z2"), table("t3", "z3")];

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reduced: boolean) => Promise<void>;
  }
}

/** The till leaves the floor screen's `reducedMotion` unset, so the browser's setting decides. */
async function mount(reduced: boolean): Promise<TillFloorScreen> {
  await commands.emulateReducedMotion(reduced);
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    selectedZoneId: "z1",
    zones,
    tables,
  });
  return el;
}

afterEach(async () => {
  cleanupWidgets();
  await commands.emulateReducedMotion(false);
});

const mapOf = (el: TillFloorScreen) => el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
const contentOf = (map: WtFloorMap) => map.shadowRoot!.querySelector<HTMLElement>(".map-content")!;
const previewOf = (map: WtFloorMap) => map.shadowRoot!.querySelector("[data-swipe-preview]");
const shownZone = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector("[aria-live]")?.textContent?.trim();
const pageMs = (map: WtFloorMap) =>
  parseFloat(getComputedStyle(map).getPropertyValue("--wt-duration-page"));

function pointer(target: EventTarget, type: string, x: number, y: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId: 1,
      pointerType: "touch",
      clientX: x,
      clientY: y,
    }),
  );
}

async function swipe(el: TillFloorScreen, travel: number): Promise<WtFloorMap> {
  const map = mapOf(el);
  const background = map.shadowRoot!.querySelector('[role="group"]')!;
  const { top, bottom } = background.getBoundingClientRect();
  const y = (top + bottom) / 2;
  pointer(background, "pointerdown", 200, y);
  pointer(window, "pointermove", 200 + travel, y);
  await map.updateComplete;
  pointer(window, "pointerup", 200 + travel, y);
  await el.updateComplete;
  await map.updateComplete;
  return map;
}

it("after a page swipe the left plan keeps moving off and the next slides on to rest at the same pace", async () => {
  const el = await mount(false);
  const map = await swipe(el, -80);
  expect(shownZone(el)).toBe("Bar");
  expect(mapOf(el)).toBe(map);
  const [slide, ...extra] = contentOf(map).getAnimations();
  expect(extra).toEqual([]);
  const effect = slide!.effect as KeyframeEffect;
  expect(effect.getKeyframes().map(({ transform }) => transform)).toEqual([
    `translateX(${map.clientWidth - 80}px)`,
    "none",
  ]);
  expect(effect.getTiming().duration).toBeCloseTo(
    (pageMs(map) * (map.clientWidth - 80)) / map.clientWidth,
  );
  const outgoing = previewOf(map)!;
  expect(outgoing.hasAttribute("data-preview-previous")).toBe(true);
  expect(outgoing.querySelector<WtFloorMap>("wt-floor-map")?.tables.map(({ id }) => id)).toEqual([
    "t1",
  ]);
  await new Promise(requestAnimationFrame);
  expect(getComputedStyle(contentOf(map)).transform).not.toBe("none");
  await slide!.finished;
  expect(getComputedStyle(contentOf(map)).transform).toBe("none");
  await expect.poll(() => previewOf(map)).toBeNull();
});

it("a page swipe to the left room brings it in from the left with the old one leaving right", async () => {
  const el = await mount(false);
  const map = await swipe(el, 80);
  expect(shownZone(el)).toBe("Patio");
  const slide = contentOf(map).getAnimations()[0]!;
  expect((slide.effect as KeyframeEffect).getKeyframes().map(({ transform }) => transform)).toEqual(
    [`translateX(${80 - map.clientWidth}px)`, "none"],
  );
  const outgoing = previewOf(map)!;
  expect(outgoing.hasAttribute("data-preview-previous")).toBe(false);
  expect(outgoing.querySelector<WtFloorMap>("wt-floor-map")?.tables.map(({ id }) => id)).toEqual([
    "t1",
  ]);
});

it("a drag too short to page slides back to rest at the same pace", async () => {
  const el = await mount(false);
  const map = await swipe(el, -30);
  expect(shownZone(el)).toBe("Terrace");
  const slide = contentOf(map).getAnimations()[0]!;
  const effect = slide.effect as KeyframeEffect;
  expect(effect.getKeyframes().map(({ transform }) => transform)).toEqual([
    "translateX(-30px)",
    "none",
  ]);
  expect(effect.getTiming().duration).toBeCloseTo((pageMs(map) * 30) / map.clientWidth);
  await slide.finished;
  expect(getComputedStyle(contentOf(map)).transform).toBe("none");
});

it("in reduced motion a page swipe changes the plan at once", async () => {
  const el = await mount(true);
  const map = await swipe(el, -80);
  expect(shownZone(el)).toBe("Bar");
  expect(contentOf(map).getAnimations()).toEqual([]);
  expect(getComputedStyle(contentOf(map)).transform).toBe("none");
  expect(previewOf(map)).toBeNull();
});

it("Right and Left slide the next plan in from their side, as a swipe does", async () => {
  const el = await mount(false);
  // A key press takes a trip through the test runner, which a slide at its own pace can outrun.
  el.style.setProperty("--wt-duration-page", "60000ms");
  await blurAll();
  await userEvent.keyboard("{ArrowRight}");
  await el.updateComplete;
  const map = mapOf(el);
  await map.updateComplete;
  expect(shownZone(el)).toBe("Bar");
  const frames = () =>
    contentOf(map)
      .getAnimations()
      .map((slide) =>
        (slide.effect as KeyframeEffect).getKeyframes().map(({ transform }) => transform),
      );
  expect(frames()).toEqual([[`translateX(${map.clientWidth}px)`, "none"]]);
  expect(previewOf(map)?.hasAttribute("data-preview-previous")).toBe(true);
  const [slide] = contentOf(map).getAnimations();
  slide!.playbackRate = 0;
  slide!.currentTime = (slide!.effect!.getTiming().duration as number) / 3;
  const shown = new DOMMatrixReadOnly(getComputedStyle(contentOf(map)).transform).m41;
  expect(shown).toBeGreaterThan(100);
  await userEvent.keyboard("{ArrowLeft}");
  await el.updateComplete;
  await map.updateComplete;
  expect(shownZone(el)).toBe("Terrace");
  const [[from, to]] = frames() as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(shown - map.clientWidth, 0);
  expect(to).toBe("none");
});

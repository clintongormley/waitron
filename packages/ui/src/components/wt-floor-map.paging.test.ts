import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cleanup, mountInShadowRoot } from "../test-helpers.js";
import { applyTokens } from "../tokens/index.js";
import type { FloorMapTable, WtFloorMap } from "./wt-floor-map.js";
import "./wt-floor-map.js";

const t1: FloorMapTable = {
  id: "t1",
  label: "T1",
  placement: { x: 10, y: 5, width: 6, height: 6, shape: "rect", rotation: 0 },
  fill: "free",
  outline: null,
  pulse: null,
  cue: null,
  joinId: null,
  description: "Free",
};

const patio = { name: "Patio", tables: [] };
const bar = { name: "Bar", tables: [] };

afterEach(cleanup);

async function map(reducedMotion: boolean): Promise<WtFloorMap> {
  const el = (await mountInShadowRoot(
    '<wt-floor-map style="width: 600px; height: 300px"></wt-floor-map>',
  )) as WtFloorMap;
  applyTokens((el.getRootNode() as ShadowRoot).host as HTMLElement);
  const show = document.createElement("style");
  show.textContent = "wt-floor-map::part(page-hint) { display: inline-flex; }";
  el.getRootNode().appendChild(show);
  el.reducedMotion = reducedMotion;
  el.tables = [t1];
  el.swipeZones = { previous: patio, next: bar };
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  return el;
}

const arrow = (el: WtFloorMap, side: "previous" | "next") =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`button[part="page-hint"][data-page-${side}]`)!;
const content = (el: WtFloorMap) => el.shadowRoot!.querySelector<HTMLElement>(".map-content")!;
const slideFrames = (el: WtFloorMap) =>
  content(el)
    .getAnimations()
    .map((slide) =>
      (slide.effect as KeyframeEffect).getKeyframes().map(({ transform }) => transform),
    );

it("names each arrow after the room it goes to, by the copy or by default", async () => {
  const el = await map(true);
  expect(arrow(el, "previous").getAttribute("aria-label")).toBe("Previous: Patio");
  expect(arrow(el, "next").getAttribute("aria-label")).toBe("Next: Bar");
  el.copy = { ...el.copy, pagePrevious: "Anterior: {zone}", pageNext: "Siguiente: {zone}" };
  await el.updateComplete;
  expect(arrow(el, "previous").getAttribute("aria-label")).toBe("Anterior: Patio");
  expect(arrow(el, "next").getAttribute("aria-label")).toBe("Siguiente: Bar");
  el.swipeZones = { previous: patio, next: { name: "Sala $&", tables: [] } };
  await el.updateComplete;
  expect(arrow(el, "next").getAttribute("aria-label")).toBe("Siguiente: Sala $&");
});

it("a tapped arrow pages as a swipe does, the room sliding in from its side", async () => {
  await commands.emulateReducedMotion("no-preference");
  onTestFinished(() => commands.emulateReducedMotion(null));
  const el = await map(false);
  const pages = vi.fn((event: Event) => event.preventDefault());
  el.addEventListener("wt-floor-map-page", pages);

  await userEvent.click(arrow(el, "next"));
  expect(pages).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { direction: 1 } }),
  );
  el.fitKey = "bar";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(600px)", "none"]]);
  await content(el).getAnimations()[0]!.finished;

  await userEvent.click(arrow(el, "previous"));
  expect(pages).toHaveBeenLastCalledWith(expect.objectContaining({ detail: { direction: -1 } }));
  el.fitKey = "patio";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(-600px)", "none"]]);
});

it("in reduced motion a tapped arrow pages without sliding", async () => {
  const el = await map(true);
  const pages = vi.fn((event: Event) => event.preventDefault());
  el.addEventListener("wt-floor-map-page", pages);
  arrow(el, "previous").click();
  expect(pages).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { direction: -1 } }),
  );
  el.fitKey = "patio";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
});

it("an arrow nobody pages for leaves the map still", async () => {
  await commands.emulateReducedMotion("no-preference");
  onTestFinished(() => commands.emulateReducedMotion(null));
  const el = await map(false);
  const pages = vi.fn();
  el.addEventListener("wt-floor-map-page", pages);
  arrow(el, "next").click();
  expect(pages).toHaveBeenCalledOnce();
  el.fitKey = "elsewhere";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
});

it("draws an arrow only on a side with a room, and none without rooms", async () => {
  const el = await map(true);
  el.swipeZones = { previous: undefined, next: bar };
  await el.updateComplete;
  expect(arrow(el, "previous")).toBeNull();
  expect(arrow(el, "next")).not.toBeNull();
  el.swipeZones = null;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[part="page-hint"]')).toBeNull();
});

it("a tap on an arrow opens no table", async () => {
  const el = await map(true);
  const taps = vi.fn();
  el.addEventListener("wt-table-tap", taps);
  await userEvent.click(arrow(el, "next"));
  expect(taps).not.toHaveBeenCalled();
});

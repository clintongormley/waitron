import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { commands } from "vitest/browser";
import {
  closeLayer,
  endLeaving,
  holdLayer,
  layerGone,
  layerLeaving,
  leaveLayer,
  onWindowOpening,
  windowOpening,
} from "./leaving-layer.js";
import { cleanup, frames, host, mount } from "./test-helpers.js";

beforeEach(() => commands.emulateReducedMotion("no-preference"));
afterEach(async () => {
  cleanup();
  await commands.emulateReducedMotion(null);
});

/** An open layer whose sheet slides in and out over a minute, unless a test ends the slide. */
async function shown(move = "translate 60s", popover: "manual" | "auto" = "manual") {
  const layer = await mount(`<div popover="${popover}" style="inset: 0; width: 100%; height: 100%">
    <style>
      .sheet { transition: ${move}; @starting-style { translate: 0 100%; } }
      .sheet[data-leaving] { translate: 0 calc(100% + 32px); }
    </style>
    <div class="sheet">Rows</div>
  </div>`);
  layer.showPopover();
  const sheet = layer.querySelector<HTMLElement>(".sheet")!;
  const slide = () => sheet.getAnimations()[0]!;
  return { layer, sheet, slide, open: () => layer.matches(":popover-open") };
}

it("keeps the layer up, inert and counted as leaving, until its sheet has slid away", async () => {
  const { layer, sheet, slide, open } = await shown();
  slide().finish();
  await frames(2);
  leaveLayer(layer, sheet);
  expect([open(), layerLeaving(layer), layer.inert]).toEqual([true, true, true]);
  await frames(2);
  expect(open()).toBe(true);
  slide().finish();
  await expect.poll(open).toBe(false);
  expect([layerLeaving(layer), layer.inert, sheet.hasAttribute("data-leaving")]).toEqual([
    false,
    false,
    false,
  ]);
});

it("closes at once when its sheet does not move, whatever moves inside it", async () => {
  const { layer, sheet, open } = await shown("none");
  sheet.firstChild!.replaceWith(document.createElement("i"));
  sheet.querySelector("i")!.animate({ rotate: ["0turn", "1turn"] }, { duration: 60_000 });
  leaveLayer(layer, sheet);
  expect([open(), layerLeaving(layer), layer.inert]).toEqual([false, false, false]);
});

it("is not ended by what moves inside the sheet, nor held by it", async () => {
  const { layer, sheet, slide, open } = await shown();
  sheet.innerHTML = "<b>Row</b>";
  const row = sheet.querySelector("b")!;
  row.animate({ rotate: ["0turn", "1turn"] }, { duration: 60_000 });
  slide().finish();
  leaveLayer(layer, sheet);
  row.dispatchEvent(new TransitionEvent("transitionend", { bubbles: true }));
  await frames(2);
  expect(open()).toBe(true);
  slide().finish();
  await expect.poll(open).toBe(false);
});

it("left while still sliding in, slides away rather than closing there", async () => {
  const { layer, sheet, slide, open } = await shown();
  slide().currentTime = 30_000;
  leaveLayer(layer, sheet);
  await frames(3);
  expect(open()).toBe(true);
  slide().finish();
  await expect.poll(open).toBe(false);
});

it("closes at once when left before its slide in has started", async () => {
  const { layer, sheet, slide, open } = await shown();
  expect(slide().currentTime).toBe(0);
  leaveLayer(layer, sheet);
  expect([open(), layerLeaving(layer), layer.inert]).toEqual([false, false, false]);
});

it("closes when its slide is cut short", async () => {
  const { layer, sheet, slide, open } = await shown();
  slide().currentTime = 30_000;
  leaveLayer(layer, sheet);
  expect(layerLeaving(layer)).toBe(true);
  sheet.style.display = "none";
  await expect.poll(open).toBe(false);
  expect(layerLeaving(layer)).toBe(false);
});

it("closed and shown again halfway, is not closed by the slide it cut short", async () => {
  const { layer, sheet, slide, open } = await shown();
  slide().finish();
  await frames(2);
  leaveLayer(layer, sheet);
  await frames(2);
  closeLayer(layer);
  expect(open()).toBe(false);
  layer.showPopover();
  expect([open(), layerLeaving(layer), layer.inert]).toEqual([true, false, false]);
  for (const move of sheet.getAnimations()) move.currentTime = 30_000;
  leaveLayer(layer, sheet);
  await frames(3);
  expect(open()).toBe(true);
  expect(host.querySelectorAll("[data-leaving]")).toHaveLength(2);
});

it("keeps the sheet's height while it leaves, whatever goes from inside it, and says when it has gone", async () => {
  const { layer, sheet, slide, open } = await shown();
  sheet.innerHTML = "<p style='height: 90px'>Row</p>";
  const { height } = sheet.getBoundingClientRect();
  slide().finish();
  expect(layerGone(layer)).toBeUndefined();
  leaveLayer(layer, sheet);
  const gone = layerGone(layer);
  sheet.replaceChildren();
  expect(sheet.getBoundingClientRect().height).toBe(height);
  slide().finish();
  await gone;
  expect([open(), sheet.style.height, layerGone(layer)]).toEqual([false, "", undefined]);
});

it("left again while it slides away, as a sheet closed by hand is when it next draws, still says when it has gone", async () => {
  const { layer, sheet, slide, open } = await shown();
  slide().finish();
  leaveLayer(layer, sheet);
  let gone = false;
  void layerGone(layer)!.then(() => (gone = true));
  leaveLayer(layer, sheet);
  slide().finish();
  await expect.poll(open).toBe(false);
  await expect.poll(() => gone).toBe(true);
});

it("ending a slide closes a layer that is leaving and leaves an open one alone", async () => {
  const { layer, sheet, slide, open } = await shown();
  slide().finish();
  endLeaving(null);
  endLeaving(layer);
  expect(open()).toBe(true);
  leaveLayer(layer, sheet);
  expect(layerLeaving(layer)).toBe(true);
  endLeaving(layer);
  expect([open(), layerLeaving(layer)]).toEqual([false, false]);
});

it("closes an open layer that is not leaving", async () => {
  const { layer, open } = await shown();
  closeLayer(layer);
  expect(open()).toBe(false);
});

/** Two open automatic layers, slid in, each held by `holdLayer` and leaving. */
async function heldAndLeaving() {
  const layers = [];
  for (let count = 0; count < 2; count++) {
    const shownLayer = await shown("translate 60s", "auto");
    shownLayer.slide().finish();
    holdLayer(shownLayer.layer);
    leaveLayer(shownLayer.layer, shownLayer.sheet);
    layers.push(shownLayer);
  }
  expect(layers.map(({ layer }) => layerLeaving(layer))).toEqual([true, true]);
  return layers;
}

it("holds an open automatic layer as a manual one while it leaves, and makes it automatic again once closed", async () => {
  const { layer, sheet, slide, open } = await shown("translate 60s", "auto");
  slide().finish();
  holdLayer(layer);
  expect([layer.popover, open()]).toEqual(["manual", true]);
  leaveLayer(layer, sheet);
  slide().finish();
  await expect.poll(open).toBe(false);
  expect(layer.popover).toBe("auto");
});

it("does not hold a layer that is not an open automatic popover", async () => {
  const closed = await shown("translate 60s", "auto");
  closed.layer.hidePopover();
  holdLayer(closed.layer);
  expect([closed.layer.popover, closed.open()]).toEqual(["auto", false]);
  const manual = await shown();
  manual.slide().finish();
  holdLayer(manual.layer);
  leaveLayer(manual.layer, manual.sheet);
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect([manual.open(), layerLeaving(manual.layer)]).toEqual([true, true]);
});

it("cuts held layers' slides short on the next press on the page, and stops listening once the last has closed", async () => {
  const removed = vi.spyOn(EventTarget.prototype, "removeEventListener");
  onTestFinished(() => removed.mockRestore());
  const [first, second] = await heldAndLeaving();
  const unwatched = () =>
    removed.mock.calls
      .map(([type], at) => [removed.mock.contexts[at], type])
      .filter(([on]) => on === document || on === window);
  closeLayer(first!.layer);
  expect(first!.layer.popover).toBe("auto");
  expect(unwatched()).toEqual([]);
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect([second!.open(), layerLeaving(second!.layer), second!.layer.popover]).toEqual([
    false,
    false,
    "auto",
  ]);
  expect(unwatched()).toEqual([
    [document, "pointerdown"],
    [window, "keydown"],
  ]);
});

it("cuts held layers' slides short on an Escape nothing else takes, leaving focus where it is", async () => {
  const [first, second] = await heldAndLeaving();
  const outside = document.createElement("button");
  host.append(outside);
  outside.focus();
  const escape = (init: KeyboardEventInit = {}) =>
    outside.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init }),
    );
  escape({ isComposing: true });
  const takes = (event: Event) => event.preventDefault();
  document.addEventListener("keydown", takes);
  escape();
  document.removeEventListener("keydown", takes);
  outside.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect([first!.open(), second!.open()]).toEqual([true, true]);
  escape();
  expect([first!.open(), second!.open(), layerLeaving(first!.layer)]).toEqual([
    false,
    false,
    false,
  ]);
  expect(document.activeElement).toBe(outside);
});

it("tells a window about to open to each take-over that asked, after ending held slides, until it stops asking", async () => {
  const [held] = await heldAndLeaving();
  const window = document.createElement("dialog");
  const heard: unknown[] = [];
  const stop = onWindowOpening((opening) =>
    heard.push([opening, held!.open(), layerLeaving(held!.layer)]),
  );
  onTestFinished(stop);
  const other = vi.fn();
  const stopOther = onWindowOpening(other);
  onTestFinished(stopOther);
  windowOpening(window);
  expect(heard).toEqual([[window, false, false]]);
  expect(other).toHaveBeenCalledExactlyOnceWith(window);
  stop();
  windowOpening(window);
  expect(heard).toHaveLength(1);
  expect(other).toHaveBeenCalledTimes(2);
});

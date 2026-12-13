import { afterEach, beforeEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { closeLayer, endLeaving, layerGone, layerLeaving, leaveLayer } from "./leaving-layer.js";
import { cleanup, frames, host, mount } from "./test-helpers.js";

beforeEach(() => commands.emulateReducedMotion("no-preference"));
afterEach(async () => {
  cleanup();
  await commands.emulateReducedMotion(null);
});

/** An open layer whose sheet slides in and out over a minute, unless a test ends the slide. */
async function shown(move = "translate 60s") {
  const layer = await mount(`<div popover="manual" style="inset: 0; width: 100%; height: 100%">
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

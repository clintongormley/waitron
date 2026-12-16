import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  mountHandheldFloor,
  openTillMore,
  pageAt,
  resetPage,
  resizeVisibleArea,
} from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "../screens/till-floor-screen.js";

let originalLocale = currentLocale();

beforeEach(() => {
  originalLocale = currentLocale();
});

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

async function mountFloorOnPage(formFactor: TillShell["formFactor"]) {
  const { el, host } = await mountHandheldFloor({ formFactor, operatorName: "Ana" });
  host.removeAttribute("data-wt-theme-root");
  host.id = "app";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  el.style.minHeight = "0";
  return el;
}

it("moves the phone bar and keeps the open More sheet joined to it when the visible area shrinks", async () => {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const resize = resizeVisibleArea();
  const el = await mountFloorOnPage("phone-portrait");
  const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
  const more = await openTillMore(el);
  const sheet = actionSheetPart(more.shadowRoot!);
  expect(bar.getBoundingClientRect().bottom).toBeGreaterThan(620);
  resize(620);
  await expect.poll(() => bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(620);
  await expect
    .poll(() => sheet.getBoundingClientRect().bottom)
    .toBeCloseTo(bar.getBoundingClientRect().top, 0);
  const layer = more.shadowRoot!.querySelector("[popover]")!;
  const veilBottom =
    layer.getBoundingClientRect().bottom - parseFloat(getComputedStyle(layer, "::before").bottom);
  expect(veilBottom).toBeCloseTo(bar.getBoundingClientRect().top, 0);
});

it("keeps the floor controls visible when a sideways phone loses visible height", async () => {
  await pageAt(844, 390);
  onTestFinished(resetPage);
  const resize = resizeVisibleArea();
  const el = await mountFloorOnPage("till");
  const more = await openTillMore(el);
  const sheet = actionSheetPart(more.shadowRoot!);
  const bottom = () =>
    el.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect().bottom;
  expect(bottom()).toBeGreaterThan(330);
  resize(330);
  await expect.poll(bottom).toBeLessThanOrEqual(330);
  await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeLessThanOrEqual(330);
});

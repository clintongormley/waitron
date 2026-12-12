import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { html, nothing, render } from "lit";
import type { WtDialog, WtStepSheet } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { endSlide, frames } from "@waitron/ui/src/test-helpers.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { leavingSheet } from "./leaving-sheet.js";

let owner: HTMLElement;

beforeEach(async () => {
  await page.viewport(390, 844);
  owner = document.createElement("div");
  owner.style.setProperty("--wt-duration-move", "9s");
  document.body.append(owner);
});
afterEach(async () => {
  owner.remove();
  await commands.emulateReducedMotion(false);
  await page.viewport(1280, 900);
});

const sheetIn = () => owner.querySelector<WtStepSheet>("wt-step-sheet");
const layerOf = (sheet: WtStepSheet) =>
  sheet.shadowRoot!.querySelector<HTMLElement>("[part=layer]")!;
const endMotion = (sheet: WtStepSheet) =>
  endSlide(layerOf(sheet), sheet.shadowRoot!.querySelector(".sheet")!);

const draw = (view: unknown) => render(html`${leavingSheet(view)}`, owner);
const drawNothing = () => draw(nothing);

/** Draws the owner's sheet, whose one answer calls `answer`, with a manager's PIN window beside it. */
function drawSheet(answer: () => void, pin = false): void {
  draw(
    html`<wt-step-sheet open heading="Why?">
        <button @click=${answer}>Dropped</button> </wt-step-sheet
      >${pin ? html`<wt-dialog open heading="PIN"></wt-dialog>` : nothing}`,
  );
}

async function shown(answer = () => {}, pin = false): Promise<WtStepSheet> {
  drawSheet(answer, pin);
  const sheet = sheetIn()!;
  await sheet.updateComplete;
  await endMotion(sheet);
  return sheet;
}

it("is closed at once and keeps the sheet until it has slid away", async () => {
  const sheet = await shown();
  sheet.querySelector("button")!.focus();
  drawNothing();
  expect(sheet.open).toBe(false);
  expect(deepActiveElement()).toBe(document.body);
  await frames(2);
  drawNothing();
  expect(sheetIn()).toBe(sheet);
  expect(sheet.textContent).toContain("Dropped");
  expect(layerOf(sheet).matches(":popover-open")).toBe(true);
  expect(layerOf(sheet).inert).toBe(true);
  await endMotion(sheet);
  expect(sheetIn()).toBeNull();
});

it("goes at once with reduced motion", async () => {
  await commands.emulateReducedMotion(true);
  await shown();
  drawNothing();
  expect(sheetIn()).toBeNull();
});

it("opened again halfway, is drawn afresh and answers its own taps", async () => {
  const first = vi.fn();
  const second = vi.fn();
  const old = await shown(first);
  drawNothing();
  await frames(2);
  drawSheet(second);
  const sheet = sheetIn()!;
  expect(sheet).not.toBe(old);
  expect(old.isConnected).toBe(false);
  await sheet.updateComplete;
  await endMotion(sheet);
  expect(sheetIn()).toBe(sheet);
  sheet.querySelector("button")!.click();
  expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
});

it("lets a manager's PIN window beside the sheet go at once", async () => {
  const sheet = await shown(undefined, true);
  expect(owner.querySelector<WtDialog>("wt-dialog")).not.toBeNull();
  drawNothing();
  expect(owner.querySelector("wt-dialog")).toBeNull();
  expect(sheetIn()).toBe(sheet);
  await endMotion(sheet);
  expect(sheetIn()).toBeNull();
});

it("leaves nothing behind when the page goes halfway", async () => {
  await shown();
  drawNothing();
  await frames(2);
  owner.remove();
  await expect.poll(sheetIn).toBeNull();
});

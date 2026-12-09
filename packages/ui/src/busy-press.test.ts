import { afterEach, expect, test, vi } from "vitest";
import { cdp, commands, userEvent } from "vitest/browser";
import { holdPressesWhileBusy } from "./busy-press.js";
import type { WtAnswerRow } from "./components/wt-answer-row.js";
import type { WtStepSheet } from "./components/wt-step-sheet.js";
import { cleanup, mount } from "./test-helpers.js";
import "./components/wt-answer-row.js";
import "./components/wt-step-sheet.js";

const mounted: HTMLElement[] = [];
afterEach(async () => {
  for (const each of mounted.splice(0)) each.remove();
  cleanup();
  vi.restoreAllMocks();
  await commands.parkPointer();
});

/** A host holding a button, held by the helper, beside a second button outside it. */
function setup() {
  const page = document.createElement("div");
  const host = document.createElement("div");
  const button = document.createElement("button");
  button.textContent = "Inside";
  const elsewhere = document.createElement("button");
  elsewhere.textContent = "Elsewhere";
  host.append(button);
  page.append(host, elsewhere);
  document.body.append(page);
  mounted.push(page);
  const state = { busy: false };
  holdPressesWhileBusy(host, () => state.busy);
  const clicks = vi.fn();
  host.addEventListener("click", clicks);
  return { host, button, elsewhere, state, clicks };
}

/** A real mouse event at the middle of `target`, through the browser's input. */
async function mouse(
  type: "mousePressed" | "mouseReleased" | "mouseMoved",
  target: Element,
  button: "left" | "right" = "left",
) {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const box = target.getBoundingClientRect();
  await cdp().send("Input.dispatchMouseEvent", {
    type,
    x: frame.left + (box.left + box.width / 2) * scale,
    y: frame.top + (box.top + box.height / 2) * scale,
    button,
    buttons: type === "mouseReleased" ? 0 : button === "left" ? 1 : 2,
    clickCount: 1,
  });
}

test("holds a click while busy and lets one through once it is not", () => {
  const { host, state, clicks } = setup();
  state.busy = true;
  host.click();
  expect(clicks).not.toHaveBeenCalled();
  state.busy = false;
  host.click();
  expect(clicks).toHaveBeenCalledOnce();
});

test("holds the click ending a mouse press begun while busy, then lets a click from code through", async () => {
  const { host, button, state, clicks } = setup();
  state.busy = true;
  await mouse("mousePressed", button);
  state.busy = false;
  await mouse("mouseReleased", button);
  expect(clicks).not.toHaveBeenCalled();
  host.click();
  expect(clicks).toHaveBeenCalledOnce();
});

test("a mouse press begun while busy and released elsewhere holds back no later click", async () => {
  const { host, button, elsewhere, state, clicks } = setup();
  state.busy = true;
  await mouse("mousePressed", button);
  await mouse("mouseMoved", elsewhere);
  state.busy = false;
  await mouse("mouseReleased", elsewhere);
  host.click();
  expect(clicks).toHaveBeenCalledOnce();
});

test("a Space press begun while busy whose release lands elsewhere holds back no later click", async () => {
  const { host, button, elsewhere, state, clicks } = setup();
  button.focus();
  state.busy = true;
  await userEvent.keyboard("{ >}");
  elsewhere.focus();
  state.busy = false;
  await userEvent.keyboard("{/ }");
  expect(clicks).not.toHaveBeenCalled();
  host.click();
  expect(clicks).toHaveBeenCalledOnce();
  button.focus();
  await userEvent.keyboard(" ");
  expect(clicks).toHaveBeenCalledTimes(2);
});

test("a listener the host's owner adds while capturing does not see a held click", () => {
  const { host, state } = setup();
  const own = vi.fn();
  host.addEventListener("click", own, { capture: true });
  state.busy = true;
  host.click();
  expect(own).not.toHaveBeenCalled();
});

test("a right-button press begun while busy holds back no later click", async () => {
  const { host, button, state, clicks } = setup();
  state.busy = true;
  await mouse("mousePressed", button, "right");
  state.busy = false;
  await mouse("mouseReleased", button, "right");
  expect(clicks).not.toHaveBeenCalled();
  host.click();
  expect(clicks).toHaveBeenCalledOnce();
});

test("an answer row pressed on its spinner, which goes when busy clears, holds back no later click", async () => {
  const row = (await mount(
    '<wt-answer-row label="Kitchen" amount="€7.80" busy></wt-answer-row>',
  )) as WtAnswerRow;
  const clicks = vi.fn();
  row.addEventListener("click", clicks);
  await mouse("mousePressed", row.shadowRoot!.querySelector('[part~="spinner"]')!);
  row.busy = false;
  await row.updateComplete;
  expect(row.shadowRoot!.querySelector('[part~="spinner"]')).toBeNull();
  await mouse("mouseReleased", row);
  expect(clicks).not.toHaveBeenCalled();
  row.click();
  expect(clicks).toHaveBeenCalledOnce();
});

test("a row pressed while it and its step sheet are busy, whose click the sheet holds, holds back no later click", async () => {
  const sheet = (await mount(
    '<wt-step-sheet heading="Why?" busy><wt-answer-row label="Kitchen" busy></wt-answer-row></wt-step-sheet>',
  )) as WtStepSheet;
  sheet.open = true;
  await sheet.updateComplete;
  const row = sheet.querySelector("wt-answer-row")!;
  const clicks = vi.fn();
  row.addEventListener("click", clicks);
  await mouse("mousePressed", row);
  await mouse("mouseReleased", row);
  row.busy = false;
  sheet.busy = false;
  await Promise.all([row.updateComplete, sheet.updateComplete]);
  expect(clicks).not.toHaveBeenCalled();
  row.click();
  expect(clicks).toHaveBeenCalledOnce();
});

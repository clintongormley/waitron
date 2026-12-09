import { afterEach, expect, test, vi } from "vitest";
import { cdp, commands, userEvent } from "vitest/browser";
import { holdPressesWhileBusy } from "./busy-press.js";

const mounted: HTMLElement[] = [];
afterEach(async () => {
  for (const each of mounted.splice(0)) each.remove();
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

/** A real left-button mouse event at the middle of `target`, through the browser's input. */
async function mouse(type: "mousePressed" | "mouseReleased" | "mouseMoved", target: Element) {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const box = target.getBoundingClientRect();
  await cdp().send("Input.dispatchMouseEvent", {
    type,
    x: frame.left + (box.left + box.width / 2) * scale,
    y: frame.top + (box.top + box.height / 2) * scale,
    button: "left",
    buttons: type === "mouseReleased" ? 0 : 1,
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
});

test("a listener the host's owner adds while capturing does not see a held click", () => {
  const { host, state } = setup();
  const own = vi.fn();
  host.addEventListener("click", own, { capture: true });
  state.busy = true;
  host.click();
  expect(own).not.toHaveBeenCalled();
});

test("listens on the window only while a press is held", async () => {
  const added = vi.spyOn(window, "addEventListener");
  const removed = vi.spyOn(window, "removeEventListener");
  const { host, button, state, clicks } = setup();
  expect(added).not.toHaveBeenCalled();
  state.busy = true;
  await mouse("mousePressed", button);
  state.busy = false;
  await mouse("mouseReleased", button);
  host.click();
  expect(clicks).toHaveBeenCalledOnce();
  const listeners = (spy: typeof added) =>
    spy.mock.calls.map(([type, listener]) => [type, listener]);
  expect(listeners(added).length).toBeGreaterThan(0);
  expect(listeners(removed)).toEqual(listeners(added));
});

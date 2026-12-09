/// <reference types="@vitest/browser-playwright" />
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { cdp, commands } from "vitest/browser";
import { cleanup, mount } from "./test-helpers.js";
import "./components/wt-answer-row.js";
import "./components/wt-choice-tile.js";

afterEach(async () => {
  cleanup();
  await commands.parkPointer();
});

/** The top window's viewport point at the middle of `target`, which is in this test frame. */
function pointOn(target: Element): { x: number; y: number } {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const box = target.getBoundingClientRect();
  return {
    x: frame.left + (box.left + box.width / 2) * scale,
    y: frame.top + (box.top + box.height / 2) * scale,
  };
}

async function touch(type: "touchStart" | "touchMove" | "touchEnd", target?: Element) {
  await cdp().send("Input.dispatchTouchEvent", {
    type,
    touchPoints: target === undefined ? [] : [pointOn(target)],
  });
}

describe.each([
  ["wt-choice-tile", '<wt-choice-tile label="Cheese" selected></wt-choice-tile>'],
  ["wt-answer-row", '<wt-answer-row label="Kitchen"></wt-answer-row>'],
])("%s", (_name, markup) => {
  async function setup() {
    const el = (await mount(markup)) as HTMLElement & {
      busy: boolean;
      updateComplete: Promise<unknown>;
    };
    const button = el.shadowRoot!.querySelector("button")!;
    const pressed = vi.fn();
    el.addEventListener("click", pressed);
    // Sees every click, held or not, before the host does.
    const arrived = vi.fn();
    window.addEventListener("click", arrived, { capture: true });
    onTestFinished(() => window.removeEventListener("click", arrived, { capture: true }));
    const setBusy = async (busy: boolean) => {
      el.busy = busy;
      await el.updateComplete;
    };
    return { el, button, pressed, arrived, setBusy };
  }

  // Three times, as how soon a touch's click follows its release varies from tap to tap.
  test("a touch begun while busy and lifted after does nothing, three times; a later tap does", async () => {
    const { el, button, pressed, arrived, setBusy } = await setup();
    for (const times of [1, 2, 3]) {
      await setBusy(true);
      await touch("touchStart", button);
      await setBusy(false);
      await touch("touchEnd");
      await vi.waitFor(() => expect(arrived).toHaveBeenCalledTimes(times));
    }
    expect(pressed).not.toHaveBeenCalled();
    await touch("touchStart", button);
    await touch("touchEnd");
    await vi.waitFor(() => expect(pressed).toHaveBeenCalledOnce());
    el.click();
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  test("a touch begun while busy and moved off, which the browser cancels, holds back no later click", async () => {
    const { el, button, pressed, arrived, setBusy } = await setup();
    const elsewhere = document.createElement("div");
    elsewhere.style.blockSize = "200px";
    el.after(elsewhere);
    await setBusy(true);
    await touch("touchStart", button);
    await touch("touchMove", elsewhere);
    await setBusy(false);
    await touch("touchEnd");
    expect([arrived, pressed].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
    el.click();
    expect(pressed).toHaveBeenCalledOnce();
  });
});

import { afterEach, expect, test, vi } from "vitest";

vi.mock("@waitron/ui", async (original) => ({
  ...(await original<typeof import("@waitron/ui")>()),
  startWithPopover: () => {},
}));
let marked: HTMLElement;
afterEach(() => {
  marked.remove();
  vi.unstubAllGlobals();
});

test("a short press the browser cancels clicks its button once main has run", async () => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
  await import("./main.js");
  marked = document.createElement("div");
  marked.toggleAttribute("data-buzz-on-click", true);
  marked.style.cssText = "position: fixed; inset: 0 auto auto 0;";
  const button = document.createElement("button");
  button.style.cssText = "inline-size: 60px; block-size: 60px;";
  marked.append(button);
  document.body.append(marked);
  let clicks = 0;
  button.addEventListener("click", () => clicks++);
  const init = { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true };
  button.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: 30, clientY: 30 }));
  button.dispatchEvent(new PointerEvent("pointercancel", init));
  const lift = new Touch({ identifier: 7, target: button, clientX: 31, clientY: 38 });
  button.dispatchEvent(new TouchEvent("touchend", { changedTouches: [lift], bubbles: true }));
  expect(clicks).toBe(1);
});

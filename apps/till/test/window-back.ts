import { expect, vi } from "vitest";
import type { TillApp } from "../src/till-app.js";
import { flush } from "./allergy-app-fixture.js";

/** Every element matching `selector` in `root` and in every shadow root inside it. */
export function drawn(root: Document | ShadowRoot, selector: string): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(selector)];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...drawn(each.shadowRoot, selector));
  return found;
}
export const openDialogs = (root: Document | ShadowRoot = document) => drawn(root, "dialog[open]");
export const openPopovers = () => drawn(document, ":popover-open");

export async function pressBack(el: TillApp): Promise<void> {
  const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  history.back();
  await popped;
  await flush(el, 6);
}

/** Holds the history move that `close` starts while `act` runs, then lets it go: `act` happens
 * while a closed window's step is still being removed, and checks the till calls no `history.go`,
 * `pushState` or `replaceState` meanwhile. */
export async function whileStepRemoval(
  close: () => Promise<void>,
  act: () => Promise<void>,
): Promise<void> {
  const go = history.go.bind(history);
  const held = vi.spyOn(history, "go").mockImplementation(() => {});
  const pushed = vi.spyOn(history, "pushState");
  const replaced = vi.spyOn(history, "replaceState");
  try {
    await close();
    await expect.poll(() => held.mock.calls).toEqual([[-1]]);
    pushed.mockClear();
    replaced.mockClear();
    await act();
    expect(held.mock.calls).toEqual([[-1]]);
    expect([pushed.mock.calls, replaced.mock.calls]).toEqual([[], []]);
  } finally {
    held.mockRestore();
    pushed.mockRestore();
    replaced.mockRestore();
  }
  go(-1);
}

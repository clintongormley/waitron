import { expect, onTestFinished, vi, type MockInstance } from "vitest";
import { navigationGuardFor } from "@waitron/ui";
import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import type { TillApp } from "../src/till-app.js";
import { emit, flush } from "./allergy-app-fixture.js";
import { drawn } from "./drawn.js";

export { drawn };
export const openDialogs = (root: Document | ShadowRoot = document) => drawn(root, "dialog[open]");
/** The open popovers: one sliding away is closed, though its layer still is one. */
export const openPopovers = () =>
  drawn(document, ":popover-open").filter((layer) => !layerLeaving(layer));

/** The addresses `pushState` was called with, without the test page's query. */
export function pushedPaths(push: MockInstance<History["pushState"]>): string[] {
  return push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname);
}

/** Waits for history to come to rest at entry `index` with address `pathname`, nothing pending: a
 * closed window's step removed. */
export async function settledAt(index: number, pathname: string): Promise<void> {
  const guard = navigationGuardFor(window)!;
  await expect
    .poll(() => [guard.hasPendingNavigation, guard.position.index, location.pathname])
    .toEqual([false, index, pathname]);
}

export type Entry = { index: number; pathname: string };

/** The page's own entry, once history is at rest on an address ending `ending`. */
export async function pageEntry(ending: RegExp): Promise<Entry> {
  const guard = navigationGuardFor(window)!;
  await expect.poll(() => !guard.hasPendingNavigation && location.pathname).toMatch(ending);
  return { index: guard.position.index, pathname: location.pathname };
}

/** A pending Back from the basket would close the order we just reopened. */
export async function reopenSentOrder(el: TillApp, id: string) {
  await pageEntry(/\/tabs\/counter$/);
  emit(el.shadowRoot!.querySelector("till-counter-screen")!, "pay-waiting-order", {
    id,
    openOnly: true,
  });
  await flush(el, 6);
}

/** Spies on the entries the till adds, rewrites or moves over from now on, until the test ends. */
export function trackHistory() {
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  const go = vi.spyOn(history, "go");
  onTestFinished(() => [push, replace, go].forEach((spy) => spy.mockRestore()));
  return { push, replace, go };
}

export async function pressBack(el: TillApp, move = () => history.back()): Promise<void> {
  const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  move();
  await popped;
  await flush(el, 6);
}

export const pressForward = (el: TillApp) => pressBack(el, () => history.forward());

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

/** Presses Back, which the till refuses, and runs `act` while the browser has yet to undo it.
 * Returns the spy on every move the till asks for, until the test ends. */
export async function whileUndoingBack(act: () => Promise<void>) {
  const go = history.go.bind(history);
  let holding = true;
  const moves = vi.spyOn(history, "go").mockImplementation((delta) => {
    if (!holding) go(delta);
  });
  onTestFinished(() => moves.mockRestore());
  history.back();
  await expect.poll(() => moves.mock.calls).toEqual([[1]]);
  await act();
  expect(moves.mock.calls).toEqual([[1]]);
  holding = false;
  go(1);
  return moves;
}

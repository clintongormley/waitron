import { afterEach, expect, test, vi } from "vitest";
import { MOVED_PRESS_GUARD_MS } from "./busy-press.js";
import { MovedItems } from "./moved-press.js";

const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const each of mounted.splice(0)) each.remove();
  vi.restoreAllMocks();
});

/** Runs `body` with `performance.now` under the test's control, restoring it before the hooks. */
function withClock(body: () => void) {
  vi.useFakeTimers({ toFake: ["performance"] });
  try {
    body();
  } finally {
    vi.useRealTimers();
  }
}

function card(id: string) {
  const element = document.createElement("div");
  element.dataset.id = id;
  document.body.append(element);
  mounted.push(element);
  const clicks = vi.fn();
  element.addEventListener("click", clicks);
  return { element, clicks };
}

test("an item that moved up counts as moved until the guard time is over", () =>
  withClock(() => {
    const moved = new MovedItems();
    vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS * 2);
    moved.reorder(["a", "b", "c"], ["b", "c"]);
    expect(moved.movedWithin("b")).toBe(true);
    expect(moved.movedWithin("c")).toBe(true);
    vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS - 1);
    expect(moved.movedWithin("b")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(moved.movedWithin("b")).toBe(false);
  }));

test("an item that stayed in place, moved down or is new past the old list's end has not moved", () =>
  withClock(() => {
    const moved = new MovedItems();
    moved.reorder(["a", "b", "c"], ["b", "a", "c", "new"]);
    expect(moved.movedWithin("new")).toBe(false);
    expect(moved.movedWithin("a")).toBe(false);
    expect(moved.movedWithin("c")).toBe(false);
    expect(moved.movedWithin(undefined)).toBe(false);
  }));

test("a new item in a place a card held counts as moved", () =>
  withClock(() => {
    const moved = new MovedItems();
    moved.reorder(["a", "b"], ["new", "b"]);
    expect(moved.movedWithin("new")).toBe(true);
    expect(moved.movedWithin("b")).toBe(false);
    moved.reorder(["new", "b"], ["new", "b", "later"]);
    expect(moved.movedWithin("later")).toBe(false);
    moved.reorder(["b"], ["only"]);
    expect(moved.movedWithin("only")).toBe(true);
  }));

test("the first list guards nothing", () =>
  withClock(() => {
    const moved = new MovedItems();
    moved.reorder([], ["a", "b"]);
    expect(moved.movedWithin("a")).toBe(false);
    expect(moved.movedWithin("b")).toBe(false);
  }));

test("an item that moved up by a reorder alone counts as moved", () =>
  withClock(() => {
    const moved = new MovedItems();
    moved.reorder(["a", "b"], ["b", "a"]);
    expect(moved.movedWithin("b")).toBe(true);
    expect(moved.movedWithin("a")).toBe(false);
  }));

test("a later change that leaves a moved item in place keeps its time", () =>
  withClock(() => {
    const moved = new MovedItems();
    moved.reorder(["a", "b", "c"], ["b", "c"]);
    vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS - 100);
    moved.reorder(["b", "c"], ["b"]);
    expect(moved.movedWithin("b")).toBe(true);
    vi.advanceTimersByTime(100);
    expect(moved.movedWithin("b")).toBe(false);
  }));

test("an item that goes is forgotten, so it comes back without the hold", () =>
  withClock(() => {
    const moved = new MovedItems();
    moved.reorder(["a", "b"], ["b"]);
    moved.reorder(["b"], []);
    moved.reorder([], ["b"]);
    expect(moved.movedWithin("b")).toBe(false);
  }));

test("holds a press on a card while the item it shows has just moved, or while busy", () =>
  withClock(() => {
    const moved = new MovedItems();
    const { element, clicks } = card("b");
    const state = { busy: false };
    moved.holdPresses(
      element,
      () => element.dataset.id,
      () => state.busy,
    );
    moved.reorder(["a", "b"], ["b"]);
    element.click();
    expect(clicks).not.toHaveBeenCalled();
    vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS);
    element.click();
    expect(clicks).toHaveBeenCalledOnce();
    state.busy = true;
    element.click();
    expect(clicks).toHaveBeenCalledOnce();
  }));

test("reads which item a card shows when the press comes, not when it was held", () =>
  withClock(() => {
    const moved = new MovedItems();
    const { element, clicks } = card("a");
    moved.holdPresses(
      element,
      () => element.dataset.id,
      () => false,
    );
    moved.reorder(["a", "b"], ["b"]);
    element.click();
    expect(clicks).toHaveBeenCalledOnce();
    element.dataset.id = "b";
    element.click();
    expect(clicks).toHaveBeenCalledOnce();
  }));

test("holds a pointer press begun inside the guard time whose click comes after it", () =>
  withClock(() => {
    const moved = new MovedItems();
    const { element, clicks } = card("b");
    moved.holdPresses(
      element,
      () => element.dataset.id,
      () => false,
    );
    moved.reorder(["a", "b"], ["b"]);
    const press = () => element.dispatchEvent(new PointerEvent("pointerdown"));
    const release = () => element.dispatchEvent(new MouseEvent("click", { detail: 1 }));
    vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS - 50);
    press();
    vi.advanceTimersByTime(100);
    release();
    expect(clicks).not.toHaveBeenCalled();
    press();
    release();
    expect(clicks).toHaveBeenCalledOnce();
  }));

test("holding the same card again adds no second set of listeners", () => {
  const moved = new MovedItems();
  const { element } = card("a");
  const listen = vi.spyOn(element, "addEventListener");
  moved.holdPresses(
    element,
    () => element.dataset.id,
    () => false,
  );
  const once = listen.mock.calls.length;
  expect(once).toBeGreaterThan(0);
  moved.holdPresses(
    element,
    () => element.dataset.id,
    () => false,
  );
  expect(listen).toHaveBeenCalledTimes(once);
});

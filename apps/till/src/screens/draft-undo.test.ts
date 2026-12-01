import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftStore } from "../state/draft-sync.js";
import type { OrderLine } from "../state/working-order.js";
import { setLocale } from "../i18n/t.js";
import { beer } from "./till-table-order-screen.test-helpers.js";
import { DraftUndo, UNDO_LIMIT_MS, UNDO_SHOWN_MS } from "./draft-undo.js";

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
});
afterEach(() => {
  vi.useRealTimers();
  setLocale("en");
});

const croquettes = {
  ...beer,
  id: "croquettes",
  menuItemId: "offer-croquettes",
  name: "Croquettes",
  customerName: { en: "Homemade croquettes", es: "Croquetas caseras" },
  kitchenName: "CROQ",
};
const bravas = {
  ...beer,
  id: "bravas",
  menuItemId: "offer-bravas",
  name: "Bravas",
  customerName: { en: "Spicy potatoes", es: "Patatas bravas" },
  kitchenName: "BRAV",
};

function setUp(lines: OrderLine[]) {
  const store = new DraftStore();
  store.loadFrom("draft", lines);
  const releases: ReturnType<typeof vi.fn>[] = [];
  const holds: { pending: boolean; ended: () => void }[] = [];
  store.holdSaves = (ended) => {
    const hold = { release: vi.fn(), pending: true, ended };
    releases.push(hold.release);
    holds.push(hold);
    return hold;
  };
  const host = {
    addController: vi.fn(),
    removeController: () => {},
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  };
  const undo = new DraftUndo(host);
  return { store, undo, releases, holds, host };
}

const order = (): OrderLine[] => [
  { product: beer, quantity: "1", place: { kind: "fire" } },
  { product: croquettes, quantity: "1", place: { kind: "fire" } },
  { product: bravas, quantity: "2", place: { kind: "new", slot: 1 } },
];

describe("the message", () => {
  it("names one dish, a dish with its count, or the count of dishes", () => {
    const { store, undo } = setUp(order());
    undo.remove(store, [store.lines[1]!]);
    expect(undo.message).toBe("Croquettes removed");
    undo.remove(store, [store.lines[1]!]);
    expect(undo.message).toBe("2 Bravas removed");
    store.loadFrom("draft", order());
    undo.remove(store, store.lines);
    expect(undo.message).toBe("4 dishes removed");
  });

  it("is in Spanish", () => {
    setLocale("es");
    const { store, undo } = setUp(order());
    undo.remove(store, [store.lines[1]!]);
    expect(undo.message).toBe("Quitado: Croquettes");
    undo.remove(store, store.lines);
    expect(undo.message).toBe("3 platos quitados");
  });
});

it("ends at 5 seconds, releasing the hold on the draft's save", () => {
  const { store, undo, releases } = setUp(order());
  undo.remove(store, [store.lines[1]!]);
  expect(store.lines.map((line) => line.product.id)).toEqual(["beer", "bravas"]);
  vi.advanceTimersByTime(UNDO_SHOWN_MS - 1);
  expect(undo.message).toBe("Croquettes removed");
  expect(releases[0]).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(undo.message).toBeUndefined();
  expect(releases[0]).toHaveBeenCalledOnce();
});

it("pauses while focus is inside the bar, then runs on for what was left", () => {
  const { store, undo, releases } = setUp(order());
  undo.remove(store, [store.lines[1]!]);
  vi.advanceTimersByTime(2_000);
  undo.focus(true);
  vi.advanceTimersByTime(8_000);
  expect(undo.message).toBe("Croquettes removed");
  undo.focus(false);
  vi.advanceTimersByTime(2_999);
  expect(undo.message).toBe("Croquettes removed");
  vi.advanceTimersByTime(1);
  expect(undo.message).toBeUndefined();
  expect(releases[0]).toHaveBeenCalledOnce();
});

it("never runs past 30 seconds from the removal, focus or not", () => {
  const { store, undo, releases } = setUp(order());
  undo.remove(store, [store.lines[1]!]);
  undo.focus(true);
  vi.advanceTimersByTime(UNDO_LIMIT_MS - 1);
  expect(undo.message).toBe("Croquettes removed");
  vi.advanceTimersByTime(1);
  expect(undo.message).toBeUndefined();
  expect(releases[0]).toHaveBeenCalledOnce();
  undo.focus(false);
  vi.advanceTimersByTime(UNDO_SHOWN_MS);
  expect(releases[0]).toHaveBeenCalledOnce();
});

it("Undo puts back the same lines and releases the hold, which a later end does not release again", () => {
  const { store, undo, releases } = setUp(order());
  const before = store.lines;
  undo.remove(store, [store.lines[1]!]);
  undo.undo();
  expect(store.lines).toEqual(before);
  expect(store.lines.every((line, at) => line === before[at])).toBe(true);
  expect(undo.message).toBeUndefined();
  expect(releases[0]).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(UNDO_LIMIT_MS);
  undo.end();
  expect(releases[0]).toHaveBeenCalledOnce();
});

describe("ends at once", () => {
  it("on another edit, but not on a change that leaves the lines alone", () => {
    const { store, undo, releases } = setUp(order());
    undo.remove(store, [store.lines[1]!]);
    store.holdBoxTotal("9.00");
    expect(undo.message).toBe("Croquettes removed");
    store.setLineQuantity(0, "2");
    expect(undo.message).toBeUndefined();
    expect(releases[0]).toHaveBeenCalledOnce();
    expect(store.lines.map((line) => line.product.id)).toEqual(["beer", "bravas"]);
  });

  it("when the draft starts sending", () => {
    const { store, undo, releases } = setUp(order());
    undo.remove(store, [store.lines[1]!]);
    store.sending = true;
    expect(undo.message).toBeUndefined();
    expect(releases[0]).toHaveBeenCalledOnce();
  });

  it("on a second removal, which keeps the first and can undo only itself", () => {
    const { store, undo, releases } = setUp(order());
    undo.remove(store, [store.lines[1]!]);
    undo.remove(store, [store.lines[0]!]);
    expect(releases[0]).toHaveBeenCalledOnce();
    expect(releases[1]).not.toHaveBeenCalled();
    expect(undo.message).toBe("Beer removed");
    undo.undo();
    expect(store.lines.map((line) => line.product.id)).toEqual(["beer", "bravas"]);
  });
});

it("offers nothing when the draft refuses the removal", () => {
  const { store, undo, releases } = setUp(order());
  store.sending = true;
  undo.remove(store, [store.lines[1]!]);
  expect(store.lineCount).toBe(3);
  expect(undo.message).toBeUndefined();
  expect(releases.every((release) => release.mock.calls.length === 1)).toBe(true);
});

it("is the host's controller, redrawing it on each change and ending with it", () => {
  const { store, undo, releases, host } = setUp(order());
  expect(host.addController).toHaveBeenCalledWith(undo);
  undo.remove(store, [store.lines[1]!]);
  expect(host.requestUpdate).toHaveBeenCalledOnce();
  undo.hostDisconnected();
  expect(undo.message).toBeUndefined();
  expect(releases[0]).toHaveBeenCalledOnce();
  expect(host.requestUpdate).toHaveBeenCalledTimes(2);
});

it("closes without putting the dish back when a flush ends the hold", () => {
  const { store, undo, holds } = setUp(order());
  undo.remove(store, [store.lines[1]!]);
  holds[0]!.ended();
  expect(undo.message).toBeUndefined();
  undo.undo();
  expect(store.lines.map((line) => line.product.id)).toEqual(["beer", "bravas"]);
});

it("ends when another draft is loaded into the store, even one as empty as the removal left it", () => {
  const { store, undo, releases } = setUp([{ product: croquettes, quantity: "1" }]);
  undo.remove(store, store.lines);
  expect(store.lineCount).toBe(0);
  store.loadFrom("another", []);
  expect(undo.message).toBeUndefined();
  expect(releases[0]).toHaveBeenCalledOnce();
  undo.undo();
  expect(store.lineCount).toBe(0);
});

it("keeps the 30 seconds of the oldest removal not yet saved", () => {
  const { store, undo, releases, holds } = setUp([
    ...order(),
    { product: beer, quantity: "1", place: { kind: "fire" } },
  ]);
  undo.remove(store, [store.lines[1]!]);
  undo.focus(true);
  vi.advanceTimersByTime(29_000);
  undo.remove(store, [store.lines[1]!]);
  undo.focus(true);
  vi.advanceTimersByTime(999);
  expect(undo.message).toBe("2 Bravas removed");
  vi.advanceTimersByTime(1);
  expect(undo.message).toBeUndefined();
  expect(releases[1]).toHaveBeenCalledOnce();

  undo.remove(store, [store.lines[1]!]);
  vi.advanceTimersByTime(0);
  expect(undo.message).toBeUndefined();

  holds[2]!.pending = false;
  undo.remove(store, [store.lines[0]!]);
  vi.advanceTimersByTime(UNDO_SHOWN_MS - 1);
  expect(undo.message).toBe("Beer removed");
});

it("keeps its times when the wall clock is corrected", () => {
  const { store, undo } = setUp(order());
  undo.remove(store, [store.lines[1]!]);
  vi.setSystemTime(Date.now() - 60_000);
  undo.focus(true);
  undo.focus(false);
  vi.advanceTimersByTime(UNDO_SHOWN_MS);
  expect(undo.message).toBeUndefined();
});

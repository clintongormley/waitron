import { expect, it } from "vitest";
import { canHandOverCounterOrder, waitingOrderReady } from "./counter-ready.js";

const counts = { ordered: 1, waiting: 0, held: 0, unsent: 0 };
const order = { status: "settled", collectedAt: null, counts, canHandOver: true };

it("distinguishes a placed order from one staff can hand over", () => {
  const counter = { ...order, releasedAt: null, fired: 1 };
  expect(canHandOverCounterOrder(counter, counts)).toBe(true);
  expect(canHandOverCounterOrder({ ...counter, fired: 0 }, counts)).toBe(false);
  const placed = { ...counter, status: "placed", canHandOver: false };
  expect(canHandOverCounterOrder(placed, counts)).toBe(false);
  expect(waitingOrderReady(placed)).toBe(true);
  expect(waitingOrderReady({ ...order, canHandOver: false })).toBe(false);
  const collected = { ...counter, collectedAt: "12:00" };
  expect(canHandOverCounterOrder(collected, counts)).toBe(false);
  expect(waitingOrderReady(collected)).toBe(false);
});

it.each([{ ordered: 0 }, { waiting: 1 }, { held: 1 }, { unsent: 1 }])(
  "keeps incomplete orders out of Ready with %o",
  (change) => expect(waitingOrderReady({ ...order, counts: { ...counts, ...change } })).toBe(false),
);

it("allows early handover of a released order while guest readiness waits for cooking or the promised time", () => {
  const released = { ...order, releasedAt: "2026-12-24T11:50:00Z" };
  expect(canHandOverCounterOrder(released, counts)).toBe(true);
  expect(canHandOverCounterOrder(released, { ...counts, unsent: 1 })).toBe(false);
  const early = {
    started: false,
    wantedAt: "2026-12-24T12:00:00Z",
    now: Date.parse(released.releasedAt),
  };
  expect(waitingOrderReady(order, early)).toBe(false);
  expect(waitingOrderReady(order, { ...early, started: true })).toBe(true);
  expect(waitingOrderReady(order, { ...early, now: Date.parse(early.wantedAt) })).toBe(true);
});

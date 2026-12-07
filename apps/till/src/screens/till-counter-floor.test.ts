import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillCounterFloor } from "./till-counter-floor.js";
import "./till-counter-floor.js";

afterEach(cleanupWidgets);

const open: CounterWaitingOrder = {
  items: [{ lineId: "line-436", name: "Croquetas", quantity: "2", note: null, extras: [] }],
  id: "waiting-436",
  orderNumber: 436,
  label: null,
  status: "settled",
  openedAt: "2026-12-05T10:00:00.000Z",
  settledAt: "2026-12-05T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "7.80",
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
};

const ready: CounterWaitingOrder = {
  ...open,
  items: [{ lineId: "line-437", name: "Tortilla", quantity: "1", note: null, extras: [] }],
  id: "waiting-437",
  orderNumber: 437,
  readyAt: "2026-12-05T10:05:00.000Z",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 1 },
};

it("A1891 opening an order in one Counter list closes the order open in the other", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [open, ready],
  });
  const lists = [...el.shadowRoot!.querySelectorAll<LitElement>("till-counter-waiting")];
  expect(lists.map((list) => list.hasAttribute("ready"))).toEqual([true, false]);
  await Promise.all(lists.map((list) => list.updateComplete));
  const summary = (list: LitElement) =>
    list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
  const expandedStates = () => lists.map((list) => summary(list).getAttribute("aria-expanded"));
  const [readyList, openList] = lists as [LitElement, LitElement];

  await userEvent.click(summary(openList));
  await Promise.all(lists.map((list) => list.updateComplete));
  expect(expandedStates()).toEqual(["false", "true"]);

  await userEvent.click(summary(readyList));
  await Promise.all(lists.map((list) => list.updateComplete));
  expect(expandedStates()).toEqual(["true", "false"]);

  await userEvent.click(summary(openList));
  await Promise.all(lists.map((list) => list.updateComplete));
  expect(expandedStates()).toEqual(["false", "true"]);
});

const shapes = (el: TillCounterFloor) =>
  el.shadowRoot!.querySelectorAll(
    ".new-order ~ .first-content-read .read-list-shapes wt-placeholder",
  );

it("draws grey list shapes under New order while the lists have not loaded because no box answers", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    ordersUnreachable: true,
  });

  expect(shapes(el)).toHaveLength(4);
  expect(el.shadowRoot!.querySelector(".read-list-shapes")!.getAttribute("aria-hidden")).toBe(
    "true",
  );
});

it.each([
  ["the lists are still loading from a box that answers", { ordersUnreachable: false }],
  ["the lists loaded empty", { ordersAnswered: true, ordersUnreachable: false }],
])("draws no list shapes while %s", async (_case, props) => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    ...props,
  });

  expect(shapes(el)).toHaveLength(0);
});

it("draws the loaded orders, and no list shapes, while no box answers after they loaded", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [open],
    ordersUnreachable: true,
  });

  expect(shapes(el)).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("till-counter-waiting")).not.toBeNull();
});

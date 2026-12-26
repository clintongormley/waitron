import { expect, it, vi } from "vitest";
import { TillApi } from "../api/client.js";
import type { SaleDeadEndAnswer } from "../api/drafts-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { CounterPlacementOptions } from "../screens/till-counter-placement.js";
import {
  askCounterDeadEnds,
  counterSaleLines,
  readCounterLines,
  rereadDiscountedTotal,
} from "./counter-round.js";
import { WorkingOrderStore } from "./working-order.js";

function dish(id: string, name: string): TillProduct {
  return {
    id,
    menuItemId: id,
    name,
    pricingUnit: "each",
    unitPrice: "4.00",
    category: null,
    allergens: null,
  };
}

const bread = { product: dish("bread", "Bread"), quantity: "1", workingOrderLineId: "sent-bread" };
const soup = { product: dish("soup", "Soup"), quantity: "1" };
const chips = { product: dish("chips", "Chips"), quantity: "1" };
const pie = { product: dish("pie", "Pie"), quantity: "1" };

function unavailable(...dishes: [key: string, name: string][]): SaleDeadEndAnswer {
  return {
    sends: true,
    needsPreparation: true,
    numbered: false,
    deadEnds: dishes.map(([key, name]) => ({
      key,
      name,
      quantity: "1",
      stationId: "pass",
      stationName: "Pass",
      why: "closed",
    })),
    stations: [],
  };
}

it("keeps a saved dish's old menu version out of Pay and Send requests", () => {
  const store = new WorkingOrderStore();
  const product = { ...soup.product, menuVersionId: "old" };
  store.loadFrom("parked", [
    { ...soup, product, workingOrderLineId: "saved" },
    { ...soup, product, workingOrderLineId: "starter", setMenuId: "lunch" },
  ]);
  store.addProduct({ ...soup.product, menuVersionId: "live" }, "1");
  expect(counterSaleLines(store).map((line) => line.menuVersionId)).toEqual([
    undefined,
    "old",
    "live",
  ]);
  expect(store.lines[0]!.product.menuVersionId).toBe("old");
});

it.each([
  {
    removed: ["0", "2"],
    answer: unavailable(["0", "Soup"], ["2", "Pie"]),
    left: ["Bread", "Chips"],
    canSend: true,
  },
  {
    removed: ["0", "1", "2"],
    answer: unavailable(["0", "Soup"], ["1", "Chips"], ["2", "Pie"]),
    left: ["Bread"],
    canSend: false,
  },
])(
  "keeps only the dishes staff did not remove from a new round ($left)",
  async ({ removed, answer, left, canSend }) => {
    const store = new WorkingOrderStore();
    store.loadFrom("order", [bread, soup, chips, pie]);
    const api = new TillApi();
    const preview = vi.spyOn(api, "askSaleDeadEnds").mockResolvedValue(answer);

    const closedOrder = { zoneId: "counter", occurrenceKey: "early" };
    const result = await askCounterDeadEnds(api, store, "counter", {
      step: "edit",
      closedOrder,
      proceedWithoutAnswer: false,
      clearInactiveChoices: false,
      open: async () => ({ choices: {}, removed }),
    });

    expect(preview).toHaveBeenCalledExactlyOnceWith(
      [
        { menuItemId: "soup", quantity: "1", makeAt: null },
        { menuItemId: "chips", quantity: "1", makeAt: null },
        { menuItemId: "pie", quantity: "1", makeAt: null },
      ],
      "order",
      closedOrder,
    );
    expect(store.lines.map(({ product }) => product.name)).toEqual(left);
    expect(store.lines[0]?.workingOrderLineId).toBe("sent-bread");
    expect(result).toBe(canSend);
  },
);

it.each([true, false])(
  "returns the caller's choice when a routing preview never answers (%s)",
  async (proceedWithoutAnswer) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const store = new WorkingOrderStore();
      store.loadFrom("order", [bread, soup]);
      const api = new TillApi();
      vi.spyOn(api, "askSaleDeadEnds").mockReturnValue(new Promise(() => {}));
      const open = vi.fn(async () => null);
      const result = askCounterDeadEnds(api, store, "counter", {
        step: "edit",
        proceedWithoutAnswer,
        clearInactiveChoices: false,
        open,
      });

      await vi.advanceTimersByTimeAsync(3_000);
      await expect(result).resolves.toBe(proceedWithoutAnswer);
      expect(open).not.toHaveBeenCalled();
      expect(store.lines.map(({ product }) => product.name)).toEqual(["Bread", "Soup"]);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("discards a routing answer for the previous opening of the same order", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("order", [bread, soup]);
  const api = new TillApi();
  let answer!: (result: SaleDeadEndAnswer) => void;
  const pending = new Promise<SaleDeadEndAnswer>((resolve) => (answer = resolve));
  vi.spyOn(api, "askSaleDeadEnds").mockReturnValue(pending);
  const open = vi.fn(async () => ({ choices: {}, removed: ["0"] }));
  const result = askCounterDeadEnds(api, store, "counter", {
    step: "edit",
    proceedWithoutAnswer: true,
    clearInactiveChoices: false,
    open,
  });

  store.loadFrom("order", [bread, pie]);
  answer(unavailable(["0", "Soup"]));

  await expect(result).resolves.toBe(false);
  expect(open).not.toHaveBeenCalled();
  expect(store.lines.map(({ product }) => product.name)).toEqual(["Bread", "Pie"]);
});

it("answers an order's lines at their revision, and none once the order is paid", async () => {
  const api = new TillApi();
  const read = vi.spyOn(api, "getTabLines");
  const answer = { lines: [], revision: 7, receiptTradingName: null };
  read.mockResolvedValueOnce(answer);
  expect(await readCounterLines(api, "order")).toEqual({
    orderId: "order",
    revision: 7,
    lines: [],
  });
  read.mockResolvedValueOnce({ ...answer, settled: true });
  expect(await readCounterLines(api, "order")).toBeNull();
});

it.each([
  { needsPreparation: true, numbered: false, label: undefined, askName: true },
  { needsPreparation: true, numbered: false, label: "Pat", askName: false },
  { needsPreparation: true, numbered: true, label: undefined, askName: false },
  { needsPreparation: true, numbered: true, label: undefined, askName: false, first: true },
  { needsPreparation: false, numbered: false, label: undefined, askName: false },
  {
    needsPreparation: true,
    numbered: true,
    label: undefined,
    askName: true,
    first: true,
    unplaced: true,
  },
  {
    needsPreparation: false,
    numbered: false,
    label: "Pat",
    askName: true,
    first: true,
    unplaced: true,
  },
])(
  "checks collection before station choices for $needsPreparation / $numbered / $label / $first / $unplaced",
  async ({ needsPreparation, numbered, label, askName, first, unplaced }) => {
    const store = new WorkingOrderStore();
    store.loadFrom("order", [bread, soup], label);
    store.unplaced = unplaced ?? false;
    const api = new TillApi();
    vi.spyOn(api, "askSaleDeadEnds").mockResolvedValue({
      ...unavailable(["0", "Soup"]),
      needsPreparation,
      numbered,
    });
    const open = vi.fn(async () => null);
    const check = vi.fn(async () => false);
    expect(
      await askCounterDeadEnds(api, store, "counter", {
        step: first ? "place" : "edit",
        proceedWithoutAnswer: true,
        clearInactiveChoices: false,
        open,
        check,
      }),
    ).toBe(false);
    expect(check).toHaveBeenCalledExactlyOnceWith({
      askName,
      numberedSend: numbered && first === true,
      needsPreparation,
      marked: [],
    });
    expect(open).not.toHaveBeenCalled();
  },
);

it("still asks about marked dishes without asking for a name when the preview times out", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const store = new WorkingOrderStore();
    const lateSoup = { ...soup, endedPeriod: { menuId: "lunch", periodName: "Lunch" } };
    store.loadFrom("order", [bread, lateSoup]);
    const api = new TillApi();
    vi.spyOn(api, "askSaleDeadEnds").mockReturnValue(new Promise(() => {}));
    const check = vi.fn(async () => false);
    const result = askCounterDeadEnds(api, store, "counter", {
      step: "pay",
      proceedWithoutAnswer: true,
      clearInactiveChoices: false,
      open: async () => null,
      check,
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await result).toBe(false);
    expect(check).toHaveBeenCalledExactlyOnceWith({
      askName: false,
      numberedSend: false,
      needsPreparation: false,
      marked: [lateSoup],
    });
  } finally {
    vi.useRealTimers();
  }
});

it("stops Pay if the same order was reopened during the read", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("order", [soup]);
  const api = new TillApi();
  vi.spyOn(api, "askSaleDeadEnds").mockResolvedValue(unavailable());
  const check = vi.fn(async () => true);
  const paying = askCounterDeadEnds(api, store, "counter", {
    step: "pay",
    proceedWithoutAnswer: true,
    clearInactiveChoices: false,
    open: async () => null,
    check,
  });
  store.loadFrom("order", [pie]);
  expect(await paying).toBe(false);
  expect(check).not.toHaveBeenCalled();
});

it("checks Pay once against the remaining dishes and their chosen stations", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("order", [soup, pie]);
  const api = new TillApi();
  const preview = vi
    .spyOn(api, "askSaleDeadEnds")
    .mockResolvedValueOnce({
      ...unavailable(["0", "Soup"], ["1", "Pie"]),
      allergy: { snapshot: null, dishes: [] },
    })
    .mockResolvedValueOnce({ ...unavailable(), needsPreparation: false });
  const check = vi.fn(async () => true);
  expect(
    await askCounterDeadEnds(api, store, "counter", {
      step: "pay",
      proceedWithoutAnswer: true,
      clearInactiveChoices: false,
      check,
      open: async () => ({ removed: ["0"], choices: { "1": "here" } }),
    }),
  ).toBe(true);
  expect(preview.mock.calls[1]?.[0]).toMatchObject({
    lines: [{ menuItemId: "pie", makeAt: "here" }],
  });
  expect(check).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ needsPreparation: false, allergy: undefined }),
  );
});

it.each([
  ["takes the box's sum for the order still held", "order", 5, "9.00"],
  ["drops the sum once another order is held at the same revision", "other", 5, undefined],
  ["drops the sum once the order has moved on", "order", 6, undefined],
  ["leaves the sum out when the box cannot be read", "order", 5, undefined, true],
])("%s", async (_, id, revision, total, fails = false) => {
  const store = new WorkingOrderStore();
  store.loadFrom("order", [bread], undefined, 5);
  let answer!: (order: object) => void;
  const noteCounter = vi.fn();
  const done = rereadDiscountedTotal({
    store,
    billDiscounts: { counterFor: () => [{}], noteCounter },
    api: () => ({ retrieveWorkingOrder: () => new Promise((resolve) => (answer = resolve)) }),
  } as unknown as CounterPlacementOptions);
  store.loadFrom(id, [bread], undefined, revision);
  answer(
    fails ? Promise.reject(new Error("offline")) : { id: "order", revision: 5, total: "9.00" },
  );
  await done;
  expect(store.boxTotal?.total).toBe(total);
  expect(noteCounter).toHaveBeenCalledTimes(total === undefined ? 0 : 1);
});

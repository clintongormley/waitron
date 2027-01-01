import { expect, it, vi } from "vitest";
import { TillApi } from "../api/client.js";
import type { SalePreview } from "../api/drafts-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { CounterPlacementOptions } from "../screens/till-counter-placement.js";
import {
  previewCounterOrder,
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

const previewAnswer: SalePreview = {
  sends: true,
  needsPreparation: true,
  numbered: false,
  stations: [],
};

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

it("previews only additions to a closed order and keeps the full round", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("order", [bread, soup, chips, pie]);
  const api = new TillApi();
  const preview = vi.spyOn(api, "previewSale").mockResolvedValue(previewAnswer);

  const closedOrder = { zoneId: "counter", occurrenceKey: "early" };
  const result = await previewCounterOrder(api, store, "counter", {
    step: "edit",
    closedOrder,
    proceedWithoutAnswer: false,
    clearInactiveChoices: false,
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
  expect(store.lines.map(({ product }) => product.name)).toEqual(["Bread", "Soup", "Chips", "Pie"]);
  expect(store.lines[0]?.workingOrderLineId).toBe("sent-bread");
  expect(result).toBe(true);
});

it.each([true, false])(
  "returns the caller's choice when a routing preview never answers (%s)",
  async (proceedWithoutAnswer) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const store = new WorkingOrderStore();
      store.loadFrom("order", [bread, soup]);
      const api = new TillApi();
      vi.spyOn(api, "previewSale").mockReturnValue(new Promise(() => {}));
      const result = previewCounterOrder(api, store, "counter", {
        step: "edit",
        proceedWithoutAnswer,
        clearInactiveChoices: false,
      });

      await vi.advanceTimersByTimeAsync(3_000);
      await expect(result).resolves.toBe(proceedWithoutAnswer);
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
  let answer!: (result: SalePreview) => void;
  const pending = new Promise<SalePreview>((resolve) => (answer = resolve));
  vi.spyOn(api, "previewSale").mockReturnValue(pending);
  const result = previewCounterOrder(api, store, "counter", {
    step: "edit",
    proceedWithoutAnswer: true,
    clearInactiveChoices: false,
  });

  store.loadFrom("order", [bread, pie]);
  answer(previewAnswer);

  await expect(result).resolves.toBe(false);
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
  "checks collection for $needsPreparation / $numbered / $label / $first / $unplaced",
  async ({ needsPreparation, numbered, label, askName, first, unplaced }) => {
    const store = new WorkingOrderStore();
    store.loadFrom("order", [bread, soup], label);
    store.unplaced = unplaced ?? false;
    const api = new TillApi();
    vi.spyOn(api, "previewSale").mockResolvedValue({
      ...previewAnswer,
      needsPreparation,
      numbered,
    });
    const check = vi.fn(async () => false);
    expect(
      await previewCounterOrder(api, store, "counter", {
        step: first ? "place" : "edit",
        proceedWithoutAnswer: true,
        clearInactiveChoices: false,
        check,
      }),
    ).toBe(false);
    expect(check).toHaveBeenCalledExactlyOnceWith({
      askName,
      numberedSend: numbered && first === true,
      needsPreparation,
      marked: [],
    });
  },
);

it("still asks about marked dishes without asking for a name when the preview times out", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const store = new WorkingOrderStore();
    const lateSoup = { ...soup, endedPeriod: { menuId: "lunch", periodName: "Lunch" } };
    store.loadFrom("order", [bread, lateSoup]);
    const api = new TillApi();
    vi.spyOn(api, "previewSale").mockReturnValue(new Promise(() => {}));
    const check = vi.fn(async () => false);
    const result = previewCounterOrder(api, store, "counter", {
      step: "pay",
      proceedWithoutAnswer: true,
      clearInactiveChoices: false,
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
  vi.spyOn(api, "previewSale").mockResolvedValue(previewAnswer);
  const check = vi.fn(async () => true);
  const paying = previewCounterOrder(api, store, "counter", {
    step: "pay",
    proceedWithoutAnswer: true,
    clearInactiveChoices: false,
    check,
  });
  store.loadFrom("order", [pie]);
  expect(await paying).toBe(false);
  expect(check).not.toHaveBeenCalled();
});

it("checks Pay once with the full basket and its allergy preview", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("order", [soup, pie]);
  const api = new TillApi();
  const preview = vi.spyOn(api, "previewSale").mockResolvedValueOnce({
    ...previewAnswer,
    allergy: { snapshot: null, dishes: [] },
  });
  const check = vi.fn(async () => true);
  expect(
    await previewCounterOrder(api, store, "counter", {
      step: "pay",
      proceedWithoutAnswer: true,
      clearInactiveChoices: false,
      check,
    }),
  ).toBe(true);
  expect(preview).toHaveBeenCalledOnce();
  expect(preview.mock.calls[0]?.[0]).toMatchObject({
    lines: [
      { menuItemId: "soup", makeAt: null },
      { menuItemId: "pie", makeAt: null },
    ],
  });
  expect(check).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ needsPreparation: true, allergy: { snapshot: null, dishes: [] } }),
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

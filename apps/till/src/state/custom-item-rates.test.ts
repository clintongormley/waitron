import { describe, expect, it, vi } from "vitest";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { OrderLine } from "./working-order.js";
import { WorkingOrderStore } from "./working-order.js";
import {
  askBasketRates,
  basketRateQuestion,
  basketRatesChosen,
  rateRefusalLineIds,
  switchAskingRates,
  tableRateQuestion,
  unratedCustomLines,
} from "./custom-item-rates.js";

const product = (name: string): TillProduct => ({
  id: name,
  name,
  pricingUnit: "each",
  unitPrice: "5.00",
  category: null,
  allergens: null,
});
const unsaved = (name: string, takeawayRateBp: number | null = null): OrderLine => ({
  product: product(name),
  quantity: "1",
  custom: { name, unitPriceGross: "5.00", takeawayRateBp },
});
const refusal = (lineIds: unknown) => ({ code: "order.custom_item_rate_required", lineIds });

describe("unratedCustomLines", () => {
  it("names only a takeaway basket's unsaved custom lines with no rate", () => {
    const lines: OrderLine[] = [
      unsaved("Cake"),
      unsaved("Pie", 1000),
      { ...unsaved("Tart"), workingOrderLineId: "l-1" },
      { product: product("Stored"), quantity: "1", custom: true, workingOrderLineId: "l-2" },
      { product: product("Cola"), quantity: "1" },
    ];
    expect(unratedCustomLines(lines, "takeaway")).toEqual([lines[0]]);
    expect(unratedCustomLines(lines, "eat_in")).toEqual([]);
  });
});

describe("rateRefusalLineIds", () => {
  it("reads the lines of a rate refusal and nothing else", () => {
    expect(rateRefusalLineIds(refusal(["a", 3, "b"]))).toEqual(["a", "b"]);
    expect(rateRefusalLineIds(refusal("a"))).toBeUndefined();
    expect(rateRefusalLineIds({ code: "order.dining_locked", lineIds: ["a"] })).toBeUndefined();
    expect(rateRefusalLineIds(null)).toBeUndefined();
  });
});

describe("the questions", () => {
  it("asks a line the basket does not hold under the generic name, once", () => {
    const question = basketRateQuestion(["gone", "gone"], [], "Custom item");
    expect(question.items).toEqual([{ key: "line:gone", name: "Custom item" }]);
    expect(question.lineIds).toEqual({ "line:gone": ["gone", "gone"] });
  });

  it("on a table, keeps two items of different prices apart and names an unlisted line generically", () => {
    const listed = (id: string, unitPriceGross: string) =>
      ({ id, name: "Cake", unitPriceGross }) as TabLine;
    const question = tableRateQuestion(
      ["a", "b", "c"],
      [listed("a", "5.00"), listed("b", "6.00")],
      "Custom item",
    );
    expect(question.items.map(({ name }) => name)).toEqual(["Cake (1)", "Cake (2)", "Custom item"]);
    expect(Object.values(question.lineIds)).toEqual([["a"], ["b"], ["c"]]);
  });
});

describe("a table's items", () => {
  it("asks each item rung on its own apart, however alike, numbering those that share a name", () => {
    const lines = [
      { id: "a", name: "Cake", unitPriceGross: "5.00", portionGroup: "g1" },
      { id: "b", name: "Cake", unitPriceGross: "5.00", portionGroup: "g1" },
      { id: "c", name: "Cake", unitPriceGross: "5.00", portionGroup: "g2" },
      { id: "d", name: "Cake", unitPriceGross: "5.00" },
      { id: "e", name: "Pie", unitPriceGross: "5.00", portionGroup: "g3" },
    ] as TabLine[];
    const question = tableRateQuestion(["a", "b", "c", "d", "e"], lines, "Custom item");
    expect(question.items.map(({ name, price }) => [name, price])).toEqual([
      ["Cake (1)", "5.00"],
      ["Cake (2)", "5.00"],
      ["Cake (3)", "5.00"],
      ["Pie", "5.00"],
    ]);
    expect(Object.values(question.lineIds)).toEqual([["a", "b"], ["c"], ["d"], ["e"]]);
  });
});

describe("a comped portion", () => {
  it("on a table, stays with its item, asked by its list price", () => {
    const lines = [
      { id: "a", name: "Cake", unitPriceGross: "5.00", portionGroup: "g1" },
      {
        id: "b",
        name: "Cake",
        unitPriceGross: "0.00",
        listUnitPriceGross: "5.00",
        portionGroup: "g1",
      },
    ] as TabLine[];
    const question = tableRateQuestion(["a", "b"], lines, "Custom item");
    expect(question.items).toEqual([{ key: expect.any(String), name: "Cake", price: "5.00" }]);
    expect(Object.values(question.lineIds)).toEqual([["a", "b"]]);
  });

  it("in the basket, numbers items that share a name, stored or unsaved", () => {
    const row = (name: string, id?: string): OrderLine => ({
      ...unsaved(name),
      ...(id === undefined ? {} : { workingOrderLineId: id }),
    });
    const lines = [row("Cake", "a"), row("Cake", "b"), row("Pie", "c"), row("Cake")];
    const question = basketRateQuestion(["a", "b", "c"], lines, "Custom item");
    expect(question.items.map(({ name }) => name)).toEqual([
      "Cake (1)",
      "Cake (2)",
      "Pie",
      "Cake (3)",
    ]);
  });

  it("in the basket, is asked by its own price", () => {
    const question = basketRateQuestion([], [unsaved("Cake")], "Custom item");
    expect(question.items).toEqual([{ key: "new:0", name: "Cake", price: "5.00" }]);
  });
});

describe("switchAskingRates", () => {
  const question = (lineIds: string[]) => tableRateQuestion(lineIds, [], "Custom item");

  it("throws any other refusal as it came, and asks nothing", async () => {
    const ask = vi.fn();
    const locked = { code: "order.dining_locked" };
    await expect(
      switchAskingRates(
        () => Promise.reject(locked),
        question,
        ask,
        () => true,
      ),
    ).rejects.toBe(locked);
    expect(ask).not.toHaveBeenCalled();
  });

  it("throws a rate refusal arriving after the order was left, asking nothing", async () => {
    const ask = vi.fn();
    const refused = refusal(["a"]);
    await expect(
      switchAskingRates(
        () => Promise.reject(refused),
        question,
        ask,
        () => false,
      ),
    ).rejects.toBe(refused);
    expect(ask).not.toHaveBeenCalled();
  });

  it("sends nothing more when the order was left while staff chose", async () => {
    let live = true;
    const send = vi.fn().mockRejectedValueOnce(refusal(["a"]));
    const ask = vi.fn(async () => {
      live = false;
      return { "line:a": 2100 };
    });
    expect(await switchAskingRates(send, question, ask, () => live)).toBeUndefined();
    expect(send).toHaveBeenCalledOnce();
  });

  it("gives no unsaved line a rate when the basket moved on during the second switch", async () => {
    const store = new WorkingOrderStore();
    store.setDining("takeaway");
    expect(
      store.addCustomItem({ name: "Pie", unitPriceGross: "5.00", takeawayRateBp: null }, null),
    ).toBe(true);
    let live = true;
    const send = vi
      .fn()
      .mockRejectedValueOnce(refusal([]))
      .mockImplementationOnce(async () => {
        live = false;
        return { revision: 4 };
      });
    const answer = await switchAskingRates(
      send,
      (ids) => basketRateQuestion(ids, store.lines, "Custom item"),
      async () => ({ "new:0": 2100 }),
      () => live,
      store,
    );
    expect(answer).toEqual({ revision: 4 });
    expect(store.lines[0]!.custom).toMatchObject({ takeawayRateBp: null });
  });
});

describe("askBasketRates", () => {
  it("does not retry when staff cancel", async () => {
    const store = new WorkingOrderStore();
    store.setDining("takeaway");
    store.addCustomItem({ name: "Pie", unitPriceGross: "5.00", takeawayRateBp: null }, null);
    const retry = vi.fn();
    expect(askBasketRates(store, async () => null, retry)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(retry).not.toHaveBeenCalled();
  });

  it.each([
    [
      "cleared",
      (store: WorkingOrderStore) => {
        store.clear();
        store.setDining("takeaway");
      },
    ],
    [
      "loaded again",
      (store: WorkingOrderStore) =>
        store.loadFrom(store.id, [], undefined, 0, undefined, "takeaway"),
    ],
  ])("does not retry, nor rate anything, once the basket that asked was %s", async (_, move) => {
    const store = new WorkingOrderStore();
    store.setDining("takeaway");
    store.addCustomItem({ name: "Pie", unitPriceGross: "5.00", takeawayRateBp: null }, null);
    const retry = vi.fn();
    let answer!: (rates: Record<string, number>) => void;
    const ask = () => new Promise<Record<string, number>>((resolve) => (answer = resolve));
    expect(askBasketRates(store, ask, retry)).toBe(true);
    move(store);
    store.addCustomItem({ name: "Wine", unitPriceGross: "9.00", takeawayRateBp: null }, null);
    answer({ "new:0": 2100 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(retry).not.toHaveBeenCalled();
    expect(store.lines[0]!.custom).toMatchObject({ name: "Wine", takeawayRateBp: null });
  });
});

describe("basketRatesChosen", () => {
  it("answers false, rating nothing, once the basket that asked was cleared", async () => {
    const store = new WorkingOrderStore();
    store.setDining("takeaway");
    store.addCustomItem({ name: "Pie", unitPriceGross: "5.00", takeawayRateBp: null }, null);
    const chosen = basketRatesChosen(store, async () => {
      store.clear();
      store.setDining("takeaway");
      store.addCustomItem({ name: "Wine", unitPriceGross: "9.00", takeawayRateBp: null }, null);
      return { "new:0": 2100 };
    });
    expect(await chosen).toBe(false);
    expect(store.lines[0]!.custom).toMatchObject({ name: "Wine", takeawayRateBp: null });
  });
});

describe("WorkingOrderStore.rateCustomLines", () => {
  it("skips a line no longer in the basket", () => {
    const store = new WorkingOrderStore();
    const gone = unsaved("Gone");
    store.rateCustomLines(new Map([[gone, 2100]]));
    expect(gone.custom).toMatchObject({ takeawayRateBp: null });
  });
});

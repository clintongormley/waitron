import { describe, expect, it } from "vitest";
import type { TillProduct } from "../api/menu-api.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import { groupDraftPortions, splitDraftLine, splitsIntoPortions } from "./draft-portions.js";

const burger: TillProduct = {
  id: "burger",
  menuItemId: "burger-item",
  name: "Burger",
  unitPrice: "10.00",
  pricingUnit: "each",
  category: null,
  allergens: {},
  offeredModifiers: [
    {
      kind: "extras",
      id: "toppings",
      name: "Toppings",
      customerName: null,
      kitchenName: null,
      minPicks: 0,
      maxPicks: 3,
      items: [],
    },
  ],
};

function storeWith(quantity: string): { store: WorkingOrderStore; line: OrderLine } {
  const line: OrderLine = { product: burger, quantity };
  const store = new WorkingOrderStore();
  store.loadFrom("draft", [line]);
  return { store, line };
}

function splitStore(): { store: WorkingOrderStore; family: readonly OrderLine[] } {
  const { store, line } = storeWith("3");
  splitDraftLine(store, line);
  return { store, family: store.splitFamily(line)! };
}

describe("splitDraftLine", () => {
  it("splits a whole count above one into portions of one", () => {
    const { store, line } = storeWith("3");
    splitDraftLine(store, line);
    expect(store.lines.map((member) => member.quantity)).toEqual(["1", "1", "1"]);
  });

  it("leaves the line whole while the order is being sent or its edits are locked", () => {
    const sending = storeWith("3");
    sending.store.sending = true;
    splitDraftLine(sending.store, sending.line);
    expect(sending.store.lines.map((member) => member.quantity)).toEqual(["3"]);

    const locked = storeWith("3");
    locked.store.lockEdits();
    splitDraftLine(locked.store, locked.line);
    expect(locked.store.lines.map((member) => member.quantity)).toEqual(["3"]);
  });

  it("does nothing for a line the store no longer holds, or a count of one", () => {
    const { store } = storeWith("3");
    splitDraftLine(store, { product: burger, quantity: "3" });
    expect(store.lines.map((member) => member.quantity)).toEqual(["3"]);

    const single = storeWith("1");
    splitDraftLine(single.store, single.line);
    expect(single.store.lines).toHaveLength(1);
  });
});

describe("draft portion groups", () => {
  function loose(...changes: Partial<OrderLine>[]) {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "draft",
      changes.map((change) => ({ product: burger, quantity: "1", noMerge: true, ...change })),
    );
    return store;
  }

  function groups(store: WorkingOrderStore, marked: (line: OrderLine) => boolean = () => false) {
    return groupDraftPortions(
      store,
      store.lines.map((_, index) => index),
      marked,
    );
  }

  it("displays reread portions and a matching new counted line together without merging them", () => {
    const store = loose({ draftLineId: "first" }, { draftLineId: "second" });
    store.addMerging(burger, "2");
    expect(groups(store)).toEqual([[0, 1, 2]]);
    expect(store.lines.map(({ quantity, draftLineId }) => [quantity, draftLineId])).toEqual([
      ["1", "first"],
      ["1", "second"],
      ["2", undefined],
    ]);
  });

  it.each<Partial<OrderLine>>([
    { courseId: "starters" },
    { place: { kind: "new", slot: 1 } },
    { note: "No ice" },
    { options: [{ listId: "side", labelId: "salad" }] },
    { workingOrderLineId: "recalled" },
    { product: { ...burger, unitPrice: "12.00" } },
  ])("keeps a loose portion with %j apart", (change) => {
    const store = loose({}, {}, change);
    expect(groups(store)).toEqual([[0, 1], [2]]);
  });

  it("can split a counted set-menu dish and keeps its portions separate", () => {
    const line: OrderLine = { product: burger, quantity: "3", setMenuId: "lunch" };
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [line]);

    expect(splitsIntoPortions(line)).toBe(true);
    splitDraftLine(store, line);
    expect(store.lines.map(({ setMenuId, quantity }) => [setMenuId, quantity])).toEqual([
      ["lunch", "1"],
      ["lunch", "1"],
      ["lunch", "1"],
    ]);
    expect(groups(store)).toEqual([[0], [1], [2]]);
  });

  it("keeps marked loose portions visible on their own", () => {
    const store = loose({}, {}, { draftLineId: "assigned" });
    expect(groups(store, (line) => line.draftLineId === "assigned")).toEqual([[0, 1], [2]]);
  });

  it("draws two identical split families as one group", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: burger, quantity: "2" },
      { product: burger, quantity: "2" },
    ]);
    store.splitLine(1);
    store.splitLine(0);
    expect(groups(store)).toEqual([[0, 1, 2, 3]]);
  });

  it.each<Partial<OrderLine>>([
    { courseId: "starters" },
    { place: { kind: "new", slot: 1 } },
    { makeAt: "grill" },
    { quantity: "1.5" },
    { quantity: "2" },
    { product: { ...burger, variantId: "large" } },
    { product: { ...burger, unitPrice: "12.00" } },
  ])("separates a split member when its dish, price or place changes by %j", (change) => {
    const { store, family } = splitStore();
    Object.assign(family[2]!, change);
    expect(groups(store)).toEqual([[0, 1], [2]]);
  });

  it.each<Partial<OrderLine>>([
    { note: "No ice" },
    { options: [{ listId: "side", labelId: "salad" }] },
    { extras: [{ listId: "side", productId: "chips", name: "Chips", price: "1.00", quantity: 1 }] },
  ])("folds only the matching members of an explicit split when one has %j", (change) => {
    const { store, family } = splitStore();
    Object.assign(family[1]!, change);
    expect(groups(store)).toEqual([[0, 2], [1]]);
  });
});

// Layer: the pure builder of a recall's `line` from the stored sent dish.
import { describe, expect, it } from "vitest";
import type { OfferedModifier } from "../api/client.js";
import type { TabLine } from "../api/kitchen-api.js";
import { goneChoicesOf, recallLineOf } from "./recall-line.js";

const doneness: OfferedModifier = {
  kind: "options",
  id: "list-punto",
  name: "Punto",
  customerName: null,
  kitchenName: null,
  defaultLabelId: null,
  labels: [
    {
      id: "label-rare",
      name: "Poco hecho",
      customerName: null,
      kitchenName: null,
      available: true,
    },
  ],
};

function line(fields: Partial<TabLine>): TabLine {
  return {
    id: "line",
    customerName: "Sirloin steak",
    stationId: null,
    changesAfterSending: null,
    movable: true,
    lineNo: 1,
    productId: "steak-large",
    quantity: "1",
    unitPriceGross: "20.00",
    servedAt: null,
    courseId: null,
    sentAt: "2026-12-03T12:00:00.000Z",
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: "item-steak",
    parentProductId: "steak",
    ...fields,
  };
}

const extra = (fields: Partial<TabLine>) =>
  line({
    lineNo: 2,
    parentLineNo: 1,
    productId: "chips",
    listId: "list-sides",
    menuItemId: null,
    parentProductId: null,
    unitPriceGross: "3.00",
    ...fields,
  });

describe("the recall's dish", () => {
  it("names a variant with its note, its option answer and its extra", () => {
    const dish = line({
      note: "no salt",
      optionSnapshots: [
        {
          listId: "list-punto",
          listName: { es: "Punto" },
          listCustomerName: null,
          listKitchenName: null,
          labelName: { es: "Poco hecho" },
          labelCustomerName: null,
          labelKitchenName: null,
        },
      ],
    });
    expect(recallLineOf(dish, [extra({ quantity: "1" })], [doneness])).toEqual({
      menuItemId: "item-steak",
      variantId: "steak-large",
      options: [{ listId: "list-punto", labelId: "label-rare" }],
      extras: [{ listId: "list-sides", picks: [{ productId: "chips", quantity: 1 }] }],
      note: "no salt",
    });
  });

  it("counts a row of two dishes' extras per dish, and sends no variant for a plain dish", () => {
    const dish = line({ quantity: "2", productId: "steak", parentProductId: null });
    const extras = [
      extra({ quantity: "4" }),
      extra({ lineNo: 3, productId: "salad", quantity: "2" }),
      extra({ lineNo: 4, productId: "egg", listId: "list-toppings", quantity: "2" }),
    ];
    expect(recallLineOf(dish, extras, [])).toEqual({
      menuItemId: "item-steak",
      variantId: null,
      options: [],
      extras: [
        {
          listId: "list-sides",
          picks: [
            { productId: "chips", quantity: 2 },
            { productId: "salad", quantity: 1 },
          ],
        },
        { listId: "list-toppings", picks: [{ productId: "egg", quantity: 1 }] },
      ],
      note: null,
    });
  });

  it("counts an extra whose price covers several units once per price", () => {
    // stored 6 = 1 dish × 3 picks × 2 units a price
    const extras = [extra({ quantity: "6", priceQuantity: "2" })];
    expect(recallLineOf(line({}), extras, []).extras).toEqual([
      { listId: "list-sides", picks: [{ productId: "chips", quantity: 3 }] },
    ]);
  });

  it("keeps an extra whose list the menu has since dropped, with its stored list", () => {
    expect(recallLineOf(line({}), [extra({})], [doneness]).extras).toEqual([
      { listId: "list-sides", picks: [{ productId: "chips", quantity: 1 }] },
    ]);
  });
});

describe("the choices a recall drops", () => {
  const answer = (listId: string, listName: string, labelName: string) => ({
    listId,
    listName: { es: listName },
    listCustomerName: null,
    listKitchenName: null,
    labelName: { es: labelName },
    labelCustomerName: null,
    labelKitchenName: null,
  });
  const sauce: OfferedModifier = {
    ...doneness,
    id: "list-salsa",
    name: "Salsa",
    labels: [{ ...doneness.labels[0]!, id: "label-pepper", name: "Pimienta" }],
  };
  const dishOf = (...answers: ReturnType<typeof answer>[]) => line({ optionSnapshots: answers });

  it("drops nothing while the menu still offers every stored answer", () => {
    const dish = dishOf(answer("list-punto", "Punto", "Poco hecho"));
    expect(goneChoicesOf(dish, recallLineOf(dish, [], [doneness]))).toEqual([]);
  });

  it("names a stored answer whose label the menu no longer offers", () => {
    const dish = dishOf(
      answer("list-punto", "Punto", "Poco hecho"),
      answer("list-salsa", "Salsa", "Pimienta"),
    );
    const unavailable = { ...doneness, labels: [{ ...doneness.labels[0]!, available: false }] };
    expect(goneChoicesOf(dish, recallLineOf(dish, [], [unavailable, sauce]))).toEqual([
      "Poco hecho",
    ]);
  });

  it("names every stored answer whose list the menu has dropped", () => {
    const dish = dishOf(
      answer("list-punto", "Punto", "Poco hecho"),
      answer("list-salsa", "Salsa", "Pimienta"),
    );
    expect(goneChoicesOf(dish, recallLineOf(dish, [], []))).toEqual(["Poco hecho", "Pimienta"]);
  });
});

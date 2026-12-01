import { describe, expect, it } from "vitest";
import type { TillProduct } from "../api/menu-api.js";
import { OrderSelection } from "./order-selection.js";
import type { OrderLine } from "./working-order.js";

const dish = (id: string, extra: Partial<TillProduct> = {}): TillProduct => ({
  id,
  name: id,
  pricingUnit: "each",
  unitPrice: "4.00",
  category: null,
  allergens: null,
  ...extra,
});

const every = () => true;

describe("the ticked new dishes", () => {
  it("count dishes, not rows: two Bravas and one Burger make 3, a weighed dish counts 1", () => {
    const bravas: OrderLine = { product: dish("bravas"), quantity: "2" };
    const burger: OrderLine = { product: dish("burger"), quantity: "1" };
    const ham: OrderLine = { product: dish("ham", { pricingUnit: "weight" }), quantity: "0.350" };
    const untouched: OrderLine = { product: dish("olives"), quantity: "4" };
    const lines = [bravas, burger, ham, untouched];
    const selection = new OrderSelection();
    selection.add(bravas);
    selection.toggle(burger);
    expect(selection.counts(lines, every, every)).toEqual({ selected: 3, remove: 3, send: 3 });

    selection.add(ham);
    expect(selection.counts(lines, every, every)).toEqual({ selected: 4, remove: 4, send: 4 });
    expect(selection.ticked(lines)).toEqual([bravas, burger, ham]);
  });

  it("offer Send these for only the dishes that can be sent, and the bin for only those that can be edited", () => {
    const bravas: OrderLine = { product: dish("bravas"), quantity: "2" };
    const flaggedBurger: OrderLine = { product: dish("burger"), quantity: "3" };
    const lines = [bravas, flaggedBurger];
    const selection = new OrderSelection();
    selection.add(bravas);
    selection.add(flaggedBurger);
    expect(
      selection.counts(
        lines,
        (line) => line === flaggedBurger,
        (line) => line !== flaggedBurger,
      ),
    ).toEqual({ selected: 5, remove: 3, send: 2 });
  });

  it("drop the tick of a line that has left the order", () => {
    const bravas: OrderLine = { product: dish("bravas"), quantity: "2" };
    const burger: OrderLine = { product: dish("burger"), quantity: "1" };
    const selection = new OrderSelection();
    selection.add(bravas);
    selection.add(burger);

    selection.prune([burger]);

    expect(selection.has(bravas)).toBe(false);
    expect(selection.has(burger)).toBe(true);
    expect(selection.size).toBe(1);
    expect(selection.counts([bravas, burger], every, every).selected).toBe(1);
  });
});

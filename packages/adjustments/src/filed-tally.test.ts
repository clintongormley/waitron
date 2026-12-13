import { describe, expect, it } from "vitest";
import { groupFiledRows } from "./filed-rows.js";
import { FiledTally, type TallyMember, type TallyParts } from "./filed-tally.js";

interface Row {
  id: string;
  /** null: not bound, so its dish files alone. */
  group: string | null;
  price: number;
}

interface Dish {
  dish: TallyMember<Row>;
  extras: TallyMember<Row>[];
}

const parts: TallyParts<Row> = {
  dishKey: ({ row }) => (row.group === null ? null : `${row.group}|${row.price}`),
  extraKey: ({ row, quantity }) => `${row.group ?? row.id}|${row.price}|${quantity}`,
  // Rounded, as a filed row is, so rows filed apart can cost more than one row.
  cost: (row, quantity) => Math.round((row.price * quantity) / 3),
};

/** What the rows {@link groupFiledRows} files `dishes` as cost, each at its first member's price. */
const filedTotal = (dishes: readonly Dish[]) =>
  groupFiledRows(dishes, {
    ...parts,
    extrasOf: ({ extras }) => extras,
    dishKey: (d) => parts.dishKey(d.dish),
  })
    .flatMap(({ dishes: members, extras }) => [members.map(({ dish }) => dish), ...extras])
    .reduce(
      (sum, members) =>
        sum +
        parts.cost(
          members[0]!.row,
          members.reduce((q, { quantity }) => q + quantity, 0),
        ),
      0,
    );

describe("FiledTally", () => {
  it("gives what the filed rows' cost changes by at every random move, and a preview changes nothing", () => {
    let state = 7;
    const int = (high: number) => {
      state = (state * 48271) % 2147483647;
      return state % (high + 1);
    };
    const sauces: Row[] = [3, 5, 8].map((price, at) => ({ id: `s${at}`, group: "sauce", price }));
    const reshape = (dish: Dish, at: number) => {
      dish.dish.row.group = int(5) === 0 ? null : `g${int(1)}`;
      dish.dish.row.price = [10, 12][int(1)]!;
      dish.dish.quantity = 1 + int(2);
      dish.extras = sauces.filter(() => int(1) === 0).map((row) => ({ row, quantity: 1 + int(1) }));
      if (int(5) === 0)
        dish.extras.push({ row: { id: `x${at}`, group: null, price: 4 }, quantity: 1 });
      if (int(1) === 0) dish.extras.reverse();
    };
    const dishes: Dish[] = Array.from({ length: 40 }, (_, at) => {
      const dish: Dish = {
        dish: { row: { id: `d${at}`, group: null, price: 0 }, quantity: 0 },
        extras: [],
      };
      reshape(dish, at);
      return dish;
    });
    const tally = new FiledTally(parts);
    let total = tally.costChange([], dishes);
    expect(total).toBe(filedTotal(dishes));
    tally.move([], dishes);
    let moves = 0;
    for (let round = 0; round < 300; round += 1) {
      const chosen = [...new Set(Array.from({ length: 1 + int(3) }, () => dishes[int(39)]!))];
      chosen.forEach((dish) => reshape(dish, round));
      const leaving = chosen.map(({ dish }) => dish.row);
      const after = filedTotal(dishes);
      expect(tally.costChange(leaving, chosen)).toBe(after - total);
      expect(tally.costChange(leaving, chosen)).toBe(after - total);
      tally.move(leaving, chosen);
      if (after !== total) moves += 1;
      total = after;
    }
    expect(moves).toBeGreaterThan(200);
  });

  it("lets go of a dish that leaves through a one-pass iterable", () => {
    const row: Row = { id: "d", group: "g", price: 10 };
    const tally = new FiledTally(parts);
    tally.move([], [{ dish: { row, quantity: 1 }, extras: [] }]);
    tally.move(
      (function* () {
        yield row;
      })(),
      [],
    );
    expect(() => tally.costChange([row], [])).toThrow(RangeError);
  });
});

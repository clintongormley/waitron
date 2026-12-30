import { describe, expect, it } from "vitest";
import { MONEY_SCALE, addDecimal, toScale } from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { tabLineGross } from "./adjust-target.js";
import { tabLinePortionKey } from "./portion-groups.js";
import {
  pickGroups,
  pickRows,
  pickedCount,
  pickedLineIds,
  setCount,
  tidyPicks,
  toggleRow,
  type PickRow,
  type Picks,
} from "./portion-selection.js";

function line(id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Customer name",
    id,
    lineNo,
    stationId: "bar",
    changesAfterSending: null,
    movable: true,
    name: "Beer",
    productId: "cana",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "5.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: "offer-cana",
    portion: true,
    ...over,
  };
}

function dish(id: string, lineNo: number, name: string, price: string): TabLine {
  return line(id, lineNo, { name, productId: name, menuItemId: name, unitPriceGross: price });
}

function balance(total: string, received: string, reserved = "0.00"): BillBalance {
  return {
    workingOrderId: "bill-1",
    revision: 0,
    status: "open",
    total,
    received,
    reserved,
    outstanding: "0.00",
    tips: "0.00",
    payments: [],
  };
}

/** Identical whole portions share a row. */
function keyFor(lines: readonly TabLine[]) {
  return (row: TabLine) => tabLinePortionKey(row, lines);
}

function rowsOf(
  lines: readonly TabLine[],
  paid: BillBalance | null = null,
  picks: Picks = new Set(),
): PickRow[] {
  return pickRows(pickGroups(lines, keyFor(lines), paid), picks);
}

/** `tidyPicks` over the rows drawn before and the re-read bill. */
function tidy(
  before: readonly PickRow[],
  lines: readonly TabLine[],
  paid: BillBalance | null,
  picks: Picks,
): Picks {
  return tidyPicks(before, pickGroups(lines, keyFor(lines), paid), picks);
}

const ids = (row: PickRow) => row.members.map((member) => member.id);
const sorted = (picks: Picks) => [...picks].sort();

const fourBeers = () => [line("c3", 3), line("c1", 1), line("c4", 4), line("c2", 2)];

describe("A803 selection:", () => {
  it("4 identical Beers form one counted row; ticking it picks all four; count 2 then picks the first two line ids", () => {
    const [row] = rowsOf(fourBeers());

    expect(rowsOf(fourBeers())).toHaveLength(1);
    expect(row!.counted).toBe(true);
    expect(ids(row!)).toEqual(["c1", "c2", "c3", "c4"]);
    const all = toggleRow(row!, new Set());
    expect(sorted(all)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(pickedCount(row!, all)).toBe(4);
    expect(sorted(setCount(row!, 2, all))).toEqual(["c1", "c2"]);
  });

  it("toggling a ticked grouped row clears it, and so does toggling a partly picked one", () => {
    const [row] = rowsOf(fourBeers());

    expect(toggleRow(row!, toggleRow(row!, new Set())).size).toBe(0);
    expect(toggleRow(row!, setCount(row!, 2, new Set())).size).toBe(0);
  });

  it("€52.00 with €40.00 received and 4 × €5.00 Beer: ticking the row picks the first two (€10.00 leaves €42.00; a third would leave €37.00) and the row is then blocked floor, so + cannot add a third", () => {
    const lines = [
      dish("p", 1, "Paella", "32.00"),
      ...fourBeers().map((c) => ({ ...c, lineNo: c.lineNo + 1 })),
    ];
    const paid = balance("52.00", "40.00");
    const beer = rowsOf(lines, paid).find((row) => row.members[0]!.name === "Beer")!;

    expect(beer.blocked).toBeNull();
    const picks = toggleRow(beer, new Set());
    expect(sorted(picks)).toEqual(["c1", "c2"]);
    const after = rowsOf(lines, paid, picks).find((row) => row.members[0]!.name === "Beer")!;
    expect(after.blocked).toEqual({ reason: "floor", kept: "40.00" });
    expect(sorted(setCount(after, 3, picks))).toEqual(["c1", "c2"]);
  });

  it("the kept money is what was received plus what is reserved", () => {
    const lines = [
      dish("p", 1, "Paella", "32.00"),
      ...fourBeers().map((c) => ({ ...c, lineNo: c.lineNo + 1 })),
    ];
    const paid = balance("52.00", "35.00", "5.00");
    const beer = rowsOf(lines, paid).find((row) => row.members[0]!.name === "Beer")!;

    const picks = toggleRow(beer, new Set());
    expect(sorted(picks)).toEqual(["c1", "c2"]);
    expect(rowsOf(lines, paid, picks)[1]!.blocked).toEqual({ reason: "floor", kept: "40.00" });
  });

  it("a weighed line is its own row, not counted", () => {
    const weighed = (id: string, lineNo: number) =>
      line(id, lineNo, {
        unitPrecision: 3,
        quantity: "0.320",
        portion: false,
        unitPriceGross: "20.00",
      });
    const rows = rowsOf([weighed("w1", 1), weighed("w2", 2)]);

    expect(rows.map(ids)).toEqual([["w1"], ["w2"]]);
    expect(rows.map((row) => row.counted)).toEqual([false, false]);
    expect(rows[0]!.each).toBe("6.40");
  });

  it("an unbound line of 3 is its own row, not counted, and moves whole", () => {
    const three = line("u", 1, { quantity: "3.000", portion: false });
    const [row, ...rest] = rowsOf([three, line("c2", 2)]);

    expect(ids(row!)).toEqual(["u"]);
    expect(rest.map(ids)).toEqual([["c2"]]);
    expect(row!.counted).toBe(false);
    expect(row!.each).toBe("15.00");
    const picks = toggleRow(row!, new Set());
    expect(pickedLineIds([row!], picks)).toEqual(["u"]);
  });

  it("€52.00 with €40.00 received: a €12.00 row is pickable, and once picked, a €0.01 row is blocked floor with kept 40.00", () => {
    const lines = [
      dish("a", 1, "Rice", "12.00"),
      dish("b", 2, "Bread", "0.01"),
      dish("c", 3, "Rib steak", "39.99"),
    ];
    const paid = balance("52.00", "40.00");
    const before = rowsOf(lines, paid);

    expect(before.map((row) => row.blocked)).toEqual([
      null,
      null,
      { reason: "floor", kept: "40.00" },
    ]);
    const picks = toggleRow(before[0]!, new Set());
    expect(sorted(picks)).toEqual(["a"]);
    expect(rowsOf(lines, paid, picks)[1]!.blocked).toEqual({ reason: "floor", kept: "40.00" });
    expect(toggleRow(rowsOf(lines, paid, picks)[1]!, picks)).toEqual(picks);
  });

  it("€0.35 with €0.05 received: with the three €0.05 Bread picked (exactly €0.15), the row of four €0.05 Olives has limit exactly 3, which leaves exactly €0.05", () => {
    const lines = [
      ...["p1", "p2", "p3"].map((id, i) => dish(id, i + 1, "Bread", "0.05")),
      ...["o1", "o2", "o3", "o4"].map((id, i) => dish(id, i + 4, "Olives", "0.05")),
    ];
    const paid = balance("0.35", "0.05");
    const [breadRow] = rowsOf(lines, paid);
    const picks = toggleRow(breadRow!, new Set());
    expect(sorted(picks)).toEqual(["p1", "p2", "p3"]);

    const oliveRow = rowsOf(lines, paid, picks)[1]!;

    expect(ids(oliveRow)).toEqual(["o1", "o2", "o3", "o4"]);
    expect(oliveRow.limit).toBe(3);
    expect(sorted(setCount(oliveRow, 4, picks))).toEqual(["o1", "o2", "o3", "p1", "p2", "p3"]);
  });

  it("a contribution marks no dish paid", () => {
    const rows = rowsOf(fourBeers(), balance("20.00", "10.00"));

    expect(rows).toHaveLength(1);
    expect(rows[0]!.blocked).toBeNull();
    expect(sorted(toggleRow(rows[0]!, new Set()))).toEqual(["c1", "c2"]);
  });

  it("with no balance read, nothing is blocked", () => {
    const rows = rowsOf([dish("c", 1, "Rib steak", "39.99")]);

    expect(rows[0]!.blocked).toBeNull();
    expect(sorted(toggleRow(rows[0]!, new Set()))).toEqual(["c"]);
  });

  it("an extra is in no row of its own, and its dish's row takes its price", () => {
    const burger = dish("b", 1, "Burger", "10.00");
    const cheese = line("x", 2, {
      name: "Cheese",
      productId: "cheese",
      parentLineNo: 1,
      unitPriceGross: "0.55",
      portion: false,
    });
    const rows = rowsOf([burger, cheese]);

    expect(rows.map(ids)).toEqual([["b"]]);
    expect(rows[0]!.each).toBe(
      toScale(addDecimal(tabLineGross(burger), tabLineGross(cheese)), MONEY_SCALE),
    );
    expect(rows[0]!.each).toBe("10.55");
  });

  it("tidyPicks after a re-read in which one picked member left the bill keeps the row's first members, as many as were picked", () => {
    const lines = fourBeers();
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 2, new Set());
    const left = lines.filter((row) => row.id !== "c1");

    const tidied = tidy(before, left, balance("15.00", "0.00"), picks);

    expect(sorted(tidied)).toEqual(["c2", "c3"]);
  });

  it("tidyPicks does not count a picked dish that left the bill against the room the floor leaves", () => {
    const lines = fourBeers();
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 2, new Set());
    const left = lines.filter((row) => row.id !== "c1");

    const tidied = tidy(before, left, balance("15.00", "5.00"), picks);

    expect(sorted(tidied)).toEqual(["c2", "c3"]);
  });

  it("tidyPicks keeps a ticked row of four to the two the re-read floor allows", () => {
    const lines = fourBeers();
    const before = rowsOf(lines);
    const picks = toggleRow(before[0]!, new Set());

    const tidied = tidy(before, lines, balance("20.00", "10.00"), picks);

    expect(sorted(tidied)).toEqual(["c1", "c2"]);
  });

  it("a vanished id is dropped", () => {
    const before = rowsOf([dish("gone", 1, "Flan", "4.00"), line("c2", 2)]);
    const picks = new Set(["gone", "c2", "never-a-row"]);

    expect(sorted(tidy(before, [line("c2", 2)], null, picks))).toEqual(["c2"]);
  });

  it("tidyPicks keeps the floor when two rows gain picks in one re-read: €30.00 with €15.00 received, after a1 and b4 left the bill, keeps a2, a3 and b5, and the Spicy potatoes row gives the floor reason", () => {
    const lines = [
      ...[1, 2, 3].map((n) => dish(`a${n}`, n, "Rice", "5.00")),
      ...[4, 5, 6].map((n) => dish(`b${n}`, n, "Spicy potatoes", "5.00")),
      dish("p7", 7, "Paella", "10.00"),
    ];
    const before = rowsOf(lines);
    const picks = setCount(before[1]!, 2, setCount(before[0]!, 2, new Set()));
    const left = lines.filter((row) => row.id !== "a1" && row.id !== "b4");
    const paid = balance("30.00", "15.00");

    const tidied = tidy(before, left, paid, picks);

    expect(sorted(picks)).toEqual(["a1", "a2", "b4", "b5"]);
    expect(sorted(tidied)).toEqual(["a2", "a3", "b5"]);
    const rows = rowsOf(left, paid, tidied);
    expect(rows.find((row) => ids(row).includes("b5"))!.blocked).toEqual({
      reason: "floor",
      kept: "15.00",
    });
  });

  it("tidyPicks drops only the picks the re-read floor cannot hold: 2 Rice and 2 Spicy potatoes at €5.00, all picked, then €20.00 with €10.00 received, keeps the two Rice", () => {
    const lines = [
      dish("a1", 1, "Rice", "5.00"),
      dish("a2", 2, "Rice", "5.00"),
      dish("b3", 3, "Spicy potatoes", "5.00"),
      dish("b4", 4, "Spicy potatoes", "5.00"),
    ];
    const before = rowsOf(lines);
    let picks: Picks = new Set();
    for (const row of before) picks = toggleRow(row, picks);

    expect(sorted(tidy(before, lines, balance("20.00", "10.00"), picks))).toEqual(["a1", "a2"]);
  });

  it("tidyPicks adds the counts of two rows read before that one row now holds: a served k1 and an unserved k2 picked, then all three served, keeps k1 and k2", () => {
    const served = { servedAt: "2026-11-01T12:00:00Z" };
    const croquette = (n: number, over: Partial<TabLine> = {}) =>
      line(`k${n}`, n, {
        name: "Croquette",
        productId: "croqueta",
        menuItemId: "croqueta",
        ...over,
      });
    const before = rowsOf([croquette(1, served), croquette(2), croquette(3)]);
    expect(before.map(ids)).toEqual([["k1"], ["k2", "k3"]]);
    const picks = setCount(before[1]!, 1, setCount(before[0]!, 1, new Set()));

    const lines = [croquette(1, served), croquette(2, served), croquette(3, served)];
    expect(rowsOf(lines).map(ids)).toEqual([["k1", "k2", "k3"]]);
    expect(sorted(tidy(before, lines, null, picks))).toEqual(["k1", "k2"]);
  });

  it("tidyPicks follows the row a pick was in, not the picked dish: the only picked Beer of four, c1, gone from the bill, hands its count to c2", () => {
    const lines = fourBeers();
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 1, new Set());
    const left = lines.filter((row) => row.id !== "c1");

    expect(sorted(picks)).toEqual(["c1"]);
    expect(sorted(tidy(before, left, balance("15.00", "0.00"), picks))).toEqual(["c2"]);
  });

  it("tidyPicks hands a count to the one member left of its row: c1 of three picked, then c1 and c2 gone from the bill, keeps c3", () => {
    const lines = [line("c1", 1), line("c2", 2), line("c3", 3)];
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 1, new Set());
    const left = [line("c3", 3)];
    const paid = balance("5.00", "0.00");

    expect(rowsOf(left, paid).map(ids)).toEqual([["c3"]]);
    expect(sorted(tidy(before, left, paid, picks))).toEqual(["c3"]);
  });

  it("tidyPicks hands a count to the first-drawn of two rows that hold equally many of its members: c1 and c2 picked of 4 Beers, then c1 and c2 served, keeps c1 and c2", () => {
    const lines = [line("c1", 1), line("c2", 2), line("c3", 3), line("c4", 4)];
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 2, new Set());
    const served = lines.map((row) =>
      row.lineNo <= 2 ? { ...row, servedAt: "2026-11-01T12:00:00Z" } : row,
    );

    expect(rowsOf(served).map(ids)).toEqual([
      ["c1", "c2"],
      ["c3", "c4"],
    ]);
    expect(sorted(tidy(before, served, null, picks))).toEqual(["c1", "c2"]);
  });

  it("tidyPicks keeps both picks of a row of 2 that a re-read splits in two: k1 and k2 picked, then a discount held on k1 alone, keeps k1 and k2", () => {
    const lines = [line("k1", 1), line("k2", 2)];
    const before = rowsOf(lines);
    const picks = toggleRow(before[0]!, new Set());
    const split = pickGroups(
      lines,
      (row) => tabLinePortionKey(row, lines, row.id === "k1" ? ["free"] : []),
      null,
    );

    expect(before.map(ids)).toEqual([["k1", "k2"]]);
    expect(pickRows(split, new Set()).map(ids)).toEqual([["k1"], ["k2"]]);
    expect(sorted(tidyPicks(before, split, picks))).toEqual(["k1", "k2"]);
  });

  it("tidyPicks hands a split row's count to the row holding most of its members first: c1, c2 and c3 picked of 4 Beers, then a discount held on c1 alone, picks c2, c3 and c4", () => {
    const lines = [line("c1", 1), line("c2", 2), line("c3", 3), line("c4", 4)];
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 3, new Set());
    const split = pickGroups(
      lines,
      (row) => tabLinePortionKey(row, lines, row.id === "c1" ? ["free"] : []),
      null,
    );

    expect(pickRows(split, new Set()).map(ids)).toEqual([["c1"], ["c2", "c3", "c4"]]);
    expect(sorted(tidyPicks(before, split, picks))).toEqual(["c2", "c3", "c4"]);
  });

  it("tidyPicks hands a row no more of a split row's count than the members of it the row holds: c1 and c2 picked with c3 apart, then c3 joins c2 and c1 goes apart, keeps c1 and c2", () => {
    const lines = [line("c2", 2), line("c3", 3), line("c1", 1)];
    const keyOf = (apart: string) => (row: TabLine) =>
      tabLinePortionKey(row, lines, row.id === apart ? ["free"] : []);
    const before = pickRows(pickGroups(lines, keyOf("c3"), null), new Set());
    const picks = toggleRow(before[0]!, new Set());
    const split = pickGroups(lines, keyOf("c1"), null);

    expect(before.map(ids)).toEqual([["c1", "c2"], ["c3"]]);
    expect(pickRows(split, new Set()).map(ids)).toEqual([["c2", "c3"], ["c1"]]);
    expect(sorted(tidyPicks(before, split, picks))).toEqual(["c1", "c2"]);
  });

  it("tidyPicks hands a split row's count past a row the floor fills: 3 Beers at €5.00, c1 and c2 picked, then c3 made free on €10.00 with €5.00 received, keeps c1 and c3", () => {
    const lines = [line("c1", 1), line("c2", 2), line("c3", 3)];
    const before = rowsOf(lines);
    const picks = setCount(before[0]!, 2, new Set());
    const after = [line("c1", 1), line("c2", 2), line("c3", 3, { unitPriceGross: "0.00" })];
    const split = pickGroups(after, keyFor(after), balance("10.00", "5.00"));

    expect(pickRows(split, new Set()).map((row) => [ids(row), row.limit])).toEqual([
      [["c1", "c2"], 1],
      [["c3"], 1],
    ]);
    expect(sorted(tidyPicks(before, split, picks))).toEqual(["c1", "c3"]);
  });

  it("tidyPicks keeps a row's count when picked members leave the bill: c1 and c2 picked of 4 Beers, then both moved off, picks c3 and c4", () => {
    const before = rowsOf(fourBeers());
    const picks = setCount(before[0]!, 2, new Set());

    expect(sorted(tidy(before, [line("c3", 3), line("c4", 4)], null, picks))).toEqual(["c3", "c4"]);
  });

  it("a row picked past its limit gives the floor reason: 4 Beers all picked on €20.00 with €10.00 received, and one €10.00 dish picked on €10.00 with €5.00 received", () => {
    const lines = fourBeers();
    const all = new Set(lines.map((row) => row.id));
    const [beers] = rowsOf(lines, balance("20.00", "10.00"), all);
    const flan = dish("f", 1, "Flan", "10.00");
    const [alone] = rowsOf([flan], balance("10.00", "5.00"), new Set(["f"]));

    expect(beers!.limit).toBe(2);
    expect(beers!.blocked).toEqual({ reason: "floor", kept: "10.00" });
    expect(alone!.limit).toBe(0);
    expect(alone!.blocked).toEqual({ reason: "floor", kept: "5.00" });
  });

  it("pickedLineIds is in line order", () => {
    const lines = [dish("p", 3, "Paella", "32.00"), line("c1", 1), line("c4", 4)];
    const rows = rowsOf(lines);
    let picks: Picks = new Set();
    for (const row of rows) picks = toggleRow(row, picks);

    expect(rows.map(ids)).toEqual([["p"], ["c1", "c4"]]);
    expect(pickedLineIds(rows, picks)).toEqual(["c1", "p", "c4"]);
  });
});

describe("what a reopened bill's block says is paid", () => {
  const payment = (applied: string, back: string, over: Partial<BillPaymentView> = {}) =>
    ({
      state: "received",
      applied,
      tip: "0.00",
      refunds: [{ state: "completed", appliedAmount: back, tipAmount: "0.00" }],
      ...over,
    }) as BillPaymentView;
  const reopened = (
    received: string,
    alreadyRefunded: string,
    payments: BillPaymentView[],
    over: Partial<BillBalance> = {},
  ): BillBalance => ({ ...balance("19.70", received), alreadyRefunded, payments, ...over });
  const lines = [dish("a", 1, "Hake", "11.70"), dish("b", 2, "Soup", "8.00")];
  const said = (paid: BillBalance) => {
    const bill = pickGroups(lines, keyFor(lines), paid);
    return { paid: bill.floor!.paid, rows: pickRows(bill, new Set()) };
  };
  const pending = { state: "pending", applied: "3.00", tip: "0.00", refunds: [] };

  it.each<[string, BillBalance, paid: string, kept: string]>([
    ["8.00 given back", reopened("19.70", "8.00", [payment("19.70", "8.00")]), "11.70", "19.70"],
    [
      "more given back than the bill's own receipt",
      reopened("18.90", "20.00", [payment("10.00", "10.00"), payment("18.90", "10.00")]),
      "8.90",
      "18.90",
    ],
    [
      "a tip, which no dish has to cover",
      reopened("19.70", "8.00", [payment("19.70", "8.00", { tip: "2.00" })], { tips: "2.00" }),
      "11.70",
      "19.70",
    ],
    [
      "money held at day close, which the box counts in what it received",
      reopened("12.00", "4.00", [payment("10.00", "7.00", { held: "5.00" })], { total: "10.00" }),
      "8.00",
      "12.00",
    ],
    [
      "a card in progress, reserved but not paid",
      reopened("19.70", "8.00", [payment("19.70", "8.00"), pending as unknown as BillPaymentView], {
        reserved: "3.00",
      }),
      "11.70",
      "22.70",
    ],
    [
      "a booking payment another box used, which no longer counts here",
      reopened("12.00", "2.00", [
        payment("10.00", "0.00", { notCounted: "10.00" }),
        payment("12.00", "2.00"),
      ]),
      "10.00",
      "12.00",
    ],
    [
      "nothing given back",
      { ...balance("19.70", "19.70"), payments: [payment("25.00", "0.00")] },
      "19.70",
      "19.70",
    ],
  ])("%s", (_, paid, amount, kept) => {
    const { rows, ...floor } = said(paid);
    expect(floor.paid).toBe(amount);
    const blocked = {
      reason: "floor",
      kept,
      ...(paid.alreadyRefunded !== undefined && { refunded: true }),
    };
    expect(rows.map((row) => row.blocked)).toEqual([blocked, blocked]);
  });

  it("still blocks a dish by all the box counts as received, given back or not", () => {
    const { rows } = said(reopened("12.00", "8.00", [payment("12.00", "8.00")]));
    expect(rows.map((row) => row.limit)).toEqual([0, 0]);
    expect(rows.map((row) => row.blocked)).toEqual([
      { reason: "floor", kept: "12.00", refunded: true },
      { reason: "floor", kept: "12.00", refunded: true },
    ]);
  });
});

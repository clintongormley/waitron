import { randomUUID } from "node:crypto";
import type { Query } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  menus,
  menuVersions,
  withTransaction,
  workingOrderLines,
  type Database,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { stringToThousandths } from "@waitron/shared";
import { policySnapshotOf } from "./policy.js";
import {
  approvePendingDiscounts,
  copyPendingDiscountsToParts,
  deleteDiscountsHeldOn,
  deletePendingDiscounts,
  shiftPendingDiscounts,
  insertPendingDiscount,
  moveShare,
  placeBillDiscount,
  placeLineDiscount,
  placeLineDiscounts,
  placeSetMenuDiscount,
  readPendingDiscounts,
  restorePendingDiscounts,
  setDiscountTotal,
  type NewPendingDiscount,
} from "./pending-discounts.js";
import { seedReason, seedWorkingOrder } from "../test/seed.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

let db: Database;
beforeAll(() => {
  db = suite.db;
});

const WAITER = "22222222-2222-4222-8222-222222222222";

function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(db, fn);
}

let lineCount = 0;

async function burger(workingOrderId: string): Promise<string> {
  lineCount += 1;
  const [row] = await db
    .insert(workingOrderLines)
    .values({
      workingOrderId,
      lineNo: lineCount,
      name: "Burger",
      descriptions: { es: "Burger" },
      quantity: stringToThousandths("1"),
      unitPriceGross: 1000,
      lineTotal: 1000,
    })
    .returning({ id: workingOrderLines.id });
  return row!.id;
}

/** A line of `quantity` thousandths at 1.00 each. */
async function lineOf(workingOrderId: string, quantity: number): Promise<string> {
  lineCount += 1;
  const [row] = await db
    .insert(workingOrderLines)
    .values({
      workingOrderId,
      lineNo: lineCount,
      name: "Beer",
      descriptions: { es: "Beer" },
      quantity,
      unitPriceGross: 100,
      lineTotal: quantity / 10,
    })
    .returning({ id: workingOrderLines.id });
  return row!.id;
}

/** A Daily's own row on `workingOrderId`; returns the row's id and the menu's. */
async function setMenuRow(workingOrderId: string): Promise<{ lineId: string; menuId: string }> {
  const [menu] = await db.insert(menus).values({ name: "Daily" }).returning({ id: menus.id });
  const [version] = await db
    .insert(menuVersions)
    .values({
      menuId: menu!.id,
      number: 1,
      document: {} as never,
      contentHash: "hash",
      createdAt: new Date(),
      createdBy: WAITER,
    })
    .returning({ id: menuVersions.id });
  lineCount += 1;
  const [row] = await db
    .insert(workingOrderLines)
    .values({
      workingOrderId,
      lineNo: lineCount,
      name: "Daily",
      descriptions: { es: "Daily" },
      quantity: stringToThousandths("1"),
      unitPriceGross: 2200,
      lineTotal: 2200,
      setMenuRole: "set_menu",
      setMenuId: menu!.id,
      setMenuVersionId: version!.id,
    })
    .returning({ id: workingOrderLines.id });
  return { lineId: row!.id, menuId: menu!.id };
}

async function bill(): Promise<string> {
  await seedPerson(db, { id: WAITER, displayName: "Waiter" });
  return seedWorkingOrder(db);
}

/** A discount given by the waiter, 10% unless `row` says otherwise. */
async function values(row: Partial<NewPendingDiscount>): Promise<NewPendingDiscount> {
  const reason = await seedReason(db);
  return {
    action: "discount_percent",
    percentBp: 1000,
    origin: "given",
    givenTogether: randomUUID(),
    position: 1,
    reasonId: reason.id,
    reasonName: reason.name,
    policySnapshot: policySnapshotOf(reason, { maxBillComp: null }),
    requestedBy: WAITER,
    givenAt: "2026-11-27T12:00:00.000Z",
    givenStage: row.lineId != null && (row.origin ?? "given") === "given" ? "fired" : null,
    ...row,
  };
}

async function give(row: Partial<NewPendingDiscount>): Promise<string> {
  const given = await values(row);
  return inTx((tx) => insertPendingDiscount(tx, given));
}

const amountOff = (amount: number) =>
  ({ action: "discount_amount", percentBp: null, amount }) as const;

// Every statement, raw or built, reaches SQLite through the session's `prepareQuery`.
type Session = { prepareQuery(query: Query, ...rest: unknown[]): { all(): unknown } };

/** The plan of the one statement `readPendingDiscounts` sends. */
async function planOfRead(billIds: readonly string[]): Promise<string[]> {
  return inTx(async (tx) => {
    const session = (tx as unknown as { session: Session }).session;
    const prepare = vi.spyOn(session, "prepareQuery");
    let sent: Query[];
    try {
      await readPendingDiscounts(tx, billIds);
      sent = prepare.mock.calls.map(([query]) => query);
    } finally {
      prepare.mockRestore();
    }
    expect(sent).toHaveLength(1);
    const rows = session
      .prepareQuery(
        { sql: `explain query plan ${sent[0]!.sql}`, params: sent[0]!.params },
        undefined,
        "all",
        false,
      )
      .all() as { detail: string }[];
    return rows.map((row) => row.detail);
  });
}

/** How many statements `fn` sends, in a transaction of its own. */
async function statementsOf(fn: (tx: Transaction) => Promise<unknown>): Promise<number> {
  return inTx(async (tx) => {
    const prepare = vi.spyOn((tx as unknown as { session: Session }).session, "prepareQuery");
    try {
      await fn(tx);
      return prepare.mock.calls.length;
    } finally {
      prepare.mockRestore();
    }
  });
}

async function held(billIds: readonly string[]) {
  const rows = await inTx((tx) => readPendingDiscounts(tx, billIds));
  return rows.map(({ id, billId, amount, sharedFrom }) => ({ id, billId, amount, sharedFrom }));
}

describe("pending-discounts: the store's writer of bill_discounts", () => {
  it("reads each bill's own rows and its lines' rows, in the order given, and no other bill's", async () => {
    const first = await bill();
    const second = await bill();
    const other = await bill();
    const dish = await burger(first);
    const ofDish = await give({ lineId: dish, position: 2 });
    const ofBill = await give({ workingOrderId: first, position: 1 });
    const ofSecond = await give({ workingOrderId: second, position: 1 });
    await give({ workingOrderId: other });
    await give({ lineId: await burger(other) });
    expect(await held([first, second])).toEqual([
      { id: ofBill, billId: first, amount: null, sharedFrom: null },
      { id: ofDish, billId: first, amount: null, sharedFrom: null },
      { id: ofSecond, billId: second, amount: null, sharedFrom: null },
    ]);
  });

  it("reads rows given at one position by id, the same order every time", async () => {
    const order = await bill();
    const ids = ["f", "a", "c"].map((digit) => `${digit.repeat(8)}-0000-4000-8000-000000000000`);
    for (const id of ids) await give({ id, workingOrderId: order });
    expect((await held([order])).map(({ id }) => id)).toEqual([ids[1], ids[2], ids[0]]);
  });

  it("reads one bill's rows through the bill's and its lines' indexes, never the whole table", async () => {
    const order = await bill();
    expect(await planOfRead([order])).toEqual([
      "COMPOUND QUERY",
      "LEFT-MOST SUBQUERY",
      "SEARCH bill_discounts USING INDEX bill_discounts_working_order_idx (working_order_id=?)",
      "LIST SUBQUERY 1",
      "SCAN json_each VIRTUAL TABLE INDEX 1:",
      "UNION ALL",
      "SEARCH working_order_lines USING INDEX working_order_lines_line_no_key (working_order_id=?)",
      "LIST SUBQUERY 3",
      "SCAN json_each VIRTUAL TABLE INDEX 1:",
      "SEARCH bill_discounts USING INDEX bill_discounts_line_idx (line_id=?)",
    ]);
  });

  it("reads each row once, since no row may name both a bill and a line on it", async () => {
    const order = await bill();
    const dish = await burger(order);
    const both = await give({ workingOrderId: order, lineId: dish }).catch((e: unknown) => e);
    expect(String((both as Error).cause ?? both)).toContain("bill_discounts_target_ck");
    const ofBill = await give({ workingOrderId: order });
    const ofDish = await give({ lineId: dish, position: 2 });
    expect((await held([order])).map(({ id }) => id)).toEqual([ofBill, ofDish]);
  });

  it("reads nothing for no bills", async () => {
    expect(await held([])).toEqual([]);
  });

  it("keeps every column it was given", async () => {
    const order = await bill();
    const given = await values({ workingOrderId: order, note: "Birthday", approvedBy: WAITER });
    const id = await inTx((tx) => insertPendingDiscount(tx, given));
    const [row] = await inTx((tx) => readPendingDiscounts(tx, [order]));
    expect(row).toEqual({
      ...given,
      id,
      billId: order,
      lineId: null,
      carvedFrom: null,
      setMenuLineId: null,
      setMenuId: null,
      setMenuName: null,
      amount: null,
      sharedFrom: null,
      firstGiven: null,
      sharedFromBillName: null,
      sharedFromPercentBp: null,
      reappliesAdjustmentId: null,
    });
  });

  it("deletes the rows named and no others", async () => {
    const order = await bill();
    const gone = [await give({ workingOrderId: order }), await give({ workingOrderId: order })];
    const kept = await give({ workingOrderId: order, position: 2 });
    await inTx((tx) => deletePendingDiscounts(tx, gone));
    expect((await held([order])).map(({ id }) => id)).toEqual([kept]);
    await inTx((tx) => deletePendingDiscounts(tx, []));
    expect((await held([order])).map(({ id }) => id)).toEqual([kept]);
  });

  it("moves the rows named later by the positions given, and no others", async () => {
    const order = await bill();
    const moved = await give({ workingOrderId: order, position: 1 });
    const kept = await give({ workingOrderId: order, position: 2 });
    const positions = async () =>
      new Map(
        (await inTx((tx) => readPendingDiscounts(tx, [order]))).map(({ id, position }) => [
          id,
          position,
        ]),
      );
    await inTx((tx) => shiftPendingDiscounts(tx, [moved], 2));
    expect(await positions()).toEqual(
      new Map([
        [moved, 3],
        [kept, 2],
      ]),
    );
    await inTx((tx) => shiftPendingDiscounts(tx, [], 2));
    await inTx((tx) => shiftPendingDiscounts(tx, [moved], 0));
    expect(await positions()).toEqual(
      new Map([
        [moved, 3],
        [kept, 2],
      ]),
    );
  });

  it("records who approved the rows named and no others", async () => {
    const order = await bill();
    const approved = [await give({ workingOrderId: order }), await give({ workingOrderId: order })];
    const other = await give({ workingOrderId: order, position: 2 });
    const approvers = async () => {
      const rows = await inTx((tx) => readPendingDiscounts(tx, [order]));
      return new Map(rows.map(({ id, approvedBy }) => [id, approvedBy]));
    };
    await inTx((tx) => approvePendingDiscounts(tx, [], WAITER));
    expect([...(await approvers()).values()]).toEqual([null, null, null]);
    await inTx((tx) => approvePendingDiscounts(tx, approved, WAITER));
    expect(await approvers()).toEqual(
      new Map([
        [approved[0], WAITER],
        [approved[1], WAITER],
        [other, null],
      ]),
    );
  });

  it("puts a whole-bill discount on another bill, the rest left where they were", async () => {
    const from = await bill();
    const to = await bill();
    const moved = await give({ workingOrderId: from, ...amountOff(500) });
    const kept = await give({ workingOrderId: from, position: 2 });
    await inTx((tx) => placeBillDiscount(tx, moved, to));
    expect(await held([from, to])).toEqual([
      { id: kept, billId: from, amount: null, sharedFrom: null },
      { id: moved, billId: to, amount: 500, sharedFrom: null },
    ]);
  });

  it("puts a set-menu discount on another bill's row, and on no row", async () => {
    const from = await bill();
    const to = await bill();
    const first = await setMenuRow(from);
    const second = await setMenuRow(to);
    const daily = { setMenuId: first.menuId, setMenuName: "Daily" };
    const moved = await give({ workingOrderId: from, setMenuLineId: first.lineId, ...daily });
    const placed = async () => {
      const rows = await inTx((tx) => readPendingDiscounts(tx, [from, to]));
      return rows.map(({ id, billId, setMenuLineId }) => ({ id, billId, setMenuLineId }));
    };
    await inTx((tx) => placeSetMenuDiscount(tx, moved, to, second.lineId));
    expect(await placed()).toEqual([{ id: moved, billId: to, setMenuLineId: second.lineId }]);
    await inTx((tx) => placeSetMenuDiscount(tx, moved, from, null));
    expect(await placed()).toEqual([{ id: moved, billId: from, setMenuLineId: null }]);
  });

  it("puts a line's discount on another line of its bill, the rest left where they were", async () => {
    const order = await bill();
    const from = await burger(order);
    const to = await burger(order);
    const share = {
      origin: "bill_share",
      sharedFromBillName: "Table 4",
      ...amountOff(200),
    } as const;
    const moved = await give({ lineId: from, ...share });
    const kept = await give({ lineId: from, ...share, position: 2 });
    await inTx((tx) => placeLineDiscount(tx, moved, to));
    const rows = await inTx((tx) => readPendingDiscounts(tx, [order]));
    expect(rows.map(({ id, lineId, amount }) => ({ id, lineId, amount }))).toEqual([
      { id: moved, lineId: to, amount: 200 },
      { id: kept, lineId: from, amount: 200 },
    ]);
  });

  it("puts each of several line discounts on its own line in one statement, leaving the rest", async () => {
    const order = await bill();
    const [from, first, second] = [await burger(order), await burger(order), await burger(order)];
    const one = await give({ lineId: from });
    const two = await give({ lineId: from, position: 2 });
    const stays = await give({ lineId: from, position: 3 });
    const moves = [
      { id: one, lineId: first },
      { id: two, lineId: second },
    ];
    expect(await statementsOf((tx) => placeLineDiscounts(tx, moves))).toBe(1);
    expect(await statementsOf((tx) => placeLineDiscounts(tx, []))).toBe(0);
    const rows = await inTx((tx) => readPendingDiscounts(tx, [order]));
    expect(rows.map(({ id, lineId }) => ({ id, lineId }))).toEqual([
      { id: one, lineId: first },
      { id: two, lineId: second },
      { id: stays, lineId: from },
    ]);
  });

  it("moves part of an amount into a new share, and the share back into it", async () => {
    const source = await bill();
    const target = await bill();
    const dish = await burger(target);
    const from = await give({ workingOrderId: source, ...amountOff(1000) });
    const columns = await values({
      lineId: dish,
      origin: "bill_share",
      sharedFromBillName: "Table 4",
    });
    const share = await inTx((tx) => moveShare(tx, from, 300, columns));
    expect(await held([source, target])).toEqual([
      { id: from, billId: source, amount: 700, sharedFrom: null },
      { id: share, billId: target, amount: 300, sharedFrom: from },
    ]);
    const [row] = await inTx((tx) => readPendingDiscounts(tx, [target]));
    expect(row).toMatchObject({ action: "discount_amount", percentBp: null, origin: "bill_share" });

    await inTx((tx) => moveShare(tx, share, 300, from));
    expect(await held([source, target])).toEqual([
      { id: from, billId: source, amount: 1000, sharedFrom: null },
    ]);
  });

  it("undoes a change to held discounts, a share's own row before the share", async () => {
    const orderId = await bill();
    const from = await give({ workingOrderId: orderId, ...amountOff(1000) });
    const onSame = await values({ workingOrderId: orderId });
    const share = await inTx((tx) => moveShare(tx, from, 300, onSame));
    const other = await give({ workingOrderId: orderId, ...amountOff(50) });
    const all = () => inTx((tx) => readPendingDiscounts(tx, [orderId]));
    const byId = <R extends { id: string }>(rows: R[]) =>
      [...rows].sort((a, b) => a.id.localeCompare(b.id));
    const before = await all();
    const row = (id: string) => before.find((held) => held.id === id)!;
    await inTx((tx) => deletePendingDiscounts(tx, [share, from]));
    await inTx((tx) => approvePendingDiscounts(tx, [other], WAITER));
    const added = await give({ workingOrderId: orderId, ...amountOff(20) });

    await inTx((tx) =>
      restorePendingDiscounts(tx, {
        deleted: [row(share), row(from)],
        changed: [{ id: other, was: { approvedBy: null } }],
        added: [added],
      }),
    );

    expect(byId(await all())).toEqual(byId(before));
  });

  it("shares a used-up share's own shares from the row it was shared from, and keeps a part-used one's", async () => {
    const source = await bill();
    const middle = await bill();
    const target = await bill();
    const from = await give({ workingOrderId: source, ...amountOff(1000) });
    const onMiddle = await values({ workingOrderId: middle });
    const onTarget = await values({ workingOrderId: target });
    const share = await inTx((tx) => moveShare(tx, from, 300, onMiddle));
    const part = await inTx((tx) => moveShare(tx, share, 100, onTarget));
    expect(await held([middle, target])).toEqual([
      { id: share, billId: middle, amount: 200, sharedFrom: from },
      { id: part, billId: target, amount: 100, sharedFrom: share },
    ]);

    const again = await values({ workingOrderId: target });
    const rest = await inTx((tx) => moveShare(tx, share, 200, again));

    expect(await held([source, middle, target])).toEqual(
      expect.arrayContaining([
        { id: from, billId: source, amount: 700, sharedFrom: null },
        { id: part, billId: target, amount: 100, sharedFrom: from },
        { id: rest, billId: target, amount: 200, sharedFrom: from },
      ]),
    );
    expect(await held([middle])).toEqual([]);
  });

  it("names the percentage first given on a share split off a dish's share of it, and keeps naming it once that percentage is deleted", async () => {
    const [source, three] = [await bill(), await bill()];
    const given = await give({ workingOrderId: source });
    const onDish = await give({
      lineId: await burger(three),
      origin: "bill_share",
      sharedFromBillName: "Table 4",
      ...amountOff(300),
      firstGiven: given,
    });
    const to = await values({
      lineId: await burger(three),
      origin: "bill_share",
      sharedFromBillName: "Table 4",
    });
    const part = await inTx((tx) => moveShare(tx, onDish, 100, to));

    await inTx((tx) => deletePendingDiscounts(tx, [given]));

    const rows = await inTx((tx) => readPendingDiscounts(tx, [three]));
    expect(rows.map(({ id, amount, firstGiven }) => ({ id, amount, firstGiven }))).toEqual(
      expect.arrayContaining([
        { id: onDish, amount: 200, firstGiven: given },
        { id: part, amount: 100, firstGiven: given },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it("links a deleted percentage's dish shares to nothing when no copy of it is left, and a copy deleted with it takes nothing", async () => {
    const [source, one, three] = [await bill(), await bill(), await bill()];
    const given = await give({ workingOrderId: source });
    const copy = await give({ workingOrderId: one, sharedFrom: given });
    const onDish = await give({
      lineId: await burger(three),
      origin: "bill_share",
      sharedFromBillName: "Table 4",
      ...amountOff(100),
      sharedFrom: given,
    });

    await inTx((tx) => deletePendingDiscounts(tx, [given, copy]));

    expect(await held([source, one, three])).toEqual([
      { id: onDish, billId: three, amount: 100, sharedFrom: null },
    ]);
  });

  it("links the shares of a deleted share past every row deleted with it", async () => {
    const [source, middle, last, target] = [await bill(), await bill(), await bill(), await bill()];
    const from = await give({ workingOrderId: source, ...amountOff(1000) });
    const [toMiddle, toLast, toTarget] = [
      await values({ workingOrderId: middle }),
      await values({ workingOrderId: last }),
      await values({ workingOrderId: target }),
    ];
    const share = await inTx((tx) => moveShare(tx, from, 300, toMiddle));
    const part = await inTx((tx) => moveShare(tx, share, 200, toLast));
    const end = await inTx((tx) => moveShare(tx, part, 100, toTarget));

    await inTx((tx) => deletePendingDiscounts(tx, [share, part]));

    expect(await held([source, target])).toEqual([
      { id: from, billId: source, amount: 700, sharedFrom: null },
      { id: end, billId: target, amount: 100, sharedFrom: from },
    ]);
  });

  it("deletes a bill's own discounts and its lines', and no other bill's, linking their copies as a delete does", async () => {
    const [order, other] = [await bill(), await bill()];
    const given = await give({ workingOrderId: order });
    await give({ lineId: await burger(order) });
    const copy = await give({ workingOrderId: other, sharedFrom: given });

    await inTx((tx) => deleteDiscountsHeldOn(tx, order));

    expect(await held([order, other])).toEqual([
      { id: copy, billId: other, amount: null, sharedFrom: null },
    ]);
  });

  it("sets an amount row to a new total, refusing a row that is not an amount and a total of nothing or of more than it holds", async () => {
    const order = await bill();
    const percent = await give({ workingOrderId: order });
    const amount = await give({ workingOrderId: order, ...amountOff(500), position: 2 });
    await inTx((tx) => setDiscountTotal(tx, [{ id: amount, amount: 500 }], 350));
    for (const [id, cents] of [
      [percent, 100],
      [amount, 0],
      [amount, -1],
      [amount, 1.5],
      [amount, 351],
      [randomUUID(), 100],
    ] as const) {
      const error = await inTx((tx) => setDiscountTotal(tx, [{ id, amount: 350 }], cents)).catch(
        (e: unknown) => e,
      );
      expect(error, `${id} ${cents}`).toBeInstanceOf(RangeError);
    }
    expect(await held([order])).toEqual([
      { id: percent, billId: order, amount: null, sharedFrom: null },
      { id: amount, billId: order, amount: 350, sharedFrom: null },
    ]);
  });

  it("shares a new total over a discount's rows by what each holds, the cents left over from the first, deleting a row whose share is nothing", async () => {
    const order = await bill();
    const first = await give({ workingOrderId: order, ...amountOff(300) });
    const second = await give({ workingOrderId: order, ...amountOff(100), position: 2 });
    const third = await give({ workingOrderId: order, ...amountOff(1), position: 3 });
    const rows = [
      { id: first, amount: 300 },
      { id: second, amount: 100 },
      { id: third, amount: 1 },
    ];
    expect(await statementsOf((tx) => setDiscountTotal(tx, rows, 201))).toBe(3);
    expect(await held([order])).toEqual([
      { id: first, billId: order, amount: 151, sharedFrom: null },
      { id: second, billId: order, amount: 50, sharedFrom: null },
    ]);
  });

  it("refuses a move from or into a row that is not an amount, or of more than it holds", async () => {
    const order = await bill();
    const percent = await give({ workingOrderId: order });
    const amount = await give({ workingOrderId: order, ...amountOff(500), position: 2 });
    const other = await give({ workingOrderId: order, ...amountOff(500), position: 3 });
    const refused = async (from: string, cents: number, to: string) => {
      const error = await inTx((tx) => moveShare(tx, from, cents, to)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RangeError);
    };
    await refused(percent, 100, amount);
    await refused(amount, 100, percent);
    await refused(amount, 501, other);
    await refused(amount, 0, other);
    await refused(randomUUID(), 100, other);
    expect(await held([order])).toEqual([
      { id: percent, billId: order, amount: null, sharedFrom: null },
      { id: amount, billId: order, amount: 500, sharedFrom: null },
      { id: other, billId: order, amount: 500, sharedFrom: null },
    ]);
  });

  it("refuses a move of part or all of an amount into itself, leaving the row as it was", async () => {
    const order = await bill();
    const amount = await give({ workingOrderId: order, ...amountOff(500) });
    const unchanged = [{ id: amount, billId: order, amount: 500, sharedFrom: null }];
    for (const cents of [100, 500]) {
      const error = await inTx((tx) => moveShare(tx, amount, cents, amount)).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(RangeError);
      expect(await held([order])).toEqual(unchanged);
    }
  });

  it("reads a bill named twice once, at its first place", async () => {
    const first = await bill();
    const second = await bill();
    const ofFirst = await give({ workingOrderId: first });
    const ofSecond = await give({ workingOrderId: second });
    expect(await held([first, second, first])).toEqual([
      { id: ofFirst, billId: first, amount: null, sharedFrom: null },
      { id: ofSecond, billId: second, amount: null, sharedFrom: null },
    ]);
  });

  it("copies a split line's discounts to its parts, an amount shared by quantity from the line", async () => {
    const billId = await bill();
    const line = await lineOf(billId, 2000);
    const parts = [await lineOf(billId, 1000), await lineOf(billId, 1000)];
    const other = await lineOf(billId, 1000);
    const percent = await give({ lineId: line, position: 1 });
    const free = await give({ lineId: line, action: "comp", percentBp: null, position: 2 });
    const amount = await give({ lineId: line, ...amountOff(101), position: 3 });
    const cent = await give({ lineId: line, ...amountOff(1), position: 4 });
    const untouched = await give({ lineId: other, ...amountOff(50), position: 5 });
    await inTx((tx) =>
      copyPendingDiscountsToParts(
        tx,
        parts.map((to) => ({ from: line, to })),
      ),
    );
    const held = await inTx((tx) => readPendingDiscounts(tx, [billId]));
    const at = (lineId: string) =>
      held
        .filter((row) => row.lineId === lineId)
        .map(({ action, percentBp, amount, position }) => [action, percentBp, amount, position]);
    // 1.01 over 2, 1 and 1: 0.50, 0.25 and 0.25, the cent left over on the line; 0.01 stays whole.
    expect(at(line)).toEqual([
      ["discount_percent", 1000, null, 1],
      ["comp", null, null, 2],
      ["discount_amount", null, 51, 3],
      ["discount_amount", null, 1, 4],
    ]);
    for (const part of parts) {
      expect(at(part)).toEqual([
        ["discount_percent", 1000, null, 1],
        ["comp", null, null, 2],
        ["discount_amount", null, 25, 3],
      ]);
    }
    expect(at(other)).toEqual([["discount_amount", null, 50, 5]]);
    expect(
      held.filter(({ id }) => [percent, free, amount, cent, untouched].includes(id)),
    ).toHaveLength(5);
  });

  it("copies nothing for no splits, or a split line holding no discount", async () => {
    const billId = await bill();
    const line = await lineOf(billId, 2000);
    const part = await lineOf(billId, 1000);
    await inTx(async (tx) => {
      await copyPendingDiscountsToParts(tx, []);
      await copyPendingDiscountsToParts(tx, [{ from: line, to: part }]);
    });
    expect(await inTx((tx) => readPendingDiscounts(tx, [billId]))).toEqual([]);
  });
});

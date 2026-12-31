import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  computeAdjustmentReport,
  listAdjustmentEntries,
  readBillAdjustments,
  readPendingDiscounts,
} from "@waitron/adjustments";
import { sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { resolveVenueClock } from "@waitron/reporting";
import { subtractDecimal, decimal, toScale, type ExtraSelection } from "@waitron/shared";
import type { OriginalDiscounts } from "./bill-discounts-moves.js";
import { readBillEditState } from "./bill-editing.js";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { insertPartyBill } from "./parties.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { send } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { reopenedDaily, type DailyOptions } from "./testing/daily-bill.js";
import { fiscalRows } from "./testing/fiscal-rows.js";
import { commandFor, inTx } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import { specDeps, specRows } from "./testing/set-menu-spec-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { readOrderRevision } from "./working-order-context.js";

// Reopen on a closed bill puts its dishes back at list price and holds its discounts again.
const dbOf = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

/** {@link reopenedDaily} with what staff then do on it, or on another bill of its table. */
async function reopened(
  daily: number,
  bill: string | number,
  paid: string | null,
  options: DailyOptions = {},
) {
  const fixture = await reopenedDaily(dbOf.db, daily, bill, paid, options);
  const { venue, app, cookie, tabId, partyId, spec, water, discount } = fixture;
  const call = async (method: string, path: string, body?: object) => {
    const answer = await send(app, cookie, method, `/api/${path}`, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer.json;
  };
  const editing = async (id: string) => ({
    submissionId: randomUUID(),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
  });
  const revision = (id: string) => inTx(venue, (tx) => readOrderRevision(tx, id));
  const total = async (id = tabId) =>
    toScale(await inTx(venue, (tx) => storedOrderTotal(tx, id)), 2);
  const held = (id = tabId) => inTx(venue, (tx) => readPendingDiscounts(tx, [id]));
  const add = async (
    menuItemId = venue.item("Water"),
    billId = tabId,
    extras: ExtraSelection[] = [],
  ) =>
    call("POST", `parties/${partyId}/groups`, {
      billId,
      ...(await editing(billId)),
      expectedPartyRevision: (await commandFor(venue, partyId)).expectedPartyRevision,
      groups: [{ lines: [{ menuItemId, quantity: "1", extras }], release: "fire" }],
    });
  const pay = (amount: string, billId = tabId) =>
    takeBillPayment(
      specDeps(spec),
      venue.cfg,
      billId,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        applied: amount,
        tip: "0.00",
        method: "cash",
        tendered: amount,
      },
      venue.operator,
    );
  const reopen = async (id = tabId) =>
    call("POST", `working-orders/${id}/reopen`, { expectedRevision: await revision(id) });
  return {
    ...fixture,
    call,
    total,
    held,
    add,
    pay,
    reopen,
    cancel: async (lineNo: number) => {
      const answer = await cancelItemHttp(venue.db, app, cookie, tabId, lineNo, undefined, {
        reasonId: await inTx(venue, cancelReasonId),
        preparationStarted: false,
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    },
    remove: async (id = tabId) =>
      call("DELETE", `working-orders/${id}/discounts/${(await held(id))[0]!.id}`, {
        ...(await editing(id)),
        expectedRevision: await revision(id),
      }),
    /** A second bill of the table, a Water on it paid at `amount` and reopened. */
    otherBill: async (amount: string, percentBp = 0) => {
      const id = await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
      await add(undefined, id);
      if (percentBp > 0) await discount(null, percentBp, { billId: id });
      await pay(amount, id);
      await reopen(id);
      return id;
    },
    moveWater: async (to: string, originalDiscounts?: OriginalDiscounts, from = tabId) => {
      const command = await commandFor(venue, partyId);
      await inTx(venue, (tx) =>
        moveDishes(tx, venue.cfg, from, to, [water.id], { ...command, originalDiscounts }),
      );
    },
    close: (id: string) =>
      inTx(venue, (tx) =>
        closeReopenedBill(tx, specDeps(spec), venue.cfg, id, "printed", {
          personId: venue.operator.personId,
        }),
      ),
    /** Each discount the Adjustments report lists, as its action and what it took off, and the
     * report's own count and sum. */
    report: () =>
      inTx(venue, async (tx) => {
        const year = new Date(venue.clock.now().instant).getFullYear();
        const range = {
          ...(await resolveVenueClock(tx, venue.cfg.nodeId)),
          fromBusinessDay: `${year - 1}-01-01`,
          toBusinessDay: `${year + 1}-12-31`,
        };
        const { count, reduction } = (await computeAdjustmentReport(tx, range)).overall;
        const { entries } = await listAdjustmentEntries(tx, range);
        return {
          count,
          reduction,
          listed: entries.map((row) => `${row.action} ${row.reduction}`).sort(),
        };
      }),
  };
}

it.each([
  [0, 700, "19.53", "21.39"],
  [0, "3.33", "17.67", "19.67"],
  [1000, 0, "19.10", "21.10"],
  [1000, 700, "17.76", "19.62"],
] as const)(
  "with Daily %s and bill %s, paid %s, a Water added comes to %s and cancelling it files nothing",
  async (daily, bill, paid, after) => {
    const { venue, total, add, cancel, spec, tabId, water } = await reopened(daily, bill, paid);
    const filed = await fiscalRows(venue.db);
    expect(await total()).toBe(paid);
    await add();
    expect(await total()).toBe(after);
    const added = (await specRows(spec, tabId)).find(
      (row) => row.productId === water.productId && row.id !== water.id,
    )!;
    await cancel(added.lineNo);
    expect(await total()).toBe(paid);
    expect(await fiscalRows(venue.db)).toEqual(filed);
  },
);

it("quotes a Water with the paid 7% without changing the bill", async () => {
  const { venue, call, partyId, tabId, total } = await reopened(0, 700, "19.53");
  await saveSetMenuDraft(
    venue,
    { partyId, tabId },
    { menuItemId: venue.item("Water"), quantity: "1" },
  );
  // Bills only show what they have waiting while the table has two of them.
  await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
  const bills = `parties/${partyId}/bills`;
  expect(await call("GET", `${bills}/${tabId}/draft-preview`)).toMatchObject({ total: "21.39" });
  expect(await call("GET", bills)).toContainEqual(
    expect.objectContaining({ workingOrderId: tabId, unsentAmount: "1.86" }),
  );
  expect(await total()).toBe("19.53");
});

it.each([
  [0, 700, "19.53", "1", 0, 1],
  [0, "3.33", "17.67", "two rates", 0, 1],
  [1000, 0, "19.10", "1", 0, 1],
  [0, 0, "22.80", "group", 1000, 1],
  [0, 0, "20.80", "1", "0.20", 1],
  [1000, 700, "17.58", "1", 1000, 3],
] as const)(
  "with Daily %s, bill %s, paid %s, Waters %s and Water discount %s, reopening and closing twice files nothing and reports %s once",
  async (daily, bill, paid, waters, dish, count) => {
    const twoRates = waters === "two rates";
    const { venue, total, post, report, tabId } = await reopened(
      daily,
      bill,
      paid,
      twoRates ? { dish, waterAt21: true } : { dish, waters },
    );
    const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, tabId));
    expect(sale!.vatBreakdown.map(({ rate }) => rate).sort()).toEqual(
      twoRates ? ["10.00", "21.00"] : ["10.00"],
    );
    const [filed, reported] = [await fiscalRows(venue.db), await report()];
    for (let i = 0; i < 2; i += 1) {
      await post("close-reopened", { how: "unchanged" });
      expect(await total()).toBe(paid);
      await post("reopen");
      expect(await total()).toBe(paid);
    }
    expect(await fiscalRows(venue.db)).toEqual(filed);
    expect(await report()).toEqual(reported);
    const list = decimal(waters === "group" ? "23.00" : "21.00");
    expect(reported).toMatchObject({ count, reduction: subtractDecimal(list, decimal(paid)) });
  },
);

it("removes the paid 7% before anything is added, for good", async () => {
  const { venue, remove, total, pay, report, reopen, add } = await reopened(0, 700, "19.53");
  const filed = await fiscalRows(venue.db);
  await remove();
  expect(await total()).toBe("21.00");
  await pay("1.47");
  expect(await fiscalRows(venue.db)).not.toEqual(filed);
  expect(await report()).toEqual({ count: 0, reduction: "0.00", listed: [] });
  await reopen();
  await add();
  expect(await total()).toBe("23.00");
});

it("keeps an amount removed with its dish's Bread off for good", async () => {
  const bill = await reopened(0, 700, "7.44", { starterOnly: true });
  const { venue, spec, app, cookie, tabId, call, total, held, close, report } = bill;
  await bill.add(bill.ordinary.Soup, tabId, [spec.bread]);
  const soup = (await specRows(spec, tabId)).filter((row) => row.name === "Soup").at(-1)!;
  await bill.discount(soup.id, "0.50");
  await close(tabId);
  await bill.reopen();
  expect(await total()).toBe("13.95");
  const halfOff = (await held()).find(({ amount }) => amount === 50)!;
  const answered = await send(
    app,
    cookie,
    "PUT",
    `/api/working-orders/${tabId}/lines/${soup.lineNo}`,
    {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
      revision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
      portionLineNos: [],
      extras: [],
      changedDishDiscounts: [{ discountId: halfOff.id, choice: "remove" }],
    },
  );
  expect(answered.status, JSON.stringify(answered.json)).toBe(200);
  expect(await total()).toBe("13.02");
  await close(tabId);
  const filed = await fiscalRows(venue.db);
  await bill.reopen();
  expect(await total()).toBe("13.02");
  await call("POST", `working-orders/${tabId}/close-reopened`, {
    how: "unchanged",
    expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
  });
  expect(await fiscalRows(venue.db)).toEqual(filed);
  expect((await report()).listed).toEqual(["discount_percent 0.98"]);
});

it("counts only the 1.00 given after the paid 7% was removed", async () => {
  const { add, remove, discount, total, pay, report, reopen } = await reopened(0, 700, "19.53");
  await add();
  await remove();
  await discount(null, "1.00");
  expect(await total()).toBe("22.00");
  await pay("2.47");
  expect(await report()).toMatchObject({ count: 1, listed: ["discount_amount 1.00"] });
  await reopen();
  await add();
  expect(await total()).toBe("24.00");
});

it("replaces the paid 7% with 10% and takes only the 10% off from then on", async () => {
  const { add, held, discount, total, pay, report, reopen } = await reopened(0, 700, "19.53");
  await add();
  await discount(null, 1000, { replaces: (await held())[0]!.id });
  expect(await total()).toBe("20.70");
  await pay("1.17");
  expect(await report()).toMatchObject({ count: 1, listed: ["discount_percent 2.30"] });
  await reopen();
  await add();
  expect(await total()).toBe("22.50");
});

it("takes a 10% given after payment off dishes added later too", async () => {
  const { add, discount, total } = await reopened(0, 0, "21.00");
  await discount(null, 1000);
  await add();
  expect(await total()).toBe("20.70");
});

it("takes 7% off a Daily the paid Soup and a new Hake make", async () => {
  const { add, ordinary, total } = await reopened(0, 700, "7.44", { starterOnly: true });
  await add(ordinary.Hake);
  expect(await total()).toBe("14.88");
});

it("takes 7% off a Water added to a printed unpaid bill", async () => {
  const { add, total } = await reopened(0, 700, null);
  await add();
  expect(await total()).toBe("21.39");
});

it.each([
  [1000, "1.80"],
  [2500, "1.50"],
] as const)(
  "keeps %s off the Water when the Soup the Daily also lists is cancelled on a printed unpaid bill",
  async (bill, left) => {
    const { cancel, spec, tabId, total } = await reopened(0, bill, null, {
      starterOnly: true,
      onlyServed: "Water",
    });
    const rows = await specRows(spec, tabId);
    await cancel(rows.find((row) => row.productId === spec.productIds.Soup)!.lineNo);
    expect(await total()).toBe(left);
  },
);

it.each([
  [700, "17.76", "15.90"],
  ["3.33", "15.77", "13.77"],
  [0, "19.10", "17.10"],
] as const)(
  "with Daily 1000 and bill %s, printed unpaid at %s, cancelling the Water leaves %s",
  async (percentBp, printed, left) => {
    const { cancel, water, total } = await reopened(1000, percentBp, null);
    expect(await total()).toBe(printed);
    await cancel(water.lineNo);
    expect(await total()).toBe(left);
  },
);

it("keeps the Soup's 10% when a printed bill is reopened a second time and the Water given away", async () => {
  const bill = await reopened(0, 0, null, { starterOnly: true });
  const { venue, spec, tabId, water, discount, total } = bill;
  const soup = (await specRows(spec, tabId)).find(({ name }) => name === "Soup")!;
  await discount(soup.id, 1000);
  expect(await total()).toBe("7.40");
  await bill.close(tabId);
  await bill.reopen();
  await discount(water.id, "comp");
  await bill.close(tabId);
  expect(await total()).toBe("5.40");
  expect(venue.db.all(sql`select sum(total) as filed from sales`)).toEqual([{ filed: 540 }]);
});

it("holds a paid 10% once when a dish with its own price comes from another bill", async () => {
  const bill = await reopened(0, 700, "19.53");
  const other = await bill.otherBill("1.80", 1000);
  await bill.add(undefined, other);
  await bill.moveWater(other, "keep");
  expect(await bill.total(other)).toBe("5.27");
  await bill.add(undefined, other);
  expect(await bill.total(other)).toBe("7.07");
  expect((await bill.held(other)).filter((row) => row.percentBp === 1000)).toHaveLength(1);
});

it("keeps a removed 10% off when a discounted dish comes from another bill", async () => {
  const bill = await reopened(0, 700, "19.53");
  const other = await bill.otherBill("1.80", 1000);
  await bill.add(undefined, other);
  await bill.remove(other);
  await bill.moveWater(other);
  await bill.close(bill.tabId);
  await bill.close(other);
  expect(await bill.report()).toMatchObject({ reduction: "1.47" });
  await bill.reopen(other);
  await bill.add(undefined, other);
  expect(await bill.total(other)).toBe("7.86");
});

it.each([
  ["its own 10%", 0, 1000, "20.80", false, ["discount_percent 0.20"]],
  ["the bill's 7%", 700, 0, "19.53", true, ["discount_amount 0.14", "discount_percent 1.47"]],
] as const)(
  "reports %s on a dish moved to another reopened bill once",
  async (_, percentBp, dish, paid, addAfter, listed) => {
    const bill = await reopened(0, percentBp, paid, { dish });
    const other = await bill.otherBill("2.00");
    await bill.moveWater(other);
    if (addAfter) await bill.add();
    await bill.close(bill.tabId);
    await bill.close(other);
    expect((await bill.report()).listed).toEqual(listed);
  },
);

it.each([
  ["the bill's 10%", 1000, 0, "18.90", "discount_percent 2.10"],
  ["its own 10%", 0, 1000, "20.80", "discount_percent 0.20"],
] as const)(
  "reports and reprints %s once when a dish goes to another reopened bill and comes back",
  async (_, percentBp, dish, paid, listed) => {
    const bill = await reopened(0, percentBp, paid, { dish });
    const { tabId } = bill;
    const other = await bill.otherBill("2.00");
    await bill.moveWater(other);
    await bill.close(tabId);
    await bill.close(other);
    await bill.reopen();
    await bill.reopen(other);
    await bill.moveWater(tabId, undefined, other);
    await bill.close(tabId); // closes the other bill too
    expect(await bill.total()).toBe(paid);
    expect((await bill.report()).listed).toEqual([listed]);
    const read = await inTx(bill.venue, (tx) => readBillAdjustments(tx, tabId));
    expect(read.map((row) => `${row.action} ${row.reduction}`)).toEqual([listed]);
  },
);

it("still reports the bill's 10% while a dish that went to another bill and back waits to close", async () => {
  const bill = await reopened(0, 1000, "18.90");
  const other = await bill.otherBill("2.00");
  await bill.moveWater(other);
  await bill.moveWater(bill.tabId, undefined, other);
  expect((await bill.report()).listed).toEqual(["discount_percent 2.10"]);
});

it.each([
  ["10%", 1000, "18.90", ["discount_percent 0.20", "discount_percent 1.90"]],
  ["3.00", "3.00", "18.00", ["discount_amount 2.72", "discount_percent 0.20"]],
] as const)(
  "stops reporting a dish's share of the first bill's %s once a move discards it",
  async (_, given, paid, listed) => {
    const bill = await reopened(0, given, paid);
    const second = await bill.otherBill("2.00");
    const third = await bill.otherBill("1.90", 500);
    await bill.moveWater(second);
    await bill.close(bill.tabId);
    await bill.close(second);
    await bill.reopen(second);
    await bill.moveWater(third, "discard", second);
    const [givenBy] = bill.venue.db.all<{ id: string }>(
      sql`select requested_by as id from adjustments where reduction > 0`,
    );
    const mover = bill.venue.operator.personId;
    expect(mover).not.toBe(givenBy!.id);
    expect(
      bill.venue.db.all(sql`select working_order_id as bill, requested_by as by
        from adjustments where reduction = 0`),
    ).toEqual([{ bill: third, by: mover }]);
    await bill.close(second);
    await bill.close(third);
    expect(await bill.total(third)).toBe("3.80");
    expect((await bill.report()).listed).toEqual(listed);
  },
);

it("reports the first bill's 10% before and after it closes when a third bill discards a dish's share", async () => {
  const bill = await reopened(0, 1000, "18.90");
  const second = await bill.otherBill("2.00");
  const third = await bill.otherBill("1.90", 500);
  await bill.moveWater(second);
  await bill.moveWater(third, "discard", second);
  const others = ["discount_percent 0.10", "discount_percent 0.20"];
  expect((await bill.report()).listed).toEqual([others[0], "discount_percent 2.10"]);
  for (const id of [bill.tabId, second, third]) await bill.close(id);
  expect(await bill.total()).toBe("17.10");
  expect((await bill.report()).listed).toEqual([others[1], "discount_percent 1.90"]);
});

it("stops reporting the bill's 10% once every dish has moved, its share removed there and both bills closed", async () => {
  const bill = await reopened(0, 1000, null);
  const { venue, spec, tabId } = bill;
  const other = await bill.otherBill("2.00");
  const dishes = (await specRows(spec, tabId)).filter(({ productId }) => productId !== null);
  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, (tx) =>
    moveDishes(
      tx,
      venue.cfg,
      tabId,
      other,
      dishes.map(({ id }) => id),
      command,
    ),
  );
  expect(await bill.held(other)).toHaveLength(3);
  for (let i = 0; i < 3; i += 1) await bill.remove(other);
  await bill.close(tabId);
  await bill.close(other);
  expect(await bill.total(other)).toBe("23.00");
  expect((await bill.report()).listed).toEqual([]);
});

it("reprints the first receipt with the 7% it was issued with after an addition is paid", async () => {
  const { venue, spec, tabId, add, pay } = await reopened(0, 700, "19.53");
  const [own] = await venue.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, tabId));
  await add();
  await pay("1.86");
  const receipt = await inTx(venue, (tx) =>
    readTransactionReceipt(specDeps(spec).backend, tx, venue.cfg, own!.id),
  );
  expect(receipt).toMatchObject({
    total: "19.53",
    billAdjustments: [{ kind: "discount", percentBp: 700, amount: "1.47" }],
  });
});

it("keeps a cancelled paid dish's menu price when the bill is reopened again", async () => {
  const { venue, tabId, water, cancel, close, reopen } = await reopened(0, 700, "19.53");
  await cancel(water.lineNo);
  await close(tabId);
  await reopen();
  expect(
    venue.db.all(sql`select unit_price_gross as charged, list_unit_price_gross as menu
      from working_order_lines where id = ${water.id}`),
  ).toEqual([{ charged: 0, menu: 200 }]);
});

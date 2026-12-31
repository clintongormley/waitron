import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentEntries } from "@waitron/adjustments";
import {
  billDiscounts,
  floorZones,
  kitchenCourses,
  lineServiceCancellations,
  printJobs,
  products,
  readVenueClock,
  reopeningTakeOffs,
  taxpayer,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { addSetMenuDishes, createExtraList, menuItems, writeProductModifiers } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import type { BillReopening } from "./reopened-bill-read.js";
import type { TakenOffDish } from "./reopening-take-offs.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import {
  fiscalRecordCount,
  inTx,
  seatedWith,
  send,
  statusOf,
  strandedPending,
  withSimplifiedInvoiceLimit,
  type Answer,
} from "./testing/bill-venue.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { chooseFullInvoice, madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import { setRoutingCell } from "@waitron/venue-service";
import { fireLines } from "./working-order-kitchen-fire.js";
import { handOverOrder } from "./working-order-counter.js";
import { placedIssuedBill, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { CUSTOMER_TAX_ID } from "./testing/full-invoice-give-back.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  finishTable,
  lastSaleRowid,
  payInCash,
  printed,
  reopenInPlace,
  revisionOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TradingAdmission } from "./trading-admission.js";
import { insertTabRound, priceTabRound } from "./working-order-open.js";
import "./errors.js";

const WINE = "Red wine bottle";
let venue: OrderVenue;
/** Croquettes' extras list, offering Small beer at 1.50. */
let extraListId: string;
let beerId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(venue, async (tx) => {
      const offered = async (name: string) =>
        (
          await tx
            .select()
            .from(menuItems)
            .where(eq(menuItems.id, venue.offerFor(name)))
        )[0]!;
      beerId = (await offered("Small beer")).productId!;
      const extras = await createExtraList(
        tx,
        {
          name: "Drinks",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [{ productId: beerId, maxQuantity: 1, preselected: false, price: "1.50" }],
        },
        venue.cfg.locale,
      );
      extraListId = extras.id;
      const croquettes = await offered("Croquettes");
      await writeProductModifiers(tx, croquettes.productId!, [{ kind: "extras", id: extras.id }]);
      // Octopus and Torte together are the set menu, at 25.00 for their 38.00.
      const octopus = await offered("Octopus");
      const torte = await offered(TORTE);
      const copy = await setMenuOnFullMenu(
        tx,
        octopus.menuId,
        octopus.productId!,
        "Daily menu",
        "25.00",
      );
      const [sweet] = await tx
        .insert(kitchenCourses)
        .values({ name: "Sweet", displayOrder: 5 })
        .returning({ id: kitchenCourses.id });
      await tx
        .update(products)
        .set({ courseId: sweet!.id })
        .where(eq(products.id, torte.productId!));
      await addSetMenuDishes(tx, copy.menuId, [
        { productId: torte.productId!, excludedVariantIds: [] },
      ]);
      await priceSetMenuDish(tx, { ...copy, fullMenuId: octopus.menuId }, { aLaCarte: 2000 });
      await publishWorkingMenu(tx, octopus.menuId);
    });
  },
});

const steps = settledBillSteps(() => venue);
const ok = (answer: Answer) => {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
};
const inVenue = <T>(run: Parameters<typeof inTx<T>>[1]) => inTx(venue, run);
const get = async (path: string) => ok(await send(venue.app, venue.cookie, "GET", path));
const till = (method: string, path: string, body: unknown) =>
  send(venue.app, venue.supervisorTill, method, path, body as never);

type Bill = { partyId: string; tabId: string };
const reopening = async (billId: string) =>
  (await get(`/api/working-orders/${billId}/reopening`)) as unknown as Extract<
    BillReopening,
    { reopened: true }
  >;
const takenOff = async (billId: string) => (await reopening(billId)).bill.takenOff ?? [];

/** Everything a put-back restores, and the bill's flags. */
const everything = (billId: string) =>
  inVenue(async (tx) => {
    const ours = sql`(select id from working_order_lines where working_order_id = ${billId})`;
    const lines = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo);
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const flags = { ...bill!, revision: 0 };
    return {
      flags,
      lines,
      cancelled: await tx
        .select()
        .from(lineServiceCancellations)
        .where(sql`line_id in ${ours}`)
        .orderBy(lineServiceCancellations.lineId),
      tickets: await tx
        .select()
        .from(ticketItems)
        .where(sql`working_order_line_id in ${ours}`)
        .orderBy(ticketItems.id),
      discounts: await tx
        .select()
        .from(billDiscounts)
        .where(sql`line_id in ${ours} or working_order_id = ${billId}`)
        .orderBy(billDiscounts.id),
    };
  });

async function addCroquettesWithBeer({ partyId, tabId }: Bill, quantity = "1") {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await inVenue((tx) => readBillEditState(tx, tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, partyId),
      groups: [
        {
          lines: [
            {
              menuItemId: venue.offerFor("Croquettes"),
              quantity,
              extras: [{ listId: extraListId, picks: [{ productId: beerId, quantity: 1 }] }],
            },
          ],
          release: "fire",
        },
      ],
    }),
  );
}

/** Saves a dish on the bill without sending it to the kitchen. */
const addWaiting = ({ tabId }: Bill, name: string) =>
  inVenue(async (tx) => {
    const line = { menuItemId: venue.offerFor(name), quantity: "1" };
    const round = await priceTabRound(tx, venue.cfg, tabId, [line]);
    await insertTabRound(tx, venue.cfg, round, round.rows);
  });

/** Seats a table, does `before` to its bill, serves and pays it all by card. */
async function paid(names: string[], before?: (bill: Bill) => Promise<unknown>, served = true) {
  const bill = await seatedWith(venue, ...names);
  await before?.(bill);
  // A set menu's own row is stored served, and marking it again is refused.
  const dishes = (await dishesOf(venue, bill.tabId)).map(({ name }) => name);
  if (served) ok(await serve(venue, bill, bill.tabId, ...dishes.filter((n) => n !== "Daily menu")));
  const cardId = await steps.pay(bill.tabId, "card", await totalOfPayable(bill));
  expect(await statusOf(venue, bill.tabId)).toBe("settled");
  return { ...bill, cardId };
}

const totalOfPayable = async ({ partyId, tabId }: Bill) =>
  (
    (await get(`/api/parties/${partyId}/bills`)) as unknown as {
      workingOrderId: string;
      total: string;
    }[]
  ).find(({ workingOrderId }) => workingOrderId === tabId)!.total;

function unservedWithoutStation(billId: string) {
  seedUnserved(venue, billId);
  venue.db.run(sql`delete from ticket_items where working_order_line_id in
    (select id from working_order_lines where working_order_id = ${billId})`);
}

async function reopened(
  names: string[],
  { before, finished = true, served }: How = {},
): Promise<Awaited<ReturnType<typeof paid>>> {
  const bill = await paid(names, before, served);
  if (finished) await finishTable(venue, bill);
  if (served === undefined) unservedWithoutStation(bill.tabId);
  ok(await reopenInPlace(venue, bill.tabId));
  return bill;
}
interface How {
  before?: (bill: Bill) => Promise<unknown>;
  finished?: boolean;
  served?: boolean;
}

const lineOf = async (billId: string, name: string, index = 0) =>
  (await dishesOf(venue, billId)).filter((row) => row.name === name)[index]!;

const takeOffLine = async (billId: string, lineNo: number, more: object = {}) =>
  cancelItemHttp(venue.db, venue.app, venue.supervisorTill, billId, lineNo, undefined, {
    reasonId: await inVenue((tx) => reasonIdOf(tx, CANCEL_REASON)),
    ...more,
  });

async function takeOff(billId: string, name: string, index = 0) {
  ok(await takeOffLine(billId, (await lineOf(billId, name, index)).lineNo));
}

const seenNow = async (billId: string) => ({
  submissionId: randomUUID() as string,
  expectedRevision: await billRevisionOf(venue, billId),
  expectedEdit: await inVenue((tx) => readBillEditState(tx, billId)),
});

const putBackPath = (billId: string, recordId: string) =>
  `/api/working-orders/${billId}/take-offs/${recordId}/put-back`;

async function putBack(billId: string, recordId: string, more: object = {}) {
  return send(venue.app, venue.cookie, "POST", putBackPath(billId, recordId), {
    ...(await seenNow(billId)),
    ...more,
  });
}

async function putBackAll(billId: string) {
  for (let left = (await takenOff(billId)).length; left > 0; left--) {
    const entry = (await takenOff(billId)).filter(({ canPutBack }) => canPutBack).at(-1);
    ok(await putBack(billId, entry!.recordId));
  }
  expect(await takenOff(billId)).toEqual([]);
}

const salesCount = () => venue.db.get<{ n: number }>(sql`select count(*) as n from sales`)!.n;

async function closeUnchanged(billId: string) {
  return till("POST", `/api/working-orders/${billId}/close-reopened`, {
    how: "unchanged",
    expectedRevision: await billRevisionOf(venue, billId),
  });
}

const comp = (name: string) => async (bill: Bill) =>
  ok(
    await till("POST", `/api/working-orders/${bill.tabId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, bill.tabId),
      expectedEdit: await inVenue((tx) => readBillEditState(tx, bill.tabId)),
      lineId: (await lineOf(bill.tabId, name)).id,
      reasonId: await inVenue((tx) => reasonIdOf(tx, REASONS.house)),
      action: "comp",
      note: null,
    }),
  );

const tenPercent = async ({ tabId }: Bill) => {
  const reasonId = await inVenue((tx) => reasonIdOf(tx, REASONS.complaint));
  await holdTenPercent(venue, reasonId, tabId);
};

describe("a dish taken off a reopened bill and put back", () => {
  const cases: [string, string[], string, How][] = [
    ["a plain dish", [WINE, "Croquettes"], WINE, {}],
    ["one with a paid extra", [WINE], "Croquettes", { before: addCroquettesWithBeer }],
    ["one given free", [WINE, "Croquettes"], "Croquettes", { before: comp("Croquettes") }],
    [
      "one with its own discount",
      [WINE, "Croquettes"],
      WINE,
      { before: ({ tabId }) => steps.discountDish(tabId, WINE, "4.00") },
    ],
    ["one under a bill percentage", [WINE, "Croquettes"], WINE, { before: tenPercent }],
    ["one in a set menu", ["Octopus", TORTE, WINE], TORTE, {}],
    [
      "one its own discount keeps out of a set menu",
      ["Octopus", TORTE],
      "Octopus",
      { before: ({ tabId }) => steps.discountDish(tabId, "Octopus", "1.00") },
    ],
    [
      "one its own discount keeps out of a set menu another dish is in",
      ["Octopus", "Octopus", TORTE],
      "Octopus",
      { before: ({ tabId }) => steps.discountDish(tabId, "Octopus", "1.00") },
    ],
    ["one of two equal dishes", ["Croquettes", "Croquettes"], "Croquettes", {}],
  ];

  it.each([false, true])(
    "puts a Counter kitchen dish back only after handover (collected %s)",
    async (collected) => {
      const id = await placedIssuedBill(venue, TORTE, "Small beer");
      await payInCash(venue, id, "21.00");
      if (collected) await inVenue((tx) => handOverOrder(tx, venue.cfg, id));
      ok(await reopenInPlace(venue, id));
      await takeOff(id, TORTE);
      const [dish] = await takenOff(id);
      expect(dish).toMatchObject({ kind: "dish", canPutBack: collected });
      const answer = await putBack(id, dish!.recordId);
      if (!collected) {
        expect(answer).toMatchObject({ status: 409, json: { code: "working_order.out_of_date" } });
        return;
      }
      ok(answer);
      expect(await takenOff(id)).toEqual([]);
      ok(await closeUnchanged(id));
    },
  );

  it("shows a dish taken off a reopened Counter order and restores its paid total", async () => {
    await inVenue((tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "product", productId: beerId }, zoneId: venue.counterZone },
        { kind: "no_preparation" },
      ),
    );
    const id = await placedIssuedBill(venue, "Small beer", "Small beer");
    await payInCash(venue, id, "6.00");
    ok(await reopenInPlace(venue, id));
    const { lineNo } = await lineOf(id, "Small beer");
    const reasonId = await inVenue((tx) => reasonIdOf(tx, CANCEL_REASON));
    const refused = await cancelItemHttp(venue.db, venue.app, venue.cookie, id, lineNo, undefined, {
      reasonId,
    });
    expect(refused).toMatchObject({ status: 403, json: { code: "adjustment.approval_required" } });
    await takeOff(id, "Small beer");
    expect((await reopening(id)).bill).toMatchObject({
      partyId: null,
      total: "3.00",
      overpaid: "3.00",
      takenOff: [{ kind: "dish", canPutBack: true }],
    });
    await putBackAll(id);
    expect((await reopening(id)).bill).toMatchObject({ total: "6.00", outstanding: "0.00" });
    ok(await closeUnchanged(id));
  });

  it.each(cases)("restores %s exactly, and the bill closes filing nothing", async (...row) => {
    const [, names, name, how] = row;
    const { tabId } = await reopened(names, how);
    const before = await everything(tabId);
    const jobs = await inVenue((tx) => tx.$count(printJobs));
    const filed = [salesCount(), fiscalRecordCount(venue)];
    await takeOff(tabId, name);
    expect(await everything(tabId)).not.toEqual(before);
    // A free dish charges nothing either way, so its bill could close without it.
    if (how.before === undefined || name !== "Croquettes" || names.length === 1)
      expect(await closeUnchanged(tabId)).not.toMatchObject({ status: 200 });
    const jobsOff = await inVenue((tx) => tx.$count(printJobs));
    expect(await takenOff(tabId)).toMatchObject([{ kind: "dish", canPutBack: true }]);

    await putBackAll(tabId);

    expect(await everything(tabId)).toEqual(before);
    expect(await inVenue((tx) => tx.$count(printJobs))).toBe(jobsOff);
    expect(jobsOff).toBeGreaterThanOrEqual(jobs);
    ok(await closeUnchanged(tabId));
    expect(await statusOf(venue, tabId)).toBe("settled");
    expect([salesCount(), fiscalRecordCount(venue)]).toEqual(filed);
  });

  it("restores the discount given to it since the bill was reopened", async () => {
    const { tabId } = await reopened([WINE, "Croquettes"]);
    ok(await steps.discountDish(tabId, WINE, "4.00"));
    const before = await everything(tabId);
    expect(before.discounts).toHaveLength(1);
    await takeOff(tabId, WINE);
    expect((await everything(tabId)).discounts).toEqual([]);
    await putBackAll(tabId);
    expect(await everything(tabId)).toEqual(before);
  });

  it("restores every dish of a set menu, the last taken off first", async () => {
    const { tabId } = await reopened(["Octopus", TORTE]);
    const before = await everything(tabId);
    expect(before.lines.map(({ setMenuRole }) => setMenuRole)).toContain("set_menu");
    await takeOff(tabId, TORTE);
    await takeOff(tabId, "Octopus");
    expect((await takenOff(tabId)).map(({ canPutBack }) => canPutBack)).toEqual([false, true]);
    await putBackAll(tabId);
    expect(await everything(tabId)).toEqual(before);
    ok(await closeUnchanged(tabId));
  });

  it("does not put a dish back in a set menu whose other dish was discounted since", async () => {
    const { tabId } = await reopened(["Octopus", TORTE]);
    await takeOff(tabId, TORTE);
    expect(await takenOff(tabId)).toMatchObject([{ canPutBack: true }]);
    ok(await steps.discountDish(tabId, "Octopus", "1.00"));
    const [entry] = await takenOff(tabId);
    expect(entry).toMatchObject({ canPutBack: false });
    expect(await putBack(tabId, entry!.recordId)).toMatchObject({
      status: 409,
      json: { code: "working_order.out_of_date" },
    });
  });

  it("keeps a dish added since, on the line number the set menu's row had", async () => {
    const bill = await reopened(["Octopus", TORTE], { finished: false });
    const { lines } = await everything(bill.tabId);
    await takeOff(bill.tabId, TORTE);
    await addCroquettesWithBeer(bill);
    const added = (await dishesOf(venue, bill.tabId)).filter(
      ({ id }) => !lines.some((line) => line.id === id),
    );
    expect(lines.map(({ lineNo }) => lineNo)).toContain(added[0]!.lineNo);
    await putBackAll(bill.tabId);
    const now = await everything(bill.tabId);
    const unnumbered = (rows: typeof lines) =>
      rows.map((row) => ({ ...row, lineNo: 0 })).sort((a, b) => a.id.localeCompare(b.id));
    expect(unnumbered(now.lines.filter(({ id }) => lines.some((line) => line.id === id)))).toEqual(
      unnumbered(lines),
    );
    expect((await dishesOf(venue, bill.tabId)).filter(({ id }) => id === added[0]!.id)).toEqual([
      added[0],
    ]);
  });

  it("makes a set menu with a dish added since, once nothing is off any more", async () => {
    const bill = await reopened(["Octopus", WINE, "Croquettes"], { finished: false });
    await takeOff(bill.tabId, "Octopus");
    await takeOff(bill.tabId, "Croquettes");
    await addWaiting(bill, TORTE);
    const [octopus, croquettes] = await takenOff(bill.tabId);
    ok(await putBack(bill.tabId, octopus!.recordId));
    // Still in no set menu, so the Croquettes go back exactly.
    expect(await totalOfPayable(bill)).toBe("68.00");
    ok(await putBack(bill.tabId, croquettes!.recordId));
    // Octopus and Torte at 25.00 for their 38.00.
    expect(await totalOfPayable(bill)).toBe("65.00");
  });

  it("restores several portions taken off together as one entry", async () => {
    const { tabId } = await reopened([WINE], {
      before: (bill) => addCroquettesWithBeer(bill, "3"),
    });
    const before = await everything(tabId);
    const portions = (await dishesOf(venue, tabId)).filter(({ name }) => name === "Croquettes");
    expect(portions).toHaveLength(3);
    const lineIds = portions.map(({ id }) => id);
    ok(await takeOffLine(tabId, portions[0]!.lineNo, { lineIds, quantity: "2" }));
    const [entry] = (await takenOff(tabId)) as TakenOffDish[];
    expect(entry).toMatchObject({
      lineIds: lineIds.slice(1),
      quantity: "2.000",
      amount: "23.00",
      extras: [{ name: "Small beer", quantity: "2.000", perDish: 1 }],
    });
    await putBackAll(tabId);
    expect(await everything(tabId)).toEqual(before);
  });

  it("restores two dishes in either order, whatever else was discounted since", async () => {
    const { tabId } = await reopened([WINE, "Croquettes", "Small beer"]);
    const before = await everything(tabId);
    await takeOff(tabId, WINE);
    await takeOff(tabId, "Croquettes");
    ok(await steps.discountDish(tabId, "Small beer", "1.00"));
    const [wine, croquettes] = await takenOff(tabId);
    ok(await putBack(tabId, wine!.recordId));
    ok(await putBack(tabId, croquettes!.recordId));
    expect((await everything(tabId)).lines).toEqual(before.lines);
  });

  it("can be taken off again, and is then listed once", async () => {
    const { tabId } = await reopened([WINE, "Croquettes"]);
    const before = await everything(tabId);
    await takeOff(tabId, WINE);
    await putBackAll(tabId);
    await takeOff(tabId, WINE);
    expect(await takenOff(tabId)).toHaveLength(1);
    await putBackAll(tabId);
    expect(await everything(tabId)).toEqual(before);
  });
});

describe("a printed bill reopened at its table before it was paid", () => {
  const close = async (billId: string, how: "print" | "unchanged") =>
    till("POST", `/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: await billRevisionOf(venue, billId),
    });
  const printedAndReopened = async () => {
    const bill = await printed(venue, await seatedWith(venue, WINE, "Croquettes"));
    unservedWithoutStation(bill.tabId);
    ok(await reopenInPlace(venue, bill.tabId));
    return bill;
  };

  it("lists the dish taken off, and Close files one correction for it", async () => {
    const { tabId } = await printedAndReopened();
    const before = fiscalRecordCount(venue);
    await takeOff(tabId, "Croquettes");
    expect(await takenOff(tabId)).toMatchObject([{ name: "Croquettes" }]);

    ok(await close(tabId, "print"));

    expect(fiscalRecordCount(venue)).toBe(before + 1);
    expect(await statusOf(venue, tabId)).toBe("placed");
  });

  it("is unchanged once the dish is put back, and Close files nothing", async () => {
    const { tabId } = await printedAndReopened();
    const before = fiscalRecordCount(venue);
    await takeOff(tabId, "Croquettes");
    await putBackAll(tabId);

    ok(await close(tabId, "unchanged"));

    expect(fiscalRecordCount(venue)).toBe(before);
    expect(await statusOf(venue, tabId)).toBe("placed");
  });
});

describe("the list of what was taken off", () => {
  it("is the same on the bill's own screen and at its table, and absent with nothing in it", async () => {
    const { tabId, partyId } = await reopened([WINE], {
      finished: false,
      before: addCroquettesWithBeer,
    });
    const atTable = async () =>
      (
        (await get(`/api/parties/${partyId}/bills`)) as unknown as {
          workingOrderId: string;
          takenOff?: unknown;
        }[]
      ).find(({ workingOrderId }) => workingOrderId === tabId)!;
    expect(await atTable()).not.toHaveProperty("takenOff");
    const dish = await lineOf(tabId, "Croquettes");
    await takeOff(tabId, "Croquettes");

    const expected = [
      {
        recordId: expect.any(String),
        kind: "dish",
        amount: "11.50",
        reasonName: CANCEL_REASON.name,
        canPutBack: true,
        lineIds: [dish.id],
        lineNo: dish.lineNo,
        name: "Croquettes",
        quantity: "1.000",
        unitPrecision: 0,
        extras: [{ lineId: expect.any(String), name: "Small beer", quantity: "1.000", perDish: 1 }],
      },
    ];
    expect(await takenOff(tabId)).toEqual(expected);
    expect((await atTable()).takenOff).toEqual(expected);
    expect((await reopening(tabId)).dishes.find(({ lineId }) => lineId === dish.id)).toMatchObject({
      cancelledQuantity: "1.000",
      netAmount: "0.00",
    });
  });

  it("leaves out a dish added since the bill was reopened", async () => {
    const bill = await reopened([WINE], { finished: false });
    await addCroquettesWithBeer(bill);
    await takeOff(bill.tabId, "Croquettes");
    expect(await takenOff(bill.tabId)).toEqual([]);
    expect(await inVenue((tx) => tx.$count(reopeningTakeOffs))).toBe(
      await inVenue((tx) =>
        tx.$count(
          reopeningTakeOffs,
          sql`reopening_id not in (select id from bill_reopenings where working_order_id = ${bill.tabId})`,
        ),
      ),
    );
  });

  it("starts empty when the bill is reopened again", async () => {
    const { tabId, cardId } = await reopened([WINE, "Croquettes"]);
    await takeOff(tabId, WINE);
    const [entry] = await takenOff(tabId);
    ok(await steps.refund(tabId, cardId, "30.00", { overpaid: true }));
    if ((await statusOf(venue, tabId)) === "open") await steps.closeReopenedByPrint(tabId);
    ok(await reopenInPlace(venue, tabId));
    expect(await takenOff(tabId)).toEqual([]);
    expect(await putBack(tabId, entry!.recordId)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "recordId" } },
    });
  });

  it("allows no new removal after serving and no put-back of unserved kitchen work", async () => {
    const ticketed = (billId: string) =>
      inVenue((tx) =>
        tx.$count(
          ticketItems,
          sql`working_order_line_id in (select id from working_order_lines where working_order_id = ${billId})`,
        ),
      );
    for (const served of [false, true]) {
      const { tabId } = await reopened([WINE, "Croquettes"], { finished: false, served });
      expect(await ticketed(tabId)).toBeGreaterThan(0);
      if (served) {
        const before = await everything(tabId);
        expect(await takeOffLine(tabId, (await lineOf(tabId, "Croquettes")).lineNo)).toMatchObject({
          status: 409,
          json: { code: "ticket.already_served" },
        });
        expect(await everything(tabId)).toEqual(before);
        expect(await takenOff(tabId)).toEqual([]);
        continue;
      }
      await takeOff(tabId, "Croquettes");
      const [entry] = await takenOff(tabId);
      expect(entry).toMatchObject({ canPutBack: false });
      const answer = await putBack(tabId, entry!.recordId);
      expect(answer).toMatchObject({
        status: 409,
        json: { code: "working_order.out_of_date" },
      });
    }
  });
});

describe("a put-back and those who work with the bill", () => {
  it("counts as work by whoever pressed ×", async () => {
    const { tabId } = await reopened([WINE, "Croquettes"]);
    await takeOff(tabId, WINE);
    const [entry] = await takenOff(tabId);
    const attendance = vi.fn(async () => {});
    ok(
      await send(
        venue.appWith({ attendance }),
        venue.cookie,
        "POST",
        putBackPath(tabId, entry!.recordId),
        await seenNow(tabId),
      ),
    );
    const revision = await billRevisionOf(venue, tabId);
    expect(attendance).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        source: "order",
        key: `${tabId}:${revision}:adjustment`,
        personId: venue.operatorId,
      }),
    );
  });

  it("sends the kitchen a dish waiting for payment once the bill owes nothing, and nothing else", async () => {
    const zone = eq(floorZones.id, venue.zoneId);
    const payFirst = (tablePayFirst: boolean) =>
      inVenue((tx) => tx.update(floorZones).set({ tablePayFirst }).where(zone));
    onTestFinished(async () => void (await payFirst(false)));
    const bill = await reopened([WINE, "Croquettes"], {
      finished: false,
      before: async ({ tabId }) => ok(await steps.billDiscount(tabId, "3.00")),
    });
    const { tabId } = bill;
    await payFirst(true);
    const tickets = async () =>
      (await everything(tabId)).tickets.map(({ workingOrderLineId }) => workingOrderLineId);
    const { discounts } = await everything(tabId);
    ok(
      await till(
        "DELETE",
        `/api/working-orders/${tabId}/discounts/${discounts[0]!.id}`,
        await seenNow(tabId),
      ),
    );
    await takeOff(tabId, "Croquettes");
    await addWaiting(bill, "Croquettes");
    const waiting = await lineOf(tabId, "Croquettes", 1);
    const before = await tickets();
    expect(before).not.toContain(waiting.id);

    const [discount] = await takenOff(tabId);
    expect(discount).toMatchObject({ kind: "discount" });
    ok(await putBack(tabId, discount!.recordId));

    expect(await tickets()).toEqual(expect.arrayContaining([...before, waiting.id]));
    expect(await tickets()).toHaveLength(before.length + 1);
  });
});

describe("a put-back in the reports", () => {
  async function cancels(billId: string) {
    return inVenue(async (tx) => {
      const { timeZone, dayCutover } = await readVenueClock(tx);
      const day = (days: number) =>
        new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const page = await listAdjustmentEntries(tx, {
        fromBusinessDay: day(-1),
        toBusinessDay: day(1),
        from: day(-1),
        to: day(1),
        timeZone,
        dayCutover,
        cutoverChanges: [],
        limit: 100,
      } as never);
      return page.entries
        .filter((entry) => entry.workingOrderId === billId)
        .map(({ action, reduction, approvedBy }) => [action, reduction, approvedBy !== null]);
    });
  }

  it("takes the cancel out, and leaves it with its approver when the dish stays off", async () => {
    const { tabId } = await reopened([WINE, "Croquettes"]);
    const approver = { personId: venue.adminId, pin: "1234" };
    ok(await takeOffLine(tabId, (await lineOf(tabId, WINE)).lineNo, { approver }));
    const off = await cancels(tabId);
    expect(off).toEqual([["cancel", "30.00", expect.any(Boolean)]]);
    const records = () =>
      venue.db.get<{ n: number }>(
        sql`select count(*) as n from adjustments where working_order_id = ${tabId}`,
      )!.n;
    const before = records();

    await putBackAll(tabId);

    expect(await cancels(tabId)).toEqual([]);
    expect(records()).toBe(before + 1);
    await takeOff(tabId, WINE);
    expect(await cancels(tabId)).toHaveLength(1);
  });

  it("no longer counts a free dish as removed, so cancelling it with its charge kept does not either", async () => {
    const { tabId } = await reopened([WINE, "Croquettes"], {
      finished: false,
      before: comp("Croquettes"),
    });
    const { removedLine } = await import("@waitron/db");
    const { id, lineNo } = await lineOf(tabId, "Croquettes");
    const removed = () =>
      venue.db.get<{ gone: number }>(sql`select ${removedLine(sql`${id}`)} as gone`)!.gone;
    await takeOff(tabId, "Croquettes");
    expect(removed()).toBe(1);
    await putBackAll(tabId);
    expect(removed()).toBe(0);
    const restored = await lineOf(tabId, "Croquettes");
    await inVenue((tx) => fireLines(tx, venue.cfg, tabId, [restored]));
    ok(await takeOffLine(tabId, lineNo, { outcome: "keep_charge", preparationStarted: true }));
    ok(await closeUnchanged(tabId));
    const free = (await everything(tabId)).lines.find((line) => line.id === id);
    expect(free).toMatchObject({ lineTotal: 0 });
    expect(removed()).toBe(0);
  });
});

describe("a put-back is refused", () => {
  const wineOff = async (how?: How) => {
    const bill = await reopened([WINE, "Croquettes"], how);
    await takeOff(bill.tabId, WINE);
    const [entry] = await takenOff(bill.tabId);
    return { ...bill, recordId: entry!.recordId };
  };

  async function expectRefused(
    bill: { tabId: string; recordId: string },
    more: object,
    code: string,
  ) {
    const before = await everything(bill.tabId);
    const revision = await billRevisionOf(venue, bill.tabId);
    expect(await putBack(bill.tabId, bill.recordId, more)).toMatchObject({ json: { code } });
    expect(await everything(bill.tabId)).toEqual(before);
    expect(await billRevisionOf(venue, bill.tabId)).toBe(revision);
  }

  it("while a card refund waits, and not once it has failed", async () => {
    const bill = await wineOff();
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
    ok(await steps.refund(bill.tabId, bill.cardId, "30.00", { overpaid: true }));
    await expectRefused(bill, {}, "bill.refund_in_progress");
    venue.db.run(sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()}
      where state = 'pending'`);
    ok(await putBack(bill.tabId, bill.recordId));
  });

  it("for a receipt's discount while a card refund waits, then allows removal after the refund", async () => {
    const bill = await reopened([WINE, "Croquettes"], {
      before: ({ tabId }) => steps.discountDish(tabId, WINE, "4.00"),
    });
    const removeOwn = async () =>
      till(
        "DELETE",
        `/api/working-orders/${bill.tabId}/discounts/${discountId}`,
        await seenNow(bill.tabId),
      );
    const discountId = (await everything(bill.tabId)).discounts[0]!.id;
    ok(await removeOwn());
    await takeOff(bill.tabId, "Croquettes");
    const [entry] = await takenOff(bill.tabId);
    const off = { ...bill, recordId: entry!.recordId };
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
    ok(await steps.refund(bill.tabId, bill.cardId, "2.00", { overpaid: true }));
    await expectRefused(off, {}, "bill.refund_in_progress");
    venue.db.run(sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()}
      where state = 'pending'`);
    ok(await putBack(bill.tabId, off.recordId));
    expect((await reopening(bill.tabId)).removable).toEqual([discountId]);

    ok(await steps.refund(bill.tabId, bill.cardId, "2.00", { overpaid: true }));

    expect((await reopening(bill.tabId)).removable).toEqual([discountId]);
    ok(await removeOwn());
    expect((await reopening(bill.tabId)).removable).toEqual([]);
  });

  it("while a card payment waits", async () => {
    const bill = await wineOff({ finished: false });
    await strandedPending(venue, bill.tabId, 100);
    await expectRefused(bill, {}, "order.payment_in_flight");
  });

  it("once money went back on a collected Counter order", async () => {
    const tabId = await placedIssuedBill(venue, TORTE, "Small beer");
    const cardId = await steps.pay(tabId, "card", "21.00");
    await inVenue((tx) => handOverOrder(tx, venue.cfg, tabId));
    ok(await reopenInPlace(venue, tabId));
    await takeOff(tabId, TORTE);
    const [dish] = await takenOff(tabId);
    expect(dish!.canPutBack).toBe(true);
    ok(await steps.refund(tabId, cardId, "1.00", { overpaid: true }));
    expect(await takenOff(tabId)).toMatchObject([{ canPutBack: false }]);
    await expectRefused({ tabId, recordId: dish!.recordId }, {}, "working_order.out_of_date");
  });

  it("once money went back and the table has finished, but not at its table", async () => {
    for (const finished of [true, false]) {
      const bill = await wineOff({ finished });
      ok(await steps.refund(bill.tabId, bill.cardId, "10.00", { overpaid: true }));
      expect(await takenOff(bill.tabId)).toMatchObject([{ canPutBack: !finished }]);
      if (finished) await expectRefused(bill, {}, "working_order.out_of_date");
      else ok(await putBack(bill.tabId, bill.recordId));
    }
  });

  it("once it was kept as a tip and the table has finished, but not at its table", async () => {
    for (const finished of [true, false]) {
      const bill = await wineOff({ finished });
      ok(
        await till("POST", `/api/working-orders/${bill.tabId}/overpaid/keep-as-tip`, {
          submissionId: randomUUID(),
          overpaid: "30.00",
        }),
      );
      expect(await statusOf(venue, bill.tabId)).toBe("open");
      expect(await takenOff(bill.tabId)).toMatchObject([{ canPutBack: !finished }]);
      if (finished) await expectRefused(bill, {}, "working_order.out_of_date");
      else ok(await putBack(bill.tabId, bill.recordId));
    }
  });

  it("while the box may write no money", async () => {
    const bill = await wineOff();
    const { app } = venue;
    const admission = new TradingAdmission();
    admission.requireRestart();
    venue.app = venue.appWith({ admission });
    try {
      const seen = await seenNow(bill.tabId);
      expect(
        await send(venue.app, venue.cookie, "POST", putBackPath(bill.tabId, bill.recordId), seen),
      ).toMatchObject({ json: { code: "venue.time_zone_not_ready" } });
    } finally {
      venue.app = app;
    }
    ok(await putBack(bill.tabId, bill.recordId));
  });

  it("read from an older bill, or for a record that is not in the list", async () => {
    const bill = await wineOff();
    const expectedRevision = (await billRevisionOf(venue, bill.tabId)) - 1;
    await expectRefused(bill, { expectedRevision }, "working_order.out_of_date");
    const other = { ...bill, recordId: randomUUID() as string };
    await expectRefused(other, {}, "management.request_invalid");
    await expectRefused(other, { expectedRevision }, "working_order.out_of_date");
    await expectRefused(bill, { expectedEdit: null }, "management.request_invalid");
  });

  it("while someone else is changing the bill", async () => {
    const bill = await wineOff();
    venue.db.run(sql`update working_orders set editor_id = ${venue.adminId},
      editor_version = editor_version + 1 where id = ${bill.tabId}`);
    await expectRefused(bill, {}, "draft.taken_over");
  });

  it("once the bill has closed", async () => {
    const bill = await wineOff();
    const seen = await seenNow(bill.tabId);
    ok(await steps.refund(bill.tabId, bill.cardId, "30.00", { overpaid: true }));
    if ((await statusOf(venue, bill.tabId)) === "open")
      await steps.closeReopenedByPrint(bill.tabId);
    await expectRefused(bill, seen, "tab.not_open");
  });

  it("changes the bill once when sent twice, and answers the same", async () => {
    const bill = await wineOff();
    const seen = await seenNow(bill.tabId);
    const first = ok(await putBack(bill.tabId, bill.recordId, seen));
    const after = await everything(bill.tabId);
    expect(first).toEqual({
      revision: seen.expectedRevision + 1,
      party: { id: bill.partyId, revision: revisionOf(venue, bill.partyId) },
    });
    expect(ok(await putBack(bill.tabId, bill.recordId, seen))).toEqual(first);
    expect(await everything(bill.tabId)).toEqual(after);
    expect(await billRevisionOf(venue, bill.tabId)).toBe(first.revision);
    await expectRefused(bill, {}, "management.request_invalid");
  });

  it("once the bill would then pass the simplified invoice limit", async () => {
    const bill = await wineOff({ finished: false });
    await addCroquettesWithBeer(bill, "2");
    const press = (limit: string) =>
      withSimplifiedInvoiceLimit(venue, limit, async (app) =>
        send(app, venue.cookie, "POST", putBackPath(bill.tabId, bill.recordId), {
          ...(await seenNow(bill.tabId)),
        }),
      );
    const before = await everything(bill.tabId);
    expect(await press("62.99")).toMatchObject({
      json: { code: "sale.total_exceeds_simplified_limit" },
    });
    expect(await everything(bill.tabId)).toEqual(before);
    ok(await press("63.00"));
  });

  describe("past the simplified invoice limit", () => {
    /** The wine off a paid bill of 40.00 and 23.00 of new dishes on it, so 63.00 with the wine. */
    async function atLimit(
      how: How,
      work: (bill: Awaited<ReturnType<typeof wineOff>>) => Promise<void>,
    ) {
      await inVenue((tx) => tx.update(taxpayer).set({ taxpayerDomicile: "2 Main Street, Madrid" }));
      const bill = await wineOff({ finished: false, ...how });
      await addCroquettesWithBeer(bill, "2");
      const { app } = venue;
      await withSimplifiedInvoiceLimit(venue, "62.99", async (limited) => {
        venue.app = limited;
        try {
          await work(bill);
        } finally {
          venue.app = app;
        }
      });
    }

    async function filedByPaying({ tabId }: Bill, amount: string) {
      const earlier = lastSaleRowid(venue);
      await steps.pay(tabId, "card", amount);
      expect(await statusOf(venue, tabId)).toBe("settled");
      return venue.db
        .all<{ id: string; total: number; leaves: number | null; customer: string | null }>(
          sql`select id, total, restated_total as leaves, counterparty_tax_id as customer
            from sales where rowid > ${earlier} order by rowid`,
        )
        .map(({ id, ...sale }) => {
          const { kind, breakdown } = filedInvoiceOf(venue.db, id);
          return { kind, ...sale, vat: breakdown.map(({ rate, base }) => [rate, base]) };
        });
    }

    it.each([false, true])(
      "lets it back once another dish is off, a full invoice asked for: %s",
      async (asked) => {
        const vat = (base: string) => [["10.00", base]];
        await atLimit({}, async (bill) => {
          await expectRefused(bill, {}, "sale.total_exceeds_simplified_limit");
          if (asked) {
            await madeFullInvoiceOf(venue, bill.tabId);
            // Closing corrects the receipt first, so the limit still holds.
            await expectRefused(bill, {}, "sale.total_exceeds_simplified_limit");
          }
          await takeOff(bill.tabId, "Croquettes");
          ok(await putBack(bill.tabId, bill.recordId));
          expect(await totalOfPayable(bill)).toBe("53.00");
          const receipt = { customer: null, vat: vat("48.18") };
          expect(await filedByPaying(bill, "13.00")).toEqual([
            { ...receipt, kind: "R5", total: 1300, leaves: 5300 },
            ...(asked
              ? [
                  { kind: "F2", total: -5300, leaves: null, customer: null, vat: vat("-48.18") },
                  { ...receipt, kind: "F1", total: 5300, leaves: null, customer: CUSTOMER_TAX_ID },
                ]
              : []),
          ]);
        });
      },
    );

    it("does not hold a bill that was a full invoice already", async () => {
      const before = ({ tabId }: Bill) => chooseFullInvoice(venue, tabId);
      await atLimit({ before }, async (bill) => {
        ok(await putBack(bill.tabId, bill.recordId));
        expect(await totalOfPayable(bill)).toBe("63.00");
        expect(await filedByPaying(bill, "23.00")).toEqual([
          {
            kind: "R1",
            total: 2300,
            leaves: 6300,
            customer: CUSTOMER_TAX_ID,
            vat: [["10.00", "57.27"]],
          },
        ]);
      });
    });
  });
});

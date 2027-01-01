import { TORTE } from "./testing/venue-dessert.js";
import { createPartyBill } from "./parties.js";
import { guestBillBalance } from "./guest-table.js";
import { settleEmptyBill } from "./settle-empty-bill.js";
import { scanTable } from "./testing/guest-scan.js";
import { parseSetMenuWireLines } from "./set-menu-wire-lines.js";
import { recordBillSetMenuVersions } from "./set-menu-bill.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { addExtraList } from "./testing/working-order.test-support.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { addMember, requireMenuRoot, updateProduct } from "@waitron/menu";
import { createAdjustmentReason } from "@waitron/adjustments";
import { REASONS } from "./testing/adjustment-venue.js";
import { discountsHeldOn, holdDiscount } from "./testing/bill-discounts.js";
import { seedZone } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  addTabRound,
  setWorkingOrderLabel,
  updateHeldOrder,
} from "./testing/order-writer-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import {
  configureZone,
  createDepartment,
  menuPeriods,
  updateMenuPeriod,
  setRoutingCell,
} from "@waitron/venue-service";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  printJobs,
  captureError,
  diningTables,
  floorZones,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { setNeedsClearingInEveryDepartment } from "./testing/needs-clearing.js";
import { mergeBills, splitBill } from "./testing/bill-action-fixture.js";
import { VENUE_SERVICE } from "./modules.js";
import { moveBill, type MoveBillOptions, type MoveTarget } from "./testing/move-bill-fixture.js";
import { createCourse } from "./kitchen.js";
import { bumpGroupReady } from "./order-group-readiness.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { finishTable } from "./testing/party-close-fixture.js";
import { combineParties, moveGuests } from "./testing/table-action-fixture.js";
import { switchOff } from "./testing/live-table.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { saveDraftForTest, takeOverDraftForTest } from "./testing/draft-command-fixture.js";
import { readDrafts } from "./order-drafts.js";
import { listHeldOrders } from "./working-order-held-read.js";
import { createOpenOrder, parkOrder } from "./working-order-open.js";
import { markServed } from "./working-order-serving.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  BEER,
  OPERATOR,
  activeTablesOf,
  billRow,
  cashContribution,
  commandFor,
  counterOrder,
  departmentOf,
  inTx,
  linesOf,
  nameParty,
  order,
  orderForParty,
  partyAt,
  openingBillOfParty,
  partyRow,
  pay,
  paymentsOf,
  placeByHand,
  pricedInZone,
  revisionOf,
  seatWithNoAllergies as seat,
  setupPartyVenue,
  tableRow,
  zoneOf,
  type PartyVenue,
} from "./testing/party-venue.js";
import { createPrinter } from "@waitron/printing";
import { attachPrinterToStation } from "./station-printers.js";
import { detachPrinterFromStation } from "./testing/station-printers.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { printedLines } from "./testing/decode-ticket.js";
import { needingMoving, plannedZone } from "./testing/floor-today-venue.js";
import { writeMerge } from "./floor-today-merges.js";
import { nameToday } from "./floor-today-name.js";
import { numbersOf } from "./testing/bill-identities.js";
import "./errors.js";

// Move a bill to another party, a table or the counter. With `resetPerTest: false`, the venue
// is provisioned once, and each case seats its own tables.
let v: PartyVenue;
/** A counter zone whose orders are invoiced when placed. */
let ticketThenPayZone: string;
/** A second zone of dining tables. */
let terraceZone: string;
/** Beer at 3.50, offered in the counter zone only; everywhere else it sells at 3.00. */
let counterBeer: string;
/** The tables zone's own department. */
let diningRoomDepartment: string;

async function zoneNamed(
  tx: Transaction,
  name: string,
  serviceMode: "ticket_then_pay" | "table_tab",
): Promise<string> {
  const [zone] = [await seedZone(tx, { name })];
  return (
    await offerProducts(tx, {
      zone: { zoneId: zone!.id },
      orderStart: serviceMode === "table_tab" ? "table" : "counter",
    })
  ).zoneId;
}

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
    // The tables zone in a department of its own, so a menu priced for the counter's department
    // is not served at the tables.
    await inTx(v, async (tx) => {
      const department = await createDepartment(tx, {
        name: "Dining room",
      });
      await configureZone(tx, { zoneId: v.tables.zoneId, departmentId: department.id });
      await offerProducts(tx, { zone: "tables" });
      diningRoomDepartment = department.id;
    });
    ticketThenPayZone = await inTx(v, (tx) => zoneNamed(tx, "Invoice counter", "ticket_then_pay"));
    terraceZone = await inTx(v, (tx) => zoneNamed(tx, "Terrace", "table_tab"));
    counterBeer = await pricedInZone(v, v.counter.zoneId, BEER, "3.50");
    // water is handed over at the bar, so it is never sent to the kitchen.
    await inTx(v, (tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "product", productId: v.productId("Water") }, zoneId: null },
        { kind: "no_preparation" },
      ),
    );
  },
});

async function move(billId: string, to: MoveTarget, opts: Partial<MoveBillOptions> = {}) {
  const own = (await billRow(v, billId)).partyId;
  const target = "tableId" in to ? await partyAt(v, to.tableId) : null;
  const options: MoveBillOptions = {
    operatorId: OPERATOR,
    ...(own === null ? {} : { expectedPartyRevision: await revisionOf(v, own) }),
    ...(target === null || target === own
      ? {}
      : { otherPartyId: target, expectedOtherPartyRevision: await revisionOf(v, target) }),
    ...opts,
  };
  return inTx(v, (tx) => moveBill(tx, v.cfg, billId, to, options));
}

async function splitOff(partyId: string, billId: string, lineNos: number[]): Promise<string> {
  const command = await commandFor(v, partyId);
  const { billId: made } = await inTx(v, (tx) =>
    splitBill(
      tx,
      v.cfg,
      billId,
      lineNos.map((lineNo) => ({ lineNo })),
      command,
    ),
  );
  return made;
}

/** Every stored column of the bill's lines, in line order. */
async function lineRows(billId: string) {
  return inTx(v, (tx) =>
    tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
}

/** The kitchen's items for the bill's lines, in line order. */
async function ticketsOf(billId: string) {
  return inTx(v, (tx) =>
    tx
      .select({
        lineId: ticketItems.workingOrderLineId,
        state: ticketItems.state,
        firedAt: ticketItems.firedAt,
      })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
}

/** The parties, their tables, the tables' rows and each bill's row, lines, payments and zone. */
async function snapshot(partyIds: string[], billIds: string[], tableIds: string[] = []) {
  const read = [];
  for (const id of partyIds) {
    read.push({ party: await partyRow(v, id), tables: await activeTablesOf(v, id) });
  }
  const bills = [];
  for (const id of billIds) {
    bills.push({
      row: await billRow(v, id),
      lines: await lineRows(id),
      payments: await paymentsOf(v, id),
      zone: await zoneOf(v, id),
    });
  }
  const tables = [];
  for (const id of tableIds) tables.push(await tableRow(v, id));
  return { parties: read, bills, tables };
}

/** The id of the party's last group: where a bill of sent dishes arriving in it lands (Task 9). */
function lastGroupOf(partyId: string): string {
  const [row] = v.db.all<{ id: string }>(
    sql`select id from order_groups where party_id = ${partyId} order by position desc limit 1`,
  );
  return row!.id;
}

function noticesOn(billIds: string[]) {
  return v.db.all<{
    working_order_id: string;
    kind: string;
    line_name: string;
    moved_to: string | null;
  }>(
    sql`
      select working_order_id, kind, line_name, moved_to from kitchen_notices
      where working_order_id in (${sql.join(
        billIds.map((id) => sql`${id}`),
        sql`, `,
      )})
      order by rowid`,
  );
}

/** A new printer at every station the bill's sent work went to; answers its id. */
async function printerFor(billId: string): Promise<string> {
  const stations = v.db.all<{ stationId: string }>(sql`
    select distinct station_id as stationId from ticket_items where working_order_line_id in (select id from working_order_lines where working_order_id = ${billId})`);
  return inTx(v, async (tx) => {
    const { id } = await createPrinter(tx, {
      name: `P-${randomUUID().slice(0, 8)}`,
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    for (const { stationId } of stations)
      await attachPrinterToStation(tx, { stationId, printerId: id });
    return id;
  });
}

/** What each job enqueued for the printer prints, oldest first. */
function printedBy(printerId: string): string[][] {
  return v.db
    .all<{ payload: Uint8Array }>(
      sql`select payload from print_jobs where printer_id = ${printerId} order by rowid`,
    )
    .map((job) => printedLines(job.payload));
}

/** Sends each group as `placeGroups` does, in one transaction: dish names per group. */
async function orderGroups(
  partyId: string,
  groups: { names: string[]; release: "fire" | "hold" }[],
): Promise<void> {
  await inTx(v, (tx) =>
    placeGroups(tx, v.cfg, partyId, {
      groups: groups.map((group) => ({
        lines: group.names.map((name) => ({ menuItemId: v.item(name), quantity: "1" })),
        release: group.release,
      })),
      operatorId: OPERATOR,
    }),
  );
}

/** A counter order in the invoice-first zone, placed, so its invoice is already issued. */
async function placedCounterOrder(...names: string[]): Promise<string> {
  const id = randomUUID();
  const deps = { db: v.db, backend: v.backend, clock: v.clock };
  await parkOrder(deps, v.cfg, {
    id,
    zoneId: ticketThenPayZone,
    lines: names.map((name) => ({ menuItemId: v.item(name), quantity: "1" })),
    operatorId: OPERATOR,
  });
  await placeOrder({ ...deps, admission: testTradingAdmission() }, v.cfg, id, OPERATOR);
  return id;
}

function fiscalRecordCount(billId: string): number {
  const [row] = v.db.all<{ count: number }>(sql`
    select count(*) as count from verifactu_records r
    join sales s on s.id = r.sale_id
    where s.working_order_id = ${billId}`);
  return row!.count;
}

describe("move a bill to another party (after Split a table, or guests joining)", () => {
  it("keeps its id and its lines' prices, and lands as a separate bill when it has been paid towards", async () => {
    const table4 = await v.table("Table 4");
    const table7 = await v.table("Table 7");
    const anna = await seat(v, table4);
    const lewis = await seat(v, table7);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    const checkId = await splitOff(anna.partyId, anna.tabId, [2]);
    await cashContribution(v, checkId, "10.00"); // partly paid: stays separate
    const linesBefore = await linesOf(v, checkId);

    const result = await move(checkId, { tableId: table7 });

    expect(result).toEqual({ partyId: lewis.partyId, billId: checkId });
    const row = await billRow(v, checkId);
    expect(row.partyId).toBe(lewis.partyId);
    expect(row.status).toBe("open");
    expect(await linesOf(v, checkId)).toEqual(
      linesBefore.map((l) => ({ ...l, groupId: lastGroupOf(lewis.partyId) })),
    );
    expect(linesBefore.map((l) => [l.name, l.unitPriceGross])).toEqual([["Red wine bottle", 3000]]);
    expect(await paymentsOf(v, checkId)).toHaveLength(1);
    expect(await openingBillOfParty(v, lewis.partyId)).toBe(lewis.tabId);
    expect(await openingBillOfParty(v, anna.partyId)).toBe(anna.tabId);
    expect(await activeTablesOf(v, anna.partyId)).toEqual([table4]);
    expect(await activeTablesOf(v, lewis.partyId)).toEqual([table7]);
  });

  it("arrives as its own bill with the receiving party's next number, though both are untouched", async () => {
    const anna = await seat(v, await v.table("Table 5"));
    const lewis = await seat(v, await v.table("Table 8"));
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Water");
    const checkId = await splitOff(anna.partyId, anna.tabId, [2]);

    const result = await move(checkId, { tableId: (await activeTablesOf(v, lewis.partyId))[0]! });

    expect(result).toEqual({ partyId: lewis.partyId, billId: checkId });
    expect((await linesOf(v, lewis.tabId)).map((l) => l.name)).toEqual(["Water"]);
    expect((await linesOf(v, checkId)).map((l) => l.name)).toEqual(["Red wine bottle"]);
    expect((await billRow(v, checkId)).status).toBe("open");
    expect((await billRow(v, checkId)).partyId).toBe(lewis.partyId);
    expect(await numbersOf(v, lewis.partyId)).toEqual([
      [lewis.tabId, 1, null],
      [checkId, 2, null],
    ]);
    expect(await openingBillOfParty(v, lewis.partyId)).toBe(lewis.tabId);
  });

  it("keeps it separate, even when both are untouched", async () => {
    const anna = await seat(v, await v.table("Table 6"));
    const lewis = await seat(v, await v.table("Table 9"));
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Water");
    const checkId = await splitOff(anna.partyId, anna.tabId, [2]);

    const result = await move(checkId, { tableId: (await activeTablesOf(v, lewis.partyId))[0]! });

    expect(result).toEqual({ partyId: lewis.partyId, billId: checkId });
    expect((await billRow(v, checkId)).status).toBe("open");
    expect((await billRow(v, checkId)).partyId).toBe(lewis.partyId);
    expect((await linesOf(v, lewis.tabId)).map((l) => l.name)).toEqual(["Water"]);
    expect(await openingBillOfParty(v, lewis.partyId)).toBe(lewis.tabId);
  });

  it("arrives as its own bill with the next number when the receiving Bill 1 has been paid towards", async () => {
    const table = await v.table("Table 10");
    const anna = await seat(v, await v.table("Table 11"));
    const lewis = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Paella");
    await cashContribution(v, lewis.tabId, "5.00");
    const checkId = await splitOff(anna.partyId, anna.tabId, [2]);

    const result = await move(checkId, { tableId: table });

    expect(result).toEqual({ partyId: lewis.partyId, billId: checkId });
    expect((await billRow(v, checkId)).status).toBe("open");
    expect((await linesOf(v, lewis.tabId)).map((l) => l.name)).toEqual(["Paella"]);
    expect(await numbersOf(v, lewis.partyId)).toEqual([
      [lewis.tabId, 1, null],
      [checkId, 2, null],
    ]);
  });

  it("arrives as its own bill with the next number when the receiving Bill 1 is in another service mode", async () => {
    const table = await v.table("Table modes 2");
    const anna = await seat(v, await v.table("Table modes 1"));
    const lewis = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Water");
    // Stands in for the old tab move, which leaves one party's bills in two service modes.
    await inTx(v, (tx) => VENUE_SERVICE.retargetOrderContext(tx, lewis.tabId, v.counter.zoneId));
    const checkId = await splitOff(anna.partyId, anna.tabId, [2]);

    const result = await move(checkId, { tableId: table });

    expect(result).toEqual({ partyId: lewis.partyId, billId: checkId });
    expect((await billRow(v, checkId)).status).toBe("open");
    expect((await billRow(v, checkId)).partyId).toBe(lewis.partyId);
    expect((await linesOf(v, lewis.tabId)).map((l) => l.name)).toEqual(["Water"]);
    expect((await linesOf(v, checkId)).map((l) => l.name)).toEqual(["Red wine bottle"]);
    expect(await numbersOf(v, lewis.partyId)).toEqual([
      [lewis.tabId, 1, null],
      [checkId, 2, null],
    ]);
    expect(await openingBillOfParty(v, lewis.partyId)).toBe(lewis.tabId);
    expect(await zoneOf(v, checkId)).toBe(v.tables.zoneId);
    expect(await zoneOf(v, lewis.tabId)).toBe(v.counter.zoneId);
  });
});

describe("what a move refuses, changing nothing", () => {
  async function twoParties(label: string) {
    const annaTable = await v.table(`${label} A`);
    const lewisTable = await v.table(`${label} L`);
    const anna = await seat(v, annaTable);
    const lewis = await seat(v, lewisTable);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Paella");
    const second = await splitOff(anna.partyId, anna.tabId, [2]);
    return { anna, lewis, annaTable, lewisTable, second };
  }

  it("hides the replacement bill after the last bill moves", async () => {
    const table = await v.table("Departing");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const read = await scanTable(v.db, table);
    await move(anna.tabId, { tableId: await v.table("Destination") });
    const fresh = await scanTable(v.db, table);
    expect(await fresh()).toMatchObject({ partyId: null, bills: [] });
    const { tabId } = await orderForParty(v, anna.partyId, ["Flan"]);
    expect(await fresh(tabId)).toMatchObject({ status: 400 });
    expect(await read()).toMatchObject({ status: 410 });
    expect(await read(tabId)).toMatchObject({ status: 400 });
    expect(await read(anna.tabId)).toMatchObject({ bills: [{ billId: anna.tabId }] });
    expect(await (await scanTable(v.db, table))(tabId)).toMatchObject({ billId: tabId });
  });

  it("keeps a presented bill awaiting a card with the party after the last move", async () => {
    const tableId = await v.table("Waiting for card");
    const { tabId, partyId } = await seat(v, tableId);
    await order(v, tabId, "Burger");
    await move(tabId, { tableId: await v.table("Card move") });
    const placed = await placedCounterOrder("Burger");
    await move(placed, { tableId });
    await cashContribution(v, placed, "11.99");
    await seedPendingCardPayment(v.db, placed);
    const read = await scanTable(v.db, tableId);
    expect(await read(placed)).toMatchObject({ partyId, billId: placed });
    expect(
      await inTx(v, (tx) =>
        guestBillBalance(
          tx,
          { billId: placed, number: 2, name: null },
          new Date(),
          v.tables.zoneId,
        ),
      ),
    ).toMatchObject({ waiting: "0.01", paid: "11.99", owed: "0.00" });
    const command = await commandFor(v, partyId);
    await expect(inTx(v, (tx) => finishTable(tx, { partyId, ...command }))).rejects.toMatchObject({
      code: "party.bill_outstanding",
    });
  });

  it("shows a settled bill discount in the dish price only", async () => {
    const { tabId } = await seat(v, await v.table("Discount"));
    await order(v, tabId, "Burger");
    const complaint = (
      await createAdjustmentReason(v.db, {
        ...REASONS.complaint,
        name: "Bill reduction",
        names: { en: "Bill reduction" },
      })
    ).id;
    await holdDiscount(
      v.db,
      { reasonId: { complaint }, staffId: OPERATOR },
      { workingOrderId: tabId },
    );
    await pay(v, tabId, "10.80");
    expect(
      await inTx(v, (tx) =>
        guestBillBalance(tx, { billId: tabId, number: 1, name: null }, new Date(), v.tables.zoneId),
      ),
    ).toMatchObject({
      courses: [{ dishes: [{ price: "10.80" }] }],
      discount: "0.00",
      total: "10.80",
      paid: "10.80",
      owed: "0.00",
    });
  });

  it.each(["empty", "issued"])("hides an %s settlement only from later scans", async (kind) => {
    const tableId = await v.table(kind);
    const { tabId, partyId } = await seat(v, tableId);
    await order(v, tabId, "Flan");
    const command = await commandFor(v, partyId);
    const bill =
      kind === "empty"
        ? (await inTx(v, (tx) => createPartyBill(tx, v.cfg, partyId, command))).billId
        : await placedCounterOrder("Burger");
    if (kind === "issued") await move(bill, { tableId });
    const before = await scanTable(v.db, tableId);
    if (kind === "empty")
      await inTx(v, (tx) => settleEmptyBill(tx, bill, new Date().toISOString(), false, undefined));
    else await pay(v, bill, "12.00");
    expect(await before(bill)).toMatchObject({
      bills: expect.arrayContaining([expect.objectContaining({ billId: bill, paid: true })]),
    });
    const after = await scanTable(v.db, tableId);
    expect(await after()).toMatchObject({ partyId, bills: [{ billId: tabId }] });
    expect(await after(bill)).toMatchObject({ status: 400, field: "billId" });
  });

  it("keeps the scanned bill when joining a table whose last bill already left", async () => {
    const p = await twoParties("Joining later");
    const read = await scanTable(v.db, p.annaTable);
    await move(p.second, { tableId: await v.table("First stop") });
    await move(p.lewis.tabId, { tableId: await v.table("Elsewhere") });
    await inTx(v, (tx) =>
      combineParties(tx, v.cfg, {
        from: p.anna.partyId,
        into: p.lewis.partyId,
        tables: "join",
        operatorId: OPERATOR,
      }),
    );
    expect(await read(p.anna.tabId)).toMatchObject({ billId: p.anna.tabId });
    expect(await read(p.lewis.tabId)).toMatchObject({ status: 400, field: "billId" });
  });

  it("keeps a new scan with an empty party joining a table whose last bill left", async () => {
    const tableId = await v.table("Joining empty");
    const first = await seat(v, tableId);
    const command = await commandFor(v, first.partyId);
    const extra = await inTx(v, (tx) => createPartyBill(tx, v.cfg, first.partyId, command));
    await orderForParty(v, first.partyId, ["Burger"], extra.billId);
    await move(extra.billId, { tableId: await v.table("Earlier stop") });
    const destination = await seat(v, await v.table("Old move"));
    await order(v, destination.tabId, "Burger");
    await move(destination.tabId, { tableId: await v.table("Moved out") });
    await inTx(v, (tx) =>
      combineParties(tx, v.cfg, {
        from: first.partyId,
        into: destination.partyId,
        tables: "join",
        operatorId: OPERATOR,
      }),
    );
    const read = await scanTable(v.db, tableId);
    expect(await read()).toMatchObject({ partyId: destination.partyId });
    await orderForParty(v, destination.partyId, ["Flan"], first.tabId);
    expect(await read(first.tabId)).toMatchObject({
      partyId: destination.partyId,
      billId: first.tabId,
    });
  });

  it("follows the old id of a merged bill through two moves without showing neighbours", async () => {
    const p = await twoParties("Merged twice moved");
    const read = await scanTable(v.db, p.annaTable);
    const command = await commandFor(v, p.anna.partyId);
    await inTx(v, (tx) => mergeBills(tx, v.cfg, p.anna.tabId, p.second, command));
    await expect(read.payer(p.second)).rejects.toMatchObject({
      status: 409,
      code: "bill.closed",
      params: { billId: p.second },
    });
    await move(p.anna.tabId, { tableId: await v.table("Stop") });
    await move(p.anna.tabId, { tableId: p.lewisTable });
    expect(await read(p.second)).toMatchObject({
      billId: p.anna.tabId,
      bills: [{ billId: p.anna.tabId }],
    });
    await expect(read.payer(p.anna.tabId)).resolves.toEqual(expect.any(String));
    await expect(read.payer(p.lewis.tabId)).rejects.toMatchObject({ code: "pass.invalid" });
    expect(await read(p.lewis.tabId)).toMatchObject({ status: 400, field: "billId" });
  });

  it("finds the merged bill by its old id after two joins", async () => {
    const p = await twoParties("Two joins");
    const read = await scanTable(v.db, p.annaTable);
    const command = await commandFor(v, p.anna.partyId);
    await inTx(v, (tx) => mergeBills(tx, v.cfg, p.anna.tabId, p.second, command));
    const third = await seat(v, await v.table("Third party"));
    const join = (from: string, into: string) =>
      inTx(v, (tx) =>
        combineParties(tx, v.cfg, { from, into, tables: "join", operatorId: OPERATOR }),
      );
    await join(p.anna.partyId, p.lewis.partyId);
    await join(p.lewis.partyId, third.partyId);
    expect(await read(p.second)).toMatchObject({ partyId: third.partyId, billId: p.anna.tabId });
  });

  it("refuses a neighbour’s old id after their bill merges into the moved bill", async () => {
    // A replacement merged into a returning bill can also name it, since the guest already sees that bill.
    const p = await twoParties("Merged neighbour");
    const read = await scanTable(v.db, p.annaTable);
    await move(p.second, { tableId: p.lewisTable });
    const command = await commandFor(v, p.lewis.partyId);
    await inTx(v, (tx) => mergeBills(tx, v.cfg, p.second, p.lewis.tabId, command));
    expect(await read(p.second)).toMatchObject({ billId: p.second });
    expect(await read(p.lewis.tabId)).toMatchObject({ status: 400, field: "billId" });
  });

  it("keeps a phone with its bill through two moves", async () => {
    const p = await twoParties("Two moves");
    const read = await scanTable(v.db, p.annaTable);
    await move(p.second, { tableId: p.lewisTable });
    const third = await v.table("Third stop");
    await move(p.second, { tableId: third });
    expect(await read(p.second)).toMatchObject({ tableId: third, bills: [{ billId: p.second }] });
  });

  it("refuses a moved bill to a phone that scanned after it left", async () => {
    const p = await twoParties("Late scan");
    await move(p.second, { tableId: p.lewisTable });
    const read = await scanTable(v.db, p.annaTable);
    expect(await read(p.second)).toMatchObject({ status: 400, field: "billId" });
  });

  it("follows a presented bill back from the counter", async () => {
    const p = await twoParties("Via counter");
    const read = await scanTable(v.db, p.annaTable);
    await placeByHand(v, p.second);
    await move(p.second, { counter: { zoneId: null } });
    expect(await read(p.second)).toEqual({ status: 410, error: "visit.ended" });
    await move(p.second, { tableId: p.lewisTable });
    expect(await read(p.second)).toMatchObject({
      tableId: p.lewisTable,
      bills: [{ billId: p.second }],
    });
  });

  async function refused(
    parties: {
      anna: { partyId: string; tabId: string };
      lewis: { partyId: string; tabId: string };
    },
    billIds: string[],
    act: () => Promise<unknown>,
    tableIds: string[] = [],
  ) {
    const partyIds = [parties.anna.partyId, parties.lewis.partyId];
    const bills = [parties.anna.tabId, parties.lewis.tabId, ...billIds];
    const before = await snapshot(partyIds, bills, tableIds);
    const error = await captureError(act);
    expect(await snapshot(partyIds, bills, tableIds)).toEqual(before);
    return error;
  }

  it("refuses a move into a partly held joined group", async () => {
    const source = await seat(v, await v.table("Table refused group move"));
    const { table } = await plannedZone(v, [
      { key: "free" },
      { key: "held", place: { x: 20, y: 0 } },
    ]);
    const free = table.free!;
    const held = table.held!;
    const occupied = await seat(v, held);
    await inTx(v, (tx) =>
      writeMerge(tx, { movingId: free, targetId: held, side: "right", seats: 8, free: false }),
    );
    await order(v, source.tabId, "Burger");
    const before = await snapshot([source.partyId, occupied.partyId], [source.tabId], [free, held]);

    await expect(
      move(source.tabId, { tableId: free }, { otherPartyId: null }),
    ).rejects.toMatchObject({
      code: "tab.already_open",
      params: { tableId: held },
    });

    expect(
      await snapshot([source.partyId, occupied.partyId], [source.tabId], [free, held]),
    ).toEqual(before);
    expect(await partyAt(v, free)).toBeNull();
  });

  it("refuses a paid bill", async () => {
    const p = await twoParties("Table paid");
    await pay(v, p.second, "30.00");

    const error = await refused(p, [p.second], () => move(p.second, { tableId: p.lewisTable }));

    expect(error).toMatchObject({ code: "bill.paid", params: { workingOrderId: p.second } });
  });

  it("refuses a bill merged away, and one that does not exist, as not open", async () => {
    const p = await twoParties("Table abandoned");
    const command = await commandFor(v, p.anna.partyId);
    await inTx(v, (tx) => mergeBills(tx, v.cfg, p.anna.tabId, p.second, command));
    expect((await billRow(v, p.second)).mergedIntoBillId).toBe(p.anna.tabId);
    const missing = randomUUID();

    const abandoned = await refused(p, [p.second], () => move(p.second, { tableId: p.lewisTable }));
    const absent = await refused(p, [], () =>
      inTx(v, (tx) =>
        moveBill(tx, v.cfg, missing, { tableId: p.lewisTable }, { operatorId: OPERATOR }),
      ),
    );

    expect(abandoned).toMatchObject({ code: "tab.not_open", params: { tabId: p.second } });
    expect(absent).toMatchObject({ code: "tab.not_open", params: { tabId: missing } });
  });

  it.each(["open", "presented"] as const)(
    "moves the party's first bill while the party holds another %s bill, which stays",
    async (how) => {
      const p = await twoParties(`Table main ${how}`);
      if (how === "presented") await placeByHand(v, p.second);
      const secondBefore = await billRow(v, p.second);

      const result = await move(p.anna.tabId, { counter: { zoneId: v.counter.zoneId } });

      expect(result).toEqual({ partyId: null, billId: p.anna.tabId });
      expect((await billRow(v, p.anna.tabId)).partyId).toBeNull();
      expect(await billRow(v, p.second)).toEqual(secondBefore);
      expect(await activeTablesOf(v, p.anna.partyId)).toEqual([p.annaTable]);
    },
  );

  it("keeps the original party when a combined bill moves again", async () => {
    const { anna, lewis, second, annaTable, lewisTable } = await twoParties("Combined");
    const joined = await scanTable(v.db, annaTable);
    await inTx(v, (tx) =>
      combineParties(tx, v.cfg, {
        from: anna.partyId,
        into: lewis.partyId,
        tables: "join",
        operatorId: OPERATOR,
      }),
    );
    for (const table of [annaTable, lewisTable]) {
      const phone = await scanTable(v.db, table);
      await expect(phone.payer(anna.tabId)).resolves.toEqual(expect.any(String));
    }
    await move(second, { counter: { zoneId: v.counter.zoneId } });
    expect(
      v.db.all(
        sql`select bill_id, party_id from bill_departures where party_id in (${anna.partyId}, ${lewis.partyId}) order by number`,
      ),
    ).toEqual([
      { bill_id: anna.tabId, party_id: anna.partyId },
      { bill_id: second, party_id: anna.partyId },
      { bill_id: second, party_id: lewis.partyId },
    ]);
    await move(anna.tabId, { tableId: await v.table("Other") });
    await move(lewis.tabId, { tableId: await v.table("Away") });
    const { tabId } = await orderForParty(v, lewis.partyId, ["Flan"]);
    expect(await joined()).toMatchObject({ status: 410 });
    expect(await joined(tabId)).toMatchObject({ status: 400 });
    expect(await joined(anna.tabId)).toMatchObject({ billId: anna.tabId });
  });

  it("returns a presented bill from the counter to a table and keeps both departures", async () => {
    const p = await twoParties("Table return");
    const id = p.second;
    await placeByHand(v, id);
    await move(id, { counter: { zoneId: v.counter.zoneId } });
    expect((await billRow(v, id)).partyId).toBeNull();
    await move(id, { tableId: p.lewisTable });
    expect((await billRow(v, id)).partyId).toBe(p.lewis.partyId);
    await move(id, { tableId: p.annaTable });
    expect(
      v.db.all(sql`select party_id from bill_departures where bill_id = ${id} order by number`),
    ).toEqual([{ party_id: p.anna.partyId }, { party_id: p.lewis.partyId }]);
  });

  it("refuses a table the bill's own party holds", async () => {
    const p = await twoParties("Table own");

    const error = await refused(p, [p.second], () => move(p.second, { tableId: p.annaTable }));

    expect(error).toMatchObject({
      code: "table.already_in_party",
      params: { tableId: p.annaTable },
    });
  });

  it("refuses a table that needs clearing", async () => {
    const p = await twoParties("Table awaiting clearing");
    const dirty = await v.table("Table awaiting clearing D");
    // Stands in for a party having left it with every department's Needs clearing on.
    await inTx(v, (tx) =>
      tx
        .update(diningTables)
        .set({ needsClearingSince: new Date().toISOString() })
        .where(eq(diningTables.id, dirty)),
    );

    const error = await refused(p, [p.second], () => move(p.second, { tableId: dirty }), [dirty]);

    expect(error).toMatchObject({ code: "table.needs_clearing", params: { tableId: dirty } });
  });

  it("refuses a table that needs moving", async () => {
    const p = await twoParties("Table to move");
    const { tableId } = await needingMoving(v);

    const error = await refused(p, [p.second], () => move(p.second, { tableId }), [tableId]);

    expect(error).toMatchObject({ code: "table.needs_moving", params: { tableId } });
  });

  it.each(["missing today", "disabled zone"])(
    "refuses moving a bill to %s with table.inactive",
    async (state) => {
      const p = await twoParties(`Service ${state}`);
      const target = await v.table(`Target ${state}`);
      await inTx(v, async (tx) =>
        tx.execute(
          state === "missing today"
            ? sql`update dining_tables set on_floor=0, today_seats=null, today_fixed=0, today_x=null, today_y=null, today_width=null, today_height=null, today_shape=null, today_rotation=null, taken_off=0, today_name=null where id = ${target}`
            : sql`update floor_zones set active = false where id = (select zone_id from dining_tables where id = ${target})`,
        ),
      );
      const error = await refused(p, [p.second], () => move(p.second, { tableId: target }), [
        target,
      ]);
      expect(error).toMatchObject({ code: "table.inactive", params: { tableId: target } });
      if (state === "disabled zone")
        await inTx(v, async (tx) =>
          tx.execute(
            sql`update floor_zones set active = true where id = (select zone_id from dining_tables where id = ${target})`,
          ),
        );
    },
  );

  it("refuses a table taken out of use, and one that does not exist", async () => {
    const p = await twoParties("Table retired");
    const retired = await v.table("Table retired R");
    await switchOff(v, retired);
    const missing = randomUUID();

    const inactive = await refused(p, [p.second], () => move(p.second, { tableId: retired }), [
      retired,
    ]);
    const absent = await refused(p, [p.second], () => move(p.second, { tableId: missing }));

    expect(inactive).toMatchObject({ code: "table.inactive", params: { tableId: retired } });
    expect(absent).toMatchObject({ code: "table.not_found", params: { tableId: missing } });
  });

  it("refuses a free table in a zone that seats no one, as seating does", async () => {
    const p = await twoParties("Table bar");
    const counterTable = await v.table("Bar 9", v.counter.zoneId);

    const error = await refused(p, [p.second], () => move(p.second, { tableId: counterTable }), [
      counterTable,
    ]);

    expect(error).toMatchObject({
      code: "service_zone.mode_incompatible",
      params: { zoneId: v.counter.zoneId, expected: "table_tab" },
    });
    expect(await partyAt(v, counterTable)).toBeNull();
  });

  it("refuses a counter order sent to the counter", async () => {
    const p = await twoParties("Table counter");
    const orderId = await counterOrder(v, "Flan");

    const error = await refused(p, [orderId], () =>
      move(orderId, { counter: { zoneId: v.counter.zoneId } }),
    );

    expect(error).toMatchObject({ code: "management.request_invalid", params: { field: "to" } });
  });

  it("refuses a party's bill sent without either party's revision", async () => {
    const p = await twoParties("Table without revision");

    const own = await refused(p, [p.second], () =>
      move(p.second, { tableId: p.lewisTable }, { expectedPartyRevision: undefined }),
    );
    const other = await refused(p, [p.second], () =>
      move(p.second, { tableId: p.lewisTable }, { expectedOtherPartyRevision: undefined }),
    );

    expect(own).toMatchObject({
      code: "management.request_invalid",
      params: { field: "expectedPartyRevision" },
    });
    expect(other).toMatchObject({
      code: "management.request_invalid",
      params: { field: "expectedOtherPartyRevision" },
    });
  });

  it("refuses a stale revision of either party", async () => {
    const p = await twoParties("Table old");
    const annaRead = await revisionOf(v, p.anna.partyId);
    const lewisRead = await revisionOf(v, p.lewis.partyId);
    await nameParty(v, p.anna.partyId, "Ann");
    await nameParty(v, p.lewis.partyId, "Louis");

    const own = await refused(p, [p.second], () =>
      move(p.second, { tableId: p.lewisTable }, { expectedPartyRevision: annaRead }),
    );
    const other = await refused(p, [p.second], () =>
      move(p.second, { tableId: p.lewisTable }, { expectedOtherPartyRevision: lewisRead }),
    );

    expect(own).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: p.anna.partyId, revision: annaRead + 1 },
    });
    expect(other).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: p.lewis.partyId, revision: lewisRead + 1 },
    });
  });

  it("refuses a request naming a party the bill is not in", async () => {
    const p = await twoParties("Table other");

    const error = await refused(p, [p.second], () =>
      move(p.second, { tableId: p.lewisTable }, { partyId: p.lewis.partyId }),
    );

    expect(error).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: p.lewis.partyId, revision: await revisionOf(v, p.lewis.partyId) },
    });
  });

  it("refuses a request read against a party another has since replaced at the table, though its revision matches", async () => {
    const p = await twoParties("Table stranger");
    const stale: MoveBillOptions = {
      partyId: p.anna.partyId,
      expectedPartyRevision: await revisionOf(v, p.anna.partyId),
      otherPartyId: p.lewis.partyId,
      expectedOtherPartyRevision: await revisionOf(v, p.lewis.partyId),
      operatorId: OPERATOR,
    };
    const elsewhere = await v.table("Table stranger X");
    const leaving = await commandFor(v, p.lewis.partyId);
    await inTx(v, (tx) => moveGuests(tx, v.cfg, p.lewis.partyId, elsewhere, { ...leaving }));
    const stranger = await seat(v, p.lewisTable);
    await order(v, stranger.tabId, TORTE);
    // The probe: without this the stale revision would be refused whichever party it named.
    expect(await revisionOf(v, stranger.partyId)).toBe(stale.expectedOtherPartyRevision);

    const error = await refused(
      p,
      [p.second, stranger.tabId],
      () => inTx(v, (tx) => moveBill(tx, v.cfg, p.second, { tableId: p.lewisTable }, stale)),
      [p.lewisTable, elsewhere],
    );

    expect(error).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: p.lewis.partyId, revision: await revisionOf(v, p.lewis.partyId) },
    });
    expect((await linesOf(v, stranger.tabId)).map((l) => l.name)).toEqual(["Torte"]);
  });

  it("refuses a request read against a party that has since left the table free", async () => {
    const p = await twoParties("Table emptied");
    const stale: MoveBillOptions = {
      partyId: p.anna.partyId,
      expectedPartyRevision: await revisionOf(v, p.anna.partyId),
      otherPartyId: p.lewis.partyId,
      expectedOtherPartyRevision: await revisionOf(v, p.lewis.partyId),
      operatorId: OPERATOR,
    };
    const elsewhere = await v.table("Table emptied X");
    const leaving = await commandFor(v, p.lewis.partyId);
    await inTx(v, (tx) => moveGuests(tx, v.cfg, p.lewis.partyId, elsewhere, { ...leaving }));
    expect(await partyAt(v, p.lewisTable)).toBeNull();

    const error = await refused(
      p,
      [p.second],
      () => inTx(v, (tx) => moveBill(tx, v.cfg, p.second, { tableId: p.lewisTable }, stale)),
      [p.lewisTable, elsewhere],
    );

    expect(error).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: p.lewis.partyId, revision: await revisionOf(v, p.lewis.partyId) },
    });
  });

  it("refuses another party's revision sent without naming that party", async () => {
    const p = await twoParties("Table unnamed");

    const error = await refused(p, [p.second], () =>
      move(p.second, { tableId: p.lewisTable }, { otherPartyId: undefined }),
    );

    expect(error).toMatchObject({
      code: "management.request_invalid",
      params: { field: "otherPartyId" },
    });
  });

  it("refuses a table read free that a party now holds, as out of date for that party", async () => {
    const p = await twoParties("Table read as free");

    const error = await refused(p, [p.second], () =>
      move(
        p.second,
        { tableId: p.lewisTable },
        { otherPartyId: null, expectedOtherPartyRevision: undefined },
      ),
    );

    expect(error).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: p.lewis.partyId, revision: await revisionOf(v, p.lewis.partyId) },
    });
  });

  it("refuses a table read free sent with another party's revision", async () => {
    const p = await twoParties("Table free with revision");
    const free = await v.table("Table free with revision X");

    const error = await refused(
      p,
      [p.second],
      () =>
        move(p.second, { tableId: free }, { otherPartyId: null, expectedOtherPartyRevision: 3 }),
      [free],
    );

    expect(error).toMatchObject({
      code: "management.request_invalid",
      params: { field: "otherPartyId" },
    });
  });

  it("refuses a bill holding a dish held for the kitchen", async () => {
    const annaTable = await v.table("Table held A");
    const anna = await seat(v, annaTable);
    const lewis = await seat(v, await v.table("Table held L"));
    await orderGroups(anna.partyId, [
      { names: ["Burger"], release: "fire" },
      { names: ["Flan"], release: "hold" },
    ]);

    const error = await refused({ anna, lewis }, [], () =>
      move(anna.tabId, { counter: { zoneId: v.counter.zoneId } }),
    );

    expect(error).toMatchObject({
      code: "group.held_leaves_party",
      params: { tabId: anna.tabId, lineNo: 2 },
    });
  });
});

describe("the party's last unpaid bill", () => {
  it("moves the party's only unpaid bill, and the party's next order lands on a new bill the test helper makes", async () => {
    const table = await v.table("Table last");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    const paid = await splitOff(anna.partyId, anna.tabId, [2]);
    await pay(v, paid, "30.00");

    const result = await move(anna.tabId, { counter: { zoneId: v.counter.zoneId } });

    expect(result).toEqual({ partyId: null, billId: anna.tabId });
    expect(await openingBillOfParty(v, anna.partyId)).toBe(paid);
    expect(await activeTablesOf(v, anna.partyId)).toEqual([table]);
    const { tabId } = await orderForParty(v, anna.partyId, ["Flan"]);
    expect(tabId).not.toBe(anna.tabId);
    expect(await openingBillOfParty(v, anna.partyId)).toBe(tabId);
    expect((await billRow(v, tabId)).partyId).toBe(anna.partyId);
    expect((await linesOf(v, anna.tabId)).map((l) => l.name)).toEqual(["Burger"]);
  });
});

describe("kitchen groups when a bill leaves its party", () => {
  it("takes sent dishes out of their group into one of the receiving party's, keeping their preparation and service state", async () => {
    const anna = await seat(v, await v.table("Table group A"));
    const lewisTable = await v.table("Table group L");
    await seat(v, lewisTable);
    await orderGroups(anna.partyId, [{ names: ["Burger", "Red wine bottle"], release: "fire" }]);
    const second = await splitOff(anna.partyId, anna.tabId, [2]);
    const [wine] = await lineRows(second);
    const args = async () => ({
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(v, anna.partyId),
      operatorId: OPERATOR,
    });
    const readyArgs = await args();
    await inTx(v, (tx) => bumpGroupReady(tx, anna.partyId, wine!.groupId!, readyArgs));
    const servedArgs = await args();
    await inTx(v, (tx) =>
      markServed(tx, v.cfg, anna.partyId, [{ lineId: wine!.id, quantity: "1" }], servedArgs),
    );
    const linesBefore = await lineRows(second);
    const ticketsBefore = await ticketsOf(second);
    expect(linesBefore[0]!.groupId).not.toBeNull();
    expect(linesBefore[0]!.servedQuantity).toBe(1000);
    expect(ticketsBefore).toEqual([
      { lineId: wine!.id, state: "ready", firedAt: expect.any(String) },
    ]);

    await move(second, { tableId: lewisTable });

    const groupId = lastGroupOf((await partyAt(v, lewisTable))!);
    expect(await lineRows(second)).toEqual(linesBefore.map((line) => ({ ...line, groupId })));
    expect(await ticketsOf(second)).toEqual(ticketsBefore);
  });
});

describe("move a bill to a free table (A81, from a party)", () => {
  it("opens a new unnamed party there, with the bill as its Bill 1 in that table's zone", async () => {
    const table = await v.table("Table free A");
    const terrace = await v.table("Terrace free", terraceZone);
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    const second = await splitOff(anna.partyId, anna.tabId, [2]);

    const result = await move(second, { tableId: terrace });

    expect(Object.keys(result).sort()).toEqual(["billId", "partyId"]);
    expect(result.billId).toBe(second);
    expect(result.partyId).not.toBe(anna.partyId);
    const made = await partyRow(v, result.partyId!);
    expect({
      name: made.name,
      state: made.state,
      openingBillId: await openingBillOfParty(v, result.partyId!),
    }).toEqual({
      name: null,
      state: "open",
      openingBillId: second,
    });
    expect(await numbersOf(v, result.partyId!)).toEqual([[second, 1, null]]);
    expect((await billRow(v, second)).status).toBe("open");
    expect(await activeTablesOf(v, result.partyId!)).toEqual([terrace]);
    expect(await partyAt(v, terrace)).toBe(result.partyId);
    expect((await billRow(v, second)).partyId).toBe(result.partyId);
    expect(await zoneOf(v, second)).toBe(terraceZone);
    expect(await activeTablesOf(v, anna.partyId)).toEqual([table]);
    expect(await openingBillOfParty(v, anna.partyId)).toBe(anna.tabId);
  });
});

describe("move a bill to the counter (A82)", () => {
  it("leaves the party, is labelled with the party's display name, and is listed at the counter in the zone sent", async () => {
    const table = await v.table("Table C4");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    const second = await splitOff(anna.partyId, anna.tabId, [2]);
    await nameParty(v, anna.partyId, "Ann");

    const result = await move(second, { counter: { zoneId: v.counter.zoneId } });

    expect(result).toEqual({ partyId: null, billId: second });
    const row = await billRow(v, second);
    expect({ partyId: row.partyId, label: row.label, status: row.status }).toEqual({
      partyId: null,
      label: "Ann",
      status: "open",
    });
    const held = await listHeldOrders({ db: v.db });
    expect(held.find((h) => h.id === second)).toMatchObject({
      label: "Ann",
      counter: true,
      counts: expect.objectContaining({ ordered: 1 }),
    });
    expect(await zoneOf(v, second)).toBe(v.counter.zoneId);
    expect(await openingBillOfParty(v, anna.partyId)).toBe(anna.tabId);
    expect(await activeTablesOf(v, anna.partyId)).toEqual([table]);
  });

  it("names the party's tables when the party has no name, and keeps the zone when none is sent", async () => {
    const anna = await seat(v, await v.table("Table C5"));
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    const second = await splitOff(anna.partyId, anna.tabId, [2]);

    await move(second, { counter: { zoneId: null } });

    expect((await billRow(v, second)).label).toBe("Table C5");
    expect((await listHeldOrders({ db: v.db })).find((bill) => bill.id === second)).toMatchObject({
      label: null,
      counter: true,
    });
    expect(await zoneOf(v, second)).toBe(v.tables.zoneId);
  });
});

describe("move a counter order into a party", () => {
  it("keeps the Park name through receipt-label edits, releasing the table and payment", async () => {
    const id = randomUUID();
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      label: "Riley",
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: v.counterItem("Burger"), quantity: "1" }],
      operatorId: OPERATOR,
    });
    const tableId = await v.table("Table D0");
    const { partyId } = await seat(v, tableId);
    await move(id, { tableId });

    const next = await setWorkingOrderLabel(v.db, id, {
      label: "Side table",
      revision: (await billRow(v, id)).revision,
    });
    expect(await billRow(v, id)).toMatchObject({ label: "Side table", billName: "Riley" });
    const [line] = await v.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    await updateHeldOrder({ db: v.db, admission: testTradingAdmission() }, v.cfg, id, {
      revision: next,
      label: "Other table",
      lines: [{ menuItemId: line!.menuItemId!, quantity: "1", workingOrderLineId: line!.id }],
    });
    expect(await billRow(v, id)).toMatchObject({ label: "Other table", billName: "Riley" });
    await move(id, { counter: { zoneId: v.counter.zoneId } });
    const expectedPartyRevision = await revisionOf(v, partyId);
    await inTx(v, (tx) =>
      finishTable(tx, {
        partyId,
        expectedPartyRevision,
        operatorId: OPERATOR,
      }),
    );
    expect(await activeTablesOf(v, partyId)).toEqual([]);
    await pay(v, id, "12.00");
    expect(await billRow(v, id)).toMatchObject({ status: "settled", billName: "Riley" });
  });

  it("takes a parked counter order into the party as its own bill with the next number, though both are untouched", async () => {
    const table = await v.table("Table D1");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const orderId = await counterOrder(v, TORTE);

    const result = await move(orderId, { tableId: table });

    expect(result).toEqual({ partyId: anna.partyId, billId: orderId });
    expect((await linesOf(v, anna.tabId)).map((l) => l.name)).toEqual(["Burger"]);
    expect((await linesOf(v, orderId)).map((l) => l.name)).toEqual(["Torte"]);
    expect((await billRow(v, orderId)).status).toBe("open");
    expect(await numbersOf(v, anna.partyId)).toEqual([
      [anna.tabId, 1, null],
      [orderId, 2, null],
    ]);
    expect(await openingBillOfParty(v, anna.partyId)).toBe(anna.tabId);
  });

  it("keeps it a separate bill of the party, no longer delivered to a table", async () => {
    const table = await v.table("Table D2");
    const counterTable = await v.table("Bar D2", v.counter.zoneId);
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const orderId = randomUUID();
    // Through `createOpenOrder`, which is where a sale's `deliveryTableId` is written.
    await inTx(v, (tx) =>
      createOpenOrder(
        tx,
        v.cfg,
        orderId,
        [{ menuItemId: v.counterItem(TORTE), quantity: "1" }],
        null,
        { deliveryTableId: counterTable, creditedTo: OPERATOR },
      ),
    );
    expect((await billRow(v, orderId)).deliveryTableId).toBe(counterTable);

    const result = await move(orderId, { tableId: table });

    expect(result).toEqual({ partyId: anna.partyId, billId: orderId });
    const row = await billRow(v, orderId);
    expect({
      partyId: row.partyId,
      deliveryTableId: row.deliveryTableId,
      status: row.status,
    }).toEqual({ partyId: anna.partyId, deliveryTableId: null, status: "open" });
    expect((await linesOf(v, anna.tabId)).map((l) => l.name)).toEqual(["Burger"]);
    expect(await openingBillOfParty(v, anna.partyId)).toBe(anna.tabId);
    expect(await zoneOf(v, orderId)).toBe(v.tables.zoneId);
  });

  it.each([false, true])(
    "checks changed quantity and counter placement (pending %s)",
    async (pending) => {
      const id = randomUUID();
      const menuItemId = v.item(TORTE);
      await parkOrder({ db: v.db }, v.cfg, {
        id,
        unplaced: true,
        operatorId: OPERATOR,
        zoneId: v.tables.zoneId,
        lines: [{ menuItemId, quantity: "1" }],
      });
      await inTx(v, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ unitPriceGross: 1200 })
          .where(eq(workingOrderLines.workingOrderId, id)),
      );
      const before = await snapshot([], [id], []);
      const placement = {
        revision: (await billRow(v, id)).revision,
        guestCount: null,
        lines: [{ menuItemId, quantity: "2" }],
      };
      await expect(
        move(
          id,
          { counter: { zoneId: v.counter.zoneId } },
          { partyId: null, otherPartyId: null, placement },
        ),
      ).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "placement.lines" },
      });
      expect(await snapshot([], [id], [])).toEqual(before);
      placement.lines[0].quantity = "1";
      const place = (zoneId: string) =>
        move(id, { counter: { zoneId } }, { partyId: null, otherPartyId: null, placement });
      if (pending) {
        await inTx(v, (tx) => seedPendingCardPayment(tx, id));
        const withPayment = await snapshot([], [id], []);
        await expect(place(v.counter.zoneId)).rejects.toMatchObject({
          code: "order.payment_in_flight",
        });
        expect(await snapshot([], [id], [])).toEqual(withPayment);
        return;
      }
      await expect(place(v.tables.zoneId)).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "counter.zoneId" },
      });
      await place(v.counter.zoneId);
      expect(await zoneOf(v, id)).toBe(v.counter.zoneId);
      expect((await linesOf(v, id)).map((line) => line.unitPriceGross)).toEqual([1500]);
      expect((await billRow(v, id)).revision).toBe(placement.revision + 1);
    },
  );

  async function temporaryPrice(zoneId: string, product: string, price: string) {
    const department = await departmentOf(v, zoneId);
    const periods = await inTx(v, (tx) =>
      tx.select().from(menuPeriods).where(eq(menuPeriods.departmentId, department)),
    );
    const period = periods.find((p) => p.name === "Always");
    onTestFinished(async () => {
      await inTx(v, (tx) =>
        updateMenuPeriod(tx, period!.id, {
          menuId: period!.menuId,
          staffMenuIds: period!.staffMenuIds,
        }),
      );
    });
    return pricedInZone(v, zoneId, product, price);
  }

  it.each(["1", "2"])(
    "uses the counter offer and price for a room dish on another menu (quantity %s)",
    async (quantity) => {
      const id = randomUUID();
      const menuItemId = await temporaryPrice(v.tables.zoneId, "Burger", "10.00");
      const lines = [{ menuItemId, quantity }];
      await parkOrder({ db: v.db }, v.cfg, {
        id,
        unplaced: true,
        operatorId: OPERATOR,
        zoneId: v.tables.zoneId,
        lines,
      });
      expect((await lineRows(id)).map((row) => row.wholePortion)).toEqual(
        Array(Number(quantity)).fill(true),
      );
      const placement = { revision: (await billRow(v, id)).revision, guestCount: null, lines };
      await move(
        id,
        { counter: { zoneId: v.counter.zoneId } },
        { partyId: null, otherPartyId: null, placement },
      );
      expect(await lineRows(id)).toMatchObject(
        Array(Number(quantity)).fill({
          menuItemId: v.counterItem("Burger"),
          unitPriceGross: 1200,
          wholePortion: true,
        }),
      );
      expect(await ticketsOf(id)).toEqual([]);
    },
  );

  it("seats a counter dish under the table menu entry without sending it", async () => {
    const id = randomUUID();
    const tableId = await v.table("Another menu");
    await temporaryPrice(v.counter.zoneId, "Water", "2.00");
    const lines = [counterBeer, v.counterItem(BEER)].map((menuItemId) => ({
      menuItemId,
      quantity: "1",
    }));
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines,
    });
    const placement = { revision: (await billRow(v, id)).revision, guestCount: 2, lines };
    const result = await move(id, { tableId }, { partyId: null, otherPartyId: null, placement });
    expect(await inTx(v, (tx) => readDrafts(tx, result.partyId!))).toMatchObject([
      {
        billId: id,
        lines: lines.map(() => ({
          menuItemId: v.item(BEER),
          menuVersionId: expect.any(String),
          noMerge: true,
        })),
      },
    ]);
    expect(await ticketsOf(id)).toEqual([]);
  });

  it.each([true, false])("two counter matches, one on the main menu: %s", async (onMain) => {
    if (!onMain) await temporaryPrice(v.counter.zoneId, "Water", "2.00");
    const id = randomUUID();
    const menuItemId = await temporaryPrice(v.tables.zoneId, BEER, "2.00");
    const lines = [{ menuItemId, quantity: "1" }];
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.tables.zoneId,
      lines,
    });
    const before = await snapshot([], [id], []);
    const placement = { revision: (await billRow(v, id)).revision, guestCount: null, lines };
    const zoneId = v.counter.zoneId;
    if (onMain) {
      await move(id, { counter: { zoneId } }, { partyId: null, otherPartyId: null, placement });
      expect(await lineRows(id)).toMatchObject([{ menuItemId: counterBeer, unitPriceGross: 350 }]);
      expect(await ticketsOf(id)).toEqual([]);
      return;
    }
    await expect(
      move(id, { counter: { zoneId } }, { partyId: null, otherPartyId: null, placement }),
    ).rejects.toMatchObject({
      code: "service_zone.offer_not_allowed",
      params: { zoneId, menuItemId, reason: "ambiguous" },
    });
    expect(await snapshot([], [id], [])).toEqual(before);
  });

  async function parkLunch(zoneId: string) {
    const item = await temporaryPrice(zoneId, "Paella", "20.00");
    const id = randomUUID();
    const { offers } = await inTx(v, (tx) => VENUE_SERVICE.listZoneOffers(tx, zoneId));
    const fullMenu = offers.find((offer) => offer.id === item)!.menuId;
    const { menuItemId, menuId, versionId } = await inTx(v, (tx) =>
      setMenuOnFullMenu(tx, fullMenu, v.productId("Paella"), `Daily lunch ${id}`),
    );
    const lines = [{ menuItemId, menuVersionId: versionId, setMenuId: menuId, quantity: "1" }];
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId,
      lines: parseSetMenuWireLines(lines),
    });
    const placement = { revision: (await billRow(v, id)).revision, guestCount: null, lines };
    return {
      id,
      placement,
      menuId,
      menuItemId,
      versionId,
      fullMenuId: fullMenu,
      productId: v.productId("Paella"),
    };
  }

  it.each(["table", "collection"] as const)(
    "places Daily lunch from another menu at a %s",
    async (destination) => {
      const table = destination === "table";
      const source = await parkLunch(table ? v.counter.zoneId : v.tables.zoneId);
      const zoneId = table ? v.tables.zoneId : v.counter.zoneId;
      const item = await temporaryPrice(zoneId, "Paella", "22.00");
      const version = await inTx(v, async (tx) => {
        const { offers } = await VENUE_SERVICE.listZoneOffers(tx, zoneId);
        const full = offers.find((offer) => offer.id === item)!.menuId;
        await addMember(tx, await requireMenuRoot(tx, full), {
          kind: "set_menu",
          menuId: source.menuId,
        });
        return publishWorkingMenu(tx, full);
      });
      expect(version).not.toBe(source.versionId);
      const result = await move(
        source.id,
        table ? { tableId: await v.table("Across rooms") } : { counter: { zoneId } },
        { partyId: null, otherPartyId: null, placement: source.placement },
      );
      const rows = table
        ? (await inTx(v, (tx) => readDrafts(tx, result.partyId!)))[0]!.lines
        : await lineRows(source.id);
      expect(rows.filter((row) => row.menuItemId === source.menuItemId)).toMatchObject([
        { setMenuId: source.menuId, menuVersionId: version },
      ]);
    },
  );

  it("places Daily lunch into a collection without copying the price row twice", async () => {
    const zoneId = v.counter.zoneId;
    const copy = await parkLunch(zoneId);
    const { id, placement, menuId, menuItemId } = copy;
    const version = await inTx(v, (tx) =>
      priceSetMenuDish(tx, copy, { aLaCarte: 2000, supplementCents: 100 }),
    );
    await move(id, { counter: { zoneId } }, { partyId: null, otherPartyId: null, placement });
    const rows = await lineRows(id);
    expect(rows.filter((row) => row.setMenuRole === "set_menu")).toMatchObject([
      { setMenuId: menuId, unitPriceGross: 1400 },
    ]);
    expect(rows.filter((row) => row.menuItemId === menuItemId)).toMatchObject([
      { menuVersionId: version, unitPriceGross: 100 },
    ]);
    expect(await ticketsOf(id)).toEqual([]);
  });

  it("places Daily lunch after an open bill’s earlier draft", async () => {
    const tableId = await v.table("Lunch already open");
    const { partyId, tabId } = await seat(v, tableId);
    const copy = await parkLunch(v.tables.zoneId);
    const { id, placement, menuItemId, menuId, versionId } = copy;
    await inTx(v, (tx) => recordBillSetMenuVersions(tx, tabId, [{ menuId, versionId }]));
    const newer = await inTx(v, (tx) =>
      priceSetMenuDish(tx, copy, { aLaCarte: 2000, supplementCents: 100 }),
    );
    expect(newer).not.toBe(versionId);
    await inTx(v, (tx) =>
      saveDraftForTest(tx, partyId, OPERATOR, {
        billId: tabId,
        draftId: null,
        revision: 0,
        lines: [{ menuItemId: v.item("Water"), quantity: "1" }],
      }),
    );
    const [earlier] = await inTx(v, (tx) => readDrafts(tx, partyId));
    await move(
      id,
      { tableId },
      { partyId: null, placement: { ...placement, targetBillId: tabId } },
    );
    expect(await inTx(v, (tx) => readDrafts(tx, partyId))).toMatchObject([
      {
        billId: tabId,
        lines: [earlier!.lines[0]!, { menuItemId, setMenuId: menuId, menuVersionId: versionId }],
      },
    ]);
    expect(await ticketsOf(tabId)).toEqual([]);
  });

  it("places Daily lunch only where the same set menu is offered", async () => {
    const tableId = await v.table("Daily lunch");
    const { id, placement, menuId, menuItemId, versionId } = await parkLunch(v.tables.zoneId);
    const before = await snapshot([], [id], []);
    await expect(
      move(
        id,
        { counter: { zoneId: v.counter.zoneId } },
        { partyId: null, otherPartyId: null, placement },
      ),
    ).rejects.toMatchObject({
      code: "service_zone.offer_not_allowed",
      params: { zoneId: v.counter.zoneId, menuItemId, reason: "set_menu" },
    });
    expect(await snapshot([], [id], [])).toEqual(before);
    const result = await move(id, { tableId }, { partyId: null, otherPartyId: null, placement });
    expect(await inTx(v, (tx) => readDrafts(tx, result.partyId!))).toMatchObject([
      { billId: id, lines: [{ menuItemId, menuVersionId: versionId, setMenuId: menuId }] },
    ]);
    expect(await ticketsOf(id)).toEqual([]);
  });

  it("seats the original entry after a correction to its published allergens", async () => {
    const tableId = await v.table("Same menu");
    const id = randomUUID();
    const lines = [{ menuItemId: v.item("Red wine bottle"), quantity: "1" }];
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.tables.zoneId,
      lines,
    });
    await inTx(v, async (tx) => {
      await updateProduct(tx, v.productId("Red wine bottle"), { allergens: { milk: {} } });
      await publishWorkingMenu(tx, v.tables.menuId);
    });
    const placement = { revision: (await billRow(v, id)).revision, guestCount: 2, lines };
    const result = await move(id, { tableId }, { partyId: null, otherPartyId: null, placement });
    expect(await inTx(v, (tx) => readDrafts(tx, result.partyId!))).toMatchObject([
      { billId: id, lines: [{ menuItemId: v.item("Red wine bottle") }] },
    ]);
  });

  it("keeps the table free and the basket parked when published allergens differ", async () => {
    const tableId = await v.table("Table with another menu");
    const id = randomUUID();
    await inTx(v, (tx) => updateProduct(tx, v.productId("Water"), { allergens: { milk: {} } }));
    const menuItemId = await temporaryPrice(v.counter.zoneId, "Water", "2.00");
    const lines = [{ menuItemId, quantity: "1" }];
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines,
    });
    const before = await snapshot([], [id], [tableId]);
    const placement = { revision: (await billRow(v, id)).revision, guestCount: 2, lines };
    await expect(
      move(id, { tableId }, { partyId: null, otherPartyId: null, placement }),
    ).rejects.toMatchObject({
      code: "service_zone.offer_not_allowed",
      params: { zoneId: v.tables.zoneId, menuItemId, reason: "allergens" },
    });
    expect(await snapshot([], [id], [tableId])).toEqual(before);
  });

  it("names the missing extra from the parked dish when changing menus", async () => {
    const tableId = await v.table("No topping");
    const id = randomUUID();
    const { listId, productId } = await inTx(v, (tx) =>
      addExtraList(tx, v.productId("Flan"), "Cream"),
    );
    const menuItemId = await temporaryPrice(v.counter.zoneId, "Flan", "5.00");
    const lines = [
      { menuItemId, quantity: "1", extras: [{ listId, picks: [{ productId, quantity: 1 }] }] },
    ];
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines,
    });
    const placement = { revision: (await billRow(v, id)).revision, guestCount: 2, lines };
    await expect(
      move(id, { tableId }, { partyId: null, otherPartyId: null, placement }),
    ).rejects.toMatchObject({
      code: "service_zone.offer_not_allowed",
      params: { menuItemId, reason: "extra", extraId: productId },
    });
  });

  it("keeps a discounted dish parked when a table draft cannot carry its discount", async () => {
    const tableId = await v.table("Discount destination");
    const id = randomUUID();
    const lines = [{ menuItemId: v.counterItem(TORTE), quantity: "1" }];
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines,
    });
    const lineId = (await lineRows(id))[0]!.id;
    const discount = await inTx(v, async (tx) => {
      const complaint = (await createAdjustmentReason(tx, REASONS.complaint)).id;
      return holdDiscount(tx, { reasonId: { complaint }, staffId: OPERATOR }, { lineId });
    });
    const placement = { revision: (await billRow(v, id)).revision, guestCount: null, lines };
    await expect(
      move(id, { tableId }, { partyId: null, otherPartyId: null, placement }),
    ).rejects.toMatchObject({ code: "line_recall.discounted", params: { lineId } });
    expect(discountsHeldOn(v, id)).toEqual([{ id: discount }]);
    expect(await partyAt(v, tableId)).toBeNull();
  });

  it.each([
    { menuItemId: () => v.item("Burger"), quantity: "1" },
    { menuItemId: () => v.item(TORTE), quantity: "7" },
    { menuItemId: () => v.item(TORTE), quantity: "1", note: "Warm" },
  ])("rejects a draft that changes a parked dish %#", async ({ menuItemId, ...rest }) => {
    const tableId = await v.table(randomUUID().slice(0, 8));
    const id = randomUUID();
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: v.counterItem(TORTE), quantity: "1" }],
    });
    const before = await snapshot([], [id], [tableId]);
    const placement = {
      revision: (await billRow(v, id)).revision,
      guestCount: null,
      lines: [{ menuItemId: menuItemId(), ...rest }],
    };
    await expect(
      move(id, { tableId }, { partyId: null, otherPartyId: null, placement }),
    ).rejects.toMatchObject({ code: "management.request_invalid" });
    expect(await snapshot([], [id], [tableId])).toEqual(before);
  });

  it.each([true, false])(
    "protects a colleague's unsent dish on placement (pay first %s)",
    async (payFirst) => {
      const setPayFirst = (tablePayFirst: boolean) =>
        inTx(v, (tx) =>
          tx.update(floorZones).set({ tablePayFirst }).where(eq(floorZones.id, v.tables.zoneId)),
        );
      await setPayFirst(payFirst);
      try {
        const tableId = await v.table(payFirst ? "Pay first with draft" : "Take over draft");
        const { partyId, tabId } = await seat(v, tableId);
        const colleague = randomUUID();
        await inTx(v, async (tx) => {
          await ensureOperator(tx, colleague);
          await saveDraftForTest(tx, partyId, colleague, {
            billId: tabId,
            draftId: null,
            revision: 0,
            lines: [{ menuItemId: v.item("Paella"), quantity: "1" }],
          });
        });
        const id = randomUUID();
        const lines = [{ menuItemId: v.item("Paella"), quantity: "1.000" }];
        await parkOrder({ db: v.db }, v.cfg, {
          id,
          unplaced: true,
          operatorId: OPERATOR,
          zoneId: v.tables.zoneId,
          lines,
        });
        const read = async () => ({
          orders: await snapshot([partyId], [id, tabId]),
          drafts: await inTx(v, (tx) => readDrafts(tx, partyId)),
        });
        const before = await read();
        const placement = {
          revision: (await billRow(v, id)).revision,
          guestCount: null,
          lines,
          targetBillId: tabId,
        };
        await expect(move(id, { tableId }, { partyId: null, placement })).rejects.toMatchObject({
          code: payFirst ? "bill.unsent_dishes" : "draft.taken_over",
          params: { billId: tabId },
        });
        expect(await read()).toEqual(before);
        if (payFirst) return;
        const earlier = before.drafts[0]!;
        await inTx(v, (tx) =>
          takeOverDraftForTest(tx, partyId, earlier.id, OPERATOR, earlier.revision),
        );
        expect(await move(id, { tableId }, { partyId: null, placement })).toMatchObject({
          partyId,
          billId: tabId,
        });
        const [combined] = (await read()).drafts;
        expect(combined!.lines).toMatchObject([earlier.lines[0]!, lines[0]!]);
        expect(combined!.lines[1]!.id).not.toBe(earlier.lines[0]!.id);
        expect((await billRow(v, id)).status).toBe("abandoned");
      } finally {
        await setPayFirst(false);
      }
    },
  );

  it("seats an unplaced basket as an editable draft and keeps the part payment until Send", async () => {
    const tableId = await v.table("Table destination");
    const id = randomUUID();
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: v.counterItem(TORTE), quantity: "1", note: "Warm" }],
    });
    await cashContribution(v, id, "1.00");
    const payments = await paymentsOf(v, id);
    expect(payments).toHaveLength(1);
    const revision = (await billRow(v, id)).revision;
    const placement = {
      revision,
      guestCount: 3,
      lines: [{ menuItemId: v.item(TORTE), quantity: "1", note: "Warm" }],
    };
    const occupied = await v.table("Table with open bill");
    const table = await seat(v, occupied);
    await order(v, table.tabId, "Burger");
    const counter = await counterOrder(v, "Flan");
    const read = () => snapshot([table.partyId], [id, table.tabId, counter]);
    const before = await read();
    for (const [targetBillId, to, menuItemId] of [
      [counter, { counter: { zoneId: v.counter.zoneId } }, v.counterItem(TORTE)],
      [table.tabId, { tableId: occupied }, v.item(TORTE)],
    ] as const) {
      await expect(
        move(id, to, {
          partyId: null,
          placement: {
            ...placement,
            guestCount: null,
            targetBillId,
            lines: [{ menuItemId, quantity: "1", note: "Warm" }],
          },
        }),
      ).rejects.toMatchObject({ code: "bill.payments_received", params: { workingOrderId: id } });
      expect(await read()).toEqual(before);
    }
    const options = { partyId: null, otherPartyId: null, placement };
    await expect(
      move(id, { tableId }, { ...options, placement: { ...placement, revision: revision + 1 } }),
    ).rejects.toMatchObject({ code: "working_order.out_of_date" });
    expect(await partyAt(v, tableId)).toBeNull();
    expect(await lineRows(id)).toHaveLength(1);
    const result = await move(id, { tableId }, options);
    expect(await partyAt(v, tableId)).toBe(result.partyId);
    expect((await partyRow(v, result.partyId!)).guestCount).toBe(3);
    expect(await ticketsOf(id)).toEqual([]);
    expect(await lineRows(id)).toEqual([]);
    expect(await inTx(v, (tx) => readDrafts(tx, result.partyId!))).toMatchObject([
      { billId: id, lines: [{ menuItemId: v.item(TORTE), note: "Warm" }] },
    ]);
    expect(await paymentsOf(v, id)).toEqual(payments);
    expect((await billRow(v, id)).unplaced).toBe(false);
  });

  it("keeps an issued park intact when a till tries to seat it as a draft", async () => {
    const tableId = await v.table("Table issued park");
    const id = randomUUID();
    await parkOrder({ db: v.db }, v.cfg, {
      id,
      unplaced: true,
      operatorId: OPERATOR,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: v.counterItem(TORTE), quantity: "1" }],
    });
    await issueOrderInvoice(
      { db: v.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
      v.cfg,
      id,
      OPERATOR,
    );
    const before = await snapshot([], [id], [tableId]);
    expect(fiscalRecordCount(id)).toBe(1);
    await expect(
      move(
        id,
        { tableId },
        {
          partyId: null,
          otherPartyId: null,
          placement: {
            revision: (await billRow(v, id)).revision,
            guestCount: null,
            lines: [{ menuItemId: v.item(TORTE), quantity: "1" }],
          },
        },
      ),
    ).rejects.toMatchObject({ code: "meal_end.already_issued" });
    expect(await snapshot([], [id], [tableId])).toEqual(before);
    expect(fiscalRecordCount(id)).toBe(1);
  });

  it("seats a counter order at a free table as a new party's Bill 1", async () => {
    const table = await v.table("Table D3");
    const orderId = await counterOrder(v, TORTE);

    const result = await move(
      orderId,
      { tableId: table },
      {
        submissionId: randomUUID(),
        partyId: null,
        otherPartyId: null,
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      },
    );

    expect(result.billId).toBe(orderId);
    expect(Object.keys(result).sort()).toEqual(["billId", "partyId"]);
    expect(await partyAt(v, table)).toBe(result.partyId);
    expect(await openingBillOfParty(v, result.partyId!)).toBe(orderId);
    expect(await numbersOf(v, result.partyId!)).toEqual([[orderId, 1, null]]);
    expect((await billRow(v, orderId)).status).toBe("open");
    expect((await billRow(v, orderId)).partyId).toBe(result.partyId);
    expect(await zoneOf(v, orderId)).toBe(v.tables.zoneId);
  });
});

describe("the service area of a moved bill", () => {
  it("keeps an item's price, and prices what is added later from the receiving zone", async () => {
    const table = await v.table("Table zone");
    const anna = await seat(v, table);
    await order(v, anna.tabId, BEER);
    const orderId = randomUUID();
    await parkOrder({ db: v.db }, v.cfg, {
      id: orderId,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: counterBeer, quantity: "1" }],
      operatorId: OPERATOR,
    });
    // The fixture: one dish, two prices in two zones.
    expect((await linesOf(v, orderId)).map((l) => l.unitPriceGross)).toEqual([350]);
    expect((await linesOf(v, anna.tabId)).map((l) => l.unitPriceGross)).toEqual([300]);

    await move(orderId, { tableId: table });
    await orderForParty(v, anna.partyId, [BEER], orderId);

    expect((await linesOf(v, orderId)).map((l) => [l.name, l.unitPriceGross])).toEqual([
      [BEER, 350],
      [BEER, 300],
    ]);
    expect(await zoneOf(v, orderId)).toBe(v.tables.zoneId);
    // The counter's own offer is no longer served on it.
    const counterOffer = await captureError(() =>
      inTx(v, (tx) =>
        placeGroups(tx, v.cfg, anna.partyId, {
          groups: [{ lines: [{ menuItemId: counterBeer, quantity: "1" }], release: "fire" }],
          operatorId: OPERATOR,
          billId: orderId,
        }),
      ),
    );
    expect(counterOffer).toMatchObject({ code: "service_zone.offer_not_allowed" });
    expect(await linesOf(v, orderId)).toHaveLength(2);
  });

  it("gives a presented bill the table's zone, keeps its status and lines, and it takes no order", async () => {
    const table = await v.table("Table presented");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const placed = await placedCounterOrder(TORTE);
    const linesBefore = await lineRows(placed);
    const before = await inTx(v, (tx) => VENUE_SERVICE.findOrderContext(tx, placed));
    expect(before!.serviceMode).toBe("ticket_then_pay");
    expect(before!.departmentId).not.toBe(diningRoomDepartment);

    const result = await move(placed, { tableId: table });

    expect(result).toEqual({ partyId: anna.partyId, billId: placed });
    const row = await billRow(v, placed);
    expect({ partyId: row.partyId, status: row.status }).toEqual({
      partyId: anna.partyId,
      status: "placed",
    });
    expect(await inTx(v, (tx) => VENUE_SERVICE.findOrderContext(tx, placed))).toEqual({
      zoneId: v.tables.zoneId,
      departmentId: diningRoomDepartment,
      serviceMode: "table_tab",
      tablePayFirst: false,
    });
    expect(await lineRows(placed)).toEqual(
      linesBefore.map((line) => ({ ...line, groupId: lastGroupOf(anna.partyId) })),
    );
    const error = await captureError(() => orderForParty(v, anna.partyId, ["Flan"], placed));
    expect(error).toMatchObject({ code: "bill.presented", params: { workingOrderId: placed } });
    expect(await lineRows(placed)).toEqual(
      linesBefore.map((line) => ({ ...line, groupId: lastGroupOf(anna.partyId) })),
    );
    expect(await openingBillOfParty(v, anna.partyId)).toBe(anna.tabId);
  });
});

describe("the dishes of an open bill moved between service modes", () => {
  it("sends a pay-first counter order's dish when it joins a party as a separate bill, as a round is sent", async () => {
    const table = await v.table("Table send 1");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const orderId = await counterOrder(v, TORTE);
    expect(await ticketsOf(orderId)).toEqual([]);

    await move(orderId, { tableId: table });

    const sent = await ticketsOf(orderId);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.firedAt).not.toBeNull();
    expect((await lineRows(orderId))[0]!.sentAt).not.toBeNull();

    await orderForParty(v, anna.partyId, ["Flan"], orderId);
    await cashContribution(v, orderId, "20.00");

    expect((await billRow(v, orderId)).status).toBe("settled");
    expect(fiscalRecordCount(orderId)).toBe(1);
    const after = await ticketsOf(orderId);
    expect(after).toHaveLength(2);
    expect(after[0]).toEqual(sent[0]);
  });

  it("sends a pay-first counter order's dish when it joins a seated party as its own bill", async () => {
    const table = await v.table("Table send 2");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const orderId = await counterOrder(v, TORTE);

    const result = await move(orderId, { tableId: table });

    expect(result).toEqual({ partyId: anna.partyId, billId: orderId });
    const tickets = [...(await ticketsOf(anna.tabId)), ...(await ticketsOf(orderId))];
    expect(tickets).toHaveLength(2);
    expect(tickets.every((ticket) => ticket.firedAt !== null)).toBe(true);
    expect(await ticketsOf(orderId)).toHaveLength(1);
  });

  it("sends a pay-first counter order's dish when it is seated at a free table", async () => {
    const orderId = await counterOrder(v, TORTE);

    await move(
      orderId,
      { tableId: await v.table("Arrival table 3") },
      {
        submissionId: randomUUID(),
        partyId: null,
        otherPartyId: null,
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      },
    );

    const tickets = await ticketsOf(orderId);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]!.firedAt).not.toBeNull();
  });

  it("sends an invoice-first counter order's sold-out dish when it joins a party before it is placed", async () => {
    const table = await v.table("Table send 5");
    await seat(v, table);
    const orderId = randomUUID();
    await parkOrder({ db: v.db }, v.cfg, {
      id: orderId,
      zoneId: ticketThenPayZone,
      lines: [{ menuItemId: v.item(TORTE), quantity: "1" }],
      operatorId: OPERATOR,
    });

    const productId = v.productId(TORTE);
    await v.db.execute(sql`update products set available = 0 where id = ${productId}`);
    try {
      await move(orderId, { tableId: table });

      const tickets = await ticketsOf(orderId);
      expect(tickets).toHaveLength(1);
      expect(tickets[0]!.firedAt).not.toBeNull();
    } finally {
      await v.db.execute(sql`update products set available = 1 where id = ${productId}`);
    }
  });

  it("does not send a table bill's sent dish again when it is paid at a pay-first counter", async () => {
    const anna = await seat(v, await v.table("Table send 4"));
    await order(v, anna.tabId, "Burger");
    const sent = await ticketsOf(anna.tabId);

    await move(anna.tabId, { counter: { zoneId: v.counter.zoneId } });
    await cashContribution(v, anna.tabId, "12.00");

    expect((await billRow(v, anna.tabId)).status).toBe("settled");
    expect(fiscalRecordCount(anna.tabId)).toBe(1);
    expect(await ticketsOf(anna.tabId)).toEqual(sent);
  });

  it("refuses product.unavailable, changing nothing, when a pay-first counter order's dish was archived before it joins a table-service party", async () => {
    const table = await v.table("Table archived 1");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const orderId = await counterOrder(v, TORTE, "Paella");
    const riceDish = v.productId("Paella");
    v.db.run(sql`update products set active = 0 where id = ${riceDish}`);
    try {
      const before = await snapshot([anna.partyId], [orderId, anna.tabId], [table]);

      await expect(move(orderId, { tableId: table })).rejects.toMatchObject({
        code: "product.unavailable",
        params: { productId: riceDish },
      });

      expect(await snapshot([anna.partyId], [orderId, anna.tabId], [table])).toEqual(before);
      expect(await ticketsOf(orderId)).toEqual([]);
    } finally {
      v.db.run(sql`update products set active = 1 where id = ${riceDish}`);
    }
  });

  it("leaves a table bill's no-preparation dish waiting in a later course unsent when it moves to another table-service party", async () => {
    const [starters, desserts] = await inTx(v, async (tx) => [
      (await createCourse(tx, { name: "Starters send", displayOrder: 1 })).id,
      (await createCourse(tx, { name: "Desserts send", displayOrder: 2 })).id,
    ]);
    const anna = await seat(v, await v.table("Table course 1"));
    const table = await v.table("Table course 2");
    await seat(v, table);
    await inTx(v, (tx) =>
      addTabRound(tx, v.cfg, anna.tabId, [
        { menuItemId: v.item("Water"), quantity: "1", courseId: starters },
        { menuItemId: v.item("Water"), quantity: "1", courseId: desserts },
      ]),
    );
    const [first, waiting] = await lineRows(anna.tabId);
    expect(first!.sentAt).not.toBeNull();
    expect(waiting!.sentAt).toBeNull();

    await move(anna.tabId, { tableId: table });

    expect((await lineRows(anna.tabId))[1]!.sentAt).toBeNull();
  });
});

describe("A773 waiter request", () => {
  /** Every station waits for the pass and one printer serves every active station. */
  async function everyStationWaiting(run: (printerId: string) => Promise<void>) {
    const stations = v.db.all<{ id: string; active: number }>(
      sql`select id, active from kitchen_stations`,
    );
    const stationIds = stations.map((station) => station.id);
    const active = stations.filter((station) => station.active).map((station) => station.id);
    const printerId = await inTx(v, async (tx) => {
      await setStationsWaitForPass(tx, true, stationIds);
      const { id } = await createPrinter(tx, {
        name: `P-${randomUUID().slice(0, 8)}`,
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
      });
      for (const stationId of active)
        await attachPrinterToStation(tx, {
          stationId,
          printerId: id,
        });
      return id;
    });
    try {
      await run(printerId);
    } finally {
      await inTx(v, async (tx) => {
        await setStationsWaitForPass(tx, false, stationIds);
        for (const stationId of active)
          await detachPrinterFromStation(tx, { stationId, printerId });
      });
    }
  }

  const requestStamps = (orderId: string) =>
    inTx(v, (tx) =>
      tx
        .select({
          requestedAt: ticketItems.requestedAt,
          firedAt: ticketItems.firedAt,
          passControlled: ticketItems.passControlled,
        })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, orderId)),
    );

  it("requests a counter order's dish when it is seated at a free table and every station waits", async () => {
    const orderId = await counterOrder(v, TORTE);
    await everyStationWaiting(async (printerId) => {
      await move(
        orderId,
        { tableId: await v.table("Arrival table A773") },
        {
          submissionId: randomUUID(),
          partyId: null,
          otherPartyId: null,
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        },
      );

      expect(await requestStamps(orderId)).toEqual([
        { requestedAt: expect.any(String), firedAt: null, passControlled: true },
      ]);
      expect(printedBy(printerId)).toEqual([]);
    });
  });

  it("requests a counter order's dish when it joins a seated party and every station waits", async () => {
    const table = await v.table("Occupied table A773");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const annaTickets = await ticketsOf(anna.tabId);
    expect(annaTickets).toEqual([expect.objectContaining({ firedAt: expect.any(String) })]);
    const orderId = await counterOrder(v, TORTE);
    await everyStationWaiting(async (printerId) => {
      const result = await move(orderId, { tableId: table });

      expect(result).toEqual({ partyId: anna.partyId, billId: orderId });
      expect(await requestStamps(orderId)).toEqual([
        { requestedAt: expect.any(String), firedAt: null, passControlled: true },
      ]);
      expect(await ticketsOf(anna.tabId)).toEqual(annaTickets);
      expect(printedBy(printerId)).toEqual([]);
    });
  });
});

describe("a presented party bill leaves its party", () => {
  async function presentedSplit(label: string) {
    const anna = await seat(v, await v.table(`${label} A`));
    await orderGroups(anna.partyId, [
      { names: ["Burger", "Red wine bottle", "Flan"], release: "fire" },
    ]);
    const second = await splitOff(anna.partyId, anna.tabId, [2, 3]);
    await placeByHand(v, second);
    const lines = await lineRows(second);
    expect(lines.map((l) => l.groupId)).toEqual([expect.any(String), expect.any(String)]);
    return { anna, second, lines, tickets: await ticketsOf(second) };
  }

  it("keeps it presented, with every line's contents, at another party, taking that party's zone", async () => {
    const { second, lines, tickets } = await presentedSplit("Table presented 2");
    const lewisTable = await v.table("Terrace presented 2", terraceZone);
    const lewis = await seat(v, lewisTable);

    const result = await move(second, { tableId: lewisTable });

    expect(result).toEqual({ partyId: lewis.partyId, billId: second });
    expect((await billRow(v, second)).status).toBe("placed");
    const groupId = lastGroupOf(lewis.partyId);
    expect(await lineRows(second)).toEqual(lines.map((line) => ({ ...line, groupId })));
    expect(await ticketsOf(second)).toEqual(tickets);
    expect(await zoneOf(v, second)).toBe(terraceZone);
    expect(await openingBillOfParty(v, lewis.partyId)).toBe(lewis.tabId);
  });

  it("opens a new party at a free table on the presented bill, and its next order lands on a new bill the test helper makes, since a presented bill takes no orders", async () => {
    const { second, lines } = await presentedSplit("Table presented 4");
    const freeTable = await v.table("Table presented 4 free");

    const result = await move(second, { tableId: freeTable });

    expect(result.billId).toBe(second);
    expect(await partyAt(v, freeTable)).toBe(result.partyId);
    expect(await openingBillOfParty(v, result.partyId!)).toBe(second);
    expect((await billRow(v, second)).status).toBe("placed");
    const groupId = lastGroupOf(result.partyId!);
    expect(await lineRows(second)).toEqual(lines.map((line) => ({ ...line, groupId })));
    const { tabId } = await orderForParty(v, result.partyId!, ["Flan"]);
    expect(tabId).not.toBe(second);
    expect(await numbersOf(v, result.partyId!)).toEqual([
      [second, 1, null],
      [tabId, 2, null],
    ]);
    expect((await billRow(v, tabId)).status).toBe("open");
  });

  it("moves a presented bill's revision on, to another party, a free table or the counter", async () => {
    const toParty = await presentedSplit("Table presented 5");
    const lewisTable = await v.table("Table presented 5 L");
    await seat(v, lewisTable);
    const toFree = await presentedSplit("Table presented 6");
    const toCounter = await presentedSplit("Table presented 7");
    const before = [
      (await billRow(v, toParty.second)).revision,
      (await billRow(v, toFree.second)).revision,
      (await billRow(v, toCounter.second)).revision,
    ];

    await move(toParty.second, { tableId: lewisTable });
    await move(toFree.second, { tableId: await v.table("Table presented 6 free") });
    await move(toCounter.second, { counter: { zoneId: null } });

    const after = [
      await billRow(v, toParty.second),
      await billRow(v, toFree.second),
      await billRow(v, toCounter.second),
    ];
    expect(after.map((row) => row.status)).toEqual(["placed", "placed", "placed"]);
    expect(after.map((row) => row.revision)).toEqual(before.map((revision) => revision + 1));
  });

  it("keeps its label, frozen when it was presented, when it goes to the counter", async () => {
    const { anna, second, lines, tickets } = await presentedSplit("Table presented 3");
    const label = (await billRow(v, second)).label;
    await nameParty(v, anna.partyId, "Ann");

    const result = await move(second, { counter: { zoneId: v.counter.zoneId } });

    expect(result).toEqual({ partyId: null, billId: second });
    const row = await billRow(v, second);
    expect({ partyId: row.partyId, label: row.label, status: row.status }).toEqual({
      partyId: null,
      label,
      status: "placed",
    });
    expect(label).toBe("Table presented 3 A");
    expect(await lineRows(second)).toEqual(lines.map((line) => ({ ...line, groupId: null })));
    expect(await ticketsOf(second)).toEqual(tickets);
    expect(await zoneOf(v, second)).toBe(v.counter.zoneId);
  });
});

describe("MOVED notices", () => {
  async function sentSplit(label: string) {
    const anna = await seat(v, await v.table(`${label} A`));
    await order(v, anna.tabId, "Paella", "Burger", "Red wine bottle", "Water");
    const second = await splitOff(anna.partyId, anna.tabId, [2, 3, 4]);
    expect((await ticketsOf(second)).map((t) => t.firedAt !== null)).toEqual([true, true]);
    expect((await ticketsOf(anna.tabId)).map((t) => t.firedAt !== null)).toEqual([true]);
    return {
      anna,
      second,
      mainNotices: noticesOn([anna.tabId]),
      splitNotices: noticesOn([second]),
    };
  }

  it("seats the whole free joined group and prints its name", async () => {
    const { table } = await plannedZone(v, [
      { key: "chosen", label: "Table 7", place: { x: 20, y: 0 } },
      { key: "ten", label: "Table 10", place: { x: 40, y: 0 } },
      { key: "two", label: "Table 2" },
    ]);
    const { chosen, ten, two } = table as Record<"chosen" | "ten" | "two", string>;
    await inTx(v, async (tx) => {
      await writeMerge(tx, {
        movingId: ten,
        targetId: chosen,
        side: "right",
        seats: 8,
        free: true,
      });
      await writeMerge(tx, {
        movingId: two,
        targetId: chosen,
        side: "left",
        seats: 12,
        free: true,
      });
      await nameToday(tx, v.cfg, chosen, "The window group");
    });
    const source = await seat(v, await v.table("Table bill move source"));
    await order(v, source.tabId, "Burger", "Burger");
    const movedBill = await splitOff(source.partyId, source.tabId, [2]);
    const printerId = await printerFor(movedBill);

    const { partyId } = await move(movedBill, { tableId: chosen }, { otherPartyId: null });

    expect(await activeTablesOf(v, partyId!)).toEqual([chosen, two, ten]);
    const moveSlips = () =>
      printedBy(printerId).map((lines) => [
        lines[0],
        lines[1]!.split(" · ")[0],
        ...lines.slice(2, 4),
      ]);
    const movedOrder = (await billRow(v, movedBill)).orderNumber;
    const sourceOrder = (await billRow(v, source.tabId)).orderNumber;
    const route = ["De: Table bill move source", "A:  The window group"];
    const billSlip = ["*** MOVIDO ***", `Pedido ${movedOrder}`, ...route];
    expect(moveSlips()).toEqual([billSlip]);
    const [job] = await v.db.select().from(printJobs).where(eq(printJobs.printerId, printerId));
    expect(job!.reprintDocument).toMatchObject({
      version: 1,
      builder: "moved_slip",
      timeZone: "Europe/Madrid",
      input: {
        fromNumber: String(movedOrder),
        fromText: "Table bill move source",
        toText: "The window group",
        locale: "es-ES",
      },
    });

    const leaving = await commandFor(v, source.partyId);
    const receiving = await revisionOf(v, partyId!);
    const guests = await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, source.partyId, ten, {
        ...leaving,
        otherPartyId: partyId,
        expectedOtherPartyRevision: receiving,
      }),
    );

    expect(guests.partyId).toBe(partyId);
    expect((await billRow(v, source.tabId)).partyId).toBe(partyId);
    expect(await activeTablesOf(v, guests.partyId)).toEqual([chosen, two, ten]);
    expect(moveSlips()).toEqual([billSlip, ["*** MOVIDO ***", `Pedido ${sourceOrder}`, ...route]]);
  });

  it("tells the kitchen of each sent dish of a bill moved to another party, naming its tables", async () => {
    const { anna, second, mainNotices, splitNotices } = await sentSplit("Table notice 1");
    const lewisTable = await v.table("Table notice 7");
    await seat(v, lewisTable);

    await move(second, { tableId: lewisTable });

    expect(noticesOn([second])).toEqual([
      ...splitNotices,
      { working_order_id: second, kind: "moved", line_name: "BURG", moved_to: "Table notice 7" },
      { working_order_id: second, kind: "moved", line_name: "RED BTL", moved_to: "Table notice 7" },
    ]);
    expect(noticesOn([anna.tabId])).toEqual(mainNotices);
  });

  it("tells the kitchen of each sent dish of a bill moved to the counter, as the bill left its table", async () => {
    const { anna, second, mainNotices, splitNotices } = await sentSplit("Table notice 2");

    await move(second, { counter: { zoneId: v.counter.zoneId } });

    expect((await billRow(v, second)).label).toBe("Table notice 2 A");
    expect(noticesOn([second])).toEqual([
      ...splitNotices,
      { working_order_id: second, kind: "moved", line_name: "BURG", moved_to: null },
      { working_order_id: second, kind: "moved", line_name: "RED BTL", moved_to: null },
    ]);
    expect(noticesOn([anna.tabId])).toEqual(mainNotices);
  });

  it("tells the kitchen once of each sent dish of a bill moved to another party, which arrives as its own bill", async () => {
    const { anna, second, mainNotices } = await sentSplit("Table notice 4");
    const lewisTable = await v.table("Table notice 8");
    const lewis = await seat(v, lewisTable);
    await order(v, lewis.tabId, "Paella");
    const notices = noticesOn([second, lewis.tabId]);

    const result = await move(second, { tableId: lewisTable });

    expect(result).toEqual({ partyId: lewis.partyId, billId: second });
    expect(noticesOn([second, lewis.tabId])).toEqual([
      ...notices,
      { working_order_id: second, kind: "moved", line_name: "BURG", moved_to: "Table notice 8" },
      { working_order_id: second, kind: "moved", line_name: "RED BTL", moved_to: "Table notice 8" },
    ]);
    expect(noticesOn([anna.tabId])).toEqual(mainNotices);
  });

  it("tells the kitchen of each sent dish of a placed counter order moved into a party", async () => {
    const table = await v.table("Table notice 3");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Paella");
    const mainNotices = noticesOn([anna.tabId]);
    const placed = await placedCounterOrder("Burger", "Red wine bottle");
    expect((await ticketsOf(placed)).map((t) => t.firedAt !== null)).toEqual([true, true]);

    await move(placed, { tableId: table });

    expect(noticesOn([placed])).toEqual([
      { working_order_id: placed, kind: "moved", line_name: "BURG", moved_to: "Table notice 3" },
      { working_order_id: placed, kind: "moved", line_name: "RED BTL", moved_to: "Table notice 3" },
    ]);
    expect(noticesOn([anna.tabId])).toEqual(mainNotices);
  });

  it("prints a counter order moved into a party from the counter to the party's table, as the counter is gone", async () => {
    const table = await v.table("Table notice 5");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Paella");
    const placed = await placedCounterOrder("Burger");
    const printerId = await printerFor(placed);

    await move(placed, { tableId: table });

    expect(printedBy(printerId).map((lines) => lines.slice(0, 3))).toEqual([
      [
        "*** MOVIDO ***",
        expect.stringMatching(
          new RegExp(`^Pedido ${(await billRow(v, placed)).orderNumber} · .+ +\\d\\d:\\d\\d$`),
        ),
        "De: (mostrador) · A: Table notice 5",
      ],
    ]);
  });

  it("tells the kitchen nothing of a counter order delivered to a table, moved into the party there and kept separate: its table and name stay", async () => {
    const table = await v.table("Table notice 6");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Paella");
    const placed = await placedCounterOrder("Burger");
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ deliveryTableId: table }).where(eq(workingOrders.id, placed)),
    );
    const printerId = await printerFor(placed);

    await move(placed, { tableId: table });

    expect((await billRow(v, placed)).partyId).toBe(anna.partyId);
    expect(printedBy(printerId)).toEqual([]);
    expect(noticesOn([placed])).toEqual([]);
  });
});

describe("A803 no merge flag", () => {
  it("the answer is { partyId, billId } with no merged key, to a party, a free table and the counter", async () => {
    const table = await v.table("Table NM A");
    const free = await v.table("Table NM free");
    const anna = await seat(v, table);
    const lewis = await seat(v, await v.table("Table NM L"));
    await order(v, anna.tabId, "Paella", "Burger", "Red wine bottle", "Water");
    const toParty = await splitOff(anna.partyId, anna.tabId, [2]);
    const toFree = await splitOff(anna.partyId, anna.tabId, [3]);
    const toCounter = await splitOff(anna.partyId, anna.tabId, [4]);

    const atParty = await move(toParty, { tableId: (await activeTablesOf(v, lewis.partyId))[0]! });
    const atFree = await move(toFree, { tableId: free });
    const atCounter = await move(toCounter, { counter: { zoneId: v.counter.zoneId } });

    expect(atParty).toEqual({ partyId: lewis.partyId, billId: toParty });
    expect(atFree).toEqual({ partyId: await partyAt(v, free), billId: toFree });
    expect(atCounter).toEqual({ partyId: null, billId: toCounter });
  });
});

describe("two tills at once", () => {
  async function splitAtTwoTables(label: string) {
    const lewisTable = await v.table(`${label} L`);
    const anna = await seat(v, await v.table(`${label} A`));
    const lewis = await seat(v, lewisTable);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Paella");
    const second = await splitOff(anna.partyId, anna.tabId, [2]);
    return { anna, lewis, lewisTable, second };
  }

  for (const first of ["move", "merge"] as const) {
    it(`refuses the second of a move to another party and a merge back (${first} first)`, async () => {
      const { anna, lewis, lewisTable, second } = await splitAtTwoTables(`Table two ${first}`);
      const annaRead = await revisionOf(v, anna.partyId);
      const lewisRead = await revisionOf(v, lewis.partyId);
      const moveIt = () =>
        inTx(v, (tx) =>
          moveBill(
            tx,
            v.cfg,
            second,
            { tableId: lewisTable },
            {
              expectedPartyRevision: annaRead,
              otherPartyId: lewis.partyId,
              expectedOtherPartyRevision: lewisRead,
              operatorId: OPERATOR,
            },
          ),
        );
      const mergeIt = () =>
        inTx(v, (tx) =>
          mergeBills(tx, v.cfg, anna.tabId, second, {
            expectedPartyRevision: annaRead,
            operatorId: OPERATOR,
          }),
        );
      const [winner, loser] = first === "move" ? [moveIt, mergeIt] : [mergeIt, moveIt];

      await winner();
      const bills = [anna.tabId, lewis.tabId, second];
      const afterFirst = await snapshot([anna.partyId, lewis.partyId], bills);
      const error = await captureError(loser);

      expect(error).toMatchObject({
        code: "party.out_of_date",
        params: { partyId: anna.partyId, revision: annaRead + 1 },
      });
      expect(await snapshot([anna.partyId, lewis.partyId], bills)).toEqual(afterFirst);
      const row = await billRow(v, second);
      if (first === "move") expect(row.partyId).toBe(lewis.partyId);
      else expect(row.status).toBe("abandoned");
    });
  }

  for (const first of ["A", "B"] as const) {
    it(`refuses the second till's move of a counter order it read with no party (till ${first} first)`, async () => {
      const annaTable = await v.table(`Table bar ${first} A`);
      const lewisTable = await v.table(`Table bar ${first} L`);
      const anna = await seat(v, annaTable);
      const lewis = await seat(v, lewisTable);
      const orderId = await counterOrder(v, TORTE);
      const read = [await revisionOf(v, anna.partyId), await revisionOf(v, lewis.partyId)];
      const tillMoves = (tableId: string, otherPartyId: string, otherRevision: number) => () =>
        inTx(v, (tx) =>
          moveBill(
            tx,
            v.cfg,
            orderId,
            { tableId },
            {
              partyId: null,
              otherPartyId,
              expectedOtherPartyRevision: otherRevision,
              operatorId: OPERATOR,
            },
          ),
        );
      const tillA = tillMoves(annaTable, anna.partyId, read[0]!);
      const tillB = tillMoves(lewisTable, lewis.partyId, read[1]!);
      const [winner, loser, winnerParty] =
        first === "A" ? [tillA, tillB, anna.partyId] : [tillB, tillA, lewis.partyId];

      await winner();
      const bills = [anna.tabId, lewis.tabId, orderId];
      const afterFirst = await snapshot([anna.partyId, lewis.partyId], bills);
      const error = await captureError(loser);

      expect(error).toMatchObject({
        code: "party.out_of_date",
        params: { partyId: winnerParty, revision: await revisionOf(v, winnerParty) },
      });
      expect(await snapshot([anna.partyId, lewis.partyId], bills)).toEqual(afterFirst);
      expect((await billRow(v, orderId)).partyId).toBe(winnerParty);
    });

    it(`refuses the second till's move of a party's bill that the first took to the counter or another party (till ${first} first)`, async () => {
      const { anna, lewis, lewisTable, second } = await splitAtTwoTables(`Table return ${first}`);
      const read = {
        partyId: anna.partyId,
        expectedPartyRevision: await revisionOf(v, anna.partyId),
        operatorId: OPERATOR,
      };
      const lewisRead = await revisionOf(v, lewis.partyId);
      const toCounter = () =>
        inTx(v, (tx) => moveBill(tx, v.cfg, second, { counter: { zoneId: null } }, { ...read }));
      const toLewis = () =>
        inTx(v, (tx) =>
          moveBill(
            tx,
            v.cfg,
            second,
            { tableId: lewisTable },
            {
              ...read,
              otherPartyId: lewis.partyId,
              expectedOtherPartyRevision: lewisRead,
            },
          ),
        );
      const [winner, loser] = first === "A" ? [toCounter, toLewis] : [toLewis, toCounter];

      await winner();
      const bills = [anna.tabId, lewis.tabId, second];
      const afterFirst = await snapshot([anna.partyId, lewis.partyId], bills);
      const error = await captureError(loser);

      expect(error).toMatchObject({
        code: "party.out_of_date",
        params: { partyId: anna.partyId, revision: await revisionOf(v, anna.partyId) },
      });
      expect(await snapshot([anna.partyId, lewis.partyId], bills)).toEqual(afterFirst);
      expect((await billRow(v, second)).partyId).toBe(first === "A" ? null : lewis.partyId);
    });
  }

  for (const first of ["move", "payment"] as const) {
    it(`lets a payment of the receiving party's Bill 1 and the move both succeed (${first} first)`, async () => {
      const { anna, lewis, lewisTable, second } = await splitAtTwoTables(`Table payment ${first}`);
      const options: MoveBillOptions = {
        expectedPartyRevision: await revisionOf(v, anna.partyId),
        otherPartyId: lewis.partyId,
        expectedOtherPartyRevision: await revisionOf(v, lewis.partyId),
        operatorId: OPERATOR,
      };
      const moveIt = () =>
        inTx(v, (tx) => moveBill(tx, v.cfg, second, { tableId: lewisTable }, options));
      const payIt = () => pay(v, lewis.tabId, "20.00");

      if (first === "move") {
        await moveIt();
        await payIt();
      } else {
        await payIt();
        await moveIt();
      }

      expect((await billRow(v, lewis.tabId)).status).toBe("settled");
      expect(fiscalRecordCount(lewis.tabId)).toBe(1);
      const row = await billRow(v, second);
      expect({ partyId: row.partyId, status: row.status }).toEqual({
        partyId: lewis.partyId,
        status: "open",
      });
      expect((await linesOf(v, second)).map((l) => l.name)).toEqual(["Red wine bottle"]);
    });
  }
});

describe("the guests take their only unpaid bill to the counter (Review Focus 2)", () => {
  it("lets the party finish, its tables follow their departments' Needs clearing switch, and the counter bill is paid once", async () => {
    const table = await v.table("Table leaving");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    await move(anna.tabId, { counter: { zoneId: v.counter.zoneId } });
    const expectedPartyRevision = await revisionOf(v, anna.partyId);

    await inTx(v, (tx) => setNeedsClearingInEveryDepartment(tx, true));
    try {
      await inTx(v, (tx) =>
        finishTable(tx, { partyId: anna.partyId, expectedPartyRevision, operatorId: OPERATOR }),
      );
    } finally {
      await inTx(v, (tx) => setNeedsClearingInEveryDepartment(tx, false));
    }

    expect((await partyRow(v, anna.partyId)).state).toBe("closed");
    expect(await partyAt(v, table)).toBeNull();
    expect((await tableRow(v, table)).needsClearingSince).not.toBeNull();
    expect((await billRow(v, anna.tabId)).status).toBe("open");

    await pay(v, anna.tabId, "12.00");

    expect((await billRow(v, anna.tabId)).status).toBe("settled");
    expect(v.db.all(sql`select id from sales where working_order_id = ${anna.tabId}`)).toHaveLength(
      1,
    );
    expect(fiscalRecordCount(anna.tabId)).toBe(1);
  });
});

describe("A803 no main bill (move)", () => {
  it("a bill moved to a seated table with an untouched bill of the same service mode arrives as its own bill with the next number, and the receiving bill is unchanged", async () => {
    const anna = await seat(v, await v.table("Table A803 1"));
    const table = await v.table("Table A803 2");
    const lewis = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    await order(v, lewis.tabId, "Water");
    const checkId = await splitOff(anna.partyId, anna.tabId, [2]);
    const receivingBefore = await lineRows(lewis.tabId);
    const receivingRowBefore = await billRow(v, lewis.tabId);

    const result = await move(checkId, { tableId: table });

    expect(result).toEqual({ partyId: lewis.partyId, billId: checkId });
    const row = await billRow(v, checkId);
    expect({ partyId: row.partyId, status: row.status }).toEqual({
      partyId: lewis.partyId,
      status: "open",
    });
    expect((await linesOf(v, checkId)).map((l) => l.name)).toEqual(["Red wine bottle"]);
    expect(await lineRows(lewis.tabId)).toEqual(receivingBefore);
    expect(await billRow(v, lewis.tabId)).toEqual(receivingRowBefore);
    expect(await numbersOf(v, lewis.partyId)).toEqual([
      [lewis.tabId, 1, null],
      [checkId, 2, null],
    ]);
  });

  it("a party's first bill can move away while it holds other unpaid bills", async () => {
    const table = await v.table("Table A803 3");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger", "Red wine bottle");
    const second = await splitOff(anna.partyId, anna.tabId, [2]);

    const result = await move(anna.tabId, { counter: { zoneId: v.counter.zoneId } });

    expect(result).toEqual({ partyId: null, billId: anna.tabId });
    expect((await billRow(v, anna.tabId)).partyId).toBeNull();
    const kept = await billRow(v, second);
    expect({ partyId: kept.partyId, status: kept.status }).toEqual({
      partyId: anna.partyId,
      status: "open",
    });
    expect((await linesOf(v, second)).map((l) => l.name)).toEqual(["Red wine bottle"]);
    expect(await activeTablesOf(v, anna.partyId)).toEqual([table]);
  });

  it("a counter order moved to a seated table stays its own bill", async () => {
    const table = await v.table("Table A803 4");
    const anna = await seat(v, table);
    await order(v, anna.tabId, "Burger");
    const orderId = await counterOrder(v, TORTE);

    const result = await move(orderId, { tableId: table });

    expect(result).toEqual({ partyId: anna.partyId, billId: orderId });
    const row = await billRow(v, orderId);
    expect({ partyId: row.partyId, status: row.status }).toEqual({
      partyId: anna.partyId,
      status: "open",
    });
    expect((await linesOf(v, anna.tabId)).map((l) => l.name)).toEqual(["Burger"]);
    expect((await linesOf(v, orderId)).map((l) => l.name)).toEqual(["Torte"]);
    expect(await numbersOf(v, anna.partyId)).toEqual([
      [anna.tabId, 1, null],
      [orderId, 2, null],
    ]);
  });
});

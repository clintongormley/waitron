import { TORTE } from "./testing/venue-dessert.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { KITCHEN_LATE_SEND_WORDS } from "./i18n/kitchen-late-send.js";
import { readWholePortionLines } from "./order-portions.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { addGroupedTabRound, addTabRound } from "./testing/order-writer-fixture.js";
import { updateHeldOrder } from "./testing/order-writer-fixture.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  insertInChunks,
  orderEvents,
  orderGroups,
  captureError,
  tableMerges,
  kitchenStations,
  parties,
  partyTables,
  printJobs,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
  diningTables,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { seedNode, seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import {
  assignMenuToVenue,
  assignProductUnit,
  createMenu,
  createCategory,
  createProduct,
  units,
} from "@waitron/menu";
import { centsToDecimal, decimalToCents, nodeId as brandNodeId, jobOrigin } from "@waitron/shared";
import type { OriginConfig } from "./trading-context.js";

import { createTable } from "./testing/live-table.js";
import { listStationQueues } from "./working-order-station-queue.js";
import { moveOrderLines } from "./working-order-transfer.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { createPrinter } from "@waitron/printing";
import { kitchenNotices, setRoutingCell } from "@waitron/venue-service";
import { createStation, updateStation } from "./kitchen.js";
import { setStationPrinting } from "./testing/station-printing.js";

import { placeGroupedRound, placeGroups } from "./testing/group-submit-fixture.js";
import { attachPrinterToStation } from "./station-printers.js";
import { movedSlip, printedLines, timedHeading } from "./testing/decode-ticket.js";
import {
  OPERATOR,
  activeTablesOf,
  billRow,
  commandFor,
  inTx,
  join,
  nameParty,
  nextMillisecond,
  order,
  orderForParty,
  partyRow,
  pay,
  paymentsOf,
  revisionOf,
  seatWithNoAllergies as seat,
  setupPartyVenue,
  split,
  type PartyVenue,
} from "./testing/party-venue.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";
import { openPartyTab, serveLine } from "./testing/serve-line.js";
import {
  joinTables,
  combineParties,
  moveGuests,
  splitTable,
  type SplitSelection,
} from "./testing/table-action-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { discardDraft, readDrafts, type BillEditExpected } from "./order-drafts.js";
import { saveDraftForTest as saveDraft } from "./testing/draft-command-fixture.js";
import { finishTable } from "./testing/party-close-fixture.js";
import { numbersOf as billNumbersOf } from "./testing/bill-identities.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { mergeBills, moveDishes, splitBill, transferItems } from "./testing/bill-action-fixture.js";
import { fireGroup } from "./order-group-release.js";
import { recordHeldPaper } from "./order-group-hold-paper.js";
import { insertPartyBill } from "./parties.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import { enqueueMovedSlipsFor } from "./kitchen-ticket-moves.js";
import { readPartiesSentWork } from "./kitchen-ticket-paper.js";
import {
  enqueueCorrectionSlips,
  enqueueOrderKitchenNoteChange,
} from "./kitchen-ticket-corrections.js";

/** Merge bills of `from` into `into` at `partyId`, in the caller's transaction, as staff do. */
async function mergeInTx(
  tx: Transaction,
  v: PartyVenue,
  partyId: string,
  into: string,
  from: string,
) {
  const [party] = await tx
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return mergeBills(tx, v.cfg, into, from, {
    partyId,
    expectedPartyRevision: party!.revision,
    operatorId: OPERATOR,
  });
}

const LOCALE = "es-ES";
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

interface Seeded {
  cfg: OriginConfig;
  coffeeId: string;
  waterId: string;
  /** "Bacon" — sold only as another dish's extra here, so a child line's product id can never be
   *  mistaken for a dish's. */
  baconId: string;
}

async function setupVenue(): Promise<Seeded> {
  await seedTaxpayer(db);
  // Through the table definition rather than raw SQL: `units.id` is a `$defaultFn` generator a raw insert never reaches.
  await db.insert(units).values([
    {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      seedKey: "each",
      name: { en: "each" },
      abbreviation: { en: "ea" },
      precision: 0,
      hardwareUnit: null,
    },
    {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      seedKey: "kg",
      name: { en: "kg" },
      abbreviation: { en: "kg" },
      precision: 3,
      hardwareUnit: "kg",
    },
  ]);
  await seedVenue(db, {
    name: "Bar",
    invoiceLocales: [LOCALE],
  });
  const nodeId = await seedNode(db);
  const cfg: OriginConfig = {
    origin: jobOrigin("dashboard"),
    nodeId: brandNodeId(nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const { coffeeId, waterId, baconId } = await withTransaction(db, async (tx) => {
    const cat = await createMenu(tx, { name: "Daily menu" });
    const drinksCategory = await createCategory(tx, { name: "Drinks" });
    const coffee = await createProduct(tx, {
      categoryId: drinksCategory.id,
      name: "Coffee",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    const water = await createProduct(tx, {
      categoryId: drinksCategory.id,
      name: "Water",
      pricingUnit: "each",
      unitPrice: "2.00",
    });
    const bacon = await createProduct(tx, {
      categoryId: drinksCategory.id,
      name: "Bacon",
      pricingUnit: "each",
      unitPrice: "0.50",
    });
    await assignMenuToVenue(tx, cat.id);
    return { coffeeId: coffee.id, waterId: water.id, baconId: bacon.id };
  });
  offersByCfg.set(cfg, await withTransaction(db, (tx) => offerProducts(tx, { zone: "tables" })));
  return { cfg, coffeeId, waterId, baconId };
}

/** Each venue's offers in its tables zone, keyed by the venue's config so call sites pass only `cfg`. */
const offersByCfg = new WeakMap<OriginConfig, ZoneOffers>();
function offersOf(cfg: OriginConfig): ZoneOffers {
  return offersByCfg.get(cfg)!;
}

function asApp<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(db, async (tx) => {
    return fn(tx);
  });
}

/** Create one active dining table in the venue's tables zone; returns its id. */
async function seedTable(cfg: OriginConfig, label: string): Promise<string> {
  const zoneId = offersOf(cfg).zoneId;
  return asApp((tx) => createTable(tx, { label, zoneId }).then((r) => r.id));
}

/** Open a tab on a table with the given lines; returns the tab (working_order) id. */
async function openTabOn(
  cfg: OriginConfig,
  tableId: string,
  lines: { productId: string; quantity: string }[],
): Promise<string> {
  return asApp((tx) =>
    openPartyTab(tx, cfg, { tableId, lines: offersOf(cfg).toOfferLines(lines) }).then(
      (r) => r.tabId,
    ),
  );
}

/** A tab's lines as { lineNo, productId, unitPriceGross }, in line_no order — owner read. */
async function linesOf(
  tabId: string,
): Promise<{ id: string; lineNo: number; productId: string | null; gross: string }[]> {
  const rows = await db
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      productId: workingOrderLines.productId,
      gross: workingOrderLines.unitPriceGross,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, tabId))
    .orderBy(workingOrderLines.lineNo);
  // `unit_price_gross` stores a count of whole cents; the helper hands back the locked AMOUNT.
  return rows.map((row) => ({ ...row, gross: centsToDecimal(row.gross) }));
}

describe("moveOrderLines", () => {
  it("moves ALL lines from one open tab to another, appended at the next line_no, source emptied", async () => {
    const { cfg, coffeeId, waterId } = await setupVenue();
    const t1 = await seedTable(cfg, "M1");
    const t2 = await seedTable(cfg, "M2");
    const from = await openTabOn(cfg, t1, [{ productId: coffeeId, quantity: "1" }]);
    const to = await openTabOn(cfg, t2, [{ productId: waterId, quantity: "1" }]);
    const sourceLineId = (await linesOf(from))[0]!.id;

    await asApp((tx) => moveOrderLines(tx, cfg, from, to, undefined));

    const dest = await linesOf(to);
    expect(dest).toHaveLength(2);
    expect(dest.map((l) => l.lineNo)).toEqual([1, 2]);
    expect(dest.find((l) => l.productId === coffeeId)?.gross).toBe("1.50");
    expect(dest.find((l) => l.productId === coffeeId)?.id).toBe(sourceLineId);
    expect(await linesOf(from)).toHaveLength(0);
  });

  it("rolls back the move if one selected line cannot be updated", async () => {
    const { cfg, coffeeId, waterId } = await setupVenue();
    const from = await openTabOn(cfg, await seedTable(cfg, "R1"), [
      { productId: coffeeId, quantity: "1" },
      { productId: waterId, quantity: "1" },
    ]);
    const to = await openTabOn(cfg, await seedTable(cfg, "R2"), []);
    const original = await linesOf(from);

    await expect(
      asApp(async (tx) => {
        tx.run(sql`create temp trigger skip_second before update of working_order_id
          on working_order_lines when old.line_no = 2 begin select raise(ignore); end`);
        return moveOrderLines(tx, cfg, from, to, undefined);
      }),
    ).rejects.toMatchObject({
      code: "tab.line_not_found",
      params: { tabId: from, lineId: original[1]!.id },
    });
    expect(await linesOf(from)).toEqual(original);
    expect(await linesOf(to)).toEqual([]);
  });

  it("moves only the NAMED subset, leaving the rest on the source", async () => {
    const { cfg, coffeeId, waterId } = await setupVenue();
    const t1 = await seedTable(cfg, "S1");
    const t2 = await seedTable(cfg, "S2");
    const from = await openTabOn(cfg, t1, [
      { productId: coffeeId, quantity: "1" },
      { productId: waterId, quantity: "1" },
    ]);
    const to = await openTabOn(cfg, t2, []);

    await asApp((tx) => moveOrderLines(tx, cfg, from, to, [2]));

    expect(await linesOf(to)).toHaveLength(1);
    expect((await linesOf(to))[0]!.productId).toBe(waterId);
    const remaining = await linesOf(from);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.productId).toBe(coffeeId);
  });

  it("moving from an EMPTY tab is a no-op (the empty-source guard), no error", async () => {
    const { cfg, waterId } = await setupVenue();
    const t1 = await seedTable(cfg, "E1");
    const t2 = await seedTable(cfg, "E2");
    const from = await openTabOn(cfg, t1, []); // empty tab
    const to = await openTabOn(cfg, t2, [{ productId: waterId, quantity: "1" }]);

    await asApp((tx) => moveOrderLines(tx, cfg, from, to, undefined));
    expect(await linesOf(to)).toHaveLength(1); // unchanged
  });

  it("refuses a non-open source or destination (tab.not_open)", async () => {
    const { cfg, coffeeId } = await setupVenue();
    const t1 = await seedTable(cfg, "N1");
    const t2 = await seedTable(cfg, "N2");
    const from = await openTabOn(cfg, t1, [{ productId: coffeeId, quantity: "1" }]);
    const to = await openTabOn(cfg, t2, []);
    // Abandon the destination (owner write, fixture setup).
    await db.execute(sql`update working_orders set status = 'abandoned' where id = ${to}`);
    await expect(asApp((tx) => moveOrderLines(tx, cfg, from, to, undefined))).rejects.toMatchObject(
      {
        code: "tab.not_open",
        params: { tabId: to },
      },
    );
    await expect(asApp((tx) => moveOrderLines(tx, cfg, to, from, undefined))).rejects.toMatchObject(
      {
        code: "tab.not_open",
        params: { tabId: to },
      },
    );
    expect(await linesOf(from)).toHaveLength(1);
  });

  it("refuses a self-transfer (fromTabId === toTabId) with tab.merge_self and leaves the lines intact", async () => {
    const { cfg, coffeeId, waterId } = await setupVenue();
    const t = await seedTable(cfg, "ST");
    const tab = await openTabOn(cfg, t, [
      { productId: coffeeId, quantity: "1" },
      { productId: waterId, quantity: "1" },
    ]);
    // `mergeBills` guards this at its own top, but `moveOrderLines` is exported and must self-guard:
    // a "move all" onto itself would wipe the tab.
    await expect(asApp((tx) => moveOrderLines(tx, cfg, tab, tab, undefined))).rejects.toMatchObject(
      {
        code: "tab.merge_self",
        params: { tabId: tab },
      },
    );
    // The guard fires BEFORE any read/write, so the tab still holds both original lines.
    expect(await linesOf(tab)).toHaveLength(2);
  });
});

/** The kitchen notices recorded against the bills, oldest first. */
async function noticesOf(billIds: string[]) {
  return db
    .select({
      workingOrderId: kitchenNotices.workingOrderId,
      kind: kitchenNotices.kind,
      lineName: kitchenNotices.lineName,
      movedTo: kitchenNotices.movedTo,
    })
    .from(kitchenNotices)
    .where(inArray(kitchenNotices.workingOrderId, billIds))
    .orderBy(kitchenNotices.createdAt, sql`rowid`);
}

/** Each notice as its dish, bill and destination, sorted by dish, a duplicate kept. */
function byDish(notices: Awaited<ReturnType<typeof noticesOf>>): [string, string, string | null][] {
  return notices
    .map((n): [string, string, string | null] => [n.lineName, n.workingOrderId, n.movedTo])
    .sort(([a], [b]) => a.localeCompare(b));
}

/** One held dish added to the bill: the kitchen has not been sent it. */
async function holdOne(v: PartyVenue, billId: string, name: string): Promise<void> {
  await inTx(v, (tx) =>
    addTabRound(tx, v.cfg, billId, [{ menuItemId: v.item(name), quantity: "1", hold: true }]),
  );
}

/** A printer on the venue's default station; returns its id. */
async function kitchenPrinter(v: PartyVenue): Promise<string> {
  return inTx(v, async (tx) => {
    const [station] = await tx
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(sql`true`);
    const { id } = await createPrinter(tx, {
      name: "Kitchen",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    await attachPrinterToStation(tx, {
      stationId: station!.id,
      printerId: id,
    });
    return id;
  });
}

/** Each job the printer was sent, as its printed lines joined, oldest first. */
async function printedBy(printerId: string): Promise<string[]> {
  const jobs = await db
    .select({ payload: printJobs.payload })
    .from(printJobs)
    .where(eq(printJobs.printerId, printerId))
    .orderBy(sql`rowid`);
  return jobs.map((job) => printedLines(job.payload).join("\n"));
}

/**
 * Spec decision 9 and §8: a party's slips name its tables together, so a table action that changes
 * them changes the destination of the sent dishes on every bill of the party.
 */
describe("a table action tells the kitchen of every bill of the party", () => {
  it("tells the kitchen nothing of a party that joins a free table: no bill lost a table or a name", async () => {
    const v = await setupPartyVenue(db);
    const table4 = await v.table("Table 4");
    const table5 = await v.table("Table 5");
    const { partyId, tabId } = await seat(v, table4);
    await orderForParty(v, partyId, ["Burger"], tabId);
    await orderForParty(v, partyId, ["Red wine bottle"], tabId);
    const checkId = await split(v, partyId, tabId, [2]);
    await holdOne(v, tabId, "Water");
    const before = await noticesOf([tabId, checkId]);

    await join(v, partyId, table5);

    expect((await noticesOf([tabId, checkId])).slice(before.length)).toEqual([]);
  });

  it("tells the kitchen where each bill goes when a table leaves", async () => {
    const v = await setupPartyVenue(db);
    const printerId = await kitchenPrinter(v);
    const table4 = await v.table("Table 4");
    const table5 = await v.table("Table 5");
    const { partyId, tabId } = await seat(v, table4);
    await join(v, partyId, table5);
    await orderForParty(v, partyId, ["Burger", "Red wine bottle", "Flan"], tabId);
    const checkId = await split(v, partyId, tabId, [2]);
    const newTabId = await split(v, partyId, tabId, [1]);
    const command = await commandFor(v, partyId);
    const before = await noticesOf([tabId, checkId, newTabId]);
    const printed = (await printedBy(printerId)).length;

    await inTx(v, (tx) => splitTable(tx, v.cfg, partyId, table5, newTabId, command));

    const notices = (await noticesOf([tabId, checkId, newTabId])).slice(before.length);
    expect(byDish(notices)).toEqual([
      ["BURG", newTabId, "Table 5"],
      ["FLAN", tabId, "Table 4"],
      ["RED BTL", checkId, "Table 4"],
    ]);
    const slips = (await printedBy(printerId))
      .slice(printed)
      .filter((slip) => slip.includes("*** MOVIDO ***"));
    expect(slips.map((slip) => slip.split("\n").slice(2, 3))).toEqual([
      ["De: Table 4, Table 5 · A: Table 5"],
      ["De: Table 4, Table 5 · A: Table 4"],
      ["De: Table 4, Table 5 · A: Table 4"],
    ]);
  });

  it("names the remaining table when an empty table leaves", async () => {
    const v = await setupPartyVenue(db);
    const table4 = await v.table("Table 4");
    const table5 = await v.table("Table 5");
    const { partyId, tabId } = await seat(v, table4);
    await join(v, partyId, table5);
    await orderForParty(v, partyId, ["Burger"], tabId);
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => splitTable(tx, v.cfg, partyId, table5, null, command));

    expect(await noticesOf([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 4" },
    ]);
  });

  it("tells the kitchen of every bill of a party whose tab moves to another table", async () => {
    const v = await setupPartyVenue(db);
    const table4 = await v.table("Table 4");
    const table5 = await v.table("Table 5");
    const table9 = await v.table("Table 9");
    const { partyId, tabId } = await seat(v, table4);
    await join(v, partyId, table5);
    await orderForParty(v, partyId, ["Burger", "Red wine bottle"], tabId);
    const checkId = await split(v, partyId, tabId, [2]);
    const command = await commandFor(v, partyId);
    const before = await noticesOf([tabId, checkId]);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table9, { ...command, otherPartyId: null }),
    );

    const notices = (await noticesOf([tabId, checkId])).slice(before.length);
    expect(byDish(notices)).toEqual([
      ["BURG", tabId, "Table 9"],
      ["RED BTL", checkId, "Table 9"],
    ]);
  });

  it("tells the kitchen nothing of the bills of a party that takes in another party's table, and of the bill merged in only that its dishes are on another order", async () => {
    const v = await setupPartyVenue(db);
    const table4 = await v.table("Table 4");
    const table7 = await v.table("Table 7");
    const anna = await seat(v, table4);
    await orderForParty(v, anna.partyId, ["Burger", "Red wine bottle"], anna.tabId);
    const checkId = await split(v, anna.partyId, anna.tabId, [2]);
    await nextMillisecond();
    const other = await seat(v, table7);
    await orderForParty(v, other.partyId, ["Flan"], other.tabId);
    const expectedPartyRevision = await revisionOf(v, anna.partyId);
    const expectedOtherPartyRevision = await revisionOf(v, other.partyId);
    const before = await noticesOf([anna.tabId, checkId, other.tabId]);
    await nextMillisecond();

    await inTx(v, async (tx) => {
      await joinTables(tx, v.cfg, anna.partyId, table7, {
        expectedPartyRevision,
        otherPartyId: other.partyId,
        expectedOtherPartyRevision,
        operatorId: OPERATOR,
      });
      await mergeInTx(tx, v, anna.partyId, anna.tabId, other.tabId);
    });

    expect(await noticesOf([anna.tabId, checkId, other.tabId])).toEqual([
      ...before,
      { workingOrderId: anna.tabId, kind: "moved", lineName: "FLAN", movedTo: "Table 4, Table 7" },
    ]);
  });

  it("tells the kitchen nothing of the bills of the party taken in, which all stay their own and keep their table and name", async () => {
    const v = await setupPartyVenue(db);
    const table4 = await v.table("Table 4");
    const table7 = await v.table("Table 7");
    const anna = await seat(v, table4);
    await nextMillisecond();
    const other = await seat(v, table7);
    await orderForParty(v, other.partyId, ["Flan", TORTE], other.tabId);
    const otherCheckId = await split(v, other.partyId, other.tabId, [2]);
    const expectedPartyRevision = await revisionOf(v, anna.partyId);
    const expectedOtherPartyRevision = await revisionOf(v, other.partyId);
    const before = await noticesOf([anna.tabId, other.tabId, otherCheckId]);
    await nextMillisecond();

    await inTx(v, (tx) =>
      joinTables(tx, v.cfg, anna.partyId, table7, {
        expectedPartyRevision,
        otherPartyId: other.partyId,
        expectedOtherPartyRevision,
        operatorId: OPERATOR,
      }),
    );

    expect(await noticesOf([anna.tabId, other.tabId, otherCheckId])).toEqual(before);
    for (const kept of [other.tabId, otherCheckId])
      expect(await billRow(v, kept)).toMatchObject({ status: "open", partyId: anna.partyId });
  });
});

/**
 * A station named `name` with its own printer, taking each of `dishes`; returns the printer's id.
 */
async function stationWithPrinter(v: PartyVenue, name: string, dishes: string[]): Promise<string> {
  return inTx(v, async (tx) => {
    const station = await createStation(tx, { name });
    const { id } = await createPrinter(tx, {
      name: `${name} printer`,
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    await attachPrinterToStation(tx, {
      stationId: station.id,
      printerId: id,
    });
    for (const dish of dishes)
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: v.productId(dish) }, zoneId: null },
        { kind: "station", stationId: station.id },
      );
    return id;
  });
}

/** The id of the active station named `name`. */
async function activeStationId(tx: Transaction, name: string): Promise<string> {
  const [row] = await tx
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(and(eq(kitchenStations.name, name), eq(kitchenStations.active, true)));
  return row!.id;
}

describe("a MOVED slip per order per station", () => {
  it("lists only the dish still to serve when the party moves tables", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 11"));
    const destination = await v.table("Table 12");
    await order(v, tabId, "Burger");
    await order(v, tabId, "Paella");
    await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, 1));
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, destination, { ...command, otherPartyId: null }),
    );

    expect((await slipsSince(grill, before)).map((slip) => slip.slice(3))).toEqual([
      ["PAELLA × 1", ""],
    ]);
  });

  it("prints one slip for each order at each station, listing that order's dishes there", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const desserts = await stationWithPrinter(v, "Desserts", ["Flan"]);
    const table11 = await v.table("Table 11");
    const table12 = await v.table("Table 12");
    const { partyId, tabId } = await seat(v, table11);
    await nameParty(v, partyId, "Ann");
    await inTx(v, (tx) =>
      placeGroupedRound(
        tx,
        v.cfg,
        { partyId, tabId },
        {
          lines: [
            { menuItemId: v.item("Burger"), quantity: "2" },
            { menuItemId: v.item("Paella"), quantity: "1" },
            { menuItemId: v.item("Flan"), quantity: "1" },
            { menuItemId: v.item("Burger"), quantity: "1" },
          ],
          release: "fire",
        },
        OPERATOR,
      ),
    );
    const checkId = await split(v, partyId, tabId, [4]);
    const numbers = await db
      .select({ id: workingOrders.id, orderNumber: workingOrders.orderNumber })
      .from(workingOrders)
      .where(inArray(workingOrders.id, [tabId, checkId]));
    const numberOf = (id: string) => numbers.find((row) => row.id === id)!.orderNumber;
    const grillBefore = (await printedBy(grill)).length;
    const dessertsBefore = (await printedBy(desserts)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table12, { ...command, otherPartyId: null }),
    );

    const slip = (orderNumber: number, dishes: string[], station: string) =>
      movedSlip(station, `Pedido ${orderNumber} · Ann`, "Table 11", "Table 12", dishes);
    const [dessertMove] = (
      await db.select().from(printJobs).where(eq(printJobs.printerId, desserts))
    ).slice(dessertsBefore);
    expect(dessertMove!.reprintDocument).toMatchObject({
      version: 1,
      builder: "moved_slip",
      input: { stationName: "Desserts", partyName: "Ann", items: [{ name: "FLAN" }] },
    });
    const grillSlips = (await printedBy(grill)).slice(grillBefore);
    const dessertsSlips = (await printedBy(desserts)).slice(dessertsBefore);
    expect(grillSlips.map((text) => text.split("\n"))).toEqual(
      expect.arrayContaining([
        slip(numberOf(tabId), ["BURG × 2", "PAELLA × 1"], "Grill"),
        slip(numberOf(checkId), ["BURG × 1"], "Grill"),
      ]),
    );
    expect(grillSlips).toHaveLength(2);
    expect(dessertsSlips.map((text) => text.split("\n"))).toEqual([
      slip(numberOf(tabId), ["FLAN × 1"], "Desserts"),
    ]);
  });

  it("lists a station's dishes as its tickets do: group-less ones first, then group by group", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const table15 = await v.table("Table 15");
    const table16 = await v.table("Table 16");
    const { partyId, tabId } = await seat(v, table15);
    await orderForParty(v, partyId, ["Burger"], tabId);
    await orderForParty(v, partyId, ["Paella"], tabId);
    await order(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table16, { ...command, otherPartyId: null }),
    );

    const slips = (await printedBy(grill)).slice(before).map((text) => text.split("\n"));
    expect(slips).toHaveLength(1);
    expect(slips[0]!.slice(3)).toEqual([
      "BURG × 1",
      `${kitchenTicketWords("es").group} 1`,
      "BURG × 1",
      `${kitchenTicketWords("es").group} 2`,
      "PAELLA × 1",
      "",
    ]);
  });

  it("names the party a bill moved to the counter left, and words the counter", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table13 = await v.table("Table 13");
    const { partyId, tabId } = await seat(v, table13);
    await nameParty(v, partyId, "Ann");
    await order(v, tabId, "Paella", "Burger");
    const second = await split(v, partyId, tabId, [2]);
    const number = (
      await db
        .select({ orderNumber: workingOrders.orderNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, second))
    )[0]!.orderNumber;
    const before = (await printedBy(grill)).length;
    const expectedPartyRevision = await revisionOf(v, partyId);

    await inTx(v, (tx) =>
      moveBill(
        tx,
        v.cfg,
        second,
        { counter: { zoneId: v.counter.zoneId } },
        { operatorId: OPERATOR, expectedPartyRevision },
      ),
    );

    const slips = (await printedBy(grill)).slice(before).map((text) => text.split("\n"));
    expect(slips.map((lines) => lines.slice(0, 3))).toEqual([
      [
        "*** MOVIDO ***",
        timedHeading(`Pedido ${number} · Ann · Grill`),
        "De: Table 13 · A: (mostrador)",
      ],
    ]);
  });

  it("names the party a kept bill's party was merged into", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table21 = await v.table("Table 21");
    const table22 = await v.table("Table 22");
    const anna = await seat(v, table21);
    await nameParty(v, anna.partyId, "Ann");
    await nextMillisecond();
    const lewis = await seat(v, table22);
    await nameParty(v, lewis.partyId, "Luke");
    await order(v, anna.tabId, "Burger");
    await pay(v, anna.tabId, "12.00");
    const number = (
      await db
        .select({ orderNumber: workingOrders.orderNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, anna.tabId))
    )[0]!.orderNumber;
    const before = (await printedBy(grill)).length;
    const expectedPartyRevision = await revisionOf(v, anna.partyId);
    const expectedOtherPartyRevision = await revisionOf(v, lewis.partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, anna.partyId, table22, {
        expectedPartyRevision,
        otherPartyId: lewis.partyId,
        expectedOtherPartyRevision,
        operatorId: OPERATOR,
      }),
    );

    const slips = (await printedBy(grill)).slice(before).map((text) => text.split("\n"));
    expect(slips.map((lines) => lines.slice(0, 3))).toEqual([
      [
        "*** MOVIDO ***",
        timedHeading(`Pedido ${number} · Luke · Grill`),
        "De: Table 21 · A: Table 22",
      ],
    ]);
  });
});

/** Puts the tables into one of today's groups, named `name`. */
async function group(v: PartyVenue, name: string, tableIds: string[]): Promise<void> {
  await inTx(v, async (tx) => {
    const [row] = await tx
      .insert(tableMerges)
      .values({ zoneId: v.tables.zoneId, seats: 8, name })
      .returning({ id: tableMerges.id });
    for (const tableId of tableIds)
      await tx
        .update(diningTables)
        .set({ mergeId: row!.id, mergeBeforeX: 0, mergeBeforeY: 0, mergeBeforeRotation: 0 })
        .where(eq(diningTables.id, tableId));
  });
}

describe("when a MOVED slip prints: a table or a place name lost (§3)", () => {
  it("a free table joined prints nothing and records no notice: no table and no name is lost (row 6)", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table71 = await v.table("Table 71");
    const table72 = await v.table("Table 72");
    const { partyId, tabId } = await seat(v, table71);
    await order(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    const notices = await noticesOf([tabId]);

    await join(v, partyId, table72);

    expect((await printedBy(grill)).slice(before)).toEqual([]);
    expect(await noticesOf([tabId])).toEqual(notices);
  });

  it("prints a slip per staying bill when no bill leaves", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table51 = await v.table("Table 51");
    const table52 = await v.table("Table 52");
    const { partyId, tabId } = await seat(v, table51);
    await join(v, partyId, table52);
    await order(v, tabId, "Burger", "Burger");
    const second = await split(v, partyId, tabId, [2]);
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => splitTable(tx, v.cfg, partyId, table52, null, command));

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await justOrderLine(tabId), "Table 51, Table 52", "Table 51", [
        "BURG × 1",
      ]),
      movedSlip("Grill", await justOrderLine(second), "Table 51, Table 52", "Table 51", [
        "BURG × 1",
      ]),
    ]);
  });

  it("a bill moved between two parties in the group Terrace names each side's table in brackets (row 12b)", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table77 = await v.table("Table 77");
    const table78 = await v.table("Table 78");
    const { partyId, tabId } = await seat(v, table77);
    const receiver = await seat(v, table78);
    // Seat both parties first so the fixture can put them at separate tables in one group.
    await group(v, "Terrace", [table77, table78]);
    await order(v, tabId, "Paella", "Burger");
    const second = await split(v, partyId, tabId, [2]);
    const before = (await printedBy(grill)).length;
    const expectedPartyRevision = await revisionOf(v, partyId);
    const expectedOtherPartyRevision = await revisionOf(v, receiver.partyId);

    await inTx(v, (tx) =>
      moveBill(
        tx,
        v.cfg,
        second,
        { tableId: table78 },
        {
          operatorId: OPERATOR,
          expectedPartyRevision,
          otherPartyId: receiver.partyId,
          expectedOtherPartyRevision,
        },
      ),
    );

    const slips = (await printedBy(grill)).slice(before).map((text) => text.split("\n"));
    expect(slips.map((lines) => lines.slice(2, 4))).toEqual([
      ["De: Terrace (Table 77)", "A:  Terrace (Table 78)"],
    ]);
    // The first is the split's, on the same tables; the second the move's, the slip's To text.
    expect((await noticesOf([second])).map((n) => n.movedTo)).toEqual([
      "Terrace",
      "Terrace (Table 78)",
    ]);
  });
});

/** Each bill's order number, keyed by bill. */
async function numbersOf(billIds: string[]): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: workingOrders.id, orderNumber: workingOrders.orderNumber })
    .from(workingOrders)
    .where(inArray(workingOrders.id, billIds));
  return new Map(rows.map((row) => [row.id, row.orderNumber]));
}

/** The jobs the printer was sent from `from` on, each as its printed lines. */
async function slipsSince(printerId: string, from: number): Promise<string[][]> {
  return (await printedBy(printerId)).slice(from).map((text) => text.split("\n"));
}

describe("when a MOVED slip prints: the dishes are on an order with another number (§3 (c))", () => {
  it("a join of another party's table prints nothing, every order keeping its number; Merge bills afterwards prints the merged-in order's dishes at Table 73, Table 74, and nothing for the surviving order (row 7)", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const table73 = await v.table("Table 73");
    const table74 = await v.table("Table 74");
    const anna = await seat(v, table73);
    await order(v, anna.tabId, "Burger");
    await nextMillisecond();
    const lewis = await seat(v, table74);
    await order(v, lewis.tabId, "Paella");
    const numbers = await numbersOf([anna.tabId, lewis.tabId]);
    const before = (await printedBy(grill)).length;
    const expectedPartyRevision = await revisionOf(v, anna.partyId);
    const expectedOtherPartyRevision = await revisionOf(v, lewis.partyId);

    await inTx(v, (tx) =>
      joinTables(tx, v.cfg, anna.partyId, table74, {
        expectedPartyRevision,
        otherPartyId: lewis.partyId,
        expectedOtherPartyRevision,
        operatorId: OPERATOR,
      }),
    );

    expect(await slipsSince(grill, before)).toEqual([]);
    expect(await numbersOf([anna.tabId, lewis.tabId])).toEqual(numbers);

    await inTx(v, (tx) => mergeInTx(tx, v, anna.partyId, anna.tabId, lewis.tabId));

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(lewis.tabId)} -> ${numbers.get(anna.tabId)}`,
        "Table 73, Table 74",
        "Table 73, Table 74",
        ["PAELLA × 1"],
      ),
    ]);
  });

  it("Merge bills at Table 91 prints the merged-in order's dishes, From and To both Table 91, and nothing for the surviving order (row 16a)", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 91"));
    await order(v, tabId, "Burger", "Paella");
    const second = await split(v, partyId, tabId, [2]);
    const numbers = await numbersOf([tabId, second]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => mergeBills(tx, v.cfg, tabId, second, command));

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(second)} -> ${numbers.get(tabId)}`,
        "Table 91",
        "Table 91",
        ["PAELLA × 1"],
      ),
    ]);
  });

  it("Split the bill prints one slip of the dishes split off, at their station, onto the new order (row 16c)", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const desserts = await stationWithPrinter(v, "Desserts", ["Flan"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 91"));
    await order(v, tabId, "Burger", "Flan");
    const grillBefore = (await printedBy(grill)).length;
    const dessertsBefore = (await printedBy(desserts)).length;
    const notices = await noticesOf([tabId]);

    const second = await split(v, partyId, tabId, [2]);

    const numbers = await numbersOf([tabId, second]);
    expect(await slipsSince(desserts, dessertsBefore)).toEqual([
      movedSlip(
        "Desserts",
        `Pedido ${numbers.get(tabId)} -> ${numbers.get(second)}`,
        "Table 91",
        "Table 91",
        ["FLAN × 1"],
      ),
    ]);
    expect(await slipsSince(grill, grillBefore)).toEqual([]);
    expect(await noticesOf([tabId])).toEqual(notices);
    expect(byDish(await noticesOf([second]))).toEqual([["FLAN", second, "Table 91"]]);
  });

  it("splitting off, or transferring, a dish the kitchen was never sent prints nothing and records no notice", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    await inTx(v, (tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "product", productId: v.productId("Water") }, zoneId: null },
        { kind: "no_preparation" },
      ),
    );
    const { partyId, tabId } = await seat(v, await v.table("Table 93"));
    await order(v, tabId, "Burger", "Water", "Water");
    const before = (await printedBy(grill)).length;

    const second = await split(v, partyId, tabId, [2]);
    const command = await commandFor(v, partyId);
    await inTx(v, (tx) => transferItems(tx, v.cfg, tabId, second, [{ lineNo: 3 }], command));

    expect(await slipsSince(grill, before)).toEqual([]);
    expect(await noticesOf([tabId, second])).toEqual([]);
  });

  it("a counter order split prints From and To as the counter (row 16c)", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 94"));
    await order(v, tabId, "Paella", "Burger", "Burger");
    const counter = await split(v, partyId, tabId, [2, 3]);
    const expectedPartyRevision = await revisionOf(v, partyId);
    await inTx(v, (tx) =>
      moveBill(
        tx,
        v.cfg,
        counter,
        { counter: { zoneId: null } },
        { operatorId: OPERATOR, expectedPartyRevision },
      ),
    );
    const before = (await printedBy(grill)).length;

    const { billId: made } = await inTx(v, (tx) =>
      splitBill(tx, v.cfg, counter, [{ lineNo: 2 }], { operatorId: OPERATOR }),
    );

    const numbers = await numbersOf([counter, made]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(counter)} -> ${numbers.get(made)}`,
        "(mostrador)",
        "(mostrador)",
        ["BURG × 1"],
      ),
    ]);
  });
});

async function justOrderLine(billId: string) {
  return `Pedido ${(await numbersOf([billId])).get(billId)}`;
}

/** A fired Burger in group 1 and a held Paella in group 2 placed on the bill. */
async function burgerAndHeldPaella(v: PartyVenue, partyId: string, billId: string): Promise<void> {
  await inTx(v, (tx) =>
    placeGroups(tx, v.cfg, partyId, {
      groups: [
        { lines: [{ menuItemId: v.item("Burger"), quantity: "1" }], release: "fire" },
        { lines: [{ menuItemId: v.item("Paella"), quantity: "1" }], release: "hold" },
      ],
      operatorId: OPERATOR,
      billId,
    }),
  );
}

describe("A803 split: what the kitchen is told", () => {
  const dishes = ["Burger", "Flan", "Paella", "Red wine bottle"];
  const loose = (billId: string, ...lineIds: string[]) => ({ billId, lineIds });

  /** Ann at Table `first` and Table `second`, a printing station for every dish. */
  async function twoTables(first: number, second: number) {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", dishes);
    const stay = await v.table(`Table ${first}`);
    const leave = await v.table(`Table ${second}`);
    const anna = await seat(v, stay);
    await join(v, anna.partyId, leave);
    return { v, grill, stay, leave, ...anna };
  }

  /** The first line of the dish on the bill. */
  async function lineId(v: PartyVenue, billId: string, dish: string): Promise<string> {
    const line = (await linesOf(billId)).find((row) => row.productId === v.productId(dish));
    return line!.id;
  }

  /** `splitTable` with the selection, expecting every bill it names as it reads now. */
  async function splitPicked(
    v: PartyVenue,
    partyId: string,
    tableId: string,
    selection: SplitSelection,
  ) {
    const named = [...selection.wholeBillIds, ...selection.loose.map((entry) => entry.billId)];
    const command = await commandFor(v, partyId);
    const expectedEdits: BillEditExpected[] = [];
    await inTx(v, async (tx) => {
      for (const billId of [...named].sort())
        expectedEdits.push(await readBillEditState(tx, billId));
    });
    return inTx(v, (tx) =>
      splitTable(tx, v.cfg, partyId, tableId, selection, { ...command, expectedEdits }),
    );
  }

  async function orderLine(from: string, to: string): Promise<string> {
    const numbers = await numbersOf([from, to]);
    return `Pedido ${numbers.get(from)} -> ${numbers.get(to)}`;
  }

  it("prints separate slips for the loose dish and the one that stays", async () => {
    const { v, grill, leave, partyId, tabId } = await twoTables(51, 52);
    await order(v, tabId, "Burger", "Flan");
    const burger = await lineId(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);

    const { billId: newBill } = await splitPicked(v, partyId, leave, {
      wholeBillIds: [],
      loose: [loose(tabId, burger)],
    });

    expect(await noticesOf([tabId, newBill])).toEqual([
      { workingOrderId: newBill, kind: "moved", lineName: "BURG", movedTo: "Table 52" },
      { workingOrderId: tabId, kind: "moved", lineName: "FLAN", movedTo: "Table 51" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await orderLine(tabId, newBill), "Table 51, Table 52", "Table 52", [
        "BURG × 1",
      ]),
      movedSlip("Grill", await justOrderLine(tabId), "Table 51, Table 52", "Table 51", [
        "FLAN × 1",
      ]),
    ]);
  });

  it("tells the kitchen about the leaving and staying bills", async () => {
    const { v, grill, leave, partyId, tabId } = await twoTables(51, 52);
    await order(v, tabId, "Burger", "Flan");
    const second = await split(v, partyId, tabId, [2]);
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);
    const earlier = (await noticesOf([tabId, second])).length;

    await splitPicked(v, partyId, leave, { wholeBillIds: [second], loose: [] });

    const numbers = await numbersOf([second]);
    expect((await noticesOf([tabId, second])).slice(earlier)).toEqual([
      { workingOrderId: second, kind: "moved", lineName: "FLAN", movedTo: "Table 52" },
      { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 51" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(second)}`, "Table 51, Table 52", "Table 52", [
        "FLAN × 1",
      ]),
      movedSlip("Grill", await justOrderLine(tabId), "Table 51, Table 52", "Table 51", [
        "BURG × 1",
      ]),
    ]);
  });

  it("prints the order number for each source and the dish left behind", async () => {
    const { v, grill, leave, partyId, tabId } = await twoTables(51, 52);
    await order(v, tabId, "Burger", "Flan", "Paella");
    const second = await split(v, partyId, tabId, [2]);
    const burger = await lineId(v, tabId, "Burger");
    const flan = await lineId(v, second, "Flan");
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);
    const earlier = (await noticesOf([tabId, second])).length;

    const { billId: newBill } = await splitPicked(v, partyId, leave, {
      wholeBillIds: [],
      loose: [loose(second, flan), loose(tabId, burger)],
    });

    expect((await noticesOf([tabId, second, newBill])).slice(earlier)).toEqual([
      { workingOrderId: newBill, kind: "moved", lineName: "BURG", movedTo: "Table 52" },
      { workingOrderId: newBill, kind: "moved", lineName: "FLAN", movedTo: "Table 52" },
      { workingOrderId: tabId, kind: "moved", lineName: "PAELLA", movedTo: "Table 51" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await orderLine(tabId, newBill), "Table 51, Table 52", "Table 52", [
        "BURG × 1",
      ]),
      movedSlip("Grill", await orderLine(second, newBill), "Table 51, Table 52", "Table 52", [
        "FLAN × 1",
      ]),
      movedSlip("Grill", await justOrderLine(tabId), "Table 51, Table 52", "Table 51", [
        "PAELLA × 1",
      ]),
    ]);
  });

  it("a split without a bill tells the kitchen where the food stays", async () => {
    const { v, grill, leave, partyId, tabId } = await twoTables(51, 52);
    await order(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);

    await splitPicked(v, partyId, leave, { wholeBillIds: [], loose: [] });

    expect(await noticesOf([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 51" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await justOrderLine(tabId), "Table 51, Table 52", "Table 51", [
        "BURG × 1",
      ]),
    ]);
  });

  it("a staying dish whose paper's every name has gone is told, from that name to what it now reads", async () => {
    const { v, grill, stay, leave, partyId, tabId } = await twoTables(51, 52);
    await group(v, "Terrace", [stay, leave]);
    await order(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);

    await splitPicked(v, partyId, leave, { wholeBillIds: [], loose: [] });

    const numbers = await numbersOf([tabId]);
    expect(await noticesOf([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 51" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Terrace", "Table 51", ["BURG × 1"]),
    ]);
  });

  describe("a staying dish gets a slip even when its name survives", () => {
    it("a group whose name survives the split", async () => {
      const { v, grill, stay, leave, partyId, tabId } = await twoTables(51, 52);
      const third = await v.table("Table 53");
      await join(v, partyId, third);
      await group(v, "Terrace", [stay, leave, third]);
      await order(v, tabId, "Burger");
      const before = (await printedBy(grill)).length;
      expect(before).toBeGreaterThan(0);

      await splitPicked(v, partyId, leave, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        {
          workingOrderId: tabId,
          kind: "moved",
          lineName: "BURG",
          movedTo: "Terrace (Table 51, Table 53)",
        },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip(
          "Grill",
          await justOrderLine(tabId),
          "Terrace (Table 51, Table 52, Table 53)",
          "Terrace (Table 51, Table 53)",
          ["BURG × 1"],
        ),
      ]);
    });
  });

  it("a loose source's staying dish is told once when its name has gone, and the dish that left once, on the new bill", async () => {
    const { v, grill, stay, leave, partyId, tabId } = await twoTables(51, 52);
    await group(v, "Terrace", [stay, leave]);
    await order(v, tabId, "Burger", "Flan");
    const burger = await lineId(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);

    const { billId: newBill } = await splitPicked(v, partyId, leave, {
      wholeBillIds: [],
      loose: [loose(tabId, burger)],
    });

    const numbers = await numbersOf([tabId]);
    expect(await noticesOf([tabId, newBill])).toEqual([
      { workingOrderId: newBill, kind: "moved", lineName: "BURG", movedTo: "Table 52" },
      { workingOrderId: tabId, kind: "moved", lineName: "FLAN", movedTo: "Table 51" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await orderLine(tabId, newBill), "Terrace", "Table 52", ["BURG × 1"]),
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Terrace", "Table 51", ["FLAN × 1"]),
    ]);
  });

  it("an unchanged set of tables without a previous name needs no slip", async () => {
    const { v, partyId, tabId } = await twoTables(51, 52);
    await order(v, tabId, "Burger");
    const earlier = await noticesOf([tabId]);

    await inTx(v, async (tx) => {
      const work = (await readPartiesSentWork(tx, [partyId])).get(tabId)!;
      const noName = { ...work, places: { ...work.places, names: [] } };
      await enqueueMovedSlipsFor(tx, v.cfg, new Map([[tabId, noName]]));
    });

    expect(earlier).toEqual([]);
    expect(await noticesOf([tabId])).toEqual([]);
  });

  it("a loose source left with no dish, whose name has gone, tells only the dish that left", async () => {
    const { v, grill, stay, leave, partyId, tabId } = await twoTables(51, 52);
    await group(v, "Terrace", [stay, leave]);
    await order(v, tabId, "Burger");
    const burger = await lineId(v, tabId, "Burger");
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);

    const { billId: newBill } = await splitPicked(v, partyId, leave, {
      wholeBillIds: [],
      loose: [loose(tabId, burger)],
    });

    expect(await noticesOf([tabId, newBill])).toEqual([
      { workingOrderId: newBill, kind: "moved", lineName: "BURG", movedTo: "Table 52" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await orderLine(tabId, newBill), "Terrace", "Table 52", ["BURG × 1"]),
    ]);
  });

  it("a loose source whose name has gone, left with only the person's own unsent dish, tells only the dish that left", async () => {
    const { v, grill, stay, leave, partyId, tabId } = await twoTables(51, 52);
    await group(v, "Terrace", [stay, leave]);
    await order(v, tabId, "Burger");
    const burger = await lineId(v, tabId, "Burger");
    await inTx(v, (tx) =>
      saveDraft(tx, partyId, OPERATOR, {
        billId: tabId,
        draftId: null,
        revision: 0,
        lines: [{ menuItemId: v.item("Paella"), quantity: "1" }],
      }),
    );
    const before = (await printedBy(grill)).length;
    expect(before).toBeGreaterThan(0);

    const { billId: newBill } = await splitPicked(v, partyId, leave, {
      wholeBillIds: [],
      loose: [loose(tabId, burger)],
    });

    expect(await linesOf(tabId)).toEqual([]);
    expect(await noticesOf([tabId, newBill])).toEqual([
      { workingOrderId: newBill, kind: "moved", lineName: "BURG", movedTo: "Table 52" },
    ]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", await orderLine(tabId, newBill), "Terrace", "Table 52", ["BURG × 1"]),
    ]);
  });

  describe("a split names the remaining tables regardless of earlier tickets", () => {
    /** Ann at Table `first` alone, a printing station for every dish. */
    async function oneTable(first: number) {
      const v = await setupPartyVenue(db);
      const grill = await stationWithPrinter(v, "Grill", dishes);
      const firstTable = await v.table(`Table ${first}`);
      const anna = await seat(v, firstTable);
      return { v, grill, first: firstTable, ...anna };
    }

    it("a dish sent before a table joined is told when the only table on its ticket leaves", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(201);
      await orderForParty(v, partyId, ["Burger"], tabId);
      const second = await v.table("Table 202");
      await join(v, partyId, second);
      const before = (await printedBy(grill)).length;
      expect((await slipsSince(grill, 0))[0]![0]!.split(" · ")[0].trimEnd()).toBe("Table 201");
      expect((await slipsSince(grill, 0))[0]![0]!.split(" · ")[0].trimEnd()).not.toBe(
        "Table 201, Table 202",
      );

      await splitPicked(v, partyId, first, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 202" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 201, Table 202", "Table 202", [
          "BURG × 1",
        ]),
      ]);
    });

    it("a dish sent before a table joined is told beside a bill leaving whole with the table on its ticket", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(205);
      await order(v, tabId, "Burger", "Flan");
      const flans = await split(v, partyId, tabId, [2]);
      await join(v, partyId, await v.table("Table 206"));
      const before = (await printedBy(grill)).length;
      expect(before).toBeGreaterThan(0);
      const earlier = (await noticesOf([tabId, flans])).length;

      await splitPicked(v, partyId, first, { wholeBillIds: [flans], loose: [] });

      expect((await noticesOf([tabId, flans])).slice(earlier)).toEqual([
        { workingOrderId: flans, kind: "moved", lineName: "FLAN", movedTo: "Table 205" },
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 206" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(flans), "Table 205, Table 206", "Table 205", [
          "FLAN × 1",
        ]),
        movedSlip("Grill", await justOrderLine(tabId), "Table 205, Table 206", "Table 206", [
          "BURG × 1",
        ]),
      ]);
    });

    it("a dish sent after the join gets the remaining table", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(203);
      await join(v, partyId, await v.table("Table 204"));
      await orderForParty(v, partyId, ["Burger"], tabId);
      const before = (await printedBy(grill)).length;
      expect((await slipsSince(grill, 0))[0]![0]!.split(" · ")[0].trimEnd()).toBe(
        "Table 203, Table 204",
      );

      await splitPicked(v, partyId, first, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 204" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 203, Table 204", "Table 204", [
          "BURG × 1",
        ]),
      ]);
    });

    it("a table that left in the same millisecond a floor pass wrote its slip is not on that slip's paper", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(209);
      await orderForParty(v, partyId, ["Burger"], tabId);
      const second = await v.table("Table 210");
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const command = await commandFor(v, partyId);
        await inTx(v, (tx) =>
          moveGuests(tx, v.cfg, partyId, second, { ...command, otherPartyId: null }),
        );
      } finally {
        vi.useRealTimers();
      }
      const [slip] = await db
        .select({ at: kitchenNotices.createdAt })
        .from(kitchenNotices)
        .where(eq(kitchenNotices.workingOrderId, tabId));
      const [left] = await db
        .select({ at: partyTables.leftAt })
        .from(partyTables)
        .where(and(eq(partyTables.partyId, partyId), eq(partyTables.tableId, first)));
      expect(left!.at).toBe(slip!.at);
      expect(await slipsSince(grill, 1)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 209", "Table 210", ["BURG × 1"]),
      ]);
      await join(v, partyId, first);
      const before = (await printedBy(grill)).length;

      await splitPicked(v, partyId, second, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 210" },
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 209" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 210, Table 209", "Table 209", [
          "BURG × 1",
        ]),
      ]);
    });

    it("one slip lists dishes from before and after the join", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(207);
      await orderForParty(v, partyId, ["Burger"], tabId);
      await join(v, partyId, await v.table("Table 208"));
      await nextMillisecond();
      await orderForParty(v, partyId, ["Flan"], tabId);
      const before = (await printedBy(grill)).length;
      expect((await slipsSince(grill, 0)).map((slip) => slip.join(" "))).toEqual([
        expect.stringContaining("Table 207"),
        expect.stringContaining("Table 207, Table 208"),
      ]);

      await splitPicked(v, partyId, first, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 208" },
        { workingOrderId: tabId, kind: "moved", lineName: "FLAN", movedTo: "Table 208" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 207, Table 208", "Table 208", [
          `${kitchenTicketWords("es").group} 1`,
          "BURG × 1",
          `${kitchenTicketWords("es").group} 2`,
          "FLAN × 1",
        ]),
      ]);
    });

    it("losing the table that joined also lists both dishes", async () => {
      const { v, grill, partyId, tabId } = await oneTable(209);
      await orderForParty(v, partyId, ["Burger"], tabId);
      const second = await v.table("Table 210");
      await join(v, partyId, second);
      await nextMillisecond();
      await orderForParty(v, partyId, ["Flan"], tabId);
      const before = (await printedBy(grill)).length;
      expect(before).toBeGreaterThan(0);

      await splitPicked(v, partyId, second, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 209" },
        { workingOrderId: tabId, kind: "moved", lineName: "FLAN", movedTo: "Table 209" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 209, Table 210", "Table 209", [
          `${kitchenTicketWords("es").group} 1`,
          "BURG × 1",
          `${kitchenTicketWords("es").group} 2`,
          "FLAN × 1",
        ]),
      ]);
    });

    it("a simultaneous join and send still gets a slip on splitting", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(212);
      await order(v, tabId, "Burger");
      const second = await v.table("Table 213");
      await join(v, partyId, second);
      const [{ firedAt }] = (await db
        .select({ firedAt: ticketItems.firedAt })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, tabId))) as [{ firedAt: string }];
      await db
        .update(partyTables)
        .set({ joinedAt: firedAt })
        .where(eq(partyTables.tableId, second));
      const before = (await printedBy(grill)).length;
      expect(before).toBeGreaterThan(0);

      await splitPicked(v, partyId, first, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 213" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 212, Table 213", "Table 213", [
          "BURG × 1",
        ]),
      ]);
    });

    it("a table that had left before the dish was sent and came back after is not on its ticket", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(235);
      const second = await v.table("Table 236");
      const long = "2026-01-01T12:00:00.000Z";
      await db.insert(partyTables).values({
        partyId,
        tableId: second,
        joinedAt: long,
        leftAt: long,
      });
      await order(v, tabId, "Burger");
      await join(v, partyId, second);
      const before = (await printedBy(grill)).length;
      expect((await slipsSince(grill, 0))[0]![0]!.split(" · ")[0].trimEnd()).toBe("Table 235");

      await splitPicked(v, partyId, first, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 236" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Table 235, Table 236", "Table 236", [
          "BURG × 1",
        ]),
      ]);
    });

    describe("another split after a move", () => {
      /** Burger sent at Table `first`, Table `first + 1` joined, Table `first` split off and told. */
      async function toldOnce(first: number) {
        const table = await oneTable(first);
        const { v, partyId, tabId } = table;
        await order(v, tabId, "Burger");
        const kept = await v.table(`Table ${first + 1}`);
        await join(v, partyId, kept);
        await splitPicked(v, partyId, table.first, { wholeBillIds: [], loose: [] });
        expect(await noticesOf([tabId])).toHaveLength(1);
        const third = await v.table(`Table ${first + 2}`);
        await join(v, partyId, third);
        const before = (await printedBy(table.grill)).length;
        return { ...table, kept, third, before };
      }

      it("repeats the destination when a later table leaves", async () => {
        const { v, grill, partyId, tabId, third, before } = await toldOnce(214);

        await splitPicked(v, partyId, third, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 215" },
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 215" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 215, Table 216", "Table 215", [
            "BURG × 1",
          ]),
        ]);
      });

      it("is told again when the table the slip named leaves", async () => {
        const { v, grill, partyId, tabId, kept, before } = await toldOnce(217);

        await splitPicked(v, partyId, kept, { wholeBillIds: [], loose: [] });

        expect((await noticesOf([tabId])).map((notice) => notice.movedTo)).toEqual([
          "Table 218",
          "Table 219",
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 218, Table 219", "Table 219", [
            "BURG × 1",
          ]),
        ]);
      });

      it("lists both dishes even if only one had a previous slip", async () => {
        const { v, grill, first, partyId, tabId } = await oneTable(220);
        await order(v, tabId, "Burger", "Flan");
        const flans = await split(v, partyId, tabId, [2]);
        await join(v, partyId, await v.table("Table 221"));
        const flan = await lineId(v, flans, "Flan");
        const command = await commandFor(v, partyId);
        await inTx(v, (tx) => moveDishes(tx, v.cfg, flans, tabId, [flan], { ...command, partyId }));
        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "FLAN",
            movedTo: "Table 220, Table 221",
          },
        ]);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, partyId, first, { wholeBillIds: [], loose: [] });

        expect((await noticesOf([tabId])).slice(1)).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 221" },
          { workingOrderId: tabId, kind: "moved", lineName: "FLAN", movedTo: "Table 221" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 220, Table 221", "Table 221", [
            "BURG × 1",
            "FLAN × 1",
          ]),
        ]);
      });
    });

    describe("two parties combined, each bill's ticket naming its own party's table", () => {
      /** Burger sent at Table `first`, Flan sent at Table `first + 1`; the first party joins the second. */
      async function combined(first: number) {
        const {
          v,
          grill,
          first: burgerTable,
          partyId: from,
          tabId: burgers,
        } = await oneTable(first);
        await orderForParty(v, from, ["Burger"], burgers);
        const flanTable = await v.table(`Table ${first + 1}`);
        const { partyId: into, tabId: flans } = await seat(v, flanTable);
        await orderForParty(v, into, ["Flan"], flans);
        await nextMillisecond();
        const command = await commandFor(v, from);
        await inTx(v, async (tx) =>
          combineParties(tx, v.cfg, {
            from,
            into,
            tables: "join",
            operatorId: command.operatorId,
          }),
        );
        const before = (await printedBy(grill)).length;
        return { v, grill, burgerTable, flanTable, into, burgers, flans, before };
      }

      it("both bills stay when the incoming table leaves", async () => {
        const { v, grill, burgerTable, into, burgers, flans, flanTable, before } =
          await combined(222);

        await splitPicked(v, into, burgerTable, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([burgers, flans])).toEqual([
          { workingOrderId: burgers, kind: "moved", lineName: "BURG", movedTo: "Table 223" },
          { workingOrderId: flans, kind: "moved", lineName: "FLAN", movedTo: "Table 223" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(burgers), "Table 223, Table 222", "Table 223", [
            "BURG × 1",
          ]),
          movedSlip("Grill", await justOrderLine(flans), "Table 223, Table 222", "Table 223", [
            "FLAN × 1",
          ]),
        ]);
        expect(await activeTablesOf(v, into)).toEqual([flanTable]);
      });

      it("both bills stay when the receiving table leaves", async () => {
        const { v, grill, burgerTable, flanTable, into, burgers, flans, before } =
          await combined(224);

        await splitPicked(v, into, flanTable, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([burgers, flans])).toEqual([
          { workingOrderId: burgers, kind: "moved", lineName: "BURG", movedTo: "Table 224" },
          { workingOrderId: flans, kind: "moved", lineName: "FLAN", movedTo: "Table 224" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(burgers), "Table 225, Table 224", "Table 224", [
            "BURG × 1",
          ]),
          movedSlip("Grill", await justOrderLine(flans), "Table 225, Table 224", "Table 224", [
            "FLAN × 1",
          ]),
        ]);
        expect(await activeTablesOf(v, into)).toEqual([burgerTable]);
      });
    });

    describe("splitting a combined party", () => {
      /** `partyId` takes `tableId` from the party at it, which combines that party into this one. */
      async function joinTaken(v: PartyVenue, partyId: string, tableId: string, holder: string) {
        await nextMillisecond();
        const command = await commandFor(v, partyId);
        const { expectedPartyRevision } = await commandFor(v, holder);
        await inTx(v, (tx) =>
          joinTables(tx, v.cfg, partyId, tableId, {
            ...command,
            otherPartyId: holder,
            expectedOtherPartyRevision: expectedPartyRevision,
          }),
        );
      }

      /** The last ticket names exactly these tables. */
      async function lastTicketReads(grill: string, names: string) {
        expect((await slipsSince(grill, 0)).at(-1)![0]!.split(" · ")[0].trimEnd()).toBe(names);
      }

      /** Table `first` splits off `partyId` and its new party finishes, leaving the table free. */
      async function letGoAndFree(v: PartyVenue, partyId: string, tableId: string) {
        const { partyId: theirs } = await splitPicked(v, partyId, tableId, {
          wholeBillIds: [],
          loose: [],
        });
        const closing = await commandFor(v, theirs);
        await inTx(v, (tx) => finishTable(tx, { partyId: theirs, ...closing }));
        await nextMillisecond();
      }

      it("the only table on the ticket leaves, and a table that joined after the send stays: told", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(510);
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 510");
        await join(v, from, await v.table("Table 511"));
        const { partyId: into } = await seat(v, await v.table("Table 512"));
        await joinTaken(v, into, first, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 512, Table 511",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 512, Table 510, Table 511",
            "Table 512, Table 511",
            ["BURG × 1"],
          ),
        ]);
      });

      it("an accepted extra slip: the table that joined after the send leaves, though the ticket's table stays", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(513);
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 513");
        const later = await v.table("Table 514");
        await join(v, from, later);
        const { partyId: into } = await seat(v, await v.table("Table 515"));
        await joinTaken(v, into, first, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, later, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 515, Table 513",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 515, Table 513, Table 514",
            "Table 515, Table 513",
            ["BURG × 1"],
          ),
        ]);
      });

      it("an accepted extra slip: the ticket named both tables and the earlier leaves, though the later stays", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(520);
        await join(v, from, await v.table("Table 521"));
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 520, Table 521");
        const { partyId: into } = await seat(v, await v.table("Table 522"));
        await joinTaken(v, into, first, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 522, Table 521",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 522, Table 520, Table 521",
            "Table 522, Table 521",
            ["BURG × 1"],
          ),
        ]);
      });

      it("an accepted extra slip: the ticket named both tables and the later leaves, though the earlier stays", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(523);
        const later = await v.table("Table 524");
        await join(v, from, later);
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 523, Table 524");
        const { partyId: into } = await seat(v, await v.table("Table 525"));
        await joinTaken(v, into, first, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, later, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 525, Table 523",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 525, Table 523, Table 524",
            "Table 525, Table 523",
            ["BURG × 1"],
          ),
        ]);
      });

      it("a table let go before the send comes back through another party, the ticket's table leaves: told", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(550);
        const letGo = await v.table("Table 551");
        await join(v, from, letGo);
        await splitPicked(v, from, letGo, { wholeBillIds: [], loose: [] });
        const [{ partyId: other }] = (await db
          .select({ partyId: partyTables.partyId })
          .from(partyTables)
          .where(and(eq(partyTables.tableId, letGo), isNull(partyTables.leftAt)))) as [
          { partyId: string },
        ];
        await nextMillisecond();
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 550");
        const { partyId: into } = await seat(v, await v.table("Table 552"));
        await joinTaken(v, into, first, from);
        await joinTaken(v, into, letGo, other);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 552, Table 551",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 552, Table 550, Table 551",
            "Table 552, Table 551",
            ["BURG × 1"],
          ),
        ]);
      });

      it("its first table left before the send, the ticket's table leaves: told, not read from the other party's tables", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(560);
        const ticketed = await v.table("Table 561");
        await join(v, from, ticketed);
        await splitPicked(v, from, first, { wholeBillIds: [], loose: [] });
        const { partyId: into } = await seat(v, await v.table("Table 562"));
        await nextMillisecond();
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 561");
        await joinTaken(v, into, ticketed, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, ticketed, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 562" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 562, Table 561", "Table 562", [
            "BURG × 1",
          ]),
        ]);
      });

      it("the table on the ticket stays when the other party leaves", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(563);
        const ticketed = await v.table("Table 564");
        await join(v, from, ticketed);
        await splitPicked(v, from, first, { wholeBillIds: [], loose: [] });
        const otherTable = await v.table("Table 565");
        const { partyId: into } = await seat(v, otherTable);
        await nextMillisecond();
        await orderForParty(v, from, ["Burger"], tabId);
        await joinTaken(v, into, ticketed, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, otherTable, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 564" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 565, Table 564", "Table 564", [
            "BURG × 1",
          ]),
        ]);
      });

      it("its first table left after the send and before the combine, the ticket's other table leaves: told", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(570);
        const ticketed = await v.table("Table 571");
        await join(v, from, ticketed);
        const { partyId: into } = await seat(v, await v.table("Table 572"));
        await nextMillisecond();
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 570, Table 571");
        await nextMillisecond();
        await splitPicked(v, from, first, { wholeBillIds: [], loose: [] });
        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 571" },
        ]);
        await joinTaken(v, into, ticketed, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, ticketed, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 571" },
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 572" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 572, Table 571", "Table 572", [
            "BURG × 1",
          ]),
        ]);
      });

      it("a slip is the paper and no third party is needed: its table leaves after the party that split off takes it back", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(811);
        await orderForParty(v, from, ["Burger"], tabId);
        const kept = await v.table("Table 812");
        await join(v, from, kept);
        const { partyId: theirs } = await splitPicked(v, from, first, {
          wholeBillIds: [],
          loose: [],
        });
        expect((await noticesOf([tabId])).map((notice) => notice.movedTo)).toEqual(["Table 812"]);
        await joinTaken(v, theirs, kept, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, theirs, kept, { wholeBillIds: [], loose: [] });

        expect((await noticesOf([tabId])).map((notice) => notice.movedTo)).toEqual([
          "Table 812",
          "Table 811",
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 811, Table 812", "Table 811", [
            "BURG × 1",
          ]),
        ]);
      });

      it("no split before the send: guests moved to the ticket's table, new guests at the old one take it, it leaves", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(851);
        const ticketed = await v.table("Table 852");
        const moving = await commandFor(v, from);
        await inTx(v, (tx) =>
          moveGuests(tx, v.cfg, from, ticketed, { ...moving, otherPartyId: null }),
        );
        await nextMillisecond();
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 852");
        const { partyId: into } = await seat(v, first);
        await joinTaken(v, into, ticketed, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, ticketed, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 851" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 851, Table 852", "Table 851", [
            "BURG × 1",
          ]),
        ]);
      });

      it("no third party: the party that split off takes the ticket's table back, and it leaves", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(611);
        const ticketed = await v.table("Table 610");
        await join(v, from, ticketed);
        const { partyId: theirs } = await splitPicked(v, from, first, {
          wholeBillIds: [],
          loose: [],
        });
        await nextMillisecond();
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 610");
        await joinTaken(v, theirs, ticketed, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, theirs, ticketed, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 611" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 611, Table 610", "Table 611", [
            "BURG × 1",
          ]),
        ]);
      });

      it("a table let go before the send, rejoined by the party's own join, then combined: the ticket's table leaves: told", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(621);
        const ticketed = await v.table("Table 620");
        await join(v, from, ticketed);
        await letGoAndFree(v, from, first);
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 620");
        await join(v, from, first);
        const { partyId: into } = await seat(v, await v.table("Table 622"));
        await joinTaken(v, into, ticketed, from);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, ticketed, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 622, Table 621",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 622, Table 620, Table 621",
            "Table 622, Table 621",
            ["BURG × 1"],
          ),
        ]);
      });

      it("a table let go before the send, joined back free by the party it was combined into: the ticket's table leaves: told", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(631);
        const ticketed = await v.table("Table 630");
        await join(v, from, ticketed);
        await letGoAndFree(v, from, first);
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 630");
        const { partyId: into } = await seat(v, await v.table("Table 632"));
        await joinTaken(v, into, ticketed, from);
        await join(v, into, first);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, ticketed, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 632, Table 631",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 632, Table 630, Table 631",
            "Table 632, Table 631",
            ["BURG × 1"],
          ),
        ]);
      });

      it("each departing table triggers an update after combining", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(535);
        await orderForParty(v, from, ["Burger"], tabId);
        const otherPartys = await v.table("Table 536");
        const { partyId: into } = await seat(v, otherPartys);
        await joinTaken(v, into, first, from);
        const joinedAfter = await v.table("Table 537");
        await join(v, into, joinedAfter);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, joinedAfter, { wholeBillIds: [], loose: [] });
        await splitPicked(v, into, otherPartys, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 536, Table 535",
          },
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 535" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 536, Table 535, Table 537",
            "Table 536, Table 535",
            ["BURG × 1"],
          ),
          movedSlip("Grill", await justOrderLine(tabId), "Table 536, Table 535", "Table 535", [
            "BURG × 1",
          ]),
        ]);
      });

      it("a listed table leaves and the group it sat in keeps its name: told, its ticket naming the table alone", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(540);
        await orderForParty(v, from, ["Burger"], tabId);
        await lastTicketReads(grill, "Table 540");
        const second = await v.table("Table 541");
        const { partyId: into } = await seat(v, second);
        const third = await v.table("Table 542");
        await join(v, into, third);
        await joinTaken(v, into, first, from);
        await group(v, "Bar", [first, second, third]);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Bar (Table 541, Table 542)",
          },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Bar (Table 541, Table 542, Table 540)",
            "Bar (Table 541, Table 542)",
            ["BURG × 1"],
          ),
        ]);
      });

      it("successive splits name the tables left at each step", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(530);
        await orderForParty(v, from, ["Burger"], tabId);
        const listed = await v.table("Table 531");
        await join(v, from, listed);
        const survivors = await v.table("Table 532");
        const { partyId: into } = await seat(v, survivors);
        await joinTaken(v, into, first, from);
        await splitPicked(v, into, listed, { wholeBillIds: [], loose: [] });
        expect((await noticesOf([tabId])).map((notice) => notice.movedTo)).toEqual([
          "Table 532, Table 530",
        ]);
        const notOnSlip = await v.table("Table 533");
        await join(v, into, notOnSlip);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, notOnSlip, { wholeBillIds: [], loose: [] });
        await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });

        expect((await noticesOf([tabId])).map((notice) => notice.movedTo)).toEqual([
          "Table 532, Table 530",
          "Table 532, Table 530",
          "Table 532",
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip(
            "Grill",
            await justOrderLine(tabId),
            "Table 532, Table 530, Table 533",
            "Table 532, Table 530",
            ["BURG × 1"],
          ),
          movedSlip("Grill", await justOrderLine(tabId), "Table 532, Table 530", "Table 532", [
            "BURG × 1",
          ]),
        ]);

        await join(v, into, await v.table("Table 534"));

        await splitPicked(v, into, survivors, { wholeBillIds: [], loose: [] });

        expect((await noticesOf([tabId])).map((notice) => notice.movedTo)).toEqual([
          "Table 532, Table 530",
          "Table 532, Table 530",
          "Table 532",
          "Table 534",
        ]);
        expect(await slipsSince(grill, before + 2)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 532, Table 534", "Table 534", [
            "BURG × 1",
          ]),
        ]);
      });

      it("a second departure updates the destination again", async () => {
        const { v, grill, first, partyId: from, tabId } = await oneTable(590);
        await orderForParty(v, from, ["Burger"], tabId);
        const later = await v.table("Table 591");
        await join(v, from, later);
        const { partyId: into } = await seat(v, await v.table("Table 592"));
        await joinTaken(v, into, first, from);
        await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });
        expect(await noticesOf([tabId])).toHaveLength(1);
        const before = (await printedBy(grill)).length;

        await splitPicked(v, into, later, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          {
            workingOrderId: tabId,
            kind: "moved",
            lineName: "BURG",
            movedTo: "Table 592, Table 591",
          },
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 592" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 592, Table 591", "Table 592", [
            "BURG × 1",
          ]),
        ]);
      });
    });

    it("includes a dish fired after combining parties", async () => {
      const { v, grill, first, partyId: from, tabId } = await oneTable(233);
      await burgerAndHeldPaella(v, from, tabId);
      const flanTable = await v.table("Table 234");
      const { partyId: into } = await seat(v, flanTable);
      await nextMillisecond();
      const combining = await commandFor(v, from);
      await inTx(v, (tx) =>
        combineParties(tx, v.cfg, {
          from,
          into,
          tables: "join",
          operatorId: combining.operatorId,
        }),
      );
      const [{ groupId }] = (await db
        .select({ groupId: workingOrderLines.groupId })
        .from(workingOrderLines)
        .where(
          and(
            eq(workingOrderLines.workingOrderId, tabId),
            eq(workingOrderLines.productId, v.productId("Paella")),
          ),
        )) as [{ groupId: string }];
      await nextMillisecond();
      const firing = await commandFor(v, into);
      await inTx(v, (tx) =>
        fireGroup(tx, v.cfg, into, groupId, { ...firing, submissionId: randomUUID() }),
      );
      const before = (await printedBy(grill)).length;
      expect((await slipsSince(grill, before - 1))[0]!.join(" ")).toContain("Table 234, Table 233");

      await splitPicked(v, into, first, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 234" },
        { workingOrderId: tabId, kind: "moved", lineName: "PAELLA", movedTo: "Table 234" },
      ]);
    });

    describe("held work", () => {
      afterEach(() =>
        withTransaction(db, (tx) => setStationPrinting(tx, { printHeldWork: false })),
      );

      /** Burger sent and Paella on HOLD paper at Table `first`, then Table `first + 1` joined. */
      async function heldThenJoined(first: number) {
        const v = await setupPartyVenue(db);
        const grill = await stationWithPrinter(v, "Grill", dishes);
        await inTx(v, async (tx) =>
          setStationPrinting(tx, { printHeldWork: true }, [await activeStationId(tx, "Grill")]),
        );
        const firstTable = await v.table(`Table ${first}`);
        const { partyId, tabId } = await seat(v, firstTable);
        await burgerAndHeldPaella(v, partyId, tabId);
        await join(v, partyId, await v.table(`Table ${first + 1}`));
        return { v, grill, firstTable, partyId, tabId };
      }

      it("a dish still on HOLD paper from before a join is told, under HOLD", async () => {
        const { v, grill, firstTable, partyId, tabId } = await heldThenJoined(226);
        const before = (await printedBy(grill)).length;
        expect(before).toBeGreaterThan(0);

        await splitPicked(v, partyId, firstTable, { wholeBillIds: [], loose: [] });

        expect(byDish(await noticesOf([tabId]))).toEqual([
          ["BURG", tabId, "Table 227"],
          ["PAELLA", tabId, "Table 227"],
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 226, Table 227", "Table 227", [
            "BURG × 1",
            kitchenTicketWords("es").hold,
            `${kitchenTicketWords("es").group} 2`,
            "PAELLA × 1",
          ]),
        ]);
      });

      it("a dish fired after the join appears alongside the first dish", async () => {
        const { v, grill, firstTable, partyId, tabId } = await heldThenJoined(228);
        const [{ groupId }] = (await db
          .select({ groupId: workingOrderLines.groupId })
          .from(workingOrderLines)
          .where(
            and(
              eq(workingOrderLines.workingOrderId, tabId),
              eq(workingOrderLines.productId, v.productId("Paella")),
            ),
          )) as [{ groupId: string }];
        await nextMillisecond();
        const command = await commandFor(v, partyId);
        await inTx(v, (tx) =>
          fireGroup(tx, v.cfg, partyId, groupId, { ...command, submissionId: randomUUID() }),
        );
        const before = (await printedBy(grill)).length;
        expect((await slipsSince(grill, before - 1))[0]!.join(" ")).toContain(
          "Table 228, Table 229",
        );

        await splitPicked(v, partyId, firstTable, { wholeBillIds: [], loose: [] });

        expect(await noticesOf([tabId])).toEqual([
          { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 229" },
          { workingOrderId: tabId, kind: "moved", lineName: "PAELLA", movedTo: "Table 229" },
        ]);
        expect(await slipsSince(grill, before)).toEqual([
          movedSlip("Grill", await justOrderLine(tabId), "Table 228, Table 229", "Table 229", [
            `${kitchenTicketWords("es").group} 1`,
            "BURG × 1",
            `${kitchenTicketWords("es").group} 2`,
            "PAELLA × 1",
          ]),
        ]);
      });
    });

    it("names the group left after the third table leaves", async () => {
      const { v, grill, first, partyId, tabId } = await oneTable(230);
      const second = await v.table("Table 231");
      const third = await v.table("Table 232");
      await group(v, "Terrace", [first, second]);
      await order(v, tabId, "Burger");
      expect((await slipsSince(grill, 0))[0]![0]!.split(" · ")[0].trimEnd()).toBe("Terrace");
      await join(v, partyId, second);
      await join(v, partyId, third);
      const before = (await printedBy(grill)).length;

      await splitPicked(v, partyId, third, { wholeBillIds: [], loose: [] });

      expect(await noticesOf([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Terrace" },
      ]);
      expect(await slipsSince(grill, before)).toEqual([
        movedSlip("Grill", await justOrderLine(tabId), "Terrace, Table 232", "Terrace", [
          "BURG × 1",
        ]),
      ]);
    });
  });

  describe("every sent dish picked off a bill whose name stays", () => {
    /** Table 51 + Table 52 with Burger and Flan sent on one bill. */
    async function bothSent() {
      const table = await twoTables(51, 52);
      await order(table.v, table.tabId, "Burger", "Flan");
      const picked = loose(
        table.tabId,
        await lineId(table.v, table.tabId, "Burger"),
        await lineId(table.v, table.tabId, "Flan"),
      );
      const printedBefore = (await printedBy(table.grill)).length;
      expect(printedBefore).toBeGreaterThan(0);
      return { ...table, picked, printedBefore };
    }

    /** What both tables and the kitchen hold after the split: the bill stays, the dishes left. */
    async function expectOnlyTheDishesLeft(
      table: Awaited<ReturnType<typeof bothSent>>,
      moved: { partyId: string; billId: string },
    ) {
      const { v, grill, stay, leave, partyId, tabId, printedBefore } = table;
      expect(await billRow(v, tabId)).toMatchObject({ partyId, status: "open" });
      expect(await linesOf(tabId)).toEqual([]);
      expect(
        await ticketItemsWithBill(db).where(eq(workingOrderLines.workingOrderId, tabId)),
      ).toEqual([]);
      expect(decimalToCents(await inTx(v, (tx) => storedOrderTotal(tx, tabId)))).toBe(0);
      expect(await paymentsOf(v, tabId)).toEqual([]);
      expect(await activeTablesOf(v, partyId)).toEqual([stay]);
      expect(await billNumbersOf(v, partyId)).toEqual([[tabId, 1, null]]);

      expect((await linesOf(moved.billId)).map((line) => line.productId)).toEqual([
        v.productId("Burger"),
        v.productId("Flan"),
      ]);
      expect(await billRow(v, moved.billId)).toMatchObject({
        partyId: moved.partyId,
        status: "open",
      });
      expect(await activeTablesOf(v, moved.partyId)).toEqual([leave]);
      expect(await billNumbersOf(v, moved.partyId)).toEqual([[moved.billId, 1, null]]);

      expect(await noticesOf([tabId, moved.billId])).toEqual([
        { workingOrderId: moved.billId, kind: "moved", lineName: "BURG", movedTo: "Table 52" },
        { workingOrderId: moved.billId, kind: "moved", lineName: "FLAN", movedTo: "Table 52" },
      ]);
      expect(await slipsSince(grill, printedBefore)).toEqual([
        movedSlip("Grill", await orderLine(tabId, moved.billId), "Table 51, Table 52", "Table 52", [
          "BURG × 1",
          "FLAN × 1",
        ]),
      ]);
    }

    it("with the person's own unsent dish left there, the unsent dish stays and Finish table refuses until it is dealt with", async () => {
      const table = await bothSent();
      const { v, partyId, tabId, leave, picked } = table;
      const draft = await inTx(v, (tx) =>
        saveDraft(tx, partyId, OPERATOR, {
          billId: tabId,
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: v.item("Paella"), quantity: "1" }],
        }),
      );

      const moved = await splitPicked(v, partyId, leave, { wholeBillIds: [], loose: [picked] });

      await expectOnlyTheDishesLeft(table, moved);
      const drafts = await inTx(v, (tx) => readDrafts(tx, partyId));
      expect(
        drafts.map((row) => [row.id, row.billId, row.lines.map((line) => line.menuItemId)]),
      ).toEqual([[draft.id, tabId, [v.item("Paella")]]]);

      const finishing = await commandFor(v, partyId);
      const refused = await captureError(() =>
        inTx(v, (tx) => finishTable(tx, { partyId, ...finishing })),
      );
      expect(refused).toMatchObject({ code: "bill.unsent_dishes", params: { billId: tabId } });
      expect((await partyRow(v, partyId)).state).toBe("open");

      const [current] = await inTx(v, (tx) => readDrafts(tx, partyId));
      const discarding = {
        admission: testTradingAdmission(),
        submissionId: randomUUID(),
        revision: current!.revision,
        expectedRevision: (await billRow(v, tabId)).revision,
        expectedEdit: await inTx(v, (tx) => readBillEditState(tx, tabId)),
        note: null,
      };
      await inTx(v, (tx) => discardDraft(tx, v.cfg, partyId, draft.id, OPERATOR, discarding));
      const closing = await commandFor(v, partyId);
      await inTx(v, (tx) => finishTable(tx, { partyId, ...closing }));

      expect((await partyRow(v, partyId)).state).toBe("closed");
      expect((await billRow(v, tabId)).status).toBe("abandoned");
      expect((await partyRow(v, moved.partyId)).state).toBe("open");
      expect((await billRow(v, moved.billId)).status).toBe("open");
    });

    it("with nothing left there, the bill takes a new order, and Finish table waits for it to be paid", async () => {
      const table = await bothSent();
      const { v, partyId, tabId, leave, picked } = table;

      const moved = await splitPicked(v, partyId, leave, { wholeBillIds: [], loose: [picked] });

      await expectOnlyTheDishesLeft(table, moved);

      await order(v, tabId, "Water");
      const finishing = await commandFor(v, partyId);
      const refused = await captureError(() =>
        inTx(v, (tx) => finishTable(tx, { partyId, ...finishing })),
      );
      expect(refused).toMatchObject({ code: "party.bill_outstanding", params: { partyId } });

      await pay(v, tabId, "2.00");
      const closing = await commandFor(v, partyId);
      await inTx(v, (tx) => finishTable(tx, { partyId, ...closing }));

      expect((await partyRow(v, partyId)).state).toBe("closed");
      expect((await billRow(v, tabId)).status).toBe("settled");
    });
  });
});

describe("held dishes the kitchen has on a HOLD ticket are on the MOVED slip (ruling 5)", () => {
  const printHeldWork = (v: PartyVenue, on: boolean) =>
    inTx(v, (tx) => setStationPrinting(tx, { printHeldWork: on }));
  afterEach(() => withTransaction(db, (tx) => setStationPrinting(tx, { printHeldWork: false })));

  it("a party with a fired Burger and a held group 2 Paella on a HOLD ticket moving Table 111 to 112 prints one Grill slip listing both, the Paella under HOLD and GROUP 2", async () => {
    const v = await setupPartyVenue(db);
    await printHeldWork(v, true);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    await inTx(v, async (tx) =>
      setStationPrinting(tx, { printHeldWork: true }, [await activeStationId(tx, "Grill")]),
    );
    const table112 = await v.table("Table 112");
    const { partyId, tabId } = await seat(v, await v.table("Table 111"));
    await burgerAndHeldPaella(v, partyId, tabId);
    const numbers = await numbersOf([tabId]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table112, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Table 111", "Table 112", [
        "BURG × 1",
        kitchenTicketWords("es").hold,
        `${kitchenTicketWords("es").group} 2`,
        "PAELLA × 1",
      ]),
    ]);
    expect(byDish(await noticesOf([tabId]))).toEqual([
      ["BURG", tabId, "Table 112"],
      ["PAELLA", tabId, "Table 112"],
    ]);
  });

  it("a MOVED slip lists under HOLD only the held dishes of a station recorded for the group", async () => {
    const v = await setupPartyVenue(db);
    const kitchen = await stationWithPrinter(v, "Kitchen", ["Burger"]);
    const bar = await stationWithPrinter(v, "Bar", ["Paella"]);
    const screenId = await inTx(v, async (tx) => {
      const station = await createStation(tx, { name: "Screen" });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: v.productId("Flan") }, zoneId: null },
        { kind: "station", stationId: station.id },
      );
      await setStationPrinting(tx, { printHeldWork: true }, [await activeStationId(tx, "Kitchen")]);
      return station.id;
    });
    const table122 = await v.table("Table 122");
    const { partyId, tabId } = await seat(v, await v.table("Table 121"));
    const line = (name: string) => ({ menuItemId: v.item(name), quantity: "1" });
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, partyId, {
        groups: [{ lines: [line("Burger"), line("Paella"), line("Flan")], release: "hold" }],
        operatorId: OPERATOR,
        billId: tabId,
      }),
    );
    const numbers = await numbersOf([tabId]);
    const before = {
      kitchen: (await printedBy(kitchen)).length,
      bar: (await printedBy(bar)).length,
    };
    expect(before).toEqual({ kitchen: 1, bar: 0 });
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table122, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(kitchen, before.kitchen)).toEqual([
      movedSlip("Kitchen", `Pedido ${numbers.get(tabId)}`, "Table 121", "Table 122", [
        kitchenTicketWords("es").hold,
        `${kitchenTicketWords("es").group} 1`,
        "BURG × 1",
      ]),
    ]);
    expect(await slipsSince(bar, before.bar)).toEqual([]);
    expect(byDish(await noticesOf([tabId]))).toEqual([
      ["BURG", tabId, "Table 122"],
      ["FLAN", tabId, "Table 122"],
      ["PAELLA", tabId, "Table 122"],
    ]);
    expect(
      await db
        .select({ kind: kitchenNotices.kind, lineName: kitchenNotices.lineName })
        .from(kitchenNotices)
        .where(eq(kitchenNotices.stationId, screenId)),
    ).toEqual([{ kind: "moved", lineName: "FLAN" }]);
  });

  it("lists each held group on a HOLD ticket under its own GROUP line, its dishes in line order", async () => {
    const v = await setupPartyVenue(db);
    await printHeldWork(v, true);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    await inTx(v, async (tx) =>
      setStationPrinting(tx, { printHeldWork: true }, [await activeStationId(tx, "Grill")]),
    );
    const table119 = await v.table("Table 119");
    const { partyId, tabId } = await seat(v, await v.table("Table 118"));
    const line = (name: string) => ({ menuItemId: v.item(name), quantity: "1" });
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, partyId, {
        groups: [
          { lines: [line("Paella"), line("Burger")], release: "hold" },
          { lines: [line("Paella")], release: "hold" },
        ],
        operatorId: OPERATOR,
        billId: tabId,
      }),
    );
    const numbers = await numbersOf([tabId]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table119, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Table 118", "Table 119", [
        kitchenTicketWords("es").hold,
        `${kitchenTicketWords("es").group} 1`,
        "PAELLA × 1",
        "BURG × 1",
        `${kitchenTicketWords("es").group} 2`,
        "PAELLA × 1",
      ]),
    ]);
  });

  it("a held group never printed adds nothing to the slip and records no notice", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const table114 = await v.table("Table 114");
    const { partyId, tabId } = await seat(v, await v.table("Table 113"));
    await burgerAndHeldPaella(v, partyId, tabId);
    const numbers = await numbersOf([tabId]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table114, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Table 113", "Table 114", ["BURG × 1"]),
    ]);
    expect(byDish(await noticesOf([tabId]))).toEqual([["BURG", tabId, "Table 114"]]);
  });

  it("Split the bill of a held dish on a HOLD ticket prints a slip that starts with HOLD, onto the new order", async () => {
    const v = await setupPartyVenue(db);
    await printHeldWork(v, true);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    await inTx(v, async (tx) =>
      setStationPrinting(tx, { printHeldWork: true }, [await activeStationId(tx, "Grill")]),
    );
    const { partyId, tabId } = await seat(v, await v.table("Table 115"));
    await burgerAndHeldPaella(v, partyId, tabId);
    const before = (await printedBy(grill)).length;

    const second = await split(v, partyId, tabId, [2]);

    const numbers = await numbersOf([tabId, second]);
    expect(await slipsSince(grill, before)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(tabId)} -> ${numbers.get(second)}`,
        "Table 115",
        "Table 115",
        [kitchenTicketWords("es").hold, `${kitchenTicketWords("es").group} 2`, "PAELLA × 1"],
      ),
    ]);
    expect(byDish(await noticesOf([second]))).toEqual([["PAELLA", second, "Table 115"]]);
  });

  it("Split the bill of a held dish whose group was never printed prints nothing and records no notice", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 116"));
    await burgerAndHeldPaella(v, partyId, tabId);
    const before = (await printedBy(grill)).length;

    const second = await split(v, partyId, tabId, [2]);

    expect(await slipsSince(grill, before)).toEqual([]);
    expect(await noticesOf([tabId, second])).toEqual([]);
  });

  it("Transfer items of a held dish on a HOLD ticket prints it under HOLD and GROUP 2, onto the other order", async () => {
    const v = await setupPartyVenue(db);
    await printHeldWork(v, true);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    await inTx(v, async (tx) =>
      setStationPrinting(tx, { printHeldWork: true }, [await activeStationId(tx, "Grill")]),
    );
    const { partyId, tabId } = await seat(v, await v.table("Table 117"));
    await burgerAndHeldPaella(v, partyId, tabId);
    const second = await split(v, partyId, tabId, [1]);
    const numbers = await numbersOf([tabId, second]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => transferItems(tx, v.cfg, tabId, second, [{ lineNo: 2 }], command));

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(tabId)} -> ${numbers.get(second)}`,
        "Table 117",
        "Table 117",
        [kitchenTicketWords("es").hold, `${kitchenTicketWords("es").group} 2`, "PAELLA × 1"],
      ),
    ]);
    expect(byDish(await noticesOf([second]))).toEqual([
      ["BURG", second, "Table 117"],
      ["PAELLA", second, "Table 117"],
    ]);
  });
});

describe("A1378 MOVED follows station grouping and preserves portion boundaries", () => {
  it("F2 combines whole portions with different recorded late marks on change paper", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const p = await seat(v, await v.table("Late source"));
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, p.partyId, {
        operatorId: OPERATOR,
        billId: p.tabId,
        groups: [{ release: "fire", lines: [{ menuItemId: v.item("Burger"), quantity: "2" }] }],
      }),
    );
    const lines = await v.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, p.tabId));
    await inTx(v, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ latePeriodName: "Lunch", lateConfirmedBy: OPERATOR, sentNutrition: null })
        .where(eq(workingOrderLines.id, lines[1]!.id)),
    );
    const contexts = await v.db
      .select({ latePeriodName: workingOrderLines.latePeriodName })
      .from(workingOrderLines)
      .where(
        inArray(
          workingOrderLines.id,
          lines.map((line) => line.id),
        ),
      );
    expect(contexts.map((context) => context.latePeriodName).sort()).toEqual(
      ["Lunch", null].sort(),
    );
    const beforeReprint = (await printedBy(grill)).length;
    await inTx(v, (tx) => reprintOrderTickets(tx, v.cfg, p.tabId));
    const reprinted = await slipsSince(grill, beforeReprint);
    expect(reprinted.map((paper) => paper.filter((line) => /^BURG × /.test(line)))).toEqual([
      ["BURG × 1", "BURG × 1"],
    ]);
    const agreedMark = `** ${KITCHEN_LATE_SEND_WORDS.es.mark.toLocaleUpperCase("es")} **`;
    expect(reprinted[0]!.includes(agreedMark)).toBe(true);
    let before = (await printedBy(grill)).length;
    await inTx(v, (tx) =>
      enqueueOrderKitchenNoteChange(tx, v.cfg, [p.tabId], { before: null, after: "Together" }),
    );
    expect(
      (await slipsSince(grill, before)).map((paper) =>
        paper.filter((line) => /^BURG × /.test(line)),
      ),
    ).toEqual([["BURG × 2"]]);
    before = (await printedBy(grill)).length;
    const destination = await v.table("Late destination");
    const command = await commandFor(v, p.partyId);
    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, p.partyId, destination, { ...command, otherPartyId: null }),
    );
    expect(
      (await slipsSince(grill, before)).map((paper) =>
        paper.filter((line) => /^BURG × /.test(line)),
      ),
    ).toEqual([["BURG × 2"]]);
    before = (await printedBy(grill)).length;
    const items = await ticketItemsWithBill(v.db).where(
      eq(workingOrderLines.workingOrderId, p.tabId),
    );
    expect(items.map((item) => item.quantity)).toEqual([1000, 1000]);
    await inTx(v, (tx) =>
      enqueueCorrectionSlips(
        tx,
        v.cfg,
        p.tabId,
        items.map((item) => ({
          workingOrderLineId: item.workingOrderLineId,
          stationId: item.stationId,
          quantity: 1000,
          wasStarted: false,
        })),
        "VOID",
      ),
    );
    expect(
      await inTx(v, (tx) =>
        readWholePortionLines(
          tx,
          lines.map((line) => line.id),
        ),
      ),
    ).toEqual(new Set(lines.map((line) => line.id)));
    expect(
      (await slipsSince(grill, before)).map((paper) =>
        paper.filter((line) => /^BURG × /.test(line)),
      ),
    ).toEqual([["BURG × 2"]]);
    const cancelled = (
      await v.db.select().from(kitchenNotices).where(eq(kitchenNotices.workingOrderId, p.tabId))
    ).filter((notice) => notice.kind === "void");
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]!.quantity).toBe(2000);
  });

  it("F6 combines identical held portions within the same MOVED group", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    await inTx(v, async (tx) =>
      setStationPrinting(tx, { ticketGrouping: "combined", printHeldWork: true }, [
        await activeStationId(tx, "Grill"),
      ]),
    );
    const p = await seat(v, await v.table("Held source"));
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, p.partyId, {
        operatorId: OPERATOR,
        billId: p.tabId,
        groups: [{ release: "hold", lines: [{ menuItemId: v.item("Burger"), quantity: "2" }] }],
      }),
    );
    const before = (await printedBy(grill)).length;
    const destination = await v.table("Held destination");
    const command = await commandFor(v, p.partyId);
    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, p.partyId, destination, { ...command, otherPartyId: null }),
    );
    const papers = await slipsSince(grill, before);
    expect(papers).toHaveLength(1);
    expect(papers[0]).toContain(kitchenTicketWords("es").hold);
    expect(papers[0]!.filter((line) => /^BURG × /.test(line))).toEqual(["BURG × 2"]);
  });

  it("keeps two whole measured portions separate under combined", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    await inTx(v, async (tx) => {
      const [gram] = await tx.select({ id: units.id }).from(units).where(eq(units.seedKey, "g"));
      await assignProductUnit(tx, v.productId("Burger"), gram!.id);
      await publishWorkingMenu(tx, v.tables.menuId);
    });
    const p = await seat(v, await v.table("Measured source"));
    await order(v, p.tabId, "Burger", "Burger");
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, p.partyId);
    const destination = await v.table("Measured destination");
    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, p.partyId, destination, { ...command, otherPartyId: null }),
    );
    const papers = await slipsSince(grill, before);
    expect(papers).toHaveLength(1);
    expect(papers[0]!.filter((line) => /^BURG .* g$/.test(line))).toEqual(["BURG 1 g", "BURG 1 g"]);
  });

  it("keeps identical portions from distinct groups separate under combined", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const p = await seat(v, await v.table("Group source"));
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, p.partyId, {
        groups: [
          { release: "fire", lines: [{ menuItemId: v.item("Burger"), quantity: "1" }] },
          { release: "fire", lines: [{ menuItemId: v.item("Burger"), quantity: "1" }] },
        ],
        billId: p.tabId,
        operatorId: OPERATOR,
      }),
    );
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, p.partyId);
    const destination = await v.table("Group destination");
    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, p.partyId, destination, { ...command, otherPartyId: null }),
    );
    const papers = await slipsSince(grill, before);
    expect(papers).toHaveLength(1);
    expect(papers[0]!.slice(-5)).toEqual(["GRUPO 1", "BURG × 1", "GRUPO 2", "BURG × 1", ""]);
  });
  afterEach(() =>
    withTransaction(db, async (tx) => {
      await setStationPrinting(tx, { ticketGrouping: "combined", printHeldWork: false });
    }),
  );
  const dishLines = (lines: readonly string[]) => lines.filter((text) => /^[A-Z]+ × /.test(text));

  it("with separate quantities, a fired 3 Burger and a held 2 Paella print one entry of 1 each, as their tickets did", async () => {
    const v = await setupPartyVenue(db);
    await inTx(v, (tx) =>
      setStationPrinting(tx, { ticketGrouping: "separate", printHeldWork: true }),
    );
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    await inTx(v, async (tx) =>
      setStationPrinting(tx, { ticketGrouping: "separate", printHeldWork: true }, [
        await activeStationId(tx, "Grill"),
      ]),
    );
    const table122 = await v.table("Table 122");
    const { partyId, tabId } = await seat(v, await v.table("Table 121"));
    const tickets = (await printedBy(grill)).length;
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, partyId, {
        groups: [
          { lines: [{ menuItemId: v.item("Burger"), quantity: "3" }], release: "fire" },
          { lines: [{ menuItemId: v.item("Paella"), quantity: "2" }], release: "hold" },
        ],
        operatorId: OPERATOR,
        billId: tabId,
      }),
    );
    expect((await slipsSince(grill, tickets)).map(dishLines)).toEqual(
      expect.arrayContaining([
        ["BURG × 1", "BURG × 1", "BURG × 1"],
        ["PAELLA × 1", "PAELLA × 1"],
      ]),
    );
    const numbers = await numbersOf([tabId]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table122, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Table 121", "Table 122", [
        "BURG × 1",
        "BURG × 1",
        "BURG × 1",
        kitchenTicketWords("es").hold,
        `${kitchenTicketWords("es").group} 2`,
        "PAELLA × 1",
        "PAELLA × 1",
      ]),
    ]);
  });

  it("with combined quantities, two lines of one Burger on one ticket print as one entry of 2", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table124 = await v.table("Table 124");
    const { partyId, tabId } = await seat(v, await v.table("Table 123"));
    const tickets = (await printedBy(grill)).length;
    await order(v, tabId, "Burger", "Burger");
    expect((await slipsSince(grill, tickets)).map(dishLines)).toEqual([["BURG × 2"]]);
    const numbers = await numbersOf([tabId]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table124, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Table 123", "Table 124", ["BURG × 2"]),
    ]);
  });

  it("with combined quantities, one Burger sent on each of two tickets prints as one entry of 2", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table126 = await v.table("Table 126");
    const { partyId, tabId } = await seat(v, await v.table("Table 125"));
    const tickets = (await printedBy(grill)).length;
    await order(v, tabId, "Burger");
    await order(v, tabId, "Burger");
    expect((await slipsSince(grill, tickets)).map(dishLines)).toEqual([["BURG × 1"], ["BURG × 1"]]);
    const numbers = await numbersOf([tabId]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table126, { ...command, otherPartyId: null }),
    );

    expect(await slipsSince(grill, before)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(tabId)}`, "Table 125", "Table 126", ["BURG × 2"]),
    ]);
  });

  it("with combined quantities, two tickets of one Burger reprinted as one entry of 2 still print as one entry of 2", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    const table128 = await v.table("Table 128");
    const { partyId, tabId } = await seat(v, await v.table("Table 127"));
    await order(v, tabId, "Burger");
    await order(v, tabId, "Burger");
    const reprinted = (await printedBy(grill)).length;
    await inTx(v, (tx) => reprintOrderTickets(tx, v.cfg, tabId));
    expect((await slipsSince(grill, reprinted)).map(dishLines)).toEqual([["BURG × 2"]]);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table128, { ...command, otherPartyId: null }),
    );

    expect((await slipsSince(grill, before)).map(dishLines)).toEqual([["BURG × 2"]]);
  });

  it("with combined quantities, two tickets of one Burger reprinted as one entry of 2, its reprint unprinted, still print as one entry of 2 after Transfer items moves both", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 131"));
    await order(v, tabId, "Paella");
    const second = await split(v, partyId, tabId, [1]);
    await order(v, tabId, "Burger");
    await order(v, tabId, "Burger");
    await inTx(v, (tx) => reprintOrderTickets(tx, v.cfg, tabId));
    const lineNos = (
      await db
        .select({ lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, tabId))
    ).map(({ lineNo }) => ({ lineNo }));
    expect(lineNos).toHaveLength(2);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => transferItems(tx, v.cfg, tabId, second, lineNos, command));

    expect((await slipsSince(grill, before)).map(dishLines)).toEqual([["BURG × 2"]]);
  });

  it("with combined quantities, two tickets of one Burger reprinted as one entry of 2, its reprint unprinted, still print as one entry of 2 after Merge bills", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 132"));
    await order(v, tabId, "Paella");
    const second = await split(v, partyId, tabId, [1]);
    await order(v, tabId, "Burger");
    await order(v, tabId, "Burger");
    await inTx(v, (tx) => reprintOrderTickets(tx, v.cfg, tabId));
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => mergeBills(tx, v.cfg, second, tabId, command));

    expect((await slipsSince(grill, before)).map(dishLines)).toEqual([["BURG × 2"]]);
  });

  it("with combined quantities, one Burger sent twice while the station had no printer prints as one entry of 2", async () => {
    const v = await setupPartyVenue(db);
    const table130 = await v.table("Table 130");
    const { partyId, tabId } = await seat(v, await v.table("Table 129"));
    await order(v, tabId, "Burger");
    await order(v, tabId, "Burger");
    const kitchenPrinterId = await kitchenPrinter(v);
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table130, { ...command, otherPartyId: null }),
    );

    expect((await slipsSince(kitchenPrinterId, 0)).map(dishLines)).toEqual([["BURG × 2"]]);
  });
});

describe("a station's print-MOVED-slips choice", () => {
  /**
   * A party at Table 21 with a fired Burger at the Grill; Move guests takes it to Table 22. `null`
   * leaves the Grill's choice never set.
   */
  async function moveGuestsWithBurger(on: boolean | null) {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger"]);
    await inTx(v, async (tx) => {
      const id = await activeStationId(tx, "Grill");
      if (on === null)
        await tx
          .update(kitchenStations)
          .set({ printMovedSlips: null })
          .where(eq(kitchenStations.id, id));
      else await setStationPrinting(tx, { printMovedSlips: on }, [id]);
    });
    const table21 = await v.table("Table 21");
    const table22 = await v.table("Table 22");
    const { partyId, tabId } = await seat(v, table21);
    await orderForParty(v, partyId, ["Burger"], tabId);
    const printed = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table22, { ...command, otherPartyId: null }),
    );

    return { v, grill, tabId, slips: (await printedBy(grill)).slice(printed) };
  }

  it("off, Move guests prints no MOVED slip and still records the moved notice", async () => {
    const { tabId, slips } = await moveGuestsWithBurger(false);

    expect(slips).toEqual([]);
    expect(await noticesOf([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 22" },
    ]);
  });

  it("on, Move guests prints the MOVED slip", async () => {
    const { tabId, slips } = await moveGuestsWithBurger(true);

    expect(slips).toHaveLength(1);
    expect(slips[0]).toContain("*** MOVIDO ***");
    expect(slips[0]).toContain("De: Table 21 · A: Table 22\n");
    expect(await noticesOf([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", lineName: "BURG", movedTo: "Table 22" },
    ]);
  });

  it("a station whose MOVED slips choice was never set prints MOVED slips", async () => {
    const { slips } = await moveGuestsWithBurger(null);

    expect(slips).toHaveLength(1);
    expect(slips[0]).toContain("*** MOVIDO ***");
    expect(slips[0]).toContain("De: Table 21 · A: Table 22\n");
  });

  it("off, a VOID still prints its correction slip", async () => {
    const { v, grill, tabId } = await moveGuestsWithBurger(false);
    const printed = (await printedBy(grill)).length;

    await inTx(v, async (tx) => {
      const fired = await tx
        .select({
          workingOrderLineId: ticketItems.workingOrderLineId,
          stationId: ticketItems.stationId,
        })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, tabId));
      await enqueueCorrectionSlips(
        tx,
        v.cfg,
        tabId,
        fired.map((item) => ({ ...item, quantity: 1000, wasStarted: false })),
        "VOID",
      );
    });

    const slips = (await printedBy(grill)).slice(printed);
    expect(slips).toHaveLength(1);
    expect(slips[0]).not.toContain("*** MOVIDO ***");
    expect(slips[0]).toContain("BURG");
  });
});

describe("a prep station's own print-MOVED-slips choice", () => {
  async function stationIdOf(name: string): Promise<string> {
    const [station] = await db
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(and(eq(kitchenStations.name, name)));
    return station!.id;
  }

  async function stationPrints(v: PartyVenue, name: string, printMovedSlips: boolean) {
    const id = await stationIdOf(name);
    await inTx(v, (tx) => updateStation(tx, id, { printMovedSlips }));
  }

  /**
   * Burger at the Grill and Flan at Desserts, both fired at Table 31; Move guests takes them to Table
   * 32. A `null` for Desserts leaves its choice never set.
   */
  async function moveGuestsWithBurgerAndFlan(grill: boolean, desserts: boolean | null) {
    const v = await setupPartyVenue(db);
    const grillPrinter = await stationWithPrinter(v, "Grill", ["Burger"]);
    const dessertsPrinter = await stationWithPrinter(v, "Desserts", ["Flan"]);
    await stationPrints(v, "Grill", grill);
    if (desserts === null) {
      const id = await stationIdOf("Desserts");
      await inTx(v, (tx) =>
        tx.update(kitchenStations).set({ printMovedSlips: null }).where(eq(kitchenStations.id, id)),
      );
    } else await stationPrints(v, "Desserts", desserts);
    const { partyId, tabId } = await seat(v, await v.table("Table 31"));
    await orderForParty(v, partyId, ["Burger", "Flan"], tabId);
    const printed = {
      grill: (await printedBy(grillPrinter)).length,
      desserts: (await printedBy(dessertsPrinter)).length,
    };
    const table32 = await v.table("Table 32");
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, partyId, table32, { ...command, otherPartyId: null }),
    );

    return {
      tabId,
      grill: (await printedBy(grillPrinter)).slice(printed.grill),
      desserts: (await printedBy(dessertsPrinter)).slice(printed.desserts),
    };
  }

  it("Grill off and Desserts never chosen: Move guests prints at Desserts only and records notices at both", async () => {
    const { tabId, grill, desserts } = await moveGuestsWithBurgerAndFlan(false, null);

    expect(grill).toEqual([]);
    expect(desserts).toHaveLength(1);
    expect(desserts[0]).toContain("*** MOVIDO ***");
    expect(desserts[0]).toContain("FLAN");
    expect(byDish(await noticesOf([tabId]))).toEqual([
      ["BURG", tabId, "Table 32"],
      ["FLAN", tabId, "Table 32"],
    ]);
  });

  it("Grill on and Desserts off: Move guests prints at the Grill only", async () => {
    const { grill, desserts } = await moveGuestsWithBurgerAndFlan(true, false);

    expect(grill).toHaveLength(1);
    expect(grill[0]).toContain("*** MOVIDO ***");
    expect(grill[0]).toContain("BURG");
    expect(desserts).toEqual([]);
  });

  it("after Merge bills with every station off, no slip prints and the station queue still shows the merged bill's number", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    await stationPrints(v, "Grill", false);
    const { partyId, tabId } = await seat(v, await v.table("Table 33"));
    await updateHeldOrder({ admission: testTradingAdmission(), db: v.db }, v.cfg, tabId, {
      revision: (await billRow(v, tabId)).revision,
      lines: [{ menuItemId: v.item("Water"), quantity: "1" }],
      operatorId: OPERATOR,
    });
    const second = await split(v, partyId, tabId, [1]);
    await order(v, tabId, "Paella");
    await order(v, second, "Burger");
    const n28 = (await numbersOf([second])).get(second);
    const before = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => mergeBills(tx, v.cfg, tabId, second, command));

    expect(await slipsSince(grill, before)).toEqual([]);
    const grillId = await stationIdOf("Grill");
    const queues = await inTx(v, (tx) => listStationQueues(tx, [grillId]));
    expect(n28).toBeDefined();
    expect(queues.get(grillId)!.find((group) => group.orderId === tabId)).toMatchObject({
      formerNumbers: [n28],
    });
  });
});

it("moves 32,772 lines, preserves sent numbers and portions, then moves the complete bill", async () => {
  const v = await setupPartyVenue(db);
  const source = await seat(v, await v.table("Large source"));
  const target = {
    partyId: source.partyId,
    tabId: await inTx(v, (tx) => insertPartyBill(tx, v.cfg, source.partyId)),
  };
  await inTx(v, (tx) =>
    addGroupedTabRound(tx, v.cfg, source.tabId, [{ menuItemId: v.item("Water"), quantity: "1" }]),
  );
  await order(v, target.tabId, "Water");
  const [template] = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, source.tabId));
  const [originalTicket] = await db
    .select()
    .from(ticketItems)
    .where(eq(ticketItems.workingOrderLineId, template!.id));
  const unrelated = await ticketItemsWithBill(db).where(
    eq(workingOrderLines.workingOrderId, target.tabId),
  );
  // Leave enough fired items past 32,766 after the held and made-here exclusions.
  const ids = [template!.id, ...Array.from({ length: 32771 }, () => randomUUID())];
  const number = (await billRow(v, source.tabId)).orderNumber;
  await inTx(v, async (tx) => {
    const [printed, unprinted] = await tx
      .insert(orderGroups)
      .values([
        {
          partyId: source.partyId,
          state: "held",
          position: 2,
          submittedBy: OPERATOR,
          holdPrintedAt: new Date().toISOString(),
        },
        { partyId: source.partyId, state: "held", position: 3, submittedBy: OPERATOR },
      ])
      .returning();
    await recordHeldPaper(tx, printed!.id, new Set([originalTicket!.stationId]));
    await tx
      .update(workingOrderLines)
      .set({ cohortId: template!.id, cohortOrdinal: 1, wholePortion: true })
      .where(eq(workingOrderLines.id, template!.id));
    await insertInChunks(
      tx,
      workingOrderLines,
      ids.slice(1).map((id, index) => ({
        ...template!,
        id,
        lineNo: index + 2,
        cohortId: id,
        cohortOrdinal: index + 2,
        wholePortion: true,
        groupId: index === 0 ? printed!.id : index === 1 ? unprinted!.id : template!.groupId,
      })),
    );
    await insertInChunks(
      tx,
      ticketItems,
      ids.slice(1).map((id, index) => ({
        ...originalTicket!,
        id: randomUUID(),
        workingOrderLineId: id,
        firedAt: index < 2 ? null : originalTicket!.firedAt,
        madeHere: index === 2,
        sentOrderNumber: index === 3 ? 456 : null,
      })),
    );
  });
  const moved = await inTx(v, (tx) =>
    moveOrderLines(tx, v.cfg, source.tabId, target.tabId, undefined),
  );
  expect(moved).toEqual(ids);
  expect(await linesOf(source.tabId)).toEqual([]);
  const destination = await linesOf(target.tabId);
  expect(destination.slice(1).map((row) => row.id)).toEqual(ids);
  const tickets = await ticketItemsWithBill(db).where(
    eq(workingOrderLines.workingOrderId, target.tabId),
  );
  const sent = new Map(tickets.map((row) => [row.workingOrderLineId, row.sentOrderNumber]));
  expect(ids.slice(0, 6).map((id) => sent.get(id))).toEqual([
    number,
    number,
    null,
    null,
    456,
    number,
  ]);
  const movedIds = new Set(ids);
  expect(tickets.filter((row) => !movedIds.has(row.workingOrderLineId))).toEqual(unrelated);
  const events = await db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.fromOrderId, source.tabId));
  expect(events).toHaveLength(32772);
  expect(new Set(events.map((row) => row.lineId))).toEqual(new Set(ids));
  expect(events.every((row) => row.kind === "dish.moved" && row.toOrderId === target.tabId)).toBe(
    true,
  );

  const destinationTable = await v.table("Large destination");
  const expectedPartyRevision = await revisionOf(v, target.partyId);
  await inTx(v, (tx) =>
    moveBill(
      tx,
      v.cfg,
      target.tabId,
      { tableId: destinationTable },
      {
        operatorId: OPERATOR,
        expectedPartyRevision,
        otherPartyId: null,
      },
    ),
  );
  expect((await billRow(v, target.tabId)).partyId).not.toBe(target.partyId);
  expect((await linesOf(target.tabId)).map((row) => row.id)).toEqual(
    destination.map((row) => row.id),
  );
});

describe("a moved dish keeps its kitchen state and is not sent again (owner, 2026-09-01)", () => {
  /** The Grill screen's entries for `lineId`, as `listStationQueues` gives them to the station. */
  async function onGrill(v: PartyVenue, lineId: string) {
    return inTx(v, async (tx) => {
      const grillId = await activeStationId(tx, "Grill");
      return (await listStationQueues(tx, [grillId])).get(grillId)!.flatMap((group) =>
        group.items
          .filter((item) => item.workingOrderLineId === lineId)
          .map(({ id, state, quantity, requestedAt, firedAt, readyAt }) => ({
            orderId: group.orderId,
            id,
            state,
            quantity,
            requestedAt,
            firedAt,
            readyAt,
          })),
      );
    });
  }

  /** Marks the bill's sent Burger ready at the Grill; returns its line id. */
  async function readyBurger(v: PartyVenue, billId: string): Promise<string> {
    const burger = (await linesOf(billId)).find((l) => l.productId === v.productId("Burger"))!;
    await inTx(v, async (tx) => {
      const [item] = await tx
        .select({ id: ticketItems.id })
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, burger.id));
      await advanceTicketItem(tx, item!.id, "preparing");
      await advanceTicketItem(tx, item!.id, "ready");
    });
    return burger.id;
  }

  it("Merge bills: the merged-in Burger stays ready on the Grill screen and only a MOVED slip prints", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 301"));
    await order(v, tabId, "Paella", "Burger");
    const second = await split(v, partyId, tabId, [2]);
    const burger = await readyBurger(v, second);
    const before = await onGrill(v, burger);
    expect(before).toEqual([expect.objectContaining({ orderId: second, state: "ready" })]);
    const numbers = await numbersOf([tabId, second]);
    const printed = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => mergeBills(tx, v.cfg, tabId, second, command));

    expect(await onGrill(v, burger)).toEqual(before.map((entry) => ({ ...entry, orderId: tabId })));
    expect(await slipsSince(grill, printed)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(second)} -> ${numbers.get(tabId)}`,
        "Table 301",
        "Table 301",
        ["BURG × 1"],
      ),
    ]);
  });

  it("Move dishes: the moved Burger stays ready on the Grill screen and only a MOVED slip prints", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const { partyId, tabId } = await seat(v, await v.table("Table 302"));
    await order(v, tabId, "Paella", "Burger");
    const burger = await readyBurger(v, tabId);
    const before = await onGrill(v, burger);
    expect(before).toEqual([expect.objectContaining({ orderId: tabId, state: "ready" })]);
    const printed = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    const { billId } = await inTx(v, (tx) =>
      moveDishes(tx, v.cfg, tabId, null, [burger], { ...command, partyId }),
    );

    expect(await onGrill(v, burger)).toEqual(
      before.map((entry) => ({ ...entry, orderId: billId })),
    );
    const numbers = await numbersOf([tabId, billId]);
    expect(await slipsSince(grill, printed)).toEqual([
      movedSlip(
        "Grill",
        `Pedido ${numbers.get(tabId)} -> ${numbers.get(billId)}`,
        "Table 302",
        "Table 302",
        ["BURG × 1"],
      ),
    ]);
  });

  it("Split table keeps the Burger ready and prints both destinations", async () => {
    const v = await setupPartyVenue(db);
    const grill = await stationWithPrinter(v, "Grill", ["Burger", "Paella"]);
    const table303 = await v.table("Table 303");
    const table304 = await v.table("Table 304");
    const { partyId, tabId } = await seat(v, table303);
    await join(v, partyId, table304);
    await order(v, tabId, "Paella", "Burger");
    const leaving = await split(v, partyId, tabId, [2]);
    const burger = await readyBurger(v, leaving);
    const before = await onGrill(v, burger);
    expect(before).toEqual([expect.objectContaining({ orderId: leaving, state: "ready" })]);
    const numbers = await numbersOf([leaving]);
    const printed = (await printedBy(grill)).length;
    const command = await commandFor(v, partyId);

    await inTx(v, (tx) => splitTable(tx, v.cfg, partyId, table304, leaving, command));

    expect(await onGrill(v, burger)).toEqual(before);
    expect(await slipsSince(grill, printed)).toEqual([
      movedSlip("Grill", `Pedido ${numbers.get(leaving)}`, "Table 303, Table 304", "Table 304", [
        "BURG × 1",
      ]),
      movedSlip("Grill", await justOrderLine(tabId), "Table 303, Table 304", "Table 303", [
        "PAELLA × 1",
      ]),
    ]);
  });
});

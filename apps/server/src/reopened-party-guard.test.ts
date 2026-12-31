import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { billDiscounts, parties, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readPendingDiscounts } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal, subtractDecimal } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { readLineCancellations } from "./line-service-state.js";
import type { CancelItemAsk } from "./line-cancel.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { placeGrouped } from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  COMP_BILL_REASON,
  cancelItemHttp,
  cancelItemsRequest,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { createTable } from "./testing/live-table.js";
import { expectKeptCancelled, filedNow, seedUnserved } from "./testing/kept-cancelled-dish.js";
import { credit, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  closeReopening,
  dishesOf,
  finishTable,
  payInCash,
  printBill,
  reopenInPlace,
  revisionOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;
/** A table Finish table closed: `reopened` is its bill open again (Torte, Croquettes), `other` the
 * one left closed (Octopus). `reopened` was paid 38.00 and then corrected by 3.00: an edit of a
 * reopened bill paid exactly what its receipt says is still refused `sale.already_settled`, as
 * `issueIfFullyPaid` takes it for a bill to settle. */
let party: { partyId: string; reopened: string; other: string };
let filed: ReturnType<typeof filedNow>;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    // A receipt is emailed only with an address for the guest to answer.
    db.run(sql`update departments set receipt_text = json_object('email', 'sala@example.test')`);
  },
});

async function dish(billId: string, name: string) {
  return (await dishesOf(venue, billId)).find((line) => line.name === name)!;
}

async function dishNames(billId: string): Promise<string[]> {
  return (await dishesOf(venue, billId)).map((line) => line.name);
}

/** The party's revision and the named bills' edit state, as a till that just read them sends. */
async function asRead(partyId: string, ...billIds: string[]) {
  return {
    partyId,
    expectedPartyRevision: revisionOf(venue, partyId),
    expectedEdits: await inTx(venue, async (tx) => {
      const edits = [];
      for (const id of [...billIds].sort()) edits.push(await readBillEditState(tx, id));
      return edits;
    }),
  };
}

const act = (method: string, path: string, body?: unknown, app = venue.app) =>
  send(app, venue.supervisorTill, method, path, body);

async function moveDish(
  partyId: string,
  fromBillId: string,
  name: string,
  to: { toBillId: string | null } | { toTableId: string },
): Promise<Answer> {
  const path = `/api/bills/${fromBillId}/move-dishes`;
  return act("POST", path, {
    ...((await observedBillActionBody(venue.db, path, { toBillId: null, ...to })) as object),
    toBillId: "toBillId" in to ? to.toBillId : undefined,
    partyId,
    expectedPartyRevision: revisionOf(venue, partyId),
    lineIds: [(await dish(fromBillId, name)).id],
  });
}

/** Cancels one portion of the served dish, taking its charge off. */
async function cancelOne(
  billId: string,
  name: string,
  overrides: Partial<CancelItemAsk> = {},
): Promise<Answer> {
  return cancelItemHttp(
    venue.db,
    venue.app,
    venue.supervisorTill,
    billId,
    (await dish(billId, name)).lineNo,
    "1",
    { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)), ...overrides },
  );
}

async function discountBill(billId: string, lineId: string | null = null): Promise<Answer> {
  const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  return act("POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await billRevisionOf(venue, billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lineId,
    reasonId,
    action: "discount_percent",
    percentBp: 1000,
    note: null,
  });
}

function heldDiscounts(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ id: billDiscounts.id })
      .from(billDiscounts)
      .where(eq(billDiscounts.workingOrderId, billId)),
  );
}

async function partyState(partyId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ state: parties.state }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.state;
}

function lastSaleRowid(): number {
  const [row] = venue.db.all<{ rowid: number }>(sql`select max(rowid) as rowid from sales`);
  return row!.rowid;
}

/** The sales filed after `rowid`, oldest first: whose bill each is, or which receipt it corrects. */
function salesSince(rowid: number) {
  return venue.db.all<{ workingOrderId: string | null; correctsSaleId: string | null }>(
    sql`select working_order_id as workingOrderId, corrects_sale_id as correctsSaleId
      from sales where rowid > ${rowid} order by rowid`,
  );
}

function invoiceOf(billId: string): string {
  const [row] = venue.db.all<{ id: string }>(
    sql`select id from sales where working_order_id = ${billId}`,
  );
  return row!.id;
}

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const refusal = ({ status, json }: Answer) => ({ status, code: json.code, params: json.params });
const notOpen = (partyId: string) => ({
  status: 409,
  code: "party.not_open",
  params: { partyId },
});

beforeEach(async () => {
  party = await reopenedInClosedParty({ correctedBy3: true });
  filed = filedNow(venue);
});

/** {@link party}'s table, its reopened bill corrected by 3.00 only with `correctedBy3`. */
async function reopenedInClosedParty({ correctedBy3 }: { correctedBy3: boolean }) {
  const { partyId, tabId } = await seatedWith(venue, TORTE, "Octopus");
  // Two portions on one line, which the order route does not make, so cancelling one keeps the line.
  await inTx(venue, (tx) =>
    placeGrouped(
      tx,
      venue.cfg,
      { partyId, tabId },
      [{ menuItemId: venue.offerFor("Croquettes"), quantity: "2" }],
      "fire",
      venue.operatorId,
    ),
  );
  ok(await serve(venue, { partyId }, tabId));
  const moved = await moveDish(partyId, tabId, "Octopus", { toBillId: null });
  ok(moved);
  const made = { partyId, reopened: tabId, other: moved.json.billId as string };
  await payInCash(venue, made.reopened, "38.00");
  await payInCash(venue, made.other, "20.00");
  await finishTable(venue, made);
  if (correctedBy3) await credit(venue, made.reopened, "2.73", "-3.00");
  ok(await reopenInPlace(venue, made.reopened));
  expect(await partyState(partyId)).toBe("closed");
  return made;
}

describe("a bill reopened in a party Finish table closed", () => {
  it("keeps a served dish and its charge on the reopened bill", async () => {
    const before = await dishesOf(venue, party.reopened);
    const revision = revisionOf(venue, party.partyId);
    expect(await cancelOne(party.reopened, "Croquettes")).toMatchObject({
      status: 409,
      json: { code: "ticket.already_served" },
    });
    expect(await dishesOf(venue, party.reopened)).toEqual(before);
    expect(revisionOf(venue, party.partyId)).toBe(revision);
    expect(filedNow(venue)).toEqual(filed);
  });

  it("cancels one of two unserved dishes", async () => {
    seedUnserved(venue, party.reopened);
    const before = revisionOf(venue, party.partyId);
    const answer = await cancelOne(party.reopened, "Croquettes");
    ok(answer);
    expect((await dish(party.reopened, "Croquettes")).quantity).toBe(1000);
    expect(revisionOf(venue, party.partyId)).toBeGreaterThan(before);
    expect(await partyState(party.partyId)).toBe("closed");
    expect(filedNow(venue)).toEqual(filed);
  });

  it("cancels its dishes together in one request", async () => {
    seedUnserved(venue, party.reopened);
    const ids = (await dishesOf(venue, party.reopened)).map(({ id }) => id);
    expect(ids).toHaveLength(2);
    const { path, body } = await cancelItemsRequest(venue.db, party.reopened, ids, {
      outcome: "keep_charge",
      preparationStarted: true,
    });
    ok(await act("POST", path, body));
    const left = await cancelItemsRequest(venue.db, party.reopened, ids);
    expect(
      (left.body.dishes as { expectedContext: { components: unknown[] } }[]).map(
        ({ expectedContext }) => expectedContext.components,
      ),
    ).toMatchObject([[{ cancelledQuantity: "1.000" }], [{ cancelledQuantity: "2.000" }]]);
    expect(await partyState(party.partyId)).toBe("closed");
    expect(filedNow(venue)).toEqual(filed);
  });

  it("cancels its dishes together taking their charge off, keeping the dish its receipt lists", async () => {
    seedUnserved(venue, party.reopened);
    const [torte, croquettes] = await dishesOf(venue, party.reopened);
    const totalBefore = await inTx(venue, (tx) => storedOrderTotal(tx, party.reopened));
    const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON));
    const { path, body } = await cancelItemsRequest(
      venue.db,
      party.reopened,
      [torte!.id, croquettes!.id],
      { reasonId },
    );
    ok(await act("POST", path, body));
    expect(await dishNames(party.reopened)).toEqual(["Torte"]);
    const withoutCroquettes = subtractDecimal(totalBefore, centsToDecimal(croquettes!.lineTotal));
    await expectKeptCancelled(venue, party.reopened, torte!, withoutCroquettes, filed);
    expect(await partyState(party.partyId)).toBe("closed");
  });

  it("cancels all of an unserved dish its receipt lists, keeping the dish the receipt names", async () => {
    seedUnserved(venue, party.reopened);
    const before = revisionOf(venue, party.partyId);
    const torte = await dish(party.reopened, TORTE);
    const totalBefore = await inTx(venue, (tx) => storedOrderTotal(tx, party.reopened));
    ok(await cancelOne(party.reopened, TORTE));
    expect(await dishNames(party.reopened)).toEqual(["Torte", "Croquettes"]);
    await expectKeptCancelled(venue, party.reopened, torte, totalBefore, filed);
    expect(revisionOf(venue, party.partyId)).toBeGreaterThan(before);
    expect(await partyState(party.partyId)).toBe("closed");
  });

  it("drops the discount held on a dish its receipt lists once all of that dish is cancelled", async () => {
    seedUnserved(venue, party.reopened);
    const torte = await dish(party.reopened, TORTE);
    ok(await discountBill(party.reopened, torte.id));
    const held = () => inTx(venue, (tx) => readPendingDiscounts(tx, [party.reopened]));
    expect((await held()).map(({ lineId, origin }) => [lineId, origin])).toEqual([
      [torte.id, "given"],
    ]);
    ok(await cancelOne(party.reopened, TORTE));
    expect(await held()).toEqual([]);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, party.reopened))).toBe(
      centsToDecimal((await dish(party.reopened, "Croquettes")).lineTotal),
    );
  });

  it("takes a discount", async () => {
    ok(await discountBill(party.reopened));
    expect(await heldDiscounts(party.reopened)).toHaveLength(1);
    expect(filedNow(venue)).toEqual(filed);
  });

  it("splits a dish off to a new bill, which lands in the same closed party", async () => {
    const before = revisionOf(venue, party.partyId);
    const moved = await moveDish(party.partyId, party.reopened, TORTE, { toBillId: null });
    ok(moved);
    const newBill = moved.json.billId as string;
    const [bill] = await inTx(venue, (tx) =>
      tx
        .select({ partyId: workingOrders.partyId, status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, newBill)),
    );
    expect(bill).toEqual({ partyId: party.partyId, status: "open" });
    expect(await dishNames(newBill)).toEqual(["Torte"]);
    expect(await dishNames(party.reopened)).toEqual(["Croquettes"]);
    expect(revisionOf(venue, party.partyId)).toBe(before + 1);
    expect(await partyState(party.partyId)).toBe("closed");
    expect(filedNow(venue)).toEqual(filed);
  });

  it("moves a dish to that party's other bill once it is reopened too", async () => {
    ok(await reopenInPlace(venue, party.other));
    const moved = await moveDish(party.partyId, party.reopened, "Croquettes", {
      toBillId: party.other,
    });
    ok(moved);
    expect(await dishNames(party.other)).toEqual(["Octopus", "Croquettes"]);
    expect(filedNow(venue)).toEqual(filed);
  });

  it("prints its receipt again and emails it", async () => {
    ok(await act("POST", `/api/sales/${party.reopened}/reprint`, {}));
    const emailing = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    ok(
      await act(
        "POST",
        `/api/sales/${party.reopened}/deliveries`,
        { medium: "email", requestKey: randomUUID(), recipient: "guest@example.test" },
        emailing,
      ),
    );
    expect(await statusOf(venue, party.reopened)).toBe("open");
    expect(filedNow(venue)).toEqual(filed);
  });

  it("refuses an edit made from a stale read of the party, moving nothing", async () => {
    const stale = revisionOf(venue, party.partyId) - 1;
    const path = `/api/bills/${party.reopened}/move-dishes`;
    const answer = await act("POST", path, {
      ...((await observedBillActionBody(venue.db, path, { toBillId: null })) as object),
      partyId: party.partyId,
      expectedPartyRevision: stale,
      lineIds: [(await dish(party.reopened, "Croquettes")).id],
    });
    expect(refusal(answer)).toEqual({
      status: 409,
      code: "party.out_of_date",
      params: { partyId: party.partyId, revision: stale + 1 },
    });
    expect(revisionOf(venue, party.partyId)).toBe(stale + 1);
  });

  it("is still refused a move to a table, a merge, a whole move and Pay for items, its party not open", async () => {
    ok(await reopenInPlace(venue, party.other));
    const { id: tableId } = await inTx(venue, (tx) =>
      createTable(tx, { label: "Free table", zoneId: venue.zoneId }),
    );
    const refused = notOpen(party.partyId);
    expect(
      refusal(await moveDish(party.partyId, party.reopened, "Croquettes", { toTableId: tableId })),
    ).toEqual(refused);
    expect(
      refusal(
        await act("POST", `/api/bills/${party.reopened}/merge`, {
          ...(await asRead(party.partyId, party.reopened, party.other)),
          fromBillId: party.other,
        }),
      ),
    ).toEqual(refused);
    expect(
      refusal(
        await act("POST", `/api/bills/${party.reopened}/move`, {
          ...(await asRead(party.partyId, party.reopened)),
          to: { tableId },
        }),
      ),
    ).toEqual(refused);
    expect(
      refusal(
        await act("POST", `/api/working-orders/${party.reopened}/item-payments`, {
          ...(await asRead(party.partyId, party.reopened)),
          submissionId: randomUUID(),
          picks: [{ lineId: (await dish(party.reopened, "Croquettes")).id }],
          tip: "0.00",
          method: "cash",
          applied: "10.00",
          tendered: "10.00",
        }),
      ),
    ).toEqual(refused);
    expect(await dishNames(party.reopened)).toEqual(["Torte", "Croquettes"]);
    expect(filedNow(venue)).toEqual(filed);
  });
});

describe("the new bill a dish moved to off a bill reopened in a closed party", () => {
  async function movedOff(name: string): Promise<string> {
    const moved = await moveDish(party.partyId, party.reopened, name, { toBillId: null });
    ok(moved);
    return moved.json.billId as string;
  }

  it("cancels a dish there", async () => {
    seedUnserved(venue, party.reopened);
    const newBill = await movedOff("Croquettes");
    ok(await cancelOne(newBill, "Croquettes"));
    expect((await dish(newBill, "Croquettes")).quantity).toBe(1000);
    expect(await partyState(party.partyId)).toBe("closed");
    expect(filedNow(venue)).toEqual(filed);
  });

  it("moves the dish back to the reopened bill", async () => {
    const newBill = await movedOff(TORTE);
    ok(await moveDish(party.partyId, newBill, TORTE, { toBillId: party.reopened }));
    expect(await dishNames(party.reopened)).toEqual(["Croquettes", "Torte"]);
    expect(await partyState(party.partyId)).toBe("closed");
  });

  it("prints that bill, closing the reopened bill first", async () => {
    const own = await reopenedInClosedParty({ correctedBy3: false });
    const moved = await moveDish(own.partyId, own.reopened, TORTE, { toBillId: null });
    ok(moved);
    const newBill = moved.json.billId as string;
    const before = lastSaleRowid();

    ok(await printBill(venue, { partyId: own.partyId }, newBill));

    expect(salesSince(before)).toEqual([
      { workingOrderId: null, correctsSaleId: invoiceOf(own.reopened) },
      { workingOrderId: newBill, correctsSaleId: null },
    ]);
    expect(await statusOf(venue, newBill)).toBe("placed");
    expect(await statusOf(venue, own.reopened)).toBe("settled");
    expect(await partyState(own.partyId)).toBe("closed");
  });

  it("refuses to print that bill while the reopened bill's correction history is unusable", async () => {
    const newBill = await movedOff(TORTE);
    const printedBill = await printBill(venue, { partyId: party.partyId }, newBill);
    expect(refusal(printedBill)).toEqual({
      status: 409,
      code: "sale.correction_history_unusable",
      params: {},
    });
    expect(filedNow(venue)).toEqual(filed);
    expect(await statusOf(venue, newBill)).toBe("open");
    expect(await statusOf(venue, party.reopened)).toBe("open");
    expect(await partyState(party.partyId)).toBe("closed");
  });

  it("still cancels there a dish its receipt lists once the reopened bill has closed", async () => {
    seedUnserved(venue, party.reopened);
    const newBill = await movedOff(TORTE);
    closeReopening(venue, party.reopened);
    const torte = await dish(newBill, TORTE);
    ok(await cancelOne(newBill, TORTE));
    expect(await inTx(venue, (tx) => readLineCancellations(tx, [torte.id]))).toEqual(
      new Map([[torte.id, torte.quantity]]),
    );
    expect(await partyState(party.partyId)).toBe("closed");
  });
});

describe("a bill of a closed party that is not reopened", () => {
  it("is still refused while that party's other bill is reopened", async () => {
    expect(refusal(await cancelOne(party.other, "Octopus"))).toEqual(notOpen(party.partyId));
    expect(
      refusal(await moveDish(party.partyId, party.other, "Octopus", { toBillId: null })),
    ).toEqual(notOpen(party.partyId));
    // A discount is judged by the bill's own status, never by its party's.
    expect(refusal(await discountBill(party.other))).toEqual({
      status: 409,
      code: "tab.not_open",
      params: { tabId: party.other },
    });
    expect(await dishNames(party.other)).toEqual(["Octopus"]);
    expect(filedNow(venue)).toEqual(filed);
  });

  it("is refused again once its reopening has closed", async () => {
    closeReopening(venue, party.reopened);
    expect(refusal(await cancelOne(party.reopened, "Croquettes"))).toEqual(notOpen(party.partyId));
    expect(
      refusal(await moveDish(party.partyId, party.reopened, "Croquettes", { toBillId: null })),
    ).toEqual(notOpen(party.partyId));
    expect((await discountBill(party.reopened)).json.code).toBe("tab.not_open");
  });

  it("is refused a cancel naming the reopened bill's edit", async () => {
    const answer = await cancelOne(party.other, "Octopus", {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.reopened)),
    });
    expect(refusal(answer)).toEqual({
      status: 400,
      code: "management.request_invalid",
      params: { field: "expectedEdit.billId" },
    });
    expect(await dishNames(party.other)).toEqual(["Octopus"]);
  });
});

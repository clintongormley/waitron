import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { diningTables } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import {
  inTx,
  seatedWith,
  send,
  statusOf,
  takeCashContribution,
  type Answer,
} from "./testing/bill-venue.js";
import {
  changeGuest,
  CUSTOMER_SEARCH_VENUE,
  expectSameWhenBuiltAgain,
  guestOf,
  readyList,
} from "./testing/customer-search.js";
import { createTable } from "./testing/live-table.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  creditsOf,
  dishesOf,
  finishTable,
  invoiceOf,
  payInCash,
  printBill,
  printed,
  revisionOf,
  split,
} from "./testing/split-after-print-fixture.js";
import { createOpenOrder } from "./working-order-open.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
});

type Party = { partyId: string; tabId: string; tableId: string };
type Held = Awaited<ReturnType<typeof readyList>>;

async function ok(answer: Promise<Answer>) {
  const { status, json } = await answer;
  expect([200, 204], JSON.stringify(json)).toContain(status);
  return json;
}

const post = (path: string, body: unknown) => ok(send(venue.app, venue.cookie, "POST", path, body));

const nameTable = (tableId: string, label: string) =>
  inTx(venue, async (tx) => {
    await tx.update(diningTables).set({ label }).where(eq(diningTables.id, tableId));
  });

const freeTable = async (label: string, zoneId = venue.zoneId) =>
  (await inTx(venue, (tx) => createTable(tx, { label, zoneId }))).id;

async function deliveryTo(deliveryTableId: string) {
  const id = randomUUID();
  const lines = [{ menuItemId: venue.offerFor("Tarta"), quantity: "1" }];
  await inTx(venue, (tx) =>
    createOpenOrder(tx, venue.cfg, id, lines, null, { deliveryTableId, zoneId: venue.counterZone }),
  );
  return id;
}

const nameGuest = ({ partyId }: Party, name: string) =>
  ok(
    send(venue.app, venue.cookie, "PUT", `/api/parties/${partyId}/name`, {
      name,
      expectedPartyRevision: revisionOf(venue, partyId),
    }),
  );

async function move(party: Party, toTableId: string, joining?: Party) {
  const parties = [party, ...(joining === undefined ? [] : [joining])].map((p) => p.partyId);
  return post(`/api/parties/${party.partyId}/move`, {
    toTableId,
    expectedPartyRevision: revisionOf(venue, party.partyId),
    expectedEdits: await inTx(venue, async (tx) => {
      const edits = [];
      for (const id of await readPartyBillIds(tx, parties))
        edits.push(await readBillEditState(tx, id));
      return edits;
    }),
    ...(joining === undefined
      ? {}
      : {
          otherPartyId: joining.partyId,
          expectedOtherPartyRevision: revisionOf(venue, joining.partyId),
        }),
  });
}

async function onBill({ partyId }: Party, billId: string, act: string, body: object) {
  const path = `/api/bills/${billId}/${act}`;
  return post(
    path,
    await observedBillActionBody(venue.db, path, {
      ...body,
      expectedPartyRevision: revisionOf(venue, partyId),
      submissionId: randomUUID(),
    }),
  );
}

/** A party of `name` at a table called `table`, with the dishes sent. */
async function seated(name: string, table: string, ...dishes: string[]) {
  const party = await seatedWith(venue, ...dishes);
  await nameTable(party.tableId, table);
  await nameGuest(party, name);
  return party;
}

/** The last of the bill's dishes on a new bill of the same party. */
async function splitOff(party: Party, billId: string) {
  const dishes = await dishesOf(venue, billId);
  const { billId: other } = await onBill(party, billId, "move-dishes", {
    lineIds: [dishes.at(-1)!.id],
    toBillId: null,
  });
  return other as string;
}

const salesOf = async (held: Held, text: string) =>
  suite.db
    .all<{ id: string }>(salesOfVisits(idSet((await held.list.find(text))!)))
    .map(({ id }) => id)
    .sort();

describe("orders, their guests and their tables", () => {
  it("a table's guest and table are found together", async () => {
    const held = await readyList(suite.db);
    const marta = await seated("Marta Ruiz", "Terrace 3", "Tarta");
    await seated("Marta Vega", "Terrace 4", "Tarta");
    await seated("Bruno", "Garden 3", "Tarta");
    for (const text of ["marta terrace 3", "3 ruiz", "Ruiz Terrace"])
      expect(await held.list.find(text)).toEqual([marta.tabId]);
    expect(await held.list.find("terrace")).toHaveLength(2);
    expect(await held.list.find("bruno terrace")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a guest and a table saved on two records of one visit are found together", async () => {
    const held = await readyList(suite.db);
    const party = await seated("Marta", "Terrace 3", "Tarta");
    await inTx(venue, (tx) => guestOf(tx, party.tabId, "Rosa Gil"));
    expect(await held.list.find("rosa terrace marta")).toEqual([party.tabId]);
    await changeGuest(suite.db, party.tabId, { name: "Ana" });
    expect(await held.list.find("rosa terrace")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a renamed guest and a renamed table are found by the new words and not the old", async () => {
    const party = await seated("Marta", "Terrace 3", "Tarta");
    const table = await freeTable("Pool 1", venue.counterZone);
    const delivery = await deliveryTo(table);
    const held = await readyList(suite.db);

    await nameGuest(party, "Lucia");
    expect(await held.list.find("lucia")).toEqual([party.tabId]);
    expect(await held.list.find("marta")).toEqual([]);

    await nameTable(party.tableId, "Garden 7");
    await nameTable(table, "Beach 9");
    expect(await held.list.find("garden 7")).toEqual([party.tabId]);
    expect(await held.list.find("terrace")).toEqual([]);
    expect(await held.list.find("beach")).toEqual([delivery]);
    expect(await held.list.find("pool")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a finished delivery is found by its table's new name, and still by the one on its receipt", async () => {
    const table = await freeTable("Pool 1", venue.counterZone);
    const delivery = await deliveryTo(table);
    await takeCashContribution(venue, delivery, "18.00");
    expect(await statusOf(venue, delivery)).toBe("settled");
    const held = await readyList(suite.db);
    await nameTable(table, "Beach 9");
    expect(await held.list.find("beach")).toEqual([delivery]);
    expect(await held.list.find("pool")).toEqual([delivery]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a moved party's paid and unpaid bills are found by the new table, and still by the old, which its row names too", async () => {
    const party = await seated("Marta", "Terrace 3", "Tarta", "Small beer");
    const paid = await splitOff(party, party.tabId);
    await takeCashContribution(venue, paid, "3.00");
    expect(await statusOf(venue, paid)).toBe("settled");
    const held = await readyList(suite.db);
    const both = [party.tabId, paid].sort();
    await move(party, await freeTable("Garden 7"));
    expect((await held.list.find("garden"))?.sort()).toEqual(both);
    expect((await held.list.find("terrace"))?.sort()).toEqual(both);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a finished party keeps the table name it had", async () => {
    const party = await seated("Marta", "Terrace 3", "Tarta");
    await printed(venue, party);
    await payInCash(venue, party.tabId, "18.00");
    const held = await readyList(suite.db);
    await finishTable(venue, party);
    await nameTable(party.tableId, "Garden 7");
    expect(await held.list.find("terrace 3")).toEqual([party.tabId]);
    expect(await held.list.find("garden")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("merged bills give the bill that lives on", async () => {
    const party = await seated("Marta", "Terrace 3", "Tarta", "Small beer", "Octopus");
    const second = await splitOff(party, party.tabId);
    const third = await splitOff(party, party.tabId);
    await inTx(venue, (tx) => guestOf(tx, third, "Rosa Gil"));
    const held = await readyList(suite.db);
    expect(await held.list.find("rosa")).toEqual([third]);
    await onBill(party, second, "merge", { fromBillId: third });
    expect(await held.list.find("rosa")).toEqual([second]);
    await onBill(party, party.tabId, "merge", { fromBillId: second });
    expect(await held.list.find("rosa")).toEqual([party.tabId]);
    expect(await held.list.find("marta")).toEqual([party.tabId]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a bill reopened and split gives the old receipt, its credit and the new receipts", async () => {
    const held = await readyList(suite.db);
    const party = await printed(venue, await seated("Marta", "Terrace 3", "Tarta", "Small beer"));
    await inTx(venue, (tx) => guestOf(tx, party.tabId, "Rosa Gil"));
    const receipt = await invoiceOf(venue, party.tabId);
    const { billId } = await ok(split(venue, party.tabId, venue.cookie));
    const reopened = billId as string;
    const other = await splitOff(party, reopened);
    for (const bill of [reopened, other]) await ok(printBill(venue, party, bill));
    const [credit] = await creditsOf(venue, receipt.id);
    const receipts = [
      receipt.id,
      credit!.id,
      (await invoiceOf(venue, reopened)).id,
      (await invoiceOf(venue, other)).id,
    ];
    expect(await salesOf(held, "marta terrace 3")).toEqual(receipts.sort());
    expect((await held.list.find("rosa"))?.sort()).toEqual([party.tabId, reopened].sort());
    expect(
      suite.db.all(sql`select 1 from working_orders where reopened_from = ${party.tabId}`),
    ).toHaveLength(1);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("gives the same list when built again", async () => {
    const held = await readyList(suite.db);
    const anna = await seated("Anna", "Terrace 3", "Tarta", "Small beer");
    const beth = await seated("Beth", "Terrace 4", "Octopus");
    await held.list.refresh(new AbortController().signal);
    await move(anna, beth.tableId, beth);
    await nameTable(anna.tableId, "Garden 1");
    await nameTable(beth.tableId, "Garden 2");
    await nameGuest(beth, "Beth Gil");
    expect(await held.list.find("beth gil")).toHaveLength(2);
    await expectSameWhenBuiltAgain(suite.db, held);
  });
});

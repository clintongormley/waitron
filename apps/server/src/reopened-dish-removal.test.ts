import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createExtraList, writeProductModifiers } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { inTx, seatedHeldWith, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { expectKeptCancelled, filedNow, seedUnserved } from "./testing/kept-cancelled-dish.js";
import { credit, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  dishesOf,
  payInCash,
  reopenInPlace,
  revisionOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;
/** Steak's extras list, offering Croquettes at 1.00. */
let extraListId: string;
let croquettesId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      const ids = new Map(
        db
          .all<{ id: string; name: string }>(sql`select id, name from products`)
          .map((row) => [row.name, row.id]),
      );
      croquettesId = ids.get("Croquettes")!;
      const extras = await createExtraList(
        tx,
        {
          name: "Sides",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [{ productId: croquettesId, maxQuantity: 1, preselected: false, price: "1.00" }],
        },
        venue.cfg.locale,
      );
      extraListId = extras.id;
      await writeProductModifiers(tx, ids.get("Steak")!, [{ kind: "extras", id: extras.id }]);
      await offerProducts(tx, { zone: "tables" });
    });
  },
});

type Party = { partyId: string; tabId: string };

async function dish(billId: string, name: string) {
  return (await dishesOf(venue, billId)).find(
    (line) => line.name === name && line.parentLineId === null,
  )!;
}

const act = (method: string, path: string, body?: unknown) =>
  send(venue.app, venue.supervisorTill, method, path, body);
const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const refusal = ({ status, json }: Answer) => ({ status, code: json.code, params: json.params });

/** Paid other than what its receipt says, so an edit settles nothing, and reopened in place while
 * its party is still open. */
async function reopenedPaid(party: Party): Promise<Party> {
  await payInCash(venue, party.tabId, await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId)));
  await credit(venue, party.tabId, "2.73", "-3.00");
  ok(await reopenInPlace(venue, party.tabId));
  return party;
}

/** A party seated with the dishes, sent to the kitchen and served, its bill paid and reopened. */
async function reopenedServed(...names: string[]): Promise<Party> {
  const party = await seatedWith(venue, ...names);
  ok(await serve(venue, party, party.tabId));
  return reopenedPaid(party);
}

/** Cancels all of the dish, taking its charge off. */
async function cancelAll(billId: string, name: string): Promise<Answer> {
  return cancelItemHttp(
    venue.db,
    venue.app,
    venue.supervisorTill,
    billId,
    (await dish(billId, name)).lineNo,
    "1",
    { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
  );
}

/** Pay for items, in cash, of all of the line `lineId`. */
async function payForItem(party: Party, lineId: string, amount: string) {
  return act("POST", `/api/working-orders/${party.tabId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId }],
    method: "cash",
    partyId: party.partyId,
    expectedPartyRevision: revisionOf(venue, party.partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, party.tabId))],
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

async function moveToNewBill(party: Party, lineId: string): Promise<Answer> {
  const path = `/api/bills/${party.tabId}/move-dishes`;
  return act("POST", path, {
    ...((await observedBillActionBody(venue.db, path, { toBillId: null })) as object),
    toBillId: null,
    partyId: party.partyId,
    expectedPartyRevision: revisionOf(venue, party.partyId),
    lineIds: [lineId],
  });
}

async function saveLines(billId: string, lines: unknown[]): Promise<Answer> {
  return act("PUT", `/api/working-orders/${billId}`, {
    dining: "eat_in",
    revision: await billRevisionOf(venue, billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lines,
  });
}

function cancellationRow(lineId: string) {
  const [row] = venue.db.all<{ cancelledAt: string; wasStarted: number; quantity: number }>(
    sql`select cancelled_at as cancelledAt, was_started as wasStarted, quantity
      from line_service_cancellations where line_id = ${lineId}`,
  );
  return row;
}

function kitchenItemCount(lineId: string): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from ticket_items where working_order_line_id = ${lineId}`,
  );
  return row!.count;
}

describe("a dish taken wholly off a reopened bill its receipt lists", () => {
  it("keeps the dish's extra too, charging nothing, the dish's kitchen item that makes it gone", async () => {
    const party = await seatedWith(venue);
    ok(
      await act("POST", `/api/parties/${party.partyId}/groups`, {
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        submissionId: randomUUID(),
        expectedPartyRevision: revisionOf(venue, party.partyId),
        groups: [
          {
            lines: [
              { menuItemId: venue.offerFor("Octopus"), quantity: "1" },
              {
                menuItemId: venue.offerFor("Steak"),
                quantity: "1",
                extras: [
                  { listId: extraListId, picks: [{ productId: croquettesId, quantity: 1 }] },
                ],
              },
            ],
            release: "fire",
          },
        ],
      }),
    );
    await reopenedPaid(party);
    const steak = await dish(party.tabId, "Steak");
    const extra = (await dishesOf(venue, party.tabId)).find(
      (line) => line.parentLineId === steak.id,
    )!;
    expect(extra.lineTotal).toBeGreaterThan(0);
    // An extra following its dish has no kitchen item of its own: the dish's carries it.
    expect([kitchenItemCount(steak.id), kitchenItemCount(extra.id)]).toEqual([1, 0]);

    ok(await cancelAll(party.tabId, "Steak"));

    const after = (await dishesOf(venue, party.tabId)).find((line) => line.id === extra.id);
    expect(after).toMatchObject({ parentLineId: steak.id, lineTotal: 0 });
    expect([kitchenItemCount(steak.id), kitchenItemCount(extra.id)]).toEqual([0, 0]);
  });

  it("refuses moving the bill's last live dish while it holds money, counting all the money it holds against the dishes left", async () => {
    const alone = await reopenedServed("Octopus");
    const expected = refusal(await moveToNewBill(alone, (await dish(alone.tabId, "Octopus")).id));
    expect(expected).toMatchObject({ status: 409, code: "bill.received_exceeds_total" });

    const party = await reopenedServed(TORTE, "Octopus");
    seedUnserved(venue, party.tabId, 1);
    ok(await cancelAll(party.tabId, TORTE));
    const answer = await moveToNewBill(party, (await dish(party.tabId, "Octopus")).id);

    expect(refusal(answer)).toEqual({
      status: 409,
      code: "bill.received_exceeds_total",
      params: { workingOrderId: party.tabId, excess: "38.00" },
    });
    expect((await dishesOf(venue, party.tabId)).map(({ name }) => name)).toEqual([
      "Torte",
      "Octopus",
    ]);
  });

  it("refuses moving the dish kept on the bill as a dish no longer on it", async () => {
    const party = await reopenedServed(TORTE, "Octopus");
    seedUnserved(venue, party.tabId, 1);
    ok(await cancelAll(party.tabId, TORTE));
    const torte = await dish(party.tabId, TORTE);

    expect(refusal(await moveToNewBill(party, torte.id))).toEqual({
      status: 400,
      code: "tab.line_not_found",
      params: { tabId: party.tabId, lineId: torte.id },
    });
  });
});

describe("Pay for items on a reopened bill holding a dish taken wholly off", () => {
  it("refuses paying for the bill's last live dish as every dish, as with no other dish, filing nothing", async () => {
    const alone = await reopenedServed("Octopus");
    const octopus = await dish(alone.tabId, "Octopus");
    const expected = refusal(await payForItem(alone, octopus.id, "20.00"));
    expect(expected).toEqual({
      status: 409,
      code: "bill.all_items_chosen",
      params: { workingOrderId: alone.tabId },
    });

    const party = await reopenedServed(TORTE, "Octopus");
    seedUnserved(venue, party.tabId, 1);
    ok(await cancelAll(party.tabId, TORTE));
    const filed = filedNow(venue);
    const answer = await payForItem(party, (await dish(party.tabId, "Octopus")).id, "20.00");

    expect(refusal(answer)).toEqual({ ...expected, params: { workingOrderId: party.tabId } });
    expect(filedNow(venue)).toEqual(filed);
    expect((await dishesOf(venue, party.tabId)).map(({ name }) => name)).toEqual([
      "Torte",
      "Octopus",
    ]);
  });

  it("refuses paying for the kept dish as a dish no longer on the bill, filing nothing", async () => {
    const party = await reopenedServed(TORTE, "Octopus");
    seedUnserved(venue, party.tabId, 1);
    ok(await cancelAll(party.tabId, TORTE));
    const torte = await dish(party.tabId, TORTE);
    const filed = filedNow(venue);

    expect(refusal(await payForItem(party, torte.id, "1.00"))).toEqual({
      status: 400,
      code: "tab.line_not_found",
      params: { tabId: party.tabId, lineId: torte.id },
    });
    expect(filedNow(venue)).toEqual(filed);
    expect((await dishesOf(venue, party.tabId)).map(({ name }) => name)).toEqual([
      "Torte",
      "Octopus",
    ]);
  });
});

describe("a bill reopened while its party is still open", () => {
  it("saves its lines without a dish its receipt lists that was held back, keeping that dish", async () => {
    const { tabId } = await reopenedPaid(await seatedHeldWith(venue, TORTE, "Octopus"));
    const torte = await dish(tabId, TORTE);
    const octopus = await dish(tabId, "Octopus");
    const totalBefore = await inTx(venue, (tx) => storedOrderTotal(tx, tabId));
    const filedBefore = filedNow(venue);
    ok(
      await saveLines(tabId, [
        { workingOrderLineId: octopus.id, menuItemId: octopus.menuItemId, quantity: "1" },
      ]),
    );
    expect((await dishesOf(venue, tabId)).map(({ name }) => name)).toEqual(["Torte", "Octopus"]);
    await expectKeptCancelled(venue, tabId, torte, totalBefore, filedBefore);
  });

  it("adds a dish after keeping the bill's last-numbered dish", async () => {
    const { tabId } = await reopenedPaid(await seatedHeldWith(venue, TORTE, "Octopus"));
    const torte = await dish(tabId, TORTE);
    const octopus = await dish(tabId, "Octopus");
    expect(octopus.lineNo).toBeGreaterThan(torte.lineNo);
    const kept = { workingOrderLineId: torte.id, menuItemId: torte.menuItemId, quantity: "1" };
    ok(await saveLines(tabId, [kept]));

    ok(await saveLines(tabId, [kept, { menuItemId: venue.offerFor("Croquettes"), quantity: "1" }]));

    const lines = await dishesOf(venue, tabId);
    expect(lines.map(({ name, lineNo }) => [name, lineNo])).toEqual([
      ["Torte", torte.lineNo],
      ["Octopus", octopus.lineNo],
      ["Croquettes", octopus.lineNo + 1],
    ]);
  });

  it("leaves the kept dish out of the basket, so saving the same lines again changes nothing", async () => {
    const { tabId } = await reopenedPaid(await seatedHeldWith(venue, TORTE, "Octopus"));
    const torte = await dish(tabId, TORTE);
    const octopus = await dish(tabId, "Octopus");
    const lines = [
      { workingOrderLineId: octopus.id, menuItemId: octopus.menuItemId, quantity: "1" },
    ];
    ok(await saveLines(tabId, lines));
    const revision = await billRevisionOf(venue, tabId);
    const cancelled = cancellationRow(torte.id);

    const basket = await act("GET", `/api/working-orders/${tabId}`);
    ok(basket);
    expect(
      (basket.json.lines as { workingOrderLineId?: string }[]).map(
        ({ workingOrderLineId }) => workingOrderLineId,
      ),
    ).toEqual([octopus.id]);

    const again = await saveLines(tabId, lines);
    ok(again);
    expect(again.json.revision).toBe(revision);
    expect(await billRevisionOf(venue, tabId)).toBe(revision);
    expect(cancellationRow(torte.id)).toEqual(cancelled);
  });
});

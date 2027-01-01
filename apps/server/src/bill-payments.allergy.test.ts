import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VENUE_SERVICE } from "./modules.js";
import { insertTabRound, priceTabRound } from "./working-order-open.js";
import { createTable } from "./testing/live-table.js";
import { COMP_BILL_REASON, reasonIdOf, cancelLine } from "./testing/cancel-line.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { leaveUnpaidOnTill } from "./testing/cancel-bill.js";
import { markServedAtTable } from "./testing/serve-line.js";
import { partyBillEditsForTest } from "./testing/table-action-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { startGroup } from "./order-group-records.js";
import { offerProducts } from "./testing/zone-offers.js";
import { seedBillSetMenu, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";
import { TORTE } from "./testing/venue-dessert.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import {
  inTx,
  paymentRows,
  provisionBillVenue,
  seatedWith,
  send,
  torteByReaderBody,
  withTablePayFirst,
  type BillVenue,
} from "./testing/bill-venue.js";
import "./errors.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db, { printReceipts: true });
  },
});

function post(url: string, body: unknown) {
  return send(venue.app, venue.cookie, "POST", url, body);
}

async function unanswered() {
  const { id: tableId } = await inTx(venue, (tx) =>
    createTable(tx, { label: randomUUID().slice(0, 8), zoneId: venue.zoneId }),
  );
  const seat = await post(`/api/tables/${tableId}/seat`, {});
  expect(seat.status).toBe(200);
  return {
    tableId,
    partyId: seat.json.partyId as string,
    tabId: seat.json.tabId as string,
    revision: seat.json.revision as number,
  };
}

async function addRound(id: string) {
  await inTx(venue, async (tx) => {
    const round = await priceTabRound(
      tx,
      venue.cfg,
      id,
      ["Croquettes", TORTE].map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    );
    await insertTabRound(tx, venue.cfg, round, round.rows);
  });
}

function cash(amount = "28.00") {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  };
}

function drawerJobs() {
  return venue.db.all(sql`select id from print_jobs where kind = 'drawer'`);
}

function dishes(id: string) {
  return venue.db.all(
    sql`select line_no, sent_at from working_order_lines where working_order_id=${id} order by line_no`,
  );
}

it.each(["cash", "reader", "manual", "split", "items", "moved"])(
  "refuses %s before taking money or moving dishes",
  (mode) =>
    withTablePayFirst(venue, async () => {
      const dest = await unanswered();
      const source = mode === "moved" ? await seatedWith(venue) : dest;
      const id = source.tabId;
      await addRound(id);
      if (mode === "moved") {
        const url = `/api/bills/${id}/move`;
        const body = await observedMoveBillBody(venue.db, url, {
          to: { tableId: dest.tableId },
          expectedPartyRevision: source.revision,
          otherPartyId: dest.partyId,
          expectedOtherPartyRevision: dest.revision,
        });
        expect(await post(url, body)).toMatchObject({ status: 200 });
      }
      const calls = venue.card.collectCalls.length;
      const jobs = drawerJobs();
      const before = dishes(id);
      expect(before).toHaveLength(2);
      const url = `/api/working-orders/${id}`;
      const result =
        mode === "items"
          ? await post(url + "/item-payments", await torteByReaderBody(venue, id))
          : await post(
              url + "/payments",
              mode === "reader" || mode === "manual"
                ? {
                    submissionId: randomUUID(),
                    kind: "share",
                    shareOf: 1,
                    method: "card",
                    entry: mode,
                    applied: "28.00",
                    tip: "0.00",
                  }
                : mode === "split"
                  ? {
                      submissionId: randomUUID(),
                      kind: "share",
                      shareOf: 2,
                      method: "cash",
                      tendered: "14.00",
                      applied: "14.00",
                      tip: "0.00",
                    }
                  : cash(),
            );
      expect(result).toMatchObject({
        status: 409,
        json: { code: "allergy.unanswered", params: { partyId: dest.partyId } },
      });
      expect(await paymentRows(venue, id)).toEqual([]);
      expect(venue.card.collectCalls).toHaveLength(calls);
      expect(drawerJobs()).toEqual(jobs);
      expect(dishes(id)).toEqual(before);
    }),
);

it("takes the refused share once after an answer and sends only at full payment", () =>
  withTablePayFirst(venue, async () => {
    const { tabId, partyId } = await unanswered();
    await addRound(tabId);
    const url = `/api/working-orders/${tabId}/payments`;
    const first = cash("14.00");
    expect(await post(url, first)).toMatchObject({
      status: 409,
      json: { code: "allergy.unanswered" },
    });
    await inTx(venue, (tx) =>
      VENUE_SERVICE.writePartyAllergy(
        tx,
        partyId,
        { answer: "none", guests: [] },
        venue.operatorId,
      ),
    );
    expect(await post(url, first)).toMatchObject({ status: 200 });
    expect(await post(url, first)).toMatchObject({ status: 200 });
    expect(await paymentRows(venue, tabId)).toHaveLength(1);
    expect(dishes(tabId)).toMatchObject([{ sent_at: null }, { sent_at: null }]);
    expect(await post(url, cash("14.00"))).toMatchObject({ status: 200 });
    expect(dishes(tabId)).toMatchObject([
      { sent_at: expect.anything() },
      { sent_at: expect.anything() },
    ]);
  }));

it.each(["free", "printed", "joined"])("checks an unanswered %s bill before settlement", (kind) =>
  withTablePayFirst(venue, async () => {
    const { partyId, tabId, revision } = await unanswered();
    await addRound(tabId);
    if (kind === "free")
      await inTx(venue, async (tx) =>
        holdDiscount(
          tx,
          {
            staffId: venue.operatorId,
            reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) },
          },
          { workingOrderId: tabId, percentBp: 10_000 },
        ),
      );
    if (kind === "printed") {
      const printed = await post(`/api/parties/${partyId}/end-meal`, {
        billId: tabId,
        expectedPartyRevision: revision,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
        printAnyway: true,
        submissionId: randomUUID(),
      });
      expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    }
    if (kind === "joined") {
      const other = await unanswered();
      const joined = await post(`/api/parties/${partyId}/join`, {
        tableId: other.tableId,
        expectedEdits: await inTx(venue, (tx) =>
          partyBillEditsForTest(tx, [partyId, other.partyId]),
        ),
        expectedPartyRevision: revision,
        otherPartyId: other.partyId,
        expectedOtherPartyRevision: other.revision,
      });
      expect(joined.status, JSON.stringify(joined.json)).toBe(200);
    }
    expect(
      await post(`/api/working-orders/${tabId}/payments`, cash(kind === "free" ? "0.00" : "28.00")),
    ).toMatchObject({
      status: 409,
      json: { code: "allergy.unanswered", params: { partyId } },
    });
    expect(await paymentRows(venue, tabId)).toEqual([]);
  }),
);

it.each(["sent", "cancelled"])(
  "settles without asking when the remaining unsent dishes are %s",
  (kind) =>
    withTablePayFirst(venue, async () => {
      const { tabId } = await unanswered();
      await addRound(tabId);
      venue.db.run(
        sql`update working_order_lines set sent_at = '2026-01-01T00:00:00.000Z' where working_order_id = ${tabId} and (line_no = 1 or ${kind} = 'sent')`,
      );
      if (kind === "cancelled") {
        await inTx(venue, async (tx) => {
          await cancelLine(tx, venue.cfg, tabId, 2);
        });
      }
      expect(
        await post(
          `/api/working-orders/${tabId}/payments`,
          cash(kind === "sent" ? "28.00" : "10.00"),
        ),
      ).toMatchObject({
        status: 200,
        json: { balance: { status: "settled" } },
      });
    }),
);

it("leaves held dishes and the set menu heading out of the payment send", () =>
  withTablePayFirst(venue, async () => {
    const { tabId, partyId } = await unanswered();
    await addRound(tabId);
    await inTx(venue, async (tx) => {
      const group = await startGroup(tx, partyId, "hold", venue.operatorId, "next_course");
      tx.run(
        sql`update working_order_lines set group_id = ${group} where working_order_id = ${tabId}`,
      );
      const { menuId } = await offerProducts(tx);
      const [rice] = tx.all<{ id: string }>(sql`select id from products where name='Seafood rice'`);
      const menu = await setMenuOnFullMenu(tx, menuId, rice!.id);
      const header = await seedBillSetMenu(tx, tabId, menu, 3);
      tx.run(
        sql`update working_order_lines set sent_at = null, served_at = null, served_quantity = 0 where id = ${header}`,
      );
      expect(await unsentDishLines(tx, tabId)).toHaveLength(3);
      expect(await unsentDishLines(tx, tabId, "payment")).toEqual([]);
    });
    expect(await post(`/api/working-orders/${tabId}/payments`, cash("42.00"))).toMatchObject({
      status: 200,
      json: { balance: { status: "settled" } },
    });
  }));

it("takes payment without asking when payment does not send the round", async () => {
  const { tabId } = await unanswered();
  await addRound(tabId);
  expect(await post(`/api/working-orders/${tabId}/payments`, cash())).toMatchObject({
    status: 200,
    json: { balance: { status: "settled" } },
  });
});

it.each(["answered", "unanswered"])(
  "collects an %s debt after departure without asking or sending the round",
  (answer) =>
    withTablePayFirst(venue, async () => {
      const { partyId, tabId, revision } =
        answer === "answered" ? await seatedWith(venue) : await unanswered();
      await addRound(tabId);
      const printed = await post(`/api/parties/${partyId}/end-meal`, {
        billId: tabId,
        expectedPartyRevision: revision,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
        printAnyway: true,
        submissionId: randomUUID(),
      });
      expect(printed.status).toBe(200);
      markServedAtTable(venue, tabId);
      const gone = await leaveUnpaidOnTill(venue, tabId, {
        override: { personId: venue.adminId, pin: "1234" },
      });
      expect(gone.status, JSON.stringify(gone.json)).toBe(200);
      const before = dishes(tabId);
      expect(await post(`/api/working-orders/${tabId}/payments`, cash())).toMatchObject({
        status: 200,
        json: { balance: { status: "settled" } },
      });
      expect(dishes(tabId)).toEqual(before);
    }),
);

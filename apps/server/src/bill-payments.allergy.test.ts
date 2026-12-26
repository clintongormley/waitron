import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VENUE_SERVICE } from "./modules.js";
import { insertTabRound, priceTabRound } from "./working-order-open.js";
import { createTable } from "./testing/live-table.js";
import {
  inTx,
  paymentRows,
  provisionBillVenue,
  send,
  tartaByReaderBody,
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
    venue = await provisionBillVenue(db);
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
    partyId: seat.json.partyId as string,
    tabId: seat.json.tabId as string,
  };
}

async function addRound(id: string) {
  await inTx(venue, async (tx) => {
    const round = await priceTabRound(
      tx,
      venue.cfg,
      id,
      ["Croquettes", "Tarta"].map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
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

it.each(["cash", "reader", "manual", "split", "items"])(
  "refuses %s before taking money or moving dishes",
  (mode) =>
    withTablePayFirst(venue, async () => {
      const dest = await unanswered();
      const id = dest.tabId;
      await addRound(id);
      const calls = venue.card.collectCalls.length;
      const jobs = drawerJobs();
      const before = dishes(id);
      expect(before).toHaveLength(2);
      const url = `/api/working-orders/${id}`;
      const result =
        mode === "items"
          ? await post(url + "/item-payments", await tartaByReaderBody(venue, id))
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

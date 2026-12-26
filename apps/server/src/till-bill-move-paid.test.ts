import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import {
  fiscalRecordCount,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  takeCashContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
import { expectClosedByButton, expectStillOpen } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60000,
  setup: async (db) => {
    venue = await provisionBillVenue(db, { printReceipts: true });
  },
});

it.each(["merge", "move-dishes", "both"])(
  "leaves the bills open when %s exactly covers the receiving bill, for the button to close once",
  async (action) => {
    const both = action === "both";
    await useDepartmentPrinters(venue);
    const { tabId, partyId } = await seatedWith(
      venue,
      "Octopus",
      TORTE,
      "Croquettes",
      ...(both ? ["Octopus"] : []),
    );
    const { db, app, cookie } = venue;
    async function request(id: string, op: string, fields: Record<string, unknown>) {
      const url = "/api/bills/" + id + "/" + op;
      const [party] = db.all<{ revision: number }>(
        sql`select revision from parties where id=${partyId}`,
      );
      const body = await observedBillActionBody(db, url, {
        ...fields,
        expectedPartyRevision: party!.revision,
        submissionId: randomUUID(),
      });
      return () => send(app, cookie, "POST", url, body);
    }
    const lines = (id: string) =>
      db
        .all<{ id: string }>(
          sql`select id from working_order_lines where working_order_id=${id} order by line_no`,
        )
        .map((r) => r.id);
    const split = await request(tabId, "move-dishes", {
      lineIds: lines(tabId).slice(2),
      toBillId: null,
    });
    const other = (await split()).json.billId as string;
    if (both) await takeCashContribution(venue, other, "20.00");
    await takeCashContribution(venue, tabId, "30.00");
    expect(
      (await cancelItemHttp(db, app, cookie, tabId, 2, undefined, { closeConfirmed: true })).status,
    ).toBe(200);
    const act =
      action === "merge"
        ? await request(tabId, action, { fromBillId: other })
        : await request(other, "move-dishes", {
            toBillId: tabId,
            lineIds: lines(other).slice(0, 1),
          });
    for (let attempt = 0; attempt < 2; attempt++) {
      const answer = await act();
      if (attempt === 0) {
        await expectStillOpen(venue, tabId, answer);
        if (both) {
          const closed = await expectClosedByButton(venue, cookie, other, answer);
          expect(closed.json.invoice).toMatchObject({ total: "20.00" });
        }
        const closed = await expectClosedByButton(venue, cookie, tabId, answer);
        expect(closed.json.invoice).toMatchObject({ total: "30.00" });
      } else expect(answer.json.code).toBe("party.out_of_date");
      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(fiscalRecordCount(venue, tabId)).toBe(1);
      expect(db.all(sql`select total from sales where working_order_id=${tabId}`)).toEqual([
        { total: 3000 },
      ]);
    }
    for (const id of both ? [tabId, other] : [tabId]) {
      const printed = () =>
        db.all(
          sql`select s.total from sales s join print_jobs p on p.sale_id=s.id where s.working_order_id=${id} and p.kind='document'`,
        );
      expect(printed()).toEqual([]);
      expect(
        (await send(app, cookie, "POST", "/api/sales/" + id + "/receipt", { ifOwed: true })).status,
      ).toBe(200);
      expect(printed()).toEqual([{ total: id === other ? 2000 : 3000 }]);
    }
  },
);

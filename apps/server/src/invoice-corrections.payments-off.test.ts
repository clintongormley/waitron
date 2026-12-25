import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import {
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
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

it("refunds part of a cash receipt and reads the bill alerts on a box without the payments module", async () => {
  const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  await takeContribution(venue, tabId, "30.00", { method: "cash" });
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, tabId));
  for (const table of ["reconciliation_runs", "payment_refunds", "payments", "card_readers"])
    venue.db.run(sql.raw(`drop table ${table}`));

  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const override = { personId: venue.adminId, pin: "1234" };
  const correctionId = await openedCorrection(
    venue,
    sale!.id,
    {
      submissionId: randomUUID(),
      gross: "5.00",
      reasonId: reason!.id,
      note: "Cold",
      expectedSplit: await previewedSplit(venue, sale!.id, { gross: "5.00" }),
      override,
    },
    venue.cookie,
  );
  const url = `/api/invoice-corrections/${correctionId}`;
  const read = await send(venue.app, venue.cookie, "GET", url);
  expect(read).toMatchObject({ status: 200, json: { state: "open", left: "5.00" } });
  expect(read.json).not.toHaveProperty("returned");
  const records = fiscalRecordCount(venue);
  const cash = { submissionId: randomUUID(), amount: "5.00", override };
  expect(await send(venue.app, venue.cookie, "POST", `${url}/cash`, cash)).toMatchObject({
    status: 200,
    json: { correction: { state: "filed", moneyBack: "5.00" } },
  });
  expect(fiscalRecordCount(venue)).toBe(records + 1);
  expect(
    await inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() })),
  ).toEqual([]);
});

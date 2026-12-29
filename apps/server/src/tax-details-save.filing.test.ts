import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { mountTaxDetailsApi } from "./tax-details-api.js";
import { inTx, send } from "./testing/bill-venue.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import {
  collect,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";

let venue: OrderVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => setFreshManagementSignIn(tx, venue.adminDashboard));
  },
});

it("an earlier invoice keeps the old name and the next has the new one", async () => {
  const sell = async () =>
    expect((await collect(venue, await placedIssuedBill(venue, "Small beer"), "3.00")).status).toBe(
      200,
    );
  await sell();
  const [shown] = venue.db.all<{ legalName: string; taxId: string }>(
    sql`select legal_name as "legalName", tax_id as "taxId" from taxpayer`,
  );
  const app = new Hono();
  mountTaxDetailsApi(
    app,
    {
      db: venue.db,
      ring: loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      }),
      fiscal: FISCAL_SLOT,
      nodeId: venue.cfg.nodeId,
      environment: "preproduction",
      mayUseCertificate: () => true,
      now: () => new Date(),
    },
    () => {},
  );
  const path = "/management-api/venue-details/tax-details";
  const body = { ...shown, legalName: "New SL", expected: shown };
  expect((await send(app, venue.adminDashboard, "PUT", path, body)).status).toBe(200);
  await sell();
  const names = [shown!.legalName, "New SL"];
  const records = venue.db.all<object>(sql`select * from verifactu_records order by rowid`);
  // Each record's own columns hold the one name it was filed under.
  expect(
    records.map((record) => names.filter((name) => Object.values(record).includes(name))),
  ).toEqual([[shown!.legalName], ["New SL"]]);
});

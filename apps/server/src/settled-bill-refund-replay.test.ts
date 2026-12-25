import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import "./errors.js";

// Without the bill's own lookup of earlier tender refunds, a resend reaches the tender's
// reservation, which must answer the first refund rather than carry it out again.
vi.mock("./settled-bill-payable.js", async (actual) => ({
  ...(await actual<typeof import("./settled-bill-payable.js")>()),
  tenderRefundBySubmission: async () => undefined,
}));

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

it("answers a cash refund of a settled bill sent twice with the first, though the bill's lookup misses it", async () => {
  const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${tabId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "30.00",
      method: "cash",
      tendered: "30.00",
      applied: "30.00",
      tip: "0.00",
    },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  expect(await statusOf(venue, tabId)).toBe("settled");
  const cashId = (paid.json.payment as { id: string }).id;
  const body = {
    submissionId: randomUUID(),
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: "Customer asked for money back",
    override: { personId: venue.adminId, pin: "1234" },
  };
  const path = `/api/working-orders/${tabId}/payments/${cashId}/refunds`;

  const first = await send(venue.app, venue.cookie, "POST", path, body);
  const second = await send(venue.app, venue.cookie, "POST", path, body);

  expect(first).toMatchObject({
    status: 200,
    json: { replayed: false, refund: { state: "completed" } },
  });
  expectRepeated(second, first);
  expect(
    venue.db.all(sql`select r.applied_amount as applied from refunds r
      join sales s on s.id = r.sale_id where s.working_order_id = ${tabId}`),
  ).toEqual([{ applied: 500 }]);
});

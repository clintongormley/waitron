import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { refunds, tenders, withTransaction } from "@waitron/db";
import { seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { raiseRefundsLeftUncorrected } from "./returned-refund-alert.js";
import { seedNode, seedSale } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const now = new Date("2026-07-20T17:22:00.000Z");

it("raises one alert for a waiting refund this box has no correction for, and none once handled", async () => {
  const { db } = suite;
  const source = await seedNode(db, "Source");
  const saleId = await seedSale(db, source, 1);
  const at = "2026-07-20T17:21:00.000Z";
  const order = await seedWorkingOrder(db, {
    nodeId: source.nodeId,
    status: "settled",
    settledAt: at,
  });
  const staff = await seedPerson(db, { displayName: "Ana" });
  const onCard = { saleId, method: "card" as const };
  await db.insert(tenders).values({ ...onCard, id: "tender", amount: 100, settledAt: at });
  await db.execute(sql`insert into payments (id, working_order_id, source, device_id, node_id,
      sale_id, provider, payment_ref, amount, state, settled_at, created_at, updated_at)
    values ('capture', ${order.id}, 'device', ${source.deviceId}, ${source.nodeId}, ${saleId},
      'recorded', 'charge', 100, 'captured', ${at}, ${at}, ${at})`);
  await db.insert(refunds).values({
    ...onCard,
    id: "refund",
    tenderId: "tender",
    submissionId: "submission",
    fingerprint: "fingerprint",
    appliedAmount: 40,
    tipAmount: 0,
    reason: "Goodwill",
    authorizedBy: staff,
    requestedBy: staff,
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    provider: "recorded",
    providerPaymentRef: "charge",
    state: "pending",
    createdAt: at,
  });
  const raise = (ids: string[]) =>
    withTransaction(db, async (tx) => {
      await raiseRefundsLeftUncorrected(
        tx,
        ids.map((id) => ({ id })),
        now,
      );
      return listOpenIncidents(tx);
    });
  expect(await raise([])).toEqual([]);
  const told = await raise(["refund"]);
  expect(told).toMatchObject([
    {
      code: "bill.returned_refund_uncorrected",
      severity: "warning",
      params: {
        invoice: expect.stringMatching(/\/1$/) as string,
        amount: "0.40",
        receipt: true,
        orderId: saleId,
      },
    },
  ]);
  expect(await raise(["refund"])).toEqual(told);
  await withTransaction(db, (tx) =>
    markIncidentHandled(tx, { id: told[0]!.id, personId: null, handledAt: now }),
  );
  expect(await raise(["refund"])).toEqual([]);
  expect(await db.select().from(refunds).where(eq(refunds.state, "pending"))).toHaveLength(1);
});

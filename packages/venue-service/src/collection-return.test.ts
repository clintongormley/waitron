import { randomUUID } from "node:crypto";
import {
  collectionSchedule,
  CORE_MIGRATIONS,
  devices,
  invoiceSeries,
  persons,
  refunds,
  saleSettlements,
  sales,
  tenders,
  withTransaction,
  type workingOrders,
} from "@waitron/db";
import * as seed from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { VENUE_SERVICE_HANDOVER } from "./collection-return.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  // The payments module owns this table and is no dependency here: only the columns read.
  setup: async (db) =>
    void db.run(
      sql`create table payments (sale_id, source, provider, payment_ref, bill_payment_id)`,
    ),
});
let nodeId: string, seriesId: string, invoiceNumber: number;
beforeEach(async () => {
  invoiceNumber = 0;
  await seed.seedVenue(suite.db, { name: "Garden", invoiceLocales: ["en"] });
  nodeId = await seed.seedNode(suite.db);
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "R", purpose: "standard" })
    .returning();
  seriesId = series!.id;
});

it("refuses a batch with one invalid cancellation and stops collection of both orders in a valid batch", async () => {
  const first = {
    orderId: randomUUID(),
    saleId: randomUUID(),
    cancelledAt: "2026-12-23T12:00:00.000Z",
  };
  const second = {
    orderId: randomUUID(),
    saleId: randomUUID(),
    cancelledAt: "2026-12-23T12:01:00.000Z",
  };
  const stopped: { orderId: string; saleId: string; cancelledAt: string }[] = [];
  const receive = (last: typeof first) =>
    withTransaction(suite.db, (tx) =>
      VENUE_SERVICE_HANDOVER.returnRecords!.receive(tx, "spare", [first, last], new Date(), {
        own: {
          stopCollection: async (row) => {
            stopped.push(row);
          },
        },
      }),
    );

  await expect(receive({ ...second, cancelledAt: "invalid" })).rejects.toMatchObject({
    code: "handover.return_refused",
  });

  const mismatch = { ...second, refunds: [{ nodeId: "another box" }] };
  await expect(receive(mismatch)).resolves.toBe(true);
  expect(stopped.splice(0)).toEqual([first, mismatch]);
  await expect(receive(second)).resolves.toBe(true);
  expect(stopped).toEqual([first, second]);
});

async function cancelledCollection(
  state: Partial<typeof workingOrders.$inferInsert> = {},
  { paid = true, cancelled = true } = {},
) {
  const at = "2026-12-23T12:00:00.000Z";
  const { id: workingOrderId } = await seed.seedWorkingOrder(suite.db, {
    status: "settled",
    settledAt: at,
    ...state,
  });
  const [sale] = await suite.db
    .insert(sales)
    .values({
      ...{ workingOrderId, nodeId, seriesId, source: "customer", invoiceNumber: ++invoiceNumber },
      ...{ issuedAt: at, issuedOffsetMinutes: 0, total: 1000, vatBreakdown: [], locale: "en" },
      ...{ invoiceLocales: ["en"], fiscalBackend: "none", fiscalState: "not_applicable" },
    })
    .returning();
  const saleId = sale!.id;
  const [tender] = await suite.db
    .insert(tenders)
    .values({ saleId, method: "card", amount: 1000, settledAt: at })
    .returning();
  if (paid) await suite.db.insert(saleSettlements).values({ saleId, settledAt: at });
  await suite.db.insert(collectionSchedule).values({
    ...{ orderId: workingOrderId, wantedAt: at, countedAt: at, prepareAt: at },
    cancelledAt: cancelled ? at : null,
    ...{ name: "Ana", email: "ana@example.com", language: "en" },
  });
  return { row: { orderId: workingOrderId, saleId, cancelledAt: at }, tenderId: tender!.id };
}
const read = () =>
  withTransaction(suite.db, (tx) => VENUE_SERVICE_HANDOVER.returnRecords!.read(tx, nodeId));

it("returns every paid, uncollected cancellation, at most 100 to a batch", async () => {
  await cancelledCollection({}, { paid: false });
  await cancelledCollection({}, { cancelled: false });
  await cancelledCollection({ collectedAt: "2026-12-23T11:00:00.000Z" });
  expect(await read()).toEqual([]);
  const rows = [];
  for (let i = 0; i < 101; i++) rows.push((await cancelledCollection()).row);
  const batches = await read();
  expect(batches.map((batch) => (batch as unknown[]).length)).toEqual([100, 1]);
  expect(batches.flat()).toEqual(rows.sort((a, b) => (a.orderId < b.orderId ? -1 : 1)));
});

it("brings a declined card refund home once, with the names of its people and device", async () => {
  const { row, tenderId } = await cancelledCollection();
  const requestedBy = await seed.seedPerson(suite.db, { displayName: "Sam" });
  const authorizedBy = await seed.seedPerson(suite.db, { displayName: "Kim" });
  const { deviceId } = await seed.seedDevice(suite.db, { label: "Bar till" });
  const { cancelledAt: at, saleId } = row;
  const [refund] = await suite.db
    .insert(refunds)
    .values({
      ...{ saleId, tenderId, nodeId, deviceId, requestedBy, authorizedBy },
      ...{ submissionId: randomUUID(), fingerprint: "cancel", appliedAmount: 1000, reason: "Late" },
      ...{ source: "device", method: "card", provider: "sumup", providerPaymentRef: "card-1" },
      ...{ state: "failed", createdAt: at, failedAt: at },
    })
    .returning();
  const names = { requester: "Sam", authorizer: "Kim", attester: null, label: "Bar till" };
  expect(await read()).toEqual([[{ ...row, refunds: [{ ...refund, ...names }] }]]);

  // The other box's people and device, which this one has never seen.
  const alex = randomUUID();
  const theirs = {
    ...{ ...refund, id: randomUUID(), submissionId: randomUUID(), deviceId: randomUUID() },
    ...{ requestedBy: alex, authorizedBy: alex, requester: "Alex", label: "Hall till" },
  };
  const stopped = vi.fn(async () => {});
  const owner = { own: { stopCollection: stopped } };
  const receive = (...refunds: unknown[]) => {
    const batch = [{ ...row, refunds }] as never;
    return withTransaction(suite.db, (tx) =>
      VENUE_SERVICE_HANDOVER.returnRecords!.receive(tx, nodeId, batch, new Date(), owner),
    );
  };
  const paidBy = (billPaymentId: string | null) =>
    suite.db.run(
      sql`insert into payments values (${saleId}, 'customer', 'sumup', 'card-1', ${billPaymentId})`,
    );
  const stored = async () => (await suite.db.select().from(refunds)).map(({ id }) => id).sort();
  paidBy("another bill payment");
  await receive(theirs);
  expect(await stored()).toEqual([refund!.id]);
  paidBy(null);
  await receive(
    null,
    { ...theirs, nodeId: "another box" },
    { ...theirs, state: "completed" },
    { ...theirs, failedAt: null },
    { ...theirs, providerPaymentRef: "card-2" },
  );
  expect(await stored()).toEqual([refund!.id]);
  await receive(theirs, theirs, { ...theirs, id: randomUUID() });
  expect(await stored()).toEqual([refund!.id, theirs.id].sort());
  expect(stopped).toHaveBeenCalledTimes(3);
  expect(await suite.db.select().from(persons).where(eq(persons.id, alex))).toEqual([
    expect.objectContaining({ displayName: "Alex", status: "suspended" }),
  ]);
  expect(await suite.db.select().from(devices).where(eq(devices.id, theirs.deviceId))).toEqual([
    expect.objectContaining({ label: "Hall till", active: false, deletedAt: at }),
  ]);
});

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  collectionSchedule,
  CORE_MIGRATIONS,
  deployment,
  diningTables,
  stampDeployment,
  venueCredentials,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { seedNode, seedWorkingOrder, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createOrderKey, verifyOrderKey } from "./collection-key.js";
import { openVisit, tableCodes, verifyVisit } from "./guest-visit.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const now = Date.parse("2026-12-23T12:00:00Z");
const wanted = Date.parse("2026-12-23T13:00:00Z");
const day = 24 * 60 * 60 * 1000;
const invalid = { status: 401, error: "pass.invalid" };
let nodeId: string;

beforeEach(async () => {
  nodeId = await seedNode(suite.db);
  await seedZone(suite.db, { id: "inside", name: "Inside" });
  await suite.db.insert(diningTables).values({ id: "table", label: "Table", zoneId: "inside" });
});

async function collection() {
  const { id } = await seedWorkingOrder(suite.db, {
    id: randomUUID(),
    nodeId,
    trustedOpenedAt: new Date(now).toISOString(),
  });
  const before = (minutes: number) => new Date(wanted - minutes * 60_000).toISOString();
  await suite.db.insert(collectionSchedule).values({
    orderId: id,
    wantedAt: before(0),
    countedAt: before(5),
    prepareAt: before(20),
    name: "Guest",
    email: "guest@example.com",
    language: "en",
  });
  return id;
}

const create = (id: string) => withTransaction(suite.db, (tx) => createOrderKey(tx, ring, id));
const verify = (key: string, at = now) =>
  withTransaction(suite.db, (tx) => verifyOrderKey(tx, ring, key, at));
const codes = () => withTransaction(suite.db, (tx) => tableCodes(tx, ring, false));
const change = (id: string, values: Partial<typeof workingOrders.$inferInsert>) =>
  suite.db.update(workingOrders).set(values).where(eq(workingOrders.id, id));

async function tablePass() {
  const visit = await openVisit(suite.db, ring, (await codes()).get("table")!, now);
  if ("error" in visit) throw new Error(visit.error);
  return visit.pass;
}

it("gives an order the same key every time and finds the order from it", async () => {
  const id = await collection();
  const key = await create(id);
  expect(key).toMatch(/^[a-z0-9_-]{22}\.[a-z0-9_-]{43}$/i);
  expect(await create(id)).toBe(key);
  expect(await verify(key)).toEqual({
    workingOrderId: id,
    receiptEmail: "guest@example.com",
    payBy: "2026-12-23T12:10:00.000Z",
  });
});

it("refuses a changed key, a key for an order the box does not hold and a table pass", async () => {
  const key = await create(await collection());
  const other = await create(await collection());
  const [body, mac] = key.split(".") as [string, string];
  const flip = (text: string) => (text.startsWith("A") ? "B" : "A") + text.slice(1);
  for (const bad of [
    flip(key),
    body + "." + flip(mac),
    other.split(".")[0] + "." + mac,
    body,
    key + ".",
    await create(randomUUID()),
    await tablePass(),
  ]) {
    expect(await verify(bad)).toEqual(invalid);
  }
});

it("does not let an order key open a table visit", async () => {
  const key = await create(await collection());
  expect(await verifyVisit(suite.db, ring, key, now)).toEqual(invalid);
});

it("serves the key until 24 hours after the collection time", async () => {
  const id = await collection();
  const key = await create(id);
  expect(await verify(key, wanted + day - 1)).toMatchObject({ workingOrderId: id });
  expect(await verify(key, wanted + day)).toEqual({ status: 410, error: "order.closed" });
});

it("gives no payment deadline while the clock is unconfirmed or a copied order is unanswered", async () => {
  const id = await collection();
  const key = await create(id);
  await change(id, { trustedOpenedAt: null });
  expect(await verify(key)).toMatchObject({ workingOrderId: id, payBy: null });
  await change(id, { trustedOpenedAt: new Date(now).toISOString(), beforeRestore: true });
  expect(await verify(key)).toMatchObject({ workingOrderId: id, payBy: null });
});

it("creates the secret with the first order and keeps it when table codes are printed later", async () => {
  const id = await collection();
  const key = await create(id);
  const pass = await tablePass();
  expect(await verifyVisit(suite.db, ring, pass, now)).toMatchObject({ tableId: "table" });
  expect(await verify(key)).toMatchObject({ workingOrderId: id });
  expect(await create(id)).toBe(key);
});

it("refuses a key without creating a secret when the venue has none", async () => {
  expect(await verify("A".repeat(22) + "." + "A".repeat(43))).toEqual(invalid);
  expect(await suite.db.select().from(venueCredentials)).toEqual([]);
});

it("refuses an order key signed in practice on live", async () => {
  await stampDeployment(suite.db, "preproduction");
  const id = await collection();
  const practice = await create(id);
  expect(await verify(practice)).toMatchObject({ workingOrderId: id });
  await suite.db.update(deployment).set({ environment: "production" });
  expect(await verify(practice)).toEqual(invalid);
  expect(await verify(await create(id))).toMatchObject({ workingOrderId: id });
});

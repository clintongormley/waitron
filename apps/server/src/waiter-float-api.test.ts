import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { devices, drawerEntries, drawerOpens } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPrinter } from "@waitron/printing";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const path = "/api/waiter-float";
let venue: BillVenue;
let printerId: string;

beforeEach(async () => {
  venue = await provisionBillVenue(store.db);
  const [device] = await store.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  printerId = device!.cashDrawerPrinterId!;
});

function start(floatId: string, submissionId = randomUUID()) {
  return post("start", { floatId, submissionId });
}

function post(action: string, body: Record<string, unknown>, app = venue.app) {
  return send(app, venue.cookie, "POST", `${path}/${action}`, { printerId, ...body });
}

async function take(amount = "50.00") {
  const result = await post("take", { submissionId: randomUUID(), floatId: null, amount });
  expect(result.status).toBe(200);
  return result.json.floatId as string;
}

it("opens once per withdrawal and settles the two withdrawals into the assigned drawer", async () => {
  const floatId = await take();
  const addition = { submissionId: randomUUID(), floatId, amount: "10.00" };
  const added = await post("take", addition);
  expect(added).toEqual({ status: 200, json: { floatId, printerId } });
  expect(await post("take", addition)).toEqual(added);
  const submissionId = randomUUID();
  const started = await start(floatId, submissionId);
  expect(started).toEqual({ status: 200, json: { printerId, count: null } });
  expect(await start(floatId, submissionId)).toEqual(started);
  expect(await post("count", { floatId, counted: "53.00" })).toMatchObject({
    status: 200,
    json: { count: { counted: "53.00", expected: "60.00", difference: "-7.00" } },
  });
  const recounted = await post("recount", { floatId, counted: "55.00" });
  expect(recounted).toMatchObject({
    status: 200,
    json: { count: { counted: "55.00", expected: "60.00", difference: "-5.00" } },
  });
  expect(await post("recount", { floatId, counted: "55.00" })).toEqual(recounted);
  const finished = await post("finish", { floatId });
  expect(finished).toMatchObject({ status: 200, json: { counted: "55.00", difference: "-5.00" } });
  expect(await post("finish", { floatId })).toEqual(finished);
  expect(await post("take", addition)).toEqual(added);
  const movements = await store.db.select().from(drawerEntries).orderBy(drawerEntries.sequence);
  expect(movements).toMatchObject([
    { printerId, kind: "cash_out", amount: -5000, waiterFloatId: floatId },
    { printerId, kind: "cash_out", amount: -1000, waiterFloatId: floatId },
    { printerId, kind: "cash_in", amount: 5500, waiterFloatId: floatId },
  ]);
  expect(await store.db.select({ printerId: drawerOpens.printerId }).from(drawerOpens)).toEqual([
    { printerId },
    { printerId },
    { printerId },
  ]);
  const drawer = await send(venue.app, venue.cookie, "POST", "/api/drawer/close/count", {
    printerId,
    startSequence: 3,
    counted: "0.00",
  });
  expect(drawer).toMatchObject({ status: 200, json: { first: { expected: "-5.00" } } });
});

it("settles a zero count without adding cash to the drawer", async () => {
  const floatId = await take();
  expect((await start(floatId)).status).toBe(200);
  expect((await post("count", { floatId, counted: "0.00" })).status).toBe(200);
  expect(await post("finish", { floatId })).toMatchObject({
    status: 200,
    json: { counted: "0.00", difference: "-50.00" },
  });
  expect(await store.db.select({ kind: drawerEntries.kind }).from(drawerEntries)).toEqual([
    { kind: "cash_out" },
  ]);
  expect(await send(venue.app, venue.cookie, "GET", path)).toMatchObject({
    status: 200,
    json: { float: null },
  });
});

it("lets the waiter read their own float with no drawer assignment", async () => {
  const floatId = await take();
  await inTx(venue, (tx) =>
    tx.update(devices).set({ cashDrawerPrinterId: null }).where(eq(devices.id, venue.deviceId)),
  );
  expect(await send(venue.app, venue.cookie, "GET", path)).toMatchObject({
    status: 200,
    json: { float: { floatId, taken: "50.00", guestCash: "0.00", expected: "50.00" } },
  });
  expect(await start(floatId)).toMatchObject({ json: { code: "drawer.no_printer" } });
});

it("checks the fiscal clock before opening the drawer or moving float cash", async () => {
  const app = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => true) });
  expect(
    await post("take", { submissionId: randomUUID(), floatId: null, amount: "50.00" }, app),
  ).toMatchObject({
    status: 409,
    json: { code: "clock.unconfirmed" },
  });
  expect(await store.db.select().from(drawerEntries)).toEqual([]);
  expect(await store.db.select().from(drawerOpens)).toEqual([]);
});

it("opens the drawer for a fresh settlement after backing out and opens once per request", async () => {
  const floatId = await take();
  await start(floatId);
  const reopened = randomUUID();
  expect(await start(floatId, reopened)).toMatchObject({ status: 200 });
  expect(await start(floatId, reopened)).toMatchObject({ status: 200 });
  expect(await store.db.select({ printerId: drawerOpens.printerId }).from(drawerOpens)).toEqual([
    { printerId },
    { printerId },
    { printerId },
  ]);
});

it("refuses fresh cash withdrawals once the waiter has saved a count", async () => {
  const floatId = await take();
  await start(floatId);
  expect((await post("count", { floatId, counted: "50.00" })).status).toBe(200);

  expect(
    await post("take", { floatId, submissionId: randomUUID(), amount: "10.00" }),
  ).toMatchObject({ status: 409, json: { code: "waiter_float.count_started" } });
  expect(await store.db.select({ kind: drawerEntries.kind }).from(drawerEntries)).toEqual([
    { kind: "cash_out" },
  ]);
  expect(await store.db.select({ id: drawerOpens.id }).from(drawerOpens)).toHaveLength(2);
  expect(await send(venue.app, venue.cookie, "GET", path)).toMatchObject({
    status: 200,
    json: { float: { canAdd: false } },
  });
});

it("lets the waiter switch before counting and binds the saved count to that drawer", async () => {
  const floatId = await take();
  expect((await start(floatId)).status).toBe(200);
  const second = await inTx(venue, async (tx) => {
    const drawer = await createPrinter(tx, {
      name: "Counter drawer",
      transport: "network_tcp",
      host: "counter-drawer.test",
      hasCashDrawer: true,
    });
    await tx
      .update(devices)
      .set({ cashDrawerPrinterId: drawer.id })
      .where(eq(devices.id, venue.device2Id));
    return drawer.id;
  });
  const atCounter = (action: string, extra: Record<string, unknown> = {}) =>
    send(venue.app, venue.cookie2, "POST", path + "/" + action, {
      floatId,
      printerId: second,
      ...extra,
    });
  expect((await atCounter("start", { submissionId: randomUUID() })).status).toBe(200);
  expect((await atCounter("count", { counted: "50.00" })).status).toBe(200);
  const wrongDrawer = {
    status: 409,
    json: { code: "waiter_float.settle_at_original_drawer", params: { printer: "Counter drawer" } },
  };
  expect(await start(floatId)).toMatchObject(wrongDrawer);
  expect(await post("finish", { floatId })).toMatchObject(wrongDrawer);
  expect((await atCounter("finish")).status).toBe(200);
  expect(await post("finish", { floatId })).toMatchObject({
    status: 409,
    json: { code: "waiter_float.changed" },
  });
  expect(await store.db.select({ printerId: drawerOpens.printerId }).from(drawerOpens)).toEqual([
    { printerId },
    { printerId },
    { printerId: second },
  ]);
  expect(
    await store.db
      .select({ printerId: drawerEntries.printerId, amount: drawerEntries.amount })
      .from(drawerEntries)
      .where(eq(drawerEntries.kind, "cash_in")),
  ).toEqual([{ printerId: second, amount: 5000 }]);
});

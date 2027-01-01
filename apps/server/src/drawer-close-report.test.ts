import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, expect, it } from "vitest";
import {
  appendDrawerEntry,
  billPayments,
  CORE_MIGRATIONS,
  CORE_CHANGE_SOURCES,
  installChangeFeed,
  saveDrawerCount,
  finishDrawerClose,
  subscribeToChanges,
  devices,
  deviceProfiles,
  handoverActivations,
  isReceiptPrinter,
  printers,
  printJobs,
  withTransaction,
} from "@waitron/db";
import { setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedNode, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { createPrinter } from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { decimal, stringToCents } from "@waitron/shared";
import { mountReportApi } from "./report-api.js";
import { opensDrawer, printedLines } from "./testing/decode-ticket.js";

const store = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const path = "/management-api/reports/drawer-closes";
const onDay = "?from=2026-11-20&to=2026-11-20";
let app: Hono;
let nodeId: string;
let oldNode: string;
let otherNode: string;
let deviceId: string;
let profileId: string;
let drawer: string;
let sparePrinter: string;
let supervisor: string;
let staff: string;
let alex: string;
let robin: string;

beforeEach(async () => {
  await seedVenue(store.db);
  nodeId = await seedNode(store.db);
  oldNode = await seedNode(store.db);
  otherNode = await seedNode(store.db);
  ({ deviceId, profileId } = await seedDevice(store.db, { capabilities: ["open-cash-drawer"] }));
  await withTransaction(store.db, async (tx) => {
    const [first, second] = [
      await seedPersons(tx, { displayName: "Alex", role: "supervisor" }),
      await seedPersons(tx, { displayName: "Robin", role: "staff" }),
    ];
    alex = first[0]!.id;
    robin = second[0]!.id;
    const login = async (personId: string) => {
      const { token } = await startManagementSession(tx, { method: "password", personId });
      return `${MANAGEMENT_COOKIE}=${token}`;
    };
    supervisor = await login(alex);
    staff = await login(robin);
    drawer = (
      await createPrinter(tx, {
        name: "Bar drawer",
        transport: "network_tcp",
        host: "bar.test",
        hasCashDrawer: true,
      })
    ).id;
    sparePrinter = (
      await createPrinter(tx, {
        name: "Office receipt printer",
        transport: "network_tcp",
        host: "office.test",
      })
    ).id;
    await tx.update(devices).set({ cashDrawerPrinterId: drawer }).where(eq(devices.id, deviceId));
    await tx.insert(handoverActivations).values({
      operationId: randomUUID(),
      scenario: "controlled",
      sourceNodeId: oldNode,
      destinationNodeId: nodeId,
      evidence: {
        purpose: "waitron.handover.relinquishment.v1",
        signerNodeId: oldNode,
        body: {},
        signature: "fixture",
      },
      personId: alex,
      activatedAt: "2026-11-20T12:00:00.000Z",
    });
  });
  app = new Hono();
  mountReportApi(app, { db: store.db, cfg: { nodeId }, venueLocale: "en-GB" }, () => {});
});

async function saveCount(forNode: string, printerId: string, recordedAt: string) {
  return withTransaction(store.db, (tx) =>
    appendDrawerEntry(tx, {
      printerId,
      nodeId: forNode,
      personId: alex,
      recordedAt,
      kind: "count",
      amount: stringToCents("8.00"),
      facts: { expected: "10.00", cashMovedWhileCounting: true },
    }),
  );
}

async function finish(firstCountId: string, forNode = nodeId) {
  return withTransaction(store.db, async (tx) => {
    await appendDrawerEntry(tx, {
      printerId: drawer,
      nodeId: forNode,
      personId: robin,
      recordedAt: "2026-11-20T18:01:00.000Z",
      kind: "recount",
      firstCountId,
      amount: stringToCents("9.00"),
      facts: { expected: "10.00", cashMovedWhileCounting: false },
    });
    return appendDrawerEntry(tx, {
      printerId: drawer,
      nodeId: forNode,
      personId: robin,
      recordedAt: "2026-11-20T18:02:00.000Z",
      kind: "finish",
      firstCountId,
      amount: stringToCents("6.00"),
      facts: { amountLeft: "3.00", difference: "-1.00" },
    });
  });
}

const get = (query = onDay, cookie = supervisor) =>
  app.request(path + query, { headers: { cookie } });
const print = (id: string, printerId: string, cookie = supervisor) =>
  app.request(`${path}/${id}/print`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ printerId }),
  });

it("counts a profile default as assigned only while the till can open the drawer", async () => {
  await saveCount(nodeId, drawer, "2026-11-20T19:00:00.000Z");
  await setPrinterListsForTest(store.db, profileId, {
    cash_drawer: { ids: [drawer], defaultId: drawer },
  });
  const till = eq(devices.id, deviceId);
  await store.db.update(devices).set({ cashDrawerPrinterId: null }).where(till);
  const report = async () => (await get()).json();
  expect(await report()).toMatchObject({ closes: [{ assigned: true }] });
  await store.db.update(devices).set({ active: false }).where(till);
  expect(await report()).toMatchObject({ closes: [{ assigned: false }] });
  await store.db.update(devices).set({ active: true, cashDrawerPrinterId: drawer }).where(till);
  await store.db
    .update(deviceProfiles)
    .set({ capabilities: [] })
    .where(eq(deviceProfiles.id, profileId));
  expect(await report()).toMatchObject({ closes: [{ assigned: false }] });
});

it("lists pending and finished drawer counts in the selected Sales dates, including inherited counts", async () => {
  const first = await saveCount(oldNode, drawer, "2026-11-19T18:00:00.000Z");
  await withTransaction(store.db, (tx) =>
    appendDrawerEntry(tx, {
      printerId: drawer,
      nodeId,
      personId: alex,
      recordedAt: "2026-11-20T18:00:00.000Z",
      kind: "recount",
      firstCountId: first.id,
      amount: stringToCents("8.50"),
      facts: { expected: "10.00", cashMovedWhileCounting: false },
    }),
  );
  const done = await finish(first.id);
  const pending = await saveCount(nodeId, drawer, "2026-11-20T19:00:00.000Z");
  await saveCount(otherNode, drawer, "2026-11-20T20:00:00.000Z");
  const overnight = await saveCount(nodeId, sparePrinter, "2026-11-19T22:00:00.000Z");
  const response = await get();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    timeZone: "Europe/Madrid",
    closes: [
      {
        id: pending.id,
        drawerId: drawer,
        drawerName: "Bar drawer",
        assigned: true,
        finished: null,
        recount: null,
      },
      {
        id: first.id,
        first: { person: "Alex", counted: "8.00", difference: "-2.00", cashMoved: true },
        recount: { person: "Robin", counted: "9.00", difference: "-1.00", cashMoved: false },
        finished: { id: done.id, person: "Robin", bankWithdrawal: "6.00", amountLeft: "3.00" },
      },
      { id: overnight.id, finished: null },
    ],
  });
  expect(await (await get("?from=2026-11-19&to=2026-11-19")).json()).toMatchObject({
    closes: [{ id: pending.id }, { id: overnight.id }],
  });
  expect(await (await get("?from=2026-11-21&to=2026-11-21")).json()).toMatchObject({
    closes: [{ id: pending.id }, { id: overnight.id }],
  });
});

it("queues only a document for a deleted drawer, with cash up to the recount and cards up to the finish", async () => {
  const done = await withTransaction(store.db, async (tx) => {
    const actor = (minute: string) => ({
      nodeId,
      printerId: drawer,
      personId: alex,
      deviceId: null,
      recordedAt: `2026-11-20T18:${minute}:00.000Z`,
    });
    const cashIn = (minute: string, amount: number) =>
      appendDrawerEntry(tx, { ...actor(minute), kind: "cash_in", amount });
    const firstDeposit = await cashIn("00", 700);
    const firstClose = await saveDrawerCount(tx, actor("01"), {
      counted: decimal("7.00"),
      startSequence: firstDeposit.sequence,
    });
    await finishDrawerClose(tx, actor("02"), {
      firstCountId: firstClose.first.id,
      counted: firstClose.first.counted,
      expected: firstClose.first.expected,
      confirmSequence: firstClose.confirmSequence,
      amountLeft: decimal("3.00"),
    });
    const nextDeposit = await cashIn("03", 700);
    const counted = await saveDrawerCount(tx, actor("04"), {
      counted: decimal("12.00"),
      startSequence: nextDeposit.sequence - 1,
    });
    const betweenCounts = await cashIn("05", 300);
    const last = await saveDrawerCount(tx, actor("06"), {
      counted: decimal("13.00"),
      startSequence: betweenCounts.sequence,
    });
    const lastCash = await cashIn("07", 200);
    const order = await seedWorkingOrder(tx);
    const [payment] = await tx
      .insert(billPayments)
      .values({
        workingOrderId: order.id,
        submissionId: randomUUID(),
        fingerprint: "card",
        kind: "contribution",
        method: "card",
        applied: 1500,
        state: "received",
        requestedBy: alex,
        source: "device",
        deviceId,
        receivedAt: actor("08").recordedAt,
      })
      .returning();
    await appendDrawerEntry(tx, {
      ...actor("08"),
      kind: "card_payment",
      amount: 1500,
      billPaymentId: payment!.id,
    });
    const close = await finishDrawerClose(tx, actor("09"), {
      firstCountId: counted.first.id,
      counted: last.recount!.counted,
      expected: last.recount!.expected,
      confirmSequence: lastCash.sequence,
      amountLeft: decimal("4.00"),
    });
    await cashIn("10", 2500);
    return close;
  });
  await store.db
    .update(printers)
    .set({ active: false, deletedAt: done.recordedAt })
    .where(and(isReceiptPrinter(), eq(printers.id, drawer)));
  await store.db
    .update(devices)
    .set({ cashDrawerPrinterId: null })
    .where(eq(devices.cashDrawerPrinterId, drawer));

  const response = await print(done.id, sparePrinter);
  expect(response.status).toBe(202);
  const { jobId } = await response.json();
  const [job] = await store.db.select().from(printJobs).where(eq(printJobs.id, jobId));
  expect(job).toMatchObject({
    printerId: sparePrinter,
    kind: "document",
    printoutKind: "drawer_close",
  });
  expect(opensDrawer(job!.payload!)).toBe(false);
  const lines = printedLines(job!.payload!).map((line) => line.trim().replace(/ +/g, " "));
  expect(lines).toEqual(
    expect.arrayContaining([
      "Bar drawer",
      "From 20/11/2026, 19:02",
      "Cash at the start €3.00",
      "Cash in €10.00",
      "Expected in drawer €13.00",
      "Counted €13.00",
      "Cash moved after the count +€2.00",
      "For the bank €11.00",
      "Cash left €4.00",
      "Card payments taken, before refunds €15.00",
    ]),
  );
  expect(lines).not.toContain("Cash moved while counting.");
  expect((await print(done.id, drawer)).status).toBe(404);
  expect(await (await get()).json()).toMatchObject({
    closes: [
      { assigned: false, deleted: true, finished: { cashAfterCount: "2.00" } },
      { assigned: false, deleted: true, finished: { cashAfterCount: "0.00" } },
    ],
  });
});

it("prints the cash left by another box's earlier close as the cash at the start", async () => {
  const done = await withTransaction(store.db, async (tx) => {
    const close = async (forNode: string, hour: string, counted: string, amountLeft: string) => {
      const actor = {
        nodeId: forNode,
        printerId: drawer,
        personId: alex,
        deviceId: null,
        recordedAt: `2026-11-20T${hour}:00:00.000Z`,
      };
      const deposit = await appendDrawerEntry(tx, { ...actor, kind: "cash_in", amount: 700 });
      const saved = await saveDrawerCount(tx, actor, {
        counted: decimal(counted),
        startSequence: deposit.sequence,
      });
      return finishDrawerClose(tx, actor, {
        firstCountId: saved.first.id,
        counted: saved.first.counted,
        expected: saved.first.expected,
        confirmSequence: saved.confirmSequence,
        amountLeft: decimal(amountLeft),
      });
    };
    await close(otherNode, "17", "7.00", "3.00");
    return close(nodeId, "18", "10.00", "0.00");
  });

  const response = await print(done.id, sparePrinter);
  expect(response.status).toBe(202);
  const [job] = await store.db.select().from(printJobs);
  const lines = printedLines(job!.payload!).map((line) => line.trim().replace(/ +/g, " "));
  expect(lines).toEqual(
    expect.arrayContaining([
      "From 20/11/2026, 18:00",
      "Cash at the start €3.00",
      "Cash in €7.00",
      "Expected in drawer €10.00",
    ]),
  );
});

it("requires report.view and scopes reprints even when the requested ids exist", async () => {
  const first = await saveCount(otherNode, drawer, "2026-11-20T18:00:00.000Z");
  const done = await finish(first.id, otherNode);
  const localFirst = await saveCount(nodeId, drawer, "2026-11-20T18:00:00.000Z");
  const foreignFinish = await finish(localFirst.id, otherNode);
  const refused = await get(onDay, staff);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  expect((await print(done.id, sparePrinter, staff)).status).toBe(403);
  for (const id of [done.id, first.id, foreignFinish.id, randomUUID()]) {
    const response = await print(id, sparePrinter);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "drawer.close_not_found" } });
  }
  expect(await (await get()).json()).toMatchObject({
    closes: [{ id: localFirst.id, recount: null, finished: null }],
  });
  expect(await store.db.select().from(printJobs)).toEqual([]);
});

it("uses the existing change feed to notify Sales after a count is committed", async () => {
  await installChangeFeed(store.db, CORE_CHANGE_SOURCES);
  const events: unknown[] = [];
  const stop = subscribeToChanges((change) => events.push(change.resources));
  try {
    const pending = await saveCount(nodeId, drawer, "2026-11-20T18:00:00.000Z");
    expect(events).toContainEqual([{ type: "drawer_entries", id: pending.id }]);
  } finally {
    stop();
  }
});

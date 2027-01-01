import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import * as closes from "./index.js";
import { appendDrawerEntry } from "./drawer-entries.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { billPayments } from "./schema/bill-payments.js";
import { drawerEntries } from "./schema/drawer-entries.js";
import { printers } from "./schema/printers.js";
import {
  seedCashSale,
  seedCompletedCashRefund,
  seedDevice,
  seedNode,
  seedPerson,
  seedVenueSettings,
  seedWorkingOrder,
} from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";
import { withTransaction } from "./tenancy.js";

const fx = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const recordedAt = "2026-11-21T12:00:00.000Z";

let first: {
  printerId: string;
  nodeId: string;
  personId: string;
  deviceId: string;
  recordedAt: string;
};
let second: typeof first;
let otherPrinterId: string;

beforeEach(async () => {
  await seedVenueSettings(fx.db);
  const nodeId = await seedNode(fx.db);
  const [bar, terrace] = await fx.db
    .insert(printers)
    .values([
      { name: "Bar drawer", transport: "network_tcp", host: "bar.test", hasCashDrawer: true },
      { name: "Other drawer", transport: "network_tcp", host: "other.test", hasCashDrawer: true },
    ])
    .returning();
  first = {
    printerId: bar!.id,
    nodeId,
    personId: await seedPerson(fx.db),
    deviceId: (await seedDevice(fx.db)).deviceId,
    recordedAt,
  };
  second = {
    ...first,
    personId: await seedPerson(fx.db, { displayName: "Second operator" }),
    deviceId: (await seedDevice(fx.db)).deviceId,
  };
  otherPrinterId = terrace!.id;
});

function current(printerId = first.printerId) {
  return withTransaction(fx.db, (tx) => closes.readDrawerClose(tx, printerId));
}

function count(counted: string, startSequence = 0, actor = first) {
  return withTransaction(fx.db, (tx) =>
    closes.saveDrawerCount(tx, actor, { counted: decimal(counted), startSequence }),
  );
}

function finish(
  snapshot: Awaited<ReturnType<typeof count>>,
  amountLeft: string,
  confirmSequence: number,
) {
  return withTransaction(fx.db, (tx) =>
    closes.finishDrawerClose(tx, second, {
      firstCountId: snapshot.first.id,
      counted: snapshot.first.counted,
      expected: snapshot.first.expected,
      amountLeft: decimal(amountLeft),
      confirmSequence,
    }),
  );
}

function move(amount: number) {
  return withTransaction(fx.db, (tx) =>
    appendDrawerEntry(tx, {
      ...second,
      kind: amount > 0 ? "cash_in" : "cash_out",
      amount,
      recordedAt: "2026-11-21T11:00:00.000Z",
    }),
  );
}

async function takePayment(method: "cash" | "card", amount: number) {
  const order = await seedWorkingOrder(fx.db);
  const [payment] = await fx.db
    .insert(billPayments)
    .values({
      workingOrderId: order.id,
      submissionId: randomUUID(),
      fingerprint: method,
      kind: "contribution",
      method,
      applied: amount,
      ...(method === "cash" ? { tendered: amount } : {}),
      state: "received",
      requestedBy: second.personId,
      source: "device",
      deviceId: second.deviceId,
      receivedAt: recordedAt,
    })
    .returning({ id: billPayments.id });
  await withTransaction(fx.db, (tx) =>
    appendDrawerEntry(tx, {
      ...second,
      kind: method === "cash" ? "cash_payment" : "card_payment",
      amount,
      billPaymentId: payment!.id,
    }),
  );
}

it("saves the count before disclosing the difference and lets another till resume after a lost response", async () => {
  await move(9000);
  expect(await current()).toEqual({ state: "new", openingCash: "0.00", startSequence: 1 });
  const saved = await count("100.00", 1);
  expect(saved).toMatchObject({
    state: "counted",
    first: {
      personId: first.personId,
      counted: "100.00",
      expected: "90.00",
      difference: "10.00",
      cashMovedWhileCounting: false,
      throughSequence: 1,
    },
    recount: null,
    available: "100.00",
    confirmSequence: 2,
  });
  expect(await count("100.00", 1)).toEqual(saved);
  const later = await count("99.00", 1, second);
  expect(later).toMatchObject({
    first: saved.first,
    recount: { counted: "99.00", personId: second.personId },
    available: "99.00",
    confirmSequence: 3,
  });
  expect(await count("99.00", 1, second)).toEqual(later);
  expect(await count("100.00", 1)).toEqual(later);
  expect(await current()).toEqual(later);
  expect(
    await fx.db.select().from(drawerEntries).where(eq(drawerEntries.kind, "count")),
  ).toHaveLength(1);
});

it("includes a cash write that commits before a waiting count and records that it moved during counting", async () => {
  let release!: () => void;
  let held!: () => void;
  const holding = new Promise<void>((resolve) => {
    held = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const write = withTransaction(fx.db, async (tx) => {
    await appendDrawerEntry(tx, { ...second, kind: "cash_in", amount: 9000 });
    held();
    await released;
  });
  await holding;
  const saving = count("100.00");
  release();
  await write;
  expect(await saving).toMatchObject({
    first: {
      expected: "90.00",
      difference: "10.00",
      cashMovedWhileCounting: true,
      throughSequence: 1,
    },
  });
});

it("keeps the first count and the latest count with their authors", async () => {
  await move(9000);
  const saved = await count("100.00", 1);
  expect(saved).toMatchObject({ first: { difference: "10.00" } });
  await move(2000);
  const recounted = await count("109.00", saved.confirmSequence, second);
  expect(recounted).toMatchObject({
    first: { personId: first.personId, counted: "100.00" },
    recount: {
      personId: second.personId,
      counted: "109.00",
      expected: "110.00",
      difference: "-1.00",
      cashMovedWhileCounting: true,
    },
    available: "109.00",
  });
  expect(await count("109.00", saved.confirmSequence, second)).toEqual(recounted);
  const last = await count("110.00", recounted.confirmSequence);
  expect(last).toMatchObject({
    first: saved.first,
    recount: { personId: first.personId, counted: "110.00", difference: "0.00" },
    confirmSequence: 5,
  });
  expect(await current()).toEqual(last);
});

it("refuses to link a finish to a different drawer, a non-count entry or an unknown count", async () => {
  const movement = await move(9000);
  const foreign = await count("25.00", 0, { ...first, printerId: otherPrinterId });
  const own = await count("100.00", 1);
  expect(own).toMatchObject({ state: "counted" });
  for (const id of [foreign.first.id, movement.id, randomUUID()]) {
    await expect(
      finish({ ...own, first: { ...own.first, id } }, "95.00", own.confirmSequence),
    ).rejects.toMatchObject({
      code: "drawer.close_not_found",
    });
  }
  expect(await current()).toEqual(own);
});

it("accepts another count after a match and rejects a future start", async () => {
  const saved = await count("0.00");
  expect(saved).toMatchObject({ first: { difference: "0.00" } });
  await expect(count("1.00", 2)).rejects.toMatchObject({ code: "drawer.close_changed" });
  expect(await count("1.00", saved.confirmSequence)).toMatchObject({
    first: saved.first,
    recount: { counted: "1.00", difference: "1.00" },
  });
});

it("refreshes a stale withdrawal, keeps the count difference, and starts the next balance from cash left", async () => {
  await move(9000);
  const saved = await count("100.00", 1);
  expect(saved).toMatchObject({ available: "100.00" });
  const id = saved.first.id;
  await takePayment("cash", 3000);
  const sale = await seedCashSale(fx.db);
  const refundId = await seedCompletedCashRefund(fx.db, {
    ...sale,
    personId: second.personId,
    appliedAmount: 500,
  });
  await withTransaction(fx.db, (tx) =>
    appendDrawerEntry(tx, {
      ...second,
      nodeId: sale.nodeId,
      kind: "cash_refund",
      amount: -500,
      refundId,
    }),
  );
  await expect(finish(saved, "20.00", saved.confirmSequence)).rejects.toMatchObject({
    code: "drawer.close_changed",
  });
  const live = await current();
  expect(live).toMatchObject({
    available: "125.00",
    first: { difference: "10.00" },
    confirmSequence: 4,
  });
  const done = await finish(saved, "20.00", 4);
  expect(done).toMatchObject({
    state: "finished",
    bankWithdrawal: "105.00",
    amountLeft: "20.00",
    difference: "10.00",
    throughSequence: 4,
    personId: second.personId,
  });
  expect(await current()).toEqual({ state: "new", openingCash: "20.00", startSequence: 5 });
  await expect(count("100.00", 1)).rejects.toMatchObject({ code: "drawer.close_changed" });
  await move(700);
  expect(await finish(saved, "20.00", 4)).toEqual(done);
  await expect(finish(saved, "20.00", 5)).rejects.toMatchObject({ code: "drawer.close_changed" });
  await expect(finish(saved, "30.00", 4)).rejects.toMatchObject({ code: "drawer.close_changed" });
  const next = await count("27.00", 6);
  expect(next).toMatchObject({ first: { expected: "27.00", difference: "0.00" } });
  const rows = await fx.db.select().from(drawerEntries).where(eq(drawerEntries.kind, "finish"));
  expect(rows).toEqual([expect.objectContaining({ firstCountId: id, amount: 10500, sequence: 5 })]);
  await expect(
    withTransaction(fx.db, (tx) =>
      tx.update(drawerEntries).set({ amount: 0 }).where(eq(drawerEntries.id, rows[0]!.id)),
    ),
  ).rejects.toThrow(/append.only/i);
});

it("keeps a drawer eligible to close while it holds cash or has a pending count", async () => {
  const needsClose = () =>
    withTransaction(fx.db, (tx) => closes.drawerNeedsClose(tx, first.printerId));
  expect(await needsClose()).toBe(false);
  const zero = await count("0.00");
  expect(await needsClose()).toBe(true);
  await finish(zero, "0.00", zero.confirmSequence);
  expect(await needsClose()).toBe(false);
  await move(500);
  expect(await needsClose()).toBe(true);
  const saved = await count("5.00", 3);
  await finish(saved, "5.00", saved.confirmSequence);
  expect(await needsClose()).toBe(true);
});

it("keeps the count open when saving the new close's slip fails", async () => {
  const pending = await count("10.00");
  await expect(
    withTransaction(fx.db, (tx) =>
      closes.finishDrawerClose(
        tx,
        second,
        {
          firstCountId: pending.first.id,
          counted: pending.first.counted,
          expected: pending.first.expected,
          amountLeft: decimal("0.00"),
          confirmSequence: pending.confirmSequence,
        },
        async () => {
          throw new Error("Could not queue slip");
        },
      ),
    ),
  ).rejects.toThrow("Could not queue slip");
  expect(await current()).toEqual(pending);
});

it("refuses to leave more money than remains after cash goes out", async () => {
  const saved = await count("10.00");
  expect(saved).toMatchObject({ available: "10.00" });
  for (const amountLeft of ["-0.01", "10.01"]) {
    await expect(finish(saved, amountLeft, saved.confirmSequence)).rejects.toMatchObject({
      code: "drawer.close_invalid_amount",
      params: { field: "amountLeft" },
    });
  }
  await move(-1200);
  expect(await current()).toMatchObject({ available: "-2.00" });
  await expect(finish(saved, "0.00", 2)).rejects.toMatchObject({
    code: "drawer.close_invalid_amount",
    params: { field: "amountLeft" },
  });
  expect(await current()).toMatchObject({ state: "counted" });
});

it("keeps card payments out of the cash figures while including them in the close interval", async () => {
  await move(1000);
  await takePayment("card", 2500);
  const counted = await count("10.00", 1);
  expect(counted.first).toMatchObject({
    expected: "10.00",
    difference: "0.00",
    cashMovedWhileCounting: false,
  });
  await takePayment("card", 5000);
  expect(await current()).toMatchObject({
    available: "10.00",
    confirmSequence: 3,
  });
  const done = await finish(counted, "10.00", counted.confirmSequence);
  expect(done).toMatchObject({
    bankWithdrawal: "0.00",
    amountLeft: "10.00",
    throughSequence: 4,
  });
  await move(500);
  expect(await finish(counted, "10.00", counted.confirmSequence)).toEqual(done);
  await expect(finish(counted, "10.00", 4)).rejects.toMatchObject({
    code: "drawer.close_changed",
  });
});

it("requires confirmation again when another till recounts without moving cash", async () => {
  const saved = await count("10.00");
  await count("9.00", saved.confirmSequence, second);
  await expect(finish(saved, "0.00", saved.confirmSequence)).rejects.toMatchObject({
    code: "drawer.close_changed",
  });
});

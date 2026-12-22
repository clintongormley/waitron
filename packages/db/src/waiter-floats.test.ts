import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import type { Transaction } from "./client.js";
import { appendDrawerEntry } from "./drawer-entries.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { billPayments } from "./schema/bill-payments.js";
import { drawerEntries } from "./schema/drawer-entries.js";
import { printers } from "./schema/printers.js";
import { waiterFloats } from "./schema/waiter-floats.js";
import {
  seedDevice,
  seedNode,
  seedPerson,
  seedVenueSettings,
  seedWorkingOrder,
} from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";
import { withTransaction } from "./tenancy.js";
import {
  openWaiterFloat,
  settleWaiterFloat,
  waiterFloatSummary,
  withdrawWaiterFloat,
} from "./waiter-floats.js";

const fx = useVenueDb({ migrations: [CORE_MIGRATIONS] });

type Actor = Parameters<typeof withdrawWaiterFloat>[1];
type SettleAction = Parameters<typeof settleWaiterFloat>[3];

let actor: Actor;
let otherDrawerId: string;

beforeEach(async () => {
  await seedVenueSettings(fx.db);
  const personId = await seedPerson(fx.db, { displayName: "Ana" });
  const nodeId = await seedNode(fx.db);
  const { deviceId } = await seedDevice(fx.db);
  const [bar, terrace] = await fx.db
    .insert(printers)
    .values([
      { name: "Bar drawer", transport: "network_tcp", host: "bar.test", hasCashDrawer: true },
      {
        name: "Terrace drawer",
        transport: "network_tcp",
        host: "terrace.test",
        hasCashDrawer: true,
      },
    ])
    .returning();
  otherDrawerId = terrace!.id;
  actor = {
    printerId: bar!.id,
    personId,
    nodeId,
    deviceId,
    recordedAt: "2026-11-28T12:00:00.000Z",
  };
});

const noPrepare = async () => {};

function withdraw(
  request: { floatId: string | null; submissionId: string; cents: number },
  by: Actor = actor,
  prepare = noPrepare,
) {
  return withTransaction(fx.db, (tx) => withdrawWaiterFloat(tx, by, request, prepare));
}

function settle(floatId: string, action: SettleAction, by: Actor = actor, prepare = noPrepare) {
  return withTransaction(fx.db, (tx) => settleWaiterFloat(tx, by, floatId, action, prepare));
}

async function openFloat(cents = 5000) {
  return (await withdraw({ floatId: null, submissionId: "first", cents })).floatId;
}

async function floatRow(floatId: string) {
  const [row] = await fx.db.select().from(waiterFloats).where(eq(waiterFloats.id, floatId));
  return row!;
}

function entries() {
  return fx.db
    .select({
      id: drawerEntries.id,
      printerId: drawerEntries.printerId,
      kind: drawerEntries.kind,
      amount: drawerEntries.amount,
      waiterFloatId: drawerEntries.waiterFloatId,
      facts: drawerEntries.facts,
    })
    .from(drawerEntries)
    .orderBy(sql`rowid`);
}

function summaryOf(floatId: string) {
  return withTransaction(fx.db, async (tx: Transaction) =>
    waiterFloatSummary(tx, await floatRow(floatId)),
  );
}

async function addGuestCash(
  floatId: string | null,
  submissionId: string,
  applied: number,
  tip: number,
  state: "received" | "pending" = "received",
) {
  const order = await seedWorkingOrder(fx.db);
  await fx.db.insert(billPayments).values({
    workingOrderId: order.id,
    submissionId,
    fingerprint: submissionId,
    kind: "contribution",
    method: "cash",
    applied,
    tip,
    tendered: applied + tip,
    state,
    requestedBy: actor.personId,
    source: "device",
    deviceId: actor.deviceId,
    receivedAt: state === "received" ? actor.recordedAt : null,
    waiterFloatId: floatId,
  });
}

it("keeps the cash in the waiter’s float when day close sets the excess aside", async () => {
  const floatId = await openFloat();
  await addGuestCash(floatId, "overpaid", 6000, 100);
  await fx.db
    .update(billPayments)
    .set({ applied: 5000, held: 1000 })
    .where(eq(billPayments.submissionId, "overpaid"));
  expect(await summaryOf(floatId)).toMatchObject({ guestCash: "61.00", expected: "111.00" });
});

it("opens a float on the first withdrawal, adds to it on the next and replays a repeated submission", async () => {
  const prepare = vi.fn(noPrepare);
  const { floatId } = await withdraw(
    { floatId: null, submissionId: "first", cents: 5000 },
    actor,
    prepare,
  );
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(await floatRow(floatId)).toMatchObject({
    personId: actor.personId,
    openedAt: actor.recordedAt,
    settlementDrawerId: null,
    firstCount: null,
    settledAt: null,
  });
  expect(await withdraw({ floatId, submissionId: "second", cents: 1000 }, actor, prepare)).toEqual({
    floatId,
  });
  expect(prepare).toHaveBeenCalledTimes(2);

  expect(
    await withdraw({ floatId: null, submissionId: "first", cents: 5000 }, actor, prepare),
  ).toEqual({ floatId });
  expect(await withdraw({ floatId, submissionId: "second", cents: 1000 }, actor, prepare)).toEqual({
    floatId,
  });
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(await entries()).toEqual([
    {
      id: "first",
      printerId: actor.printerId,
      kind: "cash_out",
      amount: -5000,
      waiterFloatId: floatId,
      facts: { initialFloat: true },
    },
    {
      id: "second",
      printerId: actor.printerId,
      kind: "cash_out",
      amount: -1000,
      waiterFloatId: floatId,
      facts: { initialFloat: false },
    },
  ]);
  expect(await fx.db.select({ id: waiterFloats.id }).from(waiterFloats)).toEqual([{ id: floatId }]);
  expect(await withTransaction(fx.db, (tx) => openWaiterFloat(tx, actor.personId))).toMatchObject({
    id: floatId,
  });
});

it("refuses a submission id reused with different facts and writes nothing", async () => {
  const floatId = await openFloat();
  await withdraw({ floatId, submissionId: "second", cents: 1000 });
  const otherPerson = await seedPerson(fx.db);
  const { deviceId: otherDevice } = await seedDevice(fx.db);
  await withTransaction(fx.db, async (tx) => {
    await appendDrawerEntry(tx, { ...actor, id: "drawer-cash", kind: "cash_in", amount: 2000 });
    await appendDrawerEntry(tx, {
      ...actor,
      id: "float-cash-in",
      waiterFloatId: floatId,
      kind: "cash_in",
      amount: 2000,
    });
    await appendDrawerEntry(tx, {
      ...actor,
      id: "drawer-cash-out",
      kind: "cash_out",
      amount: -3000,
      facts: { initialFloat: true },
    });
  });
  const reuses: [Parameters<typeof withdraw>[0], Actor][] = [
    [{ floatId: null, submissionId: "first", cents: 4000 }, actor],
    [
      { floatId: null, submissionId: "first", cents: 5000 },
      { ...actor, personId: otherPerson },
    ],
    [
      { floatId: null, submissionId: "first", cents: 5000 },
      { ...actor, deviceId: otherDevice },
    ],
    [
      { floatId: null, submissionId: "first", cents: 5000 },
      { ...actor, printerId: otherDrawerId },
    ],
    [{ floatId, submissionId: "first", cents: 5000 }, actor],
    [{ floatId: null, submissionId: "second", cents: 1000 }, actor],
    [{ floatId: "another-float", submissionId: "second", cents: 1000 }, actor],
    [{ floatId: null, submissionId: "drawer-cash", cents: 2000 }, actor],
    [{ floatId, submissionId: "float-cash-in", cents: -2000 }, actor],
    [{ floatId: null, submissionId: "drawer-cash-out", cents: 3000 }, actor],
  ];
  for (const [request, by] of reuses)
    await expect(withdraw(request, by)).rejects.toMatchObject({
      code: "submission.id_reused",
      params: { submissionId: request.submissionId },
    });
  expect(await entries()).toHaveLength(5);
});

it("refuses a withdrawal against a stale float and once counting has started", async () => {
  const prepare = vi.fn(noPrepare);
  await expect(
    withdraw({ floatId: "gone", submissionId: "first", cents: 5000 }, actor, prepare),
  ).rejects.toMatchObject({ code: "waiter_float.changed" });
  const floatId = await openFloat();
  await expect(
    withdraw({ floatId: null, submissionId: "again", cents: 5000 }, actor, prepare),
  ).rejects.toMatchObject({ code: "waiter_float.changed" });

  await settle(floatId, { kind: "start", replay: false });
  await settle(floatId, { kind: "count", cents: 5000 });
  await expect(
    withdraw({ floatId, submissionId: "late", cents: 1000 }, actor, prepare),
  ).rejects.toMatchObject({ code: "waiter_float.count_started" });
  expect(prepare).not.toHaveBeenCalled();
  expect(await entries()).toHaveLength(1);
});

it("sums the cash taken and the guest cash received into the float", async () => {
  const floatId = await openFloat();
  await withdraw({ floatId, submissionId: "second", cents: 1000 });
  await addGuestCash(floatId, "paid", 900, 100);
  await addGuestCash(floatId, "paid-too", 1250, 0);
  await addGuestCash(floatId, "waiting", 700, 0, "pending");
  await addGuestCash(null, "drawer-sale", 400, 0);

  expect(await summaryOf(floatId)).toEqual({
    floatId,
    canAdd: true,
    taken: "60.00",
    guestCash: "22.50",
    paymentCount: 2,
    expected: "82.50",
    additions: [
      { amount: "50.00", at: actor.recordedAt },
      { amount: "10.00", at: actor.recordedAt },
    ],
  });
  await settle(floatId, { kind: "start", replay: false });
  await settle(floatId, { kind: "count", cents: 8000 });
  expect(await summaryOf(floatId)).toMatchObject({ canAdd: false, expected: "82.50" });
});

it("starts, counts, recounts and finishes a settlement, returning the counted cash to the drawer", async () => {
  const floatId = await openFloat();
  await addGuestCash(floatId, "paid", 1000, 0);
  const prepare = vi.fn(noPrepare);

  expect(await settle(floatId, { kind: "start", replay: false }, actor, prepare)).toEqual({
    count: null,
  });
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(await floatRow(floatId)).toMatchObject({ settlementDrawerId: actor.printerId });
  expect(await settle(floatId, { kind: "start", replay: true }, actor, prepare)).toEqual({
    count: null,
  });
  expect(prepare).toHaveBeenCalledTimes(1);

  const counted = await settle(floatId, { kind: "count", cents: 5300 }, actor, prepare);
  expect(counted).toMatchObject({
    count: { counted: "53.00", expected: "60.00", difference: "-7.00", recounted: false },
    summary: { taken: "50.00", guestCash: "10.00", canAdd: false },
  });
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(await settle(floatId, { kind: "count", cents: 5300 }, actor, prepare)).toEqual(counted);
  expect(prepare).toHaveBeenCalledTimes(2);
  await expect(settle(floatId, { kind: "count", cents: 5400 })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });
  expect(await settle(floatId, { kind: "start", replay: false })).toMatchObject({
    count: { counted: "53.00" },
  });

  const recounted = await settle(floatId, { kind: "recount", cents: 6100 }, actor, prepare);
  expect(recounted).toMatchObject({
    count: { counted: "61.00", expected: "60.00", difference: "1.00", recounted: true },
  });
  expect(prepare).toHaveBeenCalledTimes(3);
  expect(await settle(floatId, { kind: "recount", cents: 6100 }, actor, prepare)).toEqual(
    recounted,
  );
  expect(prepare).toHaveBeenCalledTimes(3);
  await expect(settle(floatId, { kind: "recount", cents: 6000 })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });
  expect(await floatRow(floatId)).toMatchObject({ firstCount: 5300, recount: 6100 });

  const settledAt = "2026-11-28T13:00:00.000Z";
  const finished = await settle(
    floatId,
    { kind: "finish" },
    { ...actor, recordedAt: settledAt },
    prepare,
  );
  expect(finished).toEqual({
    counted: "61.00",
    expected: "60.00",
    difference: "1.00",
    recounted: true,
  });
  expect(prepare).toHaveBeenCalledTimes(4);
  expect(await floatRow(floatId)).toMatchObject({ settledAt, expectedAtSettlement: 6000 });
  expect(await summaryOf(floatId)).toMatchObject({
    taken: "50.00",
    expected: "60.00",
    additions: [{ amount: "50.00", at: actor.recordedAt }],
  });
  await fx.db
    .update(billPayments)
    .set({ state: "declined" })
    .where(eq(billPayments.submissionId, "paid"));
  expect(await summaryOf(floatId)).toMatchObject({ expected: "50.00" });
  expect(await settle(floatId, { kind: "finish" }, actor, prepare)).toEqual(finished);
  expect(prepare).toHaveBeenCalledTimes(4);
  expect(await entries()).toMatchObject([
    { kind: "cash_out", amount: -5000 },
    { printerId: actor.printerId, kind: "cash_in", amount: 6100, waiterFloatId: floatId },
  ]);
  expect(await withTransaction(fx.db, (tx) => openWaiterFloat(tx, actor.personId))).toBeUndefined();

  for (const action of [
    { kind: "start", replay: false },
    { kind: "count", cents: 5300 },
    { kind: "recount", cents: 6100 },
  ] as const)
    await expect(settle(floatId, action)).rejects.toMatchObject({ code: "waiter_float.changed" });
  await expect(
    settle(floatId, { kind: "finish" }, { ...actor, printerId: otherDrawerId }),
  ).rejects.toMatchObject({ code: "waiter_float.changed" });
});

it("finishes a zero count without returning cash to the drawer", async () => {
  const floatId = await openFloat();
  await settle(floatId, { kind: "start", replay: false });
  await settle(floatId, { kind: "count", cents: 0 });
  expect(await settle(floatId, { kind: "finish" })).toEqual({
    counted: "0.00",
    expected: "50.00",
    difference: "-50.00",
    recounted: false,
  });
  expect(await floatRow(floatId)).toMatchObject({ expectedAtSettlement: 5000 });
  expect(await entries()).toMatchObject([{ kind: "cash_out" }]);
});

it("refuses settlement steps that are out of order or belong to someone else", async () => {
  const floatId = await openFloat();
  const otherPerson = await seedPerson(fx.db);
  await expect(
    settle(floatId, { kind: "start", replay: false }, { ...actor, personId: otherPerson }),
  ).rejects.toMatchObject({ code: "waiter_float.changed" });
  await expect(settle("unused-float", { kind: "start", replay: false })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });
  expect(await floatRow(floatId)).toMatchObject({ settlementDrawerId: null });
  await expect(settle(floatId, { kind: "count", cents: 5000 })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });
  await expect(settle(floatId, { kind: "start", replay: true })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });

  await settle(floatId, { kind: "start", replay: false });
  await expect(settle(floatId, { kind: "recount", cents: 5000 })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });
  await expect(settle(floatId, { kind: "finish" })).rejects.toMatchObject({
    code: "waiter_float.changed",
  });
  expect(await floatRow(floatId)).toMatchObject({
    firstCount: null,
    recount: null,
    settledAt: null,
  });
});

it("lets the waiter move drawers before counting and holds the count to that drawer", async () => {
  const floatId = await openFloat();
  const terrace = { ...actor, printerId: otherDrawerId };
  await settle(floatId, { kind: "start", replay: false });
  expect(await settle(floatId, { kind: "start", replay: false }, terrace)).toEqual({ count: null });
  expect(await floatRow(floatId)).toMatchObject({ settlementDrawerId: otherDrawerId });
  await settle(floatId, { kind: "count", cents: 5000 }, terrace);

  for (const action of [{ kind: "start", replay: false }, { kind: "finish" }] as const)
    await expect(settle(floatId, action)).rejects.toMatchObject({
      code: "waiter_float.settle_at_original_drawer",
      params: { printer: "Terrace drawer" },
    });
  expect(await settle(floatId, { kind: "finish" }, terrace)).toMatchObject({ counted: "50.00" });
  expect(await entries()).toMatchObject([
    { printerId: actor.printerId, kind: "cash_out", amount: -5000 },
    { printerId: otherDrawerId, kind: "cash_in", amount: 5000 },
  ]);
});

it("keeps each waiter's float, withdrawals and guest cash apart", async () => {
  const bea = {
    ...actor,
    personId: await seedPerson(fx.db, { displayName: "Bea" }),
    deviceId: (await seedDevice(fx.db)).deviceId,
  };
  const anaFloat = (await withdraw({ floatId: null, submissionId: "ana-first", cents: 5000 }))
    .floatId;
  const beaFloat = (await withdraw({ floatId: null, submissionId: "bea-first", cents: 3000 }, bea))
    .floatId;
  await withdraw({ floatId: anaFloat, submissionId: "ana-second", cents: 1000 });
  await addGuestCash(beaFloat, "bea-paid", 700, 0);

  expect(anaFloat).not.toBe(beaFloat);
  for (const [person, floatId] of [
    [actor.personId, anaFloat],
    [bea.personId, beaFloat],
  ])
    expect(await withTransaction(fx.db, (tx) => openWaiterFloat(tx, person))).toMatchObject({
      id: floatId,
      personId: person,
    });
  expect(await summaryOf(anaFloat)).toMatchObject({
    taken: "60.00",
    guestCash: "0.00",
    expected: "60.00",
    additions: [
      { amount: "50.00", at: actor.recordedAt },
      { amount: "10.00", at: actor.recordedAt },
    ],
  });
  expect(await summaryOf(beaFloat)).toMatchObject({
    taken: "30.00",
    guestCash: "7.00",
    expected: "37.00",
    additions: [{ amount: "30.00", at: actor.recordedAt }],
  });
});

it("lists withdrawals by time, then by id when two share a time", async () => {
  const at = (time: string) => ({ ...actor, recordedAt: `2026-11-28T${time}:00.000Z` });
  const floatId = (await withdraw({ floatId: null, submissionId: "m", cents: 5000 }, at("12:00")))
    .floatId;
  for (const [submissionId, cents, time] of [
    ["a", 1000, "12:30"],
    ["z", 2000, "12:10"],
    ["y", 3000, "12:20"],
    ["b", 4000, "12:20"],
  ] as const)
    await withdraw({ floatId, submissionId, cents }, at(time));

  expect((await summaryOf(floatId)).additions).toEqual([
    { amount: "50.00", at: at("12:00").recordedAt },
    { amount: "20.00", at: at("12:10").recordedAt },
    { amount: "40.00", at: at("12:20").recordedAt },
    { amount: "30.00", at: at("12:20").recordedAt },
    { amount: "10.00", at: at("12:30").recordedAt },
  ]);
});

it("refuses as changed a count held to a printer that is not a receipt printer", async () => {
  const floatId = await openFloat();
  await settle(floatId, { kind: "start", replay: false });
  await settle(floatId, { kind: "count", cents: 5000 });
  await fx.db
    .update(printers)
    .set({
      kind: "a4",
      transport: "ipp",
      port: 631,
      resourcePath: "/ipp/print",
      documentFormat: "application/pdf",
      supportedFormats: ["application/pdf"],
      media: "iso_a4_210x297mm",
      resolutionDpi: 600,
      paperWidth: null,
      resolution: null,
      hasCashDrawer: false,
      picksUpReceipts: false,
      picksUpPaymentSlips: false,
    })
    .where(eq(printers.id, actor.printerId));

  await expect(
    settle(floatId, { kind: "finish" }, { ...actor, printerId: otherDrawerId }),
  ).rejects.toMatchObject({ code: "waiter_float.changed" });
  expect(await floatRow(floatId)).toMatchObject({ settledAt: null });
});

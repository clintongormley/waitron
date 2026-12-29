import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { holdPrinterForTest, seedDeviceProfiles, seedPerson } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CORE_CHANGE_SOURCES,
  refunds,
  billPayments,
  deviceApprovedProfiles,
  devices,
  diningTables,
  drawerOpens,
  departments,
  floorZones,
  installChangeFeed,
  joinRequests,
  kitchenStations,
  orderGroups,
  parties,
  printers,
  removeChangeFeed,
  subscribeToChanges,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { recordIncident, recordSale } from "@waitron/core";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { hashPin, loginWithPin, tillSessions } from "@waitron/identity";
import { cardReaders, payments, type PaymentState } from "@waitron/payments";
import { AppError, deviceOrigin, type DeleteImpact, type ResourceIdentity } from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import { VENUE_SERVICE } from "@waitron/venue-service";
import { ALL_MODULES } from "./modules.js";
import { parkOrder } from "./working-order-open.js";
import { deleteDevice, readDeviceDeleteImpact } from "./device-delete.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { offerProducts } from "./testing/zone-offers.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const NOW = new Date("2026-10-10T10:00:00.000Z");
const OPERATOR = "0000ffff-2222-4000-8000-0000000000aa";

let backend: FiscalBackend;
const clock: TrustedClock = {
  now: () => {
    const instant = new Date();
    return {
      instant,
      offsetMinutes: 0,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    };
  },
  anchor: () => {
    throw new Error("Unused anchor");
  },
  currentAnchor: () => null,
};

beforeAll(() => {
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
});

type Rows = Record<string, unknown>[];
type Snapshot = Record<string, Rows>;

const byJson = (rows: Rows): Rows =>
  rows
    .map((row) => ({ key: JSON.stringify(row), row }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ row }) => row);

/** Every table's rows, each table's rows in a fixed order, so two snapshots compare by value. */
async function snapshot(): Promise<Snapshot> {
  const tables = await suite.db.execute<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`,
  );
  const out: Snapshot = {};
  for (const { name } of tables.rows) {
    out[name] = byJson(
      (await suite.db.execute(sql`select * from ${sql.identifier(name)}`)).rows as Rows,
    );
  }
  return out;
}

const ENDED = "<ended>";

/** The snapshot with each sign-in the delete ended marked `ENDED`, since the time it is ended at is
 *  the wall clock's. */
function withEndedSessions(snap: Snapshot, deviceId: string, open: Set<unknown>): Snapshot {
  return {
    ...snap,
    till_sessions: byJson(
      snap.till_sessions!.map((row) => {
        if (row.device_id !== deviceId || !open.has(row.id)) return row;
        expect(typeof row.ended_at).toBe("string");
        return { ...row, ended_at: ENDED };
      }),
    ),
  };
}

function afterDelete(before: Snapshot, deviceId: string): Snapshot {
  return {
    ...before,
    devices: byJson(
      before.devices!.map((row) => (row.id === deviceId ? { ...row, active: 0 } : row)),
    ),
    till_sessions: byJson(
      before.till_sessions!.map((row) =>
        row.device_id === deviceId && row.ended_at === null ? { ...row, ended_at: ENDED } : row,
      ),
    ),
    printers: byJson(
      before.printers!.map((row) =>
        row.held_by_device_id === deviceId
          ? { ...row, held_by_device_id: null, held_at: null }
          : row,
      ),
    ),
    card_readers: byJson(
      before.card_readers!.map((row) =>
        row.held_by_device_id === deviceId ? { ...row, held_by_device_id: null } : row,
      ),
    ),
    join_requests: before.join_requests!.filter((row) => row.id !== deviceId),
  };
}

const openSessionIds = (snap: Snapshot, deviceId: string) =>
  new Set(
    snap
      .till_sessions!.filter((row) => row.device_id === deviceId && row.ended_at === null)
      .map((row) => row.id),
  );

const inTx = <T>(run: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, run);

async function signIn(deviceId: string): Promise<void> {
  const [person] = await seedPersons(suite.db, {
    displayName: `Person ${randomUUID()}`,
    pinHash: hashPin("4321"),
    role: "staff",
  });
  await inTx((tx) => loginWithPin(tx, { deviceId, personId: person!.id, pin: "4321" }));
}

async function profile(name: string, formFactor: "pos" | "kds" = "pos"): Promise<string> {
  const [row] = await seedDeviceProfiles(suite.db, { name, formFactor, capabilities: [] });
  return row!.id;
}

async function station(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(kitchenStations)
    .values({ name })
    .returning({ id: kitchenStations.id });
  return row!.id;
}

async function printer(name: string, portable = false): Promise<string> {
  const [row] = await suite.db
    .insert(printers)
    .values({
      name,
      transport: "network_tcp",
      host: `${name.toLowerCase().replaceAll(" ", "-")}.test`,
      portable,
      hasCashDrawer: !portable,
    })
    .returning({ id: printers.id });
  return row!.id;
}

async function reader(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(cardReaders)
    .values({ provider: "stripe", providerRef: randomUUID(), name })
    .returning({ id: cardReaders.id });
  return row!.id;
}

/** An open order labelled `label` (null for none); its id. */
async function openOrder(venue: Venue, label: string | null = "Table 1"): Promise<string> {
  const orderId = randomUUID();
  const offers = await inTx((tx) => offerProducts(tx));
  await parkOrder({ db: suite.db }, venue.cfg, {
    id: orderId,
    zoneId: offers.zoneId,
    lines: offers.toOfferLines([{ productId: venue.coffeeId, quantity: "1" }]),
    ...(label === null ? {} : { label }),
  });
  return orderId;
}

async function cardPayment(orderId: string, deviceId: string, state: PaymentState) {
  await suite.db.insert(payments).values({
    workingOrderId: orderId,
    source: "device",
    deviceId,
    provider: "stripe",
    paymentRef: randomUUID(),
    amount: 150,
    state,
  });
}

type BillState = "pending" | "received" | "failed" | "declined";

async function billPayment(orderId: string, deviceId: string, state: BillState) {
  const at = new Date().toISOString();
  const [row] = await suite.db
    .insert(billPayments)
    .values({
      workingOrderId: orderId,
      submissionId: randomUUID(),
      fingerprint: "f",
      kind: "contribution",
      method: "card",
      applied: 150,
      state,
      receivedAt: state === "received" || state === "declined" ? at : null,
      failedAt: state === "failed" ? at : null,
      requestedBy: OPERATOR,
      source: "device",
      deviceId,
    })
    .returning({ id: billPayments.id });
  return row!.id;
}

async function refund(
  nodeId: string,
  orderId: string,
  deviceId: string,
  state: "pending" | "completed" | "failed",
  receivedOn = deviceId,
) {
  const paid = await billPayment(orderId, receivedOn, "received");
  const at = new Date().toISOString();
  await suite.db.insert(refunds).values({
    billPaymentId: paid,
    ...billRefundFields(suite.db, nodeId, paid),
    submissionId: randomUUID(),
    fingerprint: "f",
    appliedAmount: 100,
    reason: "error",
    authorizedBy: OPERATOR,
    requestedBy: OPERATOR,
    source: "device",
    deviceId,
    state,
    completedAt: state === "completed" ? at : null,
    failedAt: state === "failed" ? at : null,
  });
}

/**
 * "Bar till", the device deleted, and "Pass", the control beside it, each with what a delete
 * touches, and history on Bar till that a delete must keep.
 */
async function seed() {
  await seedPerson(suite.db, { id: OPERATOR });
  const venue = await setupVenue(suite.db);
  const cfg = venue.cfg;
  const tills = await profile("Tills");
  const waiters = await profile("Waiters");
  const grill = await station("Grill");
  const bar = await station("Bar");
  const fryer = await station("Fryer");

  const barTill = (
    await enrolDeviceForTest(suite.db, cfg, {
      name: "Bar till",
      profileId: tills,
      stationId: venue.defaultStationId,
    })
  ).deviceId;
  const pass = (
    await enrolDeviceForTest(suite.db, cfg, {
      name: "Pass",
      profileId: tills,
      stationId: venue.defaultStationId,
    })
  ).deviceId;

  const handheldP = await printer("Handheld P", true);
  const counterP = await printer("Counter P");
  const passP = await printer("Pass P", true);
  await suite.db
    .update(devices)
    .set({
      receiptPrinterId: handheldP,
      paymentSlipPrinterId: counterP,
      cashDrawerPrinterId: counterP,
    })
    .where(eq(devices.id, barTill));
  await suite.db
    .update(devices)
    .set({ receiptPrinterId: passP, cashDrawerPrinterId: counterP })
    .where(eq(devices.id, pass));
  await holdPrinterForTest(suite.db, handheldP, barTill);
  await holdPrinterForTest(suite.db, passP, pass);

  const readerR = await reader("Reader R");
  const readerS = await reader("Reader S");
  await suite.db
    .update(cardReaders)
    .set({ heldByDeviceId: barTill })
    .where(eq(cardReaders.id, readerR));
  await suite.db
    .update(cardReaders)
    .set({ heldByDeviceId: pass })
    .where(eq(cardReaders.id, readerS));
  await suite.db.update(devices).set({ cardReaderId: readerR }).where(eq(devices.id, barTill));
  await suite.db.update(devices).set({ cardReaderId: readerS }).where(eq(devices.id, pass));
  await setMadeHere(suite.db, barTill, [grill]);
  await setMadeHere(suite.db, pass, [grill]);
  await suite.db.insert(deviceApprovedProfiles).values([
    { deviceId: barTill, deviceProfileId: waiters },
    { deviceId: pass, deviceProfileId: waiters },
  ]);

  // An ended sign-in on Bar till, which the delete neither counts nor ends.
  await signIn(barTill);
  await suite.db
    .update(tillSessions)
    .set({ endedAt: "2026-10-10T09:00:00.000Z" })
    .where(eq(tillSessions.deviceId, barTill));
  await signIn(barTill);
  await signIn(pass);

  await suite.db.insert(joinRequests).values({
    id: barTill,
    nodeId: cfg.nodeId,
    kind: "device",
    label: "Bar till",
    tokenHash: "returning",
    verificationNumber: "41",
    decoyNumbers: ["42", "43"],
  });

  // History a delete keeps: a cash sale, an incident, a drawer opening and a fired group on Bar till.
  const sale = await inTx((tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(barTill),
      nodeId: cfg.nodeId,
      seriesId: venue.seriesId,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "1.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "0",
          lineTotal: "1.00",
        },
      ],
      clock,
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "1.00", tipAmount: "0.00", settledAt: NOW }],
      },
    }),
  );
  await inTx((tx) =>
    recordIncident(tx, {
      origin: deviceOrigin(barTill),
      saleId: sale.saleId,
      error: new AppError("device.not_found", { deviceId: barTill }),
      severity: "warning",
      detectedAt: NOW,
    }),
  );
  await suite.db.insert(drawerOpens).values({
    deviceId: barTill,
    personId: OPERATOR,
    authorizedBy: OPERATOR,
    reason: "manual",
  });
  const [party] = await suite.db
    .insert(parties)
    .values({ openedBy: OPERATOR })
    .returning({ id: parties.id });
  await suite.db.insert(orderGroups).values({
    partyId: party!.id,
    position: 0,
    state: "fired",
    firedAt: NOW.toISOString(),
    firedByDeviceId: barTill,
    submittedBy: OPERATOR,
  });

  return {
    venue,
    cfg,
    tills,
    barTill,
    pass,
    handheldP,
    counterP,
    readerR,
    grill,
    bar,
    fryer,
    waiters,
    saleId: sale.saleId,
  };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

function expectedImpact(s: Seeded): DeleteImpact {
  return {
    target: { id: s.barTill, name: "Bar till" },
    refusals: [],
    ends: [
      { key: "sessions", count: 1, targets: [] },
      { key: "held_printers", count: 1, targets: [{ id: s.handheldP, name: "Handheld P" }] },
      { key: "held_readers", count: 1, targets: [{ id: s.readerR, name: "Reader R" }] },
      { key: "join_request", count: 1, targets: [] },
    ],
    removes: [],
  };
}

async function codeOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

describe("the device delete impact", () => {
  it("names only the sign-ins, held equipment and returning request Delete ends, and writes nothing", async () => {
    const s = await seed();
    const before = await snapshot();
    const impact = await inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, s.barTill));
    expect(impact).toEqual(expectedImpact(s));
    expect(await snapshot()).toEqual(before);
  });

  it.each<[string, (orderId: string, deviceId: string, nodeId: string) => Promise<unknown>]>([
    ["a card payment attempting", (o, d) => cardPayment(o, d, "attempting")],
    ["a card payment initiated", (o, d) => cardPayment(o, d, "initiated")],
    ["a bill payment pending", (o, d) => billPayment(o, d, "pending")],
    ["a refund pending", (o, d, nodeId) => refund(nodeId, o, d, "pending")],
  ])(
    "refuses with device.payment_in_progress naming each open order with %s",
    async (_what, start) => {
      const s = await seed();
      const control = await openOrder(s.venue, "Table 2");
      await start(control, s.pass, s.cfg.nodeId);
      const unlabelled = await openOrder(s.venue, null);
      const orderId = await openOrder(s.venue, null);
      const secondId = await openOrder(s.venue, null);
      const [first, second] = await inTx(async (tx) => {
        const { zoneId } = await offerProducts(tx);
        const [table] = await tx
          .insert(diningTables)
          .values({ zoneId, label: "Terrace 7" })
          .returning({ id: diningTables.id });
        await tx
          .update(workingOrders)
          .set({ deliveryTableId: table!.id, label: "Former table" })
          .where(inArray(workingOrders.id, [orderId, secondId]));
        return tx
          .select({ number: workingOrders.orderNumber })
          .from(workingOrders)
          .where(inArray(workingOrders.id, [orderId, secondId]))
          .orderBy(workingOrders.orderNumber);
      });
      const read = () => inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, s.barTill));
      expect((await read()).refusals).toEqual([]);

      await start(orderId, s.barTill, s.cfg.nodeId);
      expect((await read()).refusals).toEqual([
        {
          code: "device.payment_in_progress",
          params: {},
          targets: [{ id: orderId, name: `#${first!.number} · Terrace 7` }],
        },
      ]);

      await start(unlabelled, s.barTill, s.cfg.nodeId);
      await start(secondId, s.barTill, s.cfg.nodeId);
      const { rows } = await suite.db.execute<{ order_number: number }>(
        sql`select order_number from working_orders where id = ${unlabelled}`,
      );
      expect((await read()).refusals[0]!.targets).toEqual([
        { id: unlabelled, name: `#${rows[0]!.order_number}` },
        { id: orderId, name: `#${first!.number} · Terrace 7` },
        { id: secondId, name: `#${second!.number} · Terrace 7` },
      ]);

      const before = await snapshot();
      const error = await codeOf(() => inTx((tx) => deleteDevice(tx, s.cfg, s.barTill)));
      expect(error).toMatchObject({ code: "device.payment_in_progress" });
      expect(await snapshot()).toEqual(before);
    },
  );

  it("does not refuse for a payment in any state that is not in progress", async () => {
    const s = await seed();
    const settled: PaymentState[] = [
      "captured",
      "voided",
      "refunded",
      "partially_refunded",
      "failed",
    ];
    for (const state of settled) await cardPayment(await openOrder(s.venue), s.barTill, state);
    for (const state of ["received", "failed", "declined"] as const)
      await billPayment(await openOrder(s.venue), s.barTill, state);
    for (const state of ["completed", "failed"] as const)
      await refund(s.cfg.nodeId, await openOrder(s.venue), s.barTill, state);

    const impact = await inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, s.barTill));
    expect(impact.refusals).toEqual([]);
  });

  it("refuses for a pending refund on the device it was taken on, not the device that received the payment", async () => {
    const s = await seed();
    const orderId = await openOrder(s.venue);
    await refund(s.cfg.nodeId, orderId, s.barTill, "pending", s.pass);
    const [order] = await suite.db
      .select({ number: workingOrders.orderNumber })
      .from(workingOrders)
      .where(eq(workingOrders.id, orderId));
    const refusals = async (id: string) =>
      (await inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, id))).refusals;
    expect(await refusals(s.barTill)).toEqual([
      {
        code: "device.payment_in_progress",
        params: {},
        targets: [{ id: orderId, name: `#${order!.number} · Table 1` }],
      },
    ]);
    expect(await refusals(s.pass)).toEqual([]);
  });

  it("answers device.not_found for an unknown device and a deleted one", async () => {
    const s = await seed();
    await suite.db
      .update(devices)
      .set({ active: false, deletedAt: NOW.toISOString() })
      .where(eq(devices.id, s.barTill));
    const before = await snapshot();
    for (const id of [s.barTill, randomUUID()]) {
      expect(await codeOf(() => inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, id)))).toMatchObject(
        { code: "device.not_found" },
      );
      expect(await codeOf(() => inTx((tx) => deleteDevice(tx, s.cfg, id)))).toMatchObject({
        code: "device.not_found",
      });
    }
    expect(await snapshot()).toEqual(before);
  });

  it("answers an empty impact for a device with no sign-ins, holds or request, and deletes it", async () => {
    const s = await seed();
    const spare = (await enrolDeviceForTest(suite.db, s.cfg, { name: "Spare", profileId: s.tills }))
      .deviceId;
    const empty: DeleteImpact = {
      target: { id: spare, name: "Spare" },
      refusals: [],
      ends: [],
      removes: [],
    };
    expect(await inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, spare))).toEqual(empty);
    const before = await snapshot();
    expect(await inTx((tx) => deleteDevice(tx, s.cfg, spare))).toEqual(empty);
    expect(await snapshot()).toEqual(afterDelete(before, spare));
  });

  it("deletes: ends sign-ins, holds and the request, retaining proof, all settings and every history row", async () => {
    const s = await seed();
    const before = await snapshot();
    const history = [
      "sales",
      "incidents",
      "drawer_opens",
      "order_groups",
      "verifactu_records",
      "order_amendments",
      "time_entries",
    ];
    expect(before.sales!.length).toBeGreaterThan(0);
    expect(before.incidents!.length).toBeGreaterThan(0);
    expect(before.drawer_opens!.length).toBeGreaterThan(0);
    expect(before.order_groups!.some((row) => row.fired_by_device_id === s.barTill)).toBe(true);
    expect(before.join_requests!.some((row) => row.id === s.barTill)).toBe(true);

    const impact = await inTx((tx) => deleteDevice(tx, s.cfg, s.barTill));

    expect(impact).toEqual(expectedImpact(s));
    const after = await snapshot();
    expect(withEndedSessions(after, s.barTill, openSessionIds(before, s.barTill))).toEqual(
      afterDelete(before, s.barTill),
    );
    for (const table of history) {
      expect(before[table], table).toBeDefined();
      expect(after[table], table).toEqual(before[table]);
    }
  });

  it("releases every room assigned to the deleted till and keeps the other till's rooms", async () => {
    const { cfg, barTill, pass } = await seed();
    const [zone] = await suite.db.select().from(floorZones).limit(1);
    await suite.db
      .update(departments)
      .set({ orderDeviceIds: [barTill, pass] })
      .where(eq(departments.id, zone!.departmentId));
    const rooms = await suite.db
      .insert(floorZones)
      .values(
        [[barTill], [pass], [barTill, pass]].map((orderDeviceIds, i) => ({
          orderStart: "table" as const,
          name: "Dining room " + i,
          departmentId: zone!.departmentId,
          orderDeviceIds,
        })),
      )
      .returning({ id: floorZones.id });
    const assignments = async () =>
      (
        await suite.db
          .select()
          .from(floorZones)
          .where(
            inArray(
              floorZones.id,
              rooms.map((room) => room.id),
            ),
          )
          .orderBy(floorZones.name)
      ).map((room) => room.orderDeviceIds);
    expect(await assignments()).toEqual([[barTill], [pass], [barTill, pass]]);
    await inTx((tx) => deleteDevice(tx, cfg, barTill));
    expect(await assignments()).toEqual([[], [pass], [pass]]);
    expect(
      (await suite.db.select().from(departments).where(eq(departments.id, zone!.departmentId)))[0]!
        .orderDeviceIds,
    ).toEqual([pass]);
  });

  it("lets a new device take the deleted device's name at the same venue", async () => {
    const s = await seed();
    await inTx((tx) => deleteDevice(tx, s.cfg, s.barTill));
    const again = await enrolDeviceForTest(suite.db, s.cfg, {
      name: "Bar till",
      profileId: s.tills,
    });
    const rows = await suite.db
      .select({ id: devices.id, active: devices.active })
      .from(devices)
      .where(eq(devices.label, "Bar till"));
    expect(rows.sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(
      [
        { id: s.barTill, active: false },
        { id: again.deviceId, active: true },
      ].sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
  });

  it("recomputes inside Delete: ends a later sign-in and keeps a later setting", async () => {
    const s = await seed();
    await inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, s.barTill));
    await signIn(s.barTill);
    await setMadeHere(suite.db, s.barTill, [s.fryer]);
    const before = await snapshot();

    const impact = await inTx((tx) => deleteDevice(tx, s.cfg, s.barTill));

    expect(impact.ends.find((item) => item.key === "sessions")).toEqual({
      key: "sessions",
      count: 2,
      targets: [],
    });
    expect(impact.removes).toEqual([]);
    expect(
      withEndedSessions(await snapshot(), s.barTill, openSessionIds(before, s.barTill)),
    ).toEqual(afterDelete(before, s.barTill));
  });

  it("a payment started after the read refuses the delete, and nothing is written", async () => {
    const s = await seed();
    expect((await inTx((tx) => readDeviceDeleteImpact(tx, s.cfg, s.barTill))).refusals).toEqual([]);
    await cardPayment(await openOrder(s.venue), s.barTill, "attempting");
    const before = await snapshot();
    expect(await codeOf(() => inTx((tx) => deleteDevice(tx, s.cfg, s.barTill)))).toMatchObject({
      code: "device.payment_in_progress",
    });
    expect(await snapshot()).toEqual(before);
  });

  it("leaves the control device, its sign-in, its hold and its settings exactly as they were", async () => {
    const s = await seed();
    const before = await snapshot();
    await inTx((tx) => deleteDevice(tx, s.cfg, s.barTill));
    const after = await snapshot();
    const passRows = (snap: Snapshot, table: string, column = "device_id") =>
      snap[table]!.filter((row) => row[column] === s.pass);
    expect(passRows(before, "devices", "id")).toHaveLength(1);
    expect(passRows(before, "devices", "id")[0]!.made_here_station_ids).toBe(
      JSON.stringify([s.grill]),
    );
    for (const [table, column] of [
      ["devices", "id"],
      ["till_sessions", "device_id"],
      ["printers", "held_by_device_id"],
      ["card_readers", "held_by_device_id"],
      ["device_approved_profiles", "device_id"],
    ] as const) {
      expect(passRows(before, table, column).length, table).toBeGreaterThan(0);
      expect(passRows(after, table, column), table).toEqual(passRows(before, table, column));
    }
  });

  it("a refused final write leaves every row as it was and publishes no change", async () => {
    const s = await seed();
    await installChangeFeed(suite.db, [
      ...CORE_CHANGE_SOURCES,
      ...ALL_MODULES.flatMap((module) => module.changes ?? []),
    ]);
    const heard: ResourceIdentity[] = [];
    const unsubscribe = subscribeToChanges((change) => heard.push(...change.resources));
    // The reset between cases does not remove the feed's triggers, so this case does.
    try {
      const before = await snapshot();
      await suite.db.execute(
        sql.raw(`create trigger test_refuse before update of active on devices
          begin select raise(abort, 'test_delete_failure'); end`),
      );
      try {
        const error = await codeOf(() => inTx((tx) => deleteDevice(tx, s.cfg, s.barTill)));
        expect(String(error)).toMatch(/test_delete_failure/);
        expect(await snapshot()).toEqual(before);
        expect(heard).toEqual([]);
      } finally {
        await suite.db.execute(sql`drop trigger test_refuse`);
      }

      // Control: the same subscription hears the delete once the trigger is gone.
      await inTx((tx) => deleteDevice(tx, s.cfg, s.barTill));
      expect(heard).toContainEqual(expect.objectContaining({ type: "devices", id: s.barTill }));
    } finally {
      unsubscribe();
      await removeChangeFeed(suite.db);
      await suite.db.execute(sql`delete from change_log`);
    }
  });
});

it("device deletion keeps all saved profile zone selections, retaining other devices", async () => {
  const venue = await setupVenue(suite.db);
  const firstProfile = await profile("First");
  const secondProfile = await profile("Second");
  const one = (
    await enrolDeviceForTest(suite.db, venue.cfg, {
      name: "One",
      profileId: firstProfile,
      stationId: venue.defaultStationId,
    })
  ).deviceId;
  const two = (
    await enrolDeviceForTest(suite.db, venue.cfg, {
      name: "Two",
      profileId: firstProfile,
      stationId: venue.defaultStationId,
    })
  ).deviceId;
  const save = (deviceId: string) =>
    inTx(async (tx) => {
      const current = await VENUE_SERVICE.readDeviceZoneSelection(tx, deviceId);
      expect(current.startingZoneId).not.toBeNull();
      await VENUE_SERVICE.setDeviceZoneSelection(tx, deviceId, {
        ...current,
        startingZoneId: current.startingZoneId!,
      });
    });
  await save(one);
  await save(two);
  await suite.db.update(devices).set({ deviceProfileId: secondProfile }).where(eq(devices.id, one));
  await save(one);
  expect(
    (
      await suite.db
        .select()
        .from(deviceApprovedProfiles)
        .where(
          and(eq(deviceApprovedProfiles.deviceId, one), isNotNull(deviceApprovedProfiles.zoneIds)),
        )
    ).length,
  ).toBe(2);
  const impact = await inTx((tx) => readDeviceDeleteImpact(tx, venue.cfg, one));
  expect(impact.removes).toEqual([]);
  const before = await snapshot();
  await expect(
    inTx(async (tx) => {
      await deleteDevice(tx, venue.cfg, one);
      throw new Error("rollback device deletion");
    }),
  ).rejects.toThrow("rollback device deletion");
  expect(await snapshot()).toEqual(before);
  await inTx((tx) => deleteDevice(tx, venue.cfg, one));
  expect(
    (
      await suite.db
        .select()
        .from(deviceApprovedProfiles)
        .where(
          and(eq(deviceApprovedProfiles.deviceId, one), isNotNull(deviceApprovedProfiles.zoneIds)),
        )
    ).length,
  ).toBe(2);
  expect(
    (
      await suite.db
        .select()
        .from(deviceApprovedProfiles)
        .where(
          and(eq(deviceApprovedProfiles.deviceId, two), isNotNull(deviceApprovedProfiles.zoneIds)),
        )
    ).length,
  ).toBe(1);
});
